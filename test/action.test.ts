import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {createServer, type Server} from 'node:http'
import type {AddressInfo} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest'

import {codeUrlFor, runAction} from '../src/action.ts'
import {runOk} from '../src/exec.ts'
import {MARKER} from '../src/report.ts'
import {
  fakeNpm,
  fixturePath,
  gitRepo,
  packFixtures,
  quietFetch,
} from './helpers.ts'

interface Call {
  method: string
  url: string
  body?: {body: string}
}

let server: Server
let api = ''
let calls: Call[] = []
let comments: {id: number; body: string; user: {type: string}}[] = []
let headSha = ''
let moveHeadOnComments = false
let repo = ''
let base = ''
let npm: ReturnType<typeof fakeNpm>

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const url = req.url ?? ''
      calls.push({
        method: req.method ?? '',
        url,
        ...(raw ? {body: JSON.parse(raw)} : {}),
      })
      res.setHeader('content-type', 'application/json')
      if (url.startsWith('/repos/o/r/pulls/7'))
        return res.end(JSON.stringify({head: {sha: headSha}}))
      if (url.startsWith('/repos/o/r/issues/7/comments?')) {
        if (moveHeadOnComments) headSha = 'f'.repeat(40)
        const page = Number(new URL(url, 'http://x').searchParams.get('page'))
        return res.end(
          JSON.stringify(comments.slice((page - 1) * 100, page * 100)),
        )
      }
      res.end('{}')
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  const tarballs = await packFixtures({
    'fixture-api@1.0.0': fixturePath('api/v1'),
    'fixture-api@2.0.0': fixturePath('api/v2'),
  })
  npm = fakeNpm({'fixture-api': {tarballs, versions: ['1.0.0', '2.0.0']}})
  const lock = (v: string) =>
    JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': {dependencies: {'fixture-api': '^1'}},
        'node_modules/fixture-api': {version: v},
      },
    })
  repo = await gitRepo({
    'package-lock.json': lock('1.0.0'),
    'src/use.ts': "import {hello} from 'fixture-api'\nhello()\n",
  })
  base = (await runOk('git', ['rev-parse', 'HEAD'], {cwd: repo})).trim()
  writeFileSync(join(repo, 'package-lock.json'), lock('2.0.0'))
  await runOk('git', ['commit', '-qam', 'bump'], {cwd: repo})
  headSha = (await runOk('git', ['rev-parse', 'HEAD'], {cwd: repo})).trim()
})

afterAll(() => new Promise<void>((r) => server.close(() => r())))

beforeEach(() => {
  calls = []
  comments = []
  moveHeadOnComments = false
})

function env(
  overrides: {fork?: boolean; eventHead?: string} = {},
): NodeJS.ProcessEnv {
  const dir = mkdtempSync(join(tmpdir(), 'bumplens-action-'))
  const event = {
    pull_request: {
      number: 7,
      base: {sha: base, repo: {full_name: 'o/r'}},
      head: {
        sha: overrides.eventHead ?? headSha,
        repo: {full_name: overrides.fork ? 'fork/r' : 'o/r'},
      },
    },
  }
  writeFileSync(join(dir, 'event.json'), JSON.stringify(event))
  writeFileSync(join(dir, 'output'), '')
  return {
    GITHUB_EVENT_PATH: join(dir, 'event.json'),
    GITHUB_OUTPUT: join(dir, 'output'),
    GITHUB_STEP_SUMMARY: join(dir, 'summary'),
    GITHUB_API_URL: api,
    GITHUB_REPOSITORY: 'o/r',
    GITHUB_SERVER_URL: 'https://github.example.com',
    GITHUB_WORKSPACE: repo,
    RUNNER_TEMP: dir,
    'INPUT_GITHUB-TOKEN': 'ghes-token',
    'INPUT_UPSTREAM-GITHUB': 'false',
    INPUT_LANGUAGE: 'en',
  }
}

const deps = (e: NodeJS.ProcessEnv) => ({
  env: e,
  npm,
  fetchImpl: (async (input: string | URL | Request, init?: RequestInit) =>
    String(input).startsWith(api)
      ? fetch(input, init)
      : quietFetch()(input, init)) as typeof fetch,
  log: () => {},
})

describe('runAction', () => {
  it('posts a new comment and writes the report path', async () => {
    const e = env()
    expect(await runAction(deps(e))).toBe(0)
    const post = calls.find((c) => c.method === 'POST')
    expect(post?.url).toBe('/repos/o/r/issues/7/comments')
    expect(post?.body?.body.startsWith(MARKER)).toBe(true)
    const output = readFileSync(e.GITHUB_OUTPUT!, 'utf8')
    expect(output).toMatch(
      /^report-path=.*bumplens-report\.json\nverdict=unknown\n$/,
    )
    expect(readFileSync(e.GITHUB_STEP_SUMMARY!, 'utf8')).toContain(
      'bumplens dependency change analysis',
    )
    expect(post?.body?.body).toContain(
      `[\`src/use.ts:1\`](https://github.example.com/o/r/blob/${headSha}/src/use.ts#L1)`,
    )
  })

  it('builds code links under the working directory of the analyzed commit', () => {
    const base = {
      serverUrl: 'https://ghe.example.com/',
      repo: 'o/r',
      sha: 'abc',
      workspace: '/w',
    }
    expect(codeUrlFor({...base, cwd: '/w'})).toBe(
      'https://ghe.example.com/o/r/blob/abc/',
    )
    expect(codeUrlFor({...base, cwd: '/w/apps/my web'})).toBe(
      'https://ghe.example.com/o/r/blob/abc/apps/my%20web/',
    )
    expect(codeUrlFor({...base, cwd: '/w/a (old)'})).toBe(
      'https://ghe.example.com/o/r/blob/abc/a%20%28old%29/',
    )
    expect(codeUrlFor({...base, cwd: '/elsewhere'})).toBeUndefined()
    expect(
      codeUrlFor({...base, serverUrl: 'javascript:alert(1)', cwd: '/w'}),
    ).toBeUndefined()
  })

  it('writes each run to its own report path', async () => {
    const e = env()
    await runAction(deps(e))
    await runAction(deps(e))
    const paths = readFileSync(e.GITHUB_OUTPUT!, 'utf8')
      .trim()
      .split('\n')
      .filter((line) => line.startsWith('report-path='))
    expect(paths).toHaveLength(2)
    expect(paths[0]).not.toBe(paths[1])
  })

  it('updates its own comment, ignoring a human comment with the marker, across pages', async () => {
    comments = [
      {id: 1, body: `${MARKER}\ncopied by a person`, user: {type: 'User'}},
      ...Array.from({length: 99}, (_, i) => ({
        id: 100 + i,
        body: 'chatter',
        user: {type: 'User'},
      })),
      {id: 500, body: `${MARKER}\nold`, user: {type: 'Bot'}},
    ]
    await runAction(deps(env()))
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
    expect(calls.find((c) => c.method === 'PATCH')?.url).toBe(
      '/repos/o/r/issues/comments/500',
    )
  })

  it('does not post when the pull request head moved', async () => {
    await runAction(deps(env({eventHead: 'f'.repeat(40)})))
    expect(calls.some((c) => c.method === 'POST' || c.method === 'PATCH')).toBe(
      false,
    )
  })

  it('does not post when the head moves while comments are read', async () => {
    const original = headSha
    moveHeadOnComments = true
    try {
      await runAction(deps(env({eventHead: original})))
      expect(
        calls.some((c) => c.method === 'POST' || c.method === 'PATCH'),
      ).toBe(false)
    } finally {
      headSha = original
    }
  })

  it('skips pull requests from forks', async () => {
    await runAction(deps(env({fork: true})))
    expect(calls).toHaveLength(0)
  })

  it('rejects a max-llm-packages input that is not a whole number before analyzing anything', async () => {
    for (const value of ['-1', 'two', '1.5']) {
      await expect(
        runAction(deps({...env(), 'INPUT_MAX-LLM-PACKAGES': value})),
      ).rejects.toThrow('max-llm-packages must be a whole number')
    }
    expect(calls).toHaveLength(0)
    // A whole number, zero included, is taken.
    await runAction(deps({...env(), 'INPUT_MAX-LLM-PACKAGES': '0'}))
    expect(calls.length).toBeGreaterThan(0)
  })

  it('asks the endpoint for llm-max-tokens output tokens, and rejects a value that is not a whole number', async () => {
    for (const value of ['-1', 'many', '1.5']) {
      await expect(
        runAction(deps({...env(), 'INPUT_LLM-MAX-TOKENS': value})),
      ).rejects.toThrow('llm-max-tokens must be a whole number')
    }
    expect(calls).toHaveLength(0)
    await runAction(
      deps({
        ...env(),
        'INPUT_LLM-BASE-URL': `${api}/v1`,
        'INPUT_LLM-MODEL': 'm',
        'INPUT_LLM-MAX-TOKENS': '1234',
      }),
    )
    const asked = calls.find((call) => call.url === '/v1/chat/completions')
    expect(asked?.body).toMatchObject({max_tokens: 1234})
  })

  it('fails the step on the verdict fail-on names, after the comment is written', async () => {
    // The fixture bump matches no rule, so the verdict is the LLM's; without one it is unknown.
    const run = async (failOn: string, llm?: 'risky' | 'review') => {
      calls = []
      const e: NodeJS.ProcessEnv = {
        ...env(),
        'INPUT_FAIL-ON': failOn,
        ...(llm
          ? {
              'INPUT_LLM-COMMAND': `cat >/dev/null; echo '${JSON.stringify({verdict: llm, headline: 'h', changes: [], checks: [], knownIssues: [], impact: [], recommendation: 'r'})}'`,
            }
          : {}),
      }
      const code = await runAction(deps(e))
      return [
        code,
        readFileSync(e.GITHUB_OUTPUT!, 'utf8').match(/verdict=(\w+)/)?.[1],
        calls.some((c) => c.method === 'POST'),
      ]
    }
    // Without fail-on the step never fails, whatever the verdict.
    expect(await run('', 'risky')).toEqual([0, 'risky', true])
    expect(await run('risky', 'risky')).toEqual([1, 'risky', true])
    expect(await run('risky', 'review')).toEqual([0, 'review', true])
    // review fails on risky too.
    expect(await run('review', 'review')).toEqual([1, 'review', true])
    expect(await run('review', 'risky')).toEqual([1, 'risky', true])
    // No verdict is not a failing verdict.
    expect(await run('review')).toEqual([0, 'unknown', true])
    await expect(run('unknown')).rejects.toThrow(
      'fail-on must be risky or review',
    )
  })

  it('comments when only unsupported sources changed', async () => {
    const lock = (ref: string) =>
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': {dependencies: {g: 'github:o/g'}},
          'node_modules/g': {
            version: '1.0.0',
            resolved: `git+ssh://git@github.com/o/g.git#${ref}`,
          },
        },
      })
    const gitOnly = await gitRepo({'package-lock.json': lock('aaa')})
    const gitBase = (
      await runOk('git', ['rev-parse', 'HEAD'], {cwd: gitOnly})
    ).trim()
    writeFileSync(join(gitOnly, 'package-lock.json'), lock('bbb'))
    await runOk('git', ['commit', '-qam', 'bump git dep'], {cwd: gitOnly})
    const gitHead = (
      await runOk('git', ['rev-parse', 'HEAD'], {cwd: gitOnly})
    ).trim()
    const previousHead = headSha
    headSha = gitHead
    try {
      const e = env({eventHead: gitHead})
      e.GITHUB_WORKSPACE = gitOnly
      const event = JSON.parse(readFileSync(e.GITHUB_EVENT_PATH!, 'utf8'))
      event.pull_request.base.sha = gitBase
      writeFileSync(e.GITHUB_EVENT_PATH!, JSON.stringify(event))
      await runAction(deps(e))
      expect(calls.find((c) => c.method === 'POST')?.body?.body).toContain(
        'g@git+ssh://git@github.com/o/g.git#bbb',
      )
    } finally {
      headSha = previousHead
    }
  })
})
