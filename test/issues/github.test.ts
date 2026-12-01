import {describe, expect, it} from 'vitest'

import {
  clearReleaseCache,
  fetchUpstream,
  parseGithubRepo,
} from '../../src/issues/github.ts'

function fakeFetch(routes: {
  releases?: unknown[]
  searchStatus?: number
  search?: unknown
}) {
  const calls: string[] = []
  const impl = (async (input: string | URL | Request) => {
    const url = String(input)
    calls.push(url)
    if (url.includes('/releases')) {
      const page = Number(new URL(url).searchParams.get('page') ?? '1')
      return Response.json(page === 1 ? (routes.releases ?? []) : [])
    }
    if (url.includes('/search/issues')) {
      return new Response(
        JSON.stringify(routes.search ?? {items: [], incomplete_results: false}),
        {
          status: routes.searchStatus ?? 200,
        },
      )
    }
    return new Response('{}', {status: 404})
  }) as typeof fetch
  return {fetch: impl, calls}
}

const release = (tag: string, body = `notes ${tag}`) => ({
  tag_name: tag,
  html_url: `https://github.com/o/r/releases/tag/${tag}`,
  published_at: '2026-01-01T00:00:00Z',
  body,
})

const versions = ['1.0.0', '1.1.0', '1.2.0-beta.1', '1.2.0', '2.0.0']

describe('parseGithubRepo', () => {
  it.each([
    ['git+https://github.com/axios/axios.git', 'axios/axios'],
    ['https://github.com/axios/axios', 'axios/axios'],
    ['github:axios/axios', 'axios/axios'],
    ['axios/axios', 'axios/axios'],
    ['axios/axios.git', 'axios/axios'],
    ['git@github.com:axios/axios.git', 'axios/axios'],
    ['git+ssh://git@github.com/babel/babel.git#main', 'babel/babel'],
  ])('%s', (input, expected) => {
    const parsed = parseGithubRepo(input)
    expect(parsed && `${parsed.owner}/${parsed.repo}`).toBe(expected)
  })

  it('ignores other hosts', () => {
    expect(parseGithubRepo('https://notgithub.com/o/r')).toBeNull()
    expect(
      parseGithubRepo('https://mirror.example.com/mirrors/github.com/o/r'),
    ).toBeNull()
    expect(parseGithubRepo('https://gitlab.com/a/b')).toBeNull()
    expect(parseGithubRepo(undefined)).toBeNull()
  })
})

describe('fetchUpstream', () => {
  const releases = [
    'v2.0.0',
    'v1.2.0',
    'v1.2.0-beta.1',
    'v1.1.0',
    'other@1.1.0',
    'v1.0.0',
  ].map((t) => release(t))

  it('splits releases into the bump range and later fixes', async () => {
    clearReleaseCache()
    const {fetch} = fakeFetch({releases})
    const result = await fetchUpstream({
      repository: 'github:o/r',
      name: 'pkg',
      from: '1.0.0',
      to: '1.1.0',
      versions,
      fetchImpl: fetch,
    })
    expect(result.status).toBe('ok')
    expect(result.range.map((r) => r.version)).toEqual(['1.1.0'])
    expect(result.later.map((r) => r.version)).toEqual(['1.2.0'])
    expect(result.repo).toBe('o/r')
  })

  it('uses (to, from] for downgrades and marks missing releases as partial', async () => {
    clearReleaseCache()
    const {fetch} = fakeFetch({
      releases: releases.filter((r) => r.tag_name !== 'v1.0.0'),
    })
    const down = await fetchUpstream({
      repository: 'o/r',
      name: 'pkg',
      from: '1.2.0',
      to: '1.1.0',
      versions,
      fetchImpl: fetch,
    })
    expect(down.range.map((r) => r.version)).toEqual(['1.2.0'])
    // 1.1.0 is in the range without a release, and no release at or below 1.0.0 is listed.
    clearReleaseCache()
    const missing = await fetchUpstream({
      repository: 'o/r',
      name: 'pkg',
      from: '1.0.0',
      to: '1.2.0',
      versions,
      fetchImpl: fakeFetch({releases: [release('v1.2.0')]}).fetch,
    })
    expect(missing.range.map((r) => r.version)).toEqual(['1.2.0'])
    expect(missing.status).toBe('partial')
  })

  it('needs no release at or below the range when every version in it has one', async () => {
    clearReleaseCache()
    const result = await fetchUpstream({
      repository: 'o/r',
      name: 'pkg',
      from: '1.0.0',
      to: '1.2.0',
      versions,
      fetchImpl: fakeFetch({
        releases: [release('v1.2.0'), release('v1.1.0')],
      }).fetch,
    })
    expect(result.range.map((r) => r.version)).toEqual(['1.1.0', '1.2.0'])
    expect(result.status).toBe('ok')
  })

  it('needs no release of the version below the range when an older one is listed', async () => {
    const run = (tags: string[], from: string, to: string) => {
      clearReleaseCache()
      return fetchUpstream({
        repository: 'o/r',
        name: 'pkg',
        from,
        to,
        versions,
        fetchImpl: fakeFetch({releases: tags.map((t) => release(t))}).fetch,
      })
    }
    // 1.1.0 and 1.2.0 were tagged without a release. The list is whole and goes back to 1.0.0, so
    // nothing in (1.1.0, 2.0.0] is missing from it.
    const up = await run(['v2.0.0', 'v1.0.0'], '1.1.0', '2.0.0')
    expect(up.range.map((r) => r.version)).toEqual(['2.0.0'])
    expect(up.status).toBe('ok')
    const down = await run(['v2.0.0', 'v1.0.0'], '2.0.0', '1.1.0')
    expect(down.range.map((r) => r.version)).toEqual(['2.0.0'])
    expect(down.status).toBe('ok')
    // The top of the range is in it, so its release is needed.
    expect((await run(['v1.1.0', 'v1.0.0'], '1.0.0', '1.2.0')).status).toBe(
      'partial',
    )
    expect((await run(['v1.1.0', 'v1.0.0'], '1.2.0', '1.0.0')).status).toBe(
      'partial',
    )
  })

  it('matches monorepo tags of this package only', async () => {
    clearReleaseCache()
    const {fetch} = fakeFetch({
      releases: [
        release('@scope/pkg@1.1.0'),
        release('@scope/other@1.1.0', 'other'),
        release('@scope/pkg@1.0.0'),
      ],
    })
    const result = await fetchUpstream({
      repository: 'o/r',
      name: '@scope/pkg',
      from: '1.0.0',
      to: '1.1.0',
      versions,
      fetchImpl: fetch,
    })
    expect(result.range.map((r) => [r.version, r.body])).toEqual([
      ['1.1.0', 'notes @scope/pkg@1.1.0'],
    ])
  })

  it.each([
    ['pkg', 'pkg-v'],
    ['pkg', 'pkg-'],
    ['@scope/pkg', '@scope/pkg-v'],
    // release-please leaves the scope out of the tag, and so do the Vite repositories.
    ['@scope/pkg', 'pkg-v'],
    ['@scope/pkg', 'pkg@'],
  ])('reads the releases of %s tagged %s<version>', async (name, prefix) => {
    clearReleaseCache()
    const {fetch} = fakeFetch({
      releases: [
        release(`${prefix}1.1.0`),
        release('pkg-cli-v1.1.0', 'other'),
        release(`${prefix}1.0.0`),
      ],
    })
    const result = await fetchUpstream({
      repository: 'o/r',
      name,
      from: '1.0.0',
      to: '1.1.0',
      versions,
      fetchImpl: fetch,
    })
    expect(result.status).toBe('ok')
    expect(result.range.map((r) => [r.version, r.body])).toEqual([
      ['1.1.0', `notes ${prefix}1.1.0`],
    ])
  })

  it('keeps releases when issue search is rate limited', async () => {
    clearReleaseCache()
    const {fetch} = fakeFetch({releases, searchStatus: 403})
    const result = await fetchUpstream({
      repository: 'o/r',
      name: 'pkg',
      from: '1.0.0',
      to: '1.1.0',
      versions,
      fetchImpl: fetch,
    })
    expect(result.issuesStatus).toBe('failed')
    expect(result.range).toHaveLength(1)
  })

  it('reads issue candidates and flags incomplete results', async () => {
    clearReleaseCache()
    const {fetch, calls} = fakeFetch({
      releases,
      search: {
        incomplete_results: true,
        items: [
          {
            number: 7,
            title: 'broken in 1.1.0',
            state: 'open',
            labels: [{name: 'bug'}],
            comments: 3,
            html_url: 'https://github.com/o/r/issues/7',
            body: 'x'.repeat(900),
          },
        ],
      },
    })
    const result = await fetchUpstream({
      repository: 'o/r',
      name: 'pkg',
      from: '1.0.0',
      to: '1.1.0',
      versions,
      fetchImpl: fetch,
    })
    expect(result.issuesStatus).toBe('partial')
    expect(result.issues[0]).toMatchObject({
      number: 7,
      labels: ['bug'],
      comments: 3,
    })
    expect(result.issues[0]?.body).toHaveLength(500)
    const search = new URL(calls.find((c) => c.includes('/search/issues'))!)
    expect(search.searchParams.get('q')).toBe('repo:o/r is:issue "1.1.0"')
  })

  it('asks only for issues opened since the target was published, and leaves out requests, docs and questions', async () => {
    clearReleaseCache()
    const issue = (number: number, title: string, labels: string[] = []) => ({
      number,
      title,
      state: 'open',
      labels: labels.map((name) => ({name})),
      comments: 0,
      html_url: `https://github.com/o/r/issues/${number}`,
      body: '',
    })
    const {fetch, calls} = fakeFetch({
      releases,
      search: {
        incomplete_results: false,
        items: [
          issue(1, 'crash on start in 1.1.0', ['bug']),
          issue(2, 'Support streaming', ['enhancement']),
          issue(3, 'Feature request: a partial() that keeps keys'),
          issue(4, 'docs: broken logo in the README'),
          issue(5, 'How do I configure the retry?', ['question']),
          issue(6, 'Typo in guide', ['type: documentation']),
          // A report that happens to start with one of those words is still a report.
          issue(7, 'feature flags crash after upgrading to 1.1.0'),
          issue(8, 'regression: wrong header in 1.1.0', [
            'kind/bug',
            'needs triage',
          ]),
        ],
      },
    })
    const result = await fetchUpstream({
      repository: 'o/r',
      name: 'pkg',
      from: '1.0.0',
      to: '1.1.0',
      versions,
      publishedAt: '2026-11-10T08:30:00.000Z',
      fetchImpl: fetch,
    })
    expect(result.issues.map((i) => i.number)).toEqual([1, 7, 8])
    const search = new URL(calls.find((c) => c.includes('/search/issues'))!)
    expect(search.searchParams.get('q')).toBe(
      'repo:o/r is:issue "1.1.0" created:>=2026-11-10',
    )
    // More than it keeps is asked for, so what is left out does not empty the list.
    expect(Number(search.searchParams.get('per_page'))).toBeGreaterThan(10)
  })

  it('fetches releases for a repository once', async () => {
    clearReleaseCache()
    const {fetch, calls} = fakeFetch({releases})
    await fetchUpstream({
      repository: 'o/r',
      name: 'pkg',
      from: '1.0.0',
      to: '1.1.0',
      versions,
      fetchImpl: fetch,
    })
    await fetchUpstream({
      repository: 'o/r',
      name: 'pkg',
      from: '1.1.0',
      to: '1.2.0',
      versions,
      fetchImpl: fetch,
    })
    expect(
      calls.filter((c) => c.includes('/releases') && c.includes('page=1')),
    ).toHaveLength(1)
  })

  it('is disabled without a GitHub repository', async () => {
    const result = await fetchUpstream({name: 'pkg', to: '1.0.0', versions})
    expect(result.status).toBe('disabled')
  })

  it('reads up to three pages of releases', async () => {
    clearReleaseCache()
    const pages: number[] = []
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/releases')) {
        const page = Number(url.searchParams.get('page'))
        pages.push(page)
        const tags = Array.from({length: 100}, (_, i) => `v0.${page}.${i}`)
        if (page === 3) tags[0] = 'v1.2.0'
        return Response.json(tags.map((t) => release(t)))
      }
      return Response.json({items: [], incomplete_results: false})
    }) as typeof fetch
    const result = await fetchUpstream({
      repository: 'o/r',
      name: 'pkg',
      from: '1.0.0',
      to: '1.2.0',
      versions: [...versions],
      fetchImpl,
    })
    expect(pages).toEqual([1, 2, 3])
    // 1.1.0 has no release here, and the pages not read may be what holds it.
    expect(result.status).toBe('partial')
    expect(result.range.map((r) => r.version)).toEqual(['1.2.0'])
  })

  it('calls a cut list ok when every published version in the range has its release', async () => {
    clearReleaseCache()
    const tags = Array.from({length: 300}, (_, i) => `v0.0.${i}`)
    // 1.2.0-beta.1 is published too, and a stable range does not ask for its release.
    tags.splice(0, 2, 'v1.2.0', 'v1.1.0')
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = new URL(String(input))
      if (!url.pathname.endsWith('/releases'))
        return Response.json({items: [], incomplete_results: false})
      const page = Number(url.searchParams.get('page'))
      return Response.json(
        tags.slice((page - 1) * 100, page * 100).map((t) => release(t)),
      )
    }) as typeof fetch
    const result = await fetchUpstream({
      repository: 'o/r',
      name: 'pkg',
      from: '1.0.0',
      to: '1.2.0',
      versions: [...versions],
      fetchImpl,
    })
    expect(result.range.map((r) => r.version)).toEqual(['1.1.0', '1.2.0'])
    expect(result.status).toBe('ok')
  })

  it('ignores draft releases', async () => {
    clearReleaseCache()
    const {fetch} = fakeFetch({
      releases: [{...release('v1.1.0'), draft: true}, release('v1.0.0')],
    })
    const result = await fetchUpstream({
      repository: 'o/r',
      name: 'pkg',
      from: '1.0.0',
      to: '1.1.0',
      versions,
      fetchImpl: fetch,
    })
    expect(result.range).toEqual([])
    expect(result.status).toBe('partial')
  })
})
