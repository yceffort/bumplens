import {describe, expect, it} from 'vitest'

import {buildPrompt, PROMPT_BUDGET} from '../../src/llm/prompt.ts'
import {makeEvidence} from '../helpers.ts'

const evidence = makeEvidence({
  usage: {
    status: 'ok',
    total: 1,
    specifiers: ['p'],
    usedNames: ['run'],
    usedBySpecifier: {p: ['run']},
    sites: [
      {
        file: 'src/a.ts',
        line: 3,
        specifier: 'p',
        kind: 'import',
        imported: ['run'],
        members: [],
        snippet: ['4: run()'],
      },
    ],
  },
  osv: {
    status: 'ok',
    fromOnly: [
      {id: 'GHSA-1', aliases: [], url: 'https://osv.dev/vulnerability/GHSA-1'},
    ],
    both: [],
    toOnly: [],
    detailed: 0,
  },
  upstream: {
    status: 'ok',
    range: [
      {
        version: '1.1.0',
        tag: 'v1.1.0',
        url: 'https://github.com/o/r/releases/tag/v1.1.0',
        body: 'fix',
      },
    ],
    later: [],
    issues: [
      {
        number: 9,
        title: 'crash',
        state: 'open',
        labels: [],
        comments: 1,
        url: 'https://github.com/o/r/issues/9',
        body: 'b',
      },
    ],
    issuesStatus: 'ok',
  },
})

describe('buildPrompt', () => {
  it('assigns ids to every citable item and asks for the language', () => {
    const {system, user, refs} = buildPrompt(evidence, 'en')
    expect([...refs.keys()].sort()).toEqual(['I1', 'R1', 'U1', 'V1'])
    expect(refs.get('U1')).toMatchObject({location: 'src/a.ts:3'})
    expect(refs.get('I1')?.url).toBe('https://github.com/o/r/issues/9')
    expect(user).toContain('"id":"U1"')
    expect(system).toContain('English')
    expect(buildPrompt(evidence, 'ko').system).toContain('Korean')
  })

  it('passes later-version OSV counts without claiming the clean one is safe', () => {
    const e = makeEvidence({
      later: {
        status: 'ok',
        checked: [
          {version: '1.2.0', count: 3},
          {version: '1.3.0', count: 0},
        ],
        total: 5,
        clean: '1.3.0',
        cleanDeprecated: 'd'.repeat(1000),
      },
    })
    const {system, user} = buildPrompt(e, 'en')
    const later = (
      JSON.parse(user) as {
        registry: {laterVersionsOsv: Record<string, unknown>}
      }
    ).registry.laterVersionsOsv
    expect(later).toMatchObject({
      checked: [
        {version: '1.2.0', osvMatches: 3},
        {version: '1.3.0', osvMatches: 0},
      ],
      notLookedUp: 3,
      lowestWithoutMatches: '1.3.0',
    })
    expect(
      String(later.lowestWithoutMatchesDeprecated).length,
    ).toBeLessThanOrEqual(301)
    expect(later.id).toBe('L1')
    expect(system).toContain('not a verified safe or compatible one')
    const {refs} = buildPrompt(e, 'en')
    expect(refs.get('L1')).toMatchObject({kind: 'later', short: 'OSV: 1.3.0'})
  })

  it('drops diff excerpts first to fit the budget', () => {
    const big = makeEvidence({
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: Array.from({length: 10}, (_, i) => ({
          path: `f${i}.js`,
          patch: 'x'.repeat(6000),
        })),
      },
    })
    const {user, excerpts} = buildPrompt(big, 'ko')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const kept = (JSON.parse(user) as {diffExcerpts: unknown[]}).diffExcerpts
      .length
    expect(kept).toBeGreaterThan(0)
    expect(kept).toBeLessThan(10)
    expect(excerpts).toBe(kept)
  })

  it('keeps valid JSON and the used API changes when evidence is far over budget', () => {
    const huge = makeEvidence({
      api: {
        status: 'ok',
        diffs: [
          {
            specifier: 'p',
            condition: 'both',
            status: 'bundled',
            unresolved: [],
            changes: [
              {
                name: 'run',
                kind: 'changed',
                before: 'a'.repeat(20_000),
                after: 'b'.repeat(20_000),
              },
              ...Array.from({length: 50}, (_, i) => ({
                name: `unused${i}`,
                kind: 'changed' as const,
                before: 'c'.repeat(2000),
                after: 'd'.repeat(2000),
              })),
            ],
          },
        ],
      },
    })
    const {user} = buildPrompt(huge, 'ko')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const parsed = JSON.parse(user) as {
      apiChanges: {changes: {name: string}[]}[]
    }
    expect(parsed.apiChanges[0]?.changes.map((c) => c.name)).toContain('run')
  })

  it('stays valid JSON within budget with many long snippets and leaves the evidence untouched', () => {
    const sites = Array.from({length: 30}, (_, i) => ({
      file: `src/f${i}.ts`,
      line: 1,
      specifier: 'p',
      kind: 'import' as const,
      imported: ['run'],
      members: [],
      snippet: Array.from({length: 12}, (_, j) => `${j}: ${'x'.repeat(190)}`),
    }))
    const members = [
      {
        name: 'm',
        kind: 'changed' as const,
        before: 'b'.repeat(2000),
        after: 'a'.repeat(2000),
      },
    ]
    const e = makeEvidence({
      usage: {
        status: 'ok',
        total: 30,
        specifiers: ['p'],
        usedNames: ['run'],
        usedBySpecifier: {p: ['run']},
        sites,
      },
      api: {
        status: 'ok',
        diffs: [
          {
            specifier: 'p',
            condition: 'both',
            status: 'bundled',
            unresolved: [],
            changes: [{name: 'run', kind: 'changed', members}],
          },
        ],
      },
    })
    const before = JSON.stringify(e)
    const {user} = buildPrompt(e, 'ko')
    expect(() => JSON.parse(user)).not.toThrow()
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    expect(JSON.stringify(e)).toBe(before)
  })

  it('holds the budget with a used change that has a hundred long members', () => {
    const members = Array.from({length: 100}, (_, i) => ({
      name: `m${i}`,
      kind: 'changed' as const,
      before: 'b'.repeat(400),
      after: 'a'.repeat(400),
    }))
    const e = makeEvidence({
      api: {
        status: 'ok',
        diffs: [
          {
            specifier: 'p',
            condition: 'both',
            status: 'bundled',
            unresolved: [],
            changes: [{name: 'run', kind: 'changed', members}],
          },
        ],
      },
    })
    const {user} = buildPrompt(e, 'en')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    expect(
      (JSON.parse(user) as {apiChanges: {changes: {name: string}[]}[]})
        .apiChanges[0]?.changes[0]?.name,
    ).toBe('run')
  })

  it('offers only ids still in the prompt and falls back to a small payload', () => {
    const issues = Array.from({length: 10}, (_, i) => ({
      number: i,
      title: `t${i}`,
      state: 'open',
      labels: [],
      comments: 0,
      url: `https://github.com/o/r/issues/${i}`,
      body: 'b'.repeat(400),
    }))
    const trimmed = makeEvidence({
      upstream: {
        status: 'ok',
        range: [],
        later: [],
        issuesStatus: 'ok',
        issues,
      },
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: Array.from({length: 20}, (_, i) => ({
          path: `f${i}`,
          patch: 'x'.repeat(3000),
        })),
      },
      usage: {
        status: 'ok',
        total: 30,
        specifiers: ['p'],
        usedNames: ['run'],
        usedBySpecifier: {p: ['run']},
        sites: Array.from({length: 30}, (_, i) => ({
          file: `s${i}.ts`,
          line: 1,
          specifier: 'p',
          kind: 'import' as const,
          imported: ['run'],
          members: [],
          snippet: Array.from({length: 12}, () => 'y'.repeat(190)),
        })),
      },
    })
    const {user, refs} = buildPrompt(trimmed, 'ko')
    for (const id of refs.keys()) expect(user).toContain(`"id":"${id}"`)
    const huge = makeEvidence({
      registry: {
        status: 'ok',
        repositoryChanged: false,
        later: [],
        versions: [],
        deprecated: 'd'.repeat(45_000),
      },
    })
    const small = buildPrompt(huge, 'ko')
    expect(small.user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    expect(small.excerpts).toBe(0)
    expect(() => JSON.parse(small.user)).not.toThrow()
  })

  it('ignores id-like strings in package-controlled values', () => {
    const issues = Array.from({length: 10}, (_, i) => ({
      number: i,
      title: `t${i}`,
      state: 'open',
      labels: [],
      comments: 0,
      url: `https://github.com/o/r/issues/${i}`,
      body: 'b'.repeat(400),
    }))
    const e = makeEvidence({
      manifest: [
        {
          field: 'exports',
          key: '.',
          kind: 'changed',
          before: {id: 'I8'},
          after: {id: 'I9'},
        },
      ],
      upstream: {
        status: 'ok',
        range: [],
        later: [],
        issuesStatus: 'ok',
        issues,
      },
      usage: {
        status: 'ok',
        total: 100,
        specifiers: ['p'],
        usedNames: ['run'],
        usedBySpecifier: {p: ['run']},
        sites: Array.from({length: 100}, (_, i) => ({
          file: `s${i}.ts`,
          line: 1,
          specifier: 'p',
          kind: 'import' as const,
          imported: ['run'],
          members: [],
          snippet: Array.from({length: 12}, () => 'y'.repeat(190)),
        })),
      },
    })
    const {user, refs} = buildPrompt(e, 'ko')
    expect(
      (JSON.parse(user) as {issueCandidates: unknown[]}).issueCandidates,
    ).toHaveLength(5)
    expect(user).toContain('"id":"I8"')
    expect(refs.has('I8')).toBe(false)
    expect(refs.has('I9')).toBe(false)
  })
})
