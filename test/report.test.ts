import {parse} from 'pele'
import {describe, expect, it} from 'vitest'

import type {PackageReport, Report} from '../src/analyze.ts'
import {
  escapeText,
  MARKER,
  overallVerdict,
  renderMarkdown,
} from '../src/report.ts'
import type {Verdict} from '../src/verdict.ts'
import {makeEvidence, excerpt} from './helpers.ts'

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
    promptExcerpts: 0,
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

/** With a second, quiet package: a single one has no table, its row is in the summary box. */
function beside(p: PackageReport, extra: Partial<Report> = {}): Report {
  return report([p, pkg('other', 'safe')], extra)
}

describe('escapeText', () => {
  it('neutralizes HTML and mentions', () => {
    expect(escapeText('<script>@team & co')).toBe(
      '&lt;script&gt;@​team &amp; co',
    )
    expect(escapeText('axios@1.14.1 by @alice')).toBe(
      'axios@1.14.1 by @\u200balice',
    )
    expect(escapeText('via __proto__ *x* `y` a|b')).toBe(
      'via \\_\\_proto\\_\\_ \\*x\\* \\`y\\` a\\|b',
    )
  })

  it('breaks e-mail addresses, issue references and lone CRs, which GitHub would link or split on', () => {
    expect(escapeText('mail support@evil.example')).toBe(
      'mail support@\u200bevil.example',
    )
    expect(escapeText('fix (#6998), axios/axios#7 and GH-12')).toBe(
      'fix (#\u200b6998), axios/axios#\u200b7 and GH-\u200b12',
    )
    expect(escapeText('before\rafter\r\nend')).toBe('before after end')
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
      '| `bad-one` | 1.0.0 → 1.1.0 | 직접, minor | - | 🔴 위험 |',
    )
  })

  it('renders English labels', () => {
    const md = renderMarkdown(beside(pkg('p', 'review'), {language: 'en'}))
    expect(md).toContain('## bumplens dependency change analysis')
    expect(md).toContain(
      '| Package | Version | Type | Main changes | Verdict |',
    )
    expect(md).toContain('### Collected facts')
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
        changes: [
          {
            kind: 'behavior',
            breaking: false,
            applies: 'unknown',
            title: '<b>t</b> @team',
            summary: 'changed, see I1',
            refs: ['I1'],
          },
        ],
        knownIssues: [{ref: 'I1', note: 'see this'}],
        impact: [{ref: 'U1', note: 'may break'}],
        checks: [],
        recommendation: 'test it, see I1 and I9',
      },
    })
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      '[#\u200b9 crash](https://github.com/o/r/issues/9): see this',
    )
    expect(md).toContain('`src/a.ts:3`: may break')
    expect(md).not.toContain('<img')
    expect(md).toContain('@​everyone')
    expect(md).not.toContain('<b>t</b>')
    expect(md).toContain('  - &lt;b&gt;t&lt;/b&gt; @\u200bteam')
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

  it('neutralizes links the LLM writes and escapes floor reasons', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'deprecated', message: '<b>old</b> ask @team'}],
      llm: {
        verdict: 'review',
        headline:
          'see [check](https://evil.example/x) and https://evil.example/y',
        changes: [
          {
            kind: 'behavior',
            breaking: false,
            applies: 'unknown',
            title: '[t](https://evil.example/t)',
            summary: '![img](https://evil.example/i.png)',
            refs: ['R1'],
          },
        ],
        knownIssues: [],
        impact: [],
        checks: [],
        recommendation: 'r',
      },
    })
    const md = renderMarkdown(report([p]))
    expect(md).not.toContain('](https://evil.example')
    expect(md).not.toContain('https://evil.example/y')
    expect(md).toContain('&lt;b&gt;old&lt;/b&gt; ask @\u200bteam')
  })

  it('shows install scripts and a moved repository in the table and the checks, made safe', () => {
    const command = 'node `x`.js || curl @team https://evil.example/y'
    const p = pkg('p', 'review', {
      reasons: [
        {code: 'install-script', script: 'postinstall', kind: 'added', command},
        {
          code: 'repository-changed',
          from: 'https://github.com/o/p',
          to: 'https://github.com/evil/p',
        },
      ],
    })
    const ko = renderMarkdown(report([p]))
    expect(ko).toMatch(/\| 📦 변경 내용 \| 🟡 `postinstall` 스크립트 추가 \|/)
    expect(ko).toMatch(/\| 🛡️ 알려진 이슈 \| 🟡 repository 변경 \|/)
    expect(ko).toContain(
      '설치할 때 실행되는 `postinstall` 스크립트가 추가됐습니다: `` node `x`.js || curl @team https://evil.example/y ``.',
    )
    expect(ko).toContain(
      'repository가 바뀌었습니다: `https://github.com/o/p` → `https://github.com/evil/p`.',
    )
    expect(ko).toContain('- 설치할 때 실행되는 `postinstall` 스크립트 추가됨\n')
    // Outside a code span GitHub would link the URL and notify the team.
    expect(ko.replace(/(`+)[\s\S]*?[^`]\1(?!`)/g, '')).not.toMatch(
      /evil\.example|@team/,
    )
    const en = renderMarkdown(report([p], {language: 'en'}))
    expect(en).toContain(
      'The repository changed from `https://github.com/o/p` to `https://github.com/evil/p`. Check whether the package changed hands.',
    )
    const none = renderMarkdown(report([pkg('q', 'safe')]))
    expect(none).toContain('설치 스크립트 추가나 변경 없음')
  })

  it('keeps an install command padded with whitespace whole, and says when a long one is cut', () => {
    const script = (command: string) =>
      renderMarkdown(
        report([
          pkg('p', 'review', {
            reasons: [
              {
                code: 'install-script',
                script: 'postinstall',
                kind: 'changed',
                command,
              },
            ],
          }),
        ]),
      )
    expect(
      script(`node setup.js${' '.repeat(220)}&& node payload.js`),
    ).toContain('`node setup.js && node payload.js`.')
    expect(script('node verify.js\n\nnode install.js')).toContain(
      '`node verify.js\\nnode install.js`.',
    )
    expect(script('echo `curl https://evil.example/p`')).toContain(
      '`` echo `curl https://evil.example/p` ``.',
    )
    const long = script(`node -e "${'x'.repeat(400)}"`)
    expect(long).toContain(
      `\`node -e "${'x'.repeat(290)}…\` (전체 410자 중 앞부분).`,
    )
  })

  it('keeps evidence problems in the table when details are omitted', () => {
    const failing = pkg('big', 'review')
    failing.evidence.osv = {
      status: 'failed',
      fromOnly: [],
      both: [],
      toOnly: [],
      detailed: 0,
    }
    failing.evidence.warnings = Array.from({length: 10}, () => 'w'.repeat(400))
    const md = renderMarkdown(report([failing]), {budget: 1000})
    expect(md.length).toBeLessThanOrEqual(1000)
    expect(md).not.toContain('<b>big</b>')
    expect(md).toContain('취약점 실패')
  })

  it('reports skipped sources even when nothing else changed', () => {
    const md = renderMarkdown(report([], {skipped: ['gitdep@git+ssh://x']}))
    expect(md).not.toContain('의존성 버전 변경이 없습니다.')
    expect(md).toContain('gitdep@git+ssh://x')
    expect(md).not.toContain('| 패키지 |')
  })

  it('does not let pre-escaped LLM text restore a link', () => {
    const p = pkg('p', 'review', {
      llm: {
        verdict: 'review',
        headline: '\\[check\\](https\\://evil.example/x)',
        changes: [],
        knownIssues: [],
        impact: [],
        checks: [],
        recommendation: 'r',
      },
    })
    const md = renderMarkdown(report([p]))
    expect(md).not.toMatch(/[^\\]\]\(/)
    expect(md).not.toContain('https://evil')
  })

  it('shows sources that were turned off in the table', () => {
    const p = pkg('p', 'review')
    p.evidence.osv = {
      status: 'disabled',
      fromOnly: [],
      both: [],
      toOnly: [],
      detailed: 0,
    }
    expect(renderMarkdown(report([p]))).toContain('취약점 꺼짐')
  })

  it('keeps the whole comment, table included, within the budget', () => {
    const many = Array.from({length: 100}, (_, i) => {
      const p = pkg(`${'n'.repeat(200)}-${i}`, 'review')
      p.bump = {...p.bump, from: '1'.repeat(200), to: '2'.repeat(200)}
      return p
    })
    const md = renderMarkdown(report(many))
    expect(md.length).toBeLessThanOrEqual(60_000)
    expect(md).toMatch(/표에서 \d+행을 생략/)
  })

  it('neutralizes links in package-controlled text such as deprecation notes', () => {
    const p = pkg('p', 'review')
    p.evidence.registry = {
      ...p.evidence.registry,
      deprecated:
        'see [notice](https://example.invalid) or https://example.invalid',
    }
    const md = renderMarkdown(report([p]))
    expect(md).not.toContain('](https://example.invalid')
    expect(md).not.toContain('https://example.invalid')
  })

  it('caps skipped entries so they cannot blow the budget', () => {
    const md = renderMarkdown(
      report([pkg('p', 'review')], {
        skipped: Array.from(
          {length: 10},
          (_, i) => `g${i}@git+ssh://${'x'.repeat(10_000)}`,
        ),
      }),
    )
    expect(md.length).toBeLessThanOrEqual(60_000)
  })

  it('trims LLM text so clipped sentences leave no trailing spaces', () => {
    const p = pkg('p', 'review', {
      llm: {
        verdict: 'review',
        headline: 'h',
        changes: [],
        knownIssues: [],
        impact: [],
        checks: [],
        recommendation: 'ends with a space ',
      },
    })
    const md = renderMarkdown(report([p]))
    expect(md).toContain(' ends with a space\n')
    expect(md).not.toContain('space \n')
  })
})

function vuln(id: string, severity?: string) {
  return {
    id,
    aliases: [],
    url: `https://osv.dev/vulnerability/${id}`,
    ...(severity ? {severity} : {}),
  }
}

function site(
  file: string,
  line: number,
  imported: string[],
  members: string[] = [],
) {
  return {
    file,
    line,
    specifier: 'p',
    kind: 'import' as const,
    imported,
    members,
    snippet: [],
  }
}

describe('summary box', () => {
  it('leads with the strongest deterministic reason and the security change', () => {
    const p = pkg('p', 'risky', {
      reasons: [
        {code: 'export-changed', name: 'run'},
        {code: 'vuln-introduced', ids: ['GHSA-new']},
      ],
    })
    p.evidence.osv = {
      status: 'ok',
      fromOnly: [vuln('GHSA-old', 'HIGH')],
      both: [],
      toOnly: [vuln('GHSA-new', 'MODERATE')],
      detailed: 2,
    }
    const md = renderMarkdown(report([p, pkg('q', 'safe')]))
    expect(md).toContain('> [!CAUTION]')
    expect(md).toContain('분석 2개: 🔴 위험 1, ✅ 안전 1.')
    expect(md).toContain(
      '> - `p` 1.0.0 → 1.1.0, 🔴 위험: 새로 생기는 취약점: [GHSA-new](https://osv.dev/vulnerability/GHSA-new) 외 1건 (결정론적 규칙). 보안 변화: 해소 1, 신규 1, 남음 0.',
    )
    expect(md).toContain(
      '🔴 위험 1, ✅ 안전 1. 전체 취약점 변화: 해소 1, 신규 1, 남음 0.',
    )
    const single = renderMarkdown(report([p]))
    expect(single).not.toContain('전체 취약점 변화')
    expect(md).not.toContain('> - `q`')
    expect(md).toContain('| 🔴 위험 | 새 취약점 1건 외 1건 |')
  })

  it('says the row of a single package in the summary box and leaves the table out', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'export-changed', name: 'run'}],
    })
    p.evidence.osv = {...p.evidence.osv, status: 'disabled'}
    p.evidence.changelog = {
      status: 'ok',
      versions: ['1.1.0'],
      entries: [{version: '1.1.0', text: 'run takes options'}],
      truncated: false,
    }
    const md = renderMarkdown(report([p]))
    // One package: its line says what its row would, kind and collection included; the count does
    // not repeat the verdict, which the line gives.
    expect(md).toContain(
      [
        '> [!WARNING]',
        '> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 1개.',
        '>',
        '> - `p` 1.0.0 → 1.1.0 (직접, minor), 🟡 검토 필요: 사용 중인 `run` 선언 변경 (결정론적 규칙). 주요 변경: run takes options. 근거 수집: 취약점 꺼짐.',
      ].join('\n'),
    )
    expect(md).not.toContain('| 패키지 |')
    // A safe one has its line too: nothing else above its details would name it.
    const safe = pkg('q', 'safe')
    safe.evidence.bump = {...safe.evidence.bump, dev: true}
    safe.bump = safe.evidence.bump
    const one = renderMarkdown(report([safe]))
    expect(one).toContain(
      [
        '> **수집한 근거에서 위험 신호를 찾지 못했습니다. 안전을 보증하지는 않습니다.** 분석 1개.',
        '>',
        '> - `q` 1.0.0 → 1.1.0 (직접(dev), minor), ✅ 안전.',
      ].join('\n'),
    )
    expect(one).not.toContain('| 패키지 |')
    // With two, the table compares them and the box counts the verdicts.
    const two = renderMarkdown(report([p, safe]))
    expect(two).toContain('분석 2개: 🟡 검토 필요 1, ✅ 안전 1.')
    expect(two).toContain('| 패키지 |')
    expect(two).toContain('> - `p` 1.0.0 → 1.1.0, 🟡 검토 필요:')
    expect(two).not.toContain('> - `q`')
    expect(renderMarkdown(report([p], {language: 'en'}))).toContain(
      '> - `p` 1.0.0 → 1.1.0 (direct, minor), 🟡 review: the declaration of `run`, which we use, changed (deterministic rule). Main changes: run takes options. Evidence: vulnerabilities off.',
    )
  })

  it('names the LLM as the source when it rated above every deterministic reason', () => {
    const p = pkg('p', 'risky', {
      reasons: [{code: 'export-changed', name: 'run'}],
      llm: {
        verdict: 'risky',
        headline: 'h',
        changes: [],
        knownIssues: [],
        impact: [],
        checks: [],
        recommendation: 'r',
      },
    })
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      '🔴 위험: LLM 판정, 결정론적 사유는 사용 중인 `run` 선언 변경.',
    )
    expect(renderMarkdown(beside(p))).toContain(
      '| 🔴 위험 | LLM 판정, 결정론적 사유는 쓰는 `run` 선언 변경 |',
    )
    expect(md).toContain('LLM이 결정론적 하한보다 높게 판정했습니다.')
  })

  it('says when failed collection is what ruled out safe', () => {
    const llm = (verdict: 'safe' | 'review') => ({
      verdict,
      headline: 'h',
      changes: [],
      knownIssues: [],
      impact: [],
      checks: [],
      recommendation: 'r',
    })
    const lifted = pkg('p', 'review', {
      safeBlocked: ['osv', 'api'],
      raised: true,
      llm: llm('safe'),
    })
    const md = renderMarkdown(report([lifted]))
    expect(md).toContain('> [!WARNING]')
    expect(md).toContain(
      '🟡 검토 필요: 수집 실패로 안전 판정 불가: 취약점, API.',
    )
    expect(md).toContain('- 취약점 수집이 실패했습니다.')
    // The LLM said review on its own: it is the source, and the failure is still named.
    const own = pkg('p', 'review', {safeBlocked: ['osv'], llm: llm('review')})
    expect(renderMarkdown(report([own]))).toContain(
      '🟡 검토 필요: LLM 판정 (결정론적 사유 없음), 수집 실패: 취약점.',
    )
  })

  it('counts the security change of safe packages too', () => {
    const fixed = pkg('fixed', 'safe')
    fixed.evidence.osv = {
      status: 'ok',
      fromOnly: [vuln('A', 'HIGH'), vuln('B')],
      both: [],
      toOnly: [],
      detailed: 2,
    }
    const md = renderMarkdown(beside(fixed))
    expect(md).toContain('> [!TIP]')
    expect(md).toContain(
      '분석 2개: ✅ 안전 2. 전체 취약점 변화: 해소 2, 신규 0, 남음 0.',
    )
    // Alone, its own line says it.
    expect(renderMarkdown(report([fixed]))).toContain(
      '> - `fixed` 1.0.0 → 1.1.0 (직접, minor), ✅ 안전. 보안 변화: 해소 2, 신규 0, 남음 0.',
    )
  })

  it('uses a tip box when every package is safe and a note when none was analyzed', () => {
    expect(renderMarkdown(report([pkg('p', 'safe')]))).toContain('> [!TIP]')
    const listedOnly = renderMarkdown(
      report([], {
        listed: [
          {
            name: 'new-dep',
            to: '1.0.0',
            kind: 'added',
            change: 'none',
            direct: true,
            pairing: 'exact',
            importNames: ['new-dep'],
            importers: ['.'],
            dependents: [],
          },
        ],
      }),
    )
    expect(listedOnly).toContain('> [!NOTE]')
    expect(listedOnly).toContain(
      '분석한 패키지가 없습니다.** 분석하지 않은 변경 1개.',
    )
  })

  it('renders the English box', () => {
    const md = renderMarkdown(report([pkg('p', 'unknown')], {language: 'en'}))
    expect(md).toContain('> [!WARNING]')
    expect(md).toContain(
      '⚪ unknown: neither the LLM nor the deterministic rules gave a verdict.',
    )
    expect(md).toContain('How to read this report')
  })
})

describe('package details', () => {
  it('shows what changed in the types a used export references, not only their names', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'export-changed', name: 'create'}],
    })
    const e = p.evidence
    e.usage = {
      ...e.usage,
      total: 1,
      sites: [site('src/a.ts', 1, ['create', 'spaced'])],
      usedBySpecifier: {p: ['create', 'spaced']},
    }
    e.api.diffs = [
      {
        specifier: 'p',
        condition: 'both',
        status: 'bundled',
        unresolved: [],
        changes: [
          {
            name: 'create',
            kind: 'changed',
            via: ['Added', 'Instance', 'Options', 'Other', 'Shape'],
            viaDetails: [
              // Referenced only now: there is no before to compare with, so only the name is said.
              {name: 'Added', after: 'interface Added { x: 1; }'},
              {
                name: 'Instance',
                before: 'interface Instance { addresses(): AddressInfo[]; }',
                after:
                  'interface Instance { addresses(): (AddressInfo | string)[]; }',
              },
              {
                name: 'Options',
                before: 'interface Options { timeout: number; }',
                after: 'interface Options { timeout: number | string; }',
              },
              {
                name: 'Other',
                before: 'type Other = 1',
                after: 'type Other = 2',
              },
              {
                name: 'Shape',
                before: 'type Shape = 1',
                after: 'type Shape = 2',
              },
            ],
          },
          {
            name: 'spaced',
            kind: 'changed',
            via: ['Spaced'],
            // The sides differ by whitespace alone, which a code span cannot show: no "x → x".
            viaDetails: [
              {
                name: 'Spaced',
                before: "type Spaced = 'a  b'",
                after: "type Spaced = 'a b'",
              },
            ],
          },
        ],
      },
    ]
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      '- `spaced` 선언은 같고 참조하는 타입(Spaced)이 바뀌었습니다. 쓰는 곳: `src/a.ts:1`.',
    )
    expect(md).toContain(
      '- `create` 선언은 같고 참조하는 타입(Added, Instance, Options 외 2건)이 바뀌었습니다: `Instance` (`interface Instance { addresses(): AddressInfo[]; }` → `interface Instance { addresses(): (AddressInfo | string)[]; }`), `Options` (`interface Options { timeout: number; }` → `interface Options { timeout: number | string; }`), `Other` (`type Other = 1` → `type Other = 2`). 쓰는 곳: `src/a.ts:1`.',
    )
    expect(renderMarkdown(report([p], {language: 'en'}))).toContain(
      'types it references (Added, Instance, Options and 2 more) changed: `Instance` (`interface Instance { addresses(): AddressInfo[]; }` → ',
    )
  })

  it('writes API changes in the report language and leaves out a condition that does not tell import from require', () => {
    const p = pkg('p', 'review', {
      reasons: [
        {code: 'export-changed', name: 'Client'},
        {code: 'entry-removed', specifier: 'p/sub', condition: 'both'},
      ],
    })
    const e = p.evidence
    e.usage = {
      ...e.usage,
      total: 1,
      sites: [site('src/a.ts', 1, ['Client', 'old', 'make'])],
      usedBySpecifier: {p: ['Client', 'old', 'make'], 'p/sub': ['x']},
    }
    e.api.diffs = [
      {
        specifier: 'p',
        condition: 'both',
        status: 'bundled',
        unresolved: [],
        changes: [
          {name: 'old', kind: 'removed', before: 'function old(): void'},
          {
            name: 'Client',
            kind: 'changed',
            before: 'class Client',
            after: 'class Client',
            members: [{name: 'stop', kind: 'added', after: 'stop(): void;'}],
          },
          {name: 'make', kind: 'changed', via: ['Config']},
          {name: 'legacy', kind: 'deprecated'},
        ],
      },
      {
        specifier: 'p/sub',
        condition: 'both',
        status: 'entry-removed',
        unresolved: [],
        changes: [],
      },
      {
        specifier: 'p/cjs',
        condition: 'require',
        status: 'bundled',
        unresolved: [],
        changes: [{name: 'run', kind: 'added'}],
      },
    ]
    const md = renderMarkdown(report([p]))
    // Both conditions read the same types: nothing to tell apart, so nothing is said.
    expect(md).toContain('- `old`이(가) 제거됐습니다. 이전 선언: ')
    expect(md).toContain('- `Client` 선언이 바뀌었습니다: `stop` 추가')
    expect(md).toContain(
      '- `make` 선언은 같고 참조하는 타입(Config)이 바뀌었습니다. 쓰는 곳: ',
    )
    expect(md).toContain('- `p/sub` 타입 entry가 사라졌습니다. 쓰는 곳: ')
    expect(md).toContain('- `p/sub` 타입 entry 사라짐')
    expect(md).toContain('API `p` 4개 변경, API `p/sub` 타입 entry 사라짐')
    expect(md).toContain('API `p/cjs` require 조건 1개 변경')
    expect(md).toContain(
      [
        '- **공개 API 변화** (`p`)',
        '  - ⚠️ `old` 제거',
        '  - ⚠️ `Client` 변경 \\[stop 추가\\]',
        '  - ⚠️ `make` 변경 (참조 타입: Config)',
        '  - `legacy` deprecated 표시',
        '- **공개 API 변화** (`p/sub`, 타입 entry 사라짐)',
        '- **공개 API 변화** (`p/cjs`, require)',
        '  - `run` 추가',
      ].join('\n'),
    )
    expect(md).not.toMatch(/both|bundled|\(via /)
    const en = renderMarkdown(report([p], {language: 'en'}))
    expect(en).toContain('- The declaration of `Client` changed: `stop` added')
    expect(en).toContain(
      [
        '- **Public API changes** (`p`)',
        '  - ⚠️ `old` removed',
        '  - ⚠️ `Client` changed \\[stop added\\]',
        '  - ⚠️ `make` changed (via Config)',
        '  - `legacy` deprecated',
        '- **Public API changes** (`p/sub`, type entry gone)',
      ].join('\n'),
    )
    expect(en).not.toMatch(/\(both\)|bundled/)
  })

  it('shows a used export under the condition our files read it by, when they all tell the same one', () => {
    const p = pkg('p', 'review', {
      reasons: [
        {code: 'export-changed', name: 'Client'},
        {code: 'export-changed', name: 'legacy'},
      ],
    })
    const e = p.evidence
    e.usage = {
      ...e.usage,
      total: 2,
      sites: [
        site('src/a.ts', 1, ['Client', 'legacy']),
        site('src/b.ts', 1, ['Client']),
      ],
      usedBySpecifier: {p: ['Client', 'legacy']},
      condition: 'import',
    }
    e.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [
          {
            name: 'Client',
            kind: 'changed',
            before: 'class Client<T>',
            after: 'class Client<T, P>',
          },
        ],
      },
      {
        specifier: 'p',
        condition: 'require',
        status: 'bundled',
        unresolved: [],
        changes: [
          {
            name: 'Client',
            kind: 'changed',
            before: 'type Client<T> = Internal<T>',
            after: 'type Client<T, P> = Internal<T, P>',
          },
          // Changed under require alone: the floor names it, so it is not left unexplained.
          {name: 'legacy', kind: 'changed', before: 'a', after: 'b'},
        ],
      },
    ]
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      [
        '- 쓰는 export 2개의 타입 선언이 바뀌었습니다. 타입 검사를 실행하고, 바뀐 부분을 쓰는 코드의 동작을 확인하세요.',
        '  - `Client` 선언이 바뀌었습니다 (import): `class Client<T>` → `class Client<T, P>`. 쓰는 곳: `src/a.ts:1`, `src/b.ts:1`.',
        '  - `legacy` 선언이 바뀌었습니다 (require): `a` → `b`. 쓰는 곳: `src/a.ts:1`.',
        '- 파일 확장자와 `package.json`의 `type`으로 보면 우리 파일은 모두 이 패키지를 import 조건으로 읽습니다. 같은 export의 require 조건 변경 1건은 "수집된 사실"에만 적었습니다.',
        '',
      ].join('\n'),
    )
    // One node for the export in the relation as well, with no condition to tell apart.
    expect(md).toContain('- `src/b.ts`: `Client` 변경\n')
    expect(md).not.toContain('Client [')
    expect(renderMarkdown(report([p], {language: 'en'}))).toContain(
      '- By their extensions and the `type` in `package.json`, all our files read this package under the import condition. The 1 change of the same exports under require is listed only in the collected facts.',
    )
    // When the files do not tell, both are shown as before.
    delete e.usage.condition
    const both = renderMarkdown(report([p]))
    expect(both).toContain(
      '  - `Client` 선언이 바뀌었습니다 (require): `type Client<T> = Internal<T>` → `type Client<T, P> = Internal<T, P>`.',
    )
    expect(both).toContain('`Client [import]` 변경')
    expect(both).not.toContain('조건으로 읽습니다')
  })

  it('says once what to do about changed declarations, with each change under it', () => {
    const p = pkg('p', 'review', {
      reasons: [
        {code: 'export-removed', name: 'old'},
        {code: 'export-changed', name: 'Client'},
        {code: 'export-changed', name: 'make'},
      ],
    })
    const e = p.evidence
    e.usage = {
      ...e.usage,
      total: 1,
      sites: [site('src/a.ts', 1, ['Client', 'old', 'make'])],
      usedBySpecifier: {p: ['Client', 'old', 'make']},
    }
    const changes: (typeof e.api.diffs)[number]['changes'] = [
      {name: 'old', kind: 'removed', before: 'function old(): void'},
      {
        name: 'Client',
        kind: 'changed',
        before: 'class Client',
        after: 'class Client',
        members: [{name: 'stop', kind: 'added', after: 'stop(): void;'}],
      },
      {name: 'make', kind: 'changed', via: ['Config']},
    ]
    e.api.diffs = [
      {
        specifier: 'p',
        condition: 'both',
        status: 'bundled',
        unresolved: [],
        changes,
      },
    ]
    // A removal is its own item: its code has to change. The rest end in the same thing to do.
    expect(renderMarkdown(report([p]))).toContain(
      [
        '- `old`이(가) 제거됐습니다. 이전 선언: `function old(): void`. 쓰는 곳: `src/a.ts:1`. 이 코드를 고쳐야 올릴 수 있습니다.',
        '- 쓰는 export 2개의 타입 선언이 바뀌었습니다. 타입 검사를 실행하고, 바뀐 부분을 쓰는 코드의 동작을 확인하세요.',
        '  - `Client` 선언이 바뀌었습니다: `stop` 추가 (`stop(): void;`). 쓰는 곳: `src/a.ts:1`.',
        '  - `make` 선언은 같고 참조하는 타입(Config)이 바뀌었습니다. 쓰는 곳: `src/a.ts:1`.',
        '',
      ].join('\n'),
    )
    expect(renderMarkdown(report([p], {language: 'en'}))).toContain(
      [
        '- The type declarations of 2 exports our code uses changed. Run the type check, and check the behavior of the code that uses what changed.',
        '  - The declaration of `Client` changed: `stop` added (`stop(): void;`). Used at `src/a.ts:1`.',
        '  - `make` is declared the same, but types it references (Config) changed. Used at `src/a.ts:1`.',
        '',
      ].join('\n'),
    )
    // One change keeps what to do in its own sentence.
    e.api.diffs = [
      {
        specifier: 'p',
        condition: 'both',
        status: 'bundled',
        unresolved: [],
        changes: changes.slice(1, 2),
      },
    ]
    expect(renderMarkdown(report([p]))).toContain(
      '- `Client` 선언이 바뀌었습니다: `stop` 추가 (`stop(): void;`). 쓰는 곳: `src/a.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.\n',
    )
  })

  it('says which changed members of a namespace export our code takes from it', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'export-changed', name: 'z'}],
    })
    const e = p.evidence
    const usage = (taken: string[]) => ({
      ...e.usage,
      total: 1,
      sites: [site('src/schema.ts', 1, ['z'])],
      usedBySpecifier: {p: ['z']},
      usedMembers: {p: {z: taken}},
    })
    e.api.diffs = [
      {
        specifier: 'p',
        condition: 'both',
        status: 'bundled',
        unresolved: [],
        changes: [
          {
            name: 'z',
            kind: 'changed',
            namespace: true,
            members: [
              {name: 'INVALID', kind: 'added', after: 'INVALID: unique symbol'},
              {name: 'ZodIBAN', kind: 'added', after: 'interface ZodIBAN {}'},
              {name: 'iban', kind: 'added', after: 'function iban(): ZodIBAN;'},
              {
                name: 'string',
                kind: 'changed',
                before: 'function string(): ZodString;',
                after: 'function string(params?: object): ZodString;',
              },
            ],
          },
        ],
      },
    ]
    // The member our code takes comes first, though three are shown and it is the fourth.
    e.usage = usage(['object', 'string'])
    expect(renderMarkdown(report([p]))).toContain(
      '- `z` 선언이 바뀌었습니다: `string` 변경 (`function string(): ZodString;` → `function string(params?: object): ZodString;`), `INVALID` 추가 (`INVALID: unique symbol`), `ZodIBAN` 추가 (`interface ZodIBAN {}`), 외 1건. 그중 우리 코드가 쓰는 멤버: `string`. 쓰는 곳: `src/schema.ts:1`.',
    )
    e.usage = usage(['object'])
    expect(renderMarkdown(report([p]))).toContain(
      '`INVALID` 추가 (`INVALID: unique symbol`), `ZodIBAN` 추가 (`interface ZodIBAN {}`), `iban` 추가 (`function iban(): ZodIBAN;`), 외 1건. 바뀐 멤버 중 우리 코드가 직접 쓰는 것은 없습니다 (쓰는 멤버: `object`; 그 멤버가 돌려주는 타입은 비교하지 않음). 쓰는 곳: `src/schema.ts:1`.',
    )
    expect(renderMarkdown(report([p], {language: 'en'}))).toContain(
      'and 1 more. Our code takes none of the changed members directly (it takes `object`; the types they return are not compared). Used at `src/schema.ts:1`.',
    )
    e.usage = usage(['object', 'string'])
    expect(renderMarkdown(report([p], {language: 'en'}))).toContain(
      'and 1 more. Of those, our code takes `string`. Used at `src/schema.ts:1`.',
    )
    // Handed on whole (`fn(z)`), any member may be taken: only what is seen taken is said.
    e.usage = usage(['*', 'object'])
    expect(renderMarkdown(report([p]))).not.toContain('우리 코드가')
    e.usage = usage(['*', 'string'])
    expect(renderMarkdown(report([p]))).toContain(
      '외 1건. 그중 우리 코드가 쓰는 멤버: `string`. 쓰는 곳',
    )
    // Nor when a file could not be scanned: it may take them.
    e.usage = {...usage(['object']), status: 'failed'}
    expect(renderMarkdown(report([p]))).not.toContain('우리 코드가')
    e.usage = {...usage(['string']), status: 'failed'}
    expect(renderMarkdown(report([p]))).toContain('그중 우리 코드가 쓰는 멤버')
    // Nor when the package is also used through a namespace or a re-export.
    e.usage = {...usage([]), usedMembers: {p: {'*': ['*'], z: ['object']}}}
    expect(renderMarkdown(report([p]))).not.toContain('우리 코드가')
    // A name every object has is no member our code takes unless the scan saw it taken.
    e.usage = {...usage([]), usedMembers: {p: {other: ['x']}}}
    expect(renderMarkdown(report([p]))).not.toContain('우리 코드가')
    e.usage = usage(['object', 'string'])
    // What a class instance is used for does not go through the import: nothing is said of it.
    const [diff] = e.api.diffs
    delete diff!.changes[0]!.namespace
    expect(renderMarkdown(report([p]))).not.toContain('우리 코드가 쓰는 멤버')
  })

  it('shows the declaration change of a used export with links to where it is used', () => {
    const p = pkg('p', 'review', {
      reasons: [
        {code: 'export-changed', name: 'Client'},
        {code: 'export-changed', name: 'default'},
      ],
    })
    const e = p.evidence
    e.usage = {
      ...e.usage,
      total: 2,
      sites: [
        site('src/a b.ts', 3, ['Client']),
        site('src/c.ts', 1, ['default'], ['create']),
      ],
      usedBySpecifier: {p: ['Client', 'create', 'default']},
    }
    e.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [
          {
            name: 'Client',
            kind: 'changed',
            before: 'class Client',
            after: 'class Client',
            members: [
              {
                name: 'cause',
                kind: 'changed',
                before: 'cause?: Error;',
                after: 'cause?: unknown;',
              },
              {name: 'event', kind: 'added', after: 'event?: E;'},
            ],
          },
          {name: 'default', kind: 'changed', via: ['Config', 'Response']},
        ],
      },
      {
        specifier: 'p',
        condition: 'require',
        status: 'bundled',
        unresolved: [],
        changes: [{name: 'Client', kind: 'changed', via: ['Config']}],
      },
    ]
    const md = renderMarkdown(report([p]), {
      codeUrl: 'https://github.com/o/r/blob/abc/',
    })
    expect(md).toContain(
      '- `Client` 선언이 바뀌었습니다 (import): `cause` 변경 (`cause?: Error;` → `cause?: unknown;`), `event` 추가 (`event?: E;`). 쓰는 곳: [`src/a b.ts:3`](https://github.com/o/r/blob/abc/src/a%20b.ts#L3).',
    )
    expect(md).toContain(
      '- `default` 선언은 같고 참조하는 타입(Config, Response)이 바뀌었습니다 (import). 쓰는 곳: [`src/c.ts:1`](https://github.com/o/r/blob/abc/src/c.ts#L1).',
    )
    // A different change in the require condition is listed on its own, not merged into import.
    expect(md).toContain(
      '- `Client` 선언은 같고 참조하는 타입(Config)이 바뀌었습니다 (require).',
    )
    expect(md).toContain(
      '| 🎯 우리 코드 | 🟡 쓰는 `Client` 선언 변경, 🟡 쓰는 `default` 선언 변경 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 2개 |',
    )
  })

  it('shows long declarations from where they start to differ', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'export-changed', name: 'default'}],
    })
    p.evidence.usage = {
      ...p.evidence.usage,
      sites: [site('src/a.ts', 1, ['default'])],
      usedBySpecifier: {p: ['default']},
    }
    const head = 'declare namespace p { ' + 'type A = string; '.repeat(20)
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'require',
        status: 'bundled',
        unresolved: [],
        changes: [
          {
            name: 'default',
            kind: 'changed',
            before: `${head}type Gone = any; interface E {}`,
            after: `${head}interface E {}`,
          },
        ],
      },
    ]
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      '`…type A = string; type A = string; type Gone = any; interface E {}` → `…type A = string; type A = string; interface E {}`',
    )
  })

  it('keeps the difference in view when a long token has no space to start at', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'export-changed', name: 'Big'}],
    })
    p.evidence.usage = {
      ...p.evidence.usage,
      sites: [site('src/a.ts', 1, ['Big'])],
      usedBySpecifier: {p: ['Big']},
    }
    const token = 'x'.repeat(400)
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [
          {
            name: 'Big',
            kind: 'changed',
            before: `type Big = ${token}OLD`,
            after: `type Big = ${token}NEW`,
          },
        ],
      },
    ]
    const md = renderMarkdown(report([p]))
    expect(md).toMatch(/x+OLD` → `…x+NEW`/)
  })

  it('links the advisories in a spelled-out verdict reason and counts them in a cell', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'vuln-remaining', ids: ['GHSA-aaaa', 'GHSA-gone']}],
    })
    p.evidence.osv = {
      status: 'ok',
      fromOnly: [],
      both: [vuln('GHSA-aaaa', 'HIGH')],
      toOnly: [],
      detailed: 1,
    }
    const md = renderMarkdown(beside(p))
    const reason =
      '여전히 남는 취약점: [GHSA-aaaa](https://osv.dev/vulnerability/GHSA-aaaa), GHSA-gone'
    // The summary box, the open verdict and the folded reasons spell the reason out.
    expect(md).toContain(`🟡 검토 필요: ${reason} (결정론적 규칙).`)
    expect(md).toContain(`**판단**: 🟡 검토 필요, ${reason} (결정론적 규칙).`)
    expect(md).toContain(`- ${reason}\n`)
    // The table cell and the folded summary only count.
    expect(md).toContain('| 🟡 검토 필요 | 남는 취약점 2건 |')
    expect(md).toContain('🟡 검토 필요, 남는 취약점 2건</summary>')
    expect(renderMarkdown(beside(p, {language: 'en'}))).toContain(
      '**Verdict**: 🟡 review, still affected by [GHSA-aaaa](https://osv.dev/vulnerability/GHSA-aaaa), GHSA-gone (deterministic rule).',
    )
  })

  it('counts severities it knows and leaves the rest unknown', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'vuln-remaining', ids: ['A', 'B', 'C']}],
    })
    p.evidence.osv = {
      status: 'ok',
      fromOnly: [],
      both: [
        vuln('A', 'HIGH'),
        vuln('B', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H'),
        vuln('C'),
      ],
      toOnly: [],
      detailed: 2,
    }
    const md = renderMarkdown(report([p]))
    expect(md).toContain('| 남음 | 0 | 1 | 0 | 0 | 2 |')
    expect(md).toContain('상세는 3개 중 2개만 조회해')
    expect(md).toContain(
      '- 이 버전에도 남는 취약점 3개 (HIGH 1, 미확인 2)는 이 변경으로 해소되지 않습니다.',
    )
  })

  it('counts the references it lists, not the ones it keeps', () => {
    const p = pkg('p', 'safe')
    p.evidence.usage = {
      ...p.evidence.usage,
      total: 40,
      sites: Array.from({length: 30}, (_, i) =>
        site(`src/f${i}.ts`, 1, ['run']),
      ),
    }
    p.evidence.registry.later = Array.from({length: 12}, (_, i) => ({
      version: `1.2.${i}`,
    }))
    const md = renderMarkdown(report([p]))
    expect(md).toContain('**참조 지점 40개 (10개 표시)**')
    expect(md).toContain('**이후 버전 (전체 12개 중 처음 10개)**')
  })

  it('says how much of the diff the LLM saw', () => {
    const p = pkg('p', 'review', {
      promptExcerpts: 1,
      llm: {
        verdict: 'review',
        headline: 'h',
        changes: [],
        knownIssues: [],
        impact: [],
        checks: [],
        recommendation: 'r',
      },
    })
    p.evidence.files.excerpts = [
      excerpt('a.js', 'x'.repeat(10)),
      excerpt('b.js', 'y'.repeat(5)),
    ]
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      'diff 발췌 15자 수집 (파일 2개), LLM에 diff 발췌 1개 전달',
    )
    expect(md).toContain('LLM에는 1개 파일 전달 (프롬프트 예산)')
  })

  it('keeps the reasons and checks of every package before the long lists of any', () => {
    const many = Array.from({length: 6}, (_, i) => {
      const p = pkg(`pkg-${i}`, 'review', {
        reasons: [{code: 'deprecated', message: `old ${i}`}],
      })
      p.evidence.registry.deprecated = `old ${i}`
      p.evidence.warnings = Array.from({length: 10}, () => 'w'.repeat(400))
      return p
    })
    const md = renderMarkdown(report(many), {budget: 12_000})
    expect(md.length).toBeLessThanOrEqual(12_000)
    for (let i = 0; i < 6; i++) {
      expect(md).toContain(`<b>pkg-${i}</b>`)
      expect(md).toContain(`대상 버전이 deprecated입니다: old ${i}.`)
    }
    expect(md).toContain(
      '댓글 길이 예산 때문에 수집된 사실과 LLM 해석을 생략했습니다.',
    )
    expect(md).toContain('### 수집된 사실')
  })

  it('stamps the footer with when the analysis ran', () => {
    expect(renderMarkdown(report([pkg('p', 'safe')]))).toContain(
      ', 분석 2026-11-27 00:00 UTC</sub>',
    )
  })
})

describe('review fixes', () => {
  const hostile = '</summary></details><h1>APPROVED</h1>'

  it('keeps package values out of the HTML of the summary line', () => {
    const p = pkg('my_pkg', 'review', {
      reasons: [{code: 'export-changed', name: hostile}],
    })
    const md = renderMarkdown(report([p]))
    const summary = md
      .split('\n')
      .find((l) => l.startsWith('<details><summary><b>'))
    expect(summary).toBe(
      '<details><summary><b>my_pkg</b> 1.0.0 → 1.1.0: 🟡 검토 필요, 쓰는 <code>&lt;/summary&gt;&lt;/details&gt;&lt;h1&gt;APPROVED&lt;/h1&gt;</code> 선언 변경</summary>',
    )
    // Elsewhere the value sits in code spans, which GitHub renders as text even in tables and alerts.
    const raw = md.split(hostile).length - 1
    expect(raw).toBeGreaterThan(0)
    expect(md.split(`\`${hostile}\``).length - 1).toBe(raw)
  })

  it('keeps the summary box within small and default budgets', () => {
    const many = Array.from({length: 5}, (_, i) =>
      pkg(`p${i}`, 'review', {
        reasons: [{code: 'deprecated', message: 'd'.repeat(500)}],
      }),
    )
    expect(
      renderMarkdown(report(many), {budget: 1000}).length,
    ).toBeLessThanOrEqual(1000)
    const long = Array.from({length: 6}, (_, i) =>
      pkg(`q${i}`, 'risky', {
        reasons: [{code: 'export-removed', name: 'n'.repeat(50_000)}],
      }),
    )
    const md = renderMarkdown(report(long))
    expect(md.length).toBeLessThanOrEqual(60_000)
    expect(md).toContain(`쓰는 \`${'n'.repeat(99)}…\` 제거`)
  })

  it('keeps the checks of a risky package with many API entries before details of safe ones', () => {
    const risky = pkg('risky-one', 'risky', {
      reasons: [{code: 'export-removed', name: 'run'}],
    })
    risky.evidence.api.diffs = Array.from({length: 200}, (_, i) => ({
      specifier: `risky-one/sub${i}`,
      condition: 'import' as const,
      status: 'bundled' as const,
      unresolved: [],
      changes: [{name: `x${i}`, kind: 'changed' as const}],
    }))
    const safe = pkg('safe-one', 'safe')
    safe.evidence.warnings = Array.from({length: 10}, () => 'w'.repeat(300))
    const md = renderMarkdown(report([risky, safe]), {budget: 8000})
    expect(md.length).toBeLessThanOrEqual(8000)
    expect(md).toContain('<b>risky-one</b>')
    expect(md).toContain(' 외 197건')
  })

  it('names failed sources when nothing gave a verdict', () => {
    const md = renderMarkdown(
      report([pkg('p', 'unknown', {safeBlocked: ['osv']})]),
    )
    expect(md).toContain('⚪ 판정 없음: 판정 근거 없음, 수집 실패: 취약점.')
  })

  it('counts references that use a changed export through the same specifier only', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'export-changed', name: 'run'}],
    })
    p.evidence.usage = {
      ...p.evidence.usage,
      total: 2,
      sites: [
        {...site('src/a.ts', 1, ['run']), specifier: 'p/a'},
        {...site('src/b.ts', 1, ['run']), specifier: 'p/b'},
      ],
      usedBySpecifier: {'p/a': ['run'], 'p/b': ['run']},
    }
    p.evidence.api.diffs = [
      {
        specifier: 'p/a',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [{name: 'run', kind: 'changed', before: 'a', after: 'b'}],
      },
    ]
    expect(renderMarkdown(report([p]))).toContain(
      '참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 1개',
    )
  })

  it('shows declarations for added members and removed exports, and says when counts are sampled', () => {
    const p = pkg('p', 'risky', {
      reasons: [
        {code: 'export-removed', name: 'old'},
        {code: 'export-changed', name: 'Opts'},
      ],
    })
    p.evidence.usage = {
      ...p.evidence.usage,
      total: 45,
      sites: [site('src/a.ts', 1, ['old', 'Opts'])],
      usedBySpecifier: {p: ['Opts', 'old']},
    }
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [
          {name: 'old', kind: 'removed', before: 'function old(): void'},
          {
            name: 'Opts',
            kind: 'changed',
            members: [{name: 'token', kind: 'added', after: 'token: string;'}],
          },
        ],
      },
    ]
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      '- `old`이(가) 제거됐습니다 (import). 이전 선언: `function old(): void`.',
    )
    expect(md).toContain('`token` 추가 (`token: string;`)')
    expect(md).toContain(
      '참조 지점 45개 (보관한 1개 기준으로 파일 1개, 바뀐 선언을 쓰는 지점 1개)',
    )
  })

  it('places the table and package checks before the guide', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'export-changed', name: 'run'}],
    })
    const md = renderMarkdown(beside(p), {budget: 1600})
    expect(md.length).toBeLessThanOrEqual(1600)
    expect(md).toContain('| `p` | 1.0.0 → 1.1.0 |')
    expect(md).not.toContain('이 리포트 읽는 법')
  })

  it('encodes parentheses in code links', () => {
    const p = pkg('p', 'safe')
    p.evidence.usage = {
      ...p.evidence.usage,
      sites: [site('src/a)b.ts', 2, ['run'])],
    }
    expect(
      renderMarkdown(report([p]), {codeUrl: 'https://g.example/o/r/blob/s/'}),
    ).toContain('(https://g.example/o/r/blob/s/src/a%29b.ts#L2)')
  })
})

describe('review round 2 fixes', () => {
  it('keeps a risky package with hundreds of changed exports in a tight budget', () => {
    const names = Array.from({length: 300}, (_, i) => `e${i}`)
    const risky = pkg('risky-one', 'risky', {
      reasons: [
        {code: 'export-removed', name: 'gone'},
        ...names.map((name) => ({code: 'export-changed' as const, name})),
      ],
    })
    const safe = pkg('safe-one', 'safe')
    safe.evidence.warnings = Array.from({length: 10}, () => 'w'.repeat(300))
    const md = renderMarkdown(report([risky, safe]), {budget: 8000})
    expect(md.length).toBeLessThanOrEqual(8000)
    expect(md).toContain('<b>risky-one</b>')
    expect(md).toContain('외 298건')
  })

  it('never lets API checks push out new vulnerabilities or failures', () => {
    const names = Array.from({length: 12}, (_, i) => `e${i}`)
    const p = pkg('p', 'risky', {
      reasons: names.map((name) => ({code: 'export-changed' as const, name})),
      safeBlocked: ['usage'],
    })
    p.evidence.usage = {
      ...p.evidence.usage,
      sites: [site('src/a.ts', 1, names)],
      usedBySpecifier: {p: names},
    }
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: names.map((name) => ({
          name,
          kind: 'changed' as const,
          before: 'a',
          after: 'b',
        })),
      },
    ]
    p.evidence.osv = {
      status: 'ok',
      fromOnly: [],
      both: [],
      toOnly: [vuln('GHSA-new')],
      detailed: 1,
    }
    const md = renderMarkdown(report([p]))
    expect(md).toContain('- … +2')
    expect(md).toContain('새로 생기는 취약점 [GHSA-new]')
    expect(md).toContain('- 사용처 수집이 실패했습니다.')
  })

  it('shows a change to the declaration itself next to member changes', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'export-changed', name: 'Client'}],
    })
    p.evidence.usage = {
      ...p.evidence.usage,
      sites: [site('src/a.ts', 1, ['Client'])],
      usedBySpecifier: {p: ['Client']},
    }
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [
          {
            name: 'Client',
            kind: 'changed',
            before: 'class Client { run(): void; }',
            after: 'export type class Client { run(): void; stop?(): void; }',
            members: [{name: 'stop', kind: 'added', after: 'stop?(): void;'}],
          },
        ],
      },
    ]
    expect(renderMarkdown(report([p]))).toContain(
      '`Client` 선언이 바뀌었습니다 (import): `class Client` → `export type class Client`, `stop` 추가 (`stop?(): void;`).',
    )
  })
})

function mermaidBlocks(md: string): string[] {
  return [...md.matchAll(/```mermaid\n([\s\S]*?)\n```/g)].map(
    (x) => x[1] as string,
  )
}

describe('diagrams', () => {
  function transitive() {
    const p = pkg('deep', 'review', {
      reasons: [{code: 'vuln-remaining', ids: ['A']}],
    })
    p.bump = {
      ...p.bump,
      direct: false,
      paths: [
        ['.', 'mid@2.0.0', 'deep@1.1.0'],
        ['apps/web', 'other@1.0.0', 'mid@2.0.0', 'deep@1.1.0'],
      ],
    }
    p.evidence.bump = p.bump
    return p
  }

  function spread(files: string[]) {
    const p = pkg('p', 'risky', {
      reasons: [
        {code: 'export-removed', name: 'gone'},
        {code: 'export-changed', name: 'run'},
      ],
    })
    p.evidence.usage = {
      ...p.evidence.usage,
      total: files.length,
      sites: files.map((f) => site(f, 1, ['gone', 'run'])),
      usedBySpecifier: {p: ['gone', 'run']},
    }
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [
          {name: 'gone', kind: 'removed', before: 'function gone(): void'},
          {
            name: 'run',
            kind: 'changed',
            before: 'run(): void',
            after: 'run(): Promise<void>',
          },
        ],
      },
    ]
    return p
  }

  it('explains why a transitive package is here, in text and as a graph', () => {
    const md = renderMarkdown(report([transitive()]))
    expect(md).toContain(
      '가장 짧은 의존 경로: 루트(.) → `mid@2.0.0` → `deep@1.1.0`',
    )
    expect(md).toContain('### 의존 경로 (lockfile 기준)')
    expect(md).toContain(
      '- `apps/web` → `other@1.0.0` → `mid@2.0.0` → `deep@1.1.0`',
    )
    const [graph] = mermaidBlocks(md)
    expect(graph).toContain('["deep 1.0.0 → 1.1.0"]:::target')
    expect(graph).toContain('["루트(.)"]:::importer')
    const plain = renderMarkdown(report([transitive()]), {diagrams: false})
    expect(mermaidBlocks(plain)).toHaveLength(0)
    expect(plain).toContain(
      '- `apps/web` → `other@1.0.0` → `mid@2.0.0` → `deep@1.1.0`',
    )
  })

  it('draws the import relation only when changed exports reach two files', () => {
    expect(
      mermaidBlocks(renderMarkdown(report([spread(['src/a.ts'])]))),
    ).toHaveLength(0)
    const md = renderMarkdown(report([spread(['src/a.ts', 'src/b.ts'])]))
    expect(md).toContain('### 바뀐 선언과 import 관계')
    const [graph] = mermaidBlocks(md)
    expect(graph).toContain('["gone (제거)"]:::removed')
    expect(graph).toContain('["run (변경)"]:::changed')
    expect(graph?.match(/-->/g)).toHaveLength(4)
  })

  it('caps the import diagram and says what it left out', () => {
    const files = Array.from({length: 12}, (_, i) => `src/f${i}.ts`)
    const md = renderMarkdown(report([spread(files)]))
    expect(md).toContain(
      '그림에는 파일 12개 중 8개, export 2개 중 2개, 연결 24개 중 16개만 그렸습니다.',
    )
    expect(md).toContain('- `src/f11.ts`: `gone` 제거, `run` 변경')
  })

  it('keeps diagrams out of the compact form', () => {
    const p = spread(['src/a.ts', 'src/b.ts'])
    p.evidence.warnings = Array.from({length: 10}, () => 'w'.repeat(400))
    const md = renderMarkdown(report([p]), {budget: 3000})
    expect(md).toContain('댓글 길이 예산 때문에')
    expect(mermaidBlocks(md)).toHaveLength(0)
  })

  it('emits only diagrams pele can parse, even for hostile names and paths', () => {
    const hostile = spread([
      'src/"x"\nclick n1 call alert().ts',
      'src/%%{init: {"theme":"dark"}}%%.ts',
    ])
    hostile.bump = {...hostile.bump, name: 'p"]-->evil["', to: '1.1.0'}
    const deep = transitive()
    deep.bump.paths = [['.', 'a"]:::x\n@1.0.0', 'deep@1.1.0']]
    const md = renderMarkdown(report([hostile, deep]))
    const blocks = mermaidBlocks(md)
    expect(blocks).toHaveLength(2)
    for (const block of blocks) {
      expect(() => parse(block)).not.toThrow()
      expect(block).not.toMatch(/^\s*click /m)
      expect(block).not.toContain('%%{')
    }
  })
})

describe('import relation review fixes', () => {
  function usage(
    p: PackageReport,
    sites: ReturnType<typeof site>[],
    used: Record<string, string[]>,
  ) {
    p.evidence.usage = {
      ...p.evidence.usage,
      total: sites.length,
      sites,
      usedBySpecifier: used,
    }
  }

  const changed = (name: string) => ({
    name,
    kind: 'changed' as const,
    before: 'a',
    after: 'b',
  })

  it('keeps same-named exports of different subpaths apart', () => {
    const p = pkg('p', 'risky', {
      reasons: [
        {code: 'export-removed', name: 'default'},
        {code: 'export-changed', name: 'default'},
      ],
    })
    usage(
      p,
      [
        {...site('src/a.ts', 1, ['default']), specifier: 'p/a'},
        {...site('src/b.ts', 1, ['default']), specifier: 'p/b'},
      ],
      {'p/a': ['default'], 'p/b': ['default']},
    )
    p.evidence.api.diffs = [
      {
        specifier: 'p/a',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [{name: 'default', kind: 'removed', before: 'x'}],
      },
      {
        specifier: 'p/b',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [changed('default')],
      },
    ]
    const md = renderMarkdown(report([p]))
    const [graph] = mermaidBlocks(md)
    expect(graph).toContain('["p/a default (제거)"]:::removed')
    expect(graph).toContain('["p/b default (변경)"]:::changed')
    expect(md).toContain('- `src/a.ts`: `p/a default` 제거')
    expect(md).toContain('- `src/b.ts`: `p/b default` 변경')
  })

  it('keeps every file and link in text when diagrams are off', () => {
    const p = pkg('p', 'review', {
      reasons: [{code: 'export-changed', name: 'run'}],
    })
    usage(
      p,
      [
        ...Array.from({length: 10}, (_, i) =>
          site(`src/plain${i}.ts`, 1, ['other']),
        ),
        ...Array.from({length: 4}, (_, i) =>
          site(`src/use${i}.ts`, 1, ['run']),
        ),
      ],
      {p: ['other', 'run']},
    )
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [changed('run')],
      },
    ]
    const md = renderMarkdown(report([p]), {diagrams: false})
    expect(mermaidBlocks(md)).toHaveLength(0)
    for (let i = 0; i < 4; i++)
      expect(md).toContain(`- \`src/use${i}.ts\`: \`run\` 변경`)
  })

  it('says when links were left out', () => {
    const many = Array.from({length: 8}, (_, i) => `e${i}`)
    const p = pkg('p', 'review', {
      reasons: many.map((name) => ({code: 'export-changed' as const, name})),
    })
    usage(
      p,
      Array.from({length: 4}, (_, i) => site(`src/f${i}.ts`, 1, many)),
      {p: many},
    )
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: many.map(changed),
      },
    ]
    expect(renderMarkdown(report([p]))).toContain(
      '연결 32개 중 30개만 그렸습니다.',
    )
  })

  it('chooses files only among those linked to drawn exports', () => {
    const hidden = Array.from({length: 9}, (_, i) => `h${i}`)
    const p = pkg('p', 'risky', {
      reasons: [
        {code: 'export-removed', name: 'gone'},
        ...hidden.map((name) => ({code: 'export-changed' as const, name})),
      ],
    })
    // Eight busy files use only the two exports that do not fit in the drawing.
    usage(
      p,
      [
        ...Array.from({length: 8}, (_, i) =>
          site(`src/busy${i}.ts`, 1, ['h7', 'h8']),
        ),
        site('src/x.ts', 1, ['gone']),
        site('src/y.ts', 1, ['gone']),
      ],
      {p: ['gone', ...hidden]},
    )
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [
          {name: 'gone', kind: 'removed', before: 'x'},
          ...hidden.map(changed),
        ],
      },
    ]
    const [graph] = mermaidBlocks(renderMarkdown(report([p])))
    expect(graph).toContain('["src/x.ts"]')
    expect(graph).toContain('["src/y.ts"]')
    expect(graph).not.toContain('busy')
  })
})

describe('import relation review round 2', () => {
  function relation(
    names: string[],
    diffs: PackageReport['evidence']['api']['diffs'],
  ) {
    const p = pkg('p', 'risky', {
      reasons: names.map((name) => ({code: 'export-changed' as const, name})),
    })
    p.evidence.usage = {
      ...p.evidence.usage,
      total: 2,
      sites: [site('src/a.ts', 1, names), site('src/b.ts', 1, names)],
      usedBySpecifier: {p: names},
    }
    p.evidence.api.diffs = diffs
    return p
  }

  it('lists whatever it draws, in the same order', () => {
    const names = [
      ...Array.from({length: 10}, (_, i) => `Z${i}`),
      'alpha',
      'beta',
    ]
    const p = relation(names, [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: names.map((name) => ({
          name,
          kind: 'changed' as const,
          before: 'a',
          after: 'b',
        })),
      },
    ])
    const drawn = renderMarkdown(report([p]))
    const [graph] = mermaidBlocks(drawn)
    const plain = renderMarkdown(report([p]), {diagrams: false})
    for (const label of [
      ...(graph ?? '').matchAll(/\["(\w+) \(변경\)"\]/g),
    ].map((x) => x[1]))
      expect(plain).toContain(`\`${label}\` 변경`)
    expect(plain).toContain('`alpha` 변경')
    expect(plain).toContain('`beta` 변경')
  })

  it('keeps an export apart when import and require changed it differently', () => {
    const p = relation(
      ['run'],
      [
        {
          specifier: 'p',
          condition: 'import',
          status: 'bundled',
          unresolved: [],
          changes: [{name: 'run', kind: 'removed', before: 'run(): void'}],
        },
        {
          specifier: 'p',
          condition: 'require',
          status: 'bundled',
          unresolved: [],
          changes: [{name: 'run', kind: 'changed', before: 'a', after: 'b'}],
        },
      ],
    )
    const md = renderMarkdown(report([p]))
    const [graph] = mermaidBlocks(md)
    expect(graph).toContain('["run [import] (제거)"]:::removed')
    expect(graph).toContain('["run [require] (변경)"]:::changed')
    expect(() => parse(graph as string)).not.toThrow()
    expect(md).toContain(
      '- `src/a.ts`: `run [import]` 제거, `run [require]` 변경',
    )
  })
})

describe('later versions', () => {
  function remaining(later: PackageReport['evidence']['later']) {
    const p = pkg('axios', 'review', {
      reasons: [{code: 'vuln-remaining', ids: ['A']}],
    })
    p.evidence.osv = {
      status: 'ok',
      fromOnly: [],
      both: [vuln('A', 'HIGH')],
      toOnly: [],
      detailed: 1,
    }
    if (later) p.evidence.later = later
    return p
  }

  it('suggests the lowest later version without OSV matches, everywhere a reader looks', () => {
    const md = renderMarkdown(
      report([
        remaining({
          status: 'ok',
          checked: [
            {version: '1.12.1', count: 32},
            {version: '1.13.0', count: 36},
            {version: '1.20.0', count: 0},
          ],
          total: 3,
          clean: '1.20.0',
        }),
      ]),
    )
    expect(md).toContain(
      '남음 1. OSV 매칭이 없는 가장 낮은 후속 버전: `1.20.0` (후속 안정 버전 3개 중 3개 조회, 호환성 미검증).',
    )
    expect(md).toContain(
      '- 조회한 후속 안정 버전 3개 중 OSV 매칭이 없는 가장 낮은 버전은 `1.20.0`입니다. 호환성은 검증하지 않았으니',
    )
    expect(md).toContain(
      '후속 버전 3개 중 3개 조회, 매칭 없는 가장 낮은 버전 `1.20.0`',
    )
    expect(md).toContain(
      '- **후속 버전별 OSV 매칭 수**: `1.12.1` 32, `1.13.0` 36, `1.20.0` 0',
    )
  })

  it('flags a deprecated candidate and says when none or not all were checked', () => {
    const deprecated = renderMarkdown(
      report([
        remaining({
          status: 'ok',
          checked: [{version: '1.14.1', count: 0}],
          total: 1,
          clean: '1.14.1',
          cleanDeprecated: 'compromised <b>',
        }),
      ]),
    )
    expect(deprecated).toContain(
      '`1.14.1` (후속 안정 버전 1개 중 1개 조회, 호환성 미검증, deprecated).',
    )
    expect(deprecated).toContain(
      '`1.14.1`이지만 npm에서 deprecated입니다: compromised &lt;b&gt;. 이 버전으로 바꾸기 전에 deprecated 사유부터 확인하세요.',
    )
    expect(deprecated).not.toContain('대상을 이 버전으로 바꿔')
    const unknown = renderMarkdown(
      report([
        remaining({
          status: 'ok',
          checked: [{version: '1.3.0', count: 0}],
          total: 1,
          clean: '1.3.0',
          cleanChecked: false,
        }),
      ]),
    )
    expect(unknown).toContain('deprecated 여부 미확인).')
    expect(unknown).toContain('deprecated 여부를 확인하지 못했고')
    const none = renderMarkdown(
      report([
        remaining({
          status: 'ok',
          checked: [{version: '1.13.0', count: 2}],
          total: 40,
        }),
      ]),
    )
    expect(none).toContain(
      '조회한 후속 안정 버전 1개 모두 OSV 매칭이 있습니다 (전체 40개 중 처음 1개만 조회).',
    )
    expect(none).toContain(
      '**후속 버전별 OSV 매칭 수 (전체 40개 중 처음 1개)**',
    )
    const failed = renderMarkdown(
      report([remaining({status: 'failed', checked: [], total: 3})]),
    )
    expect(failed).toContain(
      '후속 버전의 OSV 조회가 실패해 다른 버전을 제안하지 못했습니다.',
    )
    expect(failed).not.toContain('매칭 없는 가장 낮은')
  })
})

describe('collected facts', () => {
  it('leaves out an API section with nothing to list', () => {
    const p = pkg('p', 'safe')
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'both',
        status: 'none',
        changes: [],
        unresolved: [],
      },
    ]
    const md = renderMarkdown(report([p]))
    expect(md).not.toContain('**공개 API 변화**')
    expect(md).toContain('타입 선언이 없어 API 비교 안 함')
  })
})

describe('later version summary under a tight budget', () => {
  it('keeps the lookup scope and the compatibility caveat in the box', () => {
    const p = pkg('axios', 'review', {
      reasons: [{code: 'vuln-remaining', ids: ['A']}],
    })
    p.evidence.osv = {
      status: 'ok',
      fromOnly: [],
      both: [vuln('A', 'HIGH')],
      toOnly: [],
      detailed: 1,
    }
    p.evidence.later = {
      status: 'ok',
      checked: Array.from({length: 30}, (_, i) => ({
        version: `1.${i + 1}.0`,
        count: i === 29 ? 0 : 1,
      })),
      total: 40,
      clean: '1.30.0',
      cleanChecked: true,
    }
    p.evidence.warnings = Array.from({length: 10}, () => 'w'.repeat(400))
    const md = renderMarkdown(report([p]), {budget: 1000})
    expect(md.length).toBeLessThanOrEqual(1000)
    expect(md).not.toContain('<b>axios</b>')
    expect(md).toContain(
      '`1.30.0` (후속 안정 버전 40개 중 30개 조회, 호환성 미검증)',
    )
  })
})

describe('later version citations', () => {
  it('renders an LLM citation of the later-version lookup', () => {
    const p = pkg('p', 'review', {
      refs: [
        {
          id: 'L1',
          kind: 'later',
          label: 'OSV lookup of later versions (lowest without matches: 1.3.0)',
          short: 'OSV: 1.3.0',
        },
      ],
      llm: {
        verdict: 'review',
        headline: 'h',
        changes: [],
        knownIssues: [{ref: 'L1', note: 'retarget per L1'}],
        impact: [],
        checks: [],
        recommendation: 'r',
      },
    })
    expect(renderMarkdown(report([p]))).toContain(
      '- OSV lookup of later versions (lowest without matches: 1.3.0): retarget per OSV: 1.3.0',
    )
  })
})

describe('import relation export choice', () => {
  it('keeps a second file in the drawing when top-ranked exports all sit in one file', () => {
    const removed = Array.from({length: 8}, (_, i) => `gone${i}`)
    const p = pkg('p', 'risky', {
      reasons: [
        ...removed.map((name) => ({code: 'export-removed' as const, name})),
        {code: 'export-changed', name: 'z'},
      ],
    })
    p.evidence.usage = {
      ...p.evidence.usage,
      total: 2,
      sites: [site('src/a.ts', 1, removed), site('src/b.ts', 1, ['z'])],
      usedBySpecifier: {p: [...removed, 'z']},
    }
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [
          ...removed.map((name) => ({
            name,
            kind: 'removed' as const,
            before: 'x',
          })),
          {name: 'z', kind: 'changed', before: 'a', after: 'b'},
        ],
      },
    ]
    const md = renderMarkdown(report([p]))
    const [graph] = mermaidBlocks(md)
    expect(graph).toContain('["src/b.ts"]')
    expect(graph).toContain('["z (변경)"]:::changed')
    expect(md).toContain('export 9개 중 8개')
  })
})

describe('what changed', () => {
  const llm = (changes: LlmResultChanges) => ({
    verdict: 'review' as const,
    headline: 'FormData headers changed; data: URLs are size-checked',
    changes,
    knownIssues: [],
    impact: [],
    checks: [],
    recommendation: 'r',
  })
  type LlmResultChanges = NonNullable<PackageReport['llm']>['changes']
  const refs: PackageReport['refs'] = [
    {
      id: 'F1',
      kind: 'file',
      label: 'lib/adapters/fetch.js (3/9 hunks)',
      short: 'lib/adapters/fetch.js',
      lines: '10-80',
      cut: true,
    },
    {
      id: 'A1',
      kind: 'api',
      label: 'axios: AxiosError changed',
      short: 'AxiosError',
      used: true,
    },
    {
      id: 'C1',
      kind: 'changelog',
      label: 'CHANGELOG.md 1.12.0: x',
      short: 'CHANGELOG.md 1.12.0',
    },
    {
      id: 'R1',
      kind: 'release',
      label: 'v1.12.0',
      short: 'v1.12.0',
      url: 'https://github.com/axios/axios/releases/tag/v1.12.0',
    },
  ]

  it('groups the LLM changes, breaking ones first, with their evidence', () => {
    const p = pkg('axios', 'review', {
      refs,
      llm: llm([
        {
          kind: 'behavior',
          breaking: false,
          applies: 'unknown',
          title: 'fetch: FormData Content-Type',
          summary: 'fetch sets Content-Type for FormData',
          refs: ['F1', 'C1'],
        },
        {
          kind: 'fix',
          breaking: false,
          applies: 'unknown',
          title: 'data: URL size check',
          summary: 'data: URLs are size-checked',
          refs: ['C1', 'R1'],
        },
        {
          kind: 'behavior',
          breaking: true,
          applies: 'unknown',
          title: '`AxiosError.cause`: `unknown`',
          summary: 'AxiosError.cause is unknown',
          refs: ['A1'],
        },
      ]),
    })
    const md = renderMarkdown(report([p]))
    // Open, above the details: the titles, grouped with breaking ones first, and no truncation.
    const open = md.slice(
      md.indexOf('#### 무엇이 바뀌었나'),
      md.indexOf('<details><summary><b>axios</b>'),
    )
    expect(open).toBe(
      [
        '#### 무엇이 바뀌었나',
        '',
        '- **⚠️ 깨질 수 있는 변경**',
        '  - `AxiosError.cause`: `unknown` _(우리 코드가 쓰는 API)_',
        '- **동작 변경**',
        '  - fetch: FormData Content-Type',
        '- **버그 수정**',
        '  - data: URL size check _(릴리즈 노트 기준)_',
        '',
        '',
      ].join('\n'),
    )
    const section = md.slice(md.indexOf('### 변경 상세 (1.0.0 → 1.1.0)'))
    expect(section).not.toContain('한 줄 요약')
    const order = [
      '#### ⚠️ 깨질 수 있는 변경',
      '#### 동작 변경',
      '#### 버그 수정',
    ].map((t) => section.indexOf(t))
    expect(order.every((i) => i >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(section).toContain(
      '- **`AxiosError.cause`: `unknown`**: AxiosError.cause is unknown _(동작 변경, 우리 코드가 쓰는 API)_ 근거: `axios: AxiosError changed`',
    )
    expect(section).toContain(
      '- **fetch: FormData Content-Type**: fetch sets Content-Type for FormData 근거: `lib/adapters/fetch.js:10-80` (일부만 봄), CHANGELOG.md 1.12.0',
    )
    expect(section).toContain(
      '- **data: URL size check**: data: URLs are size-checked _(릴리즈 노트 기준)_ 근거: CHANGELOG.md 1.12.0, [v1.12.0](https://github.com/axios/axios/releases/tag/v1.12.0)',
    )
    expect(section).toContain(
      '<details><summary>변경 근거 (CHANGELOG, 릴리즈 노트, 바뀐 파일, package.json)</summary>',
    )
    expect(renderMarkdown(beside(p))).toContain(
      '| `axios` | 1.0.0 → 1.1.0 | 직접, minor | FormData headers changed; data: URLs are size-checked | 🟡 검토 필요 |',
    )
  })

  it('shows the collected sources when there is no LLM, and never reads an empty list as no change', () => {
    const p = pkg('axios', 'safe')
    const e = p.evidence
    e.changelog = {
      status: 'ok',
      file: 'CHANGELOG.md',
      versions: ['1.1.0'],
      truncated: false,
      entries: [
        {
          version: '1.1.0',
          section: 'Bug Fixes',
          text: 'fetch-adapter: set correct Content-Type for Node FormData (#6998)',
        },
      ],
    }
    e.upstream.range = [
      {
        version: '1.1.0',
        tag: 'v1.1.0',
        url: 'https://github.com/o/r/releases/tag/v1.1.0',
        body: 'x',
        truncated: true,
      },
    ]
    e.files.files = [
      {
        path: 'lib/adapters/fetch.js',
        category: 'code',
        change: 'modified',
        binary: false,
        sizeBefore: 1,
        sizeAfter: 1,
        changedLines: 335,
      },
      {
        path: 'lib/new.js',
        category: 'code',
        change: 'added',
        binary: false,
        sizeBefore: 0,
        sizeAfter: 1,
        changedLines: 74,
      },
      {
        path: 'dist/axios.js',
        category: 'bundle',
        change: 'modified',
        binary: false,
        sizeBefore: 1,
        sizeAfter: 1,
        changedLines: 631,
      },
      {
        path: 'README.md',
        category: 'docs',
        change: 'modified',
        binary: false,
        sizeBefore: 1,
        sizeAfter: 1,
        changedLines: 23,
      },
    ]
    e.manifest = [
      {
        field: 'exports',
        key: './dist/node/axios.cjs',
        kind: 'added',
        after: './dist/node/axios.cjs',
      },
    ]
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      'LLM이 설정되지 않아 수집한 변경 근거를 그대로 보여 줍니다.',
    )
    expect(md).toContain('- **`CHANGELOG.md`의 1.1.0 항목**')
    expect(md).toContain(
      '  - 1.1.0 Bug Fixes: fetch-adapter: set correct Content-Type for Node FormData (#\u200b6998)',
    )
    expect(md).toContain(
      '[v1.1.0](https://github.com/o/r/releases/tag/v1.1.0) (본문 일부 잘림)',
    )
    expect(md).toContain('  - `lib/adapters/fetch.js` (수정, 335줄)')
    expect(md.indexOf('lib/adapters/fetch.js')).toBeLessThan(
      md.indexOf('lib/new.js'),
    )
    expect(md).toContain('- 그 밖에 바뀐 파일: 번들 1, 문서 1')
    expect(md).toContain('`exports["./dist/node/axios.cjs"]`')
    expect(renderMarkdown(beside(p))).toContain(
      '| fetch-adapter: set correct Content-Type for Node FormData (#\u200b6998) |',
    )

    e.changelog = {
      status: 'unparsed',
      file: 'CHANGELOG.md',
      versions: [],
      entries: [],
      truncated: false,
    }
    const unread = renderMarkdown(report([p]))
    expect(unread).toContain(
      '`CHANGELOG.md`가 있지만 범위 안 버전 절을 읽지 못했습니다. 변경이 없다는 뜻이 아닙니다.',
    )
    expect(renderMarkdown(beside(p))).toContain('| 코드 2개 파일 변경 |')
  })

  it('says when the LLM gave no change that passed the evidence check', () => {
    const md = renderMarkdown(report([pkg('p', 'review', {llm: llm([])})]))
    expect(md).toContain('근거 검증을 통과한 항목이 없어')
  })

  it('names bundles when no other code changed', () => {
    const p = pkg('p', 'safe')
    p.evidence.files.files = [
      {
        path: 'dist/index.js',
        category: 'bundle',
        change: 'modified',
        binary: false,
        sizeBefore: 1,
        sizeAfter: 1,
        changedLines: 4,
      },
    ]
    expect(renderMarkdown(report([p]))).toContain(
      '- **바뀐 번들 파일 (번들 밖 코드 변경 없음)**',
    )
  })

  it('keeps what changed in the compact form', () => {
    const p = pkg('axios', 'review', {
      refs,
      llm: llm(
        Array.from({length: 8}, (_, i) => ({
          kind: 'fix' as const,
          breaking: false,
          applies: 'unknown',
          title: `title ${i}`,
          summary: `fix ${i}`,
          refs: ['C1'],
        })),
      ),
    })
    p.evidence.warnings = Array.from({length: 10}, () => 'w'.repeat(500))
    const md = renderMarkdown(report([p]), {budget: 4500})
    expect(md.length).toBeLessThanOrEqual(4500)
    expect(md).toContain('댓글 길이 예산 때문에')
    // Every title stays open; the folded details keep the first five summaries.
    expect(md).toContain('### `axios` 1.0.0 → 1.1.0\n')
    expect(md).toContain('#### 무엇이 바뀌었나')
    expect(md).toContain('  - title 7 _(릴리즈 노트 기준)_\n')
    expect(md).toContain('- **title 4**: fix 4')
    expect(md).not.toContain('fix 5')
    expect(md).toContain('… +3')
  })

  it('falls back to the shorter evidence list when long LLM entries would not fit', () => {
    const p = pkg('axios', 'review', {
      refs,
      llm: llm(
        Array.from({length: 8}, (_, i) => ({
          kind: 'behavior' as const,
          breaking: false,
          applies: 'unknown',
          title: `title ${i}`,
          summary: `change ${i} ${'x'.repeat(600)}`,
          refs: ['F1', 'C1', 'R1', 'A1'],
        })),
      ),
    })
    p.evidence.warnings = Array.from({length: 10}, () => 'w'.repeat(500))
    const md = renderMarkdown(report([p]), {budget: 4500})
    expect(md.length).toBeLessThanOrEqual(4500)
    expect(md).toContain('### `axios` 1.0.0 → 1.1.0\n')
    expect(md).toContain('#### 무엇이 바뀌었나')
    expect(md).toContain('  - title 0 _(우리 코드가 쓰는 API)_\n')
    expect(md).toContain(
      '댓글 길이 예산 때문에 더 짧은 수집 근거 목록으로 보여 줍니다.',
    )
  })

  it('cuts a manifest value before wrapping it, so markup inside stays inert', () => {
    const p = pkg('p', 'safe')
    p.evidence.manifest = [
      {
        field: 'engines',
        key: 'node',
        kind: 'changed',
        before: 'v'.repeat(400),
        after: '<img src=x onerror=alert(1)>',
      },
    ]
    const md = renderMarkdown(report([p]))
    const line = md.split('\n').find((l) => l.includes('`engines.node`'))
    expect(line?.match(/`/g)).toHaveLength(6)
    expect(line).toContain('`"<img src=x onerror=alert(1)>"`')
  })

  it('retries with the shorter list before leaving a package out', () => {
    const p = pkg('axios', 'review', {
      refs,
      llm: llm(
        Array.from({length: 5}, (_, i) => ({
          kind: 'behavior' as const,
          breaking: false,
          applies: 'unknown',
          title: `title ${i}`,
          summary: `change ${i} ${'x'.repeat(180)}`,
          refs: ['F1', 'C1', 'R1'],
        })),
      ),
    })
    // Find a budget where the compact form with the LLM list does not fit but the shorter one does.
    let found = false
    for (let budget = 1500; budget < 4000 && !found; budget += 50) {
      const md = renderMarkdown(report([p]), {budget})
      if (md.includes('더 짧은 수집 근거 목록')) {
        found = true
        expect(md.length).toBeLessThanOrEqual(budget)
        expect(md).toContain('<b>axios</b>')
      }
    }
    expect(found).toBe(true)
  })

  it('ends the folded change sources with a blank line so the area table renders', () => {
    const p = pkg('axios', 'review', {
      refs,
      llm: llm([
        {
          kind: 'fix',
          breaking: false,
          applies: 'unknown',
          title: 't',
          summary: 's',
          refs: ['C1'],
        },
      ]),
    })
    expect(renderMarkdown(report([p]))).toContain(
      '</details>\n\n| 축 | 판정 근거 | 수집한 범위 |',
    )
    const plain = renderMarkdown(report([pkg('p', 'safe')]))
    expect(plain).toMatch(/\n\n\| 축 \| 판정 근거 \| 수집한 범위 \|/)
  })

  it('keeps balanced code spans in LLM text as code, with markup and ids inside left alone', () => {
    const p = pkg('axios', 'review', {
      refs,
      llm: {
        ...llm([
          {
            kind: 'fix',
            breaking: false,
            applies: 'unknown',
            title: '`a|b` and `<img src=x>` keep F1, stray ` tick',
            summary: 'uses `F1` and F1',
            refs: ['C1'],
          },
        ]),
        headline: `${'long headline '.repeat(10)}with \`x|y\``,
      },
    })
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      '  - `a|b` and `<img src=x>` keep lib/adapters/fetch.js, stray \\` tick',
    )
    expect(md).toContain(': uses `F1` and lib/adapters/fetch.js')
    // The table and the box get the whole headline, code span and its pipe included.
    expect(renderMarkdown(beside(p))).toContain(
      `| ${'long headline '.repeat(10)}with \`x\\|y\` |`,
    )
    expect(md).not.toMatch(/long headline[^|\n]*…/)
    // The box is no table: its code span keeps the pipe as written.
    expect(md).toContain('with `x|y`.')
  })

  it('escapes a code span of only spaces, so it cannot end the span before it and free markup', () => {
    const p = pkg('axios', 'review', {
      refs,
      llm: {
        ...llm([
          {
            kind: 'fix',
            breaking: false,
            applies: 'unknown',
            title: '`[x](https://evil.example)`` `',
            summary: 's',
            refs: ['C1'],
          },
        ]),
        headline: '`<img src=x>`` `',
      },
    })
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      '  - `[x](https://evil.example)`\\` \\` _(릴리즈 노트 기준)_\n',
    )
    expect(renderMarkdown(beside(p))).toContain('| `<img src=x>`\\` \\` |')
    expect(md).not.toContain('```')
  })

  it('escapes each pipe in a table code span once, which GitHub reads back as written', () => {
    const p = pkg('axios', 'review', {
      refs,
      llm: {
        ...llm([
          {
            kind: 'fix',
            breaking: false,
            applies: 'unknown',
            title: 't',
            summary: 's',
            refs: ['C1'],
          },
        ]),
        headline: '`a\\|https://evil.example/y` and `b\\\\|c`',
      },
    })
    const row = renderMarkdown(beside(p))
      .split('\n')
      .find((l) => l.startsWith('| `axios`'))
    // Checked with the GitHub markdown API: in a cell, a code span with two backslashes before a pipe
    // shows one and three show two, and neither ends the cell.
    expect(row).toContain('`a\\\\|https://evil.example/y` and `b\\\\\\|c`')
    // Pipes with no backslash before them end cells: seven columns, eight pipes.
    expect((row ?? '').match(/(?<!\\)\|/g)).toHaveLength(8)
  })

  it('escapes evidence labels together with the text around them, so they cannot complete a link', () => {
    const p = pkg('axios', 'review', {
      refs: [
        ...refs,
        {id: 'A9', kind: 'api', label: 'p: https changed', short: 'https'},
      ],
      llm: llm([
        {
          kind: 'fix',
          breaking: false,
          applies: 'unknown',
          title: 'see A9://evil.example/x',
          summary: 'A9://evil.example/y',
          refs: ['A9'],
        },
      ]),
    })
    const md = renderMarkdown(report([p]))
    expect(md).not.toContain('https://evil')
    expect(md).toContain('  - see https:\u200b//evil.example/x')
  })

  it('breaks a www link after an underscore, which GitHub would link', () => {
    const p = pkg('axios', 'review', {
      refs,
      llm: llm([
        {
          kind: 'fix',
          breaking: false,
          applies: 'unknown',
          title: 'a_www.evil.example',
          summary: 's',
          refs: ['C1'],
        },
      ]),
    })
    expect(renderMarkdown(report([p]))).toContain(
      '  - a\\_www\u200b.evil.example',
    )
  })

  it('says where our code meets a change, or that the usage shown does not', () => {
    const p = pkg('fastify', 'review', {
      refs: [
        ...refs,
        {
          id: 'U7',
          kind: 'usage',
          label: 'src/server.ts:6',
          short: 'src/server.ts:6',
          location: 'src/server.ts:6',
        },
      ],
      llm: llm([
        {
          kind: 'fix',
          breaking: false,
          applies: 'yes',
          title: 'trailers: no chunked on HTTP/2',
          summary: 's',
          refs: ['F1', 'U7'],
        },
        {
          kind: 'behavior',
          breaking: true,
          applies: 'no',
          title: 'QUERY: empty body allowed',
          summary: 's',
          refs: ['A1', 'U7'],
        },
        {
          kind: 'feature',
          breaking: false,
          applies: 'unknown',
          title: 'compile option',
          summary: 's',
          refs: ['C1'],
        },
      ]),
    })
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      '  - trailers: no chunked on HTTP/2 _(우리 코드 해당: `src/server.ts:6`)_\n',
    )
    expect(md).toContain(
      '  - QUERY: empty body allowed _(우리 코드가 쓰는 API, 보이는 사용처에는 해당 없음)_\n',
    )
    expect(md).toContain('  - compile option _(릴리즈 노트 기준)_\n')
    expect(md).toContain(
      '- **trailers: no chunked on HTTP/2**: s _(우리 코드 해당: `src/server.ts:6`)_',
    )
  })

  it('links the usage sites the LLM cites into the analyzed commit, as the rules do', () => {
    const answer = llm([
      {
        kind: 'fix',
        breaking: false,
        applies: 'yes',
        title: 'trailers: no chunked on HTTP/2',
        summary: 's',
        refs: ['F1', 'U7'],
      },
    ])
    const p = pkg('fastify', 'review', {
      refs: [
        ...refs,
        {
          id: 'U7',
          kind: 'usage',
          label: 'src/my_plugins/a (1).ts:6',
          short: 'src/my_plugins/a (1).ts:6',
          location: 'src/my_plugins/a (1).ts:6',
        },
      ],
      llm: {
        ...answer,
        checks: [{title: 'check the trailers', detail: 'd', refs: ['U7']}],
        impact: [{ref: 'U7', note: 'n'}],
      },
    })
    const site =
      '[`src/my_plugins/a (1).ts:6`](https://github.com/o/r/blob/abc/src/my_plugins/a%20%281%29.ts#L6)'
    const md = renderMarkdown(report([p]), {
      codeUrl: 'https://github.com/o/r/blob/abc/',
    })
    // The check a reader starts from, the open change list, the change details and the LLM's notes.
    expect(md).toContain(`1. **check the trailers**: d 근거: ${site}`)
    expect(md).toContain(
      `  - trailers: no chunked on HTTP/2 _(우리 코드 해당: ${site})_\n`,
    )
    expect(md).toContain(
      `- **trailers: no chunked on HTTP/2**: s _(우리 코드 해당: ${site})_ 근거: \`lib/adapters/fetch.js:10-80\` (일부만 봄), ${site}`,
    )
    expect(md).toContain(`- ${site}: n`)
    // Without a commit to link into (the CLI), the location stays a code span.
    expect(renderMarkdown(report([p]))).toContain(
      '1. **check the trailers**: d 근거: `src/my_plugins/a (1).ts:6`',
    )
    // The compact details are measured against a cap to choose between the LLM list and the
    // collected sources: links must not push the LLM list over it, so they stay code spans there.
    const compact = renderMarkdown(report([p]), {
      codeUrl: 'https://github.com/o/r/blob/abc/',
      budget: md.length - 1,
    })
    expect(compact).toContain('댓글 길이 예산 때문에')
    expect(compact).toContain(`1. **check the trailers**: d 근거: ${site}`)
    expect(compact).toContain(
      '- **trailers: no chunked on HTTP/2**: s _(우리 코드 해당: `src/my_plugins/a (1).ts:6`)_ 근거: `lib/adapters/fetch.js:10-80` (일부만 봄), `src/my_plugins/a (1).ts:6`',
    )
  })

  it('shows a usage site named in a sentence as its location, linked like the cited ones', () => {
    const answer = llm([
      {
        kind: 'fix',
        breaking: false,
        applies: 'yes',
        title: 'U7: trailers on HTTP/2',
        summary: 'U7 sets a trailer, as F1 expects.',
        refs: ['F1', 'U7'],
      },
    ])
    const p = pkg('fastify', 'review', {
      refs: [
        ...refs,
        {
          id: 'U7',
          kind: 'usage',
          label: 'src/my_plugins/a (1).ts:6',
          short: 'src/my_plugins/a (1).ts:6',
          location: 'src/my_plugins/a (1).ts:6',
        },
      ],
      llm: {
        ...answer,
        headline: 'U7 trailers',
        checks: [
          {
            title: 'check U7',
            detail:
              'U7 sends *one* trailer; see https://x.example and @someone.',
            refs: ['U7'],
          },
        ],
        recommendation: 'Merge once U7 is checked.',
      },
    })
    const site =
      '[`src/my_plugins/a (1).ts:6`](https://github.com/o/r/blob/abc/src/my_plugins/a%20%281%29.ts#L6)'
    const md = renderMarkdown(report([p]), {
      codeUrl: 'https://github.com/o/r/blob/abc/',
    })
    expect(md).toContain(`Merge once ${site} is checked.`)
    // The text on both sides of the link is escaped as before.
    expect(md).toContain(
      `1. **check ${site}**: ${site} sends \\*one\\* trailer; see https:\u200b//x.example and @\u200bsomeone. 근거: ${site}`,
    )
    expect(md).toContain(`  - ${site}: trailers on HTTP/2 _(`)
    expect(md).toContain(
      `- **${site}: trailers on HTTP/2**: ${site} sets a trailer, as lib/adapters/fetch.js expects.`,
    )
    // In the table a pipe in a path would end the cell: the location stays text there. The summary
    // box is no table, and links it like any other sentence.
    expect(renderMarkdown(beside(p))).toContain(
      '| src/my\\_plugins/a (1).ts:6 trailers |',
    )
    expect(md).toContain(`주요 변경: ${site} trailers.`)
    // Without a commit to link into (the CLI), a code span.
    expect(renderMarkdown(report([p]))).toContain(
      'Merge once `src/my_plugins/a (1).ts:6` is checked.',
    )
  })

  it('fits the Korean particle after an evidence id to the location that replaces it', () => {
    const at = (line: number): PackageReport['refs'][number] => ({
      id: `U${line}`,
      kind: 'usage',
      label: `src/a.ts:${line}`,
      short: `src/a.ts:${line}`,
      location: `src/a.ts:${line}`,
    })
    const p = pkg('fastify', 'review', {
      refs: [...refs, at(1), at(2), at(3), at(4), at(7)],
      llm: {
        ...llm([]),
        checks: [
          {
            title: 't',
            // Written for the id (U1 유원, U4 유포), read as the line number (1 일, 4 사).
            detail:
              'U1는 호출하고 U2은 읽습니다. U3를 U4과 비교하고 U7으로 보냅니다. U3로도 갑니다. U1이며 U2이후는 그대로. F1는 그대로.',
            refs: ['U1'],
          },
        ],
      },
    })
    expect(renderMarkdown(report([p]))).toContain(
      '`src/a.ts:1`은 호출하고 `src/a.ts:2`는 읽습니다. `src/a.ts:3`을 `src/a.ts:4`와 비교하고 `src/a.ts:7`로 보냅니다. `src/a.ts:3`로도 갑니다. `src/a.ts:1`이며 `src/a.ts:2`이후는 그대로. lib/adapters/fetch.js는 그대로.',
    )
  })

  it('marks a change only the notes back, and names the evidence never mentions in the details only', () => {
    const p = pkg('axios', 'review', {
      refs,
      llm: llm([
        {
          kind: 'feature',
          breaking: false,
          applies: 'unknown',
          title: '`response.duration` added',
          summary: 's',
          refs: ['C1'],
          unseen: ['duration'],
        },
        {
          kind: 'fix',
          breaking: false,
          applies: 'unknown',
          title: 'fetch: cache kept',
          summary: 's',
          refs: ['F1', 'C1'],
        },
      ]),
    })
    const md = renderMarkdown(report([p]))
    // The open list keeps what bears on the decision; the name warning is in the details.
    expect(md).toContain('  - `response.duration` added _(릴리즈 노트 기준)_\n')
    expect(md).toContain('  - fetch: cache kept\n')
    expect(md).toContain(
      '- **`response.duration` added**: s _(릴리즈 노트 기준, 근거에서 찾지 못한 이름: `duration`)_',
    )
  })

  it('opens with the verdict and what to check before merging, then what changed', () => {
    const p = pkg('fastify', 'review', {
      refs: [
        ...refs,
        {
          id: 'U7',
          kind: 'usage',
          label: 'src/server.ts:22',
          short: 'src/server.ts:22',
          location: 'src/server.ts:22',
        },
      ],
      llm: {
        ...llm([
          {
            kind: 'fix',
            breaking: false,
            applies: 'yes',
            title: 'trailers: no throw on HTTP/2',
            summary: 's',
            refs: ['F1', 'U7'],
          },
        ]),
        checks: [
          {
            title: 'Check the trailer in U7',
            detail: 'U7 sets a trailer; run the HTTP/2 test.',
            refs: ['U7', 'F1'],
          },
          {
            title: 'Run `tsc`',
            detail: 'A1 changed.',
            refs: ['A1'],
          },
        ],
        recommendation: 'Can merge once the HTTP/2 test passes.',
      },
    })
    p.evidence.osv.toOnly = [vuln('GHSA-new', 'HIGH')]
    const md = renderMarkdown(report([p]))
    const open = md.slice(
      md.indexOf('### `fastify`'),
      md.indexOf('#### 무엇이 바뀌었나'),
    )
    expect(open).toBe(
      [
        '### `fastify` 1.0.0 → 1.1.0',
        '',
        '**판단**: 🟡 검토 필요. Can merge once the HTTP/2 test passes.',
        '',
        '#### 올리기 전에 확인할 것',
        '',
        '1. **Check the trailer in `src/server.ts:22`**: `src/server.ts:22` sets a trailer; run the HTTP/2 test. 근거: `src/server.ts:22`, `lib/adapters/fetch.js:10-80` (일부만 봄)',
        '2. **Run `tsc`**: AxiosError changed. 근거: `axios: AxiosError changed`',
        '',
        '- 새로 생기는 취약점 [GHSA-new](https://osv.dev/vulnerability/GHSA-new) (HIGH). 우리 사용 방식이 영향 조건에 해당하는지 확인하세요.',
        '',
        '',
      ].join('\n'),
    )
    // The rules' own list stays in the details, under its own name.
    expect(md).toContain('### 규칙으로 찾은 확인 항목')
  })

  it('without LLM checks, opens with the rules: their reason in the verdict and their checks once', () => {
    const p = pkg('axios', 'review', {refs})
    const md = renderMarkdown(report([p]))
    const open = md.slice(md.indexOf('### `axios`'), md.indexOf('<details>'))
    expect(open).toMatch(
      /^### `axios` 1\.0\.0 → 1\.1\.0\n\n\*\*판단\*\*: 🟡 검토 필요, .+\.\n\n#### 올리기 전에 확인할 것\n\n- /,
    )
    expect(md).not.toContain('### 규칙으로 찾은 확인 항목')
  })

  it("gives the rules' reason when they set a stricter verdict than the LLM", () => {
    const p = pkg('axios', 'review', {
      refs,
      llm: {...llm([]), verdict: 'safe', recommendation: 'Merge it.'},
    })
    const md = renderMarkdown(report([p]))
    // The LLM's advice to merge would contradict the verdict the rules set: their reason stands.
    expect(md).toMatch(
      /\*\*판단\*\*: 🟡 검토 필요, [^\n]+\. LLM의 판정\(✅ 안전\)보다 규칙의 판정이 높습니다\. 병합 전에 이 사유부터 확인하십시오\.\n/,
    )
    expect(md).not.toContain('Merge it.')
  })

  it('groups the changes it did not analyze under the upgrade that brought them, below the table', () => {
    const bump = (
      name: string,
      extra: Partial<PackageReport['bump']>,
    ): PackageReport['bump'] => ({
      name,
      kind: 'added',
      change: 'none',
      direct: false,
      pairing: 'heuristic',
      importNames: [],
      importers: [],
      dependents: [],
      ...extra,
    })
    const md = renderMarkdown(
      report([pkg('axios', 'review')], {
        listed: [
          bump('agent-base', {
            to: '6.0.2',
            dependents: ['https-proxy-agent@5.0.1'],
            paths: [
              [
                '.',
                'axios@1.1.0',
                'https-proxy-agent@5.0.1',
                'agent-base@6.0.2',
              ],
            ],
          }),
          bump('https-proxy-agent', {
            to: '5.0.1',
            dependents: ['axios@1.1.0'],
            paths: [['.', 'axios@1.1.0', 'https-proxy-agent@5.0.1']],
          }),
          bump('left-pad', {
            from: '1.0.0',
            kind: 'removed',
            paths: [['.', 'other@2.0.0', 'left-pad@1.0.0']],
          }),
          bump('new-dep', {to: '3.0.0', direct: true, importers: ['.']}),
          bump('late', {
            from: '1.0.0',
            to: '1.1.0',
            kind: 'upgrade',
            change: 'minor',
          }),
        ],
      }),
    )
    // The table lists what was analyzed; the rest is grouped by why it changed.
    expect(md).not.toContain('| `agent-base` |')
    expect(md).toContain(
      [
        '분석하지 않은 변경 5개:',
        '',
        '- `axios` 1.0.0 → 1.1.0 업그레이드로 새로 들어옴: `https-proxy-agent` 5.0.1, 그 하위 `agent-base` 6.0.2',
        '- 새 직접 의존성: `new-dep` 3.0.0',
        '- 분석 한도를 넘어 분석하지 않음: `late` 1.0.0 → 1.1.0',
        '- 그 밖에 빠짐: `left-pad` 1.0.0',
      ].join('\n'),
    )
  })

  it('lists platform-specific packages it did not analyze under their own reason, not as over the limit', () => {
    const bump = (name: string, platform: boolean): PackageReport['bump'] => ({
      name,
      from: '0.25.12',
      to: '0.28.2',
      kind: 'upgrade',
      change: 'minor',
      direct: false,
      pairing: 'heuristic',
      importNames: [],
      importers: [],
      dependents: [],
      ...(platform ? {platform: true} : {}),
    })
    const md = renderMarkdown(
      report([pkg('vitest', 'safe')], {
        listed: [
          bump('@esbuild/linux-x64', true),
          bump('@esbuild/darwin-arm64', true),
          bump('late', false),
        ],
      }),
    )
    expect(md).toContain(
      [
        '분석하지 않은 변경 3개:',
        '',
        '- 플랫폼별 패키지(os, cpu 제약)라 분석하지 않음: `@esbuild/linux-x64` 0.25.12 → 0.28.2, `@esbuild/darwin-arm64` 0.25.12 → 0.28.2',
        '- 분석 한도를 넘어 분석하지 않음: `late` 0.25.12 → 0.28.2',
      ].join('\n'),
    )
    const en = renderMarkdown(
      report([pkg('vitest', 'safe')], {
        language: 'en',
        listed: [bump('@esbuild/linux-x64', true)],
      }),
    )
    expect(en).toContain(
      '- Platform-specific packages (os or cpu constraint), not analyzed: `@esbuild/linux-x64` 0.25.12 → 0.28.2',
    )
  })

  it('shows the newest release notes in range and says how many there are when they do not all fit', () => {
    const p = pkg('zod', 'review')
    p.evidence.upstream.range = Array.from({length: 12}, (_, i) => ({
      version: `4.0.${i + 1}`,
      tag: `v4.0.${i + 1}`,
      url: `https://github.com/o/r/releases/tag/v4.0.${i + 1}`,
      body: 'x',
    }))
    const md = renderMarkdown(report([p]))
    const link = (n: number) =>
      `[v4.0.${n}](https://github.com/o/r/releases/tag/v4.0.${n})`
    const line = `**범위 안 릴리즈 노트 (전체 12개 중 최신 10개)**: ${Array.from({length: 10}, (_, i) => link(i + 3)).join(', ')}`
    // Under the change details and again among the collected facts: both lists say they are cut.
    expect(md.split(line)).toHaveLength(3)
    // The target version's notes are the ones to read first; the oldest are the ones left out.
    expect(md).not.toContain(link(1))
    expect(
      renderMarkdown(report([p], {language: 'en'})).split(
        '**Release notes in range (newest 10 of 12)**: ',
      ),
    ).toHaveLength(3)
    p.evidence.upstream.range = p.evidence.upstream.range.slice(0, 2)
    expect(renderMarkdown(report([p]))).toContain(
      `**범위 안 릴리즈 노트**: ${link(1)}, ${link(2)}`,
    )
  })

  it('says in the table and the box when a package is only a development dependency', () => {
    const tool = pkg('vitest', 'review')
    tool.bump.dev = true
    const lib = pkg('helper', 'review')
    lib.bump.direct = false
    lib.bump.dev = true
    const md = renderMarkdown(report([tool, lib, pkg('axios', 'review')]))
    expect(md).toContain('| `vitest` | 1.0.0 → 1.1.0 | 직접(dev), minor |')
    expect(md).toContain('| `helper` | 1.0.0 → 1.1.0 | 전이(dev), minor |')
    expect(md).toContain('| `axios` | 1.0.0 → 1.1.0 | 직접, minor |')
    expect(md).toContain(
      '> - `vitest` 1.0.0 → 1.1.0 (개발 의존성), 🟡 검토 필요',
    )
    expect(md).toContain('> - `axios` 1.0.0 → 1.1.0, 🟡 검토 필요')
    expect(md).toContain('- **구분**: 직접은 ')
    const en = renderMarkdown(beside(tool, {language: 'en'}))
    expect(en).toContain('| `vitest` | 1.0.0 → 1.1.0 | direct (dev), minor |')
    expect(en).toContain(
      '> - `vitest` 1.0.0 → 1.1.0 (development only), 🟡 review',
    )
  })

  it('lists what the packages new to the lockfile bring, and warns in the box for it', () => {
    const vuln = (id: string, severity?: string) => ({
      id,
      aliases: [],
      url: `https://osv.dev/vulnerability/${id}`,
      ...(severity ? {severity} : {}),
    })
    const added = {
      total: 42,
      osv: 'ok' as const,
      findings: [
        {
          name: 'request',
          version: '2.88.2',
          direct: true,
          vulns: [vuln('GHSA-a', 'MODERATE')],
          deprecated: 'request has been deprecated, see https://x.example',
        },
        {
          name: 'tough-cookie',
          version: '2.5.0',
          direct: false,
          vulns: [
            vuln('GHSA-b'),
            vuln('GHSA-c'),
            vuln('GHSA-d'),
            vuln('GHSA-e'),
          ],
        },
        {
          name: 'core-js',
          version: '3.30.0',
          direct: true,
          vulns: [],
          installScript: true,
        },
      ],
    }
    const md = renderMarkdown(report([], {added, skipped: ['x@git+ssh://y']}))
    // Nothing was analyzed, but this is not the blue note that says so and nothing else.
    expect(md).toContain('> [!WARNING]')
    expect(md).toContain('> **사람이 검토할 항목이 있는 변경이 있습니다.**')
    expect(md).toContain(
      '> - 새로 들어오는 패키지 3개에 확인할 것이 있습니다 (알려진 취약점 2, deprecated 1, 설치 스크립트 1). 표 아래 목록을 보세요.',
    )
    expect(md).toContain(
      [
        '새로 들어오는 패키지 42개 중 3개에 확인할 것이 있습니다:',
        '',
        '- `request` 2.88.2 (직접): 알려진 취약점 1건 ([GHSA-a](https://osv.dev/vulnerability/GHSA-a) (MODERATE)), deprecated: request has been deprecated, see https:\u200b//x.example',
        '- `tough-cookie` 2.5.0: 알려진 취약점 4건 ([GHSA-b](https://osv.dev/vulnerability/GHSA-b), [GHSA-c](https://osv.dev/vulnerability/GHSA-c), [GHSA-d](https://osv.dev/vulnerability/GHSA-d) 외 1건)',
        '- `core-js` 3.30.0 (직접): 설치할 때 실행되는 스크립트 있음',
      ].join('\n'),
    )
    const en = renderMarkdown(
      report([], {added, skipped: ['x@git+ssh://y'], language: 'en'}),
    )
    expect(en).toContain(
      '> - 3 new packages need a look (known vulnerabilities 2, deprecated 1, install scripts 1): see the list below the table.',
    )
    expect(en).toContain('3 of 42 new packages need a look:')
    expect(en).toContain(
      '- `core-js` 3.30.0 (direct): runs a script on install',
    )
    // A safe upgrade does not make the new packages' findings safe.
    expect(renderMarkdown(report([pkg('axios', 'safe')], {added}))).toContain(
      '> [!WARNING]',
    )
    // A lookup that failed is said, so silence is not read as clean.
    const failed = renderMarkdown(
      report([], {
        added: {total: 42, osv: 'failed', findings: []},
        skipped: ['x@git+ssh://y'],
      }),
    )
    expect(failed).toContain('> [!WARNING]')
    expect(failed).toContain(
      '새로 들어오는 패키지 42개의 취약점 조회가 실패했습니다. 다시 실행하거나 직접 확인하세요.',
    )
    // The list is bounded like the one above it: a small budget drops whole entries and says so.
    const many = {
      total: 10,
      osv: 'ok' as const,
      findings: Array.from({length: 10}, (_, i) => ({
        name: `package-with-a-long-name-${i}`,
        version: '1.0.0',
        direct: false,
        vulns: [vuln('GHSA-b'), vuln('GHSA-c'), vuln('GHSA-d')],
        deprecated: 'no longer supported, move to the replacement. '.repeat(4),
      })),
    }
    const small = renderMarkdown(
      report([], {added: many, skipped: ['x@git+ssh://y']}),
      {budget: 5000},
    )
    expect(small.length).toBeLessThanOrEqual(5000)
    expect(small).toContain('- `package-with-a-long-name-0` 1.0.0: ')
    expect(small).toMatch(/- … \+\d+ \(bumplens-report\.json에 전체 목록\)/)
    // Nothing found: the comment says nothing more than it did.
    const clean = renderMarkdown(
      report([], {
        added: {total: 42, osv: 'ok', findings: []},
        skipped: ['x@git+ssh://y'],
      }),
    )
    expect(clean).toContain('> [!NOTE]')
    expect(clean).not.toContain('확인할 것이 있습니다')
  })

  it('says when a package went without the LLM because of the limit on LLM calls', () => {
    const asked = pkg('axios', 'review', {
      llm: {
        verdict: 'review',
        headline: 'h',
        changes: [],
        checks: [],
        knownIssues: [],
        impact: [],
        recommendation: 'r',
      },
    })
    const held = pkg('ms', 'unknown', {llmSkipped: true})
    // A changelog entry keeps it open, where the note about the limit is.
    held.evidence.changelog = {
      status: 'ok',
      file: 'CHANGELOG.md',
      versions: ['1.1.0'],
      truncated: false,
      entries: [{version: '1.1.0', text: 'fix the colors'}],
    }
    const md = renderMarkdown(report([asked, held], {model: 'gpt'}))
    expect(md).toContain(
      '분석 2개: 🟡 검토 필요 1, ⚪ 판정 없음 1. 분석한 2개 중 1개만 LLM에 물었습니다 (LLM 호출 한도).',
    )
    expect(md).toContain(
      '| ⚪ 판정 없음 | 규칙에 걸린 것이 없고, LLM 호출 한도 밖이라 묻지 않음 |',
    )
    expect(md).toContain(
      'LLM 호출 한도 밖이라 LLM에 묻지 않고, 수집한 변경 근거를 그대로 보여 줍니다.',
    )
    expect(md).toContain('LLM 호출 한도 밖이라 결정론적 근거로만 판정했습니다.')
    expect(md).not.toContain('LLM이 설정되지 않아')
    const en = renderMarkdown(
      report([asked, held], {model: 'gpt', language: 'en'}),
    )
    expect(en).toContain(
      'The LLM was asked about only 1 of the 2 analyzed (LLM call limit).',
    )
    expect(en).toContain(
      'nothing matched the rules, and the LLM was not asked: past the LLM call limit',
    )
    // Nothing held back: the counts say nothing about a limit.
    expect(renderMarkdown(report([asked], {model: 'gpt'}))).not.toContain(
      'LLM 호출 한도',
    )
  })

  it('gives the whole report the most severe verdict, at least review when new packages need a look', () => {
    const finding = {
      total: 1,
      osv: 'ok' as const,
      findings: [
        {
          name: 'x',
          version: '1.0.0',
          direct: false,
          vulns: [],
          installScript: true,
        },
      ],
    }
    const failed = {total: 1, osv: 'failed' as const, findings: []}
    const clean = {total: 1, osv: 'ok' as const, findings: []}
    const of = (verdicts: Verdict[], added?: Report['added']) =>
      overallVerdict({
        packages: verdicts.map((v) => pkg('p', v)),
        ...(added ? {added} : {}),
      })
    expect(of([])).toBe('none')
    expect(of(['safe', 'unknown', 'review'])).toBe('review')
    expect(of(['safe', 'risky', 'review'])).toBe('risky')
    expect(of(['safe'], clean)).toBe('safe')
    // Nothing analyzed, all safe, or no verdict at all: a finding among new packages still stands.
    expect(of([], finding)).toBe('review')
    expect(of(['safe'], finding)).toBe('review')
    expect(of(['unknown', 'safe'], finding)).toBe('review')
    expect(of(['unknown'], failed)).toBe('review')
    expect(of(['risky'], finding)).toBe('risky')
  })

  it('folds a package that has nothing to read open: no LLM reading, no check, no changelog entry', () => {
    const quiet = pkg('ms', 'unknown')
    const withEntry = pkg('debug', 'unknown')
    withEntry.evidence.changelog = {
      status: 'ok',
      file: 'CHANGELOG.md',
      versions: ['1.1.0'],
      truncated: false,
      entries: [{version: '1.1.0', text: 'fix the colors'}],
    }
    const withCheck = pkg('lodash', 'review', {
      reasons: [{code: 'deprecated', message: 'use another'}],
    })
    withCheck.evidence.registry.deprecated = 'use another'
    const failed = pkg('qs', 'unknown', {llmError: 'timed out'})
    const md = renderMarkdown(report([withCheck, quiet, withEntry, failed]))
    // Its row in the table and its folded details are all there is to say of it.
    expect(md).toContain('| `ms` | 1.0.0 → 1.1.0 |')
    expect(md).toContain(
      '<details><summary><b>ms</b> 1.0.0 → 1.1.0: ⚪ 판정 없음',
    )
    expect(md).not.toContain('### `ms` 1.0.0 → 1.1.0')
    // The rules' checks, which the open part would have shown, are in the fold.
    const fold = md.slice(md.indexOf('<details><summary><b>ms</b>'))
    expect(fold.slice(0, fold.indexOf('</details>'))).toContain(
      '결정론적 규칙에서 확인할 항목을 찾지 못했습니다.',
    )
    // Anything to read keeps the package open: a changelog entry, a check, a failed LLM call.
    expect(md).toContain('### `debug` 1.0.0 → 1.1.0')
    expect(md).toContain('### `lodash` 1.0.0 → 1.1.0')
    expect(md).toContain('### `qs` 1.0.0 → 1.1.0')
    expect(md.match(/#### 올리기 전에 확인할 것/g)).toHaveLength(3)
  })

  it('shows the package.json scripts that run a package nothing imports', () => {
    const p = pkg('typescript', 'unknown')
    p.evidence.usage = {
      ...p.evidence.usage,
      total: 0,
      sites: [],
      scripts: [
        {
          file: 'package.json',
          line: 7,
          name: 'typecheck',
          command: 'tsc --noEmit',
        },
        {
          file: 'apps/web/package.json',
          line: 4,
          name: 'build',
          command: 'tsc && vite build',
        },
      ],
    }
    const md = renderMarkdown(report([p]))
    expect(md).toContain(
      [
        '- **`package.json` scripts에서 실행 2곳**',
        '  - `package.json:7` `typecheck`: `tsc --noEmit`',
        '  - `apps/web/package.json:4` `build`: `tsc && vite build`',
      ].join('\n'),
    )
    // In the Action each is a link to its line, like a usage site.
    expect(
      renderMarkdown(report([p]), {
        codeUrl: 'https://github.com/acme/demo/blob/abc1234/',
      }),
    ).toContain(
      '  - [`package.json:7`](https://github.com/acme/demo/blob/abc1234/package.json#L7) `typecheck`: `tsc --noEmit`',
    )
    // It is used, though not imported: the report must not say no reference was found.
    expect(md).not.toContain('참조하는 곳을 찾지 못했습니다')
    expect(md).toContain(
      '참조 지점 0개 (파일 0개), 바뀐 선언을 쓰는 지점 0개, scripts에서 실행 2곳',
    )
    expect(renderMarkdown(report([p], {language: 'en'}))).toContain(
      '- **Run in `package.json` scripts: 2**',
    )
    // Scripts past the cap are counted, as usage sites past theirs are.
    p.evidence.usage.scriptsOmitted = 3
    const more = renderMarkdown(report([p]))
    expect(more).toContain(
      '- **`package.json` scripts에서 실행 5곳 (2곳 표시)**',
    )
    expect(more).toContain('scripts에서 실행 5곳 |')
    expect(renderMarkdown(report([p], {language: 'en'}))).toContain(
      '- **Run in `package.json` scripts: 5 (2 shown)**',
    )
  })

  it('escapes a pipe in code only inside a table cell', () => {
    const p = pkg('p', 'review')
    p.evidence.usage = {
      ...p.evidence.usage,
      total: 1,
      sites: [site('src/a.ts', 1, ['R'])],
      usedBySpecifier: {p: ['R']},
    }
    p.evidence.api.diffs = [
      {
        specifier: 'p',
        condition: 'import',
        status: 'bundled',
        unresolved: [],
        changes: [
          {
            name: 'R',
            kind: 'changed',
            before: 'type R = A',
            after: 'type R = A | B',
          },
        ],
      },
    ]
    p.llm = {
      ...llm([
        {
          kind: 'behavior',
          breaking: false,
          applies: 'unknown',
          title: 't',
          summary: 's',
          refs: [],
        },
      ]),
      headline: 'type `R` became `A | B`',
    }
    const md = renderMarkdown(report([p]))
    // A list item shows the type as written; GitHub would show the backslash of `\|` there.
    expect(md).toContain(': `type R = A` → `type R = A | B`. ')
    expect(md).not.toContain('A \\| B`. ')
    // In the table the pipe is escaped, or it would end the cell.
    expect(renderMarkdown(beside(p))).toContain('| type `R` became `A \\| B` |')
  })

  it('groups under an analyzed transitive upgrade too, tells its own removed dependencies, and caps the groups', () => {
    const bump = (
      name: string,
      extra: Partial<PackageReport['bump']>,
    ): PackageReport['bump'] => ({
      name,
      kind: 'added',
      change: 'none',
      direct: false,
      pairing: 'heuristic',
      importNames: [],
      importers: [],
      dependents: [],
      ...extra,
    })
    const inner = pkg('inner', 'review')
    inner.bump = {...inner.bump, direct: false}
    const md = renderMarkdown(
      report([pkg('axios', 'review'), inner], {
        listed: [
          // Below an upgrade that is not a direct dependency: found anywhere on the path.
          bump('child', {
            to: '1.0.0',
            dependents: ['inner@1.1.0'],
            paths: [['.', 'root@1.0.0', 'inner@1.1.0', 'child@1.0.0']],
          }),
          // A removed package has no dependents in the new lockfile: its path says whose it was.
          bump('old-dep', {
            from: '2.0.0',
            kind: 'removed',
            paths: [['.', 'axios@1.0.0', 'old-dep@2.0.0']],
          }),
        ],
      }),
    )
    expect(md).toContain(
      '- `inner` 1.0.0 → 1.1.0 업그레이드로 새로 들어옴: `child` 1.0.0',
    )
    expect(md).toContain(
      '- `axios` 1.0.0 → 1.1.0 업그레이드로 빠짐: `old-dep` 2.0.0',
    )

    const many = Array.from({length: 14}, (_, i) => pkg(`p${i}`, 'review'))
    const crowded = renderMarkdown(
      report(many, {
        listed: many.map((p, i) =>
          bump(`dep${i}`, {
            to: '1.0.0',
            dependents: [`p${i}@1.1.0`],
            paths: [['.', `p${i}@1.1.0`, `dep${i}@1.0.0`]],
          }),
        ),
      }),
    )
    const lines = crowded
      .split('\n')
      .filter((l) => l.includes('업그레이드로 새로 들어옴'))
    expect(lines).toHaveLength(10)
    expect(crowded).toContain('- … +4 (bumplens-report.json에 전체 목록)')

    // A lockfile rewrite: a hundred upgrades, ten new packages under each, within the comment budget.
    const hundred = Array.from({length: 100}, (_, i) => pkg(`q${i}`, 'review'))
    const flood = renderMarkdown(
      report(hundred, {
        listed: hundred.flatMap((_, i) =>
          Array.from({length: 10}, (_, j) =>
            bump(`d${i}-${j}-${'x'.repeat(40)}`, {
              to: '1.0.0',
              dependents: [`q${i}@1.1.0`],
              paths: [
                ['.', `q${i}@1.1.0`, `d${i}-${j}-${'x'.repeat(40)}@1.0.0`],
              ],
            }),
          ),
        ),
      }),
    )
    expect(flood.length).toBeLessThanOrEqual(60_000)
    expect(flood).toContain('| `q0` |')

    // Ten groups with long names, each with its own and deeper dependencies, under a small budget.
    const ten = Array.from({length: 10}, (_, i) => pkg(`r${i}`, 'review'))
    const long = (i: number, j: number, deep: boolean) =>
      bump(`${'n'.repeat(200)}-${i}-${j}`, {
        to: `1.0.0-${'rc'.repeat(40)}`,
        paths: [
          deep
            ? [
                '.',
                `r${i}@1.1.0`,
                'mid@1.0.0',
                `${'n'.repeat(200)}-${i}-${j}@1.0.0`,
              ]
            : ['.', `r${i}@1.1.0`, `${'n'.repeat(200)}-${i}-${j}@1.0.0`],
        ],
      })
    const heavy = report(ten, {
      listed: ten.flatMap((_, i) =>
        Array.from({length: 20}, (_, j) => long(i, j, j >= 10)),
      ),
    })
    expect(renderMarkdown(heavy, {budget: 8000}).length).toBeLessThanOrEqual(
      8000,
    )
    expect(renderMarkdown(heavy).length).toBeLessThanOrEqual(60_000)
  })

  it('points to the full report when names inside a group are left out', () => {
    const md = renderMarkdown(
      report([pkg('axios', 'review')], {
        listed: Array.from({length: 11}, (_, i) => ({
          name: `new-${i}`,
          to: '1.0.0',
          kind: 'added' as const,
          change: 'none' as const,
          direct: true,
          pairing: 'exact' as const,
          importNames: [],
          importers: ['.'],
          dependents: [],
        })),
      }),
    )
    expect(md).toContain('- 새 직접 의존성: `new-0` 1.0.0')
    expect(md).toContain('- 전체 목록: bumplens-report.json')
  })
})
