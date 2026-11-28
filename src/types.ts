export type EvidenceStatus = 'ok' | 'partial' | 'failed' | 'disabled'

export type SemverChange = 'major' | 'minor' | 'patch' | 'prerelease' | 'none'

export type BumpKind = 'upgrade' | 'downgrade' | 'added' | 'removed'

export interface Bump {
  /** Real package name, used for registry and OSV lookups. */
  name: string
  from?: string
  to?: string
  kind: BumpKind
  change: SemverChange
  direct: boolean
  pairing: 'exact' | 'heuristic'
  /** Names our code imports the package under (differs from `name` for npm aliases). */
  importNames: string[]
  /** Importer paths (`.`, `apps/web`) where a direct dependency changed. */
  importers: string[]
  /** `name@version` of packages in the head lockfile that depend on `name@to`. */
  dependents: string[]
  /**
   * For transitive changes: shortest chains from an importer (`.`, `apps/web`) through its direct
   * dependency down to this package, as `name@version` steps. Read from the head lockfile, or from
   * the base one when the package was removed.
   */
  paths?: string[][]
  /** The lockfile limits the package to some `os` or `cpu`: one of a set of per-platform builds. */
  platform?: boolean
  /**
   * Installed only for development: devDependencies reach it and no runtime dependency does. Absent
   * when a runtime dependency reaches it, or when the lockfile does not say what it is for.
   */
  dev?: boolean
}

export interface ResolvedDep {
  name: string
  version: string
}

export interface LockfileSnapshot {
  /** Real package name to installed registry versions. */
  versions: Map<string, Set<string>>
  /** Importer path to import name to the resolved package. */
  importers: Map<string, Map<string, ResolvedDep>>
  /** `name@version` to the `name@version` of packages that depend on it. */
  dependents: Map<string, Set<string>>
  /** `name@spec` of entries that do not come from a registry. */
  unsupported: Set<string>
  /** `name@version` of packages with an `os` or `cpu` constraint. */
  platform: Set<string>
  /**
   * `name@version` of what importers depend on directly, by what it is for: `dev` under
   * devDependencies, `runtime` under dependencies and optionalDependencies.
   */
  roots: {runtime: Set<string>; dev: Set<string>}
}

export class UnsupportedLockfileError extends Error {
  override name = 'UnsupportedLockfileError'
}
