import {mkdirSync, mkdtempSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'

import {beforeAll, describe, expect, it} from 'vitest'

import {runOk} from '../src/exec.ts'
import {binNames, scanScripts, scanUsage} from '../src/usage.ts'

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
  'src/called.cjs': "const f = require('pkg')\nf()\n",
  'src/shadow.ts':
    "import * as q from 'pkg'\nq.real()\nfunction g(q: any) {\n  q.fake()\n}\n",
  'src/destructure.ts':
    "import * as r from 'pkg'\nconst {fromNs} = r\nfromNs()\n",
  'src/alias.ts': "import {create as make} from 'pkg'\nmake()\n",
  'src/asserted.ts':
    "const asserted = require('pkg') as any\nasserted.viaAssert()\n",
  'src/rest.cjs':
    "const {'quoted': qq, ...rest} = require('pkg')\nrest.fromRest()\n",
  'src/pending.mjs': "const pending = import('pkg')\npending.then(() => {})\n",
  'src/dollar.ts': "import $ from 'pkg'\n$('button').hide()\n",
  'src/eq.cts': "import eq = require('pkg')\neq.viaEquals()\n",
  'src/elem.cjs': "require('pkg')['viaElement']()\n",
  'src/attrs.mjs':
    "const data = await import('pkg/data.json', {with: {type: 'json'}})\n",
  'src/later-rest.ts':
    "import * as lr from 'pkg'\nconst {first, ...more} = lr\nmore.viaLaterRest()\n",
  'src/nested.cjs':
    "const {config: {timeout}} = require('pkg')\nconsole.log(timeout)\n",
  'src/shorthand.ts': "import {shared} from 'pkg'\nconst deps = {shared}\n",
  'src/early-rest.ts':
    "import * as er from 'pkg'\nfunction go() {\n  late.viaEarly()\n}\nconst {...late} = er\ngo()\n",
  'src/shadow-snip.ts':
    "import * as sp from 'pkg'\nfunction h(sp: any) {\n  sp.notPkg()\n}\nsp.realCall()\n",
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
    expect(usage.specifiers).toEqual(['pkg', 'pkg/data.json', 'pkg/sub'])
    expect(byFile['src/called.cjs:1']?.imported).toEqual(['default'])
    expect(byFile['src/shadow.ts:1']?.members).toEqual(['real'])
    expect(byFile['src/destructure.ts:1']?.members).toEqual(['fromNs'])
    expect(byFile['src/alias.ts:1']?.snippet).toEqual(['2: make()'])
    expect(byFile['src/asserted.ts:1']?.members).toEqual(['viaAssert'])
    expect(byFile['src/rest.cjs:1']?.members).toEqual(['fromRest', 'quoted'])
    expect(byFile['src/pending.mjs:1']?.members).toEqual([])
    expect(byFile['src/dollar.ts:1']?.snippet).toEqual([
      "2: $('button').hide()",
    ])
    expect(byFile['src/eq.cts:1']).toMatchObject({
      kind: 'require',
      members: ['viaEquals'],
    })
    expect(byFile['src/elem.cjs:1']?.members).toEqual(['viaElement'])
    expect(byFile['src/attrs.mjs:1']).toMatchObject({
      kind: 'dynamic',
      specifier: 'pkg/data.json',
    })
    expect(byFile['src/later-rest.ts:1']?.members).toEqual([
      'first',
      'viaLaterRest',
    ])
    expect(byFile['src/shadow-snip.ts:1']?.snippet).toEqual([
      '5: sp.realCall()',
    ])
    expect(byFile['src/nested.cjs:1']).toMatchObject({
      members: ['config'],
      snippet: ['2: console.log(timeout)'],
    })
    expect(byFile['src/shorthand.ts:1']?.snippet).toEqual([
      '2: const deps = {shared}',
    ])
    expect(byFile['src/early-rest.ts:1']?.members).toEqual(['viaEarly'])
    expect(usage.usedBySpecifier['pkg/sub']).toEqual(['lazy'])
    expect(usage.usedNames).toEqual([
      'Config',
      'alpha',
      'bar',
      'beta',
      'config',
      'create',
      'default',
      'delta',
      'first',
      'foo',
      'fromNs',
      'fromRest',
      'gamma',
      'lazy',
      'quoted',
      'real',
      'realCall',
      'shared',
      'thing',
      'viaAssert',
      'viaEarly',
      'viaElement',
      'viaEquals',
      'viaLaterRest',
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
    for (let i = 0; i < 30; i++)
      writeFileSync(join(big, `f${i}.ts`), "import 'pkg'\n")
    writeFileSync(join(big, 'z-last.ts'), "import {onlyHere} from 'pkg/deep'\n")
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
    expect(usage.usedNames).toEqual(['onlyHere'])
    expect(usage.specifiers).toEqual(['pkg', 'pkg/deep'])
  })

  it('collects the members our code takes from a named import, apart from the names it uses', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bumplens-usage-members-'))
    writeFileSync(
      join(dir, 'schema.ts'),
      [
        "import {z, other as alias, plain} from 'pkg'",
        'export const User = z.object({id: z.string()})',
        'export type User = z.infer<typeof User>',
        "z['number']()",
        'alias.run()',
        'plain()',
        // Taken apart, its members are taken; handed on whole, any of them may be.
        'const {boolean, nested: {deep}} = z',
        'register(alias)',
        // A name every object has must not be read off the record that collects them.
        "import {toString} from 'pkg'",
        'toString.call(null, 12)',
        // A parameter of the same name is not the import.
        'function f(z: any) {',
        '  z.shadowed()',
        '}',
      ].join('\n'),
    )
    writeFileSync(
      join(dir, 'req.cjs'),
      "const {z} = require('pkg/sub')\nz.fromRequire()\n",
    )
    await runOk('git', ['init', '-q'], {cwd: dir})
    await runOk('git', ['add', '.'], {cwd: dir})
    const usage = await scanUsage({
      cwd: dir,
      importNames: ['pkg'],
      importers: ['.'],
      allImporters: ['.'],
    })
    // `z` may be a namespace: what our code takes from it says which of its changes concern us.
    expect(usage.usedMembers).toEqual({
      pkg: {
        other: ['*', 'run'],
        plain: ['*'],
        toString: ['call'],
        z: ['boolean', 'infer', 'nested', 'number', 'object', 'string'],
      },
      // What a require gives is followed less far than an import: any member may be taken there.
      'pkg/sub': {'*': ['*'], z: ['fromRequire']},
    })
    // They are no exports of the package: the names the floor reads stay as they were.
    expect(usage.usedNames).toEqual(['other', 'plain', 'toString', 'z'])
  })

  it('counts any member as taken where the package is also used whole', async () => {
    const taken = async (files: Record<string, string>) => {
      const dir = mkdtempSync(join(tmpdir(), 'bumplens-usage-open-'))
      for (const [path, content] of Object.entries(files))
        writeFileSync(join(dir, path), content)
      await runOk('git', ['init', '-q'], {cwd: dir})
      await runOk('git', ['add', '.'], {cwd: dir})
      const usage = await scanUsage({
        cwd: dir,
        importNames: ['pkg'],
        importers: ['.'],
        allImporters: ['.'],
      })
      return usage.usedMembers
    }
    const named = "import {z} from 'pkg'\nz.object({})\n"
    expect(await taken({'a.ts': named})).toEqual({pkg: {z: ['object']}})
    // Through a namespace, a default import or a re-export, `z.string` can be taken unseen.
    for (const other of [
      "import * as p from 'pkg'\np.z.string()\n",
      "import p from 'pkg'\np.z.string()\n",
      "import {default as p} from 'pkg'\np.z.string()\n",
      "const p = require('pkg')\np.z.string()\n",
      "require('pkg').z.string()\n",
      "const {z: {string}} = require('pkg')\nstring()\n",
      "const p = import('pkg')\n",
      "export {z} from 'pkg'\n",
      "export * from 'pkg'\n",
    ])
      expect(await taken({'a.ts': named, 'b.ts': other})).toMatchObject({
        pkg: {'*': ['*'], z: ['object']},
      })
  })

  it('says which condition our files read the package under, when they all tell the same one', async () => {
    const condition = async (files: Record<string, string>) => {
      const dir = mkdtempSync(join(tmpdir(), 'bumplens-usage-condition-'))
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, path)), {recursive: true})
        writeFileSync(join(dir, path), content)
      }
      await runOk('git', ['init', '-q'], {cwd: dir})
      await runOk('git', ['add', '.'], {cwd: dir})
      const usage = await scanUsage({
        cwd: dir,
        importNames: ['pkg'],
        importers: ['.'],
        allImporters: ['.'],
      })
      return usage.condition
    }
    const esm = "import {a} from 'pkg'\n"
    const module = JSON.stringify({type: 'module'})
    // In a package with "type": "module" a file is an ES module, whatever compiles it.
    expect(await condition({'package.json': module, 'src/a.ts': esm})).toBe(
      'import',
    )
    // Without it a compiler or a bundler decides: a TypeScript import may become a require.
    expect(await condition({'package.json': '{}', 'src/a.ts': esm})).toBe(
      undefined,
    )
    expect(await condition({'src/a.ts': esm})).toBe(undefined)
    // The nearest package.json decides, not one above it.
    expect(
      await condition({
        'package.json': module,
        'packages/x/package.json': '{}',
        'packages/x/a.ts': esm,
      }),
    ).toBe(undefined)
    // The extension tells by itself, and require() is CommonJS wherever it is written.
    expect(await condition({'a.mts': esm, 'b.mjs': esm})).toBe('import')
    expect(
      await condition({
        'package.json': module,
        'a.cts': esm,
        'b.cjs': "const {a} = require('pkg')\n",
        'c.js': "const {b} = require('pkg')\n",
      }),
    ).toBe('require')
    // A file that names a resolution mode itself reads what it names: nothing is inferred for it.
    expect(
      await condition({
        'a.mts':
          "import type {a} from 'pkg' with {'resolution-mode': 'require'}\n",
      }),
    ).toBe(undefined)
    // Files that read it under different conditions: neither is said.
    expect(
      await condition({
        'package.json': module,
        'a.ts': esm,
        'b.cjs': "require('pkg')\n",
      }),
    ).toBe(undefined)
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

  it('skips tracked symlinks', async () => {
    const linked = mkdtempSync(join(tmpdir(), 'bumplens-usage-link-'))
    writeFileSync(join(linked, 'real.ts'), "import {a} from 'pkg'\n")
    await runOk('ln', ['-s', 'real.ts', join(linked, 'link.ts')], {cwd: linked})
    await runOk('git', ['init', '-q'], {cwd: linked})
    await runOk('git', ['add', '.'], {cwd: linked})
    const usage = await scanUsage({
      cwd: linked,
      importNames: ['pkg'],
      importers: ['.'],
      allImporters: ['.'],
    })
    expect(usage.sites.map((s) => s.file)).toEqual(['real.ts'])
  })

  it('reports unreadable files as failed', async () => {
    const locked = mkdtempSync(join(tmpdir(), 'bumplens-usage-locked-'))
    writeFileSync(join(locked, 'a.ts'), "import {a} from 'pkg'\n")
    await runOk('git', ['init', '-q'], {cwd: locked})
    await runOk('git', ['add', '.'], {cwd: locked})
    await runOk('chmod', ['000', join(locked, 'a.ts')])
    try {
      const usage = await scanUsage({
        cwd: locked,
        importNames: ['pkg'],
        importers: ['.'],
        allImporters: ['.'],
      })
      expect(usage.status).toBe('failed')
    } finally {
      await runOk('chmod', ['644', join(locked, 'a.ts')])
    }
  })
})

describe('scanUsage follows values that come from the package', () => {
  const sources: Record<string, string> = {
    'src/server.ts': [
      "import Fastify from 'fastify'",
      '',
      'const app = Fastify({logger: true, http2: true})',
      '',
      "app.get('/items/:id', {schema: {}}, async (request, reply) => {",
      "  reply.trailer('server-timing', async () => 'db;dur=12')",
      '  return {id: request.params}',
      '})',
      '',
      'await app.listen({port: 3000})',
      '',
    ].join('\n'),
    'src/plugin.ts': [
      "import type {FastifyPluginAsync} from 'fastify'",
      '',
      'export const plugin: FastifyPluginAsync = async (instance) => {',
      "  instance.decorateRequest('user', null)",
      "  instance.addHook('onRequest', async (request, reply) => {",
      '    reply.code(401)',
      '  })',
      '}',
      '',
    ].join('\n'),
    'src/reassign.ts': [
      "import Fastify from 'fastify'",
      'let app = Fastify()',
      'app = makeOther()',
      'app.notFromPackage()',
      '',
    ].join('\n'),
    'src/reassign2.ts': [
      "import Fastify from 'fastify'",
      'let a = Fastify();',
      '({a} = other);',
      'a.viaShorthand()',
      'let b = Fastify();',
      '({b = fallback} = other);',
      'b.viaDefault()',
      'let c = Fastify();',
      'for (c of others) c.viaLoop()',
      '',
    ].join('\n'),
    'src/wrapped.ts': [
      "import Fastify from 'fastify'",
      'const app = Fastify()',
      'const h = (async (request, reply) => {',
      '  reply.code(1)',
      '}) as any',
      'function named(request, reply) {',
      "  reply.header('a', 'b')",
      '}',
      "app.get('/', h as any)",
      "app.get('/2', (named) satisfies any)",
      '',
    ].join('\n'),
    'src/required.ts': [
      "const app = require('fastify')()",
      "app.get('/', (request, reply) => {",
      "  reply.trailer('a', 'b')",
      '})',
      '',
    ].join('\n'),
    'src/dynamic.ts': [
      "const app = (await import('fastify')).default()",
      "app.get('/x')",
      "import('fastify').then((m) => m.default())",
      '',
    ].join('\n'),
    'src/round3.ts': [
      "import Fastify from 'fastify'",
      'let a = Fastify();',
      '(a as any) = other',
      'a.viaAs()',
      'let b = Fastify();',
      'b! = other',
      'b.viaNonNull()',
      'var c = Fastify()',
      'for (var c of others) c.viaVarLoop()',
      'var d = Fastify()',
      'var d = other',
      'd.viaRedeclare()',
      'const make = Fastify<any>',
      'const server = make()',
      "server.get('/', handler<string>)",
      'function handler<T>(request: T, reply) {',
      '  reply.viaInstantiation()',
      '}',
      'server.route(({handler(request, reply) { reply.viaSatisfies() }}) satisfies any)',
      '',
    ].join('\n'),
    'src/schema.ts': [
      "import Fastify from 'fastify'",
      'const app = Fastify()',
      "app.get('/h', {schema: {headers: {type: 'object', properties: {'x-api-key': {type: 'string'}}, required: ['x-api-key']}, params: {type: 'object'}}}, async () => 1)",
      '',
    ].join('\n'),
    'src/keys.ts': [
      "import Fastify from 'fastify'",
      'const app = Fastify()',
      "app.get('/r', {schema: {response: {200: ok}}}, h)",
      "app.get('/s', {...base, [name]: 1, url: '/s'}, h)",
      "app.inject({method: 'GET', query: {a: 1}}).then(done)",
      '',
    ].join('\n'),
    'src/many.ts': [
      "import Fastify from 'fastify'",
      `Fastify({${Array.from({length: 20_000}, (_, i) => `k${i}: ${i}`).join(', ')}})`,
      '',
    ].join('\n'),
    'src/chain.ts': [
      "import Fastify from 'fastify'",
      "Fastify()['get']('/a');",
      "(Fastify()).get('/b');",
      '',
    ].join('\n'),
    'src/named.ts': [
      "import Fastify from 'fastify'",
      'const app = Fastify()',
      'async function handler(request, reply) {',
      "  reply.trailer('a', () => 'b')",
      '}',
      'const onSend = async (request, reply) => {',
      "  reply.header('x', 'y')",
      '}',
      "app.get('/', handler)",
      "app.route({method: 'GET', url: '/r', handler, onSend})",
      '',
    ].join('\n'),
    'src/long.ts': [
      "import Fastify from 'fastify'",
      'Fastify()',
      `unrelated${'.next()'.repeat(300)}`,
      '',
    ].join('\n'),
    'src/client.ts': [
      "import axios from 'axios'",
      '',
      "const api = axios.create({baseURL: '/api', timeout: 1000})",
      'api.interceptors.response.use((res) => res.data)',
      '',
      'function unrelated(api: {get(): void}) {',
      '  api.get()',
      '}',
      '',
    ].join('\n'),
  }
  let dir: string
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'bumplens-usage-calls-'))
    for (const [path, content] of Object.entries(sources)) {
      mkdirSync(dirname(join(dir, path)), {recursive: true})
      writeFileSync(join(dir, path), content)
    }
    await runOk('git', ['init', '-q'], {cwd: dir})
    await runOk('git', ['add', '.'], {cwd: dir})
  })
  const scan = (name: string) =>
    scanUsage({
      cwd: dir,
      importNames: [name],
      importers: ['.'],
      allImporters: ['.'],
    })

  it('records calls on a created instance and on the parameters of callbacks passed to it', async () => {
    const usage = await scan('fastify')
    const server = usage.sites.find((s) => s.file === 'src/server.ts')!
    expect(
      server.calls?.map((c) => [c.line, c.text.split('(')[0], c.options]),
    ).toEqual([
      [3, 'Fastify', ['logger', 'http2']],
      [5, 'app.get', ['schema']],
      [6, 'reply.trailer', []],
      [10, 'app.listen', ['port']],
    ])
  })

  it('follows a parameter typed by a variable whose type comes from the package', async () => {
    const usage = await scan('fastify')
    const plugin = usage.sites.find((s) => s.file === 'src/plugin.ts')!
    expect(plugin.calls?.map((c) => c.text.split('(')[0])).toEqual([
      'instance.decorateRequest',
      'instance.addHook',
      'reply.code',
    ])
    // Methods of an instance are not exports of the package.
    expect(usage.usedNames).toEqual(['FastifyPluginAsync', 'default'])
  })

  it('leaves a parameter that only shares the name alone', async () => {
    const usage = await scan('axios')
    const client = usage.sites.find((s) => s.file === 'src/client.ts')!
    expect(client.calls?.map((c) => [c.line, c.text.split('(')[0]])).toEqual([
      [3, 'axios.create'],
      [4, 'api.interceptors.response.use'],
    ])
    expect(client.calls?.[0]?.options).toEqual(['baseURL', 'timeout'])
    expect(usage.usedNames).toEqual(['create', 'default'])
  })

  it('stops following a variable that is assigned again', async () => {
    const usage = await scan('fastify')
    const site = usage.sites.find((s) => s.file === 'src/reassign.ts')!
    expect(site.calls?.map((c) => c.text)).toEqual(['Fastify()'])
  })

  it('records a chain once, through brackets and parentheses', async () => {
    const usage = await scan('fastify')
    const site = usage.sites.find((s) => s.file === 'src/chain.ts')!
    expect(site.calls?.map((c) => c.text)).toEqual([
      "Fastify()['get']('/a')",
      "(Fastify()).get('/b')",
    ])
  })

  it('follows callbacks passed by name, shorthand route options included', async () => {
    const usage = await scan('fastify')
    const site = usage.sites.find((s) => s.file === 'src/named.ts')!
    expect(site.calls?.map((c) => c.text.split('(')[0])).toEqual([
      'Fastify',
      'reply.trailer',
      'reply.header',
      'app.get',
      'app.route',
    ])
  })

  it('records a long unrelated chain as nothing, the package call beside it once', async () => {
    const usage = await scan('fastify')
    expect(
      usage.sites.find((s) => s.file === 'src/long.ts')?.calls,
    ).toHaveLength(1)
  })

  it('reports a file too deep to walk as a failed scan instead of crashing', async () => {
    const deep = mkdtempSync(join(tmpdir(), 'bumplens-usage-deep-'))
    writeFileSync(
      join(deep, 'a.ts'),
      `import Fastify from 'fastify'\nFastify()\nunrelated${'.next()'.repeat(20_000)}\n`,
    )
    await runOk('git', ['init', '-q'], {cwd: deep})
    await runOk('git', ['add', '.'], {cwd: deep})
    const usage = await scanUsage({
      cwd: deep,
      importNames: ['fastify'],
      importers: ['.'],
      allImporters: ['.'],
    })
    expect(usage.status).toBe('failed')
  })

  it('keeps scanning the other files after one fails', async () => {
    const deep = mkdtempSync(join(tmpdir(), 'bumplens-usage-deep2-'))
    writeFileSync(
      join(deep, 'a.ts'),
      `import Fastify from 'fastify'\nunrelated${'.next()'.repeat(20_000)}\n`,
    )
    writeFileSync(
      join(deep, 'b.ts'),
      "import {fastifyPlugin} from 'fastify'\nfastifyPlugin()\n",
    )
    await runOk('git', ['init', '-q'], {cwd: deep})
    await runOk('git', ['add', '.'], {cwd: deep})
    const usage = await scanUsage({
      cwd: deep,
      importNames: ['fastify'],
      importers: ['.'],
      allImporters: ['.'],
    })
    expect(usage.status).toBe('failed')
    expect(usage.usedNames).toContain('fastifyPlugin')
  })

  it('stops following variables assigned through shorthand destructuring or a loop', async () => {
    const usage = await scan('fastify')
    const site = usage.sites.find((s) => s.file === 'src/reassign2.ts')!
    expect(site.calls?.map((c) => c.text)).toEqual([
      'Fastify()',
      'Fastify()',
      'Fastify()',
    ])
  })

  it('follows callbacks behind type assertions, satisfies and parentheses', async () => {
    const usage = await scan('fastify')
    const site = usage.sites.find((s) => s.file === 'src/wrapped.ts')!
    expect(site.calls?.map((c) => c.text.split('(')[0])).toEqual([
      'Fastify',
      'reply.code',
      'reply.header',
      'app.get',
      'app.get',
    ])
  })

  it('keeps the first option keys of a huge object and stops there', async () => {
    const usage = await scan('fastify')
    const site = usage.sites.find((s) => s.file === 'src/many.ts')!
    expect(site.calls?.[0]?.options).toEqual([
      ...Array.from({length: 12}, (_, i) => `k${i}`),
      '…',
    ])
  })

  it('does not follow a require binding assigned again', async () => {
    const dir2 = mkdtempSync(join(tmpdir(), 'bumplens-usage-req-'))
    writeFileSync(
      join(dir2, 'a.cjs'),
      "let client = require('fastify')\nclient = other\nclient.get()\n",
    )
    await runOk('git', ['init', '-q'], {cwd: dir2})
    await runOk('git', ['add', '.'], {cwd: dir2})
    const usage = await scanUsage({
      cwd: dir2,
      importNames: ['fastify'],
      importers: ['.'],
      allImporters: ['.'],
    })
    expect(usage.sites[0]?.calls).toEqual([])
  })

  it('follows the instance a required factory returns', async () => {
    const usage = await scan('fastify')
    const site = usage.sites.find((s) => s.file === 'src/required.ts')!
    expect(site.calls?.map((c) => c.text.split('(')[0])).toEqual([
      'require',
      'app.get',
      'reply.trailer',
    ])
  })

  it('does not follow names destructured from a binding assigned again, though their members still count', async () => {
    const dir2 = mkdtempSync(join(tmpdir(), 'bumplens-usage-alias-'))
    writeFileSync(
      join(dir2, 'a.cjs'),
      [
        "let client = require('fastify')",
        'client = other',
        'const {...alias} = client',
        'alias.foreignOnly()',
        'const {get} = client',
        'get()',
        '',
      ].join('\n'),
    )
    await runOk('git', ['init', '-q'], {cwd: dir2})
    await runOk('git', ['add', '.'], {cwd: dir2})
    const usage = await scanUsage({
      cwd: dir2,
      importNames: ['fastify'],
      importers: ['.'],
      allImporters: ['.'],
    })
    expect(usage.sites[0]?.calls).toEqual([])
    expect(usage.sites[0]?.members).toContain('foreignOnly')
  })

  it('sees assignments through type wrappers and var redeclarations, and follows through instantiation expressions and wrapped options', async () => {
    const usage = await scan('fastify')
    const site = usage.sites.find((s) => s.file === 'src/round3.ts')!
    expect(site.calls?.map((c) => c.text.split('(')[0])).toEqual([
      'Fastify',
      'Fastify',
      'Fastify',
      'Fastify',
      'make',
      'server.get',
      'reply.viaInstantiation',
      'server.route',
      'reply.viaSatisfies',
    ])
  })

  it('follows the module an awaited dynamic import gives, and not a promise left unawaited', async () => {
    const usage = await scan('fastify')
    const calls = usage.sites
      .filter((s) => s.file === 'src/dynamic.ts')
      .flatMap((s) => s.calls ?? [])
    expect(calls.map((c) => c.text)).toEqual([
      "(await import('fastify')).default()",
      "app.get('/x')",
    ])
  })

  it('counts the calls past the cap it does not keep', async () => {
    const dir2 = mkdtempSync(join(tmpdir(), 'bumplens-usage-cap-'))
    writeFileSync(
      join(dir2, 'a.ts'),
      `import Fastify from 'fastify'\nconst app = Fastify()\n${Array.from({length: 40}, (_, i) => `app.get('/${i}')`).join('\n')}\n`,
    )
    await runOk('git', ['init', '-q'], {cwd: dir2})
    await runOk('git', ['add', '.'], {cwd: dir2})
    const usage = await scanUsage({
      cwd: dir2,
      importNames: ['fastify'],
      importers: ['.'],
      allImporters: ['.'],
    })
    expect(usage.sites[0]?.calls).toHaveLength(30)
    expect(usage.sites[0]?.callsOmitted).toBe(11)
  })

  it('takes a destructuring var redeclaration as an assignment, and a bare var redeclaration as none', async () => {
    const dir2 = mkdtempSync(join(tmpdir(), 'bumplens-usage-var-'))
    writeFileSync(
      join(dir2, 'a.js'),
      [
        "import Fastify from 'fastify'",
        'var {get} = Fastify',
        'var get = other',
        'get()',
        'var app = Fastify()',
        'var app',
        "app.get('/kept')",
        '',
      ].join('\n'),
    )
    await runOk('git', ['init', '-q'], {cwd: dir2})
    await runOk('git', ['add', '.'], {cwd: dir2})
    const usage = await scanUsage({
      cwd: dir2,
      importNames: ['fastify'],
      importers: ['.'],
      allImporters: ['.'],
    })
    expect(usage.sites[0]?.calls?.map((c) => c.text)).toEqual([
      'Fastify()',
      "app.get('/kept')",
    ])
  })

  it('takes a var that redeclares a parameter with a value as an assignment', async () => {
    const dir2 = mkdtempSync(join(tmpdir(), 'bumplens-usage-param-'))
    writeFileSync(
      join(dir2, 'a.js'),
      [
        "import Fastify from 'fastify'",
        'const app = Fastify()',
        "app.get('/a', function (request, reply) { var reply = other; reply.send() })",
        "app.get('/b', function (request, reply) { var reply; reply.code(1) })",
        '',
      ].join('\n'),
    )
    await runOk('git', ['init', '-q'], {cwd: dir2})
    await runOk('git', ['add', '.'], {cwd: dir2})
    const usage = await scanUsage({
      cwd: dir2,
      importNames: ['fastify'],
      importers: ['.'],
      allImporters: ['.'],
    })
    expect(usage.sites[0]?.calls?.map((c) => c.text.split('(')[0])).toEqual([
      'Fastify',
      'app.get',
      'app.get',
      'reply.code',
    ])
  })

  it('records the key paths of nested option objects, three levels deep', async () => {
    const usage = await scan('fastify')
    const site = usage.sites.find((s) => s.file === 'src/schema.ts')!
    expect(site.calls?.[1]?.options).toEqual([
      'schema',
      'schema.headers',
      'schema.params',
      'schema.headers.type',
      'schema.headers.properties',
      'schema.headers.required',
      'schema.params.type',
    ])
  })

  it('records numeric keys, and marks options it could not read with a last …', async () => {
    const usage = await scan('fastify')
    const site = usage.sites.find((s) => s.file === 'src/keys.ts')!
    expect(site.calls?.slice(1).map((c) => c.options)).toEqual([
      ['schema', 'schema.response', 'schema.response.200'],
      ['url', '…'],
      // A chain is one call: the options of each call in it are what our code passes.
      ['method', 'query', 'query.a'],
    ])
  })
})

describe('scripts that run a package as a command', () => {
  it('reads the command names from bin', () => {
    expect(
      binNames({
        name: 'typescript',
        bin: {tsc: './bin/tsc', tsserver: './bin/tsserver'},
      }),
    ).toEqual(['tsc', 'tsserver'])
    // A bin given as a path installs the command under the package's name, without its scope.
    expect(binNames({name: '@scope/tool', bin: './cli.js'})).toEqual(['tool'])
    expect(binNames({name: 'lib'})).toEqual([])
    // A name that is no command word (empty, with a space or a slash) would match any script.
    expect(
      binNames({
        name: 'odd',
        bin: {'': './a.js', 'a b': './b.js', ok: './c.js'},
      }),
    ).toEqual(['ok'])
  })

  it('reads only a package.json inside the repository, wherever a link leads', () => {
    const outside = mkdtempSync(join(tmpdir(), 'bumplens-outside-'))
    writeFileSync(
      join(outside, 'package.json'),
      JSON.stringify({scripts: {leak: 'tsc --secret'}}),
    )
    const dir = mkdtempSync(join(tmpdir(), 'bumplens-scripts-'))
    mkdirSync(join(dir, 'linked'))
    symlinkSync(join(outside, 'package.json'), join(dir, 'linked/package.json'))
    // A linked directory: its package.json is a plain file, outside the repository all the same.
    symlinkSync(outside, join(dir, 'linked-dir'))
    // The importer paths come from the lockfile, which the pull request writes.
    expect(
      scanScripts({
        cwd: dir,
        importers: [
          `../${outside.split('/').pop()}`,
          outside,
          'linked',
          'linked-dir',
        ],
        bins: ['tsc'],
      }).scripts,
    ).toEqual([])
    // A link that stays inside the repository is read.
    mkdirSync(join(dir, 'packages/a'), {recursive: true})
    writeFileSync(
      join(dir, 'packages/a/package.json'),
      JSON.stringify({scripts: {build: 'tsc'}}),
    )
    symlinkSync(join(dir, 'packages/a'), join(dir, 'a'))
    expect(
      scanScripts({cwd: dir, importers: ['a'], bins: ['tsc']}).scripts,
    ).toEqual([
      {file: 'a/package.json', line: 1, name: 'build', command: 'tsc'},
    ])
  })

  it('finds the scripts of the importers that run one of the commands', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bumplens-scripts-'))
    mkdirSync(join(dir, 'apps/web'), {recursive: true})
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify(
        {
          name: 'root',
          scripts: {
            typecheck: 'tsc --noEmit',
            check:
              'pnpm typecheck && ./node_modules/.bin/tsc -p tsconfig.build.json',
            // Not the command: a longer name, a file named after it, a path through a folder.
            lint: 'tsc-watch && node scripts/tsc.config.js && cat docs/tsc/readme',
            test: 'vitest run',
          },
        },
        null,
        2,
      ),
    )
    writeFileSync(
      join(dir, 'apps/web/package.json'),
      JSON.stringify({scripts: {build: 'tsc && vite build'}}),
    )
    expect(
      scanScripts({cwd: dir, importers: ['.', 'apps/web'], bins: ['tsc']})
        .scripts,
    ).toEqual([
      {
        file: 'package.json',
        line: 4,
        name: 'typecheck',
        command: 'tsc --noEmit',
      },
      {
        file: 'package.json',
        line: 5,
        name: 'check',
        command:
          'pnpm typecheck && ./node_modules/.bin/tsc -p tsconfig.build.json',
      },
      {
        file: 'apps/web/package.json',
        line: 1,
        name: 'build',
        command: 'tsc && vite build',
      },
    ])
    // Only the importers the bump is in are read, and a package without commands matches nothing.
    expect(
      scanScripts({cwd: dir, importers: ['apps/web'], bins: ['vitest']}),
    ).toEqual({scripts: [], omitted: 0, failed: false})
    expect(scanScripts({cwd: dir, importers: ['.'], bins: []})).toEqual({
      scripts: [],
      omitted: 0,
      failed: false,
    })
    // An importer without a package.json has no scripts; one that is there and cannot be read
    // leaves the scan incomplete, as a source file that cannot be read does.
    expect(
      scanScripts({cwd: dir, importers: ['missing'], bins: ['tsc']}),
    ).toEqual({scripts: [], omitted: 0, failed: false})
    mkdirSync(join(dir, 'broken/package.json'), {recursive: true})
    expect(
      scanScripts({cwd: dir, importers: ['broken', '.'], bins: ['vitest']}),
    ).toEqual({
      scripts: [
        {file: 'package.json', line: 7, name: 'test', command: 'vitest run'},
      ],
      omitted: 0,
      failed: true,
    })
  })

  it('says how many scripts it left out and where it cut a command', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bumplens-scripts-'))
    const scripts = Object.fromEntries(
      Array.from({length: 12}, (_, i) => [
        `build${i}`,
        i === 0 ? `tsc ${'--pretty '.repeat(40)}` : `tsc -p ${i}`,
      ]),
    )
    writeFileSync(join(dir, 'package.json'), JSON.stringify({scripts}))
    const found = scanScripts({cwd: dir, importers: ['.'], bins: ['tsc']})
    expect(found.scripts).toHaveLength(10)
    expect(found.omitted).toBe(2)
    // A cut command ends in an ellipsis: it must not read as the whole command.
    expect(found.scripts[0]?.command).toHaveLength(200)
    expect(found.scripts[0]?.command.endsWith('…')).toBe(true)
    expect(found.scripts[1]?.command).toBe('tsc -p 1')
  })

  it('takes a name for a run only where a command stands', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bumplens-scripts-'))
    const scripts = {
      // An argument or quoted text names the command without running it.
      clean: 'rimraf ./cache/tsc coverage/vitest',
      hint: 'echo "Please run tsc before committing"',
      quoted: 'echo "Do not run; tsc --noEmit"',
      add: 'pnpm add -D vitest',
      // A runner's own flag takes no word after it, and the value of one that does is no command.
      other: 'npx --no-install echo vitest',
      value: 'pnpm --filter vitest exec eslint .',
      root: 'pnpm -w echo tsc',
      // A path in an assignment is a value, and a comment runs nothing.
      assigned: 'COMPILER=./node_modules/.bin/tsc echo done',
      comment: '# tsc --noEmit && vitest run',
      trailing: 'echo done # skip; vitest run',
      // npm and pnpm run only scripts with `run`, never a command of that name.
      missing: 'npm run --if-present vitest && pnpm run tsc',
      // After a command substitution the words belong to the command around it again.
      after: 'echo $(node --version) tsc && echo `date` vitest',
      // A runner given the name of a script runs that script, which is read on its own.
      dispatch: 'npm run serve && pnpm serve',
      serve: 'vite serve',
      // Past assignments, runners and their flags, the command is run.
      env: 'NODE_ENV=production tsc -p .',
      cross: 'cross-env NODE_ENV=test vitest run',
      npx: 'npx --no-install tsc',
      filter: 'pnpm --filter web exec tsc -b',
      dotenv: 'dotenv -e .env -- vitest',
      sub: 'echo $(tsc --version)',
      path: '"./node_modules/.bin/tsc" --noEmit',
      workspace: 'pnpm -w tsc --noEmit',
      run: 'yarn run vitest',
      // The shell's own words before a command.
      branch: 'if [ -n "$CI" ]; then vitest run; else vitest; fi',
    }
    writeFileSync(join(dir, 'package.json'), JSON.stringify({scripts}))
    expect(
      scanScripts({
        cwd: dir,
        importers: ['.'],
        bins: ['tsc', 'vitest', 'serve'],
      }).scripts.map((s) => s.name),
    ).toEqual([
      'env',
      'cross',
      'npx',
      'filter',
      'dotenv',
      'sub',
      'path',
      'workspace',
      'run',
      'branch',
    ])
    // For npm, -w names a workspace; the package manager named last reads the flag.
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        scripts: {
          npm: 'npm -w web exec -- tsc --noEmit',
          nested: 'npx pnpm -w tsc --noEmit',
          value: 'npm -w tsc run build',
          not: '! tsc --noEmit',
        },
      }),
    )
    expect(
      scanScripts({cwd: dir, importers: ['.'], bins: ['tsc']}).scripts.map(
        (s) => s.name,
      ),
    ).toEqual(['npm', 'nested', 'not'])
    // With a script of the command's own name, a runner that runs scripts runs that script; one
    // that runs commands still runs the command.
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        scripts: {
          check: 'npm run tsc && pnpm -w tsc',
          test: 'yarn run vitest',
          tsc: 'pnpm exec tsc --noEmit',
          vitest: 'env CI=1 vitest run',
        },
      }),
    )
    expect(
      scanScripts({
        cwd: dir,
        importers: ['.'],
        bins: ['tsc', 'vitest'],
      }).scripts.map((s) => s.name),
    ).toEqual(['tsc', 'vitest'])
  })
})
