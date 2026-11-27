import {describe, expect, it} from 'vitest'

import type {PackageEvidence} from '../src/evidence.ts'
import {combine, floorFor} from '../src/verdict.ts'
import {makeEvidence} from './helpers.ts'

const evidence = makeEvidence

const api = (
  changes: PackageEvidence['api']['diffs'][number]['changes'],
  status: 'bundled' | 'entry-removed' = 'bundled',
) => ({
  status: 'ok' as const,
  diffs: [
    {
      specifier: 'p',
      condition: 'both' as const,
      status,
      changes,
      unresolved: [],
    },
  ],
})

const vuln = (id: string) => ({
  id,
  aliases: [],
  url: `https://osv.dev/vulnerability/${id}`,
})

describe('floorFor', () => {
  it('is risky when a used export is removed', () => {
    expect(
      floorFor(evidence({api: api([{name: 'run', kind: 'removed'}])})).floor,
    ).toBe('risky')
  })

  it('needs review when a used export changed, ignoring unused ones', () => {
    expect(
      floorFor(evidence({api: api([{name: 'run', kind: 'changed'}])})).floor,
    ).toBe('review')
    expect(
      floorFor(evidence({api: api([{name: 'other', kind: 'removed'}])})).floor,
    ).toBeNull()
  })

  it('needs review when the used type entry is removed', () => {
    expect(floorFor(evidence({api: api([], 'entry-removed')})).floor).toBe(
      'review',
    )
  })

  it('does not apply usage rules to transitive bumps', () => {
    const e = evidence({api: api([{name: 'run', kind: 'removed'}])})
    e.bump.direct = false
    expect(floorFor(e).floor).toBeNull()
  })

  it('uses vulnerabilities and deprecation', () => {
    expect(
      floorFor(
        evidence({
          osv: {
            status: 'ok',
            fromOnly: [],
            both: [],
            toOnly: [vuln('A')],
            detailed: 1,
          },
        }),
      ).floor,
    ).toBe('risky')
    expect(
      floorFor(
        evidence({
          osv: {
            status: 'ok',
            fromOnly: [],
            both: [vuln('B')],
            toOnly: [],
            detailed: 1,
          },
        }),
      ).floor,
    ).toBe('review')
    expect(
      floorFor(
        evidence({
          registry: {
            status: 'ok',
            repositoryChanged: false,
            later: [],
            versions: [],
            deprecated: 'old',
          },
        }),
      ).floor,
    ).toBe('review')
  })

  it('needs review when an install script is added or changed, for transitive bumps too', () => {
    const e = evidence({
      manifest: [
        {
          field: 'scripts',
          key: 'postinstall',
          kind: 'added',
          after: 'node setup.js',
        },
        {
          field: 'scripts',
          key: 'install',
          kind: 'changed',
          before: 'node-gyp rebuild',
          after: 'node x.js',
        },
      ],
    })
    e.bump.direct = false
    expect(floorFor(e)).toMatchObject({
      floor: 'review',
      reasons: [
        {
          code: 'install-script',
          script: 'postinstall',
          kind: 'added',
          command: 'node setup.js',
        },
        {
          code: 'install-script',
          script: 'install',
          kind: 'changed',
          command: 'node x.js',
        },
      ],
    })
  })

  it('leaves out install scripts removed and prepare, which a registry install does not run', () => {
    const e = evidence({
      manifest: [
        {field: 'scripts', key: 'postinstall', kind: 'removed', before: 'x'},
        {field: 'scripts', key: 'prepare', kind: 'added', after: 'tsc'},
        // npm skips an empty script and drops one that is not a string.
        {
          field: 'scripts',
          key: 'install',
          kind: 'changed',
          before: 'node x.js',
          after: ' ',
        },
        {field: 'scripts', key: 'preinstall', kind: 'added', after: false},
      ],
    })
    expect(floorFor(e).floor).toBeNull()
  })

  it('puts an install script ahead of a changed declaration', () => {
    const e = evidence({
      api: api([{name: 'run', kind: 'changed'}]),
      manifest: [
        {field: 'scripts', key: 'preinstall', kind: 'added', after: 'curl x'},
      ],
    })
    expect(floorFor(e).reasons.map((r) => r.code)).toEqual([
      'install-script',
      'export-changed',
    ])
  })

  it('needs review when the repository changed', () => {
    expect(
      floorFor(
        evidence({
          registry: {
            status: 'ok',
            repository: 'https://github.com/evil/p',
            previousRepository: 'https://github.com/o/p',
            repositoryChanged: true,
            later: [],
            versions: [],
          },
        }),
      ),
    ).toMatchObject({
      floor: 'review',
      reasons: [
        {
          code: 'repository-changed',
          from: 'https://github.com/o/p',
          to: 'https://github.com/evil/p',
        },
      ],
    })
  })

  it('blocks safe when core evidence failed', () => {
    expect(
      floorFor(
        evidence({
          osv: {
            status: 'failed',
            fromOnly: [],
            both: [],
            toOnly: [],
            detailed: 0,
          },
        }),
      ).safeBlocked,
    ).toEqual(['osv'])
  })
})

describe('combine', () => {
  const none = {floor: null, reasons: [], safeBlocked: []}
  it('raises the LLM verdict to the floor', () => {
    expect(
      combine('safe', {floor: 'review', reasons: [], safeBlocked: []}),
    ).toEqual({verdict: 'review', raised: true})
    expect(
      combine('risky', {floor: 'review', reasons: [], safeBlocked: []}),
    ).toEqual({verdict: 'risky', raised: false})
  })

  it('turns a blocked safe into review', () => {
    expect(
      combine('safe', {floor: null, reasons: [], safeBlocked: ['osv']}),
    ).toEqual({verdict: 'review', raised: true})
  })

  it('falls back to the floor or unknown without an LLM', () => {
    expect(
      combine(undefined, {floor: 'risky', reasons: [], safeBlocked: []})
        .verdict,
    ).toBe('risky')
    expect(combine(undefined, none).verdict).toBe('unknown')
  })
})

describe('floorFor per specifier', () => {
  it('blocks safe when the file diff failed', () => {
    const e = evidence({
      files: {status: 'failed', files: [], excerpts: [], omitted: []},
    })
    expect(floorFor(e).safeBlocked).toEqual(['files'])
  })

  it('only compares the names used through the same specifier', () => {
    const e = evidence({
      usage: {
        status: 'ok',
        sites: [],
        total: 2,
        specifiers: ['p/a', 'p/b'],
        usedNames: ['other', 'run'],
        usedBySpecifier: {'p/a': ['run'], 'p/b': ['other']},
      },
      api: {
        status: 'ok',
        diffs: [
          {
            specifier: 'p/b',
            condition: 'both',
            status: 'bundled',
            unresolved: [],
            changes: [{name: 'run', kind: 'removed'}],
          },
        ],
      },
    })
    expect(floorFor(e).floor).toBeNull()
  })

  it('keeps the floor from usage found before the scan failed', () => {
    const e = evidence({
      usage: {
        status: 'failed',
        sites: [],
        total: 1,
        specifiers: ['p'],
        usedNames: ['run'],
        usedBySpecifier: {p: ['run']},
      },
      api: api([{name: 'run', kind: 'removed'}]),
    })
    const floor = floorFor(e)
    expect(floor.floor).toBe('risky')
    expect(floor.safeBlocked).toEqual(['usage'])
  })
})
