import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'

import {describe, expect, it} from 'vitest'

import {diffFiles} from '../../src/diff/files.ts'

function tree(files: Record<string, string | Buffer>): string {
  const root = mkdtempSync(join(tmpdir(), 'bumplens-files-'))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), {recursive: true})
    writeFileSync(join(root, path), content)
  }
  return root
}

describe('diffFiles', () => {
  const a = tree({
    'package.json': '{"version":"1.0.0"}',
    'index.d.ts': 'export declare function run(): void\n',
    'lib/client.js': 'exports.client = 1\n',
    'lib/other.js': 'exports.other = 1\n',
    'lib/gone.js': 'x\n',
    'index.js.map': '{}',
    'logo.png': Buffer.from([0, 1, 2, 3]),
    'CHANGELOG.md': '# 1.0.0\n- first\n',
  })
  const b = tree({
    'package.json': '{"version":"1.1.0"}',
    'index.d.ts': 'export declare function run(force?: boolean): void\n',
    'lib/client.js': 'exports.client = 2\n',
    'lib/other.js': 'exports.other = 2\n',
    'lib/new.js': 'y\n',
    'index.js.map': '{"a":1}',
    'logo.png': Buffer.from([0, 1, 2, 4]),
    'CHANGELOG.md': '# 1.1.0\n- added force\n# 1.0.0\n- first\n',
  })

  it('classifies changed files and flags binaries', async () => {
    const diff = await diffFiles(a, b, {budgetChars: 100_000, hints: []})
    expect(diff.status).toBe('ok')
    const byPath = Object.fromEntries(diff.files.map((f) => [f.path, f]))
    expect(byPath['lib/new.js']?.change).toBe('added')
    expect(byPath['lib/gone.js']?.change).toBe('removed')
    expect(byPath['index.d.ts']?.change).toBe('modified')
    expect(byPath['logo.png']?.binary).toBe(true)
    expect(byPath['package.json']?.changedLines).toBe(2)
    expect(byPath['logo.png']?.changedLines).toBeNull()
    expect(diff.files.map((f) => f.path)).not.toContain('README.md')
  })

  it('orders excerpts by priority and excludes package.json, maps and binaries', async () => {
    const diff = await diffFiles(a, b, {
      budgetChars: 100_000,
      hints: ['client'],
    })
    expect(diff.excerpts.map((e) => e.path)).toEqual([
      'index.d.ts',
      'CHANGELOG.md',
      'lib/client.js',
      'lib/gone.js',
      'lib/new.js',
      'lib/other.js',
    ])
  })

  it('ranks by changed lines rather than size, and skips files binary on either side', async () => {
    const lines = (n: number, c: string) =>
      Array.from({length: n}, () => c).join('\n')
    const x = tree({
      'big.js': lines(100, 'a'),
      'small.js': `${lines(99, 'a')}\nb`,
      'was-bin.txt': Buffer.from([0, 1]),
    })
    const y = tree({
      'big.js': lines(100, 'z'),
      'small.js': `${lines(99, 'a')}\nbc`,
      'was-bin.txt': 'text now\n',
    })
    const diff = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
    expect(diff.excerpts.map((e) => e.path)).toEqual(['small.js', 'big.js'])
  })

  it('keeps only added lines for changelogs and hides temp paths', async () => {
    const diff = await diffFiles(a, b, {budgetChars: 100_000, hints: []})
    const changelog = diff.excerpts.find((e) => e.path === 'CHANGELOG.md')!
    expect(changelog.patch).toContain('+- added force')
    expect(changelog.patch).not.toContain('- first')
    for (const excerpt of diff.excerpts) {
      expect(excerpt.patch).not.toContain(tmpdir().replace(/^\//, ''))
      expect(
        excerpt.patch.startsWith(
          `--- a/${excerpt.path}\n+++ b/${excerpt.path}\n`,
        ),
      ).toBe(true)
    }
  })

  it('lists files that do not fit the budget as omitted', async () => {
    const diff = await diffFiles(a, b, {budgetChars: 200, hints: []})
    expect(diff.excerpts.length).toBeGreaterThan(0)
    expect(diff.omitted.length).toBeGreaterThan(0)
    const total = diff.excerpts.reduce((n, e) => n + e.patch.length, 0)
    expect(total).toBeLessThanOrEqual(200)
  })

  it('ignores the user diff.context setting', async () => {
    const lines = Array.from({length: 40}, (_, i) => `line ${i}`)
    const x = tree({'a.js': lines.join('\n')})
    const changed = [...lines]
    changed[20] = 'changed'
    const y = tree({'a.js': changed.join('\n')})
    const previous = process.env.GIT_CONFIG_PARAMETERS
    process.env.GIT_CONFIG_PARAMETERS = "'diff.context=20'"
    try {
      const diff = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
      expect(
        diff.excerpts[0]?.patch.split('\n').filter((l) => l.startsWith(' ')),
      ).toHaveLength(6)
    } finally {
      if (previous === undefined) delete process.env.GIT_CONFIG_PARAMETERS
      else process.env.GIT_CONFIG_PARAMETERS = previous
    }
  })
})
