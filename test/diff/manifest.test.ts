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

  it('compares whole values with sorted keys', () => {
    expect(
      diffManifest(
        {
          exports: {'.': {import: './a.mjs', require: './a.cjs'}},
          main: 'a.cjs',
        },
        {
          exports: {'.': {require: './a.cjs', import: './a.mjs'}},
          main: 'a.cjs',
        },
      ),
    ).toEqual([])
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
})
