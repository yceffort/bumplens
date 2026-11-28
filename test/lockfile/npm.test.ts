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

  it('walks up every directory of a nested workspace', () => {
    expect(snap.importers.get('packages/a/plugins/b')?.get('x')).toEqual({
      name: 'x',
      version: '1.0.0',
    })
  })

  it('resolves dependents through nested node_modules first', () => {
    expect([...(snap.dependents.get('b@1.5.0') ?? [])]).toEqual(['a@1.2.0'])
    expect([...(snap.dependents.get('c@1.0.1') ?? [])]).toEqual(['a@1.2.0'])
    expect(snap.dependents.has('b@2.1.0')).toBe(false)
    expect([...(snap.dependents.get('peer@2.0.0') ?? [])]).toEqual(['a@1.2.0'])
  })

  it('records non-registry sources as unsupported', () => {
    expect([...snap.unsupported].sort()).toEqual([
      'gitdep@git+ssh://git@github.com/acme/gitdep.git#abc123',
      'urldep@https://example.com/urldep.tgz',
    ])
    expect(snap.versions.has('urldep')).toBe(false)
    expect(snap.importers.get('.')?.has('urldep')).toBe(false)
    expect(snap.versions.has('gitdep')).toBe(false)
  })

  it('rejects lockfile version 1', () => {
    expect(() => parseNpmLock('{"lockfileVersion": 1}')).toThrow(
      UnsupportedLockfileError,
    )
  })

  it('reads which packages npm installed only for development', () => {
    const lock = parseNpmLock(
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': {
            dependencies: {app: '^1.0.0'},
            devDependencies: {tool: '^1.0.0'},
            peerDependencies: {peer: '^1.0.0'},
          },
          'node_modules/app': {
            version: '1.0.0',
            dependencies: {helper: '^1.0.0'},
          },
          'node_modules/tool': {
            version: '1.0.0',
            dev: true,
            dependencies: {helper: '^1.0.0', peer: '^1.0.0'},
          },
          // The same version twice: the copy under app is installed without devDependencies too.
          'node_modules/helper': {version: '1.0.0', dev: true},
          'node_modules/app/node_modules/helper': {version: '1.0.0'},
          // A peer of the project stays installed with --omit=dev, though only tool depends on it.
          'node_modules/peer': {version: '1.0.0', peer: true},
          'node_modules/either': {version: '1.0.0', devOptional: true},
        },
      }),
    )
    expect([...lock.dev]).toEqual(['tool@1.0.0'])
  })

  it('keeps what the lockfile says about a deprecated package and one that runs an install script', () => {
    const lock = parseNpmLock(
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': {
            dependencies: {old: '^1.0.0', native: '^1.0.0', plain: '^1.0.0'},
          },
          'node_modules/old': {version: '1.0.0', deprecated: 'use new instead'},
          'node_modules/native': {version: '1.0.0', hasInstallScript: true},
          'node_modules/plain': {version: '1.0.0'},
        },
      }),
    )
    expect([...lock.deprecated]).toEqual([['old@1.0.0', 'use new instead']])
    expect([...lock.installScripts]).toEqual(['native@1.0.0'])
  })

  it('marks packages with an os or cpu constraint as platform-specific', () => {
    const lock = parseNpmLock(
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': {dependencies: {tool: '^1.0.0'}},
          'node_modules/tool': {
            version: '1.0.0',
            optionalDependencies: {
              '@tool/linux-x64': '1.0.0',
              '@tool/any-arm64': '1.0.0',
              '@tool/portable': '1.0.0',
            },
          },
          // npm reads a lone `any` as every platform: no constraint.
          'node_modules/@tool/portable': {
            version: '1.0.0',
            optional: true,
            os: ['any'],
            cpu: ['any'],
          },
          'node_modules/@tool/linux-x64': {
            version: '1.0.0',
            optional: true,
            os: ['linux'],
            cpu: ['x64'],
          },
          'node_modules/@tool/any-arm64': {
            version: '1.0.0',
            optional: true,
            cpu: ['arm64'],
          },
        },
      }),
    )
    expect([...lock.platform].sort()).toEqual([
      '@tool/any-arm64@1.0.0',
      '@tool/linux-x64@1.0.0',
    ])
  })
})
