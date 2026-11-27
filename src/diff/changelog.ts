import {readdirSync, readFileSync, statSync} from 'node:fs'
import {join} from 'node:path'

import semver from 'semver'

export interface ChangelogEntry {
  version: string
  /** The subheading the entry sits under (Features, Bug Fixes, BREAKING CHANGES), if any. */
  section?: string
  text: string
}

export interface ChangelogRange {
  /**
   * `none`: the package ships no changelog. `unparsed`: it ships one, but no version heading in the
   * range could be read, which says nothing about whether anything changed. `failed`: not read.
   */
  status: 'ok' | 'none' | 'unparsed' | 'failed'
  file?: string
  /** Versions in the range whose sections were found, newest first. */
  versions: string[]
  entries: ChangelogEntry[]
  /** Entries were left out to stay within the caps. */
  truncated: boolean
}

const MAX_BYTES = 1024 * 1024
const MAX_ENTRIES = 80
const MAX_TEXT = 300
/** The same names the file categorizer treats as changelogs, so a categorized one is also read. */
const FILE =
  /^(changelog|changes|history|releases?)(\.(md|markdown|txt|rst))?$/i
/** Sections that list people, not changes. */
const NOISE = /contributors|thanks|acknowledg/i

/** A version at the start of a heading: `[1.2.0](...)`, `v1.2.0 - date`, `1.2.0 / date`, `Version 1.2.0`. */
function versionOf(heading: string): string | null {
  const match =
    /^(?:version\s+)?\[?v?(\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?)\]?(?=$|[\s(/:[\]-])/i.exec(
      heading.trim(),
    )
  return match && semver.valid(match[1]) ? (match[1] as string) : null
}

/**
 * The changelog at the package root, else the shallowest one in a subfolder (`docs/CHANGELOG.md`):
 * the file categorizer treats both as changelogs, so both must be read.
 */
function findChangelog(dir: string): string | undefined {
  const root = readdirSync(dir).find((entry) => FILE.test(entry))
  if (root) return root
  const queue: [string, number][] = [['', 0]]
  while (queue.length > 0) {
    const [rel, depth] = queue.shift() as [string, number]
    for (const entry of readdirSync(join(dir, rel), {withFileTypes: true})) {
      const path = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isFile() && depth > 0 && FILE.test(entry.name)) return path
      if (entry.isDirectory() && depth < 2 && entry.name !== 'node_modules')
        queue.push([path, depth + 1])
    }
  }
  return undefined
}

/** Plain text of a list item: link targets, commit hashes and emphasis markers removed. */
function plain(text: string): string {
  // Code spans keep their text as written: `__proto__` and `src/**/*.js` must survive.
  return text
    .split(/(`[^`]*`)/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
            .replace(/\(\s*\b[0-9a-f]{7,40}\b\s*\)/g, '')
            .replace(/\*\*|__/g, ''),
    )
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Reads the entries for versions in `(low, high]` from the changelog shipped in `dir`, where low
 * and high are `from` and `to` in either order. ATX headings (`#` to `###`) and setext headings
 * (a line underlined with `===` or `---`) that start with a version open a version section; other
 * headings inside one name its subsections. Nested list items are joined to their parent.
 */
export function readChangelog(
  dir: string,
  from: string,
  to: string,
): ChangelogRange {
  const name = findChangelog(dir)
  if (!name)
    return {status: 'none', versions: [], entries: [], truncated: false}
  const path = join(dir, name)
  if (statSync(path).size > MAX_BYTES)
    return {
      status: 'unparsed',
      file: name,
      versions: [],
      entries: [],
      truncated: false,
    }
  const lines = readFileSync(path, 'utf8').split(/\r?\n/)
  const [low, high] = semver.lt(from, to) ? [from, to] : [to, from]
  const inRange = (v: string) => semver.gt(v, low) && semver.lte(v, high)

  const entries: ChangelogEntry[] = []
  const versions: string[] = []
  let truncated = false
  let version: string | null = null
  let section: string | undefined
  let baseIndent = -1
  // The entry that nested items and continuation lines belong to; null when its parent was left out
  // (a noise section, or over the cap), so they are left out with it.
  let open: ChangelogEntry | null = null
  let blank = false
  const cap = (text: string) =>
    text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text
  const push = (text: string) => {
    open = null
    if (!version || (section && NOISE.test(section))) return
    if (entries.length >= MAX_ENTRIES) {
      truncated = true
      return
    }
    const clean = plain(text)
    if (!clean) return
    open = {version, ...(section ? {section} : {}), text: cap(clean)}
    entries.push(open)
  }
  const extend = (text: string, separator: string) => {
    if (!open) return
    const clean = plain(text)
    if (clean) open.text = cap(`${open.text}${separator}${clean}`)
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string
    const next = lines[i + 1] ?? ''
    const atx = /^(#{1,3})\s+(.*?)\s*#*\s*$/.exec(line)
    const setext =
      !atx &&
      line.trim() &&
      /^\s*(=+|-+|~+)\s*$/.test(next) &&
      next.trim().length >= 3
    const heading = atx ? (atx[2] as string) : setext ? line : null
    if (heading !== null) {
      const found = versionOf(heading)
      if (found) {
        version = inRange(found) ? found : null
        if (version && !versions.includes(version)) versions.push(version)
        section = undefined
      } else if (version) section = plain(heading)
      baseIndent = -1
      open = null
      blank = false
      if (setext) i++
      continue
    }
    if (!version) continue
    if (!line.trim()) {
      blank = true
      continue
    }
    const item = /^(\s*)[-*+]\s+(.*)$/.exec(line)
    if (item) {
      const indent = (item[1] as string).length
      if (baseIndent === -1 || indent <= baseIndent) {
        baseIndent = indent
        push(item[2] as string)
      } else extend(item[2] as string, '; ') // A nested item belongs to the entry above it.
    } else if (!blank || /^\s{2,}/.test(line)) {
      // A wrapped line, or an indented paragraph, continues the entry; it can carry the condition.
      extend(line, ' ')
    } else open = null
    blank = false
  }
  versions.sort((a, b) => semver.rcompare(a, b))
  return {
    status: versions.length > 0 ? 'ok' : 'unparsed',
    file: name,
    versions,
    entries,
    truncated,
  }
}
