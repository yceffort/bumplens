import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'

import {beforeAll, describe, expect, it} from 'vitest'

import {runOk} from '../src/exec.ts'
import {scanUsage} from '../src/usage.ts'

let repo: string

const files: Record<string, string> = {
  'src/named.ts':
    "import {create, type Config as C} from 'pkg'\nconst c: C = create()\n",
  'src/default.ts': "import pkg from 'pkg'\npkg()\n",
  'src/ns.ts': "import * as p from 'pkg'\np.foo()\np.bar.baz()\n",
  'src/req.cjs':
    "const {alpha, beta: b} = require('pkg')\nconst whole = require('pkg')\nwhole.gamma()\nrequire('pkg').delta\n",
  'src/dyn.mjs': "const {lazy} = await import('pkg/sub')\n",
  'src/reexport.ts': "export {thing} from 'pkg'\n",
  'src/other.ts': "import x from 'pkg-extra'\nimport y from 'not-pkg'\n",
  'apps/web/page.tsx': "import {web} from 'pkg'\n",
  'apps/api/handler.ts': "import {api} from 'pkg'\n",
}

beforeAll(async () => {
  repo = mkdtempSync(join(tmpdir(), 'bumplens-usage-'))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), {recursive: true})
    writeFileSync(join(repo, path), content)
  }
  await runOk('git', ['init', '-q'], {cwd: repo})
  await runOk('git', ['add', '.'], {cwd: repo})
})

describe('scanUsage', () => {
  const scan = (importers = ['.']) =>
    scanUsage({
      cwd: repo,
      importNames: ['pkg'],
      importers,
      allImporters: ['.', 'apps/web', 'apps/api'],
    })

  it('finds every import form and the names used from the package', async () => {
    const usage = await scan()
    expect(usage.status).toBe('ok')
    const byFile = Object.fromEntries(
      usage.sites.map((s) => [`${s.file}:${s.line}`, s]),
    )
    expect(byFile['src/named.ts:1']).toMatchObject({
      kind: 'import',
      imported: ['create', 'Config'],
    })
    expect(byFile['src/default.ts:1']?.imported).toEqual(['default'])
    expect(byFile['src/ns.ts:1']).toMatchObject({
      imported: ['*'],
      members: ['bar', 'foo'],
    })
    expect(byFile['src/req.cjs:1']).toMatchObject({
      kind: 'require',
      members: ['alpha', 'beta'],
    })
    expect(byFile['src/req.cjs:2']?.members).toEqual(['gamma'])
    expect(byFile['src/req.cjs:4']?.members).toEqual(['delta'])
    expect(byFile['src/dyn.mjs:1']).toMatchObject({
      kind: 'dynamic',
      specifier: 'pkg/sub',
      members: ['lazy'],
    })
    expect(byFile['src/reexport.ts:1']).toMatchObject({
      kind: 'export-from',
      imported: ['thing'],
    })
    expect(usage.sites.some((s) => s.file === 'src/other.ts')).toBe(false)
    expect(usage.specifiers).toEqual(['pkg', 'pkg/sub'])
    expect(usage.usedNames).toEqual([
      'Config',
      'alpha',
      'bar',
      'beta',
      'create',
      'default',
      'delta',
      'foo',
      'gamma',
      'lazy',
      'thing',
    ])
  })

  it('shows lines where the binding is used', async () => {
    const usage = await scan()
    const ns = usage.sites.find((s) => s.file === 'src/ns.ts')!
    expect(ns.snippet).toEqual(['2: p.foo()', '3: p.bar.baz()'])
  })

  it('limits the scan to the changed importers', async () => {
    const root = await scan(['.'])
    expect(root.sites.map((s) => s.file)).not.toContain('apps/web/page.tsx')
    const web = await scan(['apps/web'])
    expect(web.sites.map((s) => s.file)).toEqual(['apps/web/page.tsx'])
  })

  it('caps displayed sites but counts all of them', async () => {
    const big = mkdtempSync(join(tmpdir(), 'bumplens-usage-big-'))
    for (let i = 0; i < 31; i++)
      writeFileSync(join(big, `f${i}.ts`), "import 'pkg'\n")
    await runOk('git', ['init', '-q'], {cwd: big})
    await runOk('git', ['add', '.'], {cwd: big})
    const usage = await scanUsage({
      cwd: big,
      importNames: ['pkg'],
      importers: ['.'],
      allImporters: ['.'],
    })
    expect(usage.sites).toHaveLength(30)
    expect(usage.total).toBe(31)
  })

  it('is disabled outside a git repository', async () => {
    const plain = mkdtempSync(join(tmpdir(), 'bumplens-plain-'))
    const usage = await scanUsage({
      cwd: plain,
      importNames: ['pkg'],
      importers: ['.'],
      allImporters: ['.'],
    })
    expect(usage.status).toBe('disabled')
  })
})
