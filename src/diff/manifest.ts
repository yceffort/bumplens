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

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => a.localeCompare(b)),
        )
      : v,
  )
}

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
  return canonical(before) === canonical(after)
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
      const change = compare(field, key, before[key], after[key])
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
