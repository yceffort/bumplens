import {tmpdir} from 'node:os'
import {basename} from 'node:path'

import {describe, expect, it} from 'vitest'

import {runOk} from '../src/exec.ts'
import {gitRepo} from './helpers.ts'

describe('global setup', () => {
  it('puts temporary directories under the run directory it removes', () => {
    expect(basename(tmpdir())).toMatch(/^bumplens-test-/)
  })

  it('turns core.fsmonitor off in the repositories tests create', async () => {
    const repo = await gitRepo({'a.txt': 'a\n'})
    const value = await runOk('git', ['config', '--get', 'core.fsmonitor'], {
      cwd: repo,
    })
    expect(value.trim()).toBe('false')
  })
})
