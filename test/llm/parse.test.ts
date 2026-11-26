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
])

const valid = {
  verdict: 'review',
  headline: 'Check {this}',
  diffSummary: ['one'],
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
      parseLlmResponse(JSON.stringify({...valid, diffSummary: 'x'}), refs)
        .result,
    ).toBeNull()
    expect(parseLlmResponse('no json here', refs).result).toBeNull()
  })

  it('clips long text and long lists', () => {
    const long = {
      ...valid,
      headline: 'h'.repeat(900),
      diffSummary: Array.from({length: 20}, () => 's'),
    }
    const {result} = parseLlmResponse(JSON.stringify(long), refs)
    expect(result?.headline).toHaveLength(500)
    expect(result?.headline.endsWith('…')).toBe(true)
    expect(result?.diffSummary).toHaveLength(10)
  })
})
