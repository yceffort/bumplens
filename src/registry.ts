import {mkdirSync, readdirSync, unlinkSync} from 'node:fs'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'

import semver from 'semver'

import {run, runOk} from './exec.ts'
import {parseGithubRepo} from './issues/github.ts'
import type {EvidenceStatus} from './types.ts'

export interface NpmDeps {
  run: typeof run
  env?: NodeJS.ProcessEnv
}

export const defaultNpmDeps: NpmDeps = {run}

export async function makeWorkdir(
  prefix: string,
): Promise<{dir: string; cleanup: () => Promise<void>}> {
  const dir = await mkdtemp(join(tmpdir(), `bumplens-${prefix}-`))
  return {dir, cleanup: () => rm(dir, {recursive: true, force: true})}
}

/** Runs npm from an empty directory so a project `.npmrc` changed by the PR is never read. */
async function npm(args: string[], deps: NpmDeps): Promise<unknown> {
  const work = await makeWorkdir('npm')
  // npm's own cache is shared across runs; give every call a private one that is removed after.
  const cache = await makeWorkdir('npm-cache')
  try {
    const result = await deps.run('npm', [...args, '--cache', cache.dir], {
      cwd: work.dir,
      ...(deps.env ? {env: deps.env} : {}),
      timeoutMs: 120_000,
    })
    if (result.code !== 0) {
      throw new Error(
        `npm ${args.join(' ')} failed (${result.code}): ${result.stderr.trim()}`,
      )
    }
    return JSON.parse(result.stdout)
  } finally {
    await work.cleanup()
    await cache.cleanup()
  }
}

export interface PackageMeta {
  versions: string[]
  time: Record<string, string>
}

export interface VersionMeta {
  version: string
  deprecated?: string
  repository?: string
  unpackedSize?: number
}

export async function fetchPackageMeta(
  name: string,
  deps: NpmDeps,
): Promise<PackageMeta> {
  const data = (await npm(
    ['view', name, 'time', 'versions', '--json'],
    deps,
  )) as {
    time?: Record<string, string>
    versions?: string[] | string
  }
  const versions = data.versions ?? []
  return {
    versions: Array.isArray(versions) ? versions : [versions],
    time: data.time ?? {},
  }
}

export async function fetchVersionMeta(
  name: string,
  version: string,
  deps: NpmDeps,
): Promise<VersionMeta> {
  const raw = await npm(['view', `${name}@${version}`, '--json'], deps)
  const data = (Array.isArray(raw) ? raw.at(-1) : raw) as {
    version: string
    deprecated?: string
    repository?: string | {url?: string}
    dist?: {unpackedSize?: number}
  }
  const repository =
    typeof data.repository === 'string' ? data.repository : data.repository?.url
  return {
    version: data.version,
    ...(data.deprecated ? {deprecated: data.deprecated} : {}),
    ...(repository ? {repository} : {}),
    ...(data.dist?.unpackedSize ? {unpackedSize: data.dist.unpackedSize} : {}),
  }
}

export const MAX_UNPACKED_BYTES = 300 * 1024 * 1024

/** Downloads `name@version` with `npm pack` and extracts it under `dest`; returns the package root. */
export async function extractPackage(
  name: string,
  version: string,
  dest: string,
  deps: NpmDeps,
  maxUnpackedBytes = MAX_UNPACKED_BYTES,
): Promise<string> {
  // npm runs in its own temporary cwd, so a relative destination would point inside it.
  dest = resolve(dest)
  const packed = (await npm(
    ['pack', `${name}@${version}`, '--json', '--pack-destination', dest],
    deps,
  )) as {filename: string; unpackedSize?: number}[]
  const info = packed[0]
  if (!info) throw new Error(`npm pack ${name}@${version} returned nothing`)
  if ((info.unpackedSize ?? 0) > maxUnpackedBytes) {
    throw new Error(
      `${name}@${version} unpacked size ${info.unpackedSize} exceeds ${maxUnpackedBytes} bytes`,
    )
  }
  const target = join(dest, version)
  mkdirSync(target, {recursive: true})
  await runOk('tar', [
    '-xzf',
    join(dest, info.filename),
    '-C',
    target,
    '--no-same-owner',
  ])
  // A tarball may carry symlinks that point outside the package; no later step should follow them.
  // Walk one level at a time so a directory link is removed before anything looks inside it.
  const removeLinks = (dir: string) => {
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
      const path = join(dir, entry.name)
      if (entry.isSymbolicLink()) unlinkSync(path)
      else if (entry.isDirectory()) removeLinks(path)
    }
  }
  removeLinks(target)
  const entries = readdirSync(target, {withFileTypes: true})
  const only = entries.length === 1 ? entries[0] : undefined
  return only?.isDirectory() ? join(target, only.name) : target
}

export interface RegistryEvidence {
  status: EvidenceStatus
  deprecated?: string
  repository?: string
  /** The from version's repository, when it had one and the target's differs. */
  previousRepository?: string
  repositoryChanged: boolean
  toPublishedAt?: string
  ageDays?: number
  /** Stable versions after `to` in the same major, oldest first. */
  later: {version: string; publishedAt?: string}[]
  versions: string[]
}

/**
 * Where a repository URL points, so the forms npm writes for one repository compare equal:
 * `git+https://github.com/a/b.git`, `https://github.com/A/b`, `github:a/b`, `git@github.com:a/b.git`.
 * GitHub URLs go through the parser the upstream lookup uses, so both read the same repository.
 */
export function repositoryId(url: string): string {
  const github = parseGithubRepo(url)
  // GitHub names are case-insensitive; other hosts may map the path to a case-sensitive disk.
  if (github) return `github.com/${github.owner}/${github.repo}`.toLowerCase()
  const value = url.trim().replace(/^git\+/, '')
  const scp = /^[^@/:]+@([^/:]+):(?!\/)(.+)$/.exec(value)
  const shorthand = /^(gitlab|bitbucket):(.+)$/.exec(value)
  let parsed: URL
  try {
    parsed = new URL(
      scp
        ? `ssh://${scp[1]}/${scp[2]}`
        : shorthand
          ? `https://${shorthand[1]}.${shorthand[1] === 'bitbucket' ? 'org' : 'com'}/${shorthand[2]}`
          : value,
    )
  } catch {
    return value
  }
  // GitLab ends the project path at `/-/` (`/-/tree/main/packages/p`).
  const path = parsed.pathname
    .replace(/\/-\/.*$/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
  return `${parsed.host.replace(/^www\./, '')}${path}`
}

export async function collectRegistry(
  name: string,
  from: string | undefined,
  to: string,
  deps: NpmDeps,
  now: Date = new Date(),
): Promise<RegistryEvidence> {
  try {
    const [meta, target, previous] = await Promise.all([
      fetchPackageMeta(name, deps),
      fetchVersionMeta(name, to, deps),
      from ? fetchVersionMeta(name, from, deps).catch(() => null) : undefined,
    ])
    // null: the from version could not be read, so a repository change cannot be ruled out.
    // The time map is keyed by normalized versions (1.1.0, not v1.1.0).
    const toPublishedAt = meta.time[semver.valid(to) ?? to]
    const later = meta.versions
      .filter(
        (v) =>
          semver.valid(v) &&
          semver.gt(v, to) &&
          semver.major(v) === semver.major(to) &&
          !semver.prerelease(v),
      )
      .sort(semver.compare)
      .map((version) => ({
        version,
        ...(meta.time[version] ? {publishedAt: meta.time[version]} : {}),
      }))
    const id = (url?: string) => (url ? repositoryId(url) : undefined)
    // Gained or lost counts too: upstream releases and issues are read from the target's.
    const moved = Boolean(
      previous && id(previous.repository) !== id(target.repository),
    )
    return {
      status: previous === null ? 'partial' : 'ok',
      ...(target.deprecated ? {deprecated: target.deprecated} : {}),
      ...(target.repository ? {repository: target.repository} : {}),
      ...(moved && previous?.repository
        ? {previousRepository: previous.repository}
        : {}),
      repositoryChanged: moved,
      ...(toPublishedAt
        ? {
            toPublishedAt,
            ageDays: Math.floor(
              (now.getTime() - Date.parse(toPublishedAt)) / 86_400_000,
            ),
          }
        : {}),
      later,
      versions: meta.versions,
    }
  } catch {
    return {status: 'failed', repositoryChanged: false, later: [], versions: []}
  }
}
