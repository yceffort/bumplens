import {type PackageEvidence, realSpecifier} from './evidence.ts'

export type Verdict = 'safe' | 'review' | 'risky' | 'unknown'

const RANK: Record<Exclude<Verdict, 'unknown'>, number> = {
  safe: 0,
  review: 1,
  risky: 2,
}

export type FloorReason =
  | {code: 'export-removed' | 'export-changed'; name: string}
  | {code: 'entry-removed'; specifier: string; condition: string}
  | {code: 'vuln-introduced' | 'vuln-remaining'; ids: string[]}
  | {code: 'deprecated'; message: string}

export type BlockedSource = 'tarball' | 'files' | 'api' | 'usage' | 'osv'

export interface Floor {
  floor: Exclude<Verdict, 'safe' | 'unknown'> | null
  reasons: FloorReason[]
  safeBlocked: BlockedSource[]
}

/**
 * Names our code uses through `specifier` (a real package specifier such as `pkg/sub`), or null when
 * no usage goes through it. Usage is keyed by import specifier, which differs for npm aliases.
 */
export function usedFor(
  e: PackageEvidence,
  specifier: string,
): Set<string> | null {
  const names = new Set<string>()
  let found = false
  for (const [spec, used] of Object.entries(e.usage.usedBySpecifier)) {
    if (realSpecifier(spec, e.bump.importNames, e.bump.name) !== specifier)
      continue
    found = true
    for (const name of used) names.add(name)
  }
  return found ? names : null
}

export function floorFor(e: PackageEvidence): Floor {
  let floor: Floor['floor'] = null
  const reasons: FloorReason[] = []
  const raise = (level: 'review' | 'risky', reason: FloorReason) => {
    if (!floor || RANK[level] > RANK[floor]) floor = level
    if (!reasons.some((r) => JSON.stringify(r) === JSON.stringify(reason)))
      reasons.push(reason)
  }

  // A failed scan still proves the usage it found; safe is blocked for it separately below.
  if (e.bump.direct && e.usage.status !== 'disabled') {
    for (const diff of e.api.diffs) {
      const used = usedFor(e, diff.specifier)
      if (used === null) continue
      if (diff.status === 'entry-removed') {
        raise('review', {
          code: 'entry-removed',
          specifier: diff.specifier,
          condition: diff.condition,
        })
      }
      for (const change of diff.changes) {
        if (!used.has(change.name)) continue
        if (change.kind === 'removed')
          raise('risky', {code: 'export-removed', name: change.name})
        else if (change.kind === 'changed')
          raise('review', {code: 'export-changed', name: change.name})
      }
    }
  }
  if (e.osv.toOnly.length > 0)
    raise('risky', {
      code: 'vuln-introduced',
      ids: e.osv.toOnly.map((v) => v.id),
    })
  if (e.osv.both.length > 0)
    raise('review', {code: 'vuln-remaining', ids: e.osv.both.map((v) => v.id)})
  if (e.registry.deprecated)
    raise('review', {code: 'deprecated', message: e.registry.deprecated})

  const safeBlocked: BlockedSource[] = []
  if (e.tarball.status === 'failed') safeBlocked.push('tarball')
  if (e.files.status === 'failed') safeBlocked.push('files')
  if (e.api.status === 'failed') safeBlocked.push('api')
  if (e.usage.status === 'failed') safeBlocked.push('usage')
  if (e.osv.status === 'failed') safeBlocked.push('osv')
  return {floor, reasons, safeBlocked}
}

export function combine(
  llm: Verdict | undefined,
  floor: Floor,
): {verdict: Verdict; raised: boolean} {
  let verdict: Verdict =
    llm && llm !== 'unknown' ? llm : (floor.floor ?? 'unknown')
  let raised = false
  if (
    floor.floor &&
    verdict !== 'unknown' &&
    RANK[floor.floor] > RANK[verdict]
  ) {
    verdict = floor.floor
    raised = true
  }
  if (verdict === 'safe' && floor.safeBlocked.length > 0) {
    verdict = 'review'
    raised = true
  }
  return {verdict, raised}
}
