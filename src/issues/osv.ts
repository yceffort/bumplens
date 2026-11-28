import type {EvidenceStatus} from '../types.ts'

export interface Vuln {
  id: string
  summary?: string
  severity?: string
  aliases: string[]
  url: string
}

export interface OsvResult {
  status: EvidenceStatus
  /** In `from` only: this change moves out of them. */
  fromOnly: Vuln[]
  /** In both versions: still present after the change. */
  both: Vuln[]
  /** In `to` only: introduced by this change. */
  toOnly: Vuln[]
  /** How many vulnerabilities have details (summary, severity); the rest have only an id. */
  detailed: number
}

export interface LaterOsv {
  status: EvidenceStatus
  /** Later versions looked up, oldest first, with how many OSV ids match each. */
  checked: {version: string; count: number}[]
  /** How many later versions there are; only the first `MAX_LATER` are looked up. */
  total: number
  /** The lowest looked-up version with no OSV match. */
  clean?: string
  /** The deprecation message of `clean`, when npm has one. */
  cleanDeprecated?: string
  /** Whether npm could be asked about `clean` being deprecated. */
  cleanChecked?: boolean
}

export const MAX_LATER = 30

const OSV_API = 'https://api.osv.dev/v1'
/**
 * Detail lookups per package. Enough for every id of a wide bump (axios 1.12.0 matched 36), so the
 * ids that stay after the change keep their severity; the cap is for a package with hundreds.
 */
const MAX_DETAILS = 50
/** Follow-up pages per lookup; a server that keeps paging is treated as a failure. */
const MAX_PAGES = 10
const TIMEOUT_MS = 30_000

interface Query {
  package: {ecosystem: 'npm'; name: string}
  version: string
  page_token?: string
}

async function post(
  fetchImpl: typeof fetch,
  url: string,
  body: unknown,
): Promise<unknown> {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`OSV ${url} responded ${response.status}`)
  return response.json()
}

/** One querybatch result: `{}` means no match; anything else must have the documented shape. */
function validResult(result: unknown): {
  vulns: {id: string}[]
  next_page_token?: string
} {
  if (!result || typeof result !== 'object' || Array.isArray(result))
    throw new Error('OSV querybatch returned a malformed result')
  const {vulns = [], next_page_token} = result as {
    vulns?: unknown
    next_page_token?: unknown
  }
  if (
    !Array.isArray(vulns) ||
    !vulns.every(
      (v) =>
        v &&
        typeof v === 'object' &&
        typeof (v as {id?: unknown}).id === 'string',
    ) ||
    (next_page_token !== undefined && typeof next_page_token !== 'string')
  )
    throw new Error('OSV querybatch returned a malformed result')
  return {
    vulns: vulns as {id: string}[],
    ...(next_page_token ? {next_page_token} : {}),
  }
}

function idsFor(
  fetchImpl: typeof fetch,
  name: string,
  versions: string[],
): Promise<Set<string>[]> {
  return idsForAll(
    fetchImpl,
    versions.map((version) => ({name, version})),
  )
}

async function idsForAll(
  fetchImpl: typeof fetch,
  packages: {name: string; version: string}[],
): Promise<Set<string>[]> {
  const ids = packages.map(() => new Set<string>())
  let pending: {index: number; query: Query}[] = packages.map(
    ({name, version}, index) => ({
      index,
      query: {package: {ecosystem: 'npm', name}, version},
    }),
  )
  for (let page = 0; pending.length > 0; page++) {
    if (page > MAX_PAGES) throw new Error('OSV querybatch kept paging')
    const data = (await post(fetchImpl, `${OSV_API}/querybatch`, {
      queries: pending.map((p) => p.query),
    })) as {results?: unknown}
    // A short, missing or malformed result would read as "no vulnerabilities" for that version.
    if (!Array.isArray(data.results) || data.results.length !== pending.length)
      throw new Error('OSV querybatch returned a result list of the wrong size')
    const next: typeof pending = []
    data.results.forEach((result: unknown, i) => {
      const item = pending[i]!
      const {vulns, next_page_token: token} = validResult(result)
      for (const vuln of vulns) ids[item.index]!.add(vuln.id)
      if (token) {
        if (token === item.query.page_token)
          throw new Error('OSV querybatch repeated a page token')
        next.push({
          index: item.index,
          query: {...item.query, page_token: token},
        })
      }
    })
    pending = next
  }
  return ids
}

async function detail(
  fetchImpl: typeof fetch,
  id: string,
): Promise<Partial<Vuln> | null> {
  const response = await fetchImpl(
    `${OSV_API}/vulns/${encodeURIComponent(id)}`,
    {signal: AbortSignal.timeout(TIMEOUT_MS)},
  )
  if (!response.ok) return null
  const data = (await response.json()) as {
    summary?: string
    aliases?: string[]
    database_specific?: {severity?: string}
    severity?: {score?: string}[]
  }
  const severity = data.database_specific?.severity ?? data.severity?.[0]?.score
  return {
    ...(data.summary ? {summary: data.summary} : {}),
    ...(severity ? {severity} : {}),
    aliases: data.aliases ?? [],
  }
}

/**
 * Looks up later versions (stable, same major, oldest first) in one batch. The lookup succeeds or
 * fails as a whole, so a clean version is never reported past a version that was not checked.
 */
export async function queryLater(
  name: string,
  later: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<LaterOsv> {
  const candidates = later.slice(0, MAX_LATER)
  try {
    const sets =
      candidates.length > 0 ? await idsFor(fetchImpl, name, candidates) : []
    const checked = candidates.map((version, i) => ({
      version,
      count: (sets[i] as Set<string>).size,
    }))
    const clean = checked.find((c) => c.count === 0)?.version
    return {
      status: 'ok',
      checked,
      total: later.length,
      ...(clean ? {clean} : {}),
    }
  } catch {
    return {status: 'failed', checked: [], total: later.length}
  }
}

/** Queries per batch request; OSV takes at most 1000. */
const BATCH = 1000

/**
 * OSV matches of several packages, looked up in batches: for packages new to the lockfile, which
 * have no older version to compare with. Keyed by `name@version`; a package without a match is left
 * out. The lookup succeeds or fails as a whole, so a failure never reads as no vulnerabilities.
 */
export async function queryMany(
  packages: {name: string; version: string}[],
  fetchImpl: typeof fetch = fetch,
): Promise<{status: EvidenceStatus; vulns: Map<string, Vuln[]>}> {
  try {
    const sets: Set<string>[] = []
    for (let i = 0; i < packages.length; i += BATCH)
      sets.push(...(await idsForAll(fetchImpl, packages.slice(i, i + BATCH))))
    const details = new Map<string, Partial<Vuln>>()
    let detailFailed = false
    await Promise.all(
      [...new Set(sets.flatMap((ids) => [...ids]))]
        .sort()
        .slice(0, MAX_DETAILS)
        .map(async (id) => {
          const found = await detail(fetchImpl, id).catch(() => null)
          if (found) details.set(id, found)
          else detailFailed = true
        }),
    )
    const vulns = new Map<string, Vuln[]>()
    packages.forEach(({name, version}, i) => {
      const ids = [...(sets[i] as Set<string>)].sort()
      if (ids.length === 0) return
      vulns.set(
        `${name}@${version}`,
        ids.map((id) => ({
          id,
          aliases: [],
          ...details.get(id),
          url: `https://osv.dev/vulnerability/${id}`,
        })),
      )
    })
    return {status: detailFailed ? 'partial' : 'ok', vulns}
  } catch {
    return {status: 'failed', vulns: new Map()}
  }
}

export async function queryOsv(
  name: string,
  from: string | undefined,
  to: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<OsvResult> {
  const versions = [from, to].filter((v): v is string => Boolean(v))
  try {
    const sets = await idsFor(fetchImpl, name, versions)
    const fromIds = from ? sets[0]! : new Set<string>()
    const toIds = to ? sets[from ? 1 : 0]! : new Set<string>()
    const all = [...new Set([...fromIds, ...toIds])].sort()
    const toOnly = all.filter((id) => !fromIds.has(id) && toIds.has(id))
    const fromOnly = all.filter((id) => fromIds.has(id) && !toIds.has(id))
    const both = all.filter((id) => fromIds.has(id) && toIds.has(id))
    const details = new Map<string, Partial<Vuln>>()
    let detailFailed = false
    // Details are capped, so spend them on what this change adds and removes before what stays.
    await Promise.all(
      [...toOnly, ...fromOnly, ...both]
        .slice(0, MAX_DETAILS)
        .map(async (id) => {
          const found = await detail(fetchImpl, id).catch(() => null)
          if (found) details.set(id, found)
          else detailFailed = true
        }),
    )
    const vuln = (id: string): Vuln => ({
      id,
      aliases: [],
      ...details.get(id),
      url: `https://osv.dev/vulnerability/${id}`,
    })
    return {
      // The id sets decide the classification; a missing detail only loses the summary.
      status: detailFailed ? 'partial' : 'ok',
      fromOnly: fromOnly.map(vuln),
      both: both.map(vuln),
      toOnly: toOnly.map(vuln),
      detailed: details.size,
    }
  } catch {
    return {status: 'failed', fromOnly: [], both: [], toOnly: [], detailed: 0}
  }
}
