import {readdirSync, readFileSync, statSync} from 'node:fs'
import {basename, join, relative} from 'node:path'

import {run} from '../exec.ts'
import type {EvidenceStatus} from '../types.ts'

export interface FileChange {
  path: string
  change: 'added' | 'removed' | 'modified'
  binary: boolean
  sizeBefore: number
  sizeAfter: number
  /** Lines present on only one side, a cheap stand-in for the size of the change; null for binary or oversized files. */
  changedLines: number | null
}

export interface FileDiff {
  status: EvidenceStatus
  files: FileChange[]
  excerpts: {path: string; patch: string}[]
  omitted: string[]
}

const MAX_EXCERPT_FILE_BYTES = 300 * 1024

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

function excluded(change: FileChange): boolean {
  const name = basename(change.path)
  return (
    change.binary ||
    change.path === 'package.json' ||
    name.endsWith('.map') ||
    name.includes('.min.') ||
    Math.max(change.sizeBefore, change.sizeAfter) > MAX_EXCERPT_FILE_BYTES
  )
}

function priority(change: FileChange, hints: string[]): number {
  const dts = /\.d\.[cm]?ts$/.test(change.path)
  const hinted = hints.some((hint) => hint && change.path.includes(hint))
  if (dts) return hinted ? 0 : 1
  if (/^(changelog|history)/i.test(basename(change.path))) return 2
  return hinted ? 3 : 4
}

async function patchFor(
  change: FileChange,
  dirA: string,
  dirB: string,
): Promise<string> {
  const before =
    change.change === 'added' ? '/dev/null' : join(dirA, change.path)
  const after =
    change.change === 'removed' ? '/dev/null' : join(dirB, change.path)
  const result = await run('git', [
    'diff',
    '--no-index',
    '--no-color',
    '--no-renames',
    '--no-ext-diff',
    // Fixed context, so a user's diff.context setting cannot change what fits the budget.
    '--unified=3',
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
  const lines = result.stdout.split('\n')
  const hunks = lines.slice(lines.findIndex((line) => line.startsWith('@@')))
  const body = /^(changelog|history)/i.test(basename(change.path))
    ? hunks.filter((line) => line.startsWith('+'))
    : hunks
  return `--- a/${change.path}\n+++ b/${change.path}\n${body.join('\n').replace(/\n+$/, '')}\n`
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

  const candidates = files
    .filter((change) => !excluded(change))
    .sort(
      (x, y) =>
        priority(x, opts.hints) - priority(y, opts.hints) ||
        (x.changedLines ?? 0) - (y.changedLines ?? 0) ||
        (x.path < y.path ? -1 : x.path > y.path ? 1 : 0),
    )
  const excerpts: FileDiff['excerpts'] = []
  const omitted: string[] = []
  let used = 0
  for (const change of candidates) {
    const patch = await patchFor(change, dirA, dirB)
    if (used + patch.length > opts.budgetChars) {
      omitted.push(change.path)
      continue
    }
    used += patch.length
    excerpts.push({path: change.path, patch})
  }
  return {status: 'ok', files, excerpts, omitted}
}
