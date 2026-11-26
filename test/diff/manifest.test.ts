import {describe, expect, it} from 'vitest'

import {diffManifest} from '../../src/diff/manifest.ts'

describe('diffManifest', () => {
  it('compares dependency maps per key', () => {
    const changes = diffManifest(
      {
        dependencies: {a: '^1.0.0', b: '^1.0.0'},
        peerDependencies: {react: '>=18'},
      },
      {
        dependencies: {a: '^1.1.0', c: '^2.0.0'},
        peerDependencies: {react: '>=19'},
      },
    )
    expect(changes).toEqual([
      {
        field: 'dependencies',
        key: 'a',
        kind: 'changed',
        before: '^1.0.0',
        after: '^1.1.0',
      },
      {field: 'dependencies', key: 'b', kind: 'removed', before: '^1.0.0'},
      {field: 'dependencies', key: 'c', kind: 'added', after: '^2.0.0'},
      {
        field: 'peerDependencies',
        key: 'react',
        kind: 'changed',
        before: '>=18',
        after: '>=19',
      },
    ])
  })

  it('reports engines and install scripts but ignores other scripts', () => {
    const changes = diffManifest(
      {engines: {node: '>=14'}, scripts: {test: 'a'}},
      {engines: {node: '>=18'}, scripts: {test: 'b', postinstall: 'node x.js'}},
    )
    expect(changes).toEqual([
      {
        field: 'engines',
        key: 'node',
        kind: 'changed',
        before: '>=14',
        after: '>=18',
      },
      {field: 'scripts', key: 'postinstall', kind: 'added', after: 'node x.js'},
    ])
  })

  it('ignores key order except in exports conditions, where order picks the entry', () => {
    expect(
      diffManifest(
        {bin: {a: 'a.js', b: 'b.js'}},
        {bin: {b: 'b.js', a: 'a.js'}},
      ),
    ).toEqual([])
    expect(
      diffManifest(
        {exports: {'.': {node: './node.js', default: './fallback.js'}}},
        {exports: {'.': {default: './fallback.js', node: './node.js'}}},
      ).map((c) => [c.field, c.key, c.kind]),
    ).toEqual([['exports', '.', 'changed']])
    expect(diffManifest({type: 'commonjs'}, {type: 'module'})).toEqual([
      {field: 'type', kind: 'changed', before: 'commonjs', after: 'module'},
    ])
    expect(diffManifest({}, {sideEffects: false})).toEqual([
      {field: 'sideEffects', kind: 'added', after: false},
    ])
  })

  it('compares subpath exports per subpath', () => {
    expect(
      diffManifest(
        {exports: {'.': './index.js', './old': './old.js'}},
        {exports: {'.': './index.js', './new': './new.js'}},
      ),
    ).toEqual([
      {field: 'exports', key: './new', kind: 'added', after: './new.js'},
      {field: 'exports', key: './old', kind: 'removed', before: './old.js'},
    ])
  })

  it('reads only own keys of dependency maps', () => {
    expect(diffManifest({}, {dependencies: {constructor: '^1.0.0'}})).toEqual([
      {
        field: 'dependencies',
        key: 'constructor',
        kind: 'added',
        after: '^1.0.0',
      },
    ])
  })
})
