import {mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {describe, expect, it} from 'vitest'

import type {PackageReport, Report} from '../src/analyze.ts'
import {run} from '../src/exec.ts'
import {renderMarkdown} from '../src/report.ts'
import {makeEvidence} from './helpers.ts'

const bin = join(import.meta.dirname, '../node_modules/.bin/rust-markdownlint')

function rich(): Report {
  const evidence = makeEvidence({
    manifest: [
      {field: 'exports', key: './sub', kind: 'added', after: './sub.js'},
    ],
    osv: {
      status: 'ok',
      fromOnly: [],
      both: [
        {
          id: 'GHSA-1',
          aliases: [],
          url: 'https://osv.dev/vulnerability/GHSA-1',
          summary: 's',
        },
      ],
      toOnly: [],
      detailed: 1,
    },
    upstream: {
      status: 'ok',
      range: [
        {
          version: '1.1.0',
          tag: 'v1.1.0',
          url: 'https://github.com/o/r/releases/tag/v1.1.0',
          body: 'b',
        },
      ],
      later: [],
      issues: [
        {
          number: 9,
          title: 'broken ',
          state: 'open',
          labels: [],
          comments: 1,
          url: 'https://github.com/o/r/issues/9',
          body: 'x',
        },
      ],
      issuesStatus: 'ok',
    },
    warnings: ['something happened'],
  })
  const pkg: PackageReport = {
    bump: evidence.bump,
    evidence,
    verdict: 'review',
    raised: true,
    reasons: [{code: 'vuln-remaining', ids: ['GHSA-1']}],
    safeBlocked: [],
    refs: [
      {
        id: 'I1',
        kind: 'issue',
        label: '#9 broken ',
        short: '#9',
        url: 'https://github.com/o/r/issues/9',
      },
    ],
    llm: {
      verdict: 'review',
      headline: 'h',
      changes: [],
      knownIssues: [{ref: 'I1', note: 'n'}],
      impact: [],
      checks: [],
      recommendation: 'r',
    },
    promptExcerpts: 0,
  }
  return {
    lockfile: 'pnpm-lock.yaml',
    base: 'a'.repeat(40),
    head: 'b'.repeat(40),
    generatedAt: '',
    language: 'ko',
    packages: [pkg],
    listed: [],
    skipped: ['g@git+ssh://x'],
  }
}

/** The same report with LLM changes, so the open change list and the change details are linted too. */
function withChanges(): Report {
  const report = rich()
  const pkg = report.packages[0] as Report['packages'][number]
  pkg.llm = {
    ...(pkg.llm as NonNullable<typeof pkg.llm>),
    headline: 'params encode `[` and `]`, data: URLs are size-checked',
    checks: [
      {
        title: 'Check `AxiosError.cause` reads',
        detail: 'where, what breaks, how to confirm',
        refs: ['I1'],
        unseen: ['inventedApi'],
      },
      {title: 'Run `tsc`', detail: 'types changed', refs: ['I1']},
    ],
    recommendation: 'Merge once `tsc` passes.',
    changes: [
      {
        kind: 'behavior',
        breaking: true,
        applies: 'unknown',
        title: '`AxiosError.cause`: `unknown`',
        summary: 'before, after',
        refs: ['I1'],
        unseen: ['inventedApi'],
      },
      {
        kind: 'fix',
        breaking: false,
        applies: 'unknown',
        title: 'data: URL size check',
        summary: 'before, after',
        refs: ['I1'],
      },
      {
        kind: 'internal',
        breaking: false,
        applies: 'unknown',
        title: 'deps raised',
        summary: 'before, after',
        refs: ['I1'],
      },
    ],
  }
  // A new vulnerability follows the LLM checks as a list of its own.
  pkg.evidence.osv.toOnly = [
    {
      id: 'GHSA-2',
      aliases: [],
      url: 'https://osv.dev/vulnerability/GHSA-2',
      summary: 'n',
    },
  ]
  return report
}

describe('rendered report', () => {
  it.each([
    ['ko', 'without LLM changes', rich],
    ['en', 'without LLM changes', rich],
    ['ko', 'with LLM changes', withChanges],
    ['en', 'with LLM changes', withChanges],
  ] as const)('passes markdownlint (%s, %s)', async (language, _, build) => {
    const dir = mkdtempSync(join(tmpdir(), 'bumplens-mdlint-'))
    writeFileSync(
      join(dir, 'report.md'),
      renderMarkdown({...build(), language}),
    )
    // HTML (<details>) and the marker comment before the heading are part of the comment format.
    writeFileSync(
      join(dir, '.markdownlint-cli2.jsonc'),
      '{"config": {"MD013": false, "MD033": false, "MD041": false, "MD060": false}}',
    )
    const result = await run(bin, ['report.md'], {cwd: dir})
    expect(result.stdout + result.stderr).toContain('Summary: 0 error(s)')
  })
})
