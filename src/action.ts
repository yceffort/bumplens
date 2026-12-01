import {appendFileSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {isAbsolute, join, relative, resolve, sep} from 'node:path'

import {analyzeRepo} from './analyze.ts'
import {run} from './exec.ts'
import {parseLanguage} from './i18n.ts'
import {selectProvider} from './llm/provider.ts'
import {defaultNpmDeps, type NpmDeps} from './registry.ts'
import {encodePath, MARKER, overallVerdict, renderMarkdown} from './report.ts'

export interface ActionDeps {
  env: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
  npm?: NpmDeps
  log?: (s: string) => void
}

/**
 * Blob URL prefix for files in the analyzed commit, so usage sites link to the code that was read.
 * Paths in the report are relative to the working directory, which may be a subfolder of the checkout.
 */
export function codeUrlFor(opts: {
  serverUrl: string | undefined
  repo: string
  sha: string
  workspace: string
  cwd: string
}): string | undefined {
  const server = (opts.serverUrl ?? 'https://github.com').replace(/\/+$/, '')
  if (!/^https?:\/\//.test(server)) return undefined
  const prefix = relative(resolve(opts.workspace), opts.cwd)
  if (prefix.startsWith('..') || isAbsolute(prefix)) return undefined
  const folder = prefix ? `${encodePath(prefix.split(sep).join('/'))}/` : ''
  return `${server}/${opts.repo}/blob/${opts.sha}/${folder}`
}

interface PullRequestEvent {
  pull_request?: {
    number: number
    base: {sha: string; repo: {full_name: string}}
    head: {sha: string; repo: {full_name: string} | null}
  }
}

interface Comment {
  id: number
  body?: string
  user?: {type?: string}
}

const GITHUB_COM_API = 'https://api.github.com'

function input(env: NodeJS.ProcessEnv, name: string): string {
  return (env[`INPUT_${name.toUpperCase()}`] ?? '').trim()
}

function githubClient(
  env: NodeJS.ProcessEnv,
  token: string,
  fetchImpl: typeof fetch,
) {
  const api = (env.GITHUB_API_URL ?? GITHUB_COM_API).replace(/\/+$/, '')
  return async (
    method: string,
    path: string,
    body?: unknown,
  ): Promise<unknown> => {
    const response = await fetchImpl(`${api}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        authorization: `Bearer ${token}`,
        ...(body ? {'content-type': 'application/json'} : {}),
      },
      ...(body ? {body: JSON.stringify(body)} : {}),
    })
    if (!response.ok)
      throw new Error(`${method} ${path} responded ${response.status}`)
    return response.status === 204 ? null : response.json()
  }
}

async function ensureCommit(cwd: string, sha: string): Promise<void> {
  if (
    (await run('git', ['cat-file', '-e', `${sha}^{commit}`], {cwd})).code === 0
  )
    return
  const fetched = await run(
    'git',
    ['fetch', '--no-tags', '--depth=1', 'origin', sha],
    {cwd},
  )
  if (fetched.code !== 0)
    throw new Error(
      `base commit ${sha} is not available: ${fetched.stderr.trim()}`,
    )
}

export async function runAction(deps: ActionDeps): Promise<number> {
  const {env} = deps
  const log = deps.log ?? ((s: string) => process.stdout.write(`${s}\n`))
  const fetchImpl = deps.fetchImpl ?? fetch
  const event = JSON.parse(
    readFileSync(env.GITHUB_EVENT_PATH ?? '', 'utf8'),
  ) as PullRequestEvent
  const pr = event.pull_request
  if (!pr) {
    log('bumplens: not a pull_request event, nothing to do')
    return 0
  }
  if (pr.head.repo?.full_name !== pr.base.repo.full_name) {
    log(
      'bumplens: pull requests from forks are not analyzed (no secrets or write token)',
    )
    return 0
  }

  const token = input(env, 'github-token')
  const apiUrl = (env.GITHUB_API_URL ?? GITHUB_COM_API).replace(/\/+$/, '')
  const upstreamToken =
    input(env, 'upstream-github-token') ||
    (apiUrl === GITHUB_COM_API ? token : '')
  const registry = input(env, 'npm-registry')
  const npm: NpmDeps = registry
    ? {
        ...(deps.npm ?? defaultNpmDeps),
        env: {...env, npm_config_registry: registry},
      }
    : (deps.npm ?? defaultNpmDeps)
  const cwd = resolve(
    env.GITHUB_WORKSPACE ?? '.',
    input(env, 'working-directory') || '.',
  )
  const baseUrl = input(env, 'llm-base-url')
  const model = input(env, 'llm-model')
  const apiKey = input(env, 'llm-api-key')
  const command = input(env, 'llm-command')
  const lockfile = input(env, 'lockfile')
  const llmCache = input(env, 'llm-cache')
  const maxLlmPackages = input(env, 'max-llm-packages')
  // A wrong value must stop the run: read loosely, `-1` would ask about all but one package and a
  // word about none, spending or skipping the LLM without a sign of it.
  if (maxLlmPackages && !/^\d+$/.test(maxLlmPackages))
    throw new Error('max-llm-packages must be a whole number')
  const maxTokens = input(env, 'llm-max-tokens')
  if (maxTokens && !/^\d+$/.test(maxTokens))
    throw new Error('llm-max-tokens must be a whole number')
  const failOn = input(env, 'fail-on')
  if (failOn && failOn !== 'risky' && failOn !== 'review')
    throw new Error('fail-on must be risky or review')

  await ensureCommit(cwd, pr.base.sha)
  const report = await analyzeRepo({
    cwd,
    base: pr.base.sha,
    ...(lockfile ? {lockfile} : {}),
    osv: input(env, 'osv') !== 'false',
    github: input(env, 'upstream-github') !== 'false',
    ...(upstreamToken ? {upstreamToken} : {}),
    npm,
    fetchImpl,
    provider: selectProvider({
      ...(baseUrl ? {baseUrl} : {}),
      ...(model ? {model} : {}),
      ...(apiKey ? {apiKey} : {}),
      ...(maxTokens ? {maxTokens: Number(maxTokens)} : {}),
      ...(command ? {command} : {}),
    }),
    language: parseLanguage(input(env, 'language') || 'ko'),
    maxPackages: Number(input(env, 'max-packages') || '20'),
    ...(llmCache ? {llmCache: resolve(llmCache)} : {}),
    ...(maxLlmPackages ? {maxLlmPackages: Number(maxLlmPackages)} : {}),
  })

  // A directory per run, so two bumplens steps in one job keep separate reports.
  const reportDir = mkdtempSync(join(env.RUNNER_TEMP ?? tmpdir(), 'bumplens-'))
  const reportPath = join(reportDir, 'bumplens-report.json')
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`)
  const verdict = overallVerdict(report)
  if (env.GITHUB_OUTPUT)
    appendFileSync(
      env.GITHUB_OUTPUT,
      `report-path=${reportPath}\nverdict=${verdict}\n`,
    )
  // `fail-on: review` fails on risky too. No verdict (unknown, or nothing analyzed) never fails.
  const failing =
    failOn !== '' &&
    (verdict === 'risky' || (failOn === 'review' && verdict === 'review'))
  const repo = env.GITHUB_REPOSITORY ?? pr.base.repo.full_name
  const codeUrl = codeUrlFor({
    serverUrl: env.GITHUB_SERVER_URL,
    repo,
    sha: report.head,
    workspace: env.GITHUB_WORKSPACE ?? '.',
    cwd,
  })
  const markdown = renderMarkdown(report, {
    reportPath,
    diagrams: input(env, 'diagrams') !== 'false',
    ...(codeUrl ? {codeUrl} : {}),
  })
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${markdown}\n`)
  const reused = report.packages.filter((p) => p.llmCached).length
  log(
    `bumplens: analyzed ${report.packages.length} bumps, listed ${report.listed.length}${llmCache ? `, reused ${reused} LLM answers from the cache` : ''}`,
  )

  const github = githubClient(env, token, fetchImpl)
  let existing: Comment | undefined
  for (let page = 1; !existing; page++) {
    const comments = (await github(
      'GET',
      `/repos/${repo}/issues/${pr.number}/comments?per_page=100&page=${page}`,
    )) as Comment[]
    existing = comments.find(
      (c) => c.user?.type === 'Bot' && c.body?.startsWith(MARKER),
    )
    if (comments.length < 100) break
  }
  const hasChanges =
    report.packages.length > 0 ||
    report.listed.length > 0 ||
    report.skipped.length > 0
  if (!existing && !hasChanges) {
    log('bumplens: no dependency version changes')
    return 0
  }
  // Checked right before writing: a newer push makes this analysis stale.
  const current = (await github(
    'GET',
    `/repos/${repo}/pulls/${pr.number}`,
  )) as {head: {sha: string}}
  if (current.head.sha !== pr.head.sha) {
    log(
      'bumplens: the pull request head moved since this run started; not posting',
    )
    return 0
  }
  if (existing) {
    await github('PATCH', `/repos/${repo}/issues/comments/${existing.id}`, {
      body: markdown,
    })
    log(`bumplens: updated comment ${existing.id}`)
  } else {
    await github('POST', `/repos/${repo}/issues/${pr.number}/comments`, {
      body: markdown,
    })
    log('bumplens: posted a new comment')
  }
  // Only once the comment is written: a failing step says why there.
  if (failing) log(`bumplens: verdict ${verdict}, failing (fail-on: ${failOn})`)
  return failing ? 1 : 0
}
