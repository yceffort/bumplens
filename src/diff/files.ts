import {readdirSync, readFileSync, statSync} from 'node:fs'
import {basename, join, relative} from 'node:path'

import {run} from '../exec.ts'
import type {EvidenceStatus} from '../types.ts'

/**
 * What a changed file is, for choosing what to show: runtime code first, a bundle only when no code
 * outside bundles changed. Paths decide this heuristically; a `dist/` folder can hold plain compiled
 * modules, which is why bundles stay as a fallback rather than being dropped.
 */
export type FileCategory =
  | 'code'
  | 'bundle'
  | 'types'
  | 'changelog'
  | 'docs'
  | 'test'
  | 'manifest'
  | 'other'

export interface FileChange {
  path: string
  category: FileCategory
  change: 'added' | 'removed' | 'modified'
  binary: boolean
  sizeBefore: number
  sizeAfter: number
  /** Lines present on only one side, a cheap stand-in for the size of the change; null for binary or oversized files. */
  changedLines: number | null
  /**
   * It has no excerpt because it is that file over again: a removed module format of that changed
   * file (`index.cjs` of `index.mjs`), or an added file that is that removed one but for its name
   * and its spacing.
   */
  sameFileAs?: string
}

export interface Excerpt {
  path: string
  category: FileCategory
  patch: string
  /** Hunks in the whole diff of this file, and how many the patch shows (a cut hunk counts). */
  hunks: number
  hunksShown: number
  /** The patch leaves part of the file's diff out. */
  truncated: boolean
}

export interface FileDiff {
  status: EvidenceStatus
  files: FileChange[]
  excerpts: Excerpt[]
  /** Files that were candidates but did not fit the budget. */
  omitted: string[]
}

const MAX_EXCERPT_FILE_BYTES = 300 * 1024
/** First pass: a little of every file; second pass: more of the files that were cut. */
const FIRST_CAP = 2_000
const FILE_CAP = 8_000
/** A hunk this long would take more than half of what one file may show. */
const LARGE_HUNK = FILE_CAP / 2
/** The start of a hunk that is cut takes a place only with this much room: less says too little. */
const CUT_FLOOR = 500
/** The ending that names a module format: of a script, or of a declaration file. */
const MODULE_FORMAT = /(\.d\.[cm]?ts|\.[cm]?js)$/

/**
 * A script or a declaration file without its module format: `script dist/index` for `dist/index.mjs`,
 * `types dist/index` for `dist/index.d.cts`. The same key under two names is one file built twice,
 * or one that changed its format.
 */
function formatKey(path: string): string | null {
  const ending = MODULE_FORMAT.exec(path)?.[0]
  if (!ending) return null
  return `${ending.startsWith('.d.') ? 'types' : 'script'} ${path.slice(0, -ending.length)}`
}

/** A file as `git diff --ignore-space-change` reads it: runs of space as one, none at a line's end. */
function spaceSquashed(buffer: Buffer): string {
  return buffer
    .toString('utf8')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\r?\n/g, '\n')
    .replace(/ $/, '')
}

function walk(root: string): Map<string, string> {
  const files = new Map<string, string>()
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
      const abs = join(dir, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) visit(abs)
      else if (entry.isFile()) files.set(relative(root, abs), abs)
    }
  }
  visit(root)
  return files
}

function changedLines(a: Buffer | undefined, b: Buffer | undefined): number {
  const counts = new Map<string, number>()
  for (const line of a?.toString('utf8').split('\n') ?? [])
    counts.set(line, (counts.get(line) ?? 0) + 1)
  let changed = 0
  for (const line of b?.toString('utf8').split('\n') ?? []) {
    const left = counts.get(line) ?? 0
    if (left > 0) counts.set(line, left - 1)
    else changed++
  }
  for (const left of counts.values()) changed += left
  return changed
}

function isBinary(buffer: Buffer): boolean {
  return buffer.subarray(0, 8000).includes(0)
}

export function categorize(
  path: string,
  sizeBefore: number,
  sizeAfter: number,
): FileCategory {
  const name = basename(path).toLowerCase()
  if (path === 'package.json') return 'manifest'
  // Only document files: `lib/history.js` is code.
  if (
    /^(changelog|changes|history|releases?)(\.(md|markdown|txt|rst))?$/.test(
      name,
    )
  )
    return 'changelog'
  if (/\.d\.[cm]?ts$/.test(name)) return 'types'
  if (
    /(^|\/)(__tests__|__mocks__|tests?|spec|fixtures?)\//.test(path) ||
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(name)
  )
    return 'test'
  if (
    /\.(md|markdown|mdx|txt|rst)$/.test(name) ||
    /^(readme|license|licence|notice|authors|contributing)(\.|$)/.test(name) ||
    /(^|\/)docs?\//.test(path)
  )
    return 'docs'
  if (/\.([cm]?[jt]sx?|vue|svelte)$/.test(name)) {
    const bundled =
      name.includes('.min.') ||
      /(^|\/)(dist|build|umd|bundles?)\//.test(path) ||
      Math.max(sizeBefore, sizeAfter) > MAX_EXCERPT_FILE_BYTES
    return bundled ? 'bundle' : 'code'
  }
  return 'other'
}

/** Never excerpted: binaries, maps, the manifest (diffed field by field) and changelogs (read by version). */
function excluded(change: FileChange): boolean {
  return (
    change.binary ||
    change.category === 'manifest' ||
    change.category === 'changelog' ||
    basename(change.path).endsWith('.map') ||
    Math.max(change.sizeBefore, change.sizeAfter) > MAX_EXCERPT_FILE_BYTES
  )
}

const TIER: Record<FileCategory, number> = {
  code: 0,
  types: 1,
  other: 2,
  bundle: 3,
  docs: 4,
  test: 5,
  changelog: 6,
  manifest: 6,
}

async function patchFor(
  change: FileChange,
  dirA: string,
  dirB: string,
  /** The removed file an added one is compared with: the same file in its older module format. */
  from?: string,
): Promise<string[]> {
  const before = from
    ? join(dirA, from)
    : change.change === 'added'
      ? '/dev/null'
      : join(dirA, change.path)
  const after =
    change.change === 'removed' ? '/dev/null' : join(dirB, change.path)
  const result = await run('git', [
    'diff',
    '--no-index',
    '--no-color',
    '--no-renames',
    '--no-ext-diff',
    // Another bundler indents anew: between two formats how much space there is does not count,
    // nor space at the end of a line. Space against none inside a line still does, as in
    // `"Bearer "` against `"Bearer"`.
    ...(from ? ['--ignore-space-change'] : []),
    // Fixed context, so a user's diff.context setting cannot change what fits the budget. Two lines,
    // not git's three: changes close together stay apart, an import block in its own hunk instead of
    // at the head of the code change below it, and less context leaves more room for changed lines.
    '--unified=2',
    '--inter-hunk-context=0',
    '--',
    before,
    after,
  ])
  if (result.code !== 0 && result.code !== 1) {
    throw new Error(
      `git diff failed for ${change.path}: ${result.stderr.trim()}`,
    )
  }
  // Split into hunks; the header carries temp paths, so it is rebuilt from the package path.
  const hunks: string[] = []
  for (const line of result.stdout.replace(/\n+$/, '').split('\n')) {
    if (line.startsWith('@@')) hunks.push(line)
    else if (hunks.length > 0) hunks[hunks.length - 1] += `\n${line}`
  }
  return hunks
}

/** Only import, require and re-export lines change: the hunk says what a file uses, not what it does. */
// One whole statement per line: `import x from 'y'; run()` changes code too, and so does a default
// in a destructured require (`const {timeout = 1000} = require('./config')`).
const IMPORT_LINE =
  /^\s*(?:import\s+(?:type\s+)?(?:[\w$]+\s*,?\s*)?(?:\{[^}]*\}|\*\s*as\s+[\w$]+)?\s*(?:from\s+)?['"][^'"]+['"]|export\s+(?:type\s+)?(?:\*(?:\s*as\s+[\w$]+)?|\{[^}]*\})\s*from\s+['"][^'"]+['"]|\}\s*from\s+['"][^'"]+['"]|(?:const|let|var)\s+(?:[\w$]+|\{\s*[\w$]+(?:\s*:\s*[\w$]+)?(?:\s*,\s*[\w$]+(?:\s*:\s*[\w$]+)?)*\s*,?\s*\})\s*=\s*require\(\s*['"][^'"]+['"]\s*\))\s*;?\s*$/
/** Longer than any import statement worth the name: tested as code, and never fed to the regex. */
const MAX_IMPORT_LINE = 300

function importOnly(hunk: string): boolean {
  // Whitespace runs collapse first: the regex has neighbouring optional spaces, and a long run would
  // make it try every way of splitting it.
  const changed = hunk
    .split('\n')
    .slice(1)
    .filter((l) => /^[+-]/.test(l))
    .map((l) => l.slice(1).replace(/\s+/g, ' ').trim())
    .filter((l) => l !== '')
  return (
    changed.length > 0 &&
    changed.every((l) => l.length <= MAX_IMPORT_LINE && IMPORT_LINE.test(l))
  )
}

/**
 * Hunk indexes in the order they get room: hunks that change code first, import-only ones last. A
 * code hunk that would take more than half of a file's room waits for the other code hunks, so one
 * rewritten block does not hide every change after it.
 */
export function hunkOrder(hunks: string[]): number[] {
  const indexes = hunks.map((_, i) => i)
  const imports = indexes.filter((i) => importOnly(hunks[i] as string))
  const code = indexes.filter((i) => !imports.includes(i))
  const large = code.filter((i) => (hunks[i] as string).length > LARGE_HUNK)
  return [...code.filter((i) => !large.includes(i)), ...large, ...imports]
}

const header = (path: string, from = path) => `--- a/${from}\n+++ b/${path}\n`

/** Whether hunk text from its `@@` line on shows a changed line, not only its header and context. */
export const showsChange = (hunk: string) => /\n[+-]/.test(hunk)

/**
 * The leading lines of a hunk that fit `room` characters. When they stop before its first changed
 * line (a minified line, say), the next line cut short, so a cut hunk shows a change where it can.
 */
export function leadingLines(hunk: string, room: number): string {
  const lines = hunk.split('\n')
  let kept = ''
  let count = 0
  for (const line of lines) {
    if (kept.length + line.length + 1 > room) break
    kept += `${line}\n`
    count++
  }
  const bare = lines[0]?.startsWith('@@') ? !showsChange(kept) : count === 0
  const left = room - kept.length - 2
  if (bare && count < lines.length && left > 20)
    kept += `${(lines[count] as string).slice(0, left)}…\n`
  return kept
}

/**
 * Whole hunks while they fit `cap`, code before imports, shown in file order; when even the first
 * does not fit, its leading lines, marked as cut, so a partial hunk is never shown as if complete.
 */
function fit(
  path: string,
  hunks: string[],
  cap: number,
  from?: string,
): {
  patch: string
  hunksShown: number
  truncated: boolean
} | null {
  const head = header(path, from)
  const order = hunkOrder(hunks)
  let size = head.length
  const picked: number[] = []
  for (const i of order) {
    const hunk = hunks[i] as string
    if (size + hunk.length + 1 > cap) break
    size += hunk.length + 1
    picked.push(i)
  }
  if (picked.length === 0 && hunks.length > 0) {
    const kept = leadingLines(
      hunks[order[0] as number] as string,
      cap - head.length - 40,
    )
    // A hunk cut before its first changed line is no excerpt: the file is left out instead.
    if (!showsChange(kept)) return null
    return {
      patch: `${head}${kept}… (hunk cut)\n`,
      hunksShown: 1,
      truncated: true,
    }
  }
  const shown = new Map(picked.map((i) => [i, `${hunks[i]}\n`]))
  // A hunk longer than a file may ever show cannot wait for more room, and after the hunks that
  // fit it is no longer the first: its start goes into the room they leave.
  const next = order[picked.length]
  if (
    next !== undefined &&
    head.length + (hunks[next] as string).length + 1 > FILE_CAP &&
    cap - size >= CUT_FLOOR
  ) {
    const kept = leadingLines(hunks[next] as string, cap - size - 40)
    if (showsChange(kept)) shown.set(next, `${kept}… (hunk cut)\n`)
  }
  const patch = `${head}${[...shown.keys()]
    .sort((a, b) => a - b)
    .map((i) => shown.get(i))
    .join('')}`
  return {
    patch,
    hunksShown: shown.size,
    truncated: picked.length < hunks.length,
  }
}

export async function diffFiles(
  dirA: string,
  dirB: string,
  opts: {budgetChars: number; hints: string[]},
): Promise<FileDiff> {
  const before = walk(dirA)
  const after = walk(dirB)
  const files: FileChange[] = []
  for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const a = before.get(path)
    const b = after.get(path)
    const sizeBefore = a ? statSync(a).size : 0
    const sizeAfter = b ? statSync(b).size : 0
    const bufA = a ? readFileSync(a) : undefined
    const bufB = b ? readFileSync(b) : undefined
    if (bufA && bufB && bufA.equals(bufB)) continue
    const change: FileChange = {
      path,
      category: categorize(path, sizeBefore, sizeAfter),
      change: !a ? 'added' : !b ? 'removed' : 'modified',
      binary: [bufA, bufB].some((buf) => buf !== undefined && isBinary(buf)),
      changedLines: null,
      sizeBefore,
      sizeAfter,
    }
    // Count lines for every small text file; a huge or binary file must not be split into lines.
    if (
      !change.binary &&
      Math.max(sizeBefore, sizeAfter) <= MAX_EXCERPT_FILE_BYTES
    ) {
      change.changedLines = changedLines(bufA, bufB)
    }
    files.push(change)
  }

  // A package that changes its module format ships the same file under another name: `index.mjs`
  // gone, `index.js` new. The new one is compared with the removed one closest to it, and a removed
  // format whose name another changed file has gets no excerpt: it would say that file over again.
  // Nor does a new one that differs from the removed one in its spacing at most: git is not run
  // to find nothing, once for each of a package's files.
  const formats = new Map<string, FileChange[]>()
  for (const change of files) {
    const key = excluded(change) ? null : formatKey(change.path)
    if (key) formats.set(key, [...(formats.get(key) ?? []), change])
  }
  const comparedWith = new Map<string, {path: string; lines: number}>()
  for (const group of formats.values()) {
    const removed = group.filter((c) => c.change === 'removed')
    const kept = group.find((c) => c.change !== 'removed')
    if (removed.length === 0 || !kept) continue
    for (const c of removed) c.sameFileAs = kept.path
    for (const added of group.filter((c) => c.change === 'added')) {
      // Closest as the comparison will read the two: not by how each is indented.
      const now = spaceSquashed(readFileSync(after.get(added.path) as string))
      const [closest] = removed
        .map((c) => {
          const was = spaceSquashed(readFileSync(before.get(c.path) as string))
          return {
            path: c.path,
            same: was === now,
            lines: changedLines(Buffer.from(was), Buffer.from(now)),
          }
        })
        .sort(
          (x, y) => Number(y.same) - Number(x.same) || x.lines - y.lines,
        ) as [{path: string; same: boolean; lines: number}]
      if (closest.same) added.sameFileAs = closest.path
      else
        comparedWith.set(added.path, {path: closest.path, lines: closest.lines})
    }
  }

  const hinted = (change: FileChange) =>
    opts.hints.some((hint) => hint && change.path.includes(hint))
  const lines = (change: FileChange) =>
    comparedWith.get(change.path)?.lines ?? change.changedLines ?? 0
  // Every line of a file added or removed whole counts as changed, so by lines alone such files
  // stand first and a package that drops thousands of them leaves the files that changed no room.
  const whole = (change: FileChange) =>
    change.change !== 'modified' && !comparedWith.has(change.path)
  let candidates = files
    .filter((change) => !excluded(change) && !change.sameFileAs)
    .sort(
      (x, y) =>
        TIER[x.category] - TIER[y.category] ||
        Number(hinted(y)) - Number(hinted(x)) ||
        Number(whole(x)) - Number(whole(y)) ||
        lines(y) - lines(x) ||
        (x.path < y.path ? -1 : x.path > y.path ? 1 : 0),
    )
  // Bundles repeat the code they were built from; they are read only when no other code changed.
  if (candidates.some((c) => c.category === 'code'))
    candidates = candidates.filter((c) => c.category !== 'bundle')

  const excerpts: Excerpt[] = []
  const all = new Map<Excerpt, string[]>()
  const omitted: string[] = []
  let used = 0
  for (const change of candidates) {
    const room = Math.min(FIRST_CAP, opts.budgetChars - used)
    const from = comparedWith.get(change.path)?.path
    // Room for the header and some of a hunk, or the file is listed as left out.
    if (room < header(change.path, from).length + 120) {
      omitted.push(change.path)
      continue
    }
    const hunks = await patchFor(change, dirA, dirB, from)
    if (hunks.length === 0) continue
    const first = fit(change.path, hunks, room, from)
    if (!first) {
      omitted.push(change.path)
      continue
    }
    const excerpt: Excerpt = {
      path: change.path,
      category: change.category,
      patch: first.patch,
      hunks: hunks.length,
      hunksShown: first.hunksShown,
      truncated: first.truncated,
    }
    used += first.patch.length
    excerpts.push(excerpt)
    all.set(excerpt, hunks)
  }
  // Second pass, in the same order: give the files that were cut more room, up to FILE_CAP each.
  for (const excerpt of excerpts) {
    if (!excerpt.truncated) continue
    const room = Math.min(
      FILE_CAP,
      excerpt.patch.length + opts.budgetChars - used,
    )
    if (room <= excerpt.patch.length) continue
    const more = fit(
      excerpt.path,
      all.get(excerpt) as string[],
      room,
      comparedWith.get(excerpt.path)?.path,
    )
    if (!more || more.patch.length <= excerpt.patch.length) continue
    used += more.patch.length - excerpt.patch.length
    excerpt.patch = more.patch
    excerpt.hunksShown = more.hunksShown
    excerpt.truncated = more.truncated
  }
  return {status: 'ok', files, excerpts, omitted}
}
