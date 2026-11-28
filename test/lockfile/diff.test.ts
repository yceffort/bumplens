import {describe, expect, it} from 'vitest'

import {dependencyPaths, diffSnapshots} from '../../src/lockfile/index.ts'
import {emptySnapshot} from '../../src/lockfile/shared.ts'
import type {LockfileSnapshot} from '../../src/types.ts'

interface Spec {
  versions?: Record<string, string[]>
  importers?: Record<string, Record<string, string>>
  dependents?: Record<string, string[]>
  unsupported?: string[]
  platform?: string[]
  dev?: string[]
  deprecated?: Record<string, string>
  installScripts?: string[]
}

function snap(spec: Spec): LockfileSnapshot {
  const s = emptySnapshot()
  for (const [name, versions] of Object.entries(spec.versions ?? {})) {
    s.versions.set(name, new Set(versions))
  }
  for (const [importer, deps] of Object.entries(spec.importers ?? {})) {
    const map = new Map()
    for (const [importName, ref] of Object.entries(deps)) {
      const at = ref.lastIndexOf('@')
      map.set(importName, {name: ref.slice(0, at), version: ref.slice(at + 1)})
    }
    s.importers.set(importer, map)
  }
  for (const [child, parents] of Object.entries(spec.dependents ?? {})) {
    s.dependents.set(child, new Set(parents))
  }
  for (const u of spec.unsupported ?? []) s.unsupported.add(u)
  for (const key of spec.platform ?? []) s.platform.add(key)
  for (const key of spec.dev ?? []) s.dev.add(key)
  for (const [key, message] of Object.entries(spec.deprecated ?? {}))
    s.deprecated.set(key, message)
  for (const key of spec.installScripts ?? []) s.installScripts.add(key)
  return s
}

describe('diffSnapshots', () => {
  it('pairs a direct upgrade exactly even when the target version already existed transitively', () => {
    const base = snap({
      versions: {foo: ['1.0.0', '1.1.0']},
      importers: {'.': {foo: 'foo@1.0.0'}},
    })
    const head = snap({
      versions: {foo: ['1.1.0']},
      importers: {'.': {foo: 'foo@1.1.0'}},
    })
    expect(diffSnapshots(base, head).bumps).toEqual([
      {
        name: 'foo',
        from: '1.0.0',
        to: '1.1.0',
        kind: 'upgrade',
        change: 'minor',
        direct: true,
        pairing: 'exact',
        importNames: ['foo'],
        importers: ['.'],
        dependents: [],
      },
    ])
  })

  it('merges the same direct change across importers and keeps alias import names', () => {
    const base = snap({
      versions: {'string-width': ['4.2.0']},
      importers: {
        '.': {'string-width-cjs': 'string-width@4.2.0'},
        'apps/web': {'string-width': 'string-width@4.2.0'},
      },
    })
    const head = snap({
      versions: {'string-width': ['4.2.3']},
      importers: {
        '.': {'string-width-cjs': 'string-width@4.2.3'},
        'apps/web': {'string-width': 'string-width@4.2.3'},
      },
    })
    const [bump] = diffSnapshots(base, head).bumps
    expect(bump?.importNames).toEqual(['string-width', 'string-width-cjs'])
    expect(bump?.importers).toEqual(['.', 'apps/web'])
    expect(bump?.change).toBe('patch')
  })

  it('pairs transitive versions heuristically to the closest lower version', () => {
    const base = snap({versions: {bar: ['1.0.0', '2.0.0'], x: ['1.0.0']}})
    const head = snap({
      versions: {bar: ['1.1.0', '2.1.0'], x: ['1.0.0']},
      dependents: {'bar@2.1.0': ['x@1.0.0']},
    })
    const bumps = diffSnapshots(base, head).bumps
    expect(bumps.map((b) => [b.from, b.to, b.pairing, b.direct])).toEqual([
      ['1.0.0', '1.1.0', 'heuristic', false],
      ['2.0.0', '2.1.0', 'heuristic', false],
    ])
    expect(bumps[1]?.dependents).toEqual(['x@1.0.0'])
  })

  it('pairs a new transitive version when the same parent used another version before', () => {
    const base = snap({
      versions: {x: ['1.0.0'], p: ['1.0.0'], q: ['1.0.0']},
      dependents: {'x@1.0.0': ['p@1.0.0', 'q@1.0.0']},
    })
    const head = snap({
      versions: {x: ['1.0.0', '2.0.0'], p: ['1.1.0'], q: ['1.0.0']},
      dependents: {'x@1.0.0': ['q@1.0.0'], 'x@2.0.0': ['p@1.1.0']},
    })
    const x = diffSnapshots(base, head).bumps.filter((b) => b.name === 'x')
    expect(x.map((b) => [b.kind, b.from, b.to, b.pairing])).toEqual([
      ['upgrade', '1.0.0', '2.0.0', 'heuristic'],
    ])
  })

  it('treats a version brought in by a new parent as added, not as a transition', () => {
    const base = snap({
      versions: {x: ['1.0.0'], a: ['1.0.0']},
      dependents: {'x@1.0.0': ['a@1.0.0']},
    })
    const head = snap({
      versions: {x: ['1.0.0', '2.0.0'], a: ['1.0.0'], b: ['1.0.0']},
      dependents: {'x@1.0.0': ['a@1.0.0'], 'x@2.0.0': ['b@1.0.0']},
    })
    const x = diffSnapshots(base, head).bumps.filter((b) => b.name === 'x')
    expect(x.map((b) => [b.kind, b.from ?? null, b.to])).toEqual([
      ['added', null, '2.0.0'],
    ])
  })

  it('ignores a dependency that only moved between importers', () => {
    const base = snap({
      versions: {x: ['1.0.0']},
      importers: {'services/news': {x: 'x@1.0.0'}},
    })
    const head = snap({
      versions: {x: ['1.0.0']},
      importers: {'infra/news': {x: 'x@1.0.0'}},
    })
    expect(diffSnapshots(base, head).bumps).toEqual([])
  })

  it('cancels a move one to one and keeps the other importer addition', () => {
    const base = snap({
      versions: {x: ['1.0.0']},
      importers: {a: {x: 'x@1.0.0'}, b: {}, c: {}},
    })
    const head = snap({
      versions: {x: ['1.0.0']},
      importers: {a: {}, b: {x: 'x@1.0.0'}, c: {x: 'x@1.0.0'}},
    })
    expect(
      diffSnapshots(base, head).bumps.map((b) => [b.kind, b.importers.length]),
    ).toEqual([['added', 1]])
  })

  it('keeps a new direct dependency on a version that already existed transitively', () => {
    const base = snap({versions: {x: ['1.0.0']}, importers: {'.': {}}})
    const head = snap({
      versions: {x: ['1.0.0']},
      importers: {'.': {x: 'x@1.0.0'}},
    })
    expect(
      diffSnapshots(base, head).bumps.map((b) => [b.name, b.kind, b.direct]),
    ).toEqual([['x', 'added', true]])
  })

  it('detects a parent moving to a version that already existed', () => {
    const base = snap({
      versions: {
        x: ['1.0.0', '2.0.0'],
        a: ['1.0.0'],
        b: ['1.0.0'],
        c: ['1.0.0'],
      },
      dependents: {'x@1.0.0': ['a@1.0.0', 'c@1.0.0'], 'x@2.0.0': ['b@1.0.0']},
    })
    const head = snap({
      versions: {
        x: ['1.0.0', '2.0.0'],
        a: ['1.0.0'],
        b: ['1.0.0'],
        c: ['1.0.0'],
      },
      dependents: {'x@1.0.0': ['c@1.0.0'], 'x@2.0.0': ['a@1.0.0', 'b@1.0.0']},
    })
    const x = diffSnapshots(base, head).bumps.filter((b) => b.name === 'x')
    expect(x.map((b) => [b.kind, b.from, b.to])).toEqual([
      ['upgrade', '1.0.0', '2.0.0'],
    ])
  })

  it('compares the exact parent version first when several coexist', () => {
    const base = snap({
      versions: {x: ['1.0.0', '1.1.0'], p: ['1.0.0', '2.0.0'], q: ['1.0.0']},
      dependents: {'x@1.0.0': ['p@1.0.0', 'q@1.0.0'], 'x@1.1.0': ['p@2.0.0']},
    })
    const head = snap({
      versions: {x: ['1.0.0', '1.1.0'], p: ['1.0.0', '2.0.0'], q: ['1.0.0']},
      dependents: {'x@1.0.0': ['q@1.0.0'], 'x@1.1.0': ['p@1.0.0', 'p@2.0.0']},
    })
    const x = diffSnapshots(base, head).bumps.filter((b) => b.name === 'x')
    expect(x.map((b) => [b.kind, b.from, b.to])).toEqual([
      ['upgrade', '1.0.0', '1.1.0'],
    ])
  })

  it('does not pair a version that left with its parent and one a new parent brought', () => {
    const base = snap({
      versions: {x: ['1.0.0'], a: ['1.0.0']},
      dependents: {'x@1.0.0': ['a@1.0.0']},
    })
    const head = snap({
      versions: {x: ['2.0.0'], b: ['1.0.0']},
      dependents: {'x@2.0.0': ['b@1.0.0']},
    })
    const x = diffSnapshots(base, head).bumps.filter((b) => b.name === 'x')
    expect(x.map((b) => [b.kind, b.from ?? null, b.to ?? null])).toEqual([
      ['removed', '1.0.0', null],
      ['added', null, '2.0.0'],
    ])
  })

  it('classifies downgrades, additions and removals', () => {
    const base = snap({versions: {down: ['2.0.0'], gone: ['1.0.0']}})
    const head = snap({versions: {down: ['1.9.0'], fresh: ['0.1.0']}})
    const bumps = diffSnapshots(base, head).bumps
    expect(
      bumps.map((b) => [b.name, b.kind, b.from ?? null, b.to ?? null]),
    ).toEqual([
      ['down', 'downgrade', '2.0.0', '1.9.0'],
      ['fresh', 'added', null, '0.1.0'],
      ['gone', 'removed', '1.0.0', null],
    ])
  })

  it('sorts direct first, then by change size, then by name', () => {
    const base = snap({
      versions: {a: ['1.0.0'], b: ['1.0.0'], c: ['1.0.0'], d: ['1.0.0']},
      importers: {'.': {c: 'c@1.0.0', d: 'd@1.0.0'}},
    })
    const head = snap({
      versions: {a: ['2.0.0'], b: ['1.0.1'], c: ['1.0.1'], d: ['1.1.0']},
      importers: {'.': {c: 'c@1.0.1', d: 'd@1.1.0'}},
    })
    expect(diffSnapshots(base, head).bumps.map((b) => b.name)).toEqual([
      'd',
      'c',
      'a',
      'b',
    ])
  })

  it('marks a changed package the lockfile ties to an os or cpu as platform-specific', () => {
    const base = snap({
      versions: {tool: ['1.0.0'], '@tool/linux-x64': ['1.0.0']},
      importers: {'.': {tool: 'tool@1.0.0'}},
      dependents: {'@tool/linux-x64@1.0.0': ['tool@1.0.0']},
      platform: ['@tool/linux-x64@1.0.0'],
    })
    const head = snap({
      versions: {tool: ['1.1.0'], '@tool/linux-x64': ['1.1.0']},
      importers: {'.': {tool: 'tool@1.1.0'}},
      dependents: {'@tool/linux-x64@1.1.0': ['tool@1.1.0']},
      platform: ['@tool/linux-x64@1.1.0'],
    })
    const bumps = diffSnapshots(base, head).bumps
    expect(bumps.map((b) => [b.name, b.platform ?? false])).toEqual([
      ['tool', false],
      ['@tool/linux-x64', true],
    ])
  })

  it('marks a changed package the lockfile installs only for development', () => {
    const lock = (v: string) =>
      snap({
        versions: {app: [v], tool: [v], 'tool-helper': [v]},
        importers: {'.': {app: `app@${v}`, tool: `tool@${v}`}},
        dependents: {[`tool-helper@${v}`]: [`tool@${v}`]},
        dev: [`tool@${v}`, `tool-helper@${v}`],
      })
    const bumps = diffSnapshots(lock('1.0.0'), lock('1.1.0')).bumps
    expect(
      Object.fromEntries(bumps.map((b) => [b.name, b.dev ?? false])),
    ).toEqual({app: false, tool: true, 'tool-helper': true})
  })

  it('carries what the lockfile says about a package that is new to it', () => {
    const base = snap({
      versions: {app: ['1.0.0']},
      importers: {'.': {app: 'app@1.0.0'}},
    })
    const head = snap({
      versions: {app: ['1.0.0'], old: ['2.0.0'], native: ['3.0.0']},
      importers: {'.': {app: 'app@1.0.0', old: 'old@2.0.0'}},
      dependents: {'native@3.0.0': ['old@2.0.0']},
      deprecated: {'old@2.0.0': 'use new instead', 'app@1.0.0': 'unchanged'},
      installScripts: ['native@3.0.0'],
    })
    expect(
      diffSnapshots(base, head).bumps.map((b) => [
        b.name,
        b.kind,
        b.deprecated,
        b.installScript,
      ]),
    ).toEqual([
      ['old', 'added', 'use new instead', undefined],
      ['native', 'added', undefined, true],
    ])
  })

  it('tells an addition of a version the lockfile already had from a package new to it', () => {
    const base = snap({
      versions: {app: ['1.0.0'], helper: ['2.0.0']},
      importers: {'.': {app: 'app@1.0.0'}},
      dependents: {'helper@2.0.0': ['app@1.0.0']},
    })
    // helper was installed under app and is now depended on directly; brand is new altogether.
    const head = snap({
      versions: {app: ['1.0.0'], helper: ['2.0.0'], brand: ['1.0.0']},
      importers: {
        '.': {app: 'app@1.0.0', helper: 'helper@2.0.0', brand: 'brand@1.0.0'},
      },
      dependents: {'helper@2.0.0': ['app@1.0.0']},
    })
    expect(
      diffSnapshots(base, head).bumps.map((b) => [
        b.name,
        b.kind,
        b.alreadyInstalled ?? false,
      ]),
    ).toEqual([
      ['brand', 'added', false],
      ['helper', 'added', true],
    ])
  })

  it('reports newly appearing unsupported sources as skipped', () => {
    const base = snap({unsupported: ['old@git+ssh://x']})
    const head = snap({unsupported: ['old@git+ssh://x', 'new@file:../new']})
    expect(diffSnapshots(base, head).skipped).toEqual(['new@file:../new'])
  })
})

describe('dependencyPaths', () => {
  it('finds the shortest chains from importers, stops at cycles and caps the count', () => {
    const s = snap({
      importers: {
        '.': {a: 'a@1.0.0', d: 'd@1.0.0'},
        'apps/web': {b: 'b@2.0.0'},
      },
      dependents: {
        'c@3.0.0': ['b@2.0.0', 'x@1.0.0'],
        'b@2.0.0': ['a@1.0.0'],
        'x@1.0.0': ['y@1.0.0'],
        'y@1.0.0': ['x@1.0.0', 'd@1.0.0'],
      },
    })
    expect(dependencyPaths(s, 'c@3.0.0')).toEqual([
      ['apps/web', 'b@2.0.0', 'c@3.0.0'],
      ['.', 'a@1.0.0', 'b@2.0.0', 'c@3.0.0'],
      ['.', 'd@1.0.0', 'y@1.0.0', 'x@1.0.0', 'c@3.0.0'],
    ])
    expect(dependencyPaths(s, 'z@1.0.0')).toEqual([])
  })

  it('keeps equally short alternatives and does not repeat a path for aliases', () => {
    const s = snap({
      importers: {
        '.': {a: 'a@1.0.0', 'a-alias': 'a@1.0.0', 'a-other': 'a@1.0.0'},
        'apps/web': {z: 'z@1.0.0'},
      },
      dependents: {
        't@1.0.0': ['b@1.0.0', 'c@1.0.0'],
        'b@1.0.0': ['a@1.0.0'],
        'c@1.0.0': ['a@1.0.0', 'z@1.0.0'],
      },
    })
    expect(dependencyPaths(s, 't@1.0.0')).toEqual([
      ['.', 'a@1.0.0', 'b@1.0.0', 't@1.0.0'],
      ['.', 'a@1.0.0', 'c@1.0.0', 't@1.0.0'],
      ['apps/web', 'z@1.0.0', 'c@1.0.0', 't@1.0.0'],
    ])
  })

  it('records paths for transitive changes, from the base lockfile for removals', () => {
    const base = snap({
      versions: {a: ['1.0.0'], c: ['1.0.0'], old: ['1.0.0']},
      importers: {'.': {a: 'a@1.0.0'}},
      dependents: {'c@1.0.0': ['a@1.0.0'], 'old@1.0.0': ['a@1.0.0']},
    })
    const head = snap({
      versions: {a: ['1.0.0'], c: ['1.0.1']},
      importers: {'.': {a: 'a@1.0.0'}},
      dependents: {'c@1.0.1': ['a@1.0.0']},
    })
    const {bumps} = diffSnapshots(base, head)
    expect(bumps.find((b) => b.name === 'c')?.paths).toEqual([
      ['.', 'a@1.0.0', 'c@1.0.1'],
    ])
    expect(bumps.find((b) => b.name === 'old')?.paths).toEqual([
      ['.', 'a@1.0.0', 'old@1.0.0'],
    ])
  })
})
