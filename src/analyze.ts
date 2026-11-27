import {
  type CollectContext,
  collectEvidence,
  type PackageEvidence,
} from './evidence.ts'
import type {Language} from './i18n.ts'
import {type LlmResult, parseLlmResponse} from './llm/parse.ts'
import {buildPrompt, type EvidenceRef} from './llm/prompt.ts'
import type {LlmProvider} from './llm/provider.ts'
import {collectBumps} from './lockfile/index.ts'
import {defaultNpmDeps, type NpmDeps} from './registry.ts'
import type {Bump} from './types.ts'
import {
  type BlockedSource,
  combine,
  type FloorReason,
  floorFor,
  type Verdict,
} from './verdict.ts'

export interface PackageReport {
  bump: Bump
  evidence: PackageEvidence
  verdict: Verdict
  raised: boolean
  reasons: FloorReason[]
  safeBlocked: BlockedSource[]
  llm?: LlmResult
  llmError?: string
  refs: EvidenceRef[]
  /** Diff excerpts the LLM was given; the collected ones can be more when the prompt was trimmed. */
  promptExcerpts: number
  /** Of those, how many were cut to fit. */
  promptExcerptsCut?: number
}

export interface Report {
  lockfile: string
  base: string
  head: string
  generatedAt: string
  language: Language
  model?: string
  packages: PackageReport[]
  /** Bumps listed without analysis: additions, removals and those over `maxPackages`. */
  listed: Bump[]
  skipped: string[]
}

export interface AnalyzeOptions {
  ctx: CollectContext
  provider: LlmProvider | null
  language: Language
  maxPackages: number
}

const RETRY_HINT =
  '\n\nReturn only the JSON object described in the instructions, with no other text.'

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = Array.from({length: items.length})
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index]!)
    }
  }
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, worker))
  return results
}

async function analyzePackage(
  bump: Bump,
  opts: AnalyzeOptions,
): Promise<PackageReport> {
  const evidence = await collectEvidence(bump, opts.ctx)
  const floor = floorFor(evidence)
  const {system, user, refs, excerpts, excerptsCut, usageComplete} =
    buildPrompt(evidence, opts.language)
  let llm: LlmResult | undefined
  let llmError: string | undefined
  if (opts.provider) {
    try {
      let parsed = parseLlmResponse(
        await opts.provider.complete(system, user),
        refs,
        {usageComplete, evidence: user},
      )
      if (!parsed.result)
        parsed = parseLlmResponse(
          await opts.provider.complete(system, user + RETRY_HINT),
          refs,
          {usageComplete, evidence: user},
        )
      if (parsed.result) llm = parsed.result
      else llmError = 'LLM response was not valid JSON for the expected schema'
      if (parsed.dropped > 0)
        evidence.warnings.push(
          `dropped ${parsed.dropped} LLM references that are not in the evidence`,
        )
      if (parsed.unsupported > 0)
        evidence.warnings.push(
          `dropped ${parsed.unsupported} LLM changes without evidence of a change`,
        )
    } catch (error) {
      llmError = error instanceof Error ? error.message : String(error)
    }
  }
  const {verdict, raised} = combine(llm?.verdict, floor)
  return {
    bump,
    evidence,
    verdict,
    raised,
    reasons: floor.reasons,
    safeBlocked: floor.safeBlocked,
    ...(llm ? {llm} : {}),
    ...(llmError ? {llmError} : {}),
    refs: [...refs.values()],
    promptExcerpts: excerpts,
    promptExcerptsCut: excerptsCut,
  }
}

export async function analyzeBumps(
  input: {
    bumps: Bump[]
    skipped: string[]
    lockfile: string
    base: string
    head: string
  },
  opts: AnalyzeOptions,
): Promise<Report> {
  const analyzable = input.bumps.filter((b) => b.from && b.to)
  const selected = analyzable.slice(0, opts.maxPackages)
  const packages = await mapLimit(selected, 2, (bump) =>
    analyzePackage(bump, opts),
  )
  return {
    lockfile: input.lockfile,
    base: input.base,
    head: input.head,
    generatedAt: new Date().toISOString(),
    language: opts.language,
    ...(opts.provider ? {model: opts.provider.label} : {}),
    packages,
    listed: [
      ...input.bumps.filter((b) => !b.from || !b.to),
      ...analyzable.slice(opts.maxPackages),
    ],
    skipped: input.skipped,
  }
}

export interface RepoOptions {
  cwd: string
  base: string
  lockfile?: string
  osv: boolean
  github: boolean
  upstreamToken?: string
  npm?: NpmDeps
  fetchImpl?: typeof fetch
  provider: LlmProvider | null
  language: Language
  maxPackages: number
}

/** Diffs the lockfile between `base` and the checked-out HEAD and analyzes every bump. */
export async function analyzeRepo(opts: RepoOptions): Promise<Report> {
  const collected = await collectBumps({
    cwd: opts.cwd,
    base: opts.base,
    ...(opts.lockfile ? {lockfile: opts.lockfile} : {}),
  })
  return analyzeBumps(
    {
      bumps: collected.bumps,
      skipped: collected.skipped,
      lockfile: collected.lockfile,
      // The commits collectBumps actually compared, not a second lookup that could move.
      base: collected.baseSha,
      head: collected.headSha,
    },
    {
      ctx: {
        cwd: opts.cwd,
        allImporters: collected.importers,
        osv: opts.osv,
        github: opts.github,
        ...(opts.upstreamToken ? {upstreamToken: opts.upstreamToken} : {}),
        npm: opts.npm ?? defaultNpmDeps,
        ...(opts.fetchImpl ? {fetchImpl: opts.fetchImpl} : {}),
        diffBudget: 60_000,
      },
      provider: opts.provider,
      language: opts.language,
      maxPackages: opts.maxPackages,
    },
  )
}
