import {CHANGE_EVIDENCE, type EvidenceRef} from './prompt.ts'

export const CHANGE_KINDS = ['behavior', 'feature', 'fix', 'internal'] as const
export type ChangeKind = (typeof CHANGE_KINDS)[number]

export type Applies = 'yes' | 'no' | 'unknown'

export interface LlmChange {
  kind: ChangeKind
  breaking: boolean
  /** Whether our code meets the change's condition; yes and no stand only with a cited usage site. */
  applies: Applies
  /** A short label shown without folding: the subject and what changed about it. */
  title: string
  summary: string
  /** Evidence ids, every one known; at least one can establish the change (F, A, M, C, R in range). */
  refs: string[]
  /**
   * Names in the title's and summary's code spans that no text in the prompt has: a warning to
   * check, never a proof that the rest is right. Absent when every name was found.
   */
  unseen?: string[]
}

/** Something to look at before merging: where, what would go wrong, how to confirm it. */
export interface LlmCheck {
  title: string
  detail: string
  /** Known evidence ids, at least one. */
  refs: string[]
}

export interface LlmResult {
  verdict: 'safe' | 'review' | 'risky'
  headline: string
  changes: LlmChange[]
  /** Most important first. */
  checks: LlmCheck[]
  knownIssues: {ref: string; note: string}[]
  impact: {ref: string; note: string}[]
  /** Whether it can merge as it is, and if not, what has to be true first. */
  recommendation: string
}

const MAX_TEXT = 500
/** Change summaries carry before, after and when; the prompt asks for at most 600 characters. */
const MAX_SUMMARY = 900
/** Shown in the table and the open change list; the prompt asks for 80 and 70 characters. */
const MAX_HEADLINE = 200
const MAX_TITLE = 100
const MAX_ITEMS = 10
const MAX_CHANGES = 12
const MAX_CHECKS = 5
/** The prompt asks for under 400 characters. */
const MAX_DETAIL = 700
const CHANGE_REFS = new Set<EvidenceRef['kind']>([
  ...CHANGE_EVIDENCE,
  'usage',
  'vuln',
])
const VERDICTS = new Set(['safe', 'review', 'risky'])
const NAME = /[A-Za-z_$][\w$]*/g
/** Literals and names this short say nothing about whether the evidence backs a change. */
const NOT_NAMES = new Set(['true', 'false', 'null', 'undefined'])
/** JavaScript's own globals and their members (`JSON.stringify`, `then`): no package has to name them. */
const BUILTIN_NAMES = (() => {
  const out = new Set<string>()
  const add = (value: unknown) => {
    if (!value || (typeof value !== 'object' && typeof value !== 'function'))
      return
    for (const key of Object.getOwnPropertyNames(value))
      out.add(key.toLowerCase())
  }
  for (const name of Object.getOwnPropertyNames(globalThis)) {
    out.add(name.toLowerCase())
    try {
      const value = (globalThis as Record<string, unknown>)[name]
      add(value)
      add((value as {prototype?: unknown} | undefined)?.prototype)
    } catch {
      // A getter that throws outside its environment names nothing more.
    }
  }
  return out
})()
const MAX_UNSEEN = 3

/**
 * Every name in the strings and keys of the prompt's evidence JSON, read as the LLM read it, in
 * lower case: `Accept-Encoding` in a summary is the `accept-encoding` of a diff.
 */
function evidenceNames(user: string): Set<string> {
  const out = new Set<string>()
  const walk = (value: unknown) => {
    if (typeof value === 'string')
      for (const name of value.match(NAME) ?? []) out.add(name.toLowerCase())
    else if (Array.isArray(value)) for (const v of value) walk(v)
    else if (value && typeof value === 'object')
      for (const [key, v] of Object.entries(value)) {
        walk(key)
        walk(v)
      }
  }
  try {
    walk(JSON.parse(user))
  } catch {
    walk(user)
  }
  return out
}

/** Names in code spans of `text` that are not in `seen`. */
function unseenNames(text: string, seen: Set<string>): string[] {
  const out = new Set<string>()
  for (const [, span] of text.matchAll(/`([^`\n]+)`/g))
    for (const name of (span as string).match(NAME) ?? [])
      if (
        name.length >= 3 &&
        !NOT_NAMES.has(name) &&
        !seen.has(name.toLowerCase()) &&
        !BUILTIN_NAMES.has(name.toLowerCase())
      )
        out.add(name)
  return [...out].slice(0, MAX_UNSEEN)
}

/** Returns the first balanced JSON object in `text`, ignoring braces inside strings. */
function firstObject(text: string): string | null {
  const start = text.indexOf('{')
  if (start === -1) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return text.slice(start, i + 1)
  }
  return null
}

/** Cut long text and say so, so a clipped sentence never reads as complete. */
const clip = (value: string, max = MAX_TEXT) =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value

/** The given title, else the summary's first sentence: a reply without titles still lists its changes. */
function titleOf(title: unknown, summary: string): string {
  const given = typeof title === 'string' ? title.trim() : ''
  return clip(given || (summary.split(/(?<=[.。])\s/)[0] as string), MAX_TITLE)
}

/**
 * Changes with their evidence checked: unknown ids are dropped, and a change left without any id
 * that can establish a change (a usage site or an advisory alone cannot) is dropped as well.
 */
function withUnseen<T extends object>(
  item: T,
  text: string,
  seen: Set<string> | undefined,
): T & {unseen?: string[]} {
  const unseen = seen ? unseenNames(text, seen) : []
  return unseen.length > 0 ? {...item, unseen} : item
}

function changesOf(
  value: unknown,
  refs: Map<string, EvidenceRef>,
  counter: {dropped: number; unsupported: number},
  usageComplete: boolean,
  seen: Set<string> | undefined,
): LlmChange[] | null {
  if (!Array.isArray(value)) return null
  const out: LlmChange[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') return null
    const {
      kind,
      breaking,
      applies,
      title,
      summary,
      refs: cited,
    } = item as Record<string, unknown>
    if (
      typeof kind !== 'string' ||
      !(CHANGE_KINDS as readonly string[]).includes(kind) ||
      typeof summary !== 'string' ||
      !Array.isArray(cited)
    )
      return null
    // Keep ids that exist and may back a change: change evidence, plus usage sites and advisories
    // as context. Later releases, issue candidates and lookups are dropped like unknown ids.
    const known = cited.filter(
      (id): id is string =>
        typeof id === 'string' &&
        refs.has(id) &&
        CHANGE_REFS.has((refs.get(id) as EvidenceRef).kind),
    )
    counter.dropped += cited.length - known.length
    if (
      !known.some((id) =>
        CHANGE_EVIDENCE.has((refs.get(id) as EvidenceRef).kind),
      )
    ) {
      counter.unsupported++
      continue
    }
    const usage = known
      .map((id) => refs.get(id) as EvidenceRef)
      .filter((r) => r.kind === 'usage')
    if (out.length < MAX_CHANGES)
      out.push({
        kind: kind as ChangeKind,
        breaking: breaking === true,
        // Yes or no about our code needs a usage site behind it; without one it is not known. No
        // also needs all the usage: with calls or sites left out, the one that applies may be among
        // them. A script is never all of it: a workflow or a hook can run the command as well.
        applies:
          usage.length > 0 &&
          (applies === 'yes' ||
            (applies === 'no' && usageComplete && !usage.some((r) => r.script)))
            ? applies
            : 'unknown',
        ...withUnseen(
          {
            title: titleOf(title, summary.trim()),
            summary: clip(summary.trim(), MAX_SUMMARY),
            refs: [...new Set(known)],
          },
          `${typeof title === 'string' ? title : ''}\n${summary}`,
          seen,
        ),
      })
  }
  return out
}

function checksOf(
  value: unknown,
  refs: Map<string, EvidenceRef>,
  counter: {dropped: number},
): LlmCheck[] | null {
  if (!Array.isArray(value)) return null
  const out: LlmCheck[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') return null
    const {title, detail, refs: cited} = item as Record<string, unknown>
    if (typeof title !== 'string' || typeof detail !== 'string') return null
    const shown = {title: title.trim(), detail: detail.trim()}
    if (!shown.title || !shown.detail) continue
    const given = Array.isArray(cited) ? cited : []
    const known = given.filter(
      (id): id is string => typeof id === 'string' && refs.has(id),
    )
    counter.dropped += given.length - known.length
    // A check with nothing behind it is advice the evidence does not give.
    if (known.length === 0 || out.length >= MAX_CHECKS) continue
    // No warning about names here: a check names the commands and files to confirm it with.
    out.push({
      title: clip(shown.title, MAX_TITLE),
      detail: clip(shown.detail, MAX_DETAIL),
      refs: [...new Set(known)],
    })
  }
  return out
}

function refNotes(
  value: unknown,
  refs: Map<string, EvidenceRef>,
  counter: {dropped: number},
): {ref: string; note: string}[] | null {
  if (!Array.isArray(value)) return null
  const out: {ref: string; note: string}[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') return null
    const {ref, note} = item as {ref?: unknown; note?: unknown}
    if (typeof ref !== 'string' || typeof note !== 'string') return null
    if (!refs.has(ref)) {
      counter.dropped++
      continue
    }
    if (out.length < MAX_ITEMS) out.push({ref, note: clip(note)})
  }
  return out
}

/**
 * `usageComplete`: whether the prompt showed all the usage the scan found (`buildPrompt`).
 * `evidence`, the prompt's user text, lets each change name what of its code the prompt lacks.
 */
export function parseLlmResponse(
  text: string,
  refs: Map<string, EvidenceRef>,
  opts: {usageComplete?: boolean; evidence?: string} = {},
): {result: LlmResult | null; dropped: number; unsupported: number} {
  const counter = {dropped: 0, unsupported: 0}
  const raw = firstObject(text)
  if (!raw) return {result: null, dropped: 0, unsupported: 0}
  let data: Record<string, unknown>
  try {
    data = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return {result: null, dropped: 0, unsupported: 0}
  }
  const {verdict, headline, recommendation} = data
  const seen =
    opts.evidence === undefined ? undefined : evidenceNames(opts.evidence)
  const changes = changesOf(
    data.changes,
    refs,
    counter,
    opts.usageComplete ?? true,
    seen,
  )
  const checks = checksOf(data.checks ?? [], refs, counter)
  const knownIssues = refNotes(data.knownIssues ?? [], refs, counter)
  const impact = refNotes(data.impact ?? [], refs, counter)
  if (
    typeof verdict !== 'string' ||
    !VERDICTS.has(verdict) ||
    typeof headline !== 'string' ||
    typeof recommendation !== 'string' ||
    !changes ||
    !checks ||
    !knownIssues ||
    !impact
  ) {
    return {result: null, ...counter}
  }
  return {
    result: {
      verdict: verdict as LlmResult['verdict'],
      headline: clip(headline.trim(), MAX_HEADLINE),
      changes,
      checks,
      knownIssues,
      impact,
      recommendation: clip(recommendation),
    },
    ...counter,
  }
}
