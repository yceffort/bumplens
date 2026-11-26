import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {beforeAll, describe, expect, it} from 'vitest'

import {runOk} from '../../src/exec.ts'
import {collectBumps, readAtRef} from '../../src/lockfile/index.ts'

function lock(version: string): string {
  return JSON.stringify({
    lockfileVersion: 3,
    packages: {
      '': {dependencies: {ms: '^2.0.0'}},
      'node_modules/ms': {
        version,
        resolved: `https://registry.npmjs.org/ms/-/ms-${version}.tgz`,
      },
    },
  })
}

let repo: string

async function git(...args: string[]): Promise<void> {
  await runOk('git', args, {cwd: repo})
}

beforeAll(async () => {
  repo = mkdtempSync(join(tmpdir(), 'bumplens-git-'))
  mkdirSync(join(repo, 'apps/web'), {recursive: true})
  await git('init', '-q', '-b', 'main')
  await git('config', 'user.email', 'test@example.com')
  await git('config', 'user.name', 'test')
  writeFileSync(join(repo, 'README.md'), 'x')
  await git('add', '.')
  await git('commit', '-qm', 'empty')
  writeFileSync(join(repo, 'apps/web/package-lock.json'), lock('2.1.2'))
  await git('add', '.')
  await git('commit', '-qm', 'add lock')
  writeFileSync(join(repo, 'apps/web/package-lock.json'), lock('2.1.3'))
  await git('commit', '-qam', 'bump')
})

describe('readAtRef', () => {
  it('reads a file relative to a subdirectory cwd', async () => {
    const text = await readAtRef(
      join(repo, 'apps/web'),
      'HEAD~1',
      'package-lock.json',
    )
    expect(text).toContain('2.1.2')
  })

  it('returns null when the file does not exist at the ref', async () => {
    expect(
      await readAtRef(join(repo, 'apps/web'), 'HEAD~2', 'package-lock.json'),
    ).toBeNull()
  })
})

describe('collectBumps', () => {
  it('diffs the lockfile between base and the checked-out HEAD', async () => {
    const result = await collectBumps({
      cwd: join(repo, 'apps/web'),
      base: 'HEAD~1',
    })
    expect(result.lockfile).toBe('package-lock.json')
    expect(result.importers).toEqual(['.'])
    expect(result.bumps.map((b) => [b.name, b.from, b.to, b.direct])).toEqual([
      ['ms', '2.1.2', '2.1.3', true],
    ])
  })

  it('treats a lockfile missing at base as all added', async () => {
    const result = await collectBumps({
      cwd: join(repo, 'apps/web'),
      base: 'HEAD~2',
    })
    expect(result.bumps.map((b) => [b.name, b.kind])).toEqual([['ms', 'added']])
  })

  it('accepts an absolute lockfile path', async () => {
    const cwd = join(repo, 'apps/web')
    const result = await collectBumps({
      cwd,
      base: 'HEAD~1',
      lockfile: join(cwd, 'package-lock.json'),
    })
    expect(result.lockfile).toBe('package-lock.json')
    expect(result.bumps).toHaveLength(1)
  })
})
