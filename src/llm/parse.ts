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
}

export interface LlmResult {
  verdict: 'safe' | 'review' | 'risky'
  headline: string
  changes: LlmChange[]
  knownIssues: {ref: string; note: string}[]
  impact: {ref: string; note: string}[]
  recommendation: string
}

const MAX_TEXT = 500
/** Change summaries carry before, after and when; the prompt asks for at most 600 characters. */
const MAX_SUMMARY = 900
/** Shown in the table and the open change list; the prompt asks for 80 and 60 characters. */
const MAX_HEADLINE = 200
const MAX_TITLE = 100
const MAX_ITEMS = 10
const MAX_CHANGES = 12
const CHANGE_REFS = new Set<EvidenceRef['kind']>([
  ...CHANGE_EVIDENCE,
  'usage',
  'vuln',
])
const VERDICTS = new Set(['safe', 'review', 'risky'])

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
function changesOf(
  value: unknown,
  refs: Map<string, EvidenceRef>,
  counter: {dropped: number; unsupported: number},
  usageComplete: boolean,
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
    if (out.length < MAX_CHANGES)
      out.push({
        kind: kind as ChangeKind,
        breaking: breaking === true,
        // Yes or no about our code needs a usage site behind it; without one it is not known. No
        // also needs all the usage: with calls or sites left out, the one that applies may be among them.
        applies:
          (applies === 'yes' || (applies === 'no' && usageComplete)) &&
          known.some((id) => (refs.get(id) as EvidenceRef).kind === 'usage')
            ? applies
            : 'unknown',
        title: titleOf(title, summary.trim()),
        summary: clip(summary.trim(), MAX_SUMMARY),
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

/** `usageComplete`: whether the prompt showed all the usage the scan found (`buildPrompt`). */
export function parseLlmResponse(
  text: string,
  refs: Map<string, EvidenceRef>,
  opts: {usageComplete?: boolean} = {},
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
  const changes = changesOf(
    data.changes,
    refs,
    counter,
    opts.usageComplete ?? true,
  )
  const knownIssues = refNotes(data.knownIssues ?? [], refs, counter)
  const impact = refNotes(data.impact ?? [], refs, counter)
  if (
    typeof verdict !== 'string' ||
    !VERDICTS.has(verdict) ||
    typeof headline !== 'string' ||
    typeof recommendation !== 'string' ||
    !changes ||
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
      knownIssues,
      impact,
      recommendation: clip(recommendation),
    },
    ...counter,
  }
}
