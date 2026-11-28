import {describe, expect, it} from 'vitest'

import {
  MAX_LATER,
  queryLater,
  queryMany,
  queryOsv,
} from '../../src/issues/osv.ts'

type Route = (url: string, body: unknown) => {status?: number; json: unknown}

function fakeFetch(route: Route): {fetch: typeof fetch; calls: string[]} {
  const calls: string[] = []
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    calls.push(url)
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    const {status = 200, json} = route(url, body)
    return new Response(JSON.stringify(json), {status})
  }) as typeof fetch
  return {fetch: impl, calls}
}

const detail = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  summary: `${id} summary`,
  aliases: [`CVE-${id}`],
  ...extra,
})

describe('queryOsv', () => {
  it('splits vulnerabilities into from only, both and to only', async () => {
    const {fetch} = fakeFetch((url, body) => {
      if (url.endsWith('/querybatch')) {
        const queries = (body as {queries: {version: string}[]}).queries
        return {
          json: {
            results: queries.map((q) =>
              q.version === '1.0.0'
                ? {vulns: [{id: 'A'}, {id: 'B'}]}
                : {vulns: [{id: 'B'}, {id: 'C'}]},
            ),
          },
        }
      }
      const id = url.split('/').pop()!
      return {
        json: detail(
          id,
          id === 'A'
            ? {database_specific: {severity: 'HIGH'}}
            : {severity: [{type: 'CVSS_V3', score: 'CVSS:3.1/AV:N'}]},
        ),
      }
    })
    const result = await queryOsv('pkg', '1.0.0', '1.1.0', fetch)
    expect(result.status).toBe('ok')
    expect(result.fromOnly.map((v) => [v.id, v.severity])).toEqual([
      ['A', 'HIGH'],
    ])
    expect(result.both.map((v) => [v.id, v.severity])).toEqual([
      ['B', 'CVSS:3.1/AV:N'],
    ])
    expect(result.toOnly.map((v) => v.id)).toEqual(['C'])
    expect(result.both[0]).toMatchObject({
      url: 'https://osv.dev/vulnerability/B',
      aliases: ['CVE-B'],
      summary: 'B summary',
    })
  })

  it('follows next_page_token', async () => {
    let page = 0
    const {fetch} = fakeFetch((url, body) => {
      if (url.endsWith('/querybatch')) {
        const queries = (body as {queries: {page_token?: string}[]}).queries
        page++
        return {
          json: {
            results: queries.map((q) =>
              q.page_token
                ? {vulns: [{id: 'P2'}]}
                : {vulns: [{id: 'P1'}], next_page_token: 'tok'},
            ),
          },
        }
      }
      return {json: detail(url.split('/').pop()!)}
    })
    const result = await queryOsv('pkg', undefined, '1.0.0', fetch)
    expect(result.toOnly.map((v) => v.id).sort()).toEqual(['P1', 'P2'])
    expect(page).toBe(2)
  })

  it('limits detail lookups to fifty', async () => {
    const ids = Array.from({length: 52}, (_, i) => `V${i}`)
    const {fetch, calls} = fakeFetch((url) =>
      url.endsWith('/querybatch')
        ? {json: {results: [{vulns: ids.map((id) => ({id}))}]}}
        : {json: detail(url.split('/').pop()!)},
    )
    const result = await queryOsv('pkg', undefined, '1.0.0', fetch)
    expect(result.toOnly).toHaveLength(52)
    expect(calls.filter((c) => c.includes('/vulns/'))).toHaveLength(50)
    expect(result.toOnly.filter((v) => v.summary === undefined)).toHaveLength(2)
    expect(result.detailed).toBe(50)
  })

  it('looks up the remaining ids too when the change resolves ten and more', async () => {
    const ids = (prefix: string, count: number) =>
      Array.from({length: count}, (_, i) => `${prefix}${i}`)
    const {fetch} = fakeFetch((url, body) => {
      if (url.endsWith('/querybatch')) {
        const queries = (body as {queries: {version: string}[]}).queries
        return {
          json: {
            results: queries.map((q) => ({
              vulns: [
                ...ids('KEPT', 10),
                ...(q.version === '1.0.0' ? ids('OLD', 10) : ids('NEW', 2)),
              ].map((id) => ({id})),
            })),
          },
        }
      }
      return {
        json: detail(url.split('/').pop()!, {
          database_specific: {severity: 'HIGH'},
        }),
      }
    })
    const result = await queryOsv('pkg', '1.0.0', '1.1.0', fetch)
    expect(result.both).toHaveLength(10)
    // What stays after the change is what a person has to decide about: it needs its severity.
    expect(result.both.every((v) => v.severity === 'HIGH')).toBe(true)
    expect(result.detailed).toBe(22)
  })

  it('spends detail lookups on introduced and resolved ids before remaining ones', async () => {
    const both = Array.from({length: 52}, (_, i) => `A${i}`)
    const {fetch, calls} = fakeFetch((url, body) => {
      if (url.endsWith('/querybatch')) {
        const queries = (body as {queries: {version: string}[]}).queries
        return {
          json: {
            results: queries.map((q) => ({
              vulns: [...both, q.version === '1.0.0' ? 'Z-old' : 'Z-new'].map(
                (id) => ({id}),
              ),
            })),
          },
        }
      }
      return {json: detail(url.split('/').pop()!)}
    })
    const result = await queryOsv('pkg', '1.0.0', '1.1.0', fetch)
    const looked = calls
      .filter((c) => c.includes('/vulns/'))
      .map((c) => c.split('/').pop())
    expect(looked).toContain('Z-new')
    expect(looked).toContain('Z-old')
    expect(result.toOnly[0]?.summary).toBe('Z-new summary')
  })

  it('fails rather than reading a short result list as no vulnerabilities', async () => {
    for (const json of [{results: []}, {}, {results: [{vulns: []}]}]) {
      const {fetch} = fakeFetch(() => ({json}))
      const result = await queryOsv('pkg', '1.0.0', '1.1.0', fetch)
      expect(result.status).toBe('failed')
    }
  })

  it('gives every request a timeout', async () => {
    const signals: (AbortSignal | null | undefined)[] = []
    const impl = (async (input: string | URL | Request, init?: RequestInit) => {
      signals.push(init?.signal)
      return String(input).endsWith('/querybatch')
        ? Response.json({results: [{vulns: [{id: 'X'}]}]})
        : Response.json(detail('X'))
    }) as typeof fetch
    await queryOsv('pkg', undefined, '1.0.0', impl)
    expect(signals).toHaveLength(2)
    for (const signal of signals) expect(signal).toBeInstanceOf(AbortSignal)
  })

  it('reports HTTP failures as failed', async () => {
    const {fetch} = fakeFetch(() => ({status: 500, json: {}}))
    expect((await queryOsv('pkg', '1.0.0', '1.1.0', fetch)).status).toBe(
      'failed',
    )
  })

  it('prefers database_specific.severity and marks failed details as partial', async () => {
    const {fetch} = fakeFetch((url) => {
      if (url.endsWith('/querybatch'))
        return {json: {results: [{vulns: [{id: 'A'}, {id: 'B'}]}]}}
      if (url.endsWith('/A'))
        return {
          json: detail('A', {
            database_specific: {severity: 'HIGH'},
            severity: [{score: 'CVSS:3.1/X'}],
          }),
        }
      return {status: 500, json: {}}
    })
    const result = await queryOsv('pkg', undefined, '1.0.0', fetch)
    expect(result.status).toBe('partial')
    expect(result.toOnly.map((v) => [v.id, v.severity])).toEqual([
      ['A', 'HIGH'],
      ['B', undefined],
    ])
  })

  it('keeps the classification when a detail request throws', async () => {
    const impl = (async (input: string | URL | Request) => {
      if (String(input).endsWith('/querybatch'))
        return Response.json({results: [{vulns: [{id: 'X'}]}]})
      throw new TypeError('network down')
    }) as typeof fetch
    const result = await queryOsv('pkg', undefined, '1.0.0', impl)
    expect(result.status).toBe('partial')
    expect(result.toOnly.map((v) => v.id)).toEqual(['X'])
  })
})

describe('queryMany', () => {
  it('looks up several packages in one batch and keeps those with a match, with their details', async () => {
    const {fetch, calls} = fakeFetch((url, body) => {
      if (url.endsWith('/querybatch')) {
        const queries = (
          body as {queries: {package: {name: string}; version: string}[]}
        ).queries
        return {
          json: {
            results: queries.map((q) =>
              q.package.name === 'clean' ? {} : {vulns: [{id: 'GHSA-1'}]},
            ),
          },
        }
      }
      return {
        json: detail(url.split('/').pop()!, {
          database_specific: {severity: 'HIGH'},
        }),
      }
    })
    const result = await queryMany(
      [
        {name: 'request', version: '2.88.2'},
        {name: 'clean', version: '1.0.0'},
        {name: '@scope/other', version: '3.0.0'},
      ],
      fetch,
    )
    expect(result.status).toBe('ok')
    expect([...result.vulns.keys()]).toEqual([
      'request@2.88.2',
      '@scope/other@3.0.0',
    ])
    expect(result.vulns.get('request@2.88.2')).toEqual([
      {
        id: 'GHSA-1',
        summary: 'GHSA-1 summary',
        severity: 'HIGH',
        aliases: ['CVE-GHSA-1'],
        url: 'https://osv.dev/vulnerability/GHSA-1',
      },
    ])
    // One batch for the three packages, one detail lookup for the id they share.
    expect(calls.filter((c) => c.endsWith('/querybatch'))).toHaveLength(1)
    expect(calls.filter((c) => c.includes('/vulns/'))).toHaveLength(1)
  })

  it('fails as a whole rather than reading a failed lookup as no vulnerabilities', async () => {
    const {fetch} = fakeFetch(() => ({status: 500, json: {}}))
    const result = await queryMany([{name: 'a', version: '1.0.0'}], fetch)
    expect(result.status).toBe('failed')
    expect(result.vulns.size).toBe(0)
  })

  it('asks nothing when there is nothing to look up', async () => {
    const {fetch, calls} = fakeFetch(() => ({json: {}}))
    expect((await queryMany([], fetch)).status).toBe('ok')
    expect(calls).toEqual([])
  })
})

describe('queryLater', () => {
  const counts: Record<string, number> = {
    '1.1.0': 3,
    '1.2.0': 1,
    '1.3.0': 0,
    '1.4.0': 0,
  }

  function batch() {
    return fakeFetch((url, body) => {
      const queries = (body as {queries: {version: string}[]}).queries
      return {
        json: {
          results: queries.map((q) => ({
            vulns: Array.from({length: counts[q.version] ?? 2}, (_, i) => ({
              id: `V${i}`,
            })),
          })),
        },
      }
    })
  }

  it('counts matches per later version and finds the lowest clean one', async () => {
    const {fetch, calls} = batch()
    const result = await queryLater(
      'pkg',
      ['1.1.0', '1.2.0', '1.3.0', '1.4.0'],
      fetch,
    )
    expect(result).toEqual({
      status: 'ok',
      checked: [
        {version: '1.1.0', count: 3},
        {version: '1.2.0', count: 1},
        {version: '1.3.0', count: 0},
        {version: '1.4.0', count: 0},
      ],
      total: 4,
      clean: '1.3.0',
    })
    expect(calls).toHaveLength(1)
  })

  it('looks up at most MAX_LATER versions and keeps the total', async () => {
    const {fetch} = batch()
    const later = Array.from({length: MAX_LATER + 5}, (_, i) => `1.${i + 10}.0`)
    const result = await queryLater('pkg', later, fetch)
    expect(result.checked).toHaveLength(MAX_LATER)
    expect(result.total).toBe(MAX_LATER + 5)
    expect(result.clean).toBeUndefined()
  })

  it('fails on malformed results and on paging that does not end', async () => {
    for (const results of [
      [false, {}],
      [{vulns: 'x'}, {}],
      [{vulns: [{}]}, {}],
      [{next_page_token: 5}, {}],
    ]) {
      const {fetch} = fakeFetch(() => ({json: {results}}))
      expect((await queryLater('pkg', ['1.1.0', '1.2.0'], fetch)).status).toBe(
        'failed',
      )
    }
    const repeat = fakeFetch(() => ({
      json: {results: [{vulns: [{id: 'A'}], next_page_token: 'same'}]},
    }))
    expect((await queryLater('pkg', ['1.1.0'], repeat.fetch)).status).toBe(
      'failed',
    )
    expect(repeat.calls.length).toBeLessThanOrEqual(2)
    let page = 0
    const endless = fakeFetch(() => ({
      json: {results: [{next_page_token: `p${++page}`}]},
    }))
    expect((await queryLater('pkg', ['1.1.0'], endless.fetch)).status).toBe(
      'failed',
    )
    expect(endless.calls.length).toBeLessThanOrEqual(11)
  })

  it('reads an empty result object as no match', async () => {
    const {fetch} = fakeFetch(() => ({
      json: {results: [{}, {vulns: [{id: 'A'}]}]},
    }))
    expect((await queryLater('pkg', ['1.1.0', '1.2.0'], fetch)).clean).toBe(
      '1.1.0',
    )
  })

  it('fails as a whole instead of reporting unchecked versions as clean', async () => {
    const {fetch} = fakeFetch(() => ({json: {results: [{vulns: []}]}}))
    expect(await queryLater('pkg', ['1.1.0', '1.2.0'], fetch)).toEqual({
      status: 'failed',
      checked: [],
      total: 2,
    })
  })
})
