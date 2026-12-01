import semver from 'semver'

import type {EvidenceStatus} from '../types.ts'

export interface Release {
  version: string
  tag: string
  url: string
  publishedAt?: string
  body: string
  /** The body was longer than `RELEASE_BODY_CHARS` and was cut. */
  truncated?: boolean
}

export interface IssueRef {
  number: number
  title: string
  state: string
  labels: string[]
  comments: number
  url: string
  body: string
}

export interface UpstreamResult {
  status: EvidenceStatus
  /** Release notes inside the bump range: (from, to] for upgrades, (to, from] for downgrades. */
  range: Release[]
  /** Stable releases after `to` in the same major. */
  later: Release[]
  /**
   * Issues that mention `to`, opened since it was published and not marked as a request, docs or a
   * question; candidates, not confirmed defects.
   */
  issues: IssueRef[]
  issuesStatus: EvidenceStatus
  repo?: string
}

const GITHUB_API = 'https://api.github.com'
const RELEASE_PAGES = 3
const MAX_ISSUES = 10
/** Asked for per search: more than are kept, since requests, docs and questions are left out. */
const ISSUE_SEARCH = 30
/** Labels that say an issue is not a defect report: `enhancement`, `type: documentation`, `question`. */
const NOT_A_REPORT_LABEL =
  /\b(enhancement|feature|documentation|docs?|question|discussion|proposal)\b/i
/** Titles written as one: `Feature request: …`, `docs: …`. The colon keeps `feature flags crash` a report. */
const NOT_A_REPORT_TITLE =
  /^\s*\[?(feature request|feat(ure)?|docs?|documentation|question|proposal|rfc)\]?\s*:/i
const ISSUE_BODY_CHARS = 500
const RELEASE_BODY_CHARS = 8000

export function parseGithubRepo(
  repository: string | undefined,
): {owner: string; repo: string} | null {
  if (!repository) return null
  const value = repository.trim()
  const short =
    /^git@github\.com:([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(value) ??
    /^github:([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(value) ??
    /^([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(value)
  if (short) return {owner: short[1]!, repo: short[2]!}
  let url: URL
  try {
    url = new URL(value.replace(/^git\+/, ''))
  } catch {
    return null
  }
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com')
    return null
  const [owner, repo] = url.pathname.replace(/^\/+/, '').split('/')
  if (!owner || !repo) return null
  return {owner, repo: repo.replace(/\.git$/, '')}
}

interface RawRelease {
  tag_name: string
  html_url: string
  published_at?: string | null
  body?: string | null
  draft?: boolean
}

interface ReleaseList {
  releases: RawRelease[]
  /** The page limit cut the list: later releases may be missing. */
  truncated: boolean
}

const releaseCache = new Map<string, Promise<ReleaseList>>()

export function clearReleaseCache(): void {
  releaseCache.clear()
}

async function getJson(
  fetchImpl: typeof fetch,
  url: string,
  token?: string,
): Promise<unknown> {
  const response = await fetchImpl(url, {
    headers: {
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(token ? {authorization: `Bearer ${token}`} : {}),
    },
  })
  if (!response.ok) throw new Error(`GitHub responded ${response.status}`)
  return response.json()
}

function loadReleases(
  fetchImpl: typeof fetch,
  repo: string,
  token?: string,
): Promise<ReleaseList> {
  let cached = releaseCache.get(repo)
  if (!cached) {
    cached = (async () => {
      const all: RawRelease[] = []
      let truncated = false
      for (let page = 1; page <= RELEASE_PAGES; page++) {
        const batch = (await getJson(
          fetchImpl,
          `${GITHUB_API}/repos/${repo}/releases?per_page=100&page=${page}`,
          token,
        )) as RawRelease[]
        all.push(...batch)
        if (batch.length < 100) break
        if (page === RELEASE_PAGES) truncated = true
      }
      return {releases: all, truncated}
    })()
    releaseCache.set(repo, cached)
    cached.catch(() => releaseCache.delete(repo))
  }
  return cached
}

/**
 * Maps a tag (`v1.2.3`, `1.2.3`, `name@1.2.3`, `name-v1.2.3`, `name-1.2.3`) to a published version
 * of `name`, or null. A monorepo may leave the scope out of the tag: `pkg-v1.2.3` (release-please)
 * or `pkg@1.2.3` (the Vite repositories) for `@scope/pkg`.
 */
function tagVersion(
  tag: string,
  name: string,
  versions: Set<string>,
): string | null {
  const unscoped = name.replace(/^@[^/]+\//, '')
  const prefix =
    [`${name}@`, `${name}-`, `${unscoped}@`, `${unscoped}-`].find((p) =>
      tag.startsWith(p),
    ) ?? ''
  const candidate = tag.slice(prefix.length).replace(/^v/, '')
  return versions.has(candidate) ? candidate : null
}

export async function fetchUpstream(opts: {
  repository?: string
  name: string
  from?: string
  to?: string
  versions: string[]
  /** When `to` was published: an issue opened before that is not about it. */
  publishedAt?: string
  token?: string
  fetchImpl?: typeof fetch
}): Promise<UpstreamResult> {
  const parsed = parseGithubRepo(opts.repository)
  const empty: UpstreamResult = {
    status: 'disabled',
    range: [],
    later: [],
    issues: [],
    issuesStatus: 'disabled',
  }
  if (!parsed || !opts.to) return empty
  const fetchImpl = opts.fetchImpl ?? fetch
  const repo = `${parsed.owner}/${parsed.repo}`
  const result: UpstreamResult = {...empty, repo}

  try {
    const known = new Set(opts.versions)
    const includePre = Boolean(
      (opts.from && semver.prerelease(opts.from)) || semver.prerelease(opts.to),
    )
    const releases: Release[] = []
    const list = await loadReleases(fetchImpl, repo, opts.token)
    for (const raw of list.releases) {
      // Drafts are visible to tokens with write access but were never published.
      if (raw.draft) continue
      const version = tagVersion(raw.tag_name, opts.name, known)
      if (!version || (!includePre && semver.prerelease(version))) continue
      releases.push({
        version,
        tag: raw.tag_name,
        url: raw.html_url,
        ...(raw.published_at ? {publishedAt: raw.published_at} : {}),
        body: (raw.body ?? '').slice(0, RELEASE_BODY_CHARS),
        ...((raw.body ?? '').length > RELEASE_BODY_CHARS
          ? {truncated: true}
          : {}),
      })
    }
    releases.sort((a, b) => semver.compare(a.version, b.version))
    const {from, to} = opts
    const [low, high] = from && semver.gt(from, to) ? [to, from] : [from, to]
    const inRange = (v: string) =>
      low !== undefined && semver.gt(v, low) && semver.lte(v, high)
    result.range = releases.filter((r) => inRange(r.version))
    result.later = releases.filter(
      (r) =>
        semver.gt(r.version, to) &&
        semver.major(r.version) === semver.major(to) &&
        !semver.prerelease(r.version),
    )
    // With a release for every published version in the range, nothing in it is missing, whatever
    // the page limit cut from the list and however far back the list goes.
    const read = new Set(result.range.map((r) => r.version))
    const published = opts.versions.filter(
      (v) =>
        semver.valid(v) && inRange(v) && (includePre || !semver.prerelease(v)),
    )
    const complete = published.every((v) => read.has(v))
    // The version below the range is not in it: a release at or below it shows the list reaches that far.
    const reached = !low || releases.some((r) => semver.lte(r.version, low))
    const top = releases.some((r) => r.version === high)
    result.status =
      top && (complete || (reached && !list.truncated)) ? 'ok' : 'partial'
  } catch {
    result.status = 'failed'
  }

  try {
    const query = new URLSearchParams({
      q: `repo:${repo} is:issue "${opts.to}"${opts.publishedAt ? ` created:>=${opts.publishedAt.slice(0, 10)}` : ''}`,
      per_page: String(ISSUE_SEARCH),
    })
    const data = (await getJson(
      fetchImpl,
      `${GITHUB_API}/search/issues?${query}`,
      opts.token,
    )) as {
      incomplete_results?: boolean
      items?: {
        number: number
        title: string
        state: string
        labels?: ({name?: string} | string)[]
        comments?: number
        html_url: string
        body?: string | null
      }[]
    }
    result.issues = (data.items ?? [])
      .map((item) => ({
        number: item.number,
        title: item.title,
        state: item.state,
        labels: (item.labels ?? [])
          .map((l) => (typeof l === 'string' ? l : (l.name ?? '')))
          .filter(Boolean),
        comments: item.comments ?? 0,
        url: item.html_url,
        body: (item.body ?? '').slice(0, ISSUE_BODY_CHARS),
      }))
      .filter(
        (issue) =>
          !NOT_A_REPORT_TITLE.test(issue.title) &&
          !issue.labels.some((label) => NOT_A_REPORT_LABEL.test(label)),
      )
      .slice(0, MAX_ISSUES)
    result.issuesStatus = data.incomplete_results ? 'partial' : 'ok'
  } catch {
    result.issuesStatus = 'failed'
  }
  return result
}
