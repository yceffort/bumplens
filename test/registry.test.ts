import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {describe, expect, it} from 'vitest'

import {run, type RunOptions, runOk} from '../src/exec.ts'
import {
  collectRegistry,
  extractPackage,
  fetchPackageMeta,
  fetchVersionMeta,
  type NpmDeps,
} from '../src/registry.ts'

function fakeNpm(
  handler: (args: string[], opts: RunOptions) => Promise<string> | string,
): {deps: NpmDeps; calls: {args: string[]; cwd?: string}[]} {
  const calls: {args: string[]; cwd?: string}[] = []
  const fake: typeof run = async (cmd, args, opts = {}) => {
    if (cmd !== 'npm') return run(cmd, args, opts)
    calls.push({args, ...(opts.cwd ? {cwd: opts.cwd} : {})})
    return {stdout: await handler(args, opts), stderr: '', code: 0}
  }
  return {deps: {run: fake}, calls}
}

describe('fetchVersionMeta', () => {
  it('runs npm in an empty directory and normalizes repository', async () => {
    const {deps, calls} = fakeNpm((_args, opts) => {
      expect(readdirSync(opts.cwd!)).toEqual([])
      return JSON.stringify({
        version: '1.12.0',
        repository: {
          type: 'git',
          url: 'git+https://github.com/axios/axios.git',
        },
        dist: {unpackedSize: 2000},
      })
    })
    const meta = await fetchVersionMeta('axios', '1.12.0', deps)
    expect(calls[0]?.args.slice(0, 4)).toEqual([
      'view',
      'axios@1.12.0',
      '--json',
      '--cache',
    ])
    expect(calls[0]?.args[4]).toContain('bumplens-npm-cache-')
    expect(calls[0]?.cwd).not.toBe(process.cwd())
    expect(meta).toEqual({
      version: '1.12.0',
      repository: 'git+https://github.com/axios/axios.git',
      unpackedSize: 2000,
    })
  })

  it('keeps the deprecation message', async () => {
    const {deps} = fakeNpm(() =>
      JSON.stringify({
        version: '2.88.2',
        deprecated: 'request has been deprecated',
      }),
    )
    expect((await fetchVersionMeta('request', '2.88.2', deps)).deprecated).toBe(
      'request has been deprecated',
    )
  })
})

describe('fetchPackageMeta', () => {
  it('reads versions and publish times', async () => {
    const {deps, calls} = fakeNpm(() =>
      JSON.stringify({
        time: {'1.0.0': '2024-01-01T00:00:00.000Z'},
        versions: ['1.0.0'],
      }),
    )
    expect(await fetchPackageMeta('x', deps)).toEqual({
      versions: ['1.0.0'],
      time: {'1.0.0': '2024-01-01T00:00:00.000Z'},
    })
    expect(calls[0]?.args.slice(0, 5)).toEqual([
      'view',
      'x',
      'time',
      'versions',
      '--json',
    ])
  })
})

describe('extractPackage', () => {
  async function tarball(): Promise<string> {
    const src = mkdtempSync(join(tmpdir(), 'bumplens-src-'))
    mkdirSync(join(src, 'package'))
    writeFileSync(join(src, 'package/index.js'), 'module.exports = 1\n')
    await runOk('tar', ['-czf', join(src, 'x-1.0.0.tgz'), '-C', src, 'package'])
    return join(src, 'x-1.0.0.tgz')
  }

  it('packs and extracts into the destination', async () => {
    const tgz = await tarball()
    const dest = mkdtempSync(join(tmpdir(), 'bumplens-dest-'))
    const {deps} = fakeNpm((args) => {
      const target = args[args.indexOf('--pack-destination') + 1]!
      writeFileSync(join(target, 'x-1.0.0.tgz'), readFileSync(tgz))
      return JSON.stringify([{filename: 'x-1.0.0.tgz', unpackedSize: 20}])
    })
    const dir = await extractPackage('x', '1.0.0', dest, deps)
    expect(readFileSync(join(dir, 'index.js'), 'utf8')).toContain(
      'module.exports',
    )
  })

  it('removes symlinks from the extracted package', async () => {
    const src = mkdtempSync(join(tmpdir(), 'bumplens-src-'))
    mkdirSync(join(src, 'package'))
    writeFileSync(join(src, 'package/index.d.ts'), 'export {}\n')
    await runOk('ln', ['-s', '/etc/hosts', join(src, 'package/evil.d.ts')])
    await runOk('ln', ['-s', '/etc', join(src, 'package/evil-dir')])
    await runOk('ln', ['-s', '.', join(src, 'package/loop')])
    await runOk('tar', ['-czf', join(src, 'x-1.0.0.tgz'), '-C', src, 'package'])
    const dest = mkdtempSync(join(tmpdir(), 'bumplens-dest-'))
    const {deps} = fakeNpm((args) => {
      const target = args[args.indexOf('--pack-destination') + 1]!
      writeFileSync(
        join(target, 'x-1.0.0.tgz'),
        readFileSync(join(src, 'x-1.0.0.tgz')),
      )
      return JSON.stringify([{filename: 'x-1.0.0.tgz', unpackedSize: 20}])
    })
    const dir = await extractPackage('x', '1.0.0', dest, deps)
    expect(readdirSync(dir).sort()).toEqual(['index.d.ts'])
  })

  it('refuses packages over the unpacked size limit', async () => {
    const dest = mkdtempSync(join(tmpdir(), 'bumplens-dest-'))
    const {deps} = fakeNpm(() =>
      JSON.stringify([{filename: 'x-1.0.0.tgz', unpackedSize: 500}]),
    )
    await expect(extractPackage('x', '1.0.0', dest, deps, 100)).rejects.toThrow(
      /unpacked size/,
    )
  })

  it('resolves a relative destination before npm runs elsewhere', async () => {
    const base = mkdtempSync(join(tmpdir(), 'bumplens-rel-'))
    const src = mkdtempSync(join(tmpdir(), 'bumplens-src-'))
    mkdirSync(join(src, 'package'))
    writeFileSync(join(src, 'package/index.js'), '1\n')
    await runOk('tar', ['-czf', join(src, 'x-1.0.0.tgz'), '-C', src, 'package'])
    const {deps} = fakeNpm((args) => {
      const target = args[args.indexOf('--pack-destination') + 1]!
      expect(target.startsWith('/')).toBe(true)
      writeFileSync(
        join(target, 'x-1.0.0.tgz'),
        readFileSync(join(src, 'x-1.0.0.tgz')),
      )
      return JSON.stringify([{filename: 'x-1.0.0.tgz', unpackedSize: 2}])
    })
    const previous = process.cwd()
    process.chdir(base)
    try {
      const dir = await extractPackage('x', '1.0.0', '.', deps)
      expect(readdirSync(dir)).toEqual(['index.js'])
    } finally {
      process.chdir(previous)
    }
  })
})

describe('collectRegistry', () => {
  const meta = {
    time: {
      '1.0.0': '2026-01-01T00:00:00.000Z',
      '1.1.0': '2026-11-20T00:00:00.000Z',
      '1.1.1': '2026-11-22T00:00:00.000Z',
      '1.2.0-beta.0': '2026-11-23T00:00:00.000Z',
      '2.0.0': '2026-11-24T00:00:00.000Z',
    },
    versions: ['1.0.0', '1.1.0', '1.1.1', '1.2.0-beta.0', '2.0.0'],
  }

  it('summarizes the target version and later fixes', async () => {
    const {deps} = fakeNpm((args) => {
      if (args[1] === 'pkg') return JSON.stringify(meta)
      if (args[1] === 'pkg@1.1.0')
        return JSON.stringify({
          version: '1.1.0',
          repository: 'github:o/new',
          deprecated: 'use 1.1.1',
        })
      return JSON.stringify({version: '1.0.0', repository: 'github:o/old'})
    })
    const evidence = await collectRegistry(
      'pkg',
      '1.0.0',
      '1.1.0',
      deps,
      new Date('2026-11-27T00:00:00Z'),
    )
    expect(evidence).toMatchObject({
      status: 'ok',
      deprecated: 'use 1.1.1',
      repository: 'github:o/new',
      previousRepository: 'github:o/old',
      repositoryChanged: true,
      toPublishedAt: '2026-11-20T00:00:00.000Z',
      ageDays: 7,
      later: [{version: '1.1.1', publishedAt: '2026-11-22T00:00:00.000Z'}],
    })
  })

  it('reports npm failures as failed', async () => {
    const failing: NpmDeps = {
      run: async () => ({stdout: '', stderr: 'E404', code: 1}),
    }
    expect(
      (await collectRegistry('pkg', undefined, '1.0.0', failing)).status,
    ).toBe('failed')
  })

  it('is partial when the from version cannot be read, and sees a repository being added', async () => {
    const missingFrom = fakeNpm((args) => {
      if (args[1] === 'pkg') return JSON.stringify(meta)
      if (args[1] === 'pkg@1.1.0') return JSON.stringify({version: '1.1.0'})
      throw new Error('E404')
    })
    const partial = await collectRegistry('pkg', '1.0.0', '1.1.0', {
      run: async (cmd, args, opts) => {
        try {
          return await missingFrom.deps.run(cmd, args, opts)
        } catch {
          return {stdout: '', stderr: 'E404', code: 1}
        }
      },
    })
    expect(partial.status).toBe('partial')
    const added = fakeNpm((args) => {
      if (args[1] === 'pkg') return JSON.stringify(meta)
      if (args[1] === 'pkg@1.1.0')
        return JSON.stringify({version: '1.1.0', repository: 'github:o/r'})
      return JSON.stringify({version: '1.0.0'})
    })
    expect(
      (await collectRegistry('pkg', '1.0.0', '1.1.0', added.deps))
        .repositoryChanged,
    ).toBe(true)
  })

  it('does not count another way of writing the same repository as a change', async () => {
    const pair = (before: string, after: string) =>
      fakeNpm((args) => {
        if (args[1] === 'pkg') return JSON.stringify(meta)
        if (args[1] === 'pkg@1.1.0')
          return JSON.stringify({version: '1.1.0', repository: {url: after}})
        return JSON.stringify({version: '1.0.0', repository: before})
      }).deps
    const changed = async (before: string, after: string) => {
      const evidence = await collectRegistry(
        'pkg',
        '1.0.0',
        '1.1.0',
        pair(before, after),
      )
      // Both versions read, so a false is a comparison and not a missing side.
      expect([before, evidence.status]).toEqual([before, 'ok'])
      return evidence.repositoryChanged
    }
    for (const [before, after] of [
      ['github:O/r', 'git+https://github.com/o/r.git'],
      ['o/r', 'git+ssh://git@github.com/o/r.git'],
      [
        'git@github.com:3rd-Eden/r.git',
        'git+https://github.com/3rd-Eden/r.git',
      ],
      ['https://github.com/o/r/tree/main/packages/p', 'https://github.com/o/r'],
      ['git@gitlab.com:g/r.git', 'https://gitlab.com/g/r'],
      ['https://gitlab.com/g/r/-/tree/main/packages/p', 'gitlab:g/r'],
      // npm's colon form of git+ssh, a port, a `#` part, a trailing slash, `.git` on a shorthand.
      ['git+ssh://git@github.com:o/r.git', 'git+https://github.com/o/r.git'],
      ['git+ssh://git@gitlab.com:g/sub/r.git', 'https://gitlab.com/g/sub/r'],
      ['ssh://git@GITLAB.COM:22/g/r.git', 'https://gitlab.com/g/r'],
      ['git@gitlab.com:123/r.git', 'https://gitlab.com/123/r'],
      ['github:o/r#main', 'https://github.com/o/r'],
      ['o/r#main', 'https://github.com/o/r'],
      ['git@github.com:O/R.git/', 'https://github.com/o/r'],
      ['o/r.git', 'https://github.com/o/r.git'],
    ] as const)
      expect([before, await changed(before, after)]).toEqual([before, false])
    for (const [before, after] of [
      ['github:o/r', 'https://github.com/evil/r'],
      // The upstream lookup resolves the dots and reads attacker/r.
      ['https://github.com/o/r', 'https://github.com/o/r/../../attacker/r'],
      ['https://gitlab.com/g/r', 'https://gitlab.com/g/r/../../evil/r'],
      ['https://github.com/o/r', 'git@github.com:o/r/../../attacker/r'],
      // Another host may keep paths case-sensitive, read `-` as a directory, or omit the user.
      ['https://git.example.org/Team/R.git', 'https://git.example.org/team/r'],
      [
        'https://git.example.org/t/-/one.git',
        'https://git.example.org/t/-/two.git',
      ],
      ['git.example.org:g/r.git', 'evil.example.org:g/r.git'],
      ['alice@git.example.org:r.git', 'bob@git.example.org:r.git'],
    ] as const)
      expect([after, await changed(before, after)]).toEqual([after, true])
  })

  it('finds the publish time of a v-prefixed target', async () => {
    const {deps} = fakeNpm((args) =>
      args[1] === 'pkg'
        ? JSON.stringify({
            time: {'1.1.0': '2026-11-20T00:00:00.000Z'},
            versions: ['1.1.0'],
          })
        : JSON.stringify({version: '1.1.0'}),
    )
    const evidence = await collectRegistry(
      'pkg',
      undefined,
      'v1.1.0',
      deps,
      new Date('2026-11-27T00:00:00Z'),
    )
    expect(evidence.ageDays).toBe(7)
  })
})
