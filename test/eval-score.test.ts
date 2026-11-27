import {readdirSync, readFileSync} from 'node:fs'
import {join} from 'node:path'

import {describe, expect, it} from 'vitest'

import {type Expect, score, summarize} from '../scripts/eval-score.ts'
import type {PackageEvidence} from '../src/evidence.ts'
import type {LlmResult} from '../src/llm/parse.ts'
import {buildPrompt, PROMPT_BUDGET} from '../src/llm/prompt.ts'

const spec: Expect = {
  about: 'a',
  changes: [
    {id: 'trailer', match: 'trailer', applies: ['yes']},
    {id: 'query', match: 'QUERY', applies: ['no'], breaking: false},
    {id: 'range', match: 'find-my-way', applies: []},
    {id: 'gone', match: 'nothing like this'},
  ],
  forbidden: [{id: 'removed', match: 'removed'}],
  checks: {
    expected: [
      {id: 'test', match: 'trailer'},
      {id: 'tsc', match: 'tsc'},
    ],
    forbidden: [{id: 'names', match: 'propertyNames'}],
  },
}

const change = (
  title: string,
  applies: 'yes' | 'no' | 'unknown',
  breaking = false,
) => ({
  kind: 'fix' as const,
  breaking,
  applies,
  title,
  summary: 's',
  refs: ['F1'],
})

const result: LlmResult = {
  verdict: 'review',
  headline: 'h',
  changes: [
    change('HTTP/2 trailer fixed', 'yes'),
    change('QUERY bodies allowed', 'yes', true),
    change('find-my-way range raised', 'unknown'),
    change('`listen` removed', 'unknown'),
  ],
  checks: [
    {title: 'Test the trailer', detail: 'd', refs: ['U1']},
    {title: 'Look for propertyNames', detail: 'd', refs: ['U1']},
    // Named in a detail only to say it does not apply: not a check for it.
    {title: 'Send requests', detail: 'no propertyNames here', refs: ['U1']},
  ],
  knownIssues: [],
  impact: [],
  recommendation: 'r',
}

describe('eval score', () => {
  it('counts what was explained, wrong applies and breaking, forbidden claims and checks', () => {
    expect(score(result, spec)).toEqual({
      found: ['trailer', 'query', 'range'],
      missed: ['gone'],
      // Unknown is never wrong: the range change counts as not decided.
      decided: 2,
      appliesWrong: [{id: 'query', got: 'yes'}],
      breakingWrong: [{id: 'query', got: true}],
      forbidden: ['removed'],
      checksFound: ['test'],
      checksMissed: ['tsc'],
      checksForbidden: ['names'],
      changes: 4,
      breaking: 1,
      checks: 3,
    })
  })

  it('summarizes runs, the spread between them included', () => {
    const one = score(result, spec)
    const two = score({...result, changes: result.changes.slice(0, 1)}, spec)
    expect(summarize('case', spec, [one, two], 1)).toBe(
      [
        '### case',
        '',
        '- runs: 2 scored, 1 without a valid answer',
        '- changes explained: 4/8; missed: gone ×2, query ×1, range ×1',
        '- applies decided: 3, wrong: 1 (query=yes ×1)',
        '- breaking wrong: query=true ×1',
        '- forbidden claims: removed ×1',
        '- checks expected: 2/4; missed: tsc ×2; forbidden: names ×2',
        '- per run: changes 1 to 4, breaking 0 to 1, checks 3',
      ].join('\n'),
    )
  })
})

describe('eval cases', () => {
  const root = join(import.meta.dirname, '..', 'eval')
  for (const name of readdirSync(root)) {
    it(`${name}: expectations are grounded in its evidence and fit the prompt`, () => {
      const evidence = JSON.parse(
        readFileSync(join(root, name, 'evidence.json'), 'utf8'),
      ) as PackageEvidence
      const cases = JSON.parse(
        readFileSync(join(root, name, 'expect.json'), 'utf8'),
      ) as Expect
      const ids = [
        ...cases.changes,
        ...cases.forbidden,
        ...cases.checks.expected,
        ...cases.checks.forbidden,
      ].map((s) => s.id)
      expect(new Set(cases.changes.map((s) => s.id)).size).toBe(
        cases.changes.length,
      )
      expect(ids.every((id) => id.length > 0)).toBe(true)
      // An expected change must be in what bumplens collected, or the case tests the model's memory.
      const text = JSON.stringify(evidence)
      for (const s of cases.changes)
        expect(new RegExp(s.match, 'i').test(text), s.id).toBe(true)
      expect(buildPrompt(evidence, 'en').user.length).toBeLessThanOrEqual(
        PROMPT_BUDGET,
      )
    })
  }
})

describe('eval case patterns', () => {
  const read = (name: string) =>
    JSON.parse(
      readFileSync(
        join(import.meta.dirname, '..', 'eval', name, 'expect.json'),
        'utf8',
      ),
    ) as Expect
  it('tells the HTTP/2 trailer fix from the stream trailer fix, in either order', () => {
    const fastify = read('fastify-5.12.4-5.12.8')
    for (const changes of [
      [
        change('Stream payloads: trailers sent after the stream ends', 'no'),
        change('HTTP/2: `reply.trailer` no longer throws', 'yes'),
      ],
      [
        change('HTTP/2: `reply.trailer` no longer throws', 'yes'),
        change('Stream payloads: trailers sent after the stream ends', 'no'),
      ],
    ]) {
      const scored = score({...result, changes}, fastify)
      expect(scored.found).toEqual(['http2-trailer', 'stream-trailer'])
      expect(scored.appliesWrong).toEqual([])
    }
    // Saying the HTTP/2 fix is for replies that are not streams is not the stream fix.
    const http2 = score(
      {
        ...result,
        changes: [
          change(
            'HTTP/2 trailers no longer throw on non-stream replies',
            'yes',
          ),
        ],
      },
      fastify,
    )
    expect(http2.found).toContain('http2-trailer')
    expect(http2.found).not.toContain('stream-trailer')
    expect(http2.appliesWrong).toEqual([])
    // A process exit is not a stream ending.
    const exit = score(
      {
        ...result,
        changes: [
          change(
            'HTTP/2에서 스트림이 아닌 응답의 트레일러가 프로세스 종료를 유발하던 문제 수정',
            'yes',
          ),
        ],
      },
      fastify,
    )
    expect(exit.found).not.toContain('stream-trailer')
    expect(exit.appliesWrong).toEqual([])
  })

  it('tells the QUERY method from query data, and circular params from another error code', () => {
    const fastify = read('fastify-5.12.4-5.12.8')
    const data = score(
      {
        ...result,
        changes: [
          change('validation reads params, body, query, headers once', 'yes'),
        ],
      },
      fastify,
    )
    expect(data.found).not.toContain('query-method')
    const method = score(
      {
        ...result,
        changes: [change('`QUERY` method: empty bodies allowed', 'no')],
      },
      fastify,
    )
    expect(method.found).toContain('query-method')
    const axios = read('axios-1.16.0-1.21.1')
    const proxy = score(
      {
        ...result,
        changes: [
          change('proxyEnv agents rejected with `ERR_BAD_OPTION_VALUE`', 'yes'),
        ],
      },
      axios,
    )
    expect(proxy.found).not.toContain('circular-params')
  })

  it('judges every change that matches, not only the first', () => {
    const fastify = read('fastify-5.12.4-5.12.8')
    const scored = score(
      {
        ...result,
        changes: [
          change('`QUERY` method: empty bodies allowed', 'no'),
          change('`QUERY` method requests: body parsing changed', 'yes', true),
        ],
      },
      fastify,
    )
    expect(scored.found.filter((id) => id === 'query-method')).toHaveLength(1)
    expect(scored.appliesWrong).toEqual([{id: 'query-method', got: 'yes'}])
  })

  it('scores the axios stack change, not a change only about cause being non-enumerable', () => {
    const axios = read('axios-1.16.0-1.21.1')
    const only = score(
      {...result, changes: [change('`cause` is now non-enumerable', 'no')]},
      axios,
    )
    expect(only.appliesWrong).toEqual([])
    const both = score(
      {
        ...result,
        changes: [
          change('`cause` non-enumerable, stack gains `Caused by:`', 'yes'),
        ],
      },
      axios,
    )
    expect(both.found).toContain('error-stack')
    expect(both.appliesWrong).toEqual([])
    // "caused by" in other prose is not the stack change.
    const duration = score(
      {
        ...result,
        changes: [
          change(
            '`response.duration` added; fixes a failure caused by its timer',
            'no',
          ),
        ],
      },
      axios,
    )
    expect(duration.found).not.toContain('error-stack')
  })

  it('keeps the patterns from the collisions review found', () => {
    const axios = read('axios-1.16.0-1.21.1')
    const fastify = read('fastify-5.12.4-5.12.8')
    const found = (title: string, spec: Expect) =>
      score({...result, changes: [change(title, 'unknown')]}, spec).found
    expect(
      found('Circular reference in response information', axios),
    ).not.toContain('circular-params')
    expect(
      found(
        "The wrapped error's stack is appended to the AxiosError stack",
        axios,
      ),
    ).toContain('error-stack')
    expect(
      found(
        'HTTP/2 non-stream response ends before trailers are sent',
        fastify,
      ),
    ).not.toContain('stream-trailer')
    const checks = (title: string) =>
      score({...result, checks: [{title, detail: 'd', refs: ['U1']}]}, axios)
        .checksFound
    expect(
      checks('Check that the application stack supports proxy settings'),
    ).not.toContain('error-serialization')
    expect(checks('Compare the logged error stack before and after')).toContain(
      'error-serialization',
    )
  })

  it('tells the propertyNames lowercasing from the warning about `$ref` in it, as a real answer had both', () => {
    const fastify = read('fastify-5.12.4-5.12.8')
    const found = (title: string) =>
      score({...result, changes: [change(title, 'unknown')]}, fastify).found
    expect(
      found(
        'headers schema: `$ref` inside `propertyNames` now warns `FSTSEC003`',
      ),
    ).not.toContain('property-names')
    expect(
      found(
        'headers schema: `propertyNames` `enum`/`const` values now lowercased',
      ),
    ).toContain('property-names')
  })

  it('judges a change against what its title names, as real answers mention other changes in passing', () => {
    const fastify = read('fastify-5.12.4-5.12.8')
    const combined = {
      ...change(
        'HTTP/2 trailers: no `transfer-encoding`, unhandled throw fixed',
        'yes',
      ),
      summary:
        'With `http2: true` a trailer reply could crash the process. The 5.12.8 notes also state that trailers on a stream payload are now sent after the stream actually finishes.',
    }
    const scored = score({...result, changes: [combined]}, fastify)
    expect(scored.found).toEqual(
      expect.arrayContaining(['http2-trailer', 'stream-trailer']),
    )
    expect(scored.appliesWrong).toEqual([])
    const axios = read('axios-1.16.0-1.21.1')
    const zstd = {
      ...change('Node http adapter: `zstd` responses decoded', 'no'),
      summary:
        'Advertising `zstd` is opt-in, default `false`, so the default header is `gzip, compress, deflate`.',
    }
    expect(score({...result, changes: [zstd]}, axios).found).not.toContain(
      'header-defaults',
    )
  })
})
