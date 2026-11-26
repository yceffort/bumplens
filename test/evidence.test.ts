import {beforeAll, describe, expect, it} from 'vitest'

import {
  type CollectContext,
  collectEvidence,
  realSpecifier,
} from '../src/evidence.ts'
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
    'src/a.ts':
      "import {run, Client} from 'fixture-api'\nrun({path: 'x'})\nnew Client()\n",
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

function context(overrides: Partial<CollectContext> = {}): CollectContext {
  return {
    cwd: repo,
    allImporters: ['.'],
    osv: true,
    github: true,
    npm: fakeNpm({
      'fixture-api': {
        tarballs,
        versions: ['1.0.0', '2.0.0'],
        meta: {'2.0.0': {repository: 'github:o/fixture-api'}},
      },
    }),
    fetchImpl: quietFetch(),
    diffBudget: 60_000,
    ...overrides,
  }
}

describe('realSpecifier', () => {
  it('maps alias import names to the real package name', () => {
    expect(
      realSpecifier('string-width-cjs/x', ['string-width-cjs'], 'string-width'),
    ).toBe('string-width/x')
    expect(
      realSpecifier('string-width-cjs', ['string-width-cjs'], 'string-width'),
    ).toBe('string-width')
  })
})

describe('collectEvidence', () => {
  it('fills every evidence source', async () => {
    const e = await collectEvidence(bump, context())
    expect(e.tarball.status).toBe('ok')
    expect(e.usage.usedNames).toEqual(['Client', 'run'])
    expect(e.api.status).toBe('ok')
    expect(
      e.api.diffs
        .flatMap((d) => d.changes)
        .some((c) => c.name === 'run' && c.kind === 'changed'),
    ).toBe(true)
    expect(e.files.excerpts.length).toBeGreaterThan(0)
    expect(e.manifest).toEqual([])
    expect(e.osv.status).toBe('ok')
    expect(e.upstream.repo).toBe('o/fixture-api')
    expect(e.registry.status).toBe('ok')
  })

  it('keeps other evidence when the tarball cannot be fetched', async () => {
    const e = await collectEvidence(
      bump,
      context({
        npm: fakeNpm({
          'fixture-api': {
            tarballs,
            versions: ['1.0.0', '2.0.0'],
            failPack: true,
          },
        }),
      }),
    )
    expect(e.tarball.status).toBe('failed')
    expect(e.api.status).toBe('failed')
    expect(e.files.status).toBe('failed')
    expect(e.usage.status).toBe('ok')
    expect(e.warnings.some((w) => w.startsWith('tarball failed'))).toBe(true)
  })

  it('does not scan usage for transitive bumps', async () => {
    const e = await collectEvidence(
      {...bump, direct: false, importers: [], importNames: []},
      context({osv: false, github: false}),
    )
    expect(e.usage.status).toBe('disabled')
    expect(e.osv.status).toBe('disabled')
    expect(e.upstream.status).toBe('disabled')
  })
})
