import semver from 'semver'

import type {LockfileSnapshot, ResolvedDep} from '../types.ts'

export function emptySnapshot(): LockfileSnapshot {
  return {
    versions: new Map(),
    importers: new Map(),
    dependents: new Map(),
    unsupported: new Set(),
    platform: new Set(),
    dev: new Set(),
    deprecated: new Map(),
    installScripts: new Set(),
  }
}

/** `name@version` of the roots and everything they depend on, by the snapshot's dependency edges. */
export function reach(
  snap: LockfileSnapshot,
  roots: Iterable<string>,
): Set<string> {
  const children = new Map<string, string[]>()
  for (const [child, parents] of snap.dependents)
    for (const parent of parents) {
      const list = children.get(parent)
      if (list) list.push(child)
      else children.set(parent, [child])
    }
  const seen = new Set(roots)
  const queue = [...seen]
  for (let key = queue.pop(); key; key = queue.pop())
    for (const child of children.get(key) ?? []) {
      if (seen.has(child)) continue
      seen.add(child)
      queue.push(child)
    }
  return seen
}

/**
 * Whether a lockfile entry is limited to some `os` or `cpu`, as the per-platform builds of a binary
 * are. A lone `any` is how a package says every platform, which limits nothing.
 */
export function platformOnly(
  entry: {os?: unknown; cpu?: unknown} | null | undefined,
): boolean {
  return [entry?.os, entry?.cpu].some(
    (value) =>
      Array.isArray(value) &&
      value.length > 0 &&
      !(value.length === 1 && value[0] === 'any'),
  )
}

/** Splits `name@version` at the last `@` that is not the scope marker. */
export function splitNameVersion(
  key: string,
): {name: string; version: string} | null {
  const at = key.lastIndexOf('@')
  if (at <= 0) return null
  return {name: key.slice(0, at), version: key.slice(at + 1)}
}

export function isRegistryVersion(version: string): boolean {
  return semver.valid(version) !== null
}

export function addVersion(
  snap: LockfileSnapshot,
  name: string,
  version: string,
): void {
  let set = snap.versions.get(name)
  if (!set) snap.versions.set(name, (set = new Set()))
  set.add(version)
}

export function addDependent(
  snap: LockfileSnapshot,
  child: ResolvedDep,
  parent: ResolvedDep,
): void {
  const key = `${child.name}@${child.version}`
  let set = snap.dependents.get(key)
  if (!set) snap.dependents.set(key, (set = new Set()))
  set.add(`${parent.name}@${parent.version}`)
}

export function setImporterDep(
  snap: LockfileSnapshot,
  importer: string,
  importName: string,
  dep: ResolvedDep,
): void {
  let deps = snap.importers.get(importer)
  if (!deps) snap.importers.set(importer, (deps = new Map()))
  deps.set(importName, dep)
}

export const DEP_FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
] as const
