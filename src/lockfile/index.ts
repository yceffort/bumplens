import {existsSync} from 'node:fs'
import {basename, isAbsolute, join, relative} from 'node:path'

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
const MAX_PATHS = 3
const MAX_DEPTH = 12
/** Chains kept per level, so a dense graph cannot make the search explode. */
const MAX_FRONTIER = 200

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
  const spec = `${ref}:./${path}`
  // Only a path that does not exist at the ref means "no lockfile"; any other read failure
  // (for example a blob a partial clone cannot fetch) must not turn every package into an addition.
  const exists = await run('git', ['cat-file', '-e', spec], {cwd})
  if (exists.code !== 0) return null
  const result = await run('git', ['show', spec], {cwd})
  if (result.code !== 0)
    throw new Error(`git show ${spec} failed: ${result.stderr.trim()}`)
  return result.stdout
}

function semverChange(from: string, to: string): SemverChange {
  const diff = semver.diff(from, to)
  if (diff === 'major' || diff === 'premajor') return 'major'
  if (diff === 'minor' || diff === 'preminor') return 'minor'
  if (diff === 'patch' || diff === 'prepatch') return 'patch'
  if (diff === 'prerelease') return 'prerelease'
  return 'none'
}

export function makeBump(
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
  interface Change {
    dep: ResolvedDep
    from?: string
    to?: string
    importName: string
    importer: string
  }
  const changes: Change[] = []
  for (const importer of union(base.importers.keys(), head.importers.keys())) {
    const before =
      base.importers.get(importer) ?? new Map<string, ResolvedDep>()
    const after = head.importers.get(importer) ?? new Map<string, ResolvedDep>()
    for (const importName of union(before.keys(), after.keys())) {
      const b = before.get(importName)
      const h = after.get(importName)
      if (b && h && b.name === h.name) {
        if (b.version !== h.version) {
          changes.push({
            dep: h,
            from: b.version,
            to: h.version,
            importName,
            importer,
          })
        }
        continue
      }
      if (h) changes.push({dep: h, to: h.version, importName, importer})
      if (b) changes.push({dep: b, from: b.version, importName, importer})
    }
  }

  // A move between importers is a removal in one and an addition in another at the same version.
  // Cancel such pairs one to one per importer before merging, so a move does not hide another
  // importer's real addition.
  const cancelled = new Set<Change>()
  for (const added of changes) {
    if (added.from !== undefined || cancelled.has(added)) continue
    const removed = changes.find(
      (c) =>
        c.to === undefined &&
        !cancelled.has(c) &&
        c.dep.name === added.dep.name &&
        c.from === added.to,
    )
    if (removed) {
      cancelled.add(added)
      cancelled.add(removed)
    }
  }

  const bumps = new Map<string, Bump>()
  for (const change of changes) {
    if (cancelled.has(change)) continue
    const key = `${change.dep.name}\0${change.from ?? ''}\0${change.to ?? ''}`
    let bump = bumps.get(key)
    if (!bump) {
      bumps.set(
        key,
        (bump = makeBump(change.dep.name, change.from, change.to, true)),
      )
    }
    if (!bump.importNames.includes(change.importName))
      bump.importNames.push(change.importName)
    if (!bump.importers.includes(change.importer))
      bump.importers.push(change.importer)
  }
  return [...bumps.values()]
}

const nameOf = (key: string) => key.slice(0, key.lastIndexOf('@'))
const bumpKey = (name: string, from?: string, to?: string) =>
  `${name}\0${from ?? ''}\0${to ?? ''}`

/** Parent `name@version` to child package name to the child versions it resolves. */
function parentEdges(
  snap: LockfileSnapshot,
): Map<string, Map<string, Set<string>>> {
  const edges = new Map<string, Map<string, Set<string>>>()
  for (const [child, parents] of snap.dependents) {
    const childName = nameOf(child)
    const version = child.slice(childName.length + 1)
    for (const parent of parents) {
      let children = edges.get(parent)
      if (!children) edges.set(parent, (children = new Map()))
      let versions = children.get(childName)
      if (!versions) children.set(childName, (versions = new Set()))
      versions.add(version)
    }
  }
  return edges
}

/** Merges the edges of parents missing from `other` by parent name (a parent whose own version changed). */
function unmatchedByName(
  edges: Map<string, Map<string, Set<string>>>,
  other: Map<string, Map<string, Set<string>>>,
): Map<string, Map<string, Set<string>>> {
  const byName = new Map<string, Map<string, Set<string>>>()
  for (const [parent, children] of edges) {
    if (other.has(parent)) continue
    let merged = byName.get(nameOf(parent))
    if (!merged) byName.set(nameOf(parent), (merged = new Map()))
    for (const [child, versions] of children) {
      let set = merged.get(child)
      if (!set) merged.set(child, (set = new Set()))
      for (const v of versions) set.add(v)
    }
  }
  return byName
}

/** True when `name@version` has no recorded parents, or one of its parents also exists in `other`. */
function keepsAParent(
  snap: LockfileSnapshot,
  key: string,
  other: LockfileSnapshot,
): boolean {
  const parents = snap.dependents.get(key)
  if (!parents || parents.size === 0) return true
  return [...parents].some((parent) => other.versions.has(nameOf(parent)))
}

/** Pairs each added version with the closest lower removed one, or the highest when none is lower. */
function pairVersions(
  removed: string[],
  added: string[],
): [string | undefined, string | undefined][] {
  const pool = [...removed].sort(semver.rcompare)
  const pairs: [string | undefined, string | undefined][] = []
  for (const to of [...added].sort(semver.compare)) {
    if (pool.length === 0) {
      pairs.push([undefined, to])
      continue
    }
    const index = Math.max(
      pool.findIndex((v) => semver.lt(v, to)),
      0,
    )
    pairs.push([pool.splice(index, 1)[0], to])
  }
  for (const from of pool) pairs.push([from, undefined])
  return pairs
}

/**
 * Transitive changes. A transition is first read from parent edges: a parent present in both
 * lockfiles that resolved `x@1` and now resolves `x@2`. Versions that appear or disappear without
 * such an edge are paired by closeness, and a version only a new parent brings in stays `added`.
 */
function transitiveBumps(
  base: LockfileSnapshot,
  head: LockfileSnapshot,
  direct: Bump[],
): Bump[] {
  const seen = new Set(direct.map((b) => bumpKey(b.name, b.from, b.to)))
  const explainedFrom = new Set(
    direct.flatMap((b) => (b.from ? [`${b.name}@${b.from}`] : [])),
  )
  const explainedTo = new Set(
    direct.flatMap((b) => (b.to ? [`${b.name}@${b.to}`] : [])),
  )
  const bumps = new Map<string, Bump>()
  const record = (name: string, from?: string, to?: string) => {
    const key = bumpKey(name, from, to)
    if (seen.has(key) || bumps.has(key)) return
    bumps.set(key, makeBump(name, from, to, false))
  }

  const compareChildren = (
    oldChildren: Map<string, Set<string>>,
    newChildren: Map<string, Set<string>>,
  ) => {
    for (const child of union(oldChildren.keys(), newChildren.keys())) {
      const oldVersions = oldChildren.get(child) ?? new Set<string>()
      const newVersions = newChildren.get(child) ?? new Set<string>()
      const removed = [...oldVersions].filter((v) => !newVersions.has(v))
      const added = [...newVersions].filter((v) => !oldVersions.has(v))
      if (removed.length === 0 || added.length === 0) continue
      for (const [from, to] of pairVersions(removed, added)) {
        if (!from || !to) continue
        record(child, from, to)
        explainedFrom.add(`${child}@${from}`)
        explainedTo.add(`${child}@${to}`)
      }
    }
  }
  const before = parentEdges(base)
  const after = parentEdges(head)
  for (const [parent, oldChildren] of before) {
    const newChildren = after.get(parent)
    if (newChildren) compareChildren(oldChildren, newChildren)
  }
  const oldByName = unmatchedByName(before, after)
  const newByName = unmatchedByName(after, before)
  for (const [parentName, oldChildren] of oldByName) {
    const newChildren = newByName.get(parentName)
    if (newChildren) compareChildren(oldChildren, newChildren)
  }

  for (const name of union(base.versions.keys(), head.versions.keys())) {
    const oldVersions = base.versions.get(name) ?? new Set<string>()
    const newVersions = head.versions.get(name) ?? new Set<string>()
    const removed = [...oldVersions].filter(
      (v) => !newVersions.has(v) && !explainedFrom.has(`${name}@${v}`),
    )
    const added = [...newVersions].filter(
      (v) => !oldVersions.has(v) && !explainedTo.has(`${name}@${v}`),
    )
    const pairable = (
      v: string,
      snap: LockfileSnapshot,
      other: LockfileSnapshot,
    ) => keepsAParent(snap, `${name}@${v}`, other)
    const pairs = pairVersions(
      removed.filter((v) => pairable(v, base, head)),
      added.filter((v) => pairable(v, head, base)),
    )
    for (const from of removed.filter((v) => !pairable(v, base, head))) {
      pairs.push([from, undefined])
    }
    for (const to of added.filter((v) => !pairable(v, head, base))) {
      pairs.push([undefined, to])
    }
    for (const [from, to] of pairs) record(name, from, to)
  }
  return [...bumps.values()]
}

/** `name@version` of everything installed for `roots`: the roots and all they depend on. */
function reach(snap: LockfileSnapshot, roots: Set<string>): Set<string> {
  const edges = parentEdges(snap)
  const seen = new Set(roots)
  const queue = [...roots]
  for (let parent = queue.pop(); parent; parent = queue.pop())
    for (const [child, versions] of edges.get(parent) ?? [])
      for (const version of versions) {
        const key = `${child}@${version}`
        if (seen.has(key)) continue
        seen.add(key)
        queue.push(key)
      }
  return seen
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

/**
 * Shortest chains from an importer through a direct dependency to `key` (`name@version`), walking
 * the lockfile's parent edges breadth first. A package is entered only at the depth where it was
 * first reached, so cycles end, while equally short alternatives (a diamond) are all kept; at most
 * `MAX_PATHS` distinct chains are returned. Packages are identified by `name@version`, as in the
 * rest of the snapshot, so two installs of one version are treated as one.
 */
export function dependencyPaths(
  snap: LockfileSnapshot,
  key: string,
): string[][] {
  const roots = new Map<string, Set<string>>()
  for (const [importer, deps] of snap.importers) {
    for (const dep of deps.values()) {
      const root = `${dep.name}@${dep.version}`
      let importers = roots.get(root)
      if (!importers) roots.set(root, (importers = new Set()))
      importers.add(importer)
    }
  }
  const paths = new Map<string, string[]>()
  const depthOf = new Map([[key, 0]])
  let frontier = [[key]]
  for (
    let depth = 0;
    depth <= MAX_DEPTH && frontier.length > 0 && paths.size < MAX_PATHS;
    depth++
  ) {
    const next: string[][] = []
    for (const chain of frontier) {
      const top = chain[0] as string
      // A direct dependency of one importer can still be reached from another through its parents.
      for (const importer of [...(roots.get(top) ?? [])].sort()) {
        const path = [importer, ...chain]
        if (paths.size < MAX_PATHS) paths.set(path.join('\0'), path)
      }
      for (const parent of [...(snap.dependents.get(top) ?? [])].sort()) {
        const seen = depthOf.get(parent)
        if (seen !== undefined && seen !== depth + 1) continue
        if (next.length >= MAX_FRONTIER) break
        depthOf.set(parent, depth + 1)
        next.push([parent, ...chain])
      }
    }
    frontier = next
  }
  return [...paths.values()]
}

export function diffSnapshots(
  base: LockfileSnapshot,
  head: LockfileSnapshot,
): {bumps: Bump[]; skipped: string[]} {
  const direct = directBumps(base, head)
  const bumps = [...direct, ...transitiveBumps(base, head, direct)]
  // What each lockfile installs for running the project and for developing it, read once a side.
  const reached = new Map<
    LockfileSnapshot,
    Record<'runtime' | 'dev', Set<string>>
  >()
  const reachedIn = (snap: LockfileSnapshot) => {
    let sets = reached.get(snap)
    if (!sets)
      reached.set(
        snap,
        (sets = {
          runtime: reach(snap, snap.roots.runtime),
          dev: reach(snap, snap.roots.dev),
        }),
      )
    return sets
  }
  for (const bump of bumps) {
    bump.importNames.sort()
    bump.importers.sort()
    if (bump.to) {
      bump.dependents = [
        ...(head.dependents.get(`${bump.name}@${bump.to}`) ?? []),
      ].sort()
    }
    const version = bump.to ?? bump.from
    const side = bump.to ? head : base
    if (side.platform.has(`${bump.name}@${version}`)) bump.platform = true
    const {runtime, dev} = reachedIn(side)
    if (
      dev.has(`${bump.name}@${version}`) &&
      !runtime.has(`${bump.name}@${version}`)
    )
      bump.dev = true
    if (!bump.direct) {
      const paths = version
        ? dependencyPaths(side, `${bump.name}@${version}`)
        : []
      if (paths.length > 0) bump.paths = paths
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
}): Promise<{
  lockfile: string
  bumps: Bump[]
  skipped: string[]
  importers: string[]
  baseSha: string
  headSha: string
}> {
  const given = opts.lockfile ?? (await detectLockfile(opts.cwd))
  const lockfile = isAbsolute(given) ? relative(opts.cwd, given) : given
  // Resolve both refs once, so a commit made while we read cannot shift what HEAD~1 means.
  const sha = async (ref: string) =>
    (
      await runOk(
        'git',
        ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
        {cwd: opts.cwd},
      )
    ).trim()
  const [baseSha, headSha] = await Promise.all([sha(opts.base), sha('HEAD')])
  const headText = await readAtRef(opts.cwd, headSha, lockfile)
  if (headText === null) throw new Error(`${lockfile} is not committed at HEAD`)
  const baseText = await readAtRef(opts.cwd, baseSha, lockfile)
  const base =
    baseText === null ? emptySnapshot() : parseLockfile(lockfile, baseText)
  const head = parseLockfile(lockfile, headText)
  return {
    lockfile,
    ...diffSnapshots(base, head),
    importers: [...head.importers.keys()].sort(),
    baseSha,
    headSha,
  }
}
