import type {Applies, LlmResult} from '../src/llm/parse.ts'

/** A change the answer should explain, and what is right about our code. */
export interface ChangeSpec {
  id: string
  /** Case-insensitive pattern over the change's title and summary. */
  match: string
  /** The decided answers that are right; unknown is never wrong. Absent: applies is not scored. */
  applies?: Exclude<Applies, 'unknown'>[]
  breaking?: boolean
  why?: string
}

export interface PatternSpec {
  id: string
  match: string
  why?: string
}

export interface Expect {
  about: string
  changes: ChangeSpec[]
  /** Claims about changes that are false whatever the wording. */
  forbidden: PatternSpec[]
  /**
   * Checks it should ask for, matched on title and detail, and checks it should not ask for, matched
   * on the title alone: a detail may name a thing only to say it does not apply.
   */
  checks: {expected: PatternSpec[]; forbidden: PatternSpec[]}
}

export interface RunScore {
  found: string[]
  missed: string[]
  /** Changes found whose applies was yes or no, and those of them that were wrong. */
  decided: number
  appliesWrong: {id: string; got: Applies}[]
  breakingWrong: {id: string; got: boolean}[]
  forbidden: string[]
  checksFound: string[]
  checksMissed: string[]
  checksForbidden: string[]
  changes: number
  breaking: number
  checks: number
}

const pattern = (match: string) => new RegExp(match, 'i')

export function score(result: LlmResult, expect: Expect): RunScore {
  const changeText = result.changes.map((c) => `${c.title}\n${c.summary}`)
  const checkText = result.checks.map((c) => `${c.title}\n${c.detail}`)
  const out: RunScore = {
    found: [],
    missed: [],
    decided: 0,
    appliesWrong: [],
    breakingWrong: [],
    forbidden: [],
    checksFound: [],
    checksMissed: [],
    checksForbidden: [],
    changes: result.changes.length,
    breaking: result.changes.filter((c) => c.breaking).length,
    checks: result.checks.length,
  }
  // A change judged against an expectation its title names; one whose title names none of them is
  // judged against every one it matches. A summary may mention another change in passing. A change
  // that merges two expected changes with different answers cannot be right for both, and its title
  // decides which one it is judged as: read such answers in --out rather than trust the count.
  const titled = result.changes.map((c) =>
    expect.changes.filter((s) => pattern(s.match).test(c.title)),
  )
  for (const spec of expect.changes) {
    // Every change that matches is judged: a wrong one after a right one still counts.
    const matching = result.changes.filter((_, i) =>
      pattern(spec.match).test(changeText[i] as string),
    )
    if (matching.length === 0) {
      out.missed.push(spec.id)
      continue
    }
    out.found.push(spec.id)
    for (const change of matching) {
      const named = titled[result.changes.indexOf(change)] ?? []
      if (named.length > 0 && !named.includes(spec)) continue
      if (spec.applies && change.applies !== 'unknown') {
        out.decided++
        if (!spec.applies.includes(change.applies))
          out.appliesWrong.push({id: spec.id, got: change.applies})
      }
      if (spec.breaking !== undefined && change.breaking !== spec.breaking)
        out.breakingWrong.push({id: spec.id, got: change.breaking})
    }
  }
  for (const spec of expect.forbidden)
    if (changeText.some((t) => pattern(spec.match).test(t)))
      out.forbidden.push(spec.id)
  for (const spec of expect.checks.expected)
    (checkText.some((t) => pattern(spec.match).test(t))
      ? out.checksFound
      : out.checksMissed
    ).push(spec.id)
  for (const spec of expect.checks.forbidden)
    if (result.checks.some((c) => pattern(spec.match).test(c.title)))
      out.checksForbidden.push(spec.id)
  return out
}

const range = (values: number[]) =>
  Math.min(...values) === Math.max(...values)
    ? `${values[0]}`
    : `${Math.min(...values)} to ${Math.max(...values)}`

/** How often each id appears across runs, most frequent first: `id ×2`. */
function tally(ids: string[]): string {
  const counts = new Map<string, number>()
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
  return (
    [...counts]
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => `${id} ×${n}`)
      .join(', ') || 'none'
  )
}

/** A short Markdown summary of one case over its runs; failed runs are those without a valid answer. */
export function summarize(
  name: string,
  expect: Expect,
  runs: RunScore[],
  failed: number,
): string {
  const lines = [`### ${name}`, '']
  lines.push(`- runs: ${runs.length} scored, ${failed} without a valid answer`)
  if (runs.length === 0) return lines.join('\n')
  const total = expect.changes.length * runs.length
  const found = runs.reduce((n, r) => n + r.found.length, 0)
  const decided = runs.reduce((n, r) => n + r.decided, 0)
  const wrong = runs.flatMap((r) => r.appliesWrong)
  const checks = expect.checks.expected.length * runs.length
  const checksFound = runs.reduce((n, r) => n + r.checksFound.length, 0)
  lines.push(
    `- changes explained: ${found}/${total}; missed: ${tally(runs.flatMap((r) => r.missed))}`,
    `- applies decided: ${decided}, wrong: ${wrong.length}${wrong.length > 0 ? ` (${tally(wrong.map((w) => `${w.id}=${w.got}`))})` : ''}`,
    `- breaking wrong: ${tally(runs.flatMap((r) => r.breakingWrong.map((b) => `${b.id}=${b.got}`)))}`,
    `- forbidden claims: ${tally(runs.flatMap((r) => r.forbidden))}`,
    `- checks expected: ${checksFound}/${checks}; missed: ${tally(runs.flatMap((r) => r.checksMissed))}; forbidden: ${tally(runs.flatMap((r) => r.checksForbidden))}`,
    `- per run: changes ${range(runs.map((r) => r.changes))}, breaking ${range(runs.map((r) => r.breaking))}, checks ${range(runs.map((r) => r.checks))}`,
  )
  return lines.join('\n')
}
