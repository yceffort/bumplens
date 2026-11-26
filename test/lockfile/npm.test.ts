import {readFileSync} from 'node:fs'

import {describe, expect, it} from 'vitest'

import {parseNpmLock} from '../../src/lockfile/npm.ts'
import {UnsupportedLockfileError} from '../../src/types.ts'

const fixture = readFileSync(
  new URL('../fixtures/lockfile/npm-v3.json', import.meta.url),
  'utf8',
)

describe('parseNpmLock', () => {
  const snap = parseNpmLock(fixture)

  it('collects installed registry versions under their real names', () => {
    expect([...(snap.versions.get('b') ?? [])].sort()).toEqual([
      '1.5.0',
      '2.1.0',
      '3.0.0',
    ])
    expect([...(snap.versions.get('string-width') ?? [])]).toEqual(['4.2.3'])
    expect(snap.versions.has('string-width-cjs')).toBe(false)
    expect(snap.versions.has('foo')).toBe(false)
  })

  it('maps root and workspace importers with Node resolution order', () => {
    const root = snap.importers.get('.')
    expect(root?.get('a')).toEqual({name: 'a', version: '1.2.0'})
    expect(root?.get('b')).toEqual({name: 'b', version: '2.1.0'})
    expect(root?.get('string-width-cjs')).toEqual({
      name: 'string-width',
      version: '4.2.3',
    })
    const foo = snap.importers.get('packages/foo')
    expect(foo?.get('b')).toEqual({name: 'b', version: '3.0.0'})
    expect(foo?.get('a')).toEqual({name: 'a', version: '1.2.0'})
  })

  it('resolves dependents through nested node_modules first', () => {
    expect([...(snap.dependents.get('b@1.5.0') ?? [])]).toEqual(['a@1.2.0'])
    expect([...(snap.dependents.get('c@1.0.1') ?? [])]).toEqual(['a@1.2.0'])
    expect(snap.dependents.has('b@2.1.0')).toBe(false)
  })

  it('records non-registry sources as unsupported', () => {
    expect([...snap.unsupported]).toEqual([
      'gitdep@git+ssh://git@github.com/acme/gitdep.git#abc123',
    ])
    expect(snap.versions.has('gitdep')).toBe(false)
  })

  it('rejects lockfile version 1', () => {
    expect(() => parseNpmLock('{"lockfileVersion": 1}')).toThrow(
      UnsupportedLockfileError,
    )
  })
})
