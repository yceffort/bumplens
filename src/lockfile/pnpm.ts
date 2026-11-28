import {parseAllDocuments} from 'yaml'

import {
  type LockfileSnapshot,
  type ResolvedDep,
  UnsupportedLockfileError,
} from '../types.ts'
import {
  addDependent,
  addVersion,
  DEP_FIELDS,
  emptySnapshot,
  isRegistryVersion,
  platformOnly,
  reach,
  setImporterDep,
  splitNameVersion,
} from './shared.ts'

interface PnpmDoc {
  lockfileVersion?: string | number
  importers?: Record<string, Record<string, unknown>>
  packages?: Record<
    string,
    {
      resolution?: {tarball?: string; type?: string}
      os?: unknown
      cpu?: unknown
      deprecated?: unknown
    } | null
  >
  snapshots?: Record<string, Record<string, unknown> | null>
}

/** A `tarball` field alone is not enough: pnpm records it for registries with non-standard tarball URLs. */
const NON_REGISTRY_TYPES = new Set(['git', 'directory'])

function stripPeers(ref: string): string {
  const paren = ref.indexOf('(')
  return paren === -1 ? ref : ref.slice(0, paren)
}

/** Resolves a dependency reference (`1.2.3(peer@1)`, `alias@1.2.3`) to a registry package. */
function resolveRef(depName: string, ref: string): ResolvedDep | null {
  const value = stripPeers(ref)
  if (value.startsWith('link:')) return null
  const alias = splitNameVersion(value)
  const resolved = alias ?? {name: depName, version: value}
  return isRegistryVersion(resolved.version) ? resolved : null
}

function depEntries(
  section: Record<string, unknown> | null | undefined,
): [string, string, (typeof DEP_FIELDS)[number]][] {
  if (!section) return []
  const entries: [string, string, (typeof DEP_FIELDS)[number]][] = []
  for (const field of DEP_FIELDS) {
    const deps = section[field]
    if (!deps || typeof deps !== 'object') continue
    for (const [name, value] of Object.entries(deps)) {
      const ref =
        typeof value === 'string'
          ? value
          : (value as {version?: unknown} | null)?.version
      if (typeof ref === 'string') entries.push([name, ref, field])
    }
  }
  return entries
}

export function parsePnpmLock(text: string): LockfileSnapshot {
  const docs = parseAllDocuments(text)
  const last = Array.isArray(docs) ? docs.at(-1) : docs
  if (last && last.errors.length > 0) {
    throw new Error(
      `pnpm-lock.yaml is not valid YAML: ${last.errors[0]!.message}`,
    )
  }
  const doc = (last?.toJS() ?? {}) as PnpmDoc
  const version = String(doc.lockfileVersion ?? '')
  if (!version.startsWith('9')) {
    throw new UnsupportedLockfileError(
      `pnpm lockfileVersion ${version || '(missing)'} is not supported, only 9.x`,
    )
  }

  const snap = emptySnapshot()

  for (const [key, entry] of Object.entries(doc.packages ?? {})) {
    const parsed = splitNameVersion(key)
    if (!parsed) continue
    if (
      !isRegistryVersion(parsed.version) ||
      NON_REGISTRY_TYPES.has(entry?.resolution?.type ?? '')
    ) {
      snap.unsupported.add(key)
      continue
    }
    addVersion(snap, parsed.name, parsed.version)
    if (platformOnly(entry)) snap.platform.add(key)
    if (typeof entry?.deprecated === 'string')
      snap.deprecated.set(key, entry.deprecated)
  }

  // What importers depend on directly, by what it is for. A project's own peers that pnpm installs
  // are written under dependencies.
  const roots = {runtime: new Set<string>(), dev: new Set<string>()}
  for (const [importer, section] of Object.entries(doc.importers ?? {})) {
    // Keep importers without dependencies too: they mark workspace boundaries for usage scans.
    if (!snap.importers.has(importer)) snap.importers.set(importer, new Map())
    for (const [importName, ref, field] of depEntries(section)) {
      const dep = resolveRef(importName, ref)
      if (!dep) continue
      setImporterDep(snap, importer, importName, dep)
      roots[field === 'devDependencies' ? 'dev' : 'runtime'].add(
        `${dep.name}@${dep.version}`,
      )
    }
  }

  for (const [key, section] of Object.entries(doc.snapshots ?? {})) {
    const parent = splitNameVersion(stripPeers(key))
    if (!parent || !isRegistryVersion(parent.version)) continue
    for (const [name, ref] of depEntries(section)) {
      const child = resolveRef(name, ref)
      if (child) addDependent(snap, child, parent)
    }
  }

  // The lockfile does not say what a package is for: it is development only when devDependencies
  // reach it and no runtime dependency does. A package from git or a file hides here what it
  // depends on, so with one in the lockfile nothing can be ruled out and nothing is marked.
  if (snap.unsupported.size === 0) {
    const runtime = reach(snap, roots.runtime)
    for (const key of reach(snap, roots.dev))
      if (!runtime.has(key)) snap.dev.add(key)
  }

  return snap
}
