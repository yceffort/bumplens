export interface ManifestChange {
  field: string
  key?: string
  kind: 'added' | 'removed' | 'changed'
  before?: unknown
  after?: unknown
}

const KEYED_FIELDS = [
  'dependencies',
  'peerDependencies',
  'optionalDependencies',
  'engines',
]
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare']
const WHOLE_FIELDS = [
  'exports',
  'main',
  'module',
  'types',
  'typings',
  'bin',
  'type',
  'sideEffects',
]

/**
 * Key-order-insensitive JSON, except for `exports`: Node picks the first matching condition, so
 * the order of condition keys is part of the meaning there.
 */
function canonical(value: unknown, field: string): string {
  if (field === 'exports') return JSON.stringify(value)
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  )
}

const own = (map: Record<string, unknown>, key: string): unknown =>
  Object.hasOwn(map, key) ? map[key] : undefined

function compare(
  field: string,
  key: string | undefined,
  before: unknown,
  after: unknown,
): ManifestChange | null {
  const base = key === undefined ? {field} : {field, key}
  if (before === undefined && after === undefined) return null
  if (before === undefined) return {...base, kind: 'added', after}
  if (after === undefined) return {...base, kind: 'removed', before}
  return canonical(before, field) === canonical(after, field)
    ? null
    : {...base, kind: 'changed', before, after}
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** An `exports` object keyed by subpaths (`.`, `./sub`), compared per subpath instead of as one value. */
function isSubpathMap(value: unknown): boolean {
  const keys = Object.keys(record(value))
  return keys.length > 0 && keys.every((key) => key.startsWith('.'))
}

export function diffManifest(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): ManifestChange[] {
  const changes: ManifestChange[] = []
  const keyed = (field: string, keys?: string[]) => {
    const before = record(a[field])
    const after = record(b[field])
    const names =
      keys ??
      [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
    for (const key of names) {
      const change = compare(field, key, own(before, key), own(after, key))
      if (change) changes.push(change)
    }
  }
  for (const field of KEYED_FIELDS) keyed(field)
  keyed('scripts', INSTALL_SCRIPTS)
  for (const field of WHOLE_FIELDS) {
    if (
      field === 'exports' &&
      isSubpathMap(a[field]) &&
      isSubpathMap(b[field])
    ) {
      keyed(field)
      continue
    }
    const change = compare(field, undefined, a[field], b[field])
    if (change) changes.push(change)
  }
  return changes
}
