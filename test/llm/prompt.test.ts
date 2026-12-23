import {readFileSync} from 'node:fs'

import {describe, expect, it} from 'vitest'

import type {PackageEvidence} from '../../src/evidence.ts'
import {buildPrompt, PROMPT_BUDGET} from '../../src/llm/prompt.ts'
import {makeEvidence, excerpt} from '../helpers.ts'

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
    expect([...refs.keys()].sort()).toEqual(['I1', 'R1', 'U1', 'U2', 'V1'])
    expect(refs.get('U1')).toMatchObject({location: 'src/a.ts:3'})
    expect(refs.get('I1')?.url).toBe('https://github.com/o/r/issues/9')
    expect(user).toContain('"id":"U1"')
    expect(system).toContain('English')
    expect(buildPrompt(evidence, 'ko').system).toContain('Korean')
  })

  it('gives a cache key that what time alone changes leaves the same', () => {
    const at = (ageDays: number, comments: number, title = 'crash') =>
      buildPrompt(
        {
          ...evidence,
          registry: {...evidence.registry, ageDays},
          upstream: {
            ...evidence.upstream,
            issues: evidence.upstream.issues.map((i) => ({
              ...i,
              comments,
              title,
            })),
          },
        },
        'en',
      )
    // The prompt carries the exact day count and comment count; the key does not move with them.
    expect(at(2, 1).user).not.toBe(at(5, 9).user)
    expect(at(2, 1).user).toContain('"targetAgeDays":2')
    expect(at(2, 1).cacheKey).toBe(at(5, 9).cacheKey)
    // A version out today, one out this week and an older one are told apart.
    expect(at(0, 1).cacheKey).not.toBe(at(2, 1).cacheKey)
    expect(at(6, 1).cacheKey).not.toBe(at(7, 1).cacheKey)
    expect(at(7, 1).cacheKey).toBe(at(400, 1).cacheKey)
    // Anything else in the evidence still asks again.
    expect(at(2, 1, 'another issue').cacheKey).not.toBe(at(2, 1).cacheKey)
  })

  it('keeps the cache key when such a number gets a digit wider in a prompt cut to the budget', () => {
    // A real run's evidence, far over the budget: what fits is decided to the character.
    const axios = JSON.parse(
      readFileSync(
        new URL(
          '../../eval/axios-1.16.0-1.21.1/evidence.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as PackageEvidence
    const at = (ageDays: number, comments: number) =>
      buildPrompt(
        {
          ...axios,
          registry: {...axios.registry, ageDays},
          upstream: {
            ...axios.upstream,
            issues: axios.upstream.issues.map((issue) => ({
              ...issue,
              comments,
            })),
          },
        },
        'en',
      )
    const before = at(99, 9)
    const after = at(100, 10)
    expect(axios.upstream.issues.length).toBeGreaterThan(0)
    expect(after.user).not.toBe(before.user)
    expect(after.cacheKey).toBe(before.cacheKey)
    expect(after.user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
  })

  it('keeps the excerpts of referenced types, which are for the report, out of the prompt', () => {
    const {user} = buildPrompt(
      {
        ...evidence,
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
                  via: ['Options'],
                  viaDetails: [
                    {
                      name: 'Options',
                      before: 'BEFORE_TEXT',
                      after: 'AFTER_TEXT',
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
      'en',
    )
    expect(user).toContain('"via":["Options"]')
    expect(user).not.toMatch(/viaDetails|BEFORE_TEXT/)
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

  it('cuts diff excerpts to fit the budget', () => {
    const big = makeEvidence({
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: Array.from({length: 10}, (_, i) =>
          excerpt(`f${i}.js`, 'x'.repeat(6000)),
        ),
      },
    })
    const {user, excerpts} = buildPrompt(big, 'ko')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const kept = (
      JSON.parse(user) as {diffExcerpts: {patch: string; truncated: boolean}[]}
    ).diffExcerpts
    expect(kept.length).toBeGreaterThan(0)
    expect(excerpts).toBe(kept.length)
    expect(kept.some((x) => x.truncated)).toBe(true)
    // Whole or marked as cut, nothing in between.
    for (const x of kept)
      expect(x.truncated).toBe(x.patch.endsWith('… (hunk cut)\n'))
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
        excerpts: Array.from({length: 20}, (_, i) =>
          excerpt(`f${i}`, 'x'.repeat(3000)),
        ),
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

  it('caps the install script and repository a floor reason carries', () => {
    const e = makeEvidence({
      manifest: [
        {
          field: 'scripts',
          key: 'postinstall',
          kind: 'added',
          after: 'x'.repeat(5_000),
        },
        {
          field: 'scripts',
          key: 'install',
          kind: 'added',
          after: `node a.js${' '.repeat(500)}&& node b.js`,
        },
        {
          field: 'scripts',
          key: 'preinstall',
          kind: 'added',
          after: 'node verify.js\n\n  \t\nnode install.js',
        },
      ],
      registry: {
        status: 'ok',
        repository: `https://github.com/o/${'r'.repeat(5_000)}`,
        previousRepository: 'https://github.com/o/p',
        repositoryChanged: true,
        later: [],
        versions: [],
      },
    })
    const {reasons} = JSON.parse(buildPrompt(e, 'en').user).deterministicFloor
    expect(reasons).toMatchObject([
      {code: 'install-script', command: `${'x'.repeat(300)}…`},
      {code: 'install-script', command: 'node a.js && node b.js'},
      // A line break separates commands, so it stays one.
      {code: 'install-script', command: 'node verify.js\nnode install.js'},
      {
        code: 'repository-changed',
        from: 'https://github.com/o/p',
        to: `https://github.com/o/${'r'.repeat(279)}…`,
      },
    ])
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

describe('buildPrompt for what changed', () => {
  const crowded = () =>
    makeEvidence({
      osv: {
        status: 'ok',
        fromOnly: [],
        both: Array.from({length: 60}, (_, i) => ({
          id: `GHSA-${i}`,
          aliases: [],
          url: `https://osv.dev/vulnerability/GHSA-${i}`,
          summary: 's'.repeat(300),
        })),
        toOnly: [],
        detailed: 10,
      },
      upstream: {
        status: 'ok',
        range: [
          {
            version: '1.1.0',
            tag: 'v1.1.0',
            url: 'https://x',
            body: 'notes '.repeat(400),
          },
        ],
        later: Array.from({length: 10}, (_, i) => ({
          version: `1.${i + 2}.0`,
          tag: `v1.${i + 2}.0`,
          url: 'https://y',
          body: 'later '.repeat(400),
        })),
        issues: Array.from({length: 10}, (_, i) => ({
          number: i,
          title: 't',
          state: 'closed',
          labels: [],
          comments: 0,
          url: 'https://z',
          body: 'b'.repeat(500),
        })),
        issuesStatus: 'ok',
      },
      api: {
        status: 'ok',
        diffs: [
          {
            specifier: 'p',
            condition: 'import',
            status: 'bundled',
            unresolved: [],
            changes: Array.from({length: 40}, (_, i) => ({
              name: `e${i}`,
              kind: 'changed' as const,
              before: 'x'.repeat(500),
              after: 'y'.repeat(500),
            })),
          },
        ],
      },
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: [
          excerpt(
            'lib/adapters/fetch.js',
            `--- a/f\n+++ b/f\n${Array.from({length: 12}, (_, i) => `@@ -${i},1 +${i},1 @@\n-old ${'o'.repeat(600)}\n+new ${'n'.repeat(600)}`).join('\n')}\n`,
            {hunks: 12, hunksShown: 12},
          ),
          excerpt(
            'lib/core/AxiosError.js',
            '--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n',
          ),
          excerpt('index.d.ts', '--- a/i\n+++ b/i\n@@ -1 +1 @@\n-x\n+y\n', {
            category: 'types',
          }),
        ],
      },
      changelog: {
        status: 'ok',
        file: 'CHANGELOG.md',
        versions: ['1.1.0'],
        truncated: false,
        entries: [
          {version: '1.1.0', section: 'Bug Fixes', text: 'set Content-Type'},
        ],
      },
      manifest: [
        {
          field: 'engines',
          key: 'node',
          kind: 'changed',
          before: '>=14',
          after: '>=18',
        },
      ],
    })

  it('keeps source excerpts when advisories, issues and API detail crowd the budget', () => {
    const {user, refs, excerpts, excerptsCut} = buildPrompt(crowded(), 'en')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const data = JSON.parse(user) as {
      diffExcerpts: {
        id: string
        path: string
        truncated: boolean
        hunks: number
        hunksShown: number
      }[]
      changelog: {entries: {id: string}[]}
      manifestChanges: {id: string}[]
      releases: {inRange: {body: string}[]}
    }
    expect(data.diffExcerpts.map((x) => x.path)).toEqual([
      'lib/adapters/fetch.js',
      'lib/core/AxiosError.js',
      'index.d.ts',
    ])
    expect(excerpts).toBe(3)
    const fetch = data.diffExcerpts[0]!
    expect(fetch.truncated).toBe(true)
    expect(fetch.hunksShown).toBeLessThan(fetch.hunks)
    expect(excerptsCut).toBe(1)
    expect(refs.get(fetch.id)).toMatchObject({
      kind: 'file',
      label: `lib/adapters/fetch.js (${fetch.hunksShown}/12 hunks)`,
    })
    expect(refs.get(data.changelog.entries[0]!.id)?.kind).toBe('changelog')
    expect(refs.get(data.manifestChanges[0]!.id)).toMatchObject({
      kind: 'manifest',
      short: 'engines.node',
    })
    expect(data.releases.inRange[0]!.body.length).toBeGreaterThan(1000)
  })

  it('marks later releases as outside the range and asks for changes, not a safety verdict first', () => {
    const {system, refs} = buildPrompt(crowded(), 'en')
    const kinds = [...refs.values()]
      .filter((r) => r.label.startsWith('v1.'))
      .map((r) => r.kind)
    expect(kinds).toContain('release')
    expect(kinds).toContain('release-later')
    expect(system).toContain(
      'what changed inside the package between the two versions',
    )
    expect(system).toContain('"changes"')
    expect(system).not.toContain('diffSummary')
  })

  it('thins every excerpt before dropping one, and marks what it cut', () => {
    const e = crowded()
    e.registry.deprecated = 'd'.repeat(30_000)
    e.upstream.range = Array.from({length: 25}, (_, i) => ({
      version: `1.0.${i + 1}`,
      tag: `v1.0.${i + 1}`,
      url: 'https://x',
      body: 'note '.repeat(1_300),
    }))
    e.changelog.entries = Array.from({length: 80}, (_, i) => ({
      version: '1.1.0',
      text: `entry ${i} ${'t'.repeat(150)}`,
    }))
    const {user} = buildPrompt(e, 'en')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const data = JSON.parse(user) as {
      diffExcerpts: {path: string}[]
      releases: {inRange: {body: string; truncated: boolean}[]}
      changelog: {entries: unknown[]; truncated: boolean}
    }
    expect(data.diffExcerpts.map((x) => x.path)).toEqual([
      'lib/adapters/fetch.js',
      'lib/core/AxiosError.js',
      'index.d.ts',
    ])
    expect(data.releases.inRange.every((r) => r.truncated)).toBe(true)
    expect(data.changelog.entries.length).toBeLessThan(80)
    expect(data.changelog.truncated).toBe(true)
  })

  it('gives file refs the lines they show and whether they are cut', () => {
    const {refs} = buildPrompt(crowded(), 'en')
    const fetch = [...refs.values()].find(
      (r) => r.short === 'lib/adapters/fetch.js',
    )
    expect(fetch?.cut).toBe(true)
    expect(fetch?.lines).toMatch(/^0-\d+$|^\d+(-\d+)?$/)
    const small = [...refs.values()].find(
      (r) => r.short === 'lib/core/AxiosError.js',
    )
    expect(small).toMatchObject({cut: false, lines: '1'})
  })

  it('caps a huge manifest change list instead of dropping source excerpts', () => {
    const e = crowded()
    e.manifest = Array.from({length: 900}, (_, i) => ({
      field: 'exports',
      key: `./sub/${i}`,
      kind: 'added' as const,
      after: {import: `./esm/sub/${i}.js`, require: `./cjs/sub/${i}.cjs`},
    }))
    const {user} = buildPrompt(e, 'en')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const data = JSON.parse(user) as {
      diffExcerpts: unknown[]
      manifestChanges: unknown[]
      manifestOmitted: number
    }
    expect(data.diffExcerpts).toHaveLength(3)
    expect(data.manifestChanges.length).toBeLessThanOrEqual(40)
    expect(data.manifestOmitted).toBeGreaterThanOrEqual(860)
  })

  it('marks the changelog cut even when the last pass trims a short list', () => {
    const e = makeEvidence({
      changelog: {
        status: 'ok',
        file: 'CHANGELOG.md',
        versions: ['1.1.0'],
        truncated: false,
        entries: Array.from({length: 15}, (_, i) => ({
          version: '1.1.0',
          text: `${i} ${'c'.repeat(3_000)}`,
        })),
      },
    })
    const data = JSON.parse(buildPrompt(e, 'en').user) as {
      changelog: {entries: unknown[]; truncated: boolean}
    }
    expect(data.changelog.entries.length).toBeLessThan(15)
    expect(data.changelog.truncated).toBe(true)
  })

  it('ends the shown line range where a single hunk is cut', () => {
    const lines = Array.from(
      {length: 600},
      (_, i) => `+line ${i} ${'x'.repeat(40)}`,
    )
    const e = makeEvidence({
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: [
          excerpt(
            'lib/big.js',
            `--- a/lib/big.js\n+++ b/lib/big.js\n@@ -0,0 +1,600 @@\n${lines.join('\n')}\n`,
          ),
        ],
      },
    })
    const {refs} = buildPrompt(e, 'en')
    const big = [...refs.values()].find((r) => r.short === 'lib/big.js')
    expect(big?.cut).toBe(true)
    const [, end] = (big?.lines ?? '').split('-').map(Number)
    expect(end).toBeGreaterThan(1)
    expect(end).toBeLessThan(600)
  })

  it('counts every manifest change it leaves out and drops empty API groups', () => {
    const e = crowded()
    e.manifest = Array.from({length: 60}, (_, i) => ({
      field: 'dependencies',
      key: `dep-${i}`,
      kind: 'changed' as const,
      before: '1',
      after: '2',
    }))
    e.api.diffs.push(
      ...Array.from({length: 2000}, (_, i) => ({
        specifier: `p/sub/${i}`,
        condition: 'import' as const,
        status: 'bundled' as const,
        unresolved: [],
        changes: [],
      })),
    )
    const data = JSON.parse(buildPrompt(e, 'en').user) as {
      manifestChanges: unknown[]
      manifestOmitted: number
      apiChanges: unknown[]
      diffExcerpts: unknown[]
    }
    expect(data.manifestOmitted).toBe(60 - data.manifestChanges.length)
    expect(data.apiChanges).toHaveLength(1)
    expect(data.diffExcerpts).toHaveLength(3)
  })

  const hunk = (start: number, marker: string, size: number) =>
    `@@ -${start},2 +${start},2 @@\n-${marker} old ${'o'.repeat(size / 2 - 12)}\n+${marker} new ${'n'.repeat(size / 2 - 12)}`

  it('shows the code hunk of every file instead of only its imports', () => {
    const e = makeEvidence({
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: Array.from({length: 20}, (_, i) =>
          excerpt(
            `lib/f${i}.js`,
            `--- a/lib/f${i}.js\n+++ b/lib/f${i}.js\n@@ -1,1 +1,2 @@\n import a from './a.js'\n+import b${i} from './b${i}.js'\n${hunk(40, `body${i}`, 1_400)}\n`,
            {hunks: 2, hunksShown: 2},
          ),
        ),
      },
    })
    const {user} = buildPrompt(e, 'en')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const data = JSON.parse(user) as {
      diffExcerpts: {path: string; patch: string}[]
    }
    expect(data.diffExcerpts).toHaveLength(20)
    for (const [i, x] of data.diffExcerpts.entries())
      expect(x.patch).toContain(`+body${i} new`)
  })

  it('gives the budget the rest leaves to the excerpts, past their first share', () => {
    const e = makeEvidence({
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: Array.from({length: 5}, (_, f) =>
          excerpt(
            `lib/g${f}.js`,
            `--- a/lib/g${f}.js\n+++ b/lib/g${f}.js\n${Array.from({length: 10}, (_, h) => hunk(h * 10 + 1, `g${f}h${h}`, 600)).join('\n')}\n`,
            {hunks: 10, hunksShown: 10},
          ),
        ),
      },
    })
    const {user, excerptsCut} = buildPrompt(e, 'en')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const data = JSON.parse(user) as {
      diffExcerpts: {patch: string; hunksShown: number}[]
    }
    // 30,000 characters of diff, more than the 20,000 first share: all of it fits the budget.
    expect(data.diffExcerpts.reduce((n, x) => n + x.hunksShown, 0)).toBe(50)
    expect(excerptsCut).toBe(0)
  })

  it('lists a file left without an excerpt as another format of a changed one, a bundle too', () => {
    const file = (path: string, change: 'removed' | 'modified') => ({
      path,
      category: 'bundle' as const,
      change,
      binary: false,
      sizeBefore: 10,
      sizeAfter: change === 'removed' ? 0 : 10,
      changedLines: 3,
    })
    const e = makeEvidence({
      files: {
        status: 'ok',
        files: [
          {...file('dist/index.cjs', 'removed'), sameFileAs: 'dist/index.mjs'},
          file('dist/index.mjs', 'modified'),
        ],
        omitted: [],
        excerpts: [],
      },
    })
    const data = JSON.parse(buildPrompt(e, 'en').user) as {
      changedFiles: {sample: string[]}
    }
    // Bundles are left out of the list as a rule; this one would otherwise be nowhere in the prompt.
    expect(data.changedFiles.sample).toEqual([
      'removed dist/index.cjs (bundle, 3 lines, another format of dist/index.mjs)',
    ])
  })

  it('keeps the line of a removed format when the file list goes to make the budget', () => {
    const e = makeEvidence({
      files: {
        status: 'ok',
        files: [
          {
            path: 'dist/index.cjs',
            category: 'bundle',
            change: 'removed',
            binary: false,
            sizeBefore: 10,
            sizeAfter: 0,
            changedLines: 3,
            sameFileAs: 'dist/index.mjs',
          },
          ...Array.from({length: 40}, (_, i) => ({
            path: `lib/f${i}.js`,
            category: 'code' as const,
            change: 'modified' as const,
            binary: false,
            sizeBefore: 10,
            sizeAfter: 10,
            changedLines: 3,
          })),
        ],
        omitted: [],
        excerpts: [],
      },
      upstream: {
        status: 'ok',
        range: Array.from({length: 12}, (_, i) => ({
          version: `1.${i + 1}.0`,
          tag: `v1.${i + 1}.0`,
          url: `https://github.com/o/r/releases/tag/v1.${i + 1}.0`,
          body: `note ${i} ${'n'.repeat(8_000)}`,
        })),
        later: [],
        issues: [],
        issuesStatus: 'ok',
      },
    })
    const {user} = buildPrompt(e, 'en')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const data = JSON.parse(user) as {changedFiles: {sample: string[]}}
    // The other lines went; the excerpt of this file was never made, so its line is all there is.
    expect(data.changedFiles.sample).toEqual([
      'removed dist/index.cjs (bundle, 3 lines, another format of dist/index.mjs)',
    ])
  })

  it('lets a file that changed show its hunks before a file added or removed whole takes the room', () => {
    const whole = (f: number, removed: boolean) =>
      excerpt(
        `dist/w${f}.js`,
        `--- a/dist/w${f}.js\n+++ b/dist/w${f}.js\n@@ ${removed ? '-1,150 +0,0' : '-0,0 +1,150'} @@\n${Array.from({length: 150}, (_, i) => `${removed ? '-' : '+'}w${f} line ${i} ${'x'.repeat(32)}`).join('\n')}\n`,
        {category: 'bundle'},
      )
    const e = makeEvidence({
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: [
          ...Array.from({length: 6}, (_, f) => whole(f, f % 2 === 1)),
          excerpt(
            'dist/index.js',
            `--- a/dist/index.mjs\n+++ b/dist/index.js\n${Array.from({length: 12}, (_, h) => hunk(h * 10 + 1, `changed${h}`, 600)).join('\n')}\n`,
            {category: 'bundle', hunks: 12, hunksShown: 12},
          ),
        ],
      },
    })
    const {user} = buildPrompt(e, 'en')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const data = JSON.parse(user) as {
      diffExcerpts: {path: string; hunksShown: number; truncated: boolean}[]
    }
    // Six whole files of about 7,000 characters each do not fit; the changed file is not what gives way.
    expect(
      data.diffExcerpts.find((x) => x.path === 'dist/index.js'),
    ).toMatchObject({hunksShown: 12, truncated: false})
    expect(data.diffExcerpts).toHaveLength(7)
    expect(data.diffExcerpts.some((x) => x.truncated)).toBe(true)
  })

  it('gives a changed file the rest of a hunk too long to show whole before a whole file grows', () => {
    const e = makeEvidence({
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: [
          ...Array.from({length: 20}, (_, f) =>
            excerpt(
              `dist/w${f}.js`,
              `--- a/dist/w${f}.js\n+++ b/dist/w${f}.js\n@@ -0,0 +1,60 @@\n${Array.from({length: 60}, (_, i) => `+w${f} line ${i} ${'x'.repeat(26)}`).join('\n')}\n`,
              {category: 'bundle'},
            ),
          ),
          // One hunk of changed lines, longer with its header than a file may show.
          excerpt(
            'dist/index.js',
            `--- a/dist/index.mjs\n+++ b/dist/index.js\n@@ -1,100 +1,100 @@\n${Array.from({length: 100}, (_, i) => `-old ${i} ${'o'.repeat(30)}\n+new ${i} ${'n'.repeat(30)}`).join('\n')}\n`,
            {category: 'bundle', truncated: true},
          ),
        ],
      },
    })
    const {user} = buildPrompt(e, 'en')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const data = JSON.parse(user) as {
      diffExcerpts: {path: string; patch: string; truncated: boolean}[]
    }
    const changed = data.diffExcerpts.find((x) => x.path === 'dist/index.js')
    // The room that is left goes to it first, not to making whole files whole.
    expect(changed?.patch.length).toBeGreaterThan(5_000)
    expect(
      data.diffExcerpts.some((x) => x.path !== 'dist/index.js' && x.truncated),
    ).toBe(true)
  })

  it('thins the excerpts by about as much as the budget is over, not far more', () => {
    const e = crowded()
    e.files.excerpts.push(
      ...Array.from({length: 6}, (_, f) =>
        excerpt(
          `lib/h${f}.js`,
          `--- a/lib/h${f}.js\n+++ b/lib/h${f}.js\n${Array.from({length: 8}, (_, h) => hunk(h * 10 + 1, `h${f}x${h}`, 700)).join('\n')}\n`,
          {hunks: 8, hunksShown: 8},
        ),
      ),
    )
    const {user, excerptsCut} = buildPrompt(e, 'en')
    expect(excerptsCut).toBeGreaterThan(0)
    // Cut excerpts and an unused budget do not go together: the prompt ends close to the budget.
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    expect(user.length).toBeGreaterThan(PROMPT_BUDGET - 1_500)
  })

  it('stays within the budget after the excerpts grow and the omitted manifest count is set', () => {
    // Forty manifest changes: none left out at first, twenty after the context step, one digit more.
    for (const files of [12, 13, 14]) {
      const e = makeEvidence({
        files: {
          status: 'ok',
          files: [],
          omitted: [],
          excerpts: Array.from({length: files}, (_, f) =>
            excerpt(
              `lib/m${f}.js`,
              `--- a/lib/m${f}.js\n+++ b/lib/m${f}.js\n${Array.from({length: 12}, (_, h) => hunk(h * 10 + 1, `m${f}h${h}`, 650)).join('\n')}\n`,
              {hunks: 12, hunksShown: 12},
            ),
          ),
        },
      })
      e.manifest = Array.from({length: 40}, (_, i) => ({
        field: 'dependencies',
        key: `dep-${i}`,
        kind: 'changed' as const,
        before: '^1.0.0',
        after: '^2.0.0',
      }))
      e.upstream.range = Array.from({length: 15}, (_, i) => ({
        version: `1.0.${i + 1}`,
        tag: `v1.0.${i + 1}`,
        url: 'https://x',
        body: 'n'.repeat(2_600),
      }))
      expect(buildPrompt(e, 'en').user.length).toBeLessThanOrEqual(
        PROMPT_BUDGET,
      )
    }
  })

  it('never shows a file header without any of its hunk', () => {
    const long = 'deep/'.repeat(42)
    const e = makeEvidence({
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: Array.from({length: 60}, (_, f) =>
          excerpt(
            `${long}f${f}.js`,
            `--- a/${long}f${f}.js\n+++ b/${long}f${f}.js\n${hunk(1, `p${f}`, 1_200)}\n`,
          ),
        ),
      },
    })
    const data = JSON.parse(buildPrompt(e, 'en').user) as {
      diffExcerpts: {patch: string}[]
    }
    expect(data.diffExcerpts.length).toBeGreaterThan(0)
    for (const x of data.diffExcerpts)
      expect(x.patch).toMatch(/\n@@ -\d+,2 \+\d+,2 @@\n[-+]p\d+/)
  })

  it('shows a hunk cut before its first changed line only once room lets that line in', () => {
    const file = (context: number) =>
      makeEvidence({
        files: {
          status: 'ok',
          files: [],
          omitted: [],
          excerpts: [
            excerpt(
              'lib/a.js',
              `--- a/lib/a.js\n+++ b/lib/a.js\n@@ -1,4 +1,4 @@\n ${'c'.repeat(context)}\n ctx\n-old\n+new\n`,
            ),
          ],
        },
      })
    const shown = (context: number) =>
      (
        JSON.parse(buildPrompt(file(context), 'en').user) as {
          diffExcerpts: {patch: string}[]
        }
      ).diffExcerpts
    expect(shown(50_000)).toEqual([])
    expect(shown(2_500).map((x) => x.patch.endsWith('\n+new\n'))).toEqual([
      true,
    ])
  })

  it('keeps every shown excerpt, small ones too, each with some of its hunk, while the notes stay whole', () => {
    const e = makeEvidence({
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: [
          ...Array.from({length: 13}, (_, f) =>
            excerpt(
              `lib/b${f}.js`,
              `--- a/lib/b${f}.js\n+++ b/lib/b${f}.js\n${Array.from({length: 4}, (_, h) => hunk(h * 10 + 1, `b${f}x${h}`, 1_300)).join('\n')}\n`,
              {hunks: 4, hunksShown: 4},
            ),
          ),
          excerpt(
            'lib/c.js',
            `--- a/lib/c.js\n+++ b/lib/c.js\n${hunk(1, 'c', 160)}\n`,
          ),
        ],
      },
    })
    e.upstream.range = Array.from({length: 16}, (_, i) => ({
      version: `1.0.${i + 1}`,
      tag: `v1.0.${i + 1}`,
      url: 'https://x',
      body: 'n'.repeat(1_816),
    }))
    const {user} = buildPrompt(e, 'en')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const data = JSON.parse(user) as {
      diffExcerpts: {path: string; patch: string}[]
      releases: {inRange: {body: string}[]}
    }
    expect(data.releases.inRange.every((r) => r.body.length === 1_816)).toBe(
      true,
    )
    expect(data.diffExcerpts.map((x) => x.path)).toEqual([
      ...Array.from({length: 13}, (_, f) => `lib/b${f}.js`),
      'lib/c.js',
    ])
    for (const x of data.diffExcerpts)
      expect(x.patch).toMatch(/\n@@[^\n]*\n[-+][bc]/)
  })

  it('gives each line of a usage snippet an id, that of the import or the call on it when there is one', () => {
    const built = buildPrompt(
      makeEvidence({
        usage: {
          ...evidence.usage,
          sites: [
            {
              ...(evidence.usage.sites[0] as (typeof evidence.usage.sites)[0]),
              snippet: [
                "3: import {run, RunError} from 'p'",
                '9: if (error instanceof RunError) {',
                '10: console.error(JSON.stringify(error))',
                '12: run({a: 1})',
              ],
              calls: [{line: 12, text: 'run({a: 1})', options: ['a']}],
            },
          ],
        },
      }),
      'en',
    )
    const data = JSON.parse(built.user) as {
      usage: {sites: {id: string; snippet: unknown[]; calls: unknown[]}[]}
    }
    expect(data.usage.sites[0]?.id).toBe('U1')
    expect(data.usage.sites[0]?.calls).toEqual([
      {id: 'U2', line: 12, text: 'run({a: 1})', options: ['a']},
    ])
    // What our code does with a caught error is no call on the package: its line is cited by itself.
    expect(data.usage.sites[0]?.snippet).toEqual([
      {id: 'U1', text: "3: import {run, RunError} from 'p'"},
      {id: 'U3', text: '9: if (error instanceof RunError) {'},
      {id: 'U4', text: '10: console.error(JSON.stringify(error))'},
      {id: 'U2', text: '12: run({a: 1})'},
    ])
    expect(built.refs.get('U4')).toEqual({
      id: 'U4',
      kind: 'usage',
      label: 'src/a.ts:10',
      short: 'src/a.ts:10',
      location: 'src/a.ts:10',
    })
  })

  it('gives each script that runs the package a usage id of its own', () => {
    const none = JSON.parse(buildPrompt(evidence, 'en').user) as {usage: object}
    expect(none.usage).not.toHaveProperty('scripts')
    const built = buildPrompt(
      makeEvidence({
        usage: {
          ...evidence.usage,
          scripts: [
            {
              file: 'package.json',
              line: 7,
              name: 'typecheck',
              command: 'tsc --noEmit',
            },
          ],
        },
      }),
      'en',
    )
    const data = JSON.parse(built.user) as {usage: {scripts: unknown[]}}
    expect(data.usage.scripts).toEqual([
      {
        id: 'U3',
        file: 'package.json',
        name: 'typecheck',
        command: 'tsc --noEmit',
      },
    ])
    expect(built.refs.get('U3')).toEqual({
      id: 'U3',
      kind: 'usage',
      label: 'package.json:7',
      short: 'package.json:7',
      location: 'package.json:7',
      script: true,
    })
    expect(built.usageComplete).toBe(true)
    // Scripts past the cap are usage the prompt does not show: a change cannot be ruled out.
    const cut = buildPrompt(
      makeEvidence({
        usage: {
          ...evidence.usage,
          scripts: [{file: 'package.json', line: 7, name: 't', command: 'tsc'}],
          scriptsOmitted: 2,
        },
      }),
      'en',
    )
    expect(
      (JSON.parse(cut.user) as {usage: {scriptsOmitted: number}}).usage
        .scriptsOmitted,
    ).toBe(2)
    expect(cut.usageComplete).toBe(false)
  })

  it('says when the usage it shows is not all of it, calls cut by the scan or the budget included', () => {
    const full = buildPrompt(evidence, 'en')
    const shown = JSON.parse(full.user) as {
      usage: {complete: boolean; sites: {callsOmitted?: number}[]}
    }
    expect(shown.usage.complete).toBe(true)
    expect(shown.usage.sites[0]).not.toHaveProperty('callsOmitted')
    expect(full.usageComplete).toBe(true)

    const e = makeEvidence({
      usage: {
        ...evidence.usage,
        sites: [
          {
            ...(evidence.usage.sites[0] as (typeof evidence.usage.sites)[0]),
            calls: Array.from({length: 30}, (_, i) => ({
              line: i + 1,
              text: `app.get('/${i}')`,
              options: [],
            })),
            callsOmitted: 5,
          },
        ],
      },
    })
    e.upstream.range = Array.from({length: 16}, (_, i) => ({
      version: `1.0.${i + 1}`,
      tag: `v1.0.${i + 1}`,
      url: 'https://x',
      body: 'n'.repeat(8_000),
    }))
    const cut = buildPrompt(e, 'en')
    const data = JSON.parse(cut.user) as {
      usage: {
        complete: boolean
        sites: {calls: unknown[]; callsOmitted?: number}[]
      }
    }
    expect(data.usage.sites[0]?.calls).toHaveLength(6)
    expect(data.usage.sites[0]?.callsOmitted).toBe(29)
    expect(data.usage.complete).toBe(false)
    expect(cut.usageComplete).toBe(false)
  })

  it('keeps the declarations of the API our code uses while diff excerpts and notes can still give room', () => {
    const e = makeEvidence({
      usage: evidence.usage,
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
                before: `export declare function run(${'a'.repeat(400)}): void`,
                after: `export declare function run(${'b'.repeat(400)}): void`,
              },
            ],
          },
        ],
      },
      files: {
        status: 'ok',
        files: [],
        omitted: [],
        excerpts: Array.from({length: 40}, (_, f) =>
          excerpt(
            `lib/f${f}.js`,
            `--- a/lib/f${f}.js\n+++ b/lib/f${f}.js\n@@ -1,2 +1,2 @@\n-${'o'.repeat(600)}\n+${'n'.repeat(600)}\n`,
          ),
        ),
      },
    })
    e.upstream.range = Array.from({length: 16}, (_, i) => ({
      version: `1.0.${i + 1}`,
      tag: `v1.0.${i + 1}`,
      url: 'https://x',
      body: 'n'.repeat(8_000),
    }))
    const {user} = buildPrompt(e, 'en')
    expect(user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    const run = (
      JSON.parse(user) as {
        apiChanges: {changes: {before?: string; after?: string}[]}[]
      }
    ).apiChanges[0]?.changes[0]
    expect(run?.before).toMatch(/^export declare function run\(a+/)
    expect(run?.after).toMatch(/^export declare function run\(b+/)
  })

  it('keeps six lines of each usage snippet when cutting snippets is enough', () => {
    const base = evidence.usage.sites[0] as (typeof evidence.usage.sites)[0]
    const e = makeEvidence({
      usage: {
        ...evidence.usage,
        total: 30,
        sites: Array.from({length: 30}, (_, s) => ({
          ...base,
          file: `src/f${s}.ts`,
          snippet: Array.from(
            {length: 8},
            (_, i) => `${i + 1}: ${'x'.repeat(150)}`,
          ),
        })),
      },
    })
    const built = buildPrompt(e, 'en')
    const data = JSON.parse(built.user) as {
      usage: {sites: {snippet: {id: string}[]}[]}
    }
    expect(data.usage.sites).toHaveLength(30)
    expect(data.usage.sites.every((x) => x.snippet.length === 6)).toBe(true)
    // A line that was cut takes its id with it: only what the prompt shows can be cited.
    expect([...built.refs.keys()].filter((id) => id.startsWith('U'))).toEqual(
      data.usage.sites.flatMap((x) => [
        ...new Set([
          (x as unknown as {id: string}).id,
          ...x.snippet.map((l) => l.id),
        ]),
      ]),
    )
  })

  it('says the usage is not complete when the last resort drops a usage site', () => {
    const base = evidence.usage.sites[0] as (typeof evidence.usage.sites)[0]
    const e = makeEvidence({
      usage: {
        ...evidence.usage,
        total: 10,
        sites: Array.from({length: 10}, (_, s) => ({
          ...base,
          file: `src/${'d'.repeat(200)}/f${s}.ts`,
          snippet: Array.from(
            {length: 6},
            (_, i) => `${i}: ${'x'.repeat(600)}`,
          ),
          calls: Array.from({length: 6}, (_, c) => ({
            line: c,
            text: `app.get('/${'p'.repeat(100)}${c}')`,
            options: [],
          })),
        })),
      },
    })
    const built = buildPrompt(e, 'en')
    const shown = (JSON.parse(built.user) as {usage: {sites: unknown[]}}).usage
      .sites.length
    expect(built.user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
    expect(shown).toBeLessThan(10)
    expect(built.usageComplete).toBe(false)
  })

  describe('when the usage is cut to the budget', () => {
    const base = evidence.usage.sites[0] as (typeof evidence.usage.sites)[0]
    const call = (line: number, text: string) => ({line, text, options: []})
    const shownSites = (sites: (typeof base)[]) => {
      const e = makeEvidence({
        usage: {...evidence.usage, total: sites.length, sites},
      })
      e.upstream.range = Array.from({length: 16}, (_, i) => ({
        version: `1.0.${i + 1}`,
        tag: `v1.0.${i + 1}`,
        url: 'https://x',
        body: 'n'.repeat(8_000),
      }))
      const built = buildPrompt(e, 'en')
      expect(built.user.length).toBeLessThanOrEqual(PROMPT_BUDGET)
      expect(built.usageComplete).toBe(false)
      return (
        JSON.parse(built.user) as {
          usage: {
            sites: {
              specifier: string
              imported: string[]
              calls: {text: string}[]
            }[]
          }
        }
      ).usage.sites
    }

    it('keeps the one site that calls something no other site calls, wherever it is in the list', () => {
      const sites = shownSites([
        ...Array.from({length: 12}, (_, i) => ({
          ...base,
          file: `src/a${i}.ts`,
          imported: ['z'],
          calls: [call(4, 'z.string().min(1)')],
        })),
        {
          ...base,
          file: 'src/z.ts',
          imported: ['z'],
          calls: [call(7, 'z.string().uuid()')],
        },
      ])
      expect(sites).toHaveLength(10)
      expect(sites.flatMap((s) => s.calls.map((c) => c.text))).toContain(
        'z.string().uuid()',
      )
    })

    it('keeps the call of a site that differs from its other calls', () => {
      const [site] = shownSites([
        {
          ...base,
          calls: [
            ...Array.from({length: 20}, (_, i) => call(i + 1, 'z.string()')),
            call(21, 'z.string().uuid()'),
          ],
        },
      ])
      expect(site?.calls).toHaveLength(6)
      expect(site?.calls.at(-1)?.text).toBe('z.string().uuid()')
    })

    it('keeps the one site that imports a name no other site imports', () => {
      const sites = shownSites([
        ...Array.from({length: 12}, (_, i) => ({
          ...base,
          file: `src/a${i}.ts`,
          imported: ['run'],
        })),
        {...base, file: 'src/z.ts', imported: ['stop']},
      ])
      expect(sites).toHaveLength(10)
      expect(sites.flatMap((s) => s.imported)).toContain('stop')
    })

    const site = (
      file: string,
      texts: string[],
      specifier = base.specifier,
    ) => ({
      ...base,
      file,
      specifier,
      imported: ['z'],
      calls: texts.map((text, i) => call(i + 1, text)),
    })
    const repeated = (n: number, texts: string[]) =>
      Array.from({length: n}, (_, i) => site(`src/a${i}.ts`, texts))
    const texts = (sites: ReturnType<typeof shownSites>) =>
      sites.flatMap((s) => s.calls.map((c) => c.text))

    it('does not count on a call of another site that is cut later', () => {
      const chain = ['min', 'max', 'email', 'url', 'trim', 'optional', 'uuid']
      const sites = shownSites([
        ...repeated(9, ['z.string().min(1)']),
        site('src/y.ts', ['z.string().uuid()']),
        site(
          'src/z.ts',
          chain.map((name) => `z.string().${name}()`),
        ),
      ])
      expect(texts(sites)).toContain('z.string().uuid()')
    })

    it.each([
      'User',
      '(User | null)[]',
      'ApiResponse<Page<User>>',
      '() => void',
    ])('counts a call with the type argument %s', (type) => {
      const post = `api.post<${type}>('/users', data)`
      const [only] = shownSites([
        site('src/a.ts', [
          ...Array.from({length: 6}, (_, i) => `api.get('/${i}')`),
          post,
        ]),
      ])
      expect(only?.calls.at(-1)?.text).toBe(post)
    })

    it('tells a method from a function of the same name in an argument', () => {
      const sites = shownSites([
        ...repeated(10, ['z.string().default(uuid())']),
        site('src/y.ts', ['z.string().uuid()']),
      ])
      expect(texts(sites)).toContain('z.string().uuid()')
    })

    it('tells the same name of two entry points apart', () => {
      const sites = shownSites([
        ...Array.from({length: 10}, (_, i) =>
          site(`src/a${i}.ts`, ['parse(x)'], 'p/legacy'),
        ),
        site('src/z.ts', ['parse(x)'], 'p'),
      ])
      expect(sites.map((s) => s.specifier)).toContain('p')
    })

    it('counts a function called with type arguments', () => {
      const [only] = shownSites([
        site('src/a.ts', [
          ...Array.from({length: 6}, (_, i) => `run(${i})`),
          'create<Page<User>>()',
        ]),
      ])
      expect(only?.calls.at(-1)?.text).toBe('create<Page<User>>()')
    })

    it.each(['client.onError?.(error)', 'onError?.(error)'])(
      'counts the optional call %s',
      (optional) => {
        const [only] = shownSites([
          site('src/a.ts', [
            ...Array.from({length: 6}, (_, i) => `client.get('/${i}')`),
            optional,
          ]),
        ])
        expect(only?.calls.at(-1)?.text).toBe(optional)
      },
    )

    it.each([
      (i: number) => `z.string().default('profile.uuid.v${i}')`,
      (i: number) => `z.string().default("it's.uuid.v${i}")`,
      (i: number) => `z.string().default('it\\'s.uuid.v${i}')`,
      (i: number) => `z.string().default(\`a.uuid.v${i}`,
    ])('does not count the text of a string (%#)', (text) => {
      const [only] = shownSites([
        site('src/a.ts', [
          'z.string().uuid()',
          ...Array.from({length: 6}, (_, i) => text(i)),
        ]),
      ])
      expect(only?.calls[0]?.text).toBe('z.string().uuid()')
    })

    it('counts a member on the way to the method', () => {
      const sites = shownSites([
        ...repeated(9, ['z.number()']),
        site('src/y.ts', ['z.coerce.number()']),
        site('src/z.ts', ['z.string()']),
      ])
      expect(texts(sites)).toContain('z.coerce.number()')
    })

    it('keeps an entry point that is only imported for its side effects', () => {
      const sites = shownSites([
        ...repeated(9, ["dayjs().format('YYYY')"]),
        {...site('src/y.ts', [], 'dayjs/locale/ko'), imported: []},
        site('src/z.ts', ["dayjs().add(1, 'day')"]),
      ])
      expect(sites.map((s) => s.specifier)).toContain('dayjs/locale/ko')
    })

    it('tells the same method of two entry points apart', () => {
      const sites = shownSites([
        ...Array.from({length: 9}, (_, i) =>
          site(`src/a${i}.ts`, ['z.string().uuid()'], 'zod/v3'),
        ),
        site('src/x.ts', ['z.string().min(1)'], 'zod'),
        site('src/y.ts', ['z.string().uuid()'], 'zod'),
        site('src/z.ts', ['z.string().email()'], 'zod'),
      ])
      expect(texts(sites.filter((s) => s.specifier === 'zod'))).toContain(
        'z.string().uuid()',
      )
    })

    it('drops the sites that repeat others first when 10 are still too many', () => {
      const keys = Array.from(
        {length: 12},
        (_, i) => `${'k'.repeat(40)}${i + 10}`,
      )
      const object = `z.object({${keys.map((k) => `${k}: 1`).join(', ')}})`
      const sites = shownSites([
        ...repeated(12, Array(6).fill(object)).map((s) => ({
          ...s,
          calls: s.calls.map((c) => ({...c, options: keys})),
        })),
        site('src/z.ts', ['z.string().uuid()']),
      ])
      expect(sites.length).toBeLessThan(10)
      expect(texts(sites)).toContain('z.string().uuid()')
    })
  })
})
