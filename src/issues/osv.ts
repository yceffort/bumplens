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
}

const OSV_API = 'https://api.osv.dev/v1'
const MAX_DETAILS = 10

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
  })
  if (!response.ok) throw new Error(`OSV ${url} responded ${response.status}`)
  return response.json()
}

async function idsFor(
  fetchImpl: typeof fetch,
  name: string,
  versions: string[],
): Promise<Set<string>[]> {
  const ids = versions.map(() => new Set<string>())
  let pending: {index: number; query: Query}[] = versions.map(
    (version, index) => ({
      index,
      query: {package: {ecosystem: 'npm', name}, version},
    }),
  )
  while (pending.length > 0) {
    const data = (await post(fetchImpl, `${OSV_API}/querybatch`, {
      queries: pending.map((p) => p.query),
    })) as {
      results: {vulns?: {id: string}[]; next_page_token?: string}[]
    }
    const next: typeof pending = []
    data.results.forEach((result, i) => {
      const item = pending[i]!
      for (const vuln of result.vulns ?? []) ids[item.index]!.add(vuln.id)
      if (result.next_page_token)
        next.push({
          index: item.index,
          query: {...item.query, page_token: result.next_page_token},
        })
    })
    pending = next
  }
  return ids
}

async function detail(
  fetchImpl: typeof fetch,
  id: string,
): Promise<Partial<Vuln> | null> {
  const response = await fetchImpl(`${OSV_API}/vulns/${encodeURIComponent(id)}`)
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
    const details = new Map<string, Partial<Vuln>>()
    let detailFailed = false
    await Promise.all(
      all.slice(0, MAX_DETAILS).map(async (id) => {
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
      fromOnly: all.filter((id) => fromIds.has(id) && !toIds.has(id)).map(vuln),
      both: all.filter((id) => fromIds.has(id) && toIds.has(id)).map(vuln),
      toOnly: all.filter((id) => !fromIds.has(id) && toIds.has(id)).map(vuln),
    }
  } catch {
    return {status: 'failed', fromOnly: [], both: [], toOnly: []}
  }
}
