import {mkdtempSync, readdirSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {beforeAll, describe, expect, it} from 'vitest'

import {analyzeBumps, type AnalyzeOptions} from '../src/analyze.ts'
import type {LlmProvider} from '../src/llm/provider.ts'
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
