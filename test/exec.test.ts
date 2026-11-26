import {describe, expect, it} from 'vitest'

import {run, runOk} from '../src/exec.ts'

describe('run', () => {
  it('pipes input to the child and returns stdout', async () => {
    const result = await run(
      'node',
      ['-e', 'process.stdin.pipe(process.stdout)'],
      {
        input: 'hi',
      },
    )
    expect(result).toEqual({stdout: 'hi', stderr: '', code: 0})
  })

  it('returns the exit code', async () => {
    const result = await run('node', ['-e', 'process.exit(3)'])
    expect(result.code).toBe(3)
  })

  it('kills the child on timeout', async () => {
    const result = await run('node', ['-e', 'setTimeout(() => {}, 60000)'], {
      timeoutMs: 50,
    })
    expect(result.code).toBe(-1)
  })

  it('returns on timeout even when a grandchild holds the output open', async () => {
    const started = Date.now()
    const result = await run('sh', ['-c', 'sleep 30 & echo $!; wait'], {
      timeoutMs: 300,
    })
    expect(result.code).toBe(-1)
    expect(Date.now() - started).toBeLessThan(1500)
    const grandchild = Number(result.stdout.trim())
    expect(grandchild).toBeGreaterThan(0)
    await new Promise((r) => setTimeout(r, 100))
    let alive = true
    try {
      process.kill(grandchild, 0)
    } catch {
      alive = false
    }
    if (alive) process.kill(grandchild, 'SIGKILL')
    expect(alive).toBe(false)
  })

  it('reports a missing command as -1', async () => {
    const result = await run('bumplens-no-such-command', [])
    expect(result.code).toBe(-1)
  })
})

describe('runOk', () => {
  it('throws with stderr on failure', async () => {
    await expect(
      runOk('node', ['-e', 'console.error("boom"); process.exit(1)']),
    ).rejects.toThrow(/boom/)
  })
})
