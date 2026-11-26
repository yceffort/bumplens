import {mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {beforeAll, describe, expect, it} from 'vitest'

import {main} from '../src/cli.ts'
import {runOk} from '../src/exec.ts'

let repo: string

function capture() {
  const out = {stdout: '', stderr: ''}
  return {
    out,
    io: {
      stdout: (s: string) => (out.stdout += s),
      stderr: (s: string) => (out.stderr += s),
    },
  }
}

function lock(version: string): string {
  return JSON.stringify({
    lockfileVersion: 3,
    packages: {
      '': {dependencies: {ms: '^2.0.0'}},
      'node_modules/ms': {version},
    },
  })
}

beforeAll(async () => {
  repo = mkdtempSync(join(tmpdir(), 'bumplens-cli-'))
  const git = (...args: string[]) => runOk('git', args, {cwd: repo})
  await git('init', '-q', '-b', 'main')
  await git('config', 'user.email', 'test@example.com')
  await git('config', 'user.name', 'test')
  writeFileSync(join(repo, 'package-lock.json'), lock('2.1.2'))
  await git('add', '.')
  await git('commit', '-qm', 'one')
  writeFileSync(join(repo, 'package-lock.json'), lock('2.1.3'))
  await git('commit', '-qam', 'two')
})

describe('main', () => {
  it('prints the bumps between base and HEAD as JSON', async () => {
    const {out, io} = capture()
    const code = await main(['analyze', '--base', 'HEAD~1', '--cwd', repo], io)
    expect(code).toBe(0)
    const result = JSON.parse(out.stdout)
    expect(result.lockfile).toBe('package-lock.json')
    expect(result.bumps).toHaveLength(1)
    expect(result.bumps[0]).toMatchObject({
      name: 'ms',
      from: '2.1.2',
      to: '2.1.3',
    })
  })

  it('requires --base', async () => {
    const {out, io} = capture()
    expect(await main(['analyze', '--cwd', repo], io)).toBe(2)
    expect(out.stderr).toMatch(/--base/)
  })

  it('rejects a --head other than the checked-out HEAD', async () => {
    const {out, io} = capture()
    const code = await main(
      ['analyze', '--base', 'HEAD~1', '--head', 'HEAD~1', '--cwd', repo],
      io,
    )
    expect(code).toBe(2)
    expect(out.stderr).toMatch(/check out/)
  })

  it('rejects unknown options', async () => {
    const {io} = capture()
    expect(await main(['analyze', '--nope'], io)).toBe(2)
  })

  it('rejects options given an empty value', async () => {
    for (const flag of ['--head=', '--lockfile=']) {
      const {out, io} = capture()
      expect(
        await main(['analyze', '--base', 'HEAD~1', flag, '--cwd', repo], io),
      ).toBe(2)
      expect(out.stderr).toMatch(/needs a value/)
    }
  })
})
