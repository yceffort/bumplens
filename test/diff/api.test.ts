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
      // What changed in the type, not only its name: a reader cannot act on the name alone.
      viaDetails: [
        {
          name: 'Options',
          before: 'export interface Options {\n    path: string;\n}',
          after: 'export interface Options {\n    path: number;\n}',
        },
      ],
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

  it('tells same-named types in different files apart and follows import() types', async () => {
    const [edge] = await diffApi({
      name: 'edge',
      dirA: fixture('edge-v1'),
      dirB: fixture('edge-v2'),
      specifiers: [],
    })
    const find = (name: string) => edge!.changes.find((c) => c.name === name)
    expect(find('useA')).toBeUndefined()
    expect(find('useB')).toMatchObject({kind: 'changed', via: ['Options']})
    expect(find('inline')).toMatchObject({kind: 'changed', via: ['Config']})
  })

  it('keeps the change of each referenced type apart when two share a name, and a change in whitespace alone', async () => {
    const [d] = await diffApi({
      name: 'edge9',
      dirA: fixture('edge9-v1'),
      dirB: fixture('edge9-v2'),
      specifiers: [],
    })
    const find = (name: string) => d!.changes.find((c) => c.name === name)
    // Two types named Options, from two files, both changed: one must not hide the other.
    expect(find('both')?.via).toEqual(['Options'])
    expect(find('both')?.viaDetails).toEqual([
      {
        name: 'a.d.ts:Options',
        before: 'export interface Options {\n    timeout: number;\n}',
        after: 'export interface Options {\n    timeout: number | string;\n}',
      },
      {
        name: 'b.d.ts:Options',
        before: 'export interface Options {\n    retries?: number;\n}',
        after: 'export interface Options {\n    retries: number;\n}',
      },
    ])
    // The details follow the order of the names they are shown after.
    expect(find('cased')?.via).toEqual(['Zed', 'alpha'])
    expect(find('cased')?.viaDetails?.map((v) => v.name)).toEqual([
      'Zed',
      'alpha',
    ])
    // The accepted literal changed by a space: the two sides stay different.
    expect(find('spaced')?.viaDetails).toEqual([
      {
        name: 'Spaced',
        before: "export type Spaced = 'a  b';",
        after: "export type Spaced = 'a b';",
      },
    ])
  })

  it('tells what changed in a module namespace by its exports, not by the file that lists them', async () => {
    const [d] = await diffApi({
      name: 'edge10',
      dirA: fixture('edge10-v1'),
      dirB: fixture('edge10-v2'),
      specifiers: [],
    })
    // `import * as z from './external.js'; export {z}`: z is the module, its exports are its members.
    expect(d!.changes).toEqual([
      {
        name: 'z',
        kind: 'changed',
        namespace: true,
        members: [
          {
            name: 'INVALID',
            kind: 'added',
            // A variable is printed as its declaration, as a top-level one is.
            after: 'INVALID: unique symbol',
          },
          // Exported as a type alone now: no longer there as a value, though declared the same.
          {
            name: 'helper',
            kind: 'changed',
            before: 'export declare function helper(): void;',
            after: 'export type export declare function helper(): void;',
          },
          // Imported as a type alone now and exported as before: gone as a value all the same.
          {
            name: 'run',
            kind: 'changed',
            before: 'export declare function run(): void;',
            after: 'export type export declare function run(): void;',
          },
          {
            name: 'string',
            kind: 'changed',
            before: 'export declare function string(): string;',
            after: 'export declare function string(params?: object): string;',
          },
          // A namespace inside it, now for types alone.
          {
            name: 'sub',
            kind: 'changed',
            before: 'export declare const one: 1;\n',
            after: 'export type export declare const one: 1;\n',
          },
          {
            name: 'withParser',
            kind: 'added',
            after: 'export declare function withParser(): void;',
          },
        ],
      },
    ])
  })

  it('does not call the exports of a namespace removed when it re-exports a module it cannot resolve', async () => {
    const [d] = await diffApi({
      name: 'edge11',
      dirA: fixture('edge11-v1'),
      dirB: fixture('edge11-v2'),
      specifiers: [],
    })
    // `export * from 'external-package'`: what it exports cannot be read, so `local` is not known
    // to be gone. The text of the module is all there is to compare.
    expect(d!.changes).toEqual([
      {
        name: 'ns',
        kind: 'changed',
        before: "export * from './local.js';\n",
        after: "export * from 'external-package';\n",
      },
    ])
  })

  it('keeps the text of a namespace whose wildcard became type-only, which its members cannot show', async () => {
    const [d] = await diffApi({
      name: 'edge12',
      dirA: fixture('edge12-v1'),
      dirB: fixture('edge12-v2'),
      specifiers: [],
    })
    // `export type * from './defs.js'`: `ns.run` is declared as before and gone as a value.
    expect(d!.changes).toEqual([
      {
        name: 'ns',
        kind: 'changed',
        before:
          "export * from './defs.js';\nexport declare const extra: string;\n",
        after:
          "export type * from './defs.js';\nexport declare const extra: number;\n",
      },
    ])
  })

  it('does not call an export removed when it moved to an unresolved re-export', async () => {
    const [edge] = await diffApi({
      name: 'edge',
      dirA: fixture('edge-v1'),
      dirB: fixture('edge-v2'),
      specifiers: [],
    })
    expect(edge!.changes.find((c) => c.name === 'Moved')?.kind).toBe('changed')
    expect(edge!.unresolved).toEqual(['* from external-wild', 'Moved'])
  })

  it('compares the function behind export =', async () => {
    const [cjs] = await diffApi({
      name: 'cjs',
      dirA: fixture('cjs-v1'),
      dirB: fixture('cjs-v2'),
      specifiers: [],
    })
    expect(cjs!.changes.map((c) => [c.name, c.kind])).toEqual([
      ['default', 'changed'],
    ])
  })

  it('catches namespaced twins, type-only exports, wildcard moves, import() modules and computed keys', async () => {
    const [d] = await diffApi({
      name: 'edge2',
      dirA: fixture('edge2-v1'),
      dirB: fixture('edge2-v2'),
      specifiers: [],
    })
    const find = (name: string) => d!.changes.find((c) => c.name === name)
    expect(find('both')).toMatchObject({kind: 'changed', via: ['A.Options']})
    expect(find('f')?.kind).toBe('changed')
    expect(find('Moved')?.kind).toBe('changed')
    expect(find('mod')?.kind).toBe('changed')
    expect(find('Keyed')?.kind).toBe('changed')
  })

  it('keeps only public wildcards, sees export type *, and does not shield default', async () => {
    const [d] = await diffApi({
      name: 'edge3',
      dirA: fixture('edge3-v1'),
      dirB: fixture('edge3-v2'),
      specifiers: [],
    })
    expect(d!.unresolved).toEqual(['* from missing-wild'])
    expect(d!.changes.find((c) => c.name === 'C')).toMatchObject({
      kind: 'changed',
      members: [{name: 'm', kind: 'removed'}],
    })
    expect(d!.changes.find((c) => c.name === 'default')?.kind).toBe('removed')
  })

  it('treats a resolved ambient module as resolved', async () => {
    const [d] = await diffApi({
      name: 'edge4',
      dirA: fixture('edge4-v1'),
      dirB: fixture('edge4-v2'),
      specifiers: [],
    })
    expect(d!.unresolved).toEqual([])
    expect(d!.changes.find((c) => c.name === 'gone')?.kind).toBe('removed')
  })

  it('does not depend on the order of export type * and a value barrel', async () => {
    const [d] = await diffApi({
      name: 'edge5',
      dirA: fixture('edge5-v1'),
      dirB: fixture('edge5-v2'),
      specifiers: [],
    })
    expect(d!.changes).toEqual([])
  })

  it('follows wildcards inside a resolved ambient module', async () => {
    const [d] = await diffApi({
      name: 'edge6',
      dirA: fixture('edge6-v1'),
      dirB: fixture('edge6-v2'),
      specifiers: [],
    })
    expect(d!.unresolved).toEqual(['* from missing'])
    expect(d!.changes.find((c) => c.name === 'gone')?.kind).toBe('changed')
  })

  it('walks every merged ambient module declaration', async () => {
    const [d] = await diffApi({
      name: 'edge7',
      dirA: fixture('edge7-v1'),
      dirB: fixture('edge7-v2'),
      specifiers: [],
    })
    expect(d!.unresolved).toEqual(['* from missing'])
  })

  it('walks both a re-exported file and its module augmentation', async () => {
    const [d] = await diffApi({
      name: 'edge8',
      dirA: fixture('edge8-v1'),
      dirB: fixture('edge8-v2'),
      specifiers: [],
    })
    expect(d!.unresolved).toEqual(['* from missing', '* from missing-core'])
    expect(d!.changes.find((c) => c.name === 'c')).toBeUndefined()
  })
})
