import {
  type CollectContext,
  collectEvidence,
  type PackageEvidence,
} from './evidence.ts'
import type {Language} from './i18n.ts'
import {queryMany, type Vuln} from './issues/osv.ts'
import {answerCache} from './llm/cache.ts'
import {type LlmResult, parseLlmResponse} from './llm/parse.ts'
import {buildPrompt, type EvidenceRef} from './llm/prompt.ts'
import type {LlmProvider} from './llm/provider.ts'
import {collectBumps} from './lockfile/index.ts'
import {defaultNpmDeps, type NpmDeps} from './registry.ts'
import type {Bump, EvidenceStatus} from './types.ts'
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
  /** The LLM answer came from the cache: the same provider was given the same prompt before. */
  llmCached?: boolean
  /** An LLM is configured, but this package was past `maxLlmPackages` and was not asked about. */
  llmSkipped?: boolean
  refs: EvidenceRef[]
  /** Diff excerpts the LLM was given; the collected ones can be more when the prompt was trimmed. */
  promptExcerpts: number
  /** Of those, how many were cut to fit. */
  promptExcerptsCut?: number
}

/** A package new to the lockfile with something to look at before merging. */
export interface AddedFinding {
  name: string
  version: string
  direct: boolean
  /** OSV matches of this version. */
  vulns: Vuln[]
  /** The deprecation message the lockfile records. */
  deprecated?: string
  /** It runs a script on install; only npm lockfiles say so. */
  installScript?: boolean
}

export interface Report {
  lockfile: string
  base: string
  head: string
  generatedAt: string
  language: Language
  model?: string
  packages: PackageReport[]
  /** Bumps listed without analysis: additions, removals, platform-specific ones and those over `maxPackages`. */
  listed: Bump[]
  /**
   * What is known about the packages new to the lockfile, which are listed and not analyzed: how
   * many there are, whether OSV could be asked, and those with a finding. Absent when none is new.
   */
  added?: {total: number; osv: EvidenceStatus; findings: AddedFinding[]}
  skipped: string[]
}

export interface AnalyzeOptions {
  ctx: CollectContext
  provider: LlmProvider | null
  language: Language
  maxPackages: number
  /** Directory of LLM answers kept by prompt; an answer is reused when the same prompt comes again. */
  llmCache?: string
  /**
   * Ask the LLM about at most this many of the analyzed packages; the rest get the deterministic
   * verdict and the collected evidence. No limit when absent.
   */
  maxLlmPackages?: number
}

const RETRY_HINT =
  '\n\nReturn only the JSON object described in the instructions, with no other text.'

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = Array.from({length: items.length})
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index]!, index)
    }
  }
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, worker))
  return results
}

/** The verdict for one package from its evidence, with the LLM's reading when `ask` allows it. */
async function judge(
  evidence: PackageEvidence,
  opts: AnalyzeOptions,
  ask: boolean,
): Promise<PackageReport> {
  const bump = evidence.bump
  const floor = floorFor(evidence)
  const {system, user, refs, excerpts, excerptsCut, usageComplete, cacheKey} =
    buildPrompt(evidence, opts.language)
  let llm: LlmResult | undefined
  let llmError: string | undefined
  let llmCached = false
  if (opts.provider && ask) {
    const provider = opts.provider
    const cache = opts.llmCache
      ? answerCache(
          opts.llmCache,
          provider.id ?? provider.label,
          system,
          cacheKey,
        )
      : undefined
    const parse = (answer: string) =>
      parseLlmResponse(answer, refs, {usageComplete, evidence: user})
    try {
      // A kept answer is parsed again, so it follows the current response rules.
      let answer = cache?.read()
      let parsed = answer === undefined ? undefined : parse(answer)
      llmCached = Boolean(parsed?.result)
      for (const prompt of [user, user + RETRY_HINT]) {
        if (parsed?.result) break
        answer = await provider.complete(system, prompt)
        parsed = parse(answer)
      }
      if (parsed?.result) {
        llm = parsed.result
        if (!llmCached) cache?.write(answer!)
      } else
        llmError = 'LLM response was not valid JSON for the expected schema'
      if (parsed && parsed.dropped > 0)
        evidence.warnings.push(
          `dropped ${parsed.dropped} LLM references that are not in the evidence`,
        )
      if (parsed && parsed.unsupported > 0)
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
    ...(llmCached ? {llmCached} : {}),
    ...(opts.provider && !ask ? {llmSkipped: true} : {}),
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
  // A per-platform build of a transitive package (`@esbuild/linux-x64`) changes with its parent and
  // ships a binary: the parent is the one to analyze, and the builds must not fill the limit.
  const analyzed = (b: Bump) =>
    Boolean(b.from && b.to) && (b.direct || !b.platform)
  const analyzable = input.bumps.filter(analyzed)
  const selected = analyzable.slice(0, opts.maxPackages)
  const collected = await mapLimit(selected, 2, (bump) =>
    collectEvidence(bump, opts.ctx),
  )
  // The LLM is the costly part. With a limit on its calls they go where a reader decides first: a
  // direct dependency our code uses, then the other direct ones, then transitive ones.
  const rank = (e: PackageEvidence) =>
    e.bump.direct ? (e.usage.total > 0 ? 0 : 1) : 2
  const asked = new Set(
    collected
      .map((_, index) => index)
      .sort((a, b) => rank(collected[a]!) - rank(collected[b]!) || a - b)
      .slice(0, opts.maxLlmPackages ?? collected.length),
  )
  const packages = await mapLimit(collected, 2, (evidence, index) =>
    judge(evidence, opts, asked.has(index)),
  )
  // A new package has no older version to diff, but its known vulnerabilities, its deprecation and
  // its install script weigh on merging as much as an upgrade's do: one OSV batch, no LLM.
  const fresh = input.bumps.filter(
    (b): b is Bump & {to: string} =>
      b.kind === 'added' && Boolean(b.to) && !b.alreadyInstalled,
  )
  const osv = opts.ctx.osv
    ? await queryMany(
        fresh.map((b) => ({name: b.name, version: b.to})),
        opts.ctx.fetchImpl,
      )
    : {status: 'disabled' as const, vulns: new Map<string, Vuln[]>()}
  const findings = fresh.flatMap((b): AddedFinding[] => {
    const vulns = osv.vulns.get(`${b.name}@${b.to}`) ?? []
    if (vulns.length === 0 && !b.deprecated && !b.installScript) return []
    return [
      {
        name: b.name,
        version: b.to,
        direct: b.direct,
        vulns,
        ...(b.deprecated ? {deprecated: b.deprecated} : {}),
        ...(b.installScript ? {installScript: true} : {}),
      },
    ]
  })
  return {
    lockfile: input.lockfile,
    base: input.base,
    head: input.head,
    generatedAt: new Date().toISOString(),
    language: opts.language,
    ...(opts.provider ? {model: opts.provider.label} : {}),
    packages,
    listed: [
      ...input.bumps.filter((b) => !analyzed(b)),
      ...analyzable.slice(opts.maxPackages),
    ],
    ...(fresh.length > 0
      ? {added: {total: fresh.length, osv: osv.status, findings}}
      : {}),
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
  llmCache?: string
  maxLlmPackages?: number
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
      ...(opts.llmCache ? {llmCache: opts.llmCache} : {}),
      ...(opts.maxLlmPackages === undefined
        ? {}
        : {maxLlmPackages: opts.maxLlmPackages}),
    },
  )
}
