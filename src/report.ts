import type {PackageReport, Report} from './analyze.ts'
import {type ExportChange, importDiagram, pathDiagram} from './diagrams.ts'
import type {ApiChange} from './diff/api.ts'
import type {FileCategory, FileChange} from './diff/files.ts'
import {realSpecifier} from './evidence.ts'
import {
  type LaterDeprecation,
  MESSAGES,
  type Messages,
  type Severity,
  type VulnGroup,
} from './i18n.ts'
import type {LaterOsv, Vuln} from './issues/osv.ts'
import {CHANGE_KINDS} from './llm/parse.ts'
import {
  CHANGE_EVIDENCE as CHANGE_EVIDENCE_KINDS,
  type EvidenceRef,
} from './llm/prompt.ts'
import type {Bump} from './types.ts'
import type {UsageSite} from './usage.ts'
import {
  type BlockedSource,
  compactCommand,
  type FloorReason,
  usedFor,
  type Verdict,
} from './verdict.ts'

export const MARKER = '<!-- bumplens -->'
export const COMMENT_BUDGET = 60_000
export const MAX_ROWS = 100
const MAX_LIST = 10
const MAX_ENTRY = 200
const MAX_LEADS = 5
const MAX_WHERE = 3
const MAX_MEMBERS = 3
const MAX_DECLARATION = 100
const MAX_NAME = 100
const MAX_COMMAND = 300
const WORD_BACKTRACK = 20
const MAX_DIAGRAM_FILES = 8
const MAX_DIAGRAM_EXPORTS = 8
const MAX_DIAGRAM_EDGES = 30

const SEVERITY: Record<Verdict, number> = {
  risky: 0,
  review: 1,
  unknown: 2,
  safe: 3,
}

/** Floor reasons that set a `risky` floor; the others set `review`. */
const RISKY_CODES = new Set<FloorReason['code']>([
  'export-removed',
  'vuln-introduced',
])

export interface RenderOptions {
  budget?: number
  maxRows?: number
  reportPath?: string
  /** Blob URL prefix for files in the analyzed commit, ending in `/`; usage sites link into it. */
  codeUrl?: string
  /** Mermaid diagrams in package details; the same facts stay in text when off. Default true. */
  diagrams?: boolean
}

/**
 * Neutralizes HTML, @mentions, e-mail addresses, issue references and markdown emphasis in text from
 * packages, upstream or the LLM.
 */
export function escapeText(value: string): string {
  return (
    value
      // Escape backslashes first, so text cannot pre-escape our escapes and restore syntax.
      .replace(/\\/g, '\\\\')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/(^|[^\w.])@(?=[\w-])/g, '$1@\u200b')
      // An e-mail address links as mailto: (a domain with a label starting with a letter, so
      // `axios@1.14.1` stays as it is).
      .replace(/(?<=[\w.+-])@(?=[\w-]+(?:\.[\w-]+)*\.[a-z])/gi, '@\u200b')
      // `#123`, `owner/repo#123` and `GH-123` would link to issues of the repository the comment is in.
      .replace(/#(?=\d)/g, '#\u200b')
      .replace(/\b(GH)-(?=\d)/gi, '$1-\u200b')
      // Emphasis, code, tables and link brackets: links come only from evidence refs.
      .replace(/[*_`~|[\]]/g, (ch) => `\\${ch}`)
      .replace(/(https?|ftp):\/\//gi, '$1:\u200b//')
      // Not \b: GitHub links `_www.` too, and `_` is a word character.
      .replace(/(?<![a-z\d])www\./gi, 'www\u200b.')
      // A lone CR ends a line too, and would split a table row.
      .replace(/\r\n?|\n/g, ' ')
  )
}

/** An evidence id in a sentence, with the Korean particle written right after it, if one is. */
const CITED = /\b([ACFILMRUV]\d+)\b(으로|[은는이가을를과와로](?![가-힣]))?/g
/** Particles that depend on how the word before them ends: after a final consonant, after none. */
const PARTICLES = [
  ['은', '는'],
  ['이', '가'],
  ['을', '를'],
  ['과', '와'],
  ['으로', '로'],
] as const

/**
 * The particle that fits `word`. The LLM chose it for the id (`U4는`), and the reader gets the label
 * (`src/a.ts:1`): a last digit is read by its name (1 일, 2 이), a Hangul syllable as written. After
 * anything else it stays: how a file extension or an English name is read aloud is not ours to guess.
 */
function particleFor(word: string, particle: string): string {
  const last = word.at(-1) ?? ''
  // 0 영, 1 일, 3 삼, 6 육, 7 칠, 8 팔 end in a consonant, and of those 일, 칠 and 팔 in ㄹ.
  const final = /\d/.test(last)
    ? '178'.includes(last)
      ? 8
      : '036'.includes(last)
        ? 1
        : 0
    : /[가-힣]/.test(last)
      ? (last.charCodeAt(0) - 0xac00) % 28
      : undefined
  const pair = PARTICLES.find((p) =>
    (p as readonly string[]).includes(particle),
  )
  if (final === undefined || !pair) return particle
  // 로 follows ㄹ as it follows a vowel: 1로, 3으로.
  if (pair[0] === '으로') return final === 0 || final === 8 ? '로' : '으로'
  return final === 0 ? pair[1] : pair[0]
}

/**
 * Escapes LLM prose and replaces evidence ids it mentions (A4, I1, ...) with their short labels; a
 * usage site becomes its location, linked into `codeUrl` like a cited one, except in a table cell,
 * where a pipe in a path would end the cell. A balanced code span stays a code span: markdown, HTML
 * and mentions are inert inside one. A pipe in it is escaped only in a table cell; anywhere else
 * GitHub would show the backslash.
 */
function prose(
  text: string,
  refs: EvidenceRef[],
  opts: {table?: boolean; codeUrl?: string} = {},
): string {
  const byId = new Map(refs.map((r) => [r.id, r]))
  return text
    .trim()
    .split(/(`[^`\n]+`)/)
    .map((part, i) => {
      const inner = part.slice(1, -1).replace(/\s+/g, ' ').trim()
      // A span of only spaces would become an empty pair of backticks, which joins the closing
      // backtick of the span before it and ends neither: it is escaped as text instead.
      if (i % 2 === 1 && inner)
        return opts.table ? code(inner, true) : `\`${inner}\``
      // Labels first, then the escaping over the result: a label must not complete a link with the
      // text around it (an export named `https` cited as `A1://...`). A usage site is our own
      // markup, so the text is escaped on each side of it.
      const out: string[] = []
      let plain = ''
      let last = 0
      for (const match of part.matchAll(CITED)) {
        const ref = byId.get(match[1] as string)
        if (!ref) continue
        plain += part.slice(last, match.index)
        last = match.index + match[0].length
        const particle = match[2] ? particleFor(ref.short, match[2]) : ''
        if (ref.kind === 'usage' && !opts.table) {
          out.push(escapeText(plain), usageCite(ref, opts.codeUrl))
          plain = particle
        } else plain += `${ref.short}${particle}`
      }
      out.push(escapeText(plain + part.slice(last)))
      return out.join('')
    })
    .join('')
}

/** Text that goes inside a code span: markdown is inert there, but backticks, newlines and pipes are not. */
function codeSafe(value: string, table: boolean): string {
  const safe = value.replace(/`/g, "'").replace(/\s+/g, ' ').trim()
  // In a table cell GitHub (cmark-gfm) reads a pipe after any backslash as escaped, inside a code
  // span too, and drops one backslash: one more before each pipe keeps the cell and shows the value
  // as written. Anywhere else the backslash would show. micromark ends the cell after an even run
  // instead; the comment is rendered by GitHub.
  return table ? safe.replace(/\|/g, '\\|') : safe
}

/** A code span; `table` when it goes into a table cell, where a pipe would end the cell. */
function code(value: string, table = false): string {
  return `\`${codeSafe(value, table)}\``
}

/**
 * A code span that shows the value as written, backticks included: a longer fence around it, so
 * a command substitution in an install script does not turn into quotes.
 */
function literalCode(value: string): string {
  const runs = value.match(/`+/g) ?? []
  if (runs.length === 0) return `\`${value}\``
  const fence = '`'.repeat(Math.max(...runs.map((r) => r.length)) + 1)
  // One space inside each fence, which GitHub drops, so a backtick at either end stays content.
  return `${fence} ${value} ${fence}`
}

function html(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * `<summary>` is raw HTML, where markdown is not read: our code spans become `<code>` and every part
 * is HTML-escaped, so a package value cannot close the tag or show markdown escapes.
 */
function summaryHtml(markdown: string): string {
  return markdown
    .split(/(`[^`]*`)/)
    .map((part) =>
      part.length >= 2 && part.startsWith('`') && part.endsWith('`')
        ? `<code>${html(part.slice(1, -1).replace(/\\\|/g, '|'))}</code>`
        : html(part),
    )
    .join('')
}

function clip(value: string, max: number): string {
  const chars = Array.from(value)
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : value
}

/** Makes the package-controlled values a floor reason carries safe for the sentence they go into. */
function safeReason(reason: FloorReason, advisories: Vuln[] = []): FloorReason {
  switch (reason.code) {
    case 'export-removed':
    case 'export-changed':
      // Shown in table cells as well as lists: escaped for a cell. An export name has no pipe.
      return {...reason, name: codeSafe(clip(reason.name, MAX_NAME), true)}
    case 'entry-removed':
      return {
        ...reason,
        specifier: codeSafe(clip(reason.specifier, MAX_NAME), true),
      }
    // Linked where the caller hands over the advisories: a spelled-out reason, never a cell's count.
    case 'vuln-introduced':
    case 'vuln-remaining':
      return {
        ...reason,
        ids: reason.ids.map((id) => {
          const url = advisories.find((v) => v.id === id)?.url
          return url ? link(id, url) : escapeText(id)
        }),
      }
    case 'deprecated':
      return {...reason, message: escapeText(clip(reason.message, MAX_ENTRY))}
    // The command goes only into the checks, where it is shown on its own.
    case 'install-script':
      return reason
    // The URLs go only into the full reason, never into a table cell.
    case 'repository-changed':
      return {
        ...reason,
        ...(reason.from
          ? {from: clip(codeSafe(reason.from, false), MAX_NAME)}
          : {}),
        ...(reason.to ? {to: clip(codeSafe(reason.to, false), MAX_NAME)} : {}),
      }
  }
}

function link(label: string, url?: string): string {
  const text = escapeText(label).replace(/[[\]]/g, '').trim()
  return url?.startsWith('https://') ? `[${text}](${url})` : text
}

function versions(bump: Bump): string {
  return `${bump.from ?? '-'} → ${bump.to ?? '-'}`
}

function kindCell(bump: Bump, m: Messages): string {
  const scope = `${bump.direct ? m.direct : m.transitive}${bump.dev ? m.devMark : ''}`
  const change = bump.change === 'none' ? m.kind[bump.kind] : bump.change
  return `${scope}, ${change}`
}

function capped<T>(items: T[], render: (item: T) => string): string[] {
  const lines = items.slice(0, MAX_LIST).map(render)
  if (items.length > MAX_LIST) lines.push(`  - … +${items.length - MAX_LIST}`)
  return lines
}

/** Encodes a repository path for a markdown link: parentheses too, which would end the destination. */
export function encodePath(path: string): string {
  return path
    .split('/')
    .map((segment) =>
      encodeURIComponent(segment).replace(
        /[()]/g,
        (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join('/')
}

function siteLink(
  site: Pick<UsageSite, 'file' | 'line'>,
  codeUrl?: string,
): string {
  const label = code(`${site.file}:${site.line}`)
  if (!codeUrl) return label
  return `[${label}](${codeUrl}${encodePath(site.file)}#L${site.line})`
}

/** A usage site the LLM cited, by its evidence ref: linked like the sites the rules name. */
function usageCite(ref: EvidenceRef, codeUrl?: string): string {
  const location = ref.location ?? ref.short
  const at = location.lastIndexOf(':')
  const line = Number(location.slice(at + 1))
  return at > 0 && Number.isInteger(line)
    ? siteLink({file: location.slice(0, at), line}, codeUrl)
    : code(location)
}

function where(sites: UsageSite[], m: Messages, codeUrl?: string): string {
  if (sites.length === 0) return m.whereUnknown
  const shown = sites.slice(0, MAX_WHERE).map((s) => siteLink(s, codeUrl))
  if (sites.length > MAX_WHERE)
    shown.push(m.whereMore(sites.length - MAX_WHERE))
  return shown.join(', ')
}

/** Listed usage sites that reach `specifier` (a real package specifier) and, if given, use `name`. */
function sitesFor(
  p: PackageReport,
  specifier: string,
  name?: string,
): UsageSite[] {
  const e = p.evidence
  return e.usage.sites.filter(
    (s) =>
      realSpecifier(s.specifier, e.bump.importNames, e.bump.name) ===
        specifier &&
      (name === undefined ||
        s.imported.includes(name) ||
        s.members.includes(name)),
  )
}

function laterDeprecation(later: LaterOsv): LaterDeprecation {
  if (later.cleanDeprecated)
    return {
      kind: 'deprecated',
      message: escapeText(clip(later.cleanDeprecated, MAX_ENTRY)),
    }
  return later.cleanChecked === false ? {kind: 'unknown'} : {kind: 'none'}
}

function severityOf(v: Vuln): Severity {
  const value = v.severity?.toUpperCase()
  if (value === 'MEDIUM') return 'MODERATE'
  return value === 'CRITICAL' ||
    value === 'HIGH' ||
    value === 'MODERATE' ||
    value === 'LOW'
    ? value
    : 'unknown'
}

const SEVERITIES: Severity[] = [
  'CRITICAL',
  'HIGH',
  'MODERATE',
  'LOW',
  'unknown',
]

function breakdown(list: Vuln[], m: Messages): string {
  return SEVERITIES.map((level) => {
    const count = list.filter((v) => severityOf(v) === level).length
    return count > 0
      ? `${level === 'unknown' ? m.severityUnknown : level} ${count}`
      : ''
  })
    .filter(Boolean)
    .join(', ')
}

interface Lead {
  /** Where the verdict comes from. */
  source: 'deterministic' | 'llm' | 'blocked' | 'none'
  /** The strongest deterministic reason, shown whatever the source. */
  reason?: FloorReason
  /** Other deterministic reasons. */
  more: number
  blocked: BlockedSource[]
  /** The LLM was not asked: the package was past the limit on LLM calls. */
  skipped: boolean
}

const levelOf = (r: FloorReason) =>
  RISKY_CODES.has(r.code) ? 'risky' : 'review'

/**
 * What a non-safe verdict rests on: the strongest deterministic reason, the failed sources that
 * ruled out safe, and whether the LLM rated higher than any deterministic reason.
 */
function leadOf(p: PackageReport): Lead | null {
  if (p.verdict === 'safe') return null
  const reason = p.reasons.find((r) => levelOf(r) === 'risky') ?? p.reasons[0]
  const base = {
    ...(reason ? {reason} : {}),
    more: Math.max(0, p.reasons.length - 1),
    blocked: p.safeBlocked,
    skipped: Boolean(p.llmSkipped),
  }
  if (p.verdict === 'unknown') return {source: 'none', ...base}
  if (reason && levelOf(reason) === p.verdict)
    return {source: 'deterministic', ...base}
  // Failed collection is the source only when it is what lifted the LLM's safe to review.
  if (
    !reason &&
    p.verdict === 'review' &&
    p.safeBlocked.length > 0 &&
    p.llm?.verdict === 'safe'
  )
    return {source: 'blocked', ...base}
  return {source: 'llm', ...base}
}

/** The advisories a vulnerability reason names: those the target version is affected by. */
function affecting(p: PackageReport): Vuln[] {
  return [...p.evidence.osv.toOnly, ...p.evidence.osv.both]
}

function blockedNames(sources: BlockedSource[], m: Messages): string {
  return sources.map((s) => m.sources[s]).join(', ')
}

function leadText(
  lead: Lead,
  m: Messages,
  short: boolean,
  advisories: Vuln[] = [],
): string {
  const reason = lead.reason
    ? `${(short ? m.reasonShort : m.reason)(safeReason(lead.reason, advisories))}${lead.more > 0 ? m.more(lead.more) : ''}`
    : null
  const blocked = lead.blocked.length > 0 ? blockedNames(lead.blocked, m) : null
  switch (lead.source) {
    case 'deterministic':
      return short ? (reason as string) : `${reason} (${m.sourceDeterministic})`
    case 'llm':
      return m.leadLlm(reason, blocked)
    case 'blocked':
      return m.leadBlocked(blocked as string)
    case 'none':
      return m.leadNone(blocked, lead.skipped)
  }
}

function sourceStatuses(p: PackageReport, m: Messages): [string, string][] {
  const e = p.evidence
  return [
    [m.sources.tarball, e.tarball.status],
    [m.sources.files, e.files.status],
    [m.sources.api, e.api.status],
    [m.sources.usage, e.usage.status],
    [m.sources.osv, e.osv.status],
    [m.sources.registry, e.registry.status],
    [m.sources.upstream, e.upstream.status],
    [m.sources.issues, e.upstream.issuesStatus],
  ]
}

/** The table cell lists only failed or partial sources, so it stays visible even when details are cut. */
function evidenceCell(p: PackageReport, m: Messages): string {
  // Usage is off by design for transitive bumps; every other source that is not ok is shown.
  const problems = sourceStatuses(p, m).filter(
    ([name, status]) =>
      status !== 'ok' &&
      !(status === 'disabled' && name === m.sources.usage && !p.bump.direct),
  )
  return problems.length === 0
    ? m.evidenceOk
    : problems
        .map(
          ([name, status]) =>
            `${name} ${m.status[status as keyof Messages['status']]}`,
        )
        .join(', ')
}

function statusLine(p: PackageReport, m: Messages): string {
  return `**${m.evidenceStatus}**: ${sourceStatuses(p, m)
    .map(
      ([name, status]) =>
        `${name} ${m.status[status as keyof Messages['status']]}`,
    )
    .join(', ')}`
}

function signal(reason: FloorReason): string {
  return RISKY_CODES.has(reason.code) ? '🔴' : '🟡'
}

/**
 * The conditions a change holds under. `both` means import and require read the same types, which
 * leaves nothing to tell apart: it is not said.
 */
function conditionsText(conditions: string[]): string {
  return conditions.filter((c) => c !== 'both').join(', ')
}

function importerName(importer: string, m: Messages, table = false): string {
  return importer === '.' ? m.rootImporter : code(importer, table)
}

function pathText(path: string[], m: Messages, table = false): string {
  return path
    .map((step, i) =>
      i === 0
        ? importerName(step, m, table)
        : code(clip(step, MAX_NAME), table),
    )
    .join(' → ')
}

/** Why a transitive package is in the tree: every chain as text, and as a graph when diagrams are on. */
function pathsSection(
  p: PackageReport,
  m: Messages,
  diagrams: boolean,
): string[] {
  const paths = p.bump.paths ?? []
  if (paths.length === 0) return []
  const lines = ['', `### ${m.pathsTitle}`, '']
  if (diagrams) {
    lines.push(
      pathDiagram(paths, (step, index, last) =>
        index === 0
          ? importerName(step, m).replace(/`/g, '')
          : last
            ? `${p.bump.name} ${versions(p.bump)}`
            : step,
      ),
      '',
    )
  }
  lines.push(...paths.map((path) => `- ${pathText(path, m)}`))
  return lines
}

/**
 * Which of our files import which changed exports, when the changes reach two files or more (for one
 * file the checks say the same thing faster). Always written as a list; also drawn when diagrams
 * are on. Exports are told apart by specifier as well as name: `p/a` and `p/b` can both have a
 * `default`.
 */
function relationSection(
  p: PackageReport,
  m: Messages,
  diagrams: boolean,
): string[] {
  const e = p.evidence
  const rank: Record<ExportChange, number> = {removed: 0, changed: 1, via: 2}
  const changes = usedChanges(p)
  // One node per distinct change: the same export can be removed under import and only redeclared
  // under require, and those must not merge. Which condition a file resolves with cannot be read
  // from its syntax (a TypeScript `import` compiled to CommonJS uses require), so a file is linked
  // to every change of the export it uses.
  const exports = new Map<
    string,
    {name: string; specifier: string; kind: ExportChange; conditions: string[]}
  >()
  const perName = new Map<string, number>()
  for (const {specifier, change, conditions} of changes) {
    const key = `${specifier}\0${change.name}\0${conditions.join(',')}`
    const kind: ExportChange =
      change.kind === 'removed' ? 'removed' : change.via ? 'via' : 'changed'
    const seen = exports.get(key)
    if (!seen || rank[kind] < rank[seen.kind])
      exports.set(key, {name: change.name, specifier, kind, conditions})
    const named = `${specifier}\0${change.name}`
    if (!seen) perName.set(named, (perName.get(named) ?? 0) + 1)
  }
  const byFile = new Map<string, Set<string>>()
  for (const site of e.usage.sites) {
    const spec = realSpecifier(site.specifier, e.bump.importNames, e.bump.name)
    for (const [key, x] of exports) {
      if (x.specifier !== spec) continue
      if (!site.imported.includes(x.name) && !site.members.includes(x.name))
        continue
      let keys = byFile.get(site.file)
      if (!keys) byFile.set(site.file, (keys = new Set()))
      keys.add(key)
    }
  }
  if (byFile.size < 2) return []
  const label = (key: string) => {
    const x = exports.get(key) as {
      name: string
      specifier: string
      conditions: string[]
    }
    const name = clip(x.name, MAX_NAME)
    const base =
      x.specifier === e.bump.name
        ? name
        : `${clip(x.specifier, MAX_NAME)} ${name}`
    // Name the conditions only where one export changed differently under each.
    return (perName.get(`${x.specifier}\0${x.name}`) ?? 0) > 1
      ? `${base} [${x.conditions.join(', ')}]`
      : base
  }
  // The drawing and the list share one order, so whatever is drawn is also in the list.
  const order = (a: string, b: string) =>
    rank[(exports.get(a) as {kind: ExportChange}).kind] -
      rank[(exports.get(b) as {kind: ExportChange}).kind] ||
    label(a).localeCompare(label(b))
  const byWeight = (a: [string, Set<string>], b: [string, Set<string>]) =>
    b[1].size - a[1].size || a[0].localeCompare(b[0])
  const lines = ['', `### ${m.relationTitle}`, '']

  if (diagrams) {
    // Exports by rank, but when they all sit in one file, trade the lowest one for the best export
    // of another file so the drawing still relates two files.
    const ranked = [...exports.keys()].sort(order)
    const picked = ranked.slice(0, MAX_DIAGRAM_EXPORTS)
    const linkedFiles = () =>
      [...byFile.values()].filter((keys) => picked.some((k) => keys.has(k)))
        .length
    if (linkedFiles() < 2) {
      const other = ranked.find(
        (key) =>
          !picked.includes(key) &&
          [...byFile.values()].some(
            (keys) => keys.has(key) && !picked.some((k) => keys.has(k)),
          ),
      )
      if (other) {
        if (picked.length >= MAX_DIAGRAM_EXPORTS) picked.pop()
        picked.push(other)
      }
    }
    const shownExports = [...exports]
      .filter(([key]) => picked.includes(key))
      .sort(([a], [b]) => order(a, b))
    const shownKeys = new Set(shownExports.map(([key]) => key))
    // Keep only links to drawn exports before choosing files, so no chosen file ends up unlinked.
    const linked = [...byFile]
      .map(([file, keys]): [string, Set<string>] => [
        file,
        new Set([...keys].filter((k) => shownKeys.has(k))),
      ])
      .filter(([, keys]) => keys.size > 0)
      .sort(byWeight)
      .slice(0, MAX_DIAGRAM_FILES)
    const files: {file: string; keys: string[]}[] = []
    let edges = 0
    for (const [file, keys] of linked) {
      const kept = [...keys].slice(0, Math.max(0, MAX_DIAGRAM_EDGES - edges))
      if (kept.length === 0) break
      edges += kept.length
      files.push({file, keys: kept})
    }
    if (files.length >= 2) {
      const totalEdges = [...byFile.values()].reduce((n, k) => n + k.size, 0)
      lines.push(
        importDiagram({
          exports: shownExports.map(([key, x]) => ({
            key,
            name: label(key),
            kind: x.kind,
          })),
          files,
          ours: m.ourCode,
          pkg: `${p.bump.name} ${versions(p.bump)}`,
          kind: m.relationKind,
        }),
        '',
      )
      if (
        files.length < byFile.size ||
        shownExports.length < exports.size ||
        edges < totalEdges
      )
        lines.push(
          m.diagramCap(
            {shown: files.length, total: byFile.size},
            {shown: shownExports.length, total: exports.size},
            {shown: edges, total: totalEdges},
          ),
          '',
        )
    }
  }
  // The same relation in text, so turning diagrams off or a capped drawing loses nothing.
  for (const [file, keys] of [...byFile].sort(byWeight)) {
    const names = [...keys]
      .sort(order)
      .slice(0, MAX_LIST)
      .map(
        (key) =>
          `${code(label(key))} ${m.relationKind[(exports.get(key) as {kind: ExportChange}).kind]}`,
      )
    if (keys.size > MAX_LIST) names.push(m.more(keys.size - MAX_LIST).trim())
    lines.push(`- ${code(file)}: ${names.join(', ')}`)
  }
  return lines
}

/** One row per axis the user asked about: what changed, known issues, and our code. */
function axes(p: PackageReport, m: Messages): string[] {
  const e = p.evidence
  const reasonsFor = (codes: FloorReason['code'][]) => {
    const matching = p.reasons.filter((r) => codes.includes(r.code))
    const shown = matching
      .slice(0, MAX_WHERE)
      .map((r) => `${signal(r)} ${m.reasonShort(safeReason(r))}`)
    if (matching.length > MAX_WHERE)
      shown.push(m.more(matching.length - MAX_WHERE).trim())
    return shown
  }
  const blockedFor = (sources: BlockedSource[]) => {
    const failed = p.safeBlocked.filter((s) => sources.includes(s))
    return failed.length > 0
      ? [`⚪ ${m.leadBlocked(blockedNames(failed, m))}`]
      : []
  }
  const cell = (signals: string[]) =>
    signals.length > 0 ? signals.join(', ') : m.noReason
  const note = (source: string, status: string) =>
    status === 'ok'
      ? []
      : [`${source} ${m.status[status as keyof Messages['status']]}`]

  const diffScope: string[] = [...note(m.sources.tarball, e.tarball.status)]
  if (e.files.status !== 'failed' && e.files.status !== 'disabled') {
    diffScope.push(
      m.filesScope(
        e.files.files.length,
        e.files.files.filter((f) => f.change === 'added').length,
        e.files.files.filter((f) => f.change === 'removed').length,
      ),
    )
  }
  const byCategory = (
    ['code', 'bundle', 'types', 'docs', 'test', 'other'] as FileCategory[]
  )
    .map(
      (c) => [c, e.files.files.filter((f) => f.category === c).length] as const,
    )
    .filter(([, count]) => count > 0)
  if (byCategory.length > 0)
    diffScope.push(
      byCategory.map(([c, count]) => `${m.category[c]} ${count}`).join(', '),
    )
  diffScope.push(...note(m.sources.files, e.files.status))
  const apiParts = e.api.diffs.flatMap((d) =>
    d.status === 'entry-removed'
      ? [
          m.apiEntryRemoved(
            code(d.specifier, true),
            conditionsText([d.condition]),
          ),
        ]
      : d.changes.length > 0
        ? [
            m.apiScope(
              code(d.specifier, true),
              conditionsText([d.condition]),
              d.changes.length,
            ),
          ]
        : [],
  )
  if (apiParts.length > 0) {
    diffScope.push(...apiParts.slice(0, MAX_WHERE))
    if (apiParts.length > MAX_WHERE)
      diffScope.push(m.more(apiParts.length - MAX_WHERE).trim())
  } else if (e.api.status === 'ok' || e.api.status === 'partial')
    diffScope.push(
      e.api.diffs.length > 0 && e.api.diffs.every((d) => d.status === 'none')
        ? m.apiNoTypes
        : m.apiNoChanges,
    )
  diffScope.push(...note(m.sources.api, e.api.status))
  if (e.manifest.length > 0) diffScope.push(m.manifestScope(e.manifest.length))
  if (e.files.excerpts.length > 0) {
    diffScope.push(
      m.excerptScope(
        e.files.excerpts.reduce((n, x) => n + x.patch.length, 0),
        e.files.excerpts.length,
      ),
    )
    if (p.llm)
      diffScope.push(m.llmExcerpts(p.promptExcerpts, p.promptExcerptsCut ?? 0))
  }
  if (p.llm) diffScope.push(m.llmChangeCount(p.llm.changes.length))
  const diffSignals = [
    ...reasonsFor(['install-script']),
    ...blockedFor(['tarball', 'files', 'api']),
  ]

  const osv = e.osv
  const issuesScope: string[] = []
  if (osv.status === 'ok' || osv.status === 'partial') {
    const total = osv.fromOnly.length + osv.both.length + osv.toOnly.length
    issuesScope.push(m.osvScope(total, osv.detailed, osv.fromOnly.length))
  }
  issuesScope.push(...note(m.sources.osv, osv.status))
  if (e.later?.status === 'ok' && e.later.checked.length > 0)
    issuesScope.push(
      m.laterScope(
        e.later.checked.length,
        e.later.total,
        e.later.clean ? code(e.later.clean, true) : null,
      ),
    )
  if (e.upstream.issuesStatus === 'ok' || e.upstream.issuesStatus === 'partial')
    issuesScope.push(m.issuesScope(e.upstream.issues.length))
  issuesScope.push(...note(m.sources.issues, e.upstream.issuesStatus))
  if (e.upstream.range.length > 0)
    issuesScope.push(m.releasesScope(e.upstream.range.length))
  issuesScope.push(...note(m.sources.upstream, e.upstream.status))
  if (e.registry.status !== 'failed' && !e.registry.deprecated)
    issuesScope.push(m.notDeprecated)
  issuesScope.push(...note(m.sources.registry, e.registry.status))

  let codeSignals: string[]
  let codeScope: string[]
  if (!e.bump.direct) {
    codeSignals = [m.transitiveCode]
    const shortest = e.bump.paths?.[0]
    codeScope = shortest
      ? [m.shortestPath(pathText(shortest, m, true))]
      : e.bump.dependents.length > 0
        ? [
            m.dependentsScope(
              e.bump.dependents
                .slice(0, MAX_WHERE)
                .map((d) => code(d, true))
                .join(', ') +
                (e.bump.dependents.length > MAX_WHERE
                  ? ` ${m.whereMore(e.bump.dependents.length - MAX_WHERE)}`
                  : ''),
            ),
          ]
        : []
  } else {
    codeSignals = [
      ...reasonsFor(['export-removed', 'export-changed', 'entry-removed']),
      ...blockedFor(['usage']),
    ]
    // Match the specifier as well as the name: `p/a` changing `run` says nothing about `p/b`.
    const changes = usedChanges(p)
    const hits = e.usage.sites.filter((s) => {
      const spec = realSpecifier(s.specifier, e.bump.importNames, e.bump.name)
      return changes.some(
        (c) =>
          c.specifier === spec &&
          (s.imported.includes(c.change.name) ||
            s.members.includes(c.change.name)),
      )
    }).length
    codeScope =
      e.usage.status === 'disabled'
        ? [`${m.sources.usage} ${m.status.disabled}`]
        : [
            m.codeScope(
              e.usage.total,
              e.usage.sites.length,
              new Set(e.usage.sites.map((s) => s.file)).size,
              hits,
            ),
            ...(e.usage.scripts?.length
              ? [
                  m.scriptsScope(
                    e.usage.scripts.length + (e.usage.scriptsOmitted ?? 0),
                  ),
                ]
              : []),
            ...note(m.sources.usage, e.usage.status),
          ]
  }

  const row = (axis: string, signals: string[], scope: string[]) =>
    `| ${axis} | ${cell(signals)} | ${scope.length > 0 ? scope.join(', ') : '-'} |`
  return [
    `| ${m.axisHeaders.join(' | ')} |`,
    '|---|---|---|',
    row(
      m.axes.diff,
      diffSignals.length > 0 ? diffSignals : [m.noInstallScript],
      diffScope,
    ),
    row(
      m.axes.issues,
      [
        ...reasonsFor([
          'vuln-introduced',
          'vuln-remaining',
          'deprecated',
          'repository-changed',
        ]),
        ...blockedFor(['osv']),
      ],
      issuesScope,
    ),
    row(m.axes.code, codeSignals, codeScope),
  ]
}

/** Before and after, cut from just ahead of where they first differ so long declarations stay comparable. */
function beforeAfter(before: string, after: string): string {
  const a = Array.from(before.replace(/\s+/g, ' ').trim())
  const b = Array.from(after.replace(/\s+/g, ' ').trim())
  let same = 0
  while (same < a.length && same < b.length && a[same] === b[same]) same++
  let start = Math.max(0, same - Math.floor(MAX_DECLARATION / 3))
  // Begin at a word so the cut reads as code, but never move back so far that the difference falls
  // outside the excerpt: a long token without spaces keeps the plain cut.
  const space = start > 0 ? a.lastIndexOf(' ', start) : -1
  if (space >= start - WORD_BACKTRACK) start = space + 1
  const cut = (chars: string[]) =>
    code(
      `${start > 0 ? '…' : ''}${clip(chars.slice(start).join(''), MAX_DECLARATION)}`,
    )
  return `${cut(a)} → ${cut(b)}`
}

/** A declaration up to its body: `export type`, modifiers, type parameters and heritage. */
function declarationHead(text: string): string {
  return (text.replace(/\s+/g, ' ').split('{')[0] as string).trim()
}

/** What changed in a declaration; the members named in `first` are shown before the others. */
function declaration(
  change: ApiChange,
  m: Messages,
  first?: Set<string>,
): string {
  if (change.members?.length) {
    // Member changes do not show a change to the declaration itself, such as becoming type-only.
    const heads =
      change.before &&
      change.after &&
      declarationHead(change.before) !== declarationHead(change.after)
        ? [
            beforeAfter(
              declarationHead(change.before),
              declarationHead(change.after),
            ),
          ]
        : []
    const members = first
      ? [
          ...change.members.filter((member) => first.has(member.name)),
          ...change.members.filter((member) => !first.has(member.name)),
        ]
      : change.members
    const shown = members.slice(0, MAX_MEMBERS).map((member) => {
      const name = `${code(clip(member.name, MAX_NAME))} ${m.memberKind[member.kind]}`
      if (member.kind === 'changed' && member.before && member.after)
        return `${name} (${beforeAfter(member.before, member.after)})`
      // An added required member and an added optional one differ only in their declaration.
      const text = member.kind === 'added' ? member.after : member.before
      return text
        ? `${name} (${code(clip(text.replace(/\s+/g, ' '), MAX_DECLARATION))})`
        : name
    })
    if (change.members.length > MAX_MEMBERS)
      shown.push(m.more(change.members.length - MAX_MEMBERS).trim())
    return [...heads, ...shown].join(', ')
  }
  return change.before && change.after
    ? beforeAfter(change.before, change.after)
    : ''
}

interface UsedChange {
  specifier: string
  change: ApiChange
  conditions: string[]
}

/**
 * Removed or redeclared exports that our code uses, one entry per distinct change: the same change in
 * the import and require conditions is merged, different ones are kept apart. Removals come first,
 * then redeclarations, then changes only through referenced types.
 *
 * When our files all read the package under one condition (`usage.condition`), a change under the
 * other one is `folded` away where the same export changed under ours too: it would say twice that
 * the export changed, once for types our files do not read. An export that changed under the other
 * condition alone stays, since the floor names it and nothing else would explain it.
 */
function usedChangesOf(p: PackageReport): {
  changes: UsedChange[]
  folded: number
} {
  const all = allUsedChanges(p)
  const ours = p.evidence.usage.condition
  if (!ours) return {changes: all, folded: 0}
  const read = (c: UsedChange) =>
    c.conditions.some((condition) => condition === ours || condition === 'both')
  const key = (c: UsedChange) => `${c.specifier}\0${c.change.name}`
  const shown = new Set(all.filter(read).map(key))
  const changes = all.filter((c) => read(c) || !shown.has(key(c)))
  return {changes, folded: all.length - changes.length}
}

function usedChanges(p: PackageReport): UsedChange[] {
  return usedChangesOf(p).changes
}

function allUsedChanges(p: PackageReport): UsedChange[] {
  const e = p.evidence
  if (!e.bump.direct || e.usage.status === 'disabled') return []
  const byChange = new Map<string, UsedChange>()
  for (const diff of e.api.diffs) {
    const used = usedFor(e, diff.specifier)
    if (!used) continue
    for (const change of diff.changes) {
      if (!used.has(change.name)) continue
      if (change.kind !== 'removed' && change.kind !== 'changed') continue
      const key = JSON.stringify([diff.specifier, change])
      const seen = byChange.get(key)
      if (seen) seen.conditions.push(diff.condition)
      else
        byChange.set(key, {
          specifier: diff.specifier,
          change,
          conditions: [diff.condition],
        })
    }
  }
  const rank = (c: ApiChange) => (c.kind === 'removed' ? 0 : c.via ? 2 : 1)
  return [...byChange.values()].sort((a, b) => rank(a.change) - rank(b.change))
}

/** Deterministic follow-ups: each floor reason turned into what to look at, with links to our code. */
/** Vulnerabilities the new version brings in. */
function introduced(p: PackageReport, m: Messages): string[] {
  const list = p.evidence.osv.toOnly
  return [
    ...list
      .slice(0, MAX_LIST)
      .map((v) =>
        m.checkIntroduced(
          `${link(v.id, v.url)}${v.severity ? ` (${escapeText(v.severity)})` : ''}${v.summary ? `: ${escapeText(clip(v.summary, MAX_ENTRY))}` : ''}`,
        ),
      ),
    ...(list.length > MAX_LIST ? [`… +${list.length - MAX_LIST}`] : []),
  ]
}

/** An install script added or changed, a repository that moved: what to check for each. */
function supplyChain(p: PackageReport, m: Messages): string[] {
  return p.reasons.flatMap((r) => {
    if (r.code === 'install-script') {
      // Compacted before the cut, so padding cannot hide what follows it; a line break, which a
      // code span would show as a space, is written `\n` as in package.json.
      const command = compactCommand(r.command).replace(/\n/g, '\\n')
      const length = Array.from(command).length
      return [
        m.checkInstallScript(
          code(r.script),
          r.kind,
          literalCode(clip(command, MAX_COMMAND)),
          length > MAX_COMMAND ? length : null,
        ),
      ]
    }
    if (r.code === 'repository-changed')
      return [
        m.checkRepository(
          r.from ? code(clip(r.from, MAX_NAME)) : null,
          r.to ? code(clip(r.to, MAX_NAME)) : null,
        ),
      ]
    return []
  })
}

/**
 * What the rules find that weighs on merging whatever the LLM says: new vulnerabilities, a
 * deprecated version, install scripts and a moved repository, sources that failed.
 */
function alerts(p: PackageReport, m: Messages): string[] {
  return [
    ...introduced(p, m),
    ...(p.evidence.registry.deprecated
      ? [
          m.checkDeprecated(
            escapeText(clip(p.evidence.registry.deprecated, MAX_ENTRY)),
          ),
        ]
      : []),
    ...supplyChain(p, m),
    ...p.safeBlocked.map((source) => m.checkBlocked(m.sources[source])),
  ]
}

/**
 * The members our code takes from the named import `name` of `specifier` (`z.object`), or null when
 * the scan saw none; `open` when the import is also used whole, so that any member may be taken.
 * Like `usedFor`, by the real specifier.
 */
function takenFrom(
  e: PackageReport['evidence'],
  specifier: string,
  name: string,
): {members: string[]; open: boolean} | null {
  // An import named `toString` must not find what every object has.
  const own = (names: Record<string, string[]>, key: string) =>
    Object.hasOwn(names, key) ? (names[key] as string[]) : []
  const used = Object.entries(e.usage.usedMembers ?? {}).filter(
    ([spec]) =>
      realSpecifier(spec, e.bump.importNames, e.bump.name) === specifier,
  )
  const taken = new Set(used.flatMap(([, names]) => own(names, name)))
  if (taken.size === 0) return null
  // Used whole itself, or the package held whole somewhere (a namespace, a re-export).
  const whole = used.some(([, names]) => own(names, '*').length > 0)
  const open = taken.delete('*') || whole
  return {members: [...taken].sort(), open}
}

function checks(p: PackageReport, m: Messages, codeUrl?: string): string[] {
  const e = p.evidence
  // A removal is an item of its own: its code has to change. Changed declarations all end in the
  // same thing to do, which is said once when there are several.
  const api: {text: string; advice?: string}[] = []
  const {changes, folded} = usedChangesOf(p)
  for (const {change, specifier, conditions} of changes) {
    const at = where(sitesFor(p, specifier, change.name), m, codeUrl)
    const name = code(clip(change.name, MAX_NAME))
    if (change.kind === 'removed')
      api.push({
        text: m.checkRemoved(
          name,
          conditionsText(conditions),
          change.before
            ? code(clip(change.before.replace(/\s+/g, ' '), MAX_DECLARATION))
            : '',
          at,
        ),
      })
    else if (change.via)
      api.push({
        advice: m.adviceVia,
        text: m.checkVia(
          name,
          conditionsText(conditions),
          escapeText(
            change.via.slice(0, MAX_WHERE).join(', ') +
              (change.via.length > MAX_WHERE
                ? m.more(change.via.length - MAX_WHERE)
                : ''),
          ),
          at,
          // What changed in them, where both sides are known: the names alone cannot be acted on.
          (change.viaDetails ?? [])
            .flatMap((v) => {
              if (!v.before || !v.after) return []
              // A code span shows runs of whitespace as one space: sides that differ only there
              // would read as the same text twice, so they are named and not shown.
              const flat = (text: string) => text.replace(/\s+/g, ' ').trim()
              return flat(v.before) === flat(v.after)
                ? []
                : [
                    `${code(clip(v.name, MAX_NAME))} (${beforeAfter(v.before, v.after)})`,
                  ]
            })
            .slice(0, MAX_MEMBERS)
            .join(', '),
        ),
      })
    else {
      // The exports of a namespace are taken through the import (`z.object`), so the scan knows
      // which ones our code takes. A class is used through its instances: nothing is said of it.
      const taken =
        change.namespace && change.members
          ? takenFrom(e, specifier, change.name)
          : null
      const list = (names: string[]) =>
        names
          .slice(0, MAX_WHERE)
          .map((n) => code(clip(n, MAX_NAME)))
          .join(', ') +
        (names.length > MAX_WHERE ? m.more(names.length - MAX_WHERE) : '')
      const changed = (change.members ?? [])
        .map((member) => member.name)
        .filter((member) => taken?.members.includes(member))
      api.push({
        advice: m.adviceChanged,
        text: m.checkChanged(
          name,
          conditionsText(conditions),
          declaration(change, m, taken ? new Set(taken.members) : undefined),
          at,
          // That none of the changed members is taken can be said only when every use of the
          // import was seen to take a member: passed on whole, or in a file the scan could not
          // read, any of them may be.
          taken &&
            (changed.length > 0 ||
              (!taken.open &&
                taken.members.length > 0 &&
                e.usage.status === 'ok'))
            ? m.takenMembers(list(changed), list(taken.members))
            : '',
        ),
      })
    }
  }
  // Long API lists are capped on their own, so they never push vulnerabilities or failures out.
  const listed = api.slice(0, MAX_LIST)
  const more = api.length > MAX_LIST ? [`… +${api.length - MAX_LIST}`] : []
  const typed = api.filter((item) => item.advice)
  const out =
    typed.length > 1
      ? [
          ...listed.filter((item) => !item.advice).map((item) => item.text),
          [
            m.checkTypes(typed.length),
            ...listed.filter((item) => item.advice).map((item) => item.text),
            ...more,
          ].join('\n  - '),
        ]
      : [
          ...listed.map((item) =>
            item.advice ? `${item.text} ${item.advice}` : item.text,
          ),
          ...more,
        ]
  if (folded > 0 && e.usage.condition)
    out.push(
      m.checkCondition(
        e.usage.condition,
        e.usage.condition === 'import' ? 'require' : 'import',
        folded,
      ),
    )
  if (e.bump.direct && e.usage.status !== 'disabled') {
    for (const r of p.reasons) {
      if (r.code !== 'entry-removed') continue
      out.push(
        m.checkEntry(
          code(clip(r.specifier, MAX_NAME)),
          conditionsText([r.condition]),
          where(sitesFor(p, r.specifier), m, codeUrl),
        ),
      )
    }
  }
  out.push(...introduced(p, m))

  if (e.osv.both.length > 0)
    out.push(m.checkRemaining(e.osv.both.length, breakdown(e.osv.both, m)))
  if (e.later?.status === 'failed') out.push(m.checkLaterFailed)
  else if (e.later?.clean)
    out.push(
      m.checkLaterClean(
        code(e.later.clean),
        e.later.checked.length,
        laterDeprecation(e.later),
      ),
    )
  else if (e.later && e.later.checked.length > 0)
    out.push(m.checkLaterNone(e.later.checked.length, e.later.total))
  if (e.registry.deprecated)
    out.push(
      m.checkDeprecated(escapeText(clip(e.registry.deprecated, MAX_ENTRY))),
    )
  out.push(...supplyChain(p, m))
  for (const source of p.safeBlocked)
    out.push(m.checkBlocked(m.sources[source]))
  if (leadOf(p)?.source === 'llm') out.push(m.checkLlm)
  return out.length > 0 ? out.map((line) => `- ${line}`) : [m.noChecks]
}

/**
 * The release notes in the range as links, oldest first. When they do not all fit, the newest ones
 * and how many there are in all: the notes of the target version are the ones to read first.
 */
function releasesLine(p: PackageReport, m: Messages, cuts: boolean): string {
  const range = p.evidence.upstream.range
  const shown = range.slice(-MAX_LIST)
  return `- **${m.releasesInRange(shown.length, range.length)}**: ${shown
    .map(
      (r) => `${link(r.tag, r.url)}${cuts && r.truncated ? ` ${m.cut}` : ''}`,
    )
    .join(', ')}`
}

function severityTable(p: PackageReport, m: Messages): string[] {
  const osv = p.evidence.osv
  const groups: [VulnGroup, Vuln[]][] = [
    ['introduced', osv.toOnly],
    ['remaining', osv.both],
    ['resolved', osv.fromOnly],
  ]
  const rows = groups
    .filter(([, list]) => list.length > 0)
    .map(
      ([group, list]) =>
        `| ${m.vulnGroup[group]} | ${SEVERITIES.map((level) => list.filter((v) => severityOf(v) === level).length).join(' | ')} |`,
    )
  if (rows.length === 0) return []
  const total = osv.fromOnly.length + osv.both.length + osv.toOnly.length
  return [
    `- **${m.severityTitle}**`,
    '',
    `  | ${m.severityHeaders.join(' | ')} |`,
    '  |---|---|---|---|---|---|',
    ...rows.map((row) => `  ${row}`),
    ...(osv.detailed < total
      ? ['', `  ${m.severityNote(osv.detailed, total)}`]
      : []),
    '',
  ]
}

function facts(p: PackageReport, m: Messages, codeUrl?: string): string[] {
  const e = p.evidence
  const out: string[] = [statusLine(p, m), '']
  for (const diff of e.api.diffs) {
    // Nothing to list: no changes, and either both sides have types or neither does.
    if (
      diff.changes.length === 0 &&
      (diff.status === 'bundled' || diff.status === 'none')
    )
      continue
    const used = usedFor(e, diff.specifier) ?? new Set<string>()
    out.push(
      `- **${m.apiChanges}** (${[
        code(diff.specifier),
        conditionsText([diff.condition]),
        // Types on both sides is the usual case and goes unsaid; an entry that came or went is said.
        diff.status === 'entry-removed' || diff.status === 'entry-added'
          ? m.apiStatus[diff.status]
          : '',
      ]
        .filter(Boolean)
        .join(', ')})`,
    )
    const ordered = [...diff.changes].sort(
      (a, b) => Number(used.has(b.name)) - Number(used.has(a.name)),
    )
    out.push(
      ...capped(ordered, (c) => {
        const members = c.members?.length
          ? ` [${c.members.map((x) => `${x.name} ${m.memberKind[x.kind]}`).join(', ')}]`
          : ''
        const via = c.via?.length ? ` (${m.viaTypes(c.via.join(', '))})` : ''
        return `  - ${used.has(c.name) ? '⚠️ ' : ''}${code(c.name)} ${m.apiKind[c.kind]}${escapeText(members)}${escapeText(via)}`
      }),
    )
  }
  if (e.bump.direct) {
    const scripts = e.usage.scripts ?? []
    // Run from a script, it is used though nothing imports it.
    if (e.usage.total === 0 && scripts.length === 0)
      out.push(`- ${m.usageNone}`)
    if (scripts.length > 0)
      out.push(
        `- **${m.scriptUses(Math.min(scripts.length, MAX_LIST), scripts.length + (e.usage.scriptsOmitted ?? 0))}**`,
        ...scripts
          .slice(0, MAX_LIST)
          .map(
            (s) =>
              `  - ${siteLink(s, codeUrl)} ${code(s.name)}: ${code(clip(s.command, MAX_ENTRY))}`,
          ),
      )
    if (e.usage.total > 0) {
      const shown = Math.min(e.usage.sites.length, MAX_LIST)
      out.push(`- **${m.usage(shown, e.usage.total)}**`)
      out.push(
        ...e.usage.sites
          .slice(0, MAX_LIST)
          .map((s) => `  - ${siteLink(s, codeUrl)} ${code(s.specifier)}`),
      )
    }
  } else if (e.bump.dependents.length > 0) {
    out.push(
      `- **${m.dependents}**: ${e.bump.dependents
        .slice(0, MAX_LIST)
        .map((d) => code(d))
        .join(', ')}`,
    )
  }
  out.push(...severityTable(p, m))
  const vulns = (title: string, list: Vuln[]) => {
    if (list.length === 0) return
    out.push(`- **${title}**`)
    out.push(
      ...capped(
        list,
        (v) =>
          `  - ${link(v.id, v.url)}${v.severity ? ` (${escapeText(v.severity)})` : ''}${v.summary ? `: ${escapeText(v.summary)}` : ''}`,
      ),
    )
  }
  vulns(m.vulnIntroduced, e.osv.toOnly)
  vulns(m.vulnRemaining, e.osv.both)
  vulns(m.vulnResolved, e.osv.fromOnly)
  if (e.registry.deprecated)
    out.push(`- **${m.deprecated}**: ${escapeText(e.registry.deprecated)}`)
  if (e.registry.ageDays !== undefined)
    out.push(`- ${m.published(e.registry.ageDays)}`)
  if (e.registry.later.length > 0) {
    const shown = Math.min(e.registry.later.length, MAX_LIST)
    out.push(
      `- **${m.laterVersions(shown, e.registry.later.length)}**: ${e.registry.later
        .slice(0, MAX_LIST)
        .map((l) => code(l.version))
        .join(', ')}`,
    )
  }
  if (e.later && e.later.checked.length > 0) {
    out.push(
      `- **${m.laterTitle(e.later.checked.length, e.later.total)}**: ${e.later.checked
        .map((c) => `${code(c.version)} ${c.count}`)
        .join(', ')}`,
    )
  }
  if (e.upstream.range.length > 0) out.push(releasesLine(p, m, false))
  if (e.upstream.issues.length > 0) {
    out.push(`- **${m.issueCandidates}**`)
    out.push(
      ...capped(
        e.upstream.issues,
        (i) =>
          `  - ${link(`#${i.number} ${i.title}`, i.url)} (${escapeText(i.state)})`,
      ),
    )
  }
  const excerptChars = e.files.excerpts.reduce((n, x) => n + x.patch.length, 0)
  out.push(
    `- ${m.diffExcerpt(excerptChars, e.files.omitted.length, p.llm ? p.promptExcerpts : undefined)}`,
  )
  return out
}

function interpretation(
  p: PackageReport,
  m: Messages,
  codeUrl?: string,
): string[] {
  if (!p.llm)
    return [
      p.llmError
        ? `${m.llmFailed}: ${escapeText(p.llmError)}`
        : p.llmSkipped
          ? m.llmSkipped
          : m.llmNone,
    ]
  const refs = new Map(p.refs.map((r) => [r.id, r]))
  const cite = (id: string) => {
    const ref = refs.get(id) as EvidenceRef
    return ref.location ? usageCite(ref, codeUrl) : link(ref.label, ref.url)
  }
  const out: string[] = []
  if (p.llm.knownIssues.length > 0) {
    out.push(
      `#### ${m.knownIssues}`,
      '',
      ...p.llm.knownIssues.map(
        (k) => `- ${cite(k.ref)}: ${prose(k.note, p.refs, {codeUrl})}`,
      ),
    )
  }
  if (p.llm.impact.length > 0) {
    out.push(
      ...(out.length > 0 ? [''] : []),
      `#### ${m.impact}`,
      '',
      ...p.llm.impact.map(
        (k) => `- ${cite(k.ref)}: ${prose(k.note, p.refs, {codeUrl})}`,
      ),
    )
  }
  // The recommendation is the verdict line above the change list.
  return out.length > 0 ? out : [m.noInterpretation]
}

const MAX_CHANGES_COMPACT = 5
const COMPACT_CHANGES_CAP = 1_500
const MAX_CODE_FILES = 10
const MAX_CHANGELOG = 15

/** A cited piece of evidence, in the reader's terms: a file, an export, a field, a changelog version, a release. */
function citeRef(ref: EvidenceRef, m: Messages, codeUrl?: string): string {
  switch (ref.kind) {
    case 'file':
      return `${code(ref.lines ? `${ref.short}:${ref.lines}` : ref.short)}${ref.cut ? ` ${m.partialDiff}` : ''}`
    case 'api':
      return code(ref.label === ref.short ? ref.short : ref.label)
    case 'manifest':
      return code(ref.label)
    case 'usage':
      return usageCite(ref, codeUrl)
    case 'release':
    case 'release-later':
    case 'vuln':
    case 'issue':
      return link(ref.label, ref.url)
    default:
      return escapeText(ref.short)
  }
}

function manifestLine(
  c: PackageReport['evidence']['manifest'][number],
): string {
  const field = !c.key
    ? c.field
    : c.key.startsWith('.')
      ? `${c.field}["${c.key}"]`
      : `${c.field}.${c.key}`
  // Cut the value before wrapping it: cutting a code span drops its closing backtick.
  const value = (v: unknown) =>
    v === undefined ? '-' : code(clip(JSON.stringify(v), MAX_ENTRY))
  return `${code(field)}: ${value(c.before)} → ${value(c.after)}`
}

/** Code files that changed, bundles only when no other code did, largest change first. */
function codeFiles(p: PackageReport): {files: FileChange[]; bundles: boolean} {
  const all = p.evidence.files.files
  const code = all.filter((f) => f.category === 'code')
  const pick =
    code.length > 0 ? code : all.filter((f) => f.category === 'bundle')
  return {
    files: [...pick].sort(
      (a, b) =>
        (b.changedLines ?? 0) - (a.changedLines ?? 0) ||
        a.path.localeCompare(b.path),
    ),
    bundles: code.length === 0 && pick.length > 0,
  }
}

/**
 * What the collected sources say changed, without the LLM: changelog entries in the range, release
 * notes, the code files that changed and package.json. Shown on its own when there is no usable
 * LLM summary, and folded under the summary otherwise.
 */
function changeSources(
  p: PackageReport,
  m: Messages,
  compact: boolean,
): string[] {
  const e = p.evidence
  const out: string[] = []
  const cl = e.changelog
  if (cl.status === 'ok') {
    const limit = compact ? MAX_CHANGES_COMPACT : MAX_CHANGELOG
    out.push(
      `- **${m.changelogTitle(code(cl.file ?? 'CHANGELOG'), cl.versions.join(', '))}**`,
    )
    for (const entry of cl.entries.slice(0, limit))
      out.push(
        `  - ${escapeText(entry.version)}${entry.section ? ` ${escapeText(entry.section)}` : ''}: ${escapeText(entry.text)}`,
      )
    const more = cl.entries.length - limit
    if (more > 0 || cl.truncated)
      out.push(`  - … ${m.moreEntries(Math.max(more, 0), cl.truncated)}`)
  } else
    out.push(
      `- ${
        cl.status === 'none'
          ? m.changelogNone
          : cl.status === 'unparsed'
            ? m.changelogUnparsed(code(cl.file ?? 'CHANGELOG'))
            : m.changelogFailed
      }`,
    )
  if (e.upstream.range.length > 0) out.push(releasesLine(p, m, true))
  const {files, bundles} = codeFiles(p)
  if (files.length > 0) {
    const limit = compact ? MAX_CHANGES_COMPACT : MAX_CODE_FILES
    out.push(`- **${bundles ? m.bundleFilesTitle : m.codeFilesTitle}**`)
    for (const f of files.slice(0, limit))
      out.push(
        `  - ${code(f.path)} (${m.fileChange[f.change]}${f.changedLines === null ? '' : `, ${m.lines(f.changedLines)}`})`,
      )
    if (files.length > limit) out.push(`  - … +${files.length - limit}`)
  }
  const counts = (
    ['types', 'bundle', 'docs', 'test', 'other'] as FileCategory[]
  )
    .filter((c) => !(bundles && c === 'bundle'))
    .map(
      (c) => [c, e.files.files.filter((f) => f.category === c).length] as const,
    )
    .filter(([, n]) => n > 0)
  if (counts.length > 0)
    out.push(
      `- ${m.otherFiles(counts.map(([c, n]) => `${m.category[c]} ${n}`).join(', '))}`,
    )
  if (e.manifest.length > 0) {
    const limit = compact ? MAX_WHERE : MAX_LIST
    out.push(`- **${m.manifest}**`)
    out.push(...e.manifest.slice(0, limit).map((c) => `  - ${manifestLine(c)}`))
    if (e.manifest.length > limit)
      out.push(`  - … +${e.manifest.length - limit}`)
  }
  return out
}

type ChangeItem = NonNullable<PackageReport['llm']>['changes'][number]

/** Whether our code meets a change's condition, with where, or null when it is not known. */
function appliesTag(
  c: ChangeItem,
  refs: Map<string, EvidenceRef>,
  m: Messages,
  codeUrl?: string,
): string | null {
  if (c.applies === 'no') return m.appliesNo
  if (c.applies !== 'yes') return null
  const site = c.refs.map((id) => refs.get(id)).find((r) => r?.kind === 'usage')
  return m.appliesYes(site ? usageCite(site, codeUrl) : '')
}

/**
 * What backs a change and, in the details, the names it uses that the evidence lacks: a warning to
 * check there, kept out of the open list people decide from.
 */
function evidenceTags(
  c: ChangeItem,
  refs: Map<string, EvidenceRef>,
  m: Messages,
  names: boolean,
): string[] {
  const backing = c.refs
    .map((id) => refs.get(id))
    .filter((r) => r !== undefined && CHANGE_EVIDENCE_KINDS.has(r.kind))
  const notesOnly =
    backing.length > 0 &&
    backing.every((r) => r?.kind === 'changelog' || r?.kind === 'release')
  return [
    ...(notesOnly ? [m.notesOnly] : []),
    ...(names && c.unseen?.length
      ? [m.unseenNames(c.unseen.map((n) => code(n)).join(', '))]
      : []),
  ]
}

/** "What changed", first in every package's details, compact form included. */
function changesSection(
  p: PackageReport,
  m: Messages,
  compact: boolean,
  tight = false,
  codeUrl?: string,
): string[] {
  const head = ['', `### ${m.changeDetails(escapeText(versions(p.bump)))}`, '']
  const changes = p.llm?.changes ?? []
  const sources = (note: string) => [note, '', ...changeSources(p, m, compact)]
  // Why there is no LLM list is said in the open list above; the details give the sources.
  if (changes.length === 0) return [...head, ...changeSources(p, m, compact)]
  const refs = new Map(p.refs.map((r) => [r.id, r]))
  const item = (c: (typeof changes)[number]) => {
    const cited = c.refs
      .map((id) => refs.get(id))
      .filter((r) => r !== undefined)
    const ours = cited.some((r) => r.kind === 'api' && r.used)
    const applies = appliesTag(c, refs, m, codeUrl)
    const tags = [
      ...(c.breaking ? [m.changeKind[c.kind]] : []),
      ...(ours ? [m.ourApi] : []),
      ...(applies ? [applies] : []),
      ...evidenceTags(c, refs, m, true),
    ]
    // The same export changed under import and require reads the same; cite it once.
    const shown = [...new Set(cited.map((r) => citeRef(r, m, codeUrl)))].slice(
      0,
      compact ? MAX_WHERE : undefined,
    )
    const basis = shown.length > 0 ? ` ${m.evidence}: ${shown.join(', ')}` : ''
    const summary = prose(
      compact ? clip(c.summary, MAX_ENTRY) : c.summary,
      p.refs,
      {codeUrl},
    )
    return `- **${prose(c.title, p.refs, {codeUrl})}**: ${summary}${tags.length > 0 ? ` _(${tags.join(', ')})_` : ''}${basis}`
  }
  const list: string[] = []
  const limit = compact ? MAX_CHANGES_COMPACT : changes.length
  let left = limit
  const group = (title: string, items: typeof changes) => {
    if (items.length === 0 || left <= 0) return
    list.push(`#### ${title}`, '', ...items.slice(0, left).map(item), '')
    left -= items.length
  }
  group(
    m.breakingTitle,
    changes.filter((c) => c.breaking),
  )
  for (const kind of CHANGE_KINDS)
    group(
      m.changeKind[kind],
      changes.filter((c) => !c.breaking && c.kind === kind),
    )
  if (changes.length > limit) list.push(`… +${changes.length - limit}`, '')
  if (compact) {
    // The LLM list when it is short enough; otherwise whichever of the two is shorter, so the
    // section still fits where the rest of the details do not.
    const size = list.join('\n').length
    const fallback = sources(m.compactChangesNote)
    // Tight: the budget had no room for this package even compact; take the shorter one outright.
    return [
      ...head,
      ...((tight || size > COMPACT_CHANGES_CAP) &&
      fallback.join('\n').length < size
        ? fallback
        : list),
    ]
  }
  return [
    ...head,
    ...list,
    `<details><summary>${m.sourcesTitle}</summary>`,
    '',
    ...changeSources(p, m, false),
    '',
    '</details>',
  ]
}

/** One line per package for the table: the LLM headline, else what the changelog or files say. */
function changeHeadline(
  p: PackageReport,
  m: Messages,
  table: boolean,
  codeUrl?: string,
): string {
  // Whole: the prompt keeps it short, and a cut summary tells the reader nothing.
  if (p.llm && p.llm.changes.length > 0)
    return prose(p.llm.headline, p.refs, {
      table,
      ...(codeUrl ? {codeUrl} : {}),
    })
  const first = p.evidence.changelog.entries[0]
  // Whole as well: an entry is at most 300 characters, and the comment budget bounds the table.
  if (first) return escapeText(first.text)
  const {files} = codeFiles(p)
  return files.length > 0 ? m.codeFilesChanged(files.length) : '-'
}

/**
 * The change titles, grouped and not folded, above a package's details: what changed is readable
 * without opening anything. Without LLM changes, the changelog entries in the range.
 */
function openChanges(
  p: PackageReport,
  m: Messages,
  tight: boolean,
  codeUrl?: string,
): string[] {
  const head = [`#### ${m.changesTitle}`, '']
  const limit = tight ? MAX_CHANGES_COMPACT : Number.POSITIVE_INFINITY
  const changes = p.llm?.changes ?? []
  if (changes.length === 0) {
    const entries = p.evidence.changelog.entries
    const {files} = codeFiles(p)
    const note = p.llm
      ? m.noLlmChanges
      : p.llmError
        ? m.llmChangesFailed
        : p.llmSkipped
          ? m.llmChangesSkipped
          : m.llmChangesNone
    const out = [
      ...head,
      note,
      '',
      ...entries
        .slice(0, MAX_CHANGES_COMPACT)
        .map((e) => `- ${escapeText(e.version)}: ${escapeText(e.text)}`),
      ...(entries.length > MAX_CHANGES_COMPACT
        ? [`- … +${entries.length - MAX_CHANGES_COMPACT}`]
        : []),
      ...(entries.length === 0 && files.length > 0
        ? [`- ${m.codeFilesChanged(files.length)}`]
        : []),
    ]
    while (out.at(-1) === '') out.pop()
    return out
  }
  const refs = new Map(p.refs.map((r) => [r.id, r]))
  const out = [...head]
  let left = limit
  const group = (title: string, items: typeof changes) => {
    if (items.length === 0 || left <= 0) return
    // A group is a bold item with its titles nested: a list, not headings that the details repeat.
    out.push(`- **${title}**`)
    for (const c of items.slice(0, left)) {
      const ours = c.refs.some((id) => {
        const r = refs.get(id)
        return r?.kind === 'api' && r.used
      })
      // Where our code meets the condition says more than which API it touches.
      const applies = appliesTag(c, refs, m, codeUrl)
      const tags = [
        ...(ours && c.applies !== 'yes' ? [m.ourApi] : []),
        ...(applies ? [applies] : []),
        ...evidenceTags(c, refs, m, false),
      ]
      out.push(
        `  - ${prose(c.title, p.refs, {codeUrl})}${tags.length > 0 ? ` _(${tags.join(', ')})_` : ''}`,
      )
    }
    left -= items.length
  }
  group(
    m.breakingTitle,
    changes.filter((c) => c.breaking),
  )
  for (const kind of CHANGE_KINDS)
    group(
      m.changeKind[kind],
      changes.filter((c) => !c.breaking && c.kind === kind),
    )
  if (changes.length > limit) out.push(`- … +${changes.length - limit}`)
  return out
}

/** A package in the comment: its open change list, then its folded details. */
/**
 * Whether it can merge: the verdict with the LLM's condition for merging. When the rules set a
 * stricter verdict than the LLM's, their reason stands instead, since the LLM's advice to merge
 * would contradict it; without an LLM, the rules' reason is all there is.
 */
function decision(p: PackageReport, m: Messages, codeUrl?: string): string {
  const lead = leadOf(p)
  const head = `**${m.decision}**: ${m.verdict[p.verdict]}`
  const rules = lead ? `, ${leadText(lead, m, false, affecting(p))}` : ''
  if (!p.llm) return `${head}${rules}.`
  if (p.llm.verdict !== p.verdict)
    return `${head}${rules}. ${m.rulesStricter(m.verdict[p.llm.verdict])}`
  const advice = p.llm.recommendation.trim()
  return `${head}.${advice ? ` ${prose(advice, p.refs, {codeUrl})}` : ''}`
}

const MAX_CHECKS_TIGHT = 3

/** What to look at before merging: the LLM's checks and the rules' alerts, else the rules' checks. */
function mergeChecks(
  p: PackageReport,
  m: Messages,
  tight: boolean,
  codeUrl?: string,
): {lines: string[]; rules: boolean} {
  const given = p.llm?.checks ?? []
  if (given.length === 0) return {lines: checks(p, m, codeUrl), rules: true}
  const refs = new Map(p.refs.map((r) => [r.id, r]))
  const lines = given
    .slice(0, tight ? MAX_CHECKS_TIGHT : undefined)
    .map((c, i) => {
      const cited = [
        ...new Set(
          c.refs
            .map((id) => refs.get(id))
            .filter((r) => r !== undefined)
            .map((r) => citeRef(r, m, codeUrl)),
        ),
      ]
      const basis =
        cited.length > 0 ? ` ${m.evidence}: ${cited.join(', ')}` : ''
      return `${i + 1}. **${prose(c.title, p.refs, {codeUrl})}**: ${prose(c.detail, p.refs, {codeUrl})}${basis}`
    })
  if (tight && given.length > MAX_CHECKS_TIGHT)
    lines.push(`${MAX_CHECKS_TIGHT + 1}. … +${given.length - MAX_CHECKS_TIGHT}`)
  const more = alerts(p, m)
  return {
    lines:
      more.length > 0 ? [...lines, '', ...more.map((l) => `- ${l}`)] : lines,
    rules: false,
  }
}

function packageBlock(
  p: PackageReport,
  m: Messages,
  opts: Parameters<typeof details>[2],
): string {
  const tight = opts.tight ?? false
  const {lines, rules} = mergeChecks(p, m, tight, opts.codeUrl)
  // Nothing to read without opening anything: no LLM reading (and none that failed, which is worth
  // seeing), no check from the rules, no changelog entry. An open block would be three headings
  // that say so, for every such package of a wide pull request; its table row and its fold say it.
  if (
    !p.llm &&
    !p.llmError &&
    rules &&
    lines.length === 1 &&
    lines[0] === m.noChecks &&
    p.evidence.changelog.entries.length === 0
  )
    return details(p, m, opts)
  return [
    `### ${code(p.bump.name)} ${escapeText(versions(p.bump))}`,
    '',
    decision(p, m, opts.codeUrl),
    '',
    `#### ${m.beforeMerge}`,
    '',
    ...lines,
    '',
    ...openChanges(p, m, tight, opts.codeUrl),
    '',
    details(p, m, {...opts, rulesShown: rules}),
  ].join('\n')
}

function details(
  p: PackageReport,
  m: Messages,
  opts: {
    compact: boolean
    tight?: boolean
    codeUrl?: string
    reportPath: string
    diagrams: boolean
    /** The rules' checks are already shown open, as what to check before merging. */
    rulesShown?: boolean
  },
): string {
  const lead = leadOf(p)
  const lines = [
    `<details><summary><b>${html(p.bump.name)}</b> ${html(versions(p.bump))}: ${m.verdict[p.verdict]}${lead ? `, ${summaryHtml(leadText(lead, m, true))}` : ''}</summary>`,
    // The compact list is measured against a cap: links would push it over, so it keeps code spans.
    ...changesSection(
      p,
      m,
      opts.compact,
      opts.tight,
      opts.compact ? undefined : opts.codeUrl,
    ),
    // A blank line ends the HTML block of the folded sources, so the table renders as a table.
    '',
    ...axes(p, m),
    ...(opts.rulesShown
      ? []
      : ['', `### ${m.checks}`, '', ...checks(p, m, opts.codeUrl)]),
  ]
  if (opts.compact) {
    lines.push('', m.compactNote(opts.reportPath), '', '</details>')
    return lines.join('\n')
  }
  lines.push(...pathsSection(p, m, opts.diagrams))
  lines.push(...relationSection(p, m, opts.diagrams))
  if (p.reasons.length > 0 || p.safeBlocked.length > 0 || p.raised) {
    lines.push('', `### ${m.floor}`, '')
    lines.push(
      ...capped(
        p.reasons,
        (r) => `- ${m.reason(safeReason(r, affecting(p)))}`,
      ).map((l) => l.replace(/^ {2}/, '')),
    )
    lines.push(...p.safeBlocked.map((s) => `- ${m.blocked(s)}`))
    if (p.raised) lines.push(`- ${m.raised}`)
  }
  lines.push('', `### ${m.facts}`, '', ...facts(p, m, opts.codeUrl))
  lines.push(
    '',
    `### ${m.interpretation}`,
    '',
    ...interpretation(p, m, opts.codeUrl),
  )
  if (p.evidence.warnings.length > 0) {
    lines.push(
      '',
      `#### ${m.warnings}`,
      '',
      ...p.evidence.warnings
        .slice(0, MAX_LIST)
        .map((w) => `- ${escapeText(w)}`),
    )
  }
  lines.push('', '</details>')
  return lines.join('\n')
}

const ALERT: Record<Verdict | 'none', string> = {
  risky: 'CAUTION',
  review: 'WARNING',
  unknown: 'WARNING',
  safe: 'TIP',
  none: 'NOTE',
}

/**
 * The verdict of the whole report, as the summary box opens with it and the Action gives it out:
 * the most severe one among the analyzed packages, `none` when nothing was analyzed. New packages
 * get no verdict, but one with a finding, or a lookup of them that failed, is something to look at:
 * over it the report is not safe, nor empty, nor without a verdict, but at least `review`.
 */
export function overallVerdict(
  report: Pick<Report, 'packages' | 'added'>,
): Verdict | 'none' {
  const analyzed =
    [...report.packages]
      .map((p) => p.verdict)
      .sort((a, b) => SEVERITY[a] - SEVERITY[b])[0] ?? 'none'
  const attention =
    (report.added?.findings.length ?? 0) > 0 || report.added?.osv === 'failed'
  // An unknown verdict beside it is no verdict: it does not stand in for the finding either.
  return attention && analyzed !== 'risky' ? 'review' : analyzed
}

/** The opening box: overall outcome, counts, and for each non-safe package what the verdict rests on. */
function summaryBox(
  packages: PackageReport[],
  listed: number,
  m: Messages,
  leads: number,
  added?: Report['added'],
  codeUrl?: string,
): string[] {
  const findings = added?.findings ?? []
  const lookupFailed = added?.osv === 'failed'
  const worst = overallVerdict({packages, ...(added ? {added} : {})})
  // One package has no other to be compared with: its line says what its table row would (kind and
  // collection included), whatever its verdict, and the table is left out.
  const single = packages.length === 1 && leads > 0
  const byVerdict = (['risky', 'review', 'unknown', 'safe'] as const)
    .map((v) => {
      const count = packages.filter((p) => p.verdict === v).length
      return count > 0 ? `${m.verdict[v]} ${count}` : ''
    })
    .filter(Boolean)
    .join(', ')
  // Across all analyzed packages, safe ones included: a clean security fix is the news there.
  const total = (pick: (o: PackageReport['evidence']['osv']) => number) =>
    packages.reduce(
      (n, p) =>
        n + (p.evidence.osv.status === 'disabled' ? 0 : pick(p.evidence.osv)),
      0,
    )
  const resolved = total((o) => o.fromOnly.length)
  const introduced = total((o) => o.toOnly.length)
  const remaining = total((o) => o.both.length)
  // With one flagged package its own line already says this; the total adds news only otherwise.
  const onlyOne =
    single || (packages.length === 1 && packages[0]?.verdict !== 'safe')
  const overall =
    resolved + introduced + remaining > 0 && !onlyOne
      ? ` ${m.securityTotal(resolved, introduced, remaining)}`
      : ''
  const held = packages.filter((p) => p.llmSkipped).length
  const lines = [
    `> [!${ALERT[worst]}]`,
    `> **${m.lead[worst]}** ${m.counts(packages.length, single ? '' : byVerdict, listed)}${held > 0 ? ` ${m.llmLimited(packages.length - held, packages.length)}` : ''}${overall}`,
  ]
  const flagged = single
    ? packages
    : packages.filter((p) => p.verdict !== 'safe')
  if (flagged.length > 0 || findings.length > 0 || lookupFailed) lines.push('>')
  for (const p of flagged.slice(0, leads)) {
    const lead = leadOf(p)
    const scope = single
      ? ` (${kindCell(p.bump, m)})`
      : p.bump.dev
        ? ` (${m.devOnly})`
        : ''
    const collected = single ? evidenceCell(p, m) : m.evidenceOk
    const osv = p.evidence.osv
    const security =
      osv.status !== 'disabled' &&
      osv.fromOnly.length + osv.toOnly.length + osv.both.length > 0
        ? ` ${m.security(osv.fromOnly.length, osv.toOnly.length, osv.both.length)}`
        : ''
    const found = p.evidence.later
    const later = found?.clean
      ? m.laterClean(
          code(found.clean),
          found.checked.length,
          found.total,
          laterDeprecation(found),
        )
      : ''
    const change = changeHeadline(p, m, false, codeUrl)
    lines.push(
      `> - ${code(p.bump.name)} ${versions(p.bump)}${scope}, ${m.verdict[p.verdict]}${lead ? `: ${leadText(lead, m, false, affecting(p))}` : ''}.${security}${later}${change === '-' ? '' : ` ${m.headers[3]}: ${change.replace(/[.。]$/, '')}.`}${collected === m.evidenceOk ? '' : ` ${m.headers[6]}: ${collected}.`}`,
    )
  }
  if (flagged.length > leads)
    lines.push(`> - ${m.moreInTable(flagged.length - leads)}`)
  if (findings.length > 0)
    lines.push(
      `> - ${m.addedLead(
        findings.length,
        findings.filter((f) => f.vulns.length > 0).length,
        findings.filter((f) => f.deprecated).length,
        findings.filter((f) => f.installScript).length,
      )}`,
    )
  if (added && lookupFailed) lines.push(`> - ${m.addedOsvFailed(added.total)}`)
  return lines
}

const MAX_ADDED_VULNS = 3

/**
 * What the packages new to the lockfile bring that weighs on merging: known vulnerabilities, a
 * deprecation, a script run on install. They are not analyzed, there being no older version to
 * compare with, so this is all the comment says of them beyond their names.
 */
function addedSection(
  added: Report['added'],
  m: Messages,
  reportPath: string,
  room: number,
): string[] {
  if (!added) return []
  const out: string[] = []
  const lines = added.findings.map((f) => {
    const vulns = f.vulns
      .slice(0, MAX_ADDED_VULNS)
      .map(
        (v) =>
          `${link(v.id, v.url)}${v.severity ? ` (${escapeText(v.severity)})` : ''}`,
      )
    if (f.vulns.length > MAX_ADDED_VULNS)
      vulns[vulns.length - 1] += m.more(f.vulns.length - MAX_ADDED_VULNS)
    const parts = [
      ...(f.vulns.length > 0
        ? [m.addedVulns(f.vulns.length, vulns.join(', '))]
        : []),
      ...(f.deprecated
        ? [m.addedDeprecated(escapeText(clip(f.deprecated, MAX_ENTRY)))]
        : []),
      ...(f.installScript ? [m.addedScript] : []),
    ]
    return `- ${code(clip(f.name, MAX_NAME))} ${escapeText(f.version)}${f.direct ? ` (${m.direct})` : ''}: ${parts.join(', ')}`
  })
  if (lines.length > 0) {
    // Bounded in lines and characters like the list above it: whole entries go, never part of one.
    const shown: string[] = []
    let size = 0
    for (const line of lines.slice(0, MAX_LIST)) {
      if (size + line.length + 1 > room) break
      shown.push(line)
      size += line.length + 1
    }
    if (shown.length < lines.length)
      shown.push(
        `- ${m.listedMore(lines.length - shown.length, escapeText(reportPath))}`,
      )
    out.push(m.addedTitle(lines.length, added.total), '', ...shown)
  }
  if (added.osv === 'failed')
    out.push(...(out.length > 0 ? [''] : []), m.addedOsvFailed(added.total))
  return out
}

/**
 * The changes not analyzed, grouped by why they changed: under the analyzed upgrade whose
 * dependencies they are (its own first, then those below them), new or removed direct dependencies,
 * per-platform builds, those over the analysis limit, and the rest. A package reached through two analyzed upgrades is
 * listed under both: the lockfile says where it hangs, not which upgrade caused it.
 */
function listedSection(
  listed: Bump[],
  packages: PackageReport[],
  m: Messages,
  reportPath: string,
  room: number,
): string[] {
  if (listed.length === 0) return []
  const label = (b: Bump) =>
    `${code(b.name)} ${escapeText(b.to ?? b.from ?? '')}`
  // Whether any names were left out inside a group: the full list is then in the report.
  let cut = false
  const names = (items: Bump[], cap = MAX_LIST, show = label) => {
    if (items.length > cap) cut = true
    return (
      items.slice(0, cap).map(show).join(', ') +
      (items.length > cap ? m.more(items.length - cap) : '')
    )
  }
  const lines: string[] = []
  const placed = new Set<Bump>()
  for (const p of packages) {
    for (const added of [true, false]) {
      const at = `${p.bump.name}@${added ? p.bump.to : p.bump.from}`
      // Where the upgrade is on a chain to the package, wherever it is: a transitive one counts too.
      const below = (path: string[]) => {
        const i = path.indexOf(at, 1)
        return i === -1 || i === path.length - 1 ? -1 : i
      }
      const under = listed.filter(
        (b) =>
          !b.direct &&
          (b.kind === 'added') === added &&
          (b.kind === 'added' || b.kind === 'removed') &&
          (b.paths ?? []).some((path) => below(path) !== -1),
      )
      if (under.length === 0) continue
      for (const b of under) placed.add(b)
      // Its own dependency when a chain has the package right after it; read from the paths, which
      // a removed package has from the old lockfile while it has no dependents in the new one.
      const own = under.filter((b) =>
        (b.paths ?? []).some((path) => {
          const i = below(path)
          return i !== -1 && i === path.length - 2
        }),
      )
      const deeper = under.filter((b) => !own.includes(b))
      const pkgLabel = `${code(p.bump.name)} ${escapeText(versions(p.bump))}`
      lines.push(
        `- ${added ? m.listedAddedBy(pkgLabel) : m.listedRemovedBy(pkgLabel)}: ${[
          ...(own.length > 0 ? [names(own)] : []),
          // Ten names a line in all, its own first.
          ...(deeper.length > 0
            ? [m.listedBelow(names(deeper, Math.max(MAX_LIST - own.length, 1)))]
            : []),
        ].join(', ')}`,
      )
    }
  }
  const rest = listed.filter((b) => !placed.has(b))
  const groups: [string, Bump[], boolean][] = [
    [
      m.listedNewDirect,
      rest.filter((b) => b.direct && b.kind === 'added'),
      false,
    ],
    [
      m.listedGoneDirect,
      rest.filter((b) => b.direct && b.kind === 'removed'),
      false,
    ],
    // Only transitive ones are left out for this; a direct one here is over the limit.
    [
      m.listedPlatform,
      rest.filter((b) => b.from && b.to && b.platform && !b.direct),
      true,
    ],
    [
      m.listedOverLimit,
      rest.filter((b) => b.from && b.to && (b.direct || !b.platform)),
      true,
    ],
    [
      m.listedOtherAdded,
      rest.filter((b) => !b.direct && b.kind === 'added'),
      false,
    ],
    [
      m.listedOtherRemoved,
      rest.filter((b) => !b.direct && b.kind === 'removed'),
      false,
    ],
  ]
  for (const [title, items, both] of groups) {
    if (items.length === 0) continue
    // These bumps changed version: both sides say what was not analyzed.
    const shown = both
      ? names(
          items,
          MAX_LIST,
          (b) => `${code(b.name)} ${escapeText(versions(b))}`,
        )
      : names(items)
    lines.push(`- ${title}: ${shown}`)
  }
  // Bounded in lines and characters: a lockfile rewrite can add hundreds of packages with long names.
  const shown: string[] = []
  let size = 0
  for (const line of lines.slice(0, MAX_LIST)) {
    if (size + line.length + 1 > room) break
    shown.push(line)
    size += line.length + 1
  }
  if (shown.length < lines.length)
    shown.push(
      `- ${m.listedMore(lines.length - shown.length, escapeText(reportPath))}`,
    )
  else if (cut) shown.push(`- ${m.listedFull(escapeText(reportPath))}`)
  return [m.listedTitle(listed.length), '', ...shown]
}

/** The most the list of changes not analyzed takes: the table and the packages come first. */
const LISTED_CHARS = 4_000

function guide(m: Messages): string {
  return [
    `<details><summary>${m.guideTitle}</summary>`,
    '',
    ...m.guide.map((line) => `- ${line}`),
    '',
    '</details>',
  ].join('\n')
}

export function renderMarkdown(
  report: Report,
  opts: RenderOptions = {},
): string {
  const m = MESSAGES[report.language]
  const budget = opts.budget ?? COMMENT_BUDGET
  const maxRows = opts.maxRows ?? MAX_ROWS
  const reportPath = opts.reportPath ?? 'bumplens-report.json'
  const packages = [...report.packages].sort(
    (a, b) => SEVERITY[a.verdict] - SEVERITY[b.verdict],
  )
  const header = [MARKER, `## ${m.title}`, '']
  if (
    packages.length === 0 &&
    report.listed.length === 0 &&
    report.skipped.length === 0
  ) {
    return [...header, m.noChanges, ''].join('\n')
  }

  const rows = packages.map((p) => {
    const lead = leadOf(p)
    return `| ${code(p.bump.name, true)} | ${versions(p.bump)} | ${kindCell(p.bump, m)} | ${changeHeadline(p, m, true)} | ${m.verdict[p.verdict]} | ${lead ? leadText(lead, m, true) : '-'} | ${evidenceCell(p, m)} |`
  })
  const generated = report.generatedAt
    ? `, ${m.generated} ${report.generatedAt.slice(0, 16).replace('T', ' ')} UTC`
    : ''
  const footer = `<sub>bumplens, ${report.model ? `model: ${escapeText(report.model)}, ` : ''}${escapeText(report.lockfile)}, ${report.base.slice(0, 7)}..${report.head.slice(0, 7)}${generated}</sub>`
  const tableHead = [
    `| ${m.headers.join(' | ')} |`,
    '|---|---|---|---|---|---|---|',
  ]
  const skippedLine =
    report.skipped.length > 0
      ? `${m.unsupported}: ${report.skipped
          .slice(0, MAX_LIST)
          .map((entry) => code(entry.slice(0, MAX_ENTRY)))
          .join(', ')}`
      : ''
  const hint = ['>', `> ${m.guideHint}`]
  const notAnalyzed = listedSection(
    report.listed,
    packages,
    m,
    reportPath,
    Math.min(LISTED_CHARS, Math.floor(budget / 10)),
  )
  const newPackages = addedSection(
    report.added,
    m,
    reportPath,
    Math.min(LISTED_CHARS, Math.floor(budget / 10)),
  )
  const fixed =
    [...header, ...tableHead, ...hint, ...notAnalyzed, ...newPackages].join(
      '\n',
    ).length +
    footer.length +
    skippedLine.length +
    400
  // The box names at most MAX_LEADS packages, fewer when the budget is small; the table lists all.
  let box: string[] = []
  let leads = MAX_LEADS
  for (; leads >= 0; leads--) {
    box = summaryBox(
      packages,
      report.listed.length,
      m,
      leads,
      report.added,
      opts.codeUrl,
    )
    if (fixed + box.join('\n').length <= budget) break
  }
  // A single package is in the box with all its row says: a table of one row would repeat it.
  const boxed = packages.length === 1 && leads > 0
  // Then the table, row by row while rows fit.
  let room = budget - fixed - box.join('\n').length
  const shown: string[] = []
  for (const row of boxed ? [] : rows.slice(0, maxRows)) {
    if (row.length + 1 > room) break
    room -= row.length + 1
    shown.push(row)
  }
  const packageRows = rows.length === 0 || boxed ? [] : [...tableHead, ...shown]
  if (!boxed && shown.length < rows.length) {
    packageRows.push('', m.omittedRows(rows.length - shown.length, reportPath))
  }
  // Without the table of one package, what follows it starts the section itself.
  const table = [
    packageRows,
    notAnalyzed,
    newPackages,
    skippedLine ? [skippedLine] : [],
  ]
    .filter((section) => section.length > 0)
    .flatMap((section, index) => (index > 0 ? ['', ...section] : section))

  let used =
    [...header, ...box, ...hint, '', ...table, ''].join('\n').length +
    footer.length +
    200
  // Reasons and checks of as many packages as possible come before the long lists of any: place the
  // compact form of each in verdict order, then the guide, then upgrade to full details while room
  // remains.
  const shared = {
    reportPath,
    diagrams: opts.diagrams ?? true,
    ...(opts.codeUrl ? {codeUrl: opts.codeUrl} : {}),
  }
  const placed: {p: PackageReport; block: string}[] = []
  for (const p of packages) {
    let block = packageBlock(p, m, {compact: true, ...shared})
    if (used + block.length + 2 > budget)
      block = packageBlock(p, m, {compact: true, tight: true, ...shared})
    if (used + block.length + 2 > budget) continue
    used += block.length + 2
    placed.push({p, block})
  }
  let readme = guide(m)
  if (used + readme.length + 2 > budget) readme = ''
  else used += readme.length + 2
  for (const item of placed) {
    const full = packageBlock(item.p, m, {compact: false, ...shared})
    const grow = full.length - item.block.length
    if (used + grow > budget) continue
    used += grow
    item.block = full
  }
  // The hint points at the guide, so it goes only where the guide does.
  const parts = [
    ...header,
    ...box,
    ...(readme ? hint : []),
    '',
    ...(table.length > 0 ? [...table, ''] : []),
  ]
  for (const {block} of placed) parts.push(block, '')
  const omitted = packages.length - placed.length
  if (omitted > 0) parts.push(m.omittedDetails(omitted), '')
  if (readme) parts.push(readme, '')
  parts.push(footer, '')
  return parts.join('\n')
}
