import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'

import {describe, expect, it} from 'vitest'

import {categorize, diffFiles, hunkOrder} from '../../src/diff/files.ts'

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

  it('orders excerpts code first and leaves out the manifest, changelogs, maps and binaries', async () => {
    const diff = await diffFiles(a, b, {
      budgetChars: 100_000,
      hints: ['client'],
    })
    // Code that changed, then code removed or added whole, and only then the changed types.
    expect(diff.excerpts.map((e) => e.path)).toEqual([
      'lib/client.js',
      'lib/other.js',
      'lib/gone.js',
      'lib/new.js',
      'index.d.ts',
    ])
    expect(diff.files.find((f) => f.path === 'CHANGELOG.md')?.category).toBe(
      'changelog',
    )
  })

  it('puts files with more changed lines first and skips files binary on either side', async () => {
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
    expect(diff.excerpts.map((e) => e.path)).toEqual(['big.js', 'small.js'])
  })

  it('hides temp paths in patch headers', async () => {
    const diff = await diffFiles(a, b, {budgetChars: 100_000, hints: []})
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
      // Two lines of context on each side, whatever the user configured.
      expect(
        diff.excerpts[0]?.patch.split('\n').filter((l) => l.startsWith(' ')),
      ).toHaveLength(4)
    } finally {
      if (previous === undefined) delete process.env.GIT_CONFIG_PARAMETERS
      else process.env.GIT_CONFIG_PARAMETERS = previous
    }
  })
})

describe('diffFiles hunk order', () => {
  it('gives a code hunk room before an import-only hunk, and shows them in file order', async () => {
    const body = Array.from({length: 60}, (_, i) => `const v${i} = ${i}`)
    const before = ["import a from './a.js'", '', ...body].join('\n')
    const changedBody = body.map((l, i) => (i >= 30 && i < 40 ? `${l} + 1` : l))
    const after = [
      "import a from './a.js'",
      "import b from './b.js'",
      '',
      ...changedBody,
    ].join('\n')
    const x = tree({'lib/a.js': before})
    const y = tree({'lib/a.js': after})
    // Room for the code hunk alone: it is shown, the import hunk is the one left out.
    const small = await diffFiles(x, y, {budgetChars: 420, hints: []})
    const patch = small.excerpts[0]?.patch ?? ''
    expect(patch).toContain('+const v30 = 30 + 1')
    expect(patch).not.toContain("+import b from './b.js'")
    expect(small.excerpts[0]).toMatchObject({
      hunks: 2,
      hunksShown: 1,
      truncated: true,
    })
    // Room for both: the import hunk comes back first, where it is in the file.
    const all = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
    const full = all.excerpts[0]?.patch ?? ''
    expect(full.indexOf("+import b from './b.js'")).toBeLessThan(
      full.indexOf('+const v30'),
    )
    expect(all.excerpts[0]).toMatchObject({
      hunks: 2,
      hunksShown: 2,
      truncated: false,
    })
  })
})

describe('hunkOrder', () => {
  it('counts a hunk as import-only only when every changed line is a whole import statement', () => {
    const h = (...lines: string[]) => ['@@ -1,1 +1,1 @@', ...lines].join('\n')
    expect(
      hunkOrder([
        h("+import a from './a.js'", "-import {b} from 'b'"),
        h('+run()'),
      ]),
    ).toEqual([1, 0])
    expect(
      hunkOrder([
        h("+import dep from 'dep'; export const timeout = 0;"),
        h('+run()'),
      ]),
    ).toEqual([0, 1])
    expect(
      hunkOrder([h("+const x = require('x'); x.go()"), h('+run()')]),
    ).toEqual([0, 1])
    expect(
      hunkOrder([
        h(
          "+export * from './x.js'",
          "+} from './y.js'",
          "+const {a} = require('a')",
        ),
        h('+run()'),
      ]),
    ).toEqual([1, 0])
    expect(
      hunkOrder([h("+const {a: b, c} = require('a')"), h('+run()')]),
    ).toEqual([1, 0])
    // A default or a computed key in a destructured require is code.
    expect(
      hunkOrder([
        h(
          "-const {timeout = 1000} = require('./config')",
          "+const {timeout = 0} = require('./config')",
        ),
        h('+run()'),
      ]),
    ).toEqual([0, 1])
    expect(
      hunkOrder([h("+const {[key]: v} = require('a')"), h('+run()')]),
    ).toEqual([0, 1])
  })
})

describe('hunkOrder of large hunks', () => {
  it('gives a hunk that would take more than half of a file its turn after the other code hunks', () => {
    const big = `@@ -1,1 +1,1 @@\n-${'a'.repeat(4_100)}\n+b`
    const small = (n: number) => `@@ -${n},1 +${n},1 @@\n-x${n}\n+y${n}`
    const imports =
      "@@ -90,1 +90,1 @@\n-import a from './a.js'\n+import b from './b.js'"
    expect(hunkOrder([big, small(10), imports, small(20)])).toEqual([
      1, 3, 0, 2,
    ])
    // Half or less is no large hunk: file order stays.
    const half = `@@ -1,1 +1,1 @@\n-${'a'.repeat(3_900)}\n+b`
    expect(hunkOrder([half, small(10)])).toEqual([0, 1])
  })
})

describe('a hunk too long for any file', () => {
  it('shows its start beside the hunks that fit, not nothing of it', async () => {
    const big = (c: string) =>
      Array.from({length: 300}, (_, i) => `const big${i} = '${c.repeat(30)}'`)
    const keep = Array.from({length: 20}, (_, i) => `keep${i}()`)
    const x = tree({
      'lib/a.js': [...big('x'), ...keep, 'const last = 1'].join('\n'),
    })
    const y = tree({
      'lib/a.js': [...big('y'), ...keep, 'const last = 2'].join('\n'),
    })
    const diff = await diffFiles(x, y, {budgetChars: 60_000, hints: []})
    const patch = diff.excerpts[0]?.patch ?? ''
    expect(patch).toContain('+const last = 2')
    expect(patch).toContain("-const big0 = 'xxx")
    expect(patch).toContain('… (hunk cut)')
    expect(patch.length).toBeLessThanOrEqual(8_000)
    // The long hunk is first in the file, and its cut end comes before the hunk after it.
    expect(patch.indexOf('… (hunk cut)')).toBeLessThan(
      patch.indexOf('+const last = 2'),
    )
    expect(diff.excerpts[0]).toMatchObject({
      hunks: 2,
      hunksShown: 2,
      truncated: true,
    })
  })
})

describe('diffFiles small budgets and odd lines', () => {
  it('leaves a file out rather than show a hunk header with none of its lines', async () => {
    // git puts the enclosing function after `@@`: a long name makes a long hunk header.
    const lines = [
      `function ${'f'.repeat(60)}() {`,
      '  a',
      '  b',
      '  c',
      `  ${'x'.repeat(100)}`,
      '}',
    ]
    const x = tree({'lib/a.js': `${lines.join('\n')}\n`})
    const y = tree({
      'lib/a.js': `${lines.map((l, i) => (i === 4 ? `${l}y` : l)).join('\n')}\n`,
    })
    const header = '--- a/lib/a.js\n+++ b/lib/a.js\n'.length
    const diff = await diffFiles(x, y, {budgetChars: header + 120, hints: []})
    expect(diff.excerpts).toEqual([])
    expect(diff.omitted).toEqual(['lib/a.js'])
  })

  it('leaves a file out rather than show a cut hunk with only context lines', async () => {
    const lines = [`  ${'x'.repeat(100)}`, '  b', '  c', '  d']
    const x = tree({'lib/a.js': `${lines.join('\n')}\n`})
    const y = tree({
      'lib/a.js': `${lines.map((l, i) => (i === 2 ? `${l}y` : l)).join('\n')}\n`,
    })
    const header = '--- a/lib/a.js\n+++ b/lib/a.js\n'.length
    const diff = await diffFiles(x, y, {budgetChars: header + 120, hints: []})
    expect(diff.excerpts).toEqual([])
    expect(diff.omitted).toEqual(['lib/a.js'])
  })

  it('cuts a long changed line after short context lines instead of leaving the file out', async () => {
    const lines = ['  a', '  b', '  c', `  ${'x'.repeat(500)}`]
    const x = tree({'lib/a.js': `${lines.join('\n')}\n`})
    const y = tree({
      'lib/a.js': `${lines.map((l, i) => (i === 3 ? `${l}y` : l)).join('\n')}\n`,
    })
    const header = '--- a/lib/a.js\n+++ b/lib/a.js\n'.length
    const diff = await diffFiles(x, y, {budgetChars: header + 120, hints: []})
    expect(diff.excerpts.map((e) => e.patch)).toEqual([
      expect.stringMatching(/\n {3}c\n- {2}x+…\n… \(hunk cut\)\n$/),
    ])
  })

  it('judges an import line with a long run of spaces quickly', () => {
    // Short of a large hunk, which would wait for the other one whatever it is.
    const line = `+import dep${' '.repeat(3000)}from 'dep'; // comment`
    const started = performance.now()
    expect(hunkOrder([`@@ -1 +1 @@\n${line}`, '@@ -9 +9 @@\n+run()'])).toEqual([
      0, 1,
    ])
    expect(performance.now() - started).toBeLessThan(200)
    // The same statement with ordinary spacing still counts as an import.
    expect(
      hunkOrder([
        `@@ -1 +1 @@\n+import   dep   from 'dep'`,
        '@@ -9 +9 @@\n+run()',
      ]),
    ).toEqual([1, 0])
  })
})

describe('categorize', () => {
  it('tells code from bundles, types, tests, docs and changelogs', () => {
    const cases: [string, string][] = [
      ['lib/adapters/fetch.js', 'code'],
      ['src/index.ts', 'code'],
      ['dist/axios.js', 'bundle'],
      ['index.min.js', 'bundle'],
      ['umd/react.js', 'bundle'],
      ['index.d.ts', 'types'],
      ['types/index.d.cts', 'types'],
      ['test/a.js', 'test'],
      ['src/a.spec.ts', 'test'],
      ['README.md', 'docs'],
      ['docs/guide.html', 'docs'],
      ['CHANGELOG.md', 'changelog'],
      ['History.md', 'changelog'],
      ['package.json', 'manifest'],
      ['lib/data.json', 'other'],
      ['lib/history.js', 'code'],
      ['src/changes.ts', 'code'],
      ['src/release.d.ts', 'types'],
      ['RELEASES.md', 'changelog'],
    ]
    for (const [path, category] of cases)
      expect([path, categorize(path, 10, 10)]).toEqual([path, category])
    expect(categorize('lib/huge.js', 10, 400 * 1024)).toBe('bundle')
  })
})

describe('excerpt selection', () => {
  const lines = (n: number, c: string) =>
    Array.from({length: n}, (_, i) => `${c} ${i}`).join('\n')

  it('reads bundles only when no other code changed, and keeps both ESM and CommonJS copies', async () => {
    const x = tree({
      'dist/index.js': 'a\n',
      'esm/util.js': 'u\n',
      'cjs/util.js': 'u\n',
    })
    const y = tree({
      'dist/index.js': 'b\n',
      'esm/util.js': 'v\n',
      'cjs/util.js': 'w\n',
    })
    const diff = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
    expect(diff.excerpts.map((e) => e.path)).toEqual([
      'cjs/util.js',
      'esm/util.js',
    ])
    const onlyBundle = await diffFiles(
      tree({'dist/index.js': 'a\n'}),
      tree({'dist/index.js': 'b\n'}),
      {budgetChars: 100_000, hints: []},
    )
    expect(onlyBundle.excerpts.map((e) => [e.path, e.category])).toEqual([
      ['dist/index.js', 'bundle'],
    ])
  })

  it('spreads the budget over files and cuts at hunk boundaries, saying so', async () => {
    // big.js has many separate hunks; the small files must still get in.
    const before = Array.from({length: 400}, (_, i) => `keep ${i}`)
    const after = before.map((l, i) => (i % 10 === 0 ? `changed ${i}` : l))
    const x = tree({
      'big.js': before.join('\n'),
      'a.js': 'a\n',
      'b.js': 'b\n',
    })
    const y = tree({
      'big.js': after.join('\n'),
      'a.js': 'A\n',
      'b.js': 'B\n',
    })
    const diff = await diffFiles(x, y, {budgetChars: 3_000, hints: []})
    expect(diff.excerpts.map((e) => e.path)).toEqual(['big.js', 'a.js', 'b.js'])
    const big = diff.excerpts[0]!
    expect(big.hunks).toBe(40)
    expect(big.truncated).toBe(true)
    expect(big.hunksShown).toBeLessThan(40)
    expect(
      big.patch.split('\n').filter((l) => l.startsWith('@@')),
    ).toHaveLength(big.hunksShown)
    const total = diff.excerpts.reduce((n, e) => n + e.patch.length, 0)
    expect(total).toBeLessThanOrEqual(3_000)
  })

  it('cuts a single oversized hunk at a line and marks the cut', async () => {
    const diff = await diffFiles(
      tree({'one.js': lines(600, 'old')}),
      tree({'one.js': lines(600, 'new')}),
      {budgetChars: 100_000, hints: []},
    )
    const one = diff.excerpts[0]!
    expect(one.hunks).toBe(1)
    expect(one.truncated).toBe(true)
    expect(one.patch.endsWith('… (hunk cut)\n')).toBe(true)
    expect(one.patch.length).toBeLessThanOrEqual(8_000)
  })

  it('leaves out a file whose header alone would not fit', async () => {
    const long = `${'deep/'.repeat(24)}file.js`
    const diff = await diffFiles(tree({[long]: 'a\n'}), tree({[long]: 'b\n'}), {
      budgetChars: 200,
      hints: [],
    })
    expect(diff.excerpts).toEqual([])
    expect(diff.omitted).toEqual([long])
  })
})

describe('the same file in another module format', () => {
  const source = (indent: string, dedupe: boolean) =>
    [
      'function plugin() {',
      `${indent}const name = 'plugin'`,
      `${indent}const order = 'pre'`,
      `${indent}return {`,
      `${indent}${indent}name,`,
      `${indent}${indent}order,`,
      ...(dedupe ? [`${indent}${indent}dedupe: ['react'],`] : []),
      `${indent}${indent}apply: 'serve',`,
      `${indent}}`,
      '}',
      'export default plugin',
      '',
    ].join('\n')
  const changed = (patch: string) =>
    patch.split('\n').filter((l) => /^[+-](?![+-])/.test(l))

  it('diffs an added script against the removed one of its name, indentation aside', async () => {
    const x = tree({'dist/index.mjs': source('  ', true)})
    const y = tree({'dist/index.js': source('\t', false)})
    const diff = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
    expect(diff.files.map((f) => [f.path, f.change])).toEqual([
      ['dist/index.js', 'added'],
      ['dist/index.mjs', 'removed'],
    ])
    // One excerpt, of what changed between the two: the lines indented anew are not in it.
    expect(diff.excerpts.map((e) => e.path)).toEqual(['dist/index.js'])
    const patch = diff.excerpts[0]?.patch ?? ''
    expect(
      patch.startsWith('--- a/dist/index.mjs\n+++ b/dist/index.js\n'),
    ).toBe(true)
    expect(changed(patch)).toEqual(["-    dedupe: ['react'],"])
    expect(diff.omitted).toEqual([])
  })

  it('still shows a change that is whitespace inside a string', async () => {
    const x = tree({
      'dist/index.mjs': 'const header = "Bearer " + token\nexport {header}\n',
    })
    const y = tree({
      'dist/index.js': 'const header = "Bearer" + token\nexport {header}\n',
    })
    const diff = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
    expect(changed(diff.excerpts[0]?.patch ?? '')).toEqual([
      '-const header = "Bearer " + token',
      '+const header = "Bearer" + token',
    ])
  })

  it('shows nothing of a file that changed its format and its indentation and no more', async () => {
    const x = tree({'dist/index.mjs': source('  ', true)})
    const y = tree({'dist/index.js': source('\t', true)})
    const diff = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
    expect(diff.files.map((f) => [f.path, f.change, f.sameFileAs])).toEqual([
      ['dist/index.js', 'added', 'dist/index.mjs'],
      ['dist/index.mjs', 'removed', 'dist/index.js'],
    ])
    expect(diff.excerpts).toEqual([])
    expect(diff.omitted).toEqual([])
  })

  it('goes through thousands of files that only changed their format without comparing each with all the others or running git for each', async () => {
    const names = Array.from({length: 6_000}, (_, i) => `lib/f${i}`)
    const x = tree(Object.fromEntries(names.map((n) => [`${n}.mjs`, 'a\n'])))
    const y = tree(Object.fromEntries(names.map((n) => [`${n}.js`, 'a\n'])))
    const started = performance.now()
    const diff = await diffFiles(x, y, {budgetChars: 60_000, hints: []})
    const took = performance.now() - started
    expect(diff.files).toHaveLength(12_000)
    expect(diff.excerpts).toEqual([])
    expect(took).toBeLessThan(2_500)
  })

  it('takes the removed script closest to the added one, and shows the other format of it nowhere', async () => {
    const cjs = `'use strict'\n${source('  ', true).replace('export default plugin', 'module.exports = plugin')}`
    const x = tree({
      'dist/index.cjs': cjs,
      'dist/index.mjs': source('  ', true),
    })
    const y = tree({'dist/index.js': source('  ', false)})
    const diff = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
    expect(diff.files.map((f) => f.path)).toEqual([
      'dist/index.cjs',
      'dist/index.js',
      'dist/index.mjs',
    ])
    expect(diff.excerpts.map((e) => e.path)).toEqual(['dist/index.js'])
    expect(diff.excerpts[0]?.patch).toContain('--- a/dist/index.mjs\n')
    expect(diff.omitted).toEqual([])
  })

  it('takes the removed script closest in what it says, not in how it is indented', async () => {
    // The CommonJS one is indented like the new file; the ES module one is the new file, spacing aside.
    const cjs = `'use strict'\n${source('\t', true).replace('export default plugin', 'module.exports = plugin')}`
    const x = tree({
      'dist/index.cjs': cjs,
      'dist/index.mjs': source('  ', true),
    })
    const y = tree({'dist/index.js': source('\t', true)})
    const diff = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
    expect(diff.excerpts).toEqual([])
    expect(diff.files.find((f) => f.path === 'dist/index.js')?.sameFileAs).toBe(
      'dist/index.mjs',
    )
  })

  it('reads space at the end of a last line without a newline as git does', async () => {
    const x = tree({'dist/index.mjs': 'export const a = 1 '})
    const y = tree({'dist/index.js': 'export const a = 1'})
    const diff = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
    expect(diff.excerpts).toEqual([])
    // Known the same before git is asked: it would be run for nothing, a file at a time.
    expect(diff.files.find((f) => f.path === 'dist/index.js')?.sameFileAs).toBe(
      'dist/index.mjs',
    )
  })

  it('shows no removed format of a script or a declaration file whose name another changed file has', async () => {
    const x = tree({
      'dist/index.cjs': source('  ', true),
      'dist/index.mjs': source('  ', true),
      'dist/index.d.ts': 'export declare const a: 1\n',
      'dist/index.d.cts': 'export declare const a: 1\n',
      'dist/index.d.mts': 'export declare const a: 1\n',
    })
    const y = tree({
      'dist/index.mjs': source('  ', false),
      'dist/index.d.ts': 'export declare const a: 2\n',
    })
    const diff = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
    expect(diff.excerpts.map((e) => e.path).sort()).toEqual([
      'dist/index.d.ts',
      'dist/index.mjs',
    ])
    // Each stays in the file list and says which changed file it is a format of.
    expect(
      diff.files
        .filter((f) => f.change === 'removed')
        .map((f) => [f.path, f.sameFileAs]),
    ).toEqual([
      ['dist/index.cjs', 'dist/index.mjs'],
      ['dist/index.d.cts', 'dist/index.d.ts'],
      ['dist/index.d.mts', 'dist/index.d.ts'],
    ])
    expect(
      diff.files.find((f) => f.path === 'dist/index.mjs'),
    ).not.toHaveProperty('sameFileAs')
    expect(diff.omitted).toEqual([])
  })

  it('keeps a removed file that is no other format of a changed one', async () => {
    const x = tree({
      // A declaration file is no format of a script, nor a file in another folder.
      'lib/a.d.cts': 'export declare const a: 1\n',
      'lib/a.js': 'export const a = 1\n',
      'cjs/b.js': 'exports.b = 1\n',
      'esm/b.js': 'export const b = 1\n',
      'lib/gone.cjs': 'exports.gone = 1\n',
    })
    const y = tree({
      'lib/a.js': 'export const a = 2\n',
      'esm/b.js': 'export const b = 2\n',
    })
    const diff = await diffFiles(x, y, {budgetChars: 100_000, hints: []})
    expect(diff.excerpts.map((e) => e.path).sort()).toEqual([
      'cjs/b.js',
      'esm/b.js',
      'lib/a.d.cts',
      'lib/a.js',
      'lib/gone.cjs',
    ])
  })
})

describe('files added or removed whole', () => {
  const lines = (n: number, word: string) =>
    Array.from({length: n}, (_, i) => `${word}${i}()\n`).join('')
  // Forty files of 400 lines gone at once: any ten of them use up the budget below.
  const gone = Object.fromEntries(
    Array.from({length: 40}, (_, i) => [
      `old/gone${i}.js`,
      lines(400, `gone${i}_`),
    ]),
  )

  it('gives a file that changed its excerpt before larger files that are only on one side', async () => {
    const x = tree({'src/parse.js': `${lines(30, 'keep')}old()\n`, ...gone})
    const y = tree({
      'src/parse.js': `${lines(30, 'keep')}now()\n`,
      'src/added.js': lines(400, 'added'),
    })
    const diff = await diffFiles(x, y, {budgetChars: 20_000, hints: []})
    expect(diff.excerpts[0]?.path).toBe('src/parse.js')
    expect(diff.excerpts[0]?.patch).toContain('-old()\n+now()')
    expect(diff.omitted).not.toContain('src/parse.js')
    // What room is left still goes to the files that came or went whole.
    expect(diff.excerpts.length).toBeGreaterThan(1)
  })

  it('counts a file compared with its removed format as one that changed', async () => {
    const x = tree({'lib/index.mjs': `${lines(30, 'keep')}old()\n`, ...gone})
    const y = tree({'lib/index.js': `${lines(30, 'keep')}now()\n`})
    const diff = await diffFiles(x, y, {budgetChars: 20_000, hints: []})
    expect(diff.excerpts[0]?.path).toBe('lib/index.js')
    expect(diff.excerpts[0]?.patch).toContain('-old()\n+now()')
  })

  it('still puts a file our code names first, changed or gone', async () => {
    const x = tree({
      'src/parse.js': `${lines(30, 'keep')}old()\n`,
      'src/client.js': lines(5, 'client'),
    })
    const y = tree({'src/parse.js': `${lines(30, 'keep')}now()\n`})
    const diff = await diffFiles(x, y, {
      budgetChars: 20_000,
      hints: ['src/client'],
    })
    expect(diff.excerpts.map((e) => e.path)).toEqual([
      'src/client.js',
      'src/parse.js',
    ])
  })
})
