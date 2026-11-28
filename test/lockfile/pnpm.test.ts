import {readFileSync} from 'node:fs'

import {describe, expect, it} from 'vitest'

import {parsePnpmLock} from '../../src/lockfile/pnpm.ts'
import {UnsupportedLockfileError} from '../../src/types.ts'

const fixture = readFileSync(
  new URL('../fixtures/lockfile/pnpm-v9.yaml', import.meta.url),
  'utf8',
)

describe('parsePnpmLock', () => {
  const snap = parsePnpmLock(fixture)

  it('reads the last YAML document', () => {
    expect(snap.importers.has('packages/shared')).toBe(true)
  })

  it('collects registry versions, keeping scoped names and multiple versions', () => {
    expect([...(snap.versions.get('@babel/core') ?? [])]).toEqual(['7.28.6'])
    expect([...(snap.versions.get('string-width') ?? [])].sort()).toEqual([
      '4.2.3',
      '5.1.2',
    ])
    expect(snap.versions.has('gitdep')).toBe(false)
  })

  it('maps importers to resolved packages, stripping peers and resolving aliases', () => {
    const root = snap.importers.get('.')
    expect(root?.get('react-dom')).toEqual({
      name: 'react-dom',
      version: '19.2.3',
    })
    expect(root?.get('react')).toEqual({name: 'react', version: '19.2.3'})
    expect(root?.get('string-width-cjs')).toEqual({
      name: 'string-width',
      version: '4.2.3',
    })
    expect(root?.has('shared')).toBe(false)
    expect(root?.has('gitdep')).toBe(false)
    expect(snap.importers.get('packages/shared')?.get('string-width')).toEqual({
      name: 'string-width',
      version: '5.1.2',
    })
  })

  it('keeps registry packages whose resolution has a non-standard tarball URL', () => {
    expect([...(snap.versions.get('private-pkg') ?? [])]).toEqual(['1.0.0'])
    expect(snap.importers.get('.')?.get('private-pkg')).toEqual({
      name: 'private-pkg',
      version: '1.0.0',
    })
  })

  it('records non-registry sources as unsupported', () => {
    expect([...snap.unsupported]).toEqual([
      'gitdep@https://codeload.github.com/acme/gitdep/tar.gz/abc123',
    ])
  })

  it('builds dependents from snapshots without peer suffixes', () => {
    expect([...(snap.dependents.get('scheduler@0.27.0') ?? [])]).toEqual([
      'react-dom@19.2.3',
    ])
    expect([...(snap.dependents.get('react@19.2.3') ?? [])]).toEqual([
      'react-dom@19.2.3',
    ])
    expect([...(snap.dependents.get('strip-ansi@7.1.0') ?? [])]).toEqual([
      'string-width@5.1.2',
    ])
  })

  it('rejects other lockfile versions', () => {
    expect(() => parsePnpmLock("lockfileVersion: '6.0'\n")).toThrow(
      UnsupportedLockfileError,
    )
    expect(() => parsePnpmLock("lockfileVersion: '6.0'\n")).toThrow(/6\.0/)
  })

  it('rejects YAML with errors instead of reading part of it', () => {
    expect(() =>
      parsePnpmLock("lockfileVersion: '9.0'\npackages: {}\npackages: {}\n"),
    ).toThrow(/not valid YAML/)
  })

  it('keeps importers that have no dependencies as workspace boundaries', () => {
    const snap = parsePnpmLock(
      "lockfileVersion: '9.0'\nimporters:\n  .: {}\n  apps/docs: {}\n",
    )
    expect([...snap.importers.keys()].sort()).toEqual(['.', 'apps/docs'])
  })

  const devLock = (extra: string[] = []) =>
    [
      "lockfileVersion: '9.0'",
      'importers:',
      '  .:',
      '    dependencies:',
      '      app:',
      '        specifier: ^1.0.0',
      '        version: 1.0.0',
      '    devDependencies:',
      '      tool:',
      '        specifier: ^1.0.0',
      '        version: 1.0.0(app@1.0.0)',
      'packages:',
      '  app@1.0.0:',
      '    resolution: {integrity: sha512-a}',
      '  shared@1.0.0:',
      '    resolution: {integrity: sha512-b}',
      '  tool-helper@1.0.0:',
      '    resolution: {integrity: sha512-c}',
      '  tool@1.0.0:',
      '    resolution: {integrity: sha512-d}',
      ...extra,
      'snapshots:',
      '  app@1.0.0:',
      '    dependencies:',
      '      shared: 1.0.0',
      '  shared@1.0.0: {}',
      '  tool-helper@1.0.0: {}',
      '  tool@1.0.0(app@1.0.0):',
      '    dependencies:',
      '      app: 1.0.0',
      '      shared: 1.0.0',
      '      tool-helper: 1.0.0',
      '',
    ].join('\n')

  it('marks what only devDependencies reach, and nothing a runtime dependency also reaches', () => {
    expect([...parsePnpmLock(devLock()).dev].sort()).toEqual([
      'tool-helper@1.0.0',
      'tool@1.0.0',
    ])
  })

  it('marks nothing as development only when a git or file package hides what it depends on', () => {
    const lock = parsePnpmLock(
      devLock([
        '  gitdep@https://codeload.github.com/o/r/tar.gz/abc:',
        '    resolution: {tarball: https://codeload.github.com/o/r/tar.gz/abc}',
        '    version: 1.0.0',
      ]),
    )
    expect(lock.unsupported.size).toBe(1)
    expect([...lock.dev]).toEqual([])
  })

  it('keeps the deprecation message the lockfile records', () => {
    const lock = parsePnpmLock(
      [
        "lockfileVersion: '9.0'",
        'importers:',
        '  .:',
        '    dependencies:',
        '      old:',
        '        specifier: ^1.0.0',
        '        version: 1.0.0',
        'packages:',
        '  old@1.0.0:',
        '    resolution: {integrity: sha512-x}',
        '    deprecated: use new instead',
        'snapshots:',
        '  old@1.0.0: {}',
        '',
      ].join('\n'),
    )
    expect([...lock.deprecated]).toEqual([['old@1.0.0', 'use new instead']])
    // pnpm 9 lockfiles do not record install scripts.
    expect(lock.installScripts.size).toBe(0)
  })

  it('marks packages with an os or cpu constraint as platform-specific', () => {
    const lock = parsePnpmLock(
      [
        "lockfileVersion: '9.0'",
        'importers:',
        '  .:',
        '    dependencies:',
        '      tool:',
        '        specifier: ^1.0.0',
        '        version: 1.0.0',
        'packages:',
        "  '@tool/linux-x64@1.0.0':",
        '    resolution: {integrity: sha512-x}',
        '    cpu: [x64]',
        '    os: [linux]',
        '  tool@1.0.0:',
        '    resolution: {integrity: sha512-y}',
        'snapshots:',
        "  '@tool/linux-x64@1.0.0':",
        '    optional: true',
        '  tool@1.0.0:',
        '    optionalDependencies:',
        "      '@tool/linux-x64': 1.0.0",
        '',
      ].join('\n'),
    )
    expect([...lock.platform]).toEqual(['@tool/linux-x64@1.0.0'])
  })
})

describe('parsePnpmLock with a pnpm 12 lockfile', () => {
  it('ignores the package manager document pnpm 12 writes first', () => {
    const text = readFileSync(
      new URL('../fixtures/lockfile/pnpm-v12.yaml', import.meta.url),
      'utf8',
    )
    // The fixture really has the extra document listing pnpm itself.
    expect(text.startsWith('---\n')).toBe(true)
    expect(text).toContain('packageManagerDependencies:')
    expect(text).toContain('@pnpm/exe.')
    const snap = parsePnpmLock(text)
    expect([...(snap.importers.get('.')?.keys() ?? [])].sort()).toEqual([
      'is-number',
      'semver',
    ])
    expect(snap.versions.has('pnpm')).toBe(false)
    expect([...snap.versions.keys()].some((n) => n.startsWith('@pnpm/'))).toBe(
      false,
    )
    expect(snap.versions.get('semver')).toEqual(new Set(['7.6.0']))
  })
})
