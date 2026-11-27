import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

import {describe, expect, it} from 'vitest'

import {readChangelog} from '../../src/diff/changelog.ts'

const fixture = (name: string) =>
  fileURLToPath(new URL(`../fixtures/changelog/${name}/`, import.meta.url))

function dir(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'bumplens-changelog-'))
  mkdirSync(root, {recursive: true})
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(root, name), text)
  return root
}

describe('readChangelog', () => {
  it('reads a conventional changelog section by subheading and drops the contributor list', () => {
    const range = readChangelog(fixture('axios'), '1.11.0', '1.12.0')
    expect(range.status).toBe('ok')
    expect(range.file).toBe('CHANGELOG.md')
    expect(range.versions).toEqual(['1.12.0'])
    expect(range.entries.map((e) => e.section)).not.toContain(
      'Contributors to this release',
    )
    expect(range.entries).toContainEqual({
      version: '1.12.0',
      section: 'Bug Fixes',
      text: 'fetch-adapter: set correct Content-Type for Node FormData (#6998)',
    })
    expect(range.entries).toContainEqual({
      version: '1.12.0',
      section: 'Bug Fixes',
      text: 'node: enforce maxContentLength for data: URLs (#7011)',
    })
    expect(range.entries.filter((e) => e.section === 'Features').length).toBe(4)
  })

  it('reads setext headings and joins nested items to their parent', () => {
    const range = readChangelog(fixture('express'), '4.21.0', '4.21.2')
    expect(range.versions).toEqual(['4.21.2', '4.21.1'])
    expect(range.entries.filter((e) => e.version === '4.21.2')).toEqual([
      {
        version: '4.21.2',
        text: 'deps: path-to-regexp@0.1.12; Fix backtracking protection',
      },
      {
        version: '4.21.2',
        text: 'deps: path-to-regexp@0.1.11; Throws an error on invalid path values',
      },
    ])
    expect(range.entries.some((e) => e.version === '4.21.0')).toBe(false)
  })

  it('reads the same range for a downgrade', () => {
    const range = readChangelog(fixture('express'), '4.21.2', '4.21.0')
    expect(range.versions).toEqual(['4.21.2', '4.21.1'])
  })

  it('tells a missing changelog from one it could not read', () => {
    expect(
      readChangelog(dir({'README.md': '# x'}), '1.0.0', '1.1.0').status,
    ).toBe('none')
    const unreadable = readChangelog(
      dir({'CHANGELOG.md': '# Changelog\n\nSee the releases page.\n'}),
      '1.0.0',
      '1.1.0',
    )
    expect(unreadable).toMatchObject({status: 'unparsed', file: 'CHANGELOG.md'})
    const stale = readChangelog(
      dir({'CHANGELOG.md': '## 0.9.0\n- old\n'}),
      '1.0.0',
      '1.1.0',
    )
    expect(stale.status).toBe('unparsed')
  })

  it('accepts version heading variants and caps the entries', () => {
    const text = [
      '## [2.0.0](https://x) (2026-01-01)',
      '### BREAKING CHANGES',
      ...Array.from({length: 100}, (_, i) => `* item ${i}`),
      '## v1.5.0 - 2025-12-01',
      '- five',
      '# Version 1.2.0',
      '- two',
    ].join('\n')
    const range = readChangelog(dir({'changelog.md': text}), '1.0.0', '2.0.0')
    expect(range.versions).toEqual(['2.0.0', '1.5.0', '1.2.0'])
    expect(range.entries).toHaveLength(80)
    expect(range.truncated).toBe(true)
    expect(range.entries[0]).toEqual({
      version: '2.0.0',
      section: 'BREAKING CHANGES',
      text: 'item 0',
    })
  })

  it('keeps wrapped lines with their entry and drops children of left-out parents', () => {
    const text = [
      '## 2.0.0',
      '### Features',
      '* remove the legacy adapter',
      '  only when `legacy: false` is set; otherwise it stays',
      '### Contributors',
      '* alice',
      '  * nested under a left-out parent',
      '### Bug Fixes',
      ...Array.from({length: 81}, (_, i) => `* fix ${i}`),
      '  * child of the 81st, which is over the cap',
    ].join('\n')
    const range = readChangelog(dir({'CHANGELOG.md': text}), '1.0.0', '2.0.0')
    expect(range.entries[0]).toEqual({
      version: '2.0.0',
      section: 'Features',
      text: 'remove the legacy adapter only when `legacy: false` is set; otherwise it stays',
    })
    expect(range.entries.some((e) => e.text.includes('nested under'))).toBe(
      false,
    )
    expect(
      range.entries.some((e) => e.text.includes('child of the 81st')),
    ).toBe(false)
    expect(range.truncated).toBe(true)
  })

  it('keeps code spans as written and reads rst changelogs', () => {
    const range = readChangelog(
      dir({
        'CHANGELOG.rst': [
          '2.0.0',
          '=====',
          '',
          '- **core:** guard `__proto__` keys and match `src/**/*.js` only',
          '',
          '1.0.0',
          '=====',
          '',
          '- first',
        ].join('\n'),
      }),
      '1.0.0',
      '2.0.0',
    )
    expect(range).toMatchObject({
      status: 'ok',
      file: 'CHANGELOG.rst',
      versions: ['2.0.0'],
    })
    expect(range.entries).toEqual([
      {
        version: '2.0.0',
        text: 'core: guard `__proto__` keys and match `src/**/*.js` only',
      },
    ])
  })

  it('treats versions with build metadata as headings and finds a changelog in a subfolder', () => {
    const text = [
      '## 1.2.0',
      '- in range',
      '## 1.0.0+build.1',
      '- out of range',
    ].join('\n')
    const range = readChangelog(dir({'CHANGELOG.md': text}), '1.1.0', '1.2.0')
    expect(range.entries.map((e) => e.text)).toEqual(['in range'])
    const root = mkdtempSync(join(tmpdir(), 'bumplens-changelog-'))
    mkdirSync(join(root, 'docs'))
    writeFileSync(join(root, 'docs', 'CHANGELOG.md'), '## 1.2.0\n- nested\n')
    expect(readChangelog(root, '1.1.0', '1.2.0')).toMatchObject({
      status: 'ok',
      file: 'docs/CHANGELOG.md',
      entries: [{version: '1.2.0', text: 'nested'}],
    })
  })
})
