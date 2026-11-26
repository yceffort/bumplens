import semver from 'semver'

import type {LockfileSnapshot, ResolvedDep} from '../types.ts'

export function emptySnapshot(): LockfileSnapshot {
  return {
    versions: new Map(),
    importers: new Map(),
    dependents: new Map(),
    unsupported: new Set(),
  }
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
