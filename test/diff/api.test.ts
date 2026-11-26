import {fileURLToPath} from 'node:url'

import {describe, expect, it} from 'vitest'

import {diffApi} from '../../src/diff/api.ts'

const fixture = (name: string) =>
  fileURLToPath(new URL(`../fixtures/api/${name}`, import.meta.url))

describe('diffApi', async () => {
  const diffs = await diffApi({
    name: 'fixture-api',
    dirA: fixture('v1'),
    dirB: fixture('v2'),
    specifiers: [],
  })
  const esm = diffs.find((d) => d.condition === 'import')!
  const cjs = diffs.find((d) => d.condition === 'require')!
  const change = (diff: typeof esm, name: string, kind?: string) =>
    diff.changes.find((c) => c.name === name && (!kind || c.kind === kind))

  it('compares import and require type entries separately', () => {
    expect(diffs.map((d) => [d.specifier, d.condition, d.status])).toEqual([
      ['fixture-api', 'import', 'bundled'],
      ['fixture-api', 'require', 'bundled'],
    ])
    expect(change(esm, 'removedFn')?.kind).toBe('removed')
    expect(change(cjs, 'removedFn')).toBeUndefined()
  })

  it('reports a call contract change through a referenced internal type', () => {
    expect(change(esm, 'run')).toMatchObject({
      kind: 'changed',
      via: ['Options'],
    })
  })

  it('reports class member changes', () => {
    expect(change(esm, 'Client')?.members).toEqual([
      {
        name: 'timeout',
        kind: 'changed',
        before: 'timeout?: number;',
        after: 'timeout?: string;',
      },
    ])
  })

  it('reports newly deprecated exports and keeps string literal whitespace', () => {
    expect(change(esm, 'oldFn', 'deprecated')).toBeDefined()
    expect(change(esm, 'Mode')).toMatchObject({
      kind: 'changed',
      before: "export type Mode = 'a  b';",
      after: "export type Mode = 'a b';",
    })
  })

  it('lists re-exports it cannot resolve separately', () => {
    expect(esm.unresolved).toEqual(['Ext'])
    expect(change(esm, 'Ext')).toBeUndefined()
  })

  it('distinguishes packages without types from removed type entries', async () => {
    const none = await diffApi({
      name: 'untyped',
      dirA: fixture('untyped'),
      dirB: fixture('typed-gone'),
      specifiers: [],
    })
    expect(none.map((d) => d.status)).toEqual(['none'])
    const removed = await diffApi({
      name: 'fixture-api',
      dirA: fixture('v1'),
      dirB: fixture('untyped'),
      specifiers: ['fixture-api'],
    })
    expect(removed.map((d) => d.status)).toEqual([
      'entry-removed',
      'entry-removed',
    ])
  })
})
