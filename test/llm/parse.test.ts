import {describe, expect, it} from 'vitest'

import {parseLlmResponse} from '../../src/llm/parse.ts'
import type {EvidenceRef} from '../../src/llm/prompt.ts'

const refs = new Map<string, EvidenceRef>([
  [
    'I1',
    {
      id: 'I1',
      kind: 'issue',
      label: '#1',
      short: '#1',
      url: 'https://github.com/o/r/issues/1',
    },
  ],
  [
    'U1',
    {
      id: 'U1',
      kind: 'usage',
      label: 'a.ts:1',
      short: 'a.ts:1',
      location: 'a.ts:1',
    },
  ],
  ['F1', {id: 'F1', kind: 'file', label: 'lib/a.js', short: 'lib/a.js'}],
  [
    'R1',
    {
      id: 'R1',
      kind: 'release',
      label: 'v1.1.0',
      short: 'v1.1.0',
      url: 'https://x',
    },
  ],
  [
    'R2',
    {
      id: 'R2',
      kind: 'release-later',
      label: 'v2.0.0',
      short: 'v2.0.0',
      url: 'https://y',
    },
  ],
  ['V1', {id: 'V1', kind: 'vuln', label: 'GHSA-1', short: 'GHSA-1'}],
])

const valid = {
  verdict: 'review',
  headline: 'Check {this}',
  changes: [{kind: 'behavior', breaking: false, summary: 'one', refs: ['F1']}],
  knownIssues: [
    {ref: 'I1', note: 'n'},
    {ref: 'I9', note: 'made up'},
  ],
  impact: [{ref: 'U1', note: 'm'}],
  recommendation: 'r',
}

describe('parseLlmResponse', () => {
  it('reads a fenced JSON object and drops unknown refs', () => {
    const text = `Sure!\n\`\`\`json\n${JSON.stringify(valid)}\n\`\`\``
    const {result, dropped} = parseLlmResponse(text, refs)
    expect(result?.verdict).toBe('review')
    expect(result?.headline).toBe('Check {this}')
    expect(result?.knownIssues).toEqual([{ref: 'I1', note: 'n'}])
    expect(dropped).toBe(1)
  })

  it('rejects invalid verdicts and shapes', () => {
    expect(
      parseLlmResponse(JSON.stringify({...valid, verdict: 'great'}), refs)
        .result,
    ).toBeNull()
    expect(
      parseLlmResponse(JSON.stringify({...valid, changes: 'x'}), refs).result,
    ).toBeNull()
    expect(parseLlmResponse('no json here', refs).result).toBeNull()
  })

  it('clips long text and long lists', () => {
    const long = {
      ...valid,
      headline: 'h'.repeat(900),
      changes: Array.from({length: 20}, () => ({
        kind: 'fix',
        breaking: false,
        summary: 's',
        refs: ['F1'],
      })),
    }
    const {result} = parseLlmResponse(JSON.stringify(long), refs)
    expect(result?.headline).toHaveLength(200)
    expect(result?.headline.endsWith('…')).toBe(true)
    expect(result?.changes).toHaveLength(12)
  })

  it('keeps change titles, and falls back to the first sentence of the summary', () => {
    const {result} = parseLlmResponse(
      JSON.stringify({
        ...valid,
        changes: [
          {
            kind: 'fix',
            breaking: false,
            title: '  params: encoded  ',
            summary: 's',
            refs: ['F1'],
          },
          {
            kind: 'fix',
            breaking: false,
            title: 't'.repeat(150),
            summary: 's',
            refs: ['F1'],
          },
          {
            kind: 'fix',
            breaking: false,
            summary: 'First one. Second one.',
            refs: ['F1'],
          },
        ],
      }),
      refs,
    )
    expect(result?.changes.map((c) => c.title)).toEqual([
      'params: encoded',
      `${'t'.repeat(99)}…`,
      'First one.',
    ])
  })

  it('keeps changes only with evidence that can establish a change', () => {
    const change = (refs: string[], extra = {}) => ({
      kind: 'behavior',
      breaking: false,
      applies: 'unknown',
      summary: 'x',
      refs,
      ...extra,
    })
    const {result, dropped, unsupported} = parseLlmResponse(
      JSON.stringify({
        ...valid,
        changes: [
          change(['F1', 'F999'], {breaking: true}),
          change(['U1']),
          change(['V1']),
          change(['R2']),
          change(['R1', 'U1']),
          change(['nope']),
          change(['F1', 'R2', 'I1']),
        ],
      }),
      refs,
    )
    expect(result?.changes).toEqual([
      {
        kind: 'behavior',
        breaking: true,
        applies: 'unknown',
        title: 'x',
        summary: 'x',
        refs: ['F1'],
      },
      {
        kind: 'behavior',
        breaking: false,
        applies: 'unknown',
        title: 'x',
        summary: 'x',
        refs: ['R1', 'U1'],
      },
      {
        kind: 'behavior',
        breaking: false,
        applies: 'unknown',
        title: 'x',
        summary: 'x',
        refs: ['F1'],
      },
    ])
    expect(unsupported).toBe(4)
    // F999, R2 (later release, alone), nope, R2 and I1 cited next to F1, and I9 in knownIssues.
    expect(dropped).toBe(6)
  })

  it('rejects unknown change kinds', () => {
    expect(
      parseLlmResponse(
        JSON.stringify({
          ...valid,
          changes: [{kind: 'breaking', summary: 'x', refs: ['F1']}],
        }),
        refs,
      ).result,
    ).toBeNull()
  })

  it('keeps yes or no about our code only with a cited usage site', () => {
    const answer = (applies: unknown, cited: string[]) =>
      parseLlmResponse(
        JSON.stringify({
          ...valid,
          changes: [
            {
              kind: 'fix',
              breaking: false,
              applies,
              title: 't',
              summary: 's',
              refs: cited,
            },
          ],
        }),
        refs,
      ).result?.changes[0]?.applies
    expect(answer('yes', ['F1', 'U1'])).toBe('yes')
    expect(answer('no', ['F1', 'U1'])).toBe('no')
    expect(answer('yes', ['F1'])).toBe('unknown')
    expect(answer('maybe', ['F1', 'U1'])).toBe('unknown')
    expect(answer(undefined, ['F1'])).toBe('unknown')
  })

  it('lets a script that runs the package show a change applies, never that it does not', () => {
    const withScript = new Map(refs).set('U2', {
      id: 'U2',
      kind: 'usage',
      label: 'package.json:7',
      short: 'package.json:7',
      location: 'package.json:7',
      script: true,
    })
    const answer = (applies: string, cited: string[]) =>
      parseLlmResponse(
        JSON.stringify({
          ...valid,
          changes: [
            {
              kind: 'fix',
              breaking: false,
              applies,
              title: 't',
              summary: 's',
              refs: cited,
            },
          ],
        }),
        withScript,
      ).result?.changes[0]?.applies
    expect(answer('yes', ['F1', 'U2'])).toBe('yes')
    // A workflow or a hook can run the command too, and none of them is scanned.
    expect(answer('no', ['F1', 'U2'])).toBe('unknown')
    expect(answer('no', ['F1', 'U1', 'U2'])).toBe('unknown')
    expect(answer('no', ['F1', 'U1'])).toBe('no')
  })

  it('turns no into unknown when the usage shown was not all of it', () => {
    const answer = (usageComplete: boolean) =>
      parseLlmResponse(
        JSON.stringify({
          ...valid,
          changes: [
            {
              kind: 'fix',
              breaking: false,
              applies: 'no',
              title: 't',
              summary: 's',
              refs: ['F1', 'U1'],
            },
          ],
        }),
        refs,
        {usageComplete},
      ).result?.changes[0]?.applies
    expect(answer(true)).toBe('no')
    expect(answer(false)).toBe('unknown')
  })

  it('names code identifiers the evidence never mentions, as a warning', () => {
    const evidence = JSON.stringify({
      diffExcerpts: [
        {id: 'F1', patch: '+  response.duration = Date.now() - start\n'},
      ],
      note: 'first line\ncreateInstance returns it, sends accept-encoding',
    })
    const change = (title: string, summary: string, seen?: string) =>
      parseLlmResponse(
        JSON.stringify({
          ...valid,
          changes: [
            {kind: 'feature', breaking: false, title, summary, refs: ['F1']},
          ],
        }),
        refs,
        {evidence: seen},
      ).result?.changes[0]
    expect(
      change(
        '`response.duration` added',
        'set to `true` by `createInstance()` with `Accept-Encoding`, kept out of `JSON.stringify(error)` and `Object.keys`, and `inventedApi(x)`, `ab`, `otherMissing.duration`',
        evidence,
      )?.unseen,
    ).toEqual(['inventedApi', 'otherMissing'])
    expect(
      change('`response.duration` added', 'plain', evidence),
    ).not.toHaveProperty('unseen')
    expect(change('`inventedApi`', 's')).not.toHaveProperty('unseen')
  })

  it('keeps checks before merging that cite evidence, at most five, without warning about the commands they name', () => {
    const evidence = JSON.stringify({
      usage: [{id: 'U1', text: 'api.get(path)'}],
    })
    const checks = (value: unknown) =>
      parseLlmResponse(JSON.stringify({...valid, checks: value}), refs, {
        evidence,
      })
    const parsed = checks([
      {
        title: 'Check `api.get` paths',
        detail: 'U1 passes a runtime `path`; run `inventedCheck`.',
        refs: ['U1', 'F1', 'X9'],
      },
      {title: 'no evidence', detail: 'd', refs: ['X1']},
      // Blank once trimmed: nothing to show, so the rules' checks are shown instead.
      {title: '  ', detail: 'd', refs: ['F1']},
      {title: 't', detail: ' ', refs: ['F1']},
      {title: 'no refs', detail: 'd'},
      ...Array.from({length: 6}, (_, i) => ({
        title: `t${i}`,
        detail: 'd',
        refs: ['F1'],
      })),
    ])
    expect(parsed.result?.checks[0]).toEqual({
      title: 'Check `api.get` paths',
      detail: 'U1 passes a runtime `path`; run `inventedCheck`.',
      refs: ['U1', 'F1'],
    })
    expect(parsed.result?.checks.map((c) => c.title)).toEqual([
      'Check `api.get` paths',
      't0',
      't1',
      't2',
      't3',
    ])
    expect(parsed.dropped).toBe(3)
    expect(checks(undefined).result?.checks).toEqual([])
    expect(checks('later').result).toBeNull()
  })
})
