import {writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {parseArgs} from 'node:util'

import semver from 'semver'

import {analyzeBumps, analyzeRepo, type Report} from './analyze.ts'
import {run, runOk} from './exec.ts'
import {LANGUAGES, type Language, parseLanguage} from './i18n.ts'
import {selectProvider} from './llm/provider.ts'
import {makeBump} from './lockfile/index.ts'
import {defaultNpmDeps, type NpmDeps} from './registry.ts'
import {renderMarkdown} from './report.ts'

export interface Io {
  stdout: (s: string) => void
  stderr: (s: string) => void
}

export interface CliDeps {
  npm?: NpmDeps
  fetchImpl?: typeof fetch
  env?: NodeJS.ProcessEnv
}

const defaultIo: Io = {
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
}

const USAGE = `Usage:
  bumplens analyze --base <ref> [--head <ref>] [--lockfile <path>] [options]
  bumplens pkg <name> <from> <to> [options]

Options:
  --cwd <dir>             Repository directory (default: current directory)
  --format md|json        Output format (default: md)
  --out <file>            Write the report to a file instead of stdout
  --language ${LANGUAGES.join('|')}        Report language (default: ko)
  --max-packages <n>      Analyze at most n bumps (default: 20)
  --max-llm-packages <n>  Ask the LLM about at most n of them, those our code uses first (default: all)
  --llm-base-url <url>    OpenAI-compatible endpoint, for example a LiteLLM proxy
  --llm-model <model>     Model name for the endpoint
  --llm-max-tokens <n>    Output tokens an answer from the endpoint may take (default: 16000); 0 sends no limit
  --llm-command <cmd>     Command that reads the prompt on stdin, for example "claude -p --tools ''"
  --llm-cache <dir>       Keep LLM answers in dir and reuse one when the same prompt comes again
  --no-osv                Skip the OSV vulnerability lookup
  --no-github             Skip upstream GitHub releases and issues
  --no-diagrams           Leave Mermaid diagrams out of the markdown report

Environment:
  BUMPLENS_LLM_API_KEY             API key for --llm-base-url
  BUMPLENS_LLM_BASE_URL, BUMPLENS_LLM_MODEL, BUMPLENS_LLM_MAX_TOKENS, BUMPLENS_LLM_COMMAND
  BUMPLENS_UPSTREAM_GITHUB_TOKEN   Token for api.github.com
`

class UsageError extends Error {}

const COMMON = {
  cwd: {type: 'string'},
  format: {type: 'string', default: 'md'},
  out: {type: 'string'},
  language: {type: 'string', default: 'ko'},
  'max-packages': {type: 'string', default: '20'},
  'max-llm-packages': {type: 'string'},
  'llm-base-url': {type: 'string'},
  'llm-model': {type: 'string'},
  'llm-max-tokens': {type: 'string'},
  'llm-command': {type: 'string'},
  'llm-cache': {type: 'string'},
  'no-osv': {type: 'boolean', default: false},
  'no-github': {type: 'boolean', default: false},
  'no-diagrams': {type: 'boolean', default: false},
} as const

type CommonValues = {
  cwd?: string
  format?: string
  out?: string
  language?: string
  'max-packages'?: string
  'max-llm-packages'?: string
  'llm-base-url'?: string
  'llm-model'?: string
  'llm-max-tokens'?: string
  'llm-command'?: string
  'llm-cache'?: string
  'no-osv'?: boolean
  'no-github'?: boolean
  'no-diagrams'?: boolean
}

function common(values: CommonValues, env: NodeJS.ProcessEnv) {
  // An option given with an empty value (`--out=`) is a mistake, not the same as leaving it out.
  for (const [name, value] of Object.entries(values)) {
    if (value === '') throw new UsageError(`--${name} needs a value`)
  }
  const format = values.format ?? 'md'
  if (format !== 'md' && format !== 'json')
    throw new UsageError(`--format must be md or json`)
  let language: Language
  try {
    language = parseLanguage(values.language ?? 'ko')
  } catch (error) {
    throw new UsageError((error as Error).message)
  }
  const maxPackages = Number(values['max-packages'] ?? '20')
  if (!Number.isInteger(maxPackages) || maxPackages < 0)
    throw new UsageError('--max-packages must be a whole number')
  const maxLlmPackages =
    values['max-llm-packages'] === undefined
      ? undefined
      : Number(values['max-llm-packages'])
  if (
    maxLlmPackages !== undefined &&
    (!Number.isInteger(maxLlmPackages) || maxLlmPackages < 0)
  )
    throw new UsageError('--max-llm-packages must be a whole number')
  const baseUrl = values['llm-base-url'] ?? env.BUMPLENS_LLM_BASE_URL
  const model = values['llm-model'] ?? env.BUMPLENS_LLM_MODEL
  const command = values['llm-command'] ?? env.BUMPLENS_LLM_COMMAND
  const apiKey = env.BUMPLENS_LLM_API_KEY
  const maxTokens = values['llm-max-tokens'] ?? env.BUMPLENS_LLM_MAX_TOKENS
  if (maxTokens && !/^\d+$/.test(maxTokens))
    throw new UsageError('--llm-max-tokens must be a whole number')
  return {
    cwd: resolve(values.cwd ?? '.'),
    format,
    language,
    maxPackages,
    provider: selectProvider({
      ...(baseUrl ? {baseUrl} : {}),
      ...(model ? {model} : {}),
      ...(apiKey ? {apiKey} : {}),
      ...(maxTokens ? {maxTokens: Number(maxTokens)} : {}),
      ...(command ? {command} : {}),
    }),
    osv: !values['no-osv'],
    github: !values['no-github'],
    diagrams: !values['no-diagrams'],
    ...(values['llm-cache'] ? {llmCache: resolve(values['llm-cache'])} : {}),
    ...(maxLlmPackages === undefined ? {} : {maxLlmPackages}),
    ...(env.BUMPLENS_UPSTREAM_GITHUB_TOKEN
      ? {upstreamToken: env.BUMPLENS_UPSTREAM_GITHUB_TOKEN}
      : {}),
  }
}

function emit(
  report: Report,
  opts: {format: string; diagrams: boolean},
  out: string | undefined,
  io: Io,
): void {
  const text =
    opts.format === 'json'
      ? `${JSON.stringify(report, null, 2)}\n`
      : renderMarkdown(report, {diagrams: opts.diagrams})
  if (out) writeFileSync(out, text)
  else io.stdout(text)
}

async function revParse(cwd: string, ref: string): Promise<string> {
  return (
    await runOk('git', ['rev-parse', '--verify', `${ref}^{commit}`], {cwd})
  ).trim()
}

async function analyze(args: string[], io: Io, deps: CliDeps): Promise<number> {
  const {values} = parseArgs({
    args,
    options: {
      ...COMMON,
      base: {type: 'string'},
      head: {type: 'string'},
      lockfile: {type: 'string'},
    },
    strict: true,
    allowPositionals: false,
  })
  if (!values.base) throw new UsageError('--base is required')
  const opts = common(values, deps.env ?? process.env)
  if (values.head) {
    const [head, current] = await Promise.all([
      revParse(opts.cwd, values.head),
      revParse(opts.cwd, 'HEAD'),
    ])
    if (head !== current) {
      throw new UsageError(
        `--head ${values.head} is not the checked-out HEAD; check out that commit first`,
      )
    }
  }
  // Like a pull request: what this branch changed since it left --base, not what --base gained since.
  const merged = await run(
    'git',
    ['merge-base', '--end-of-options', values.base, 'HEAD'],
    {
      cwd: opts.cwd,
    },
  )
  if (merged.code !== 0)
    throw new Error(
      `cannot find where HEAD left ${values.base}: ${merged.stderr.trim() || 'no common commit (a shallow clone may need more history)'}`,
    )
  const report = await analyzeRepo({
    ...opts,
    base: merged.stdout.trim(),
    ...(values.lockfile ? {lockfile: values.lockfile} : {}),
    npm: deps.npm ?? defaultNpmDeps,
    ...(deps.fetchImpl ? {fetchImpl: deps.fetchImpl} : {}),
  })
  emit(report, opts, values.out, io)
  return 0
}

async function pkg(args: string[], io: Io, deps: CliDeps): Promise<number> {
  const {values, positionals} = parseArgs({
    args,
    options: COMMON,
    strict: true,
    allowPositionals: true,
  })
  const [name, from, to] = positionals
  if (!name || !from || !to || positionals.length !== 3)
    throw new UsageError('pkg needs <name> <from> <to>')
  // Normalize v1.2.3 to 1.2.3 so registry lookups use the published version string.
  const fromVersion = semver.valid(from)
  const toVersion = semver.valid(to)
  if (!fromVersion || !toVersion) {
    throw new UsageError('pkg needs exact versions, for example 1.2.3')
  }
  const opts = common(values, deps.env ?? process.env)
  const report = await analyzeBumps(
    {
      bumps: [
        {
          ...makeBump(name, fromVersion, toVersion, true),
          importNames: [name],
          importers: ['.'],
        },
      ],
      skipped: [],
      lockfile: '-',
      base: fromVersion,
      head: toVersion,
    },
    {
      ctx: {
        cwd: opts.cwd,
        allImporters: ['.'],
        osv: opts.osv,
        github: opts.github,
        ...(opts.upstreamToken ? {upstreamToken: opts.upstreamToken} : {}),
        npm: deps.npm ?? defaultNpmDeps,
        ...(deps.fetchImpl ? {fetchImpl: deps.fetchImpl} : {}),
        diffBudget: 60_000,
      },
      provider: opts.provider,
      language: opts.language,
      maxPackages: opts.maxPackages,
      ...(opts.llmCache ? {llmCache: opts.llmCache} : {}),
      ...(opts.maxLlmPackages === undefined
        ? {}
        : {maxLlmPackages: opts.maxLlmPackages}),
    },
  )
  emit(report, opts, values.out, io)
  return 0
}

export async function main(
  argv: string[],
  io: Io = defaultIo,
  deps: CliDeps = {},
): Promise<number> {
  const [command, ...rest] = argv
  try {
    if (command === 'analyze') return await analyze(rest, io, deps)
    if (command === 'pkg') return await pkg(rest, io, deps)
    if (command === '--help' || command === '-h' || command === 'help') {
      io.stdout(USAGE)
      return 0
    }
    throw new UsageError(
      command ? `Unknown command ${command}` : 'Missing command',
    )
  } catch (error) {
    const message = (error as Error).message
    if (
      error instanceof UsageError ||
      (error as {code?: string}).code?.startsWith('ERR_PARSE_ARGS')
    ) {
      io.stderr(`${message}\n\n${USAGE}`)
      return 2
    }
    io.stderr(`bumplens: ${message}\n`)
    return 1
  }
}
