// Runs the bundled CLI from a folder without node_modules against the real npm registry.
import {copyFileSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {runOk} from '../src/exec.ts'

const dir = mkdtempSync(join(tmpdir(), 'bumplens-smoke-'))
try {
  copyFileSync('dist/cli.js', join(dir, 'cli.js'))
  writeFileSync(join(dir, 'package.json'), '{"type": "module"}\n')
  const out = await runOk(
    'node',
    [
      join(dir, 'cli.js'),
      'pkg',
      'nanoid',
      '5.0.8',
      '5.0.9',
      '--no-osv',
      '--no-github',
      '--format',
      'json',
      '--cwd',
      dir,
    ],
    {cwd: dir, timeoutMs: 180_000},
  )
  const report = JSON.parse(out) as {
    packages: {
      evidence: {
        tarball: {status: string}
        api: {status: string; diffs: {status: string}[]}
      }
    }[]
  }
  const evidence = report.packages[0]?.evidence
  if (evidence?.tarball.status !== 'ok' || evidence.api.status !== 'ok') {
    throw new Error(`smoke failed: ${JSON.stringify(evidence?.api ?? report)}`)
  }
  if (!evidence.api.diffs.some((d) => d.status === 'bundled')) {
    throw new Error(
      `smoke failed: no bundled type entry in ${JSON.stringify(evidence.api.diffs)}`,
    )
  }
  process.stdout.write(
    `smoke ok: ${evidence.api.diffs.map((d) => `${d.status}`).join(', ')}\n`,
  )
} finally {
  rmSync(dir, {recursive: true, force: true})
}
