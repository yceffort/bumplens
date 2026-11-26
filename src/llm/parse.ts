import type {EvidenceRef} from './prompt.ts'

export interface LlmResult {
  verdict: 'safe' | 'review' | 'risky'
  headline: string
  diffSummary: string[]
  knownIssues: {ref: string; note: string}[]
  impact: {ref: string; note: string}[]
  recommendation: string
}

const MAX_TEXT = 500
const MAX_ITEMS = 10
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
const clip = (value: string) =>
  value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT - 1)}…` : value

function strings(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string'))
    return null
  return value.slice(0, MAX_ITEMS).map(clip)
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

export function parseLlmResponse(
  text: string,
  refs: Map<string, EvidenceRef>,
): {result: LlmResult | null; dropped: number} {
  const counter = {dropped: 0}
  const raw = firstObject(text)
  if (!raw) return {result: null, dropped: 0}
  let data: Record<string, unknown>
  try {
    data = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return {result: null, dropped: 0}
  }
  const {verdict, headline, recommendation} = data
  const diffSummary = strings(data.diffSummary)
  const knownIssues = refNotes(data.knownIssues ?? [], refs, counter)
  const impact = refNotes(data.impact ?? [], refs, counter)
  if (
    typeof verdict !== 'string' ||
    !VERDICTS.has(verdict) ||
    typeof headline !== 'string' ||
    typeof recommendation !== 'string' ||
    !diffSummary ||
    !knownIssues ||
    !impact
  ) {
    return {result: null, dropped: counter.dropped}
  }
  return {
    result: {
      verdict: verdict as LlmResult['verdict'],
      headline: clip(headline),
      diffSummary,
      knownIssues,
      impact,
      recommendation: clip(recommendation),
    },
    dropped: counter.dropped,
  }
}
