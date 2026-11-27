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
const FILE = /^(changelog|changes|history|releases?)(\.(md|markdown|txt))?$/i
/** Sections that list people, not changes. */
const NOISE = /contributors|thanks|acknowledg/i

/** A version at the start of a heading: `[1.2.0](...)`, `v1.2.0 - date`, `1.2.0 / date`, `Version 1.2.0`. */
function versionOf(heading: string): string | null {
  const match =
    /^(?:version\s+)?\[?v?(\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?)\]?(?=$|[\s(/:[\]-])/i.exec(
      heading.trim(),
    )
  return match && semver.valid(match[1]) ? (match[1] as string) : null
}

/** Plain text of a list item: link targets, commit hashes and emphasis markers removed. */
function plain(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\(\s*\b[0-9a-f]{7,40}\b\s*\)/g, '')
    .replace(/\*\*|__/g, '')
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
  const name = readdirSync(dir).find((entry) => FILE.test(entry))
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
  const push = (text: string) => {
    if (!version || (section && NOISE.test(section))) return
    if (entries.length >= MAX_ENTRIES) {
      truncated = true
      return
    }
    const clean = plain(text)
    if (!clean) return
    entries.push({
      version,
      ...(section ? {section} : {}),
      text:
        clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT - 1)}…` : clean,
    })
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string
    const next = lines[i + 1] ?? ''
    const atx = /^(#{1,3})\s+(.*?)\s*#*\s*$/.exec(line)
    const setext =
      !atx &&
      line.trim() &&
      /^\s*(=+|-+)\s*$/.test(next) &&
      next.trim().length >= 3
    const heading = atx ? (atx[2] as string) : setext ? line : null
    if (heading !== null) {
      const found = versionOf(heading)
      if (found) {
        version = inRange(found) ? found : null
        if (version && !versions.includes(version)) versions.push(version)
        section = undefined
        baseIndent = -1
      } else if (version) {
        section = plain(heading)
        baseIndent = -1
      }
      if (setext) i++
      continue
    }
    if (!version) continue
    const item = /^(\s*)[-*+]\s+(.*)$/.exec(line)
    if (item) {
      const indent = (item[1] as string).length
      if (baseIndent === -1 || indent <= baseIndent) {
        baseIndent = indent
        push(item[2] as string)
      } else if (entries.length > 0 && entries.at(-1)?.version === version) {
        // A nested item belongs to the entry above it.
        const last = entries.at(-1) as ChangelogEntry
        const joined = `${last.text}; ${plain(item[2] as string)}`
        last.text =
          joined.length > MAX_TEXT
            ? `${joined.slice(0, MAX_TEXT - 1)}…`
            : joined
      }
    }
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
