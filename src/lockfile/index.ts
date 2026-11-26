import {existsSync} from 'node:fs'
import {basename, join} from 'node:path'

import semver from 'semver'

import {run, runOk} from '../exec.ts'
import type {
  Bump,
  LockfileSnapshot,
  ResolvedDep,
  SemverChange,
} from '../types.ts'
import {parseNpmLock} from './npm.ts'
import {parsePnpmLock} from './pnpm.ts'
import {emptySnapshot} from './shared.ts'

const LOCKFILES = ['pnpm-lock.yaml', 'package-lock.json']

export async function detectLockfile(cwd: string): Promise<string> {
  const found = LOCKFILES.find((file) => existsSync(join(cwd, file)))
  if (!found) {
    throw new Error(`No ${LOCKFILES.join(' or ')} found in ${cwd}`)
  }
  return found
}

export function parseLockfile(path: string, text: string): LockfileSnapshot {
  const file = basename(path)
  if (file === 'pnpm-lock.yaml') return parsePnpmLock(text)
  if (file === 'package-lock.json') return parseNpmLock(text)
  throw new Error(`Unsupported lockfile ${path}`)
}

export async function readAtRef(
  cwd: string,
  ref: string,
  path: string,
): Promise<string | null> {
  const result = await run('git', ['show', `${ref}:./${path}`], {cwd})
  return result.code === 0 ? result.stdout : null
}

function semverChange(from: string, to: string): SemverChange {
  const diff = semver.diff(from, to)
  if (diff === 'major' || diff === 'premajor') return 'major'
  if (diff === 'minor' || diff === 'preminor') return 'minor'
  if (diff === 'patch' || diff === 'prepatch') return 'patch'
  if (diff === 'prerelease') return 'prerelease'
  return 'none'
}

function makeBump(
  name: string,
  from: string | undefined,
  to: string | undefined,
  direct: boolean,
): Bump {
  const kind =
    from && to
      ? semver.gt(to, from)
        ? 'upgrade'
        : 'downgrade'
      : to
        ? 'added'
        : 'removed'
  return {
    name,
    ...(from ? {from} : {}),
    ...(to ? {to} : {}),
    kind,
    change: from && to ? semverChange(from, to) : 'none',
    direct,
    pairing: direct ? 'exact' : 'heuristic',
    importNames: [],
    importers: [],
    dependents: [],
  }
}

function union<T>(...iterables: Iterable<T>[]): T[] {
  return [...new Set(iterables.flatMap((it) => [...it]))]
}

function directBumps(base: LockfileSnapshot, head: LockfileSnapshot): Bump[] {
  const bumps = new Map<string, Bump>()
  const record = (
    dep: ResolvedDep,
    from: string | undefined,
    to: string | undefined,
    importName: string,
    importer: string,
  ) => {
    const key = `${dep.name}\0${from ?? ''}\0${to ?? ''}`
    let bump = bumps.get(key)
    if (!bump) bumps.set(key, (bump = makeBump(dep.name, from, to, true)))
    if (!bump.importNames.includes(importName))
      bump.importNames.push(importName)
    if (!bump.importers.includes(importer)) bump.importers.push(importer)
  }
  for (const importer of union(base.importers.keys(), head.importers.keys())) {
    const before =
      base.importers.get(importer) ?? new Map<string, ResolvedDep>()
    const after = head.importers.get(importer) ?? new Map<string, ResolvedDep>()
    for (const importName of union(before.keys(), after.keys())) {
      const b = before.get(importName)
      const h = after.get(importName)
      if (b && h && b.name === h.name) {
        if (b.version !== h.version)
          record(h, b.version, h.version, importName, importer)
        continue
      }
      if (h) record(h, undefined, h.version, importName, importer)
      if (b) record(b, b.version, undefined, importName, importer)
    }
  }
  return [...bumps.values()]
}

const nameOf = (key: string) => key.slice(0, key.lastIndexOf('@'))

/**
 * Versions of `name` that the parents of `name@to` used in base, newest first.
 * Empty when `name@to` came in through a parent that did not depend on `name` before.
 */
function previousVersions(
  base: LockfileSnapshot,
  head: LockfileSnapshot,
  name: string,
  to: string,
): string[] {
  const parents = new Set(
    [...(head.dependents.get(`${name}@${to}`) ?? [])].map(nameOf),
  )
  const versions: string[] = []
  for (const version of base.versions.get(name) ?? []) {
    const before = base.dependents.get(`${name}@${version}`) ?? []
    if ([...before].some((parent) => parents.has(nameOf(parent)))) {
      versions.push(version)
    }
  }
  return versions.sort(semver.rcompare)
}

function transitiveBumps(
  base: LockfileSnapshot,
  head: LockfileSnapshot,
  direct: Bump[],
): Bump[] {
  const explainedFrom = new Set(
    direct.flatMap((b) => (b.from ? [`${b.name}@${b.from}`] : [])),
  )
  const explainedTo = new Set(
    direct.flatMap((b) => (b.to ? [`${b.name}@${b.to}`] : [])),
  )
  const bumps: Bump[] = []
  for (const name of union(base.versions.keys(), head.versions.keys())) {
    const before = base.versions.get(name) ?? new Set<string>()
    const after = head.versions.get(name) ?? new Set<string>()
    const removed = [...before]
      .filter((v) => !after.has(v) && !explainedFrom.has(`${name}@${v}`))
      .sort(semver.rcompare)
    const added = [...after]
      .filter((v) => !before.has(v) && !explainedTo.has(`${name}@${v}`))
      .sort(semver.compare)
    for (const to of added) {
      const pool =
        removed.length > 0 ? removed : previousVersions(base, head, name, to)
      const index = Math.max(
        pool.findIndex((v) => semver.lt(v, to)),
        0,
      )
      const from = pool === removed ? removed.splice(index, 1)[0] : pool[index]
      bumps.push(makeBump(name, from, to, false))
    }
    for (const from of removed)
      bumps.push(makeBump(name, from, undefined, false))
  }
  return bumps
}

const CHANGE_RANK: Record<SemverChange, number> = {
  major: 0,
  minor: 1,
  patch: 2,
  prerelease: 3,
  none: 4,
}

function compareBumps(a: Bump, b: Bump): number {
  return (
    Number(b.direct) - Number(a.direct) ||
    CHANGE_RANK[a.change] - CHANGE_RANK[b.change] ||
    a.name.localeCompare(b.name) ||
    (a.to ?? '').localeCompare(b.to ?? '')
  )
}

export function diffSnapshots(
  base: LockfileSnapshot,
  head: LockfileSnapshot,
): {bumps: Bump[]; skipped: string[]} {
  const direct = directBumps(base, head)
  const bumps = [...direct, ...transitiveBumps(base, head, direct)]
  for (const bump of bumps) {
    bump.importNames.sort()
    bump.importers.sort()
    if (bump.to) {
      bump.dependents = [
        ...(head.dependents.get(`${bump.name}@${bump.to}`) ?? []),
      ].sort()
    }
  }
  const skipped = [...head.unsupported]
    .filter((u) => !base.unsupported.has(u))
    .sort()
  return {bumps: bumps.sort(compareBumps), skipped}
}

export async function collectBumps(opts: {
  cwd: string
  base: string
  lockfile?: string
}): Promise<{lockfile: string; bumps: Bump[]; skipped: string[]}> {
  const lockfile = opts.lockfile ?? (await detectLockfile(opts.cwd))
  await runOk(
    'git',
    ['rev-parse', '--verify', '--quiet', `${opts.base}^{commit}`],
    {
      cwd: opts.cwd,
    },
  )
  const headText = await readAtRef(opts.cwd, 'HEAD', lockfile)
  if (headText === null) throw new Error(`${lockfile} is not committed at HEAD`)
  const baseText = await readAtRef(opts.cwd, opts.base, lockfile)
  const base =
    baseText === null ? emptySnapshot() : parseLockfile(lockfile, baseText)
  return {lockfile, ...diffSnapshots(base, parseLockfile(lockfile, headText))}
}
