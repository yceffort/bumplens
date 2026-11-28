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
  setImporterDep,
} from './shared.ts'

interface NpmEntry {
  name?: string
  version?: string
  resolved?: string
  link?: boolean
  /** Only devDependencies reach this install; npm works it out with peers and non-registry parents. */
  dev?: boolean
  deprecated?: string
  hasInstallScript?: boolean
  os?: string[]
  cpu?: string[]
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

const NODE_MODULES = 'node_modules/'

function installName(key: string): string {
  return key.slice(key.lastIndexOf(NODE_MODULES) + NODE_MODULES.length)
}

function isRegistryEntry(entry: NpmEntry, viaSpec: boolean): boolean {
  if (
    viaSpec ||
    entry.link ||
    !entry.version ||
    !isRegistryVersion(entry.version)
  ) {
    return false
  }
  const resolved = entry.resolved ?? ''
  return !resolved.startsWith('git+') && !resolved.startsWith('file:')
}

/** Finds the install path `dep` resolves to from `from`, walking up one directory at a time like Node. */
function resolveInstall(
  packages: Record<string, NpmEntry>,
  from: string,
  dep: string,
): string | null {
  let dir = from
  for (;;) {
    const candidate = dir ? `${dir}/${NODE_MODULES}${dep}` : NODE_MODULES + dep
    if (packages[candidate]) return candidate
    if (!dir) return null
    const nested = dir.lastIndexOf(`/${NODE_MODULES}`)
    if (nested !== -1) dir = dir.slice(0, nested)
    else if (dir.startsWith(NODE_MODULES)) dir = ''
    else dir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : ''
  }
}

/** Dependency specs that do not come from a registry: URLs, git, local paths, GitHub shorthand. */
const NON_REGISTRY_SPEC =
  /^(?:https?:|git\+|git:|github:|gitlab:|bitbucket:|file:|link:|[^@\s/:]+\/[^\s]+$)/

function depNames(entry: NpmEntry, fields: readonly string[]): string[] {
  return fields.flatMap((field) =>
    Object.keys((entry as Record<string, unknown>)[field] ?? {}),
  )
}

export function parseNpmLock(text: string): LockfileSnapshot {
  const lock = JSON.parse(text) as {
    lockfileVersion?: number
    packages?: Record<string, NpmEntry>
  }
  if (lock.lockfileVersion !== 2 && lock.lockfileVersion !== 3) {
    throw new UnsupportedLockfileError(
      `npm lockfileVersion ${lock.lockfileVersion ?? '(missing)'} is not supported, only 2 and 3`,
    )
  }
  const packages = lock.packages ?? {}
  const snap = emptySnapshot()

  const fromSpec = new Set<string>()
  for (const [key, entry] of Object.entries(packages)) {
    for (const field of DEP_FIELDS) {
      for (const [dep, spec] of Object.entries(entry[field] ?? {})) {
        if (!NON_REGISTRY_SPEC.test(spec)) continue
        const install = resolveInstall(packages, key, dep)
        if (install) fromSpec.add(install)
      }
    }
  }

  const resolvedDep = (path: string | null): ResolvedDep | null => {
    const entry = path ? packages[path] : undefined
    if (!path || !entry || !isRegistryEntry(entry, fromSpec.has(path)))
      return null
    return {name: entry.name ?? installName(path), version: entry.version!}
  }

  // One version can be installed in several places: it is development only when every one is.
  const runtime = new Set<string>()
  for (const [key, entry] of Object.entries(packages)) {
    if (!key.includes(NODE_MODULES)) {
      const importer = key === '' ? '.' : key
      if (!snap.importers.has(importer)) snap.importers.set(importer, new Map())
      for (const importName of depNames(entry, DEP_FIELDS)) {
        const dep = resolvedDep(resolveInstall(packages, key, importName))
        if (dep) setImporterDep(snap, importer, importName, dep)
      }
      continue
    }
    if (entry.link) continue
    const self = resolvedDep(key)
    if (!self) {
      snap.unsupported.add(
        `${entry.name ?? installName(key)}@${entry.resolved ?? entry.version ?? ''}`,
      )
      continue
    }
    addVersion(snap, self.name, self.version)
    const installed = `${self.name}@${self.version}`
    if (platformOnly(entry)) snap.platform.add(installed)
    if (entry.dev === true) snap.dev.add(installed)
    else runtime.add(installed)
    if (typeof entry.deprecated === 'string')
      snap.deprecated.set(installed, entry.deprecated)
    if (entry.hasInstallScript === true) snap.installScripts.add(installed)
    // npm 7+ installs peers, so an installed peer is a real edge too.
    for (const dep of depNames(entry, [
      'dependencies',
      'optionalDependencies',
      'peerDependencies',
    ])) {
      const child = resolvedDep(resolveInstall(packages, key, dep))
      if (child) addDependent(snap, child, self)
    }
  }
  for (const key of runtime) snap.dev.delete(key)

  return snap
}
