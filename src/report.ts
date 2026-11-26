import type {PackageReport, Report} from './analyze.ts'
import {MESSAGES, type Messages} from './i18n.ts'
import type {EvidenceRef} from './llm/prompt.ts'
import type {Bump} from './types.ts'
import {type FloorReason, usedFor, type Verdict} from './verdict.ts'

export const MARKER = '<!-- bumplens -->'
export const COMMENT_BUDGET = 60_000
export const MAX_ROWS = 100
const MAX_LIST = 10
const MAX_ENTRY = 200

const SEVERITY: Record<Verdict, number> = {
  risky: 0,
  review: 1,
  unknown: 2,
  safe: 3,
}

/** Neutralizes HTML, @mentions and markdown emphasis in text from packages, upstream or the LLM. */
export function escapeText(value: string): string {
  return (
    value
      // Escape backslashes first, so text cannot pre-escape our escapes and restore syntax.
      .replace(/\\/g, '\\\\')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/(^|[^\w.])@(?=[\w-])/g, '$1@\u200b')
      // Emphasis, code, tables and link brackets: links come only from evidence refs.
      .replace(/[*_`~|[\]]/g, (ch) => `\\${ch}`)
      .replace(/(https?|ftp):\/\//gi, '$1:\u200b//')
      .replace(/\bwww\./gi, 'www\u200b.')
      .replace(/\r?\n/g, ' ')
  )
}

/** Escapes LLM prose and replaces evidence ids it mentions (A4, I1, ...) with their short labels. */
function prose(text: string, refs: EvidenceRef[]): string {
  const byId = new Map(refs.map((r) => [r.id, r]))
  return escapeText(text.trim()).replace(/\b[AIRUV]\d+\b/g, (id) => {
    const ref = byId.get(id)
    return ref ? escapeText(ref.short) : id
  })
}

/** Escapes the package-controlled values a floor reason carries before they go into a sentence. */
function safeReason(reason: FloorReason): FloorReason {
  switch (reason.code) {
    case 'export-removed':
    case 'export-changed':
      return {...reason, name: escapeText(reason.name)}
    case 'entry-removed':
      return {...reason, specifier: escapeText(reason.specifier)}
    case 'vuln-introduced':
    case 'vuln-remaining':
      return {...reason, ids: reason.ids.map(escapeText)}
    case 'deprecated':
      return {...reason, message: escapeText(reason.message)}
  }
}

function code(value: string): string {
  return `\`${value.replace(/`/g, "'").replace(/\r?\n/g, ' ')}\``
}

function link(label: string, url?: string): string {
  const text = escapeText(label).replace(/[[\]]/g, '').trim()
  return url?.startsWith('https://') ? `[${text}](${url})` : text
}

function versions(bump: Bump): string {
  return `${bump.from ?? '-'} → ${bump.to ?? '-'}`
}

function kindCell(bump: Bump, m: Messages): string {
  const scope = bump.direct ? m.direct : m.transitive
  const change = bump.change === 'none' ? m.kind[bump.kind] : bump.change
  return `${scope}, ${change}`
}

function capped<T>(items: T[], render: (item: T) => string): string[] {
  const lines = items.slice(0, MAX_LIST).map(render)
  if (items.length > MAX_LIST) lines.push(`  - … +${items.length - MAX_LIST}`)
  return lines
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

function facts(p: PackageReport, m: Messages): string[] {
  const e = p.evidence
  const out: string[] = []
  if (e.manifest.length > 0) {
    out.push(`- **${m.manifest}**`)
    out.push(
      ...capped(e.manifest, (c) => {
        const field = !c.key
          ? c.field
          : c.key.startsWith('.')
            ? `${c.field}["${c.key}"]`
            : `${c.field}.${c.key}`
        const before =
          c.before === undefined ? '-' : code(JSON.stringify(c.before))
        const after =
          c.after === undefined ? '-' : code(JSON.stringify(c.after))
        return `  - ${code(field)}: ${before} → ${after}`
      }),
    )
  }
  for (const diff of e.api.diffs) {
    if (diff.changes.length === 0 && diff.status === 'bundled') continue
    const used = usedFor(e, diff.specifier) ?? new Set<string>()
    out.push(
      `- **${m.apiChanges}** (${code(diff.specifier)}, ${diff.condition}, ${diff.status})`,
    )
    const ordered = [...diff.changes].sort(
      (a, b) => Number(used.has(b.name)) - Number(used.has(a.name)),
    )
    out.push(
      ...capped(ordered, (c) => {
        const members = c.members?.length
          ? ` [${c.members.map((x) => `${x.name} ${x.kind}`).join(', ')}]`
          : ''
        const via = c.via?.length ? ` (via ${c.via.join(', ')})` : ''
        return `  - ${used.has(c.name) ? '⚠️ ' : ''}${code(c.name)} ${c.kind}${escapeText(members)}${escapeText(via)}`
      }),
    )
  }
  if (e.bump.direct) {
    if (e.usage.total === 0) out.push(`- ${m.usageNone}`)
    else {
      out.push(`- **${m.usage(e.usage.sites.length, e.usage.total)}**`)
      out.push(
        ...capped(
          e.usage.sites,
          (s) => `  - ${code(`${s.file}:${s.line}`)} ${code(s.specifier)}`,
        ),
      )
    }
  } else if (e.bump.dependents.length > 0) {
    out.push(
      `- **${m.dependents}**: ${e.bump.dependents.slice(0, MAX_LIST).map(code).join(', ')}`,
    )
  }
  const vulns = (
    title: string,
    list: PackageReport['evidence']['osv']['both'],
  ) => {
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
    out.push(
      `- **${m.laterVersions}**: ${e.registry.later
        .slice(0, MAX_LIST)
        .map((l) => code(l.version))
        .join(', ')}`,
    )
  }
  if (e.upstream.range.length > 0) {
    out.push(
      `- **${m.releasesInRange}**: ${e.upstream.range
        .slice(0, MAX_LIST)
        .map((r) => link(r.tag, r.url))
        .join(', ')}`,
    )
  }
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
  out.push(`- ${m.diffExcerpt(excerptChars, e.files.omitted.length)}`)
  return out
}

function interpretation(p: PackageReport, m: Messages): string[] {
  if (!p.llm)
    return [
      p.llmError ? `${m.llmFailed}: ${escapeText(p.llmError)}` : m.llmNone,
    ]
  const refs = new Map(p.refs.map((r) => [r.id, r]))
  const cite = (id: string) => {
    const ref = refs.get(id) as EvidenceRef
    return ref.location ? code(ref.location) : link(ref.label, ref.url)
  }
  const out = [
    `#### ${m.summary}`,
    '',
    ...p.llm.diffSummary.map((s) => `- ${prose(s, p.refs)}`),
  ]
  if (p.llm.knownIssues.length > 0) {
    out.push(
      '',
      `#### ${m.knownIssues}`,
      '',
      ...p.llm.knownIssues.map(
        (k) => `- ${cite(k.ref)}: ${prose(k.note, p.refs)}`,
      ),
    )
  }
  if (p.llm.impact.length > 0) {
    out.push(
      '',
      `#### ${m.impact}`,
      '',
      ...p.llm.impact.map((k) => `- ${cite(k.ref)}: ${prose(k.note, p.refs)}`),
    )
  }
  out.push(
    '',
    `#### ${m.recommendation}`,
    '',
    prose(p.llm.recommendation, p.refs),
  )
  return out
}

function details(p: PackageReport, m: Messages): string {
  const headline = p.llm ? ` ${prose(p.llm.headline, p.refs)}` : ''
  const lines = [
    `<details><summary><b>${escapeText(p.bump.name)}</b> ${versions(p.bump)}: ${m.verdict[p.verdict]}.${headline}</summary>`,
    '',
    statusLine(p, m),
  ]
  if (p.reasons.length > 0 || p.safeBlocked.length > 0 || p.raised) {
    lines.push('', `### ${m.floor}`, '')
    lines.push(...p.reasons.map((r) => `- ${m.reason(safeReason(r))}`))
    lines.push(...p.safeBlocked.map((s) => `- ${m.blocked(s)}`))
    if (p.raised) lines.push(`- ${m.raised}`)
  }
  lines.push('', `### ${m.facts}`, '', ...facts(p, m))
  lines.push('', `### ${m.interpretation}`, '', ...interpretation(p, m))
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

export function renderMarkdown(
  report: Report,
  opts: {budget?: number; maxRows?: number; reportPath?: string} = {},
): string {
  const m = MESSAGES[report.language]
  const budget = opts.budget ?? COMMENT_BUDGET
  const maxRows = opts.maxRows ?? MAX_ROWS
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

  const rows = [
    ...packages.map(
      (p) =>
        `| ${code(p.bump.name)} | ${versions(p.bump)} | ${kindCell(p.bump, m)} | ${m.verdict[p.verdict]} | ${evidenceCell(p, m)} |`,
    ),
    ...report.listed.map(
      (b) => `| ${code(b.name)} | ${versions(b)} | ${kindCell(b, m)} | - | - |`,
    ),
  ]
  const footer = `<sub>bumplens, ${report.model ? `model: ${escapeText(report.model)}, ` : ''}${report.lockfile}, ${report.base.slice(0, 7)}..${report.head.slice(0, 7)}</sub>`
  // The table counts against the budget too: keep rows while they fit, after header and footer.
  const tableHead = [`| ${m.headers.join(' | ')} |`, '|---|---|---|---|---|']
  const skippedLine =
    report.skipped.length > 0
      ? `${m.unsupported}: ${report.skipped
          .slice(0, MAX_LIST)
          .map((entry) => code(entry.slice(0, MAX_ENTRY)))
          .join(', ')}`
      : ''
  let room =
    budget -
    [...header, ...tableHead].join('\n').length -
    footer.length -
    skippedLine.length -
    400
  const shown: string[] = []
  for (const row of rows.slice(0, maxRows)) {
    if (row.length + 1 > room) break
    room -= row.length + 1
    shown.push(row)
  }
  const table = rows.length === 0 ? [] : [...tableHead, ...shown]
  if (shown.length < rows.length) {
    table.push(
      '',
      m.omittedRows(
        rows.length - shown.length,
        opts.reportPath ?? 'bumplens-report.json',
      ),
    )
  }
  if (skippedLine) table.push('', skippedLine)

  const parts = [...header, ...table, '']
  let used = parts.join('\n').length + footer.length + 200
  let omitted = 0
  for (const p of packages) {
    const block = details(p, m)
    if (used + block.length + 2 > budget) {
      omitted++
      continue
    }
    used += block.length + 2
    parts.push(block, '')
  }
  if (omitted > 0) parts.push(m.omittedDetails(omitted), '')
  parts.push(footer, '')
  return parts.join('\n')
}
