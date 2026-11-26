import {describe, expect, it} from 'vitest'

import type {PackageReport, Report} from '../src/analyze.ts'
import {escapeText, MARKER, renderMarkdown} from '../src/report.ts'
import type {Verdict} from '../src/verdict.ts'
import {makeEvidence} from './helpers.ts'

function pkg(
  name: string,
  verdict: Verdict,
  extra: Partial<PackageReport> = {},
): PackageReport {
  const evidence = makeEvidence()
  evidence.bump = {...evidence.bump, name, importNames: [name]}
  return {
    bump: evidence.bump,
    evidence,
    verdict,
    raised: false,
    reasons: [],
    safeBlocked: [],
    refs: [],
    ...extra,
  }
}

function report(
  packages: PackageReport[],
  extra: Partial<Report> = {},
): Report {
  return {
    lockfile: 'pnpm-lock.yaml',
    base: 'a'.repeat(40),
    head: 'b'.repeat(40),
    generatedAt: '2026-11-27T00:00:00.000Z',
    language: 'ko',
    packages,
    listed: [],
    skipped: [],
    ...extra,
  }
}

describe('escapeText', () => {
  it('neutralizes HTML and mentions', () => {
    expect(escapeText('<script>@team & co')).toBe(
      '&lt;script&gt;@​team &amp; co',
    )
    expect(escapeText('axios@1.14.1 by @alice')).toBe(
      'axios@1.14.1 by @\u200balice',
    )
  })
})

describe('renderMarkdown', () => {
  it('starts with the marker and orders details from worst to best', () => {
    const md = renderMarkdown(
      report([
        pkg('safe-one', 'safe'),
        pkg('bad-one', 'risky'),
        pkg('mid-one', 'review'),
      ]),
    )
    expect(md.startsWith(`${MARKER}\n## bumplens 의존성 변경 분석`)).toBe(true)
    const order = ['bad-one', 'mid-one', 'safe-one'].map((n) =>
      md.indexOf(`<b>${n}</b>`),
    )
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(md).toContain(
      '| `bad-one` | 1.0.0 → 1.1.0 | 직접, minor | 🔴 위험 |',
    )
  })

  it('renders English labels', () => {
    const md = renderMarkdown(report([pkg('p', 'review')], {language: 'en'}))
    expect(md).toContain('## bumplens dependency change analysis')
    expect(md).toContain('| Package | Version | Type | Verdict |')
    expect(md).toContain('#### Collected facts')
  })

  it('builds LLM links only from evidence refs and escapes LLM text', () => {
    const p = pkg('p', 'review', {
      refs: [
        {
          id: 'I1',
          kind: 'issue',
          label: '#9 crash',
          short: '#9',
          url: 'https://github.com/o/r/issues/9',
        },
        {
          id: 'U1',
          kind: 'usage',
          label: 'src/a.ts:3',
          short: 'src/a.ts:3',
          location: 'src/a.ts:3',
        },
      ],
      llm: {
        verdict: 'review',
        headline: '<img src=x> ping @everyone',
        diffSummary: ['changed'],
        knownIssues: [{ref: 'I1', note: 'see this'}],
        impact: [{ref: 'U1', note: 'may break'}],
        recommendation: 'test it, see I1 and I9',
      },
    })
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      '[#9 crash](https://github.com/o/r/issues/9): see this',
    )
    expect(md).toContain('`src/a.ts:3`: may break')
    expect(md).not.toContain('<img')
    expect(md).toContain('@​everyone')
  })

  it('stays within the budget and reports omitted details and rows', () => {
    const many = Array.from({length: 40}, (_, i) => pkg(`pkg-${i}`, 'review'))
    const md = renderMarkdown(report(many), {
      budget: 8000,
      maxRows: 10,
      reportPath: '/tmp/r.json',
    })
    expect(md.length).toBeLessThanOrEqual(8000)
    expect(md).toMatch(/상세 \d+개를 생략/)
    expect(md).toContain('표에서 30행을 생략')
    expect(md).toContain('/tmp/r.json')
  })

  it('labels subpath exports changes readably', () => {
    const p = pkg('p', 'review')
    p.evidence.manifest = [
      {field: 'exports', key: './sub', kind: 'added', after: './sub.js'},
      {
        field: 'engines',
        key: 'node',
        kind: 'changed',
        before: '>=18',
        after: '>=20',
      },
    ]
    const md = renderMarkdown(report([p]))
    expect(md).toContain('`exports["./sub"]`: - → `"./sub.js"`')
    expect(md).toContain('`engines.node`: `">=18"` → `">=20"`')
  })

  it('says when there are no changes', () => {
    expect(renderMarkdown(report([]))).toContain('의존성 버전 변경이 없습니다.')
  })
})
