import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

/**
 * Tests make their temporary directories and git repositories under one directory per run, removed
 * when the run ends, so runs do not pile up in the system's temporary directory.
 *
 * core.fsmonitor is off for the repositories tests create: with it on in a developer's global git
 * config, each of them would leave a `git fsmonitor--daemon` running after the run.
 */
export default function setup(): () => void {
  const dir = mkdtempSync(join(tmpdir(), 'bumplens-test-'))
  // os.tmpdir() reads TMPDIR, TMP and TEMP on POSIX, TEMP and TMP on Windows
  for (const name of ['TMPDIR', 'TMP', 'TEMP']) process.env[name] = dir
  process.env.GIT_CONFIG_COUNT = '1'
  process.env.GIT_CONFIG_KEY_0 = 'core.fsmonitor'
  process.env.GIT_CONFIG_VALUE_0 = 'false'
  return () => rmSync(dir, {recursive: true, force: true})
}
