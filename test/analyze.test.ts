import {mkdtempSync, readdirSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {beforeAll, describe, expect, it} from 'vitest'

import {analyzeBumps, type AnalyzeOptions} from '../src/analyze.ts'
import {type LlmProvider, httpProvider} from '../src/llm/provider.ts'
import type {Bump} from '../src/types.ts'
import {
  fakeNpm,
  fixturePath,
  gitRepo,
  packFixtures,
  quietFetch,
} from './helpers.ts'

let tarballs: Record<string, string>
let repo: string

beforeAll(async () => {
  tarballs = await packFixtures({
    'fixture-api@1.0.0': fixturePath('api/v1'),
    'fixture-api@2.0.0': fixturePath('api/v2'),
  })
  repo = await gitRepo({
    'src/a.mts':
      "import {removedFn, run} from 'fixture-api'\nremovedFn()\nrun({path: 'x'})\n",
  })
})

const bump: Bump = {
  name: 'fixture-api',
  from: '1.0.0',
  to: '2.0.0',
  kind: 'upgrade',
  change: 'major',
  direct: true,
  pairing: 'exact',
  importNames: ['fixture-api'],
  importers: ['.'],
  dependents: [],
}

function provider(replies: string[]): LlmProvider & {calls: string[]} {
  const calls: string[] = []
  return {
    label: 'fake-model',
    calls,
    async complete(_system, user) {
      calls.push(user)
      return replies.shift() ?? ''
    },
  }
}

function options(llm: LlmProvider | null): AnalyzeOptions {
  return {
    ctx: {
      cwd: repo,
      allImporters: ['.'],
      osv: true,
      github: false,
      npm: fakeNpm({'fixture-api': {tarballs, versions: ['1.0.0', '2.0.0']}}),
      fetchImpl: quietFetch(),
      diffBudget: 60_000,
    },
    provider: llm,
    language: 'ko',
    maxPackages: 20,
  }
}

const input = (bumps: Bump[]) => ({
  bumps,
  skipped: [],
  lockfile: 'package-lock.json',
  base: 'a',
  head: 'b',
})

const answer = JSON.stringify({
  verdict: 'safe',
  headline: 'h',
  changes: [],
  knownIssues: [],
  impact: [{ref: 'U1', note: 'uses removedFn'}],
  recommendation: 'r',
})

describe('analyzeBumps', () => {
  it('raises an LLM safe verdict to the deterministic floor', async () => {
    const llm = provider([answer])
    const report = await analyzeBumps(input([bump]), options(llm))
    const [p] = report.packages
    expect(p?.llm?.verdict).toBe('safe')
    expect(p?.verdict).toBe('risky')
    expect(p?.raised).toBe(true)
    expect(p?.reasons).toContainEqual({
      code: 'export-removed',
      name: 'removedFn',
    })
    expect(report.model).toBe('fake-model')
  })

  it('retries once when the reply is not valid JSON', async () => {
    const llm = provider(['not json', answer])
    const report = await analyzeBumps(input([bump]), options(llm))
    expect(llm.calls).toHaveLength(2)
    expect(llm.calls[1]).toContain('Return only the JSON object')
    expect(report.packages[0]?.llm).toBeDefined()
  })

  it('does not ask again when the answer was cut at the output token limit', async () => {
    let asked = 0
    const cut = httpProvider({
      baseUrl: 'https://llm.example.com/v1',
      model: 'm',
      fetchImpl: (async () => {
        asked++
        return Response.json({
          choices: [
            {message: {content: answer.slice(0, 40)}, finish_reason: 'length'},
          ],
          usage: {completion_tokens: 4096},
        })
      }) as typeof fetch,
    })
    const report = await analyzeBumps(input([bump]), options(cut))
    // The same prompt would be cut at the same place: a second call only costs.
    expect(asked).toBe(1)
    expect(report.packages[0]?.llmError).toContain(
      'cut at the output token limit after 4096 tokens',
    )
    expect(report.packages[0]?.verdict).toBe('risky')
  })

  it('keeps the deterministic verdict when the LLM keeps failing', async () => {
    const report = await analyzeBumps(
      input([bump]),
      options(provider(['nope', 'still nope'])),
    )
    expect(report.packages[0]?.llmError).toMatch(/not valid JSON/)
    expect(report.packages[0]?.verdict).toBe('risky')
  })

  it('reuses the answer kept for the same prompt, and keeps only answers that parsed', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'bumplens-cache-')), 'llm')
    const first = provider(['not json', answer])
    const kept = await analyzeBumps(input([bump]), {
      ...options(first),
      llmCache: dir,
    })
    expect(first.calls).toHaveLength(2)
    expect(kept.packages[0]?.llmCached).toBeUndefined()
    expect(readdirSync(dir)).toHaveLength(1)
    const second = provider([])
    const reused = await analyzeBumps(input([bump]), {
      ...options(second),
      llmCache: dir,
    })
    expect(second.calls).toEqual([])
    expect(reused.packages[0]?.llmCached).toBe(true)
    expect(reused.packages[0]?.llm).toEqual(kept.packages[0]?.llm)
    // Another backend is another key, even under the same label.
    const other = provider([answer])
    await analyzeBumps(input([bump]), {
      ...options({...other, id: 'fake-model --other'}),
      llmCache: dir,
    })
    expect(other.calls).toHaveLength(1)
    expect(readdirSync(dir)).toHaveLength(2)
  })

  it('asks again when the kept answer no longer parses, and keeps nothing for a failed one', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bumplens-cache-'))
    const failing = provider(['nope', 'still nope'])
    await analyzeBumps(input([bump]), {...options(failing), llmCache: dir})
    expect(readdirSync(dir)).toEqual([])
    await analyzeBumps(input([bump]), {
      ...options(provider([answer])),
      llmCache: dir,
    })
    const [file] = readdirSync(dir)
    writeFileSync(join(dir, file!), 'broken')
    const again = provider([answer])
    const report = await analyzeBumps(input([bump]), {
      ...options(again),
      llmCache: dir,
    })
    expect(again.calls).toHaveLength(1)
    expect(report.packages[0]?.llmCached).toBeUndefined()
    expect(report.packages[0]?.llm?.verdict).toBe('safe')
  })

  it('lists additions, removals and bumps over the limit without analyzing them', async () => {
    const added: Bump = {
      ...bump,
      name: 'new-one',
      kind: 'added',
      from: undefined as never,
    }
    delete (added as Partial<Bump>).from
    const report = await analyzeBumps(
      input([bump, added, {...bump, name: 'extra'}]),
      {...options(null), maxPackages: 1},
    )
    expect(report.packages.map((p) => p.bump.name)).toEqual(['fixture-api'])
    expect(report.listed.map((b) => b.name)).toEqual(['new-one', 'extra'])
  })

  it('asks the LLM about at most maxLlmPackages packages, those our code uses first', async () => {
    // In the order the lockfile diff gives them: a direct dependency nothing imports, the one our
    // code imports, and a transitive one.
    const unused: Bump = {...bump, importNames: ['never-imported']}
    const transitive: Bump = {...bump, direct: false, importNames: []}
    const llm = provider([answer, answer, answer])
    const report = await analyzeBumps(input([unused, bump, transitive]), {
      ...options(llm),
      maxLlmPackages: 1,
    })
    expect(llm.calls).toHaveLength(1)
    expect(JSON.parse(llm.calls[0]!).usage.total).toBe(1)
    // Every package is still analyzed by the rules; only the LLM is held back.
    expect(
      report.packages.map((p) => [Boolean(p.llm), p.llmSkipped ?? false]),
    ).toEqual([
      [false, true],
      [true, false],
      [false, true],
    ])
    expect(
      report.packages.every((p) => p.evidence.tarball.status === 'ok'),
    ).toBe(true)
    // With room for two, the other direct dependency comes before the transitive one.
    const two = provider([answer, answer, answer])
    const second = await analyzeBumps(input([transitive, unused, bump]), {
      ...options(two),
      maxLlmPackages: 2,
    })
    expect(second.packages.map((p) => Boolean(p.llm))).toEqual([
      false,
      true,
      true,
    ])
    // Zero asks nothing; no limit asks about all, and nothing is marked as held back.
    const none = provider([answer])
    await analyzeBumps(input([bump]), {...options(none), maxLlmPackages: 0})
    expect(none.calls).toEqual([])
    const all = provider([answer, answer, answer])
    const whole = await analyzeBumps(
      input([unused, bump, transitive]),
      options(all),
    )
    expect(all.calls).toHaveLength(3)
    expect(whole.packages.some((p) => p.llmSkipped)).toBe(false)
    // Without an LLM at all, nothing was held back by the limit.
    const off = await analyzeBumps(input([bump]), {
      ...options(null),
      maxLlmPackages: 0,
    })
    expect(off.packages[0]?.llmSkipped).toBeUndefined()
  })

  it('looks up the packages new to the lockfile on OSV and reports those with something to check', async () => {
    const fresh = (name: string, extra: Partial<Bump> = {}): Bump => {
      const added: Bump = {
        ...bump,
        name,
        kind: 'added',
        direct: false,
        ...extra,
      }
      delete (added as Partial<Bump>).from
      return added
    }
    const fetchImpl = (async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      const url = String(input)
      if (url.endsWith('/querybatch')) {
        const {queries} = JSON.parse(String(init?.body)) as {
          queries: {package: {name: string}}[]
        }
        return Response.json({
          results: queries.map((q) =>
            q.package.name === 'vulnerable' ? {vulns: [{id: 'GHSA-x'}]} : {},
          ),
        })
      }
      return Response.json({database_specific: {severity: 'HIGH'}})
    }) as typeof fetch
    const base = options(null)
    const report = await analyzeBumps(
      input([
        fresh('vulnerable', {direct: true}),
        fresh('old', {deprecated: 'use new instead'}),
        fresh('native', {installScript: true}),
        fresh('clean'),
      ]),
      {...base, ctx: {...base.ctx, fetchImpl}},
    )
    expect(report.packages).toEqual([])
    expect(report.added).toEqual({
      total: 4,
      osv: 'ok',
      findings: [
        {
          name: 'vulnerable',
          version: '2.0.0',
          direct: true,
          vulns: [
            {
              id: 'GHSA-x',
              aliases: [],
              severity: 'HIGH',
              url: 'https://osv.dev/vulnerability/GHSA-x',
            },
          ],
        },
        {
          name: 'old',
          version: '2.0.0',
          direct: false,
          vulns: [],
          deprecated: 'use new instead',
        },
        {
          name: 'native',
          version: '2.0.0',
          direct: false,
          vulns: [],
          installScript: true,
        },
      ],
    })
    // With OSV off the lockfile's own findings still stand, and nothing is asked.
    const off = await analyzeBumps(
      input([fresh('vulnerable'), fresh('native', {installScript: true})]),
      {...base, ctx: {...base.ctx, osv: false, fetchImpl}},
    )
    expect(off.added?.osv).toBe('disabled')
    expect(off.added?.findings.map((f) => f.name)).toEqual(['native'])
    // A version the lockfile already had (a transitive dependency made direct) is not new to it.
    const moved = await analyzeBumps(
      input([fresh('native', {installScript: true, alreadyInstalled: true})]),
      {...base, ctx: {...base.ctx, fetchImpl}},
    )
    expect(moved.listed.map((b) => b.name)).toEqual(['native'])
    expect(moved.added).toBeUndefined()
    // No new package, nothing to report.
    expect((await analyzeBumps(input([bump]), base)).added).toBeUndefined()
  })

  it('lists a transitive platform-specific package without analyzing it, so it takes no place under the limit', async () => {
    const binary: Bump = {
      ...bump,
      name: '@fixture/linux-x64',
      direct: false,
      platform: true,
    }
    const report = await analyzeBumps(
      input([binary, {...binary, name: '@fixture/darwin-arm64'}, bump]),
      {...options(null), maxPackages: 1},
    )
    expect(report.packages.map((p) => p.bump.name)).toEqual(['fixture-api'])
    expect(report.listed.map((b) => b.name)).toEqual([
      '@fixture/linux-x64',
      '@fixture/darwin-arm64',
    ])
  })

  it('still analyzes a platform-specific package the project depends on directly', async () => {
    const report = await analyzeBumps(
      input([{...bump, platform: true}]),
      options(null),
    )
    expect(report.packages.map((p) => p.bump.name)).toEqual(['fixture-api'])
    expect(report.listed).toEqual([])
  })
})
