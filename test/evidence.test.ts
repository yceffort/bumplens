import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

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

  it('looks up later versions only when the target still matches vulnerabilities', async () => {
    const npm = fakeNpm({
      'fixture-api': {
        tarballs,
        versions: ['1.0.0', '2.0.0', '2.1.0', '2.2.0'],
        meta: {'2.2.0': {deprecated: 'compromised, use 2.3.0'}},
      },
    })
    const others = quietFetch()
    const fetchImpl = (async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      if (String(input).endsWith('/querybatch')) {
        const queries = JSON.parse(String(init?.body)).queries as {
          version: string
        }[]
        return Response.json({
          results: queries.map((q) => ({
            vulns: q.version === '2.2.0' ? [] : [{id: 'GHSA-x'}],
          })),
        })
      }
      return others(input, init)
    }) as typeof fetch
    const e = await collectEvidence(bump, context({npm, fetchImpl}))
    expect(e.osv.both.map((v) => v.id)).toEqual(['GHSA-x'])
    expect(e.later).toEqual({
      status: 'ok',
      checked: [
        {version: '2.1.0', count: 1},
        {version: '2.2.0', count: 0},
      ],
      total: 2,
      clean: '2.2.0',
      cleanDeprecated: 'compromised, use 2.3.0',
      cleanChecked: true,
    })
    const quiet = await collectEvidence(bump, context({npm}))
    expect(quiet.later).toBeUndefined()
    // When npm cannot say whether the candidate is deprecated, the report must not imply it is not.
    const flaky = {
      ...npm,
      run: (async (cmd, args, opts) =>
        args[0] === 'view' && args[1] === 'fixture-api@2.2.0'
          ? {stdout: '', stderr: 'E503', code: 1}
          : npm.run(cmd, args, opts)) as typeof npm.run,
    }
    const unknown = await collectEvidence(
      bump,
      context({npm: flaky, fetchImpl}),
    )
    expect(unknown.later).toMatchObject({clean: '2.2.0', cleanChecked: false})
    expect(unknown.later?.cleanDeprecated).toBeUndefined()
  })

  it('finds the scripts that run a package nothing imports, and says when one could not be read', async () => {
    const version = (v: string) => {
      const dir = mkdtempSync(join(tmpdir(), 'bumplens-cli-'))
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({
          name: 'fixture-cli',
          version: v,
          bin: {fcli: 'cli.js'},
        }),
      )
      writeFileSync(join(dir, 'cli.js'), `console.log('${v}')\n`)
      return dir
    }
    const packed = await packFixtures({
      'fixture-cli@1.0.0': version('1.0.0'),
      'fixture-cli@2.0.0': version('2.0.0'),
    })
    const cwd = await gitRepo({
      'package.json': JSON.stringify({scripts: {lint: 'fcli .'}}),
    })
    const cli: Bump = {
      ...bump,
      name: 'fixture-cli',
      importNames: ['fixture-cli'],
    }
    const ctx = context({
      cwd,
      osv: false,
      github: false,
      npm: fakeNpm({
        'fixture-cli': {tarballs: packed, versions: ['1.0.0', '2.0.0']},
      }),
    })
    const e = await collectEvidence(cli, ctx)
    expect(e.usage).toMatchObject({
      status: 'ok',
      total: 0,
      scripts: [
        {file: 'package.json', line: 1, name: 'lint', command: 'fcli .'},
      ],
    })
    // A package.json that is there and cannot be read: the usage is not all there is to know.
    mkdirSync(join(cwd, 'packages/x/package.json'), {recursive: true})
    const partial = await collectEvidence(
      {...cli, importers: ['.', 'packages/x']},
      {...ctx, allImporters: ['.', 'packages/x']},
    )
    expect(partial.usage.status).toBe('failed')
    expect(partial.usage.scripts).toHaveLength(1)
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
