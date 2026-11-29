import {readFileSync} from 'node:fs'
import {join} from 'node:path'

import semver from 'semver'

import {type ApiDiff, diffApi} from './diff/api.ts'
import {type ChangelogRange, readChangelog} from './diff/changelog.ts'
import {type FileDiff, diffFiles} from './diff/files.ts'
import {type ManifestChange, diffManifest} from './diff/manifest.ts'
import {type UpstreamResult, fetchUpstream} from './issues/github.ts'
import {
  type LaterOsv,
  type OsvResult,
  queryLater,
  queryOsv,
} from './issues/osv.ts'
import {
  type NpmDeps,
  type RegistryEvidence,
  collectRegistry,
  extractPackage,
  fetchVersionMeta,
  makeWorkdir,
} from './registry.ts'
import type {Bump, EvidenceStatus} from './types.ts'
import {type Usage, binNames, scanScripts, scanUsage} from './usage.ts'

export interface PackageEvidence {
  bump: Bump
  registry: RegistryEvidence
  tarball: {status: EvidenceStatus; error?: string}
  manifest: ManifestChange[]
  /** Entries for the versions in the range, read from the changelog the newer version ships. */
  changelog: ChangelogRange
  files: FileDiff
  api: {status: EvidenceStatus; diffs: ApiDiff[]}
  usage: Usage
  osv: OsvResult
  /**
   * OSV lookups of later versions, made only when the target version still matches vulnerabilities
   * and OSV is on.
   */
  later?: LaterOsv
  upstream: UpstreamResult
  warnings: string[]
}

export interface CollectContext {
  cwd: string
  allImporters: string[]
  osv: boolean
  github: boolean
  upstreamToken?: string
  npm: NpmDeps
  fetchImpl?: typeof fetch
  diffBudget: number
}

const disabledUsage: Usage = {
  status: 'disabled',
  sites: [],
  total: 0,
  specifiers: [],
  usedNames: [],
  usedBySpecifier: {},
}
const disabledOsv: OsvResult = {
  status: 'disabled',
  fromOnly: [],
  both: [],
  toOnly: [],
  detailed: 0,
}
const disabledUpstream: UpstreamResult = {
  status: 'disabled',
  range: [],
  later: [],
  issues: [],
  issuesStatus: 'disabled',
}
const failedFiles: FileDiff = {
  status: 'failed',
  files: [],
  excerpts: [],
  omitted: [],
}

/** Rewrites a specifier written with an import name (`string-width-cjs/x`) to the real package name. */
export function realSpecifier(
  spec: string,
  importNames: string[],
  name: string,
): string {
  for (const importName of importNames) {
    if (spec === importName) return name
    if (spec.startsWith(`${importName}/`))
      return name + spec.slice(importName.length)
  }
  return spec
}

function readManifest(dir: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<
    string,
    unknown
  >
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function collectEvidence(
  bump: Bump,
  ctx: CollectContext,
): Promise<PackageEvidence> {
  const {name, from, to} = bump
  if (!from || !to)
    throw new Error(`collectEvidence needs both versions for ${name}`)
  const warnings: string[] = []
  const work = await makeWorkdir('pkg')
  try {
    const usagePromise = bump.direct
      ? scanUsage({
          cwd: ctx.cwd,
          importNames: bump.importNames,
          importers: bump.importers,
          allImporters: ctx.allImporters,
        })
      : Promise.resolve(disabledUsage)
    const registryPromise = collectRegistry(name, from, to, ctx.npm)
    const osvPromise = ctx.osv
      ? queryOsv(name, from, to, ctx.fetchImpl)
      : Promise.resolve(disabledOsv)

    let usage = await usagePromise
    const specifiers = [
      ...new Set(
        usage.specifiers.map((s) => realSpecifier(s, bump.importNames, name)),
      ),
    ]
    const hints = [
      ...usage.usedNames,
      ...specifiers
        .filter((s) => s !== name)
        .map((s) => s.slice(name.length + 1)),
    ]

    let tarball: PackageEvidence['tarball'] = {status: 'ok'}
    let manifest: ManifestChange[] = []
    let changelog: ChangelogRange = {
      status: 'failed',
      versions: [],
      entries: [],
      truncated: false,
    }
    let files = failedFiles
    let api: PackageEvidence['api'] = {status: 'failed', diffs: []}
    try {
      // Wait for both so a failure does not leave the other extraction writing while we clean up.
      const settled = await Promise.allSettled([
        extractPackage(name, from, work.dir, ctx.npm),
        extractPackage(name, to, work.dir, ctx.npm),
      ])
      const failed = settled.find(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      )
      if (failed) throw failed.reason
      const [dirA, dirB] = settled.map(
        (r) => (r as PromiseFulfilledResult<string>).value,
      ) as [string, string]
      const target = readManifest(dirB)
      manifest = diffManifest(readManifest(dirA), target)
      // A compiler or a test runner is run, not imported: its use is in the scripts.
      if (bump.direct && usage.status !== 'disabled') {
        const {scripts, omitted, failed} = scanScripts({
          cwd: ctx.cwd,
          importers: bump.importers,
          bins: binNames(target),
        })
        usage = {
          ...usage,
          ...(scripts.length > 0 ? {scripts} : {}),
          ...(omitted > 0 ? {scriptsOmitted: omitted} : {}),
          // A package.json that could not be read leaves the scan incomplete, as a source file does.
          ...(failed ? {status: 'failed' as const} : {}),
        }
      }
      try {
        // The newer of the two versions is the one whose changelog covers the range.
        changelog = readChangelog(semver.gt(to, from) ? dirB : dirA, from, to)
      } catch (error) {
        warnings.push(`changelog failed: ${message(error)}`)
      }
      try {
        files = await diffFiles(dirA, dirB, {
          budgetChars: ctx.diffBudget,
          hints,
        })
      } catch (error) {
        warnings.push(`file diff failed: ${message(error)}`)
      }
      try {
        api = {
          status: 'ok',
          diffs: await diffApi({name, dirA, dirB, specifiers}),
        }
      } catch (error) {
        warnings.push(`API diff failed: ${message(error)}`)
      }
    } catch (error) {
      tarball = {status: 'failed', error: message(error)}
      warnings.push(`tarball failed: ${message(error)}`)
    }

    const registry = await registryPromise
    const osv = await osvPromise
    let later: LaterOsv | undefined
    if (
      (osv.status === 'ok' || osv.status === 'partial') &&
      osv.both.length + osv.toOnly.length > 0 &&
      registry.later.length > 0
    ) {
      later = await queryLater(
        name,
        registry.later.map((l) => l.version),
        ctx.fetchImpl,
      )
      // A version with no known vulnerability can still be deprecated, for example after a compromise.
      if (later.clean) {
        const meta = await fetchVersionMeta(name, later.clean, ctx.npm).catch(
          () => null,
        )
        later.cleanChecked = meta !== null
        if (meta?.deprecated) later.cleanDeprecated = meta.deprecated
      }
    }
    if (registry.status === 'failed') warnings.push('registry metadata failed')
    const upstream = ctx.github
      ? await fetchUpstream({
          ...(registry.repository ? {repository: registry.repository} : {}),
          name,
          from,
          to,
          versions: registry.versions,
          ...(registry.toPublishedAt
            ? {publishedAt: registry.toPublishedAt}
            : {}),
          ...(ctx.upstreamToken ? {token: ctx.upstreamToken} : {}),
          ...(ctx.fetchImpl ? {fetchImpl: ctx.fetchImpl} : {}),
        })
      : disabledUpstream
    return {
      bump,
      registry,
      tarball,
      manifest,
      changelog,
      files,
      api,
      usage,
      osv,
      ...(later ? {later} : {}),
      upstream,
      warnings,
    }
  } finally {
    await work.cleanup()
  }
}
