import {copyFileSync, mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

import {run, runOk} from '../src/exec.ts'
import type {NpmDeps} from '../src/registry.ts'

export const fixturePath = (path: string) =>
  fileURLToPath(new URL(`./fixtures/${path}`, import.meta.url))

/** Packs fixture directories into tarballs keyed by `name@version`. */
export async function packFixtures(
  packages: Record<string, string>,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const [spec, dir] of Object.entries(packages)) {
    const stage = mkdtempSync(join(tmpdir(), 'bumplens-pack-'))
    await runOk('cp', ['-R', dir, join(stage, 'package')])
    const tgz = join(stage, 'pkg.tgz')
    await runOk('tar', ['-czf', tgz, '-C', stage, 'package'])
    out[spec] = tgz
  }
  return out
}

export interface FakeRegistry {
  tarballs: Record<string, string>
  versions: string[]
  time?: Record<string, string>
  meta?: Record<string, Record<string, unknown>>
  failPack?: boolean
}

export function fakeNpm(registries: Record<string, FakeRegistry>): NpmDeps {
  return {
    run: async (cmd, args, opts) => {
      if (cmd !== 'npm') return run(cmd, args, opts)
      const [sub, spec] = args
      const at = spec!.lastIndexOf('@')
      const name = at > 0 ? spec!.slice(0, at) : spec!
      const version = at > 0 ? spec!.slice(at + 1) : undefined
      const reg = registries[name]
      if (!reg) return {stdout: '', stderr: 'E404', code: 1}
      if (sub === 'view' && !version) {
        return {
          stdout: JSON.stringify({
            versions: reg.versions,
            time: reg.time ?? {},
          }),
          stderr: '',
          code: 0,
        }
      }
      if (sub === 'view') {
        return {
          stdout: JSON.stringify({version, ...reg.meta?.[version!]}),
          stderr: '',
          code: 0,
        }
      }
      if (sub === 'pack') {
        const tgz = reg.tarballs[`${name}@${version}`]
        if (!tgz || reg.failPack)
          return {stdout: '', stderr: 'pack failed', code: 1}
        const dest = args[args.indexOf('--pack-destination') + 1]!
        const filename = `${name.replace('/', '-')}-${version}.tgz`
        copyFileSync(tgz, join(dest, filename))
        return {
          stdout: JSON.stringify([{filename, unpackedSize: 1000}]),
          stderr: '',
          code: 0,
        }
      }
      return {stdout: '', stderr: 'unexpected', code: 1}
    },
  }
}

/** Answers OSV and GitHub with empty results unless overridden. */
export function quietFetch(
  overrides: (url: string) => unknown = () => undefined,
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const custom = overrides(url)
    if (custom !== undefined) return Response.json(custom)
    if (url.endsWith('/querybatch')) {
      // One result per query, as OSV answers: a list of another length is a failed lookup.
      const {queries = []} = JSON.parse(String(init?.body ?? '{}')) as {
        queries?: unknown[]
      }
      return Response.json({results: queries.map(() => ({vulns: []}))})
    }
    if (url.includes('/releases')) return Response.json([])
    if (url.includes('/search/issues'))
      return Response.json({items: [], incomplete_results: false})
    return new Response('{}', {status: 404})
  }) as typeof fetch
}

export async function gitRepo(files: Record<string, string>): Promise<string> {
  const repo = mkdtempSync(join(tmpdir(), 'bumplens-repo-'))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), {recursive: true})
    writeFileSync(join(repo, path), content)
  }
  await runOk('git', ['init', '-q', '-b', 'main'], {cwd: repo})
  await runOk('git', ['config', 'user.email', 'test@example.com'], {cwd: repo})
  await runOk('git', ['config', 'user.name', 'test'], {cwd: repo})
  await runOk('git', ['add', '.'], {cwd: repo})
  await runOk('git', ['commit', '-qm', 'init'], {cwd: repo})
  return repo
}

export function makeEvidence(
  overrides: Partial<import('../src/evidence.ts').PackageEvidence> = {},
): import('../src/evidence.ts').PackageEvidence {
  return {
    bump: {
      name: 'p',
      from: '1.0.0',
      to: '1.1.0',
      kind: 'upgrade',
      change: 'minor',
      direct: true,
      pairing: 'exact',
      importNames: ['p'],
      importers: ['.'],
      dependents: [],
    },
    registry: {status: 'ok', repositoryChanged: false, later: [], versions: []},
    tarball: {status: 'ok'},
    manifest: [],
    changelog: {status: 'none', versions: [], entries: [], truncated: false},
    files: {status: 'ok', files: [], excerpts: [], omitted: []},
    api: {status: 'ok', diffs: []},
    usage: {
      status: 'ok',
      sites: [],
      total: 1,
      specifiers: ['p'],
      usedNames: ['run'],
      usedBySpecifier: {p: ['run']},
    },
    osv: {status: 'ok', fromOnly: [], both: [], toOnly: [], detailed: 0},
    upstream: {
      status: 'ok',
      range: [],
      later: [],
      issues: [],
      issuesStatus: 'ok',
    },
    warnings: [],
    ...overrides,
  }
}

/** A diff excerpt of a code file, shown whole unless overridden. */
export function excerpt(
  path: string,
  patch: string,
  extra: Partial<import('../src/diff/files.ts').Excerpt> = {},
): import('../src/diff/files.ts').Excerpt {
  return {
    path,
    category: 'code',
    patch,
    hunks: 1,
    hunksShown: 1,
    truncated: false,
    ...extra,
  }
}
