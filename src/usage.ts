import {readFileSync} from 'node:fs'
import {join} from 'node:path'

import ts from 'typescript'

import {run} from './exec.ts'
import type {EvidenceStatus} from './types.ts'

export interface UsageSite {
  file: string
  line: number
  specifier: string
  kind: 'import' | 'export-from' | 'require' | 'dynamic'
  /** Named imports, `default`, or `*` for a namespace. */
  imported: string[]
  /** Members accessed on a namespace, default or `require()` binding. */
  members: string[]
  snippet: string[]
}

export interface Usage {
  status: EvidenceStatus
  /** At most `MAX_SITES` sites, for display. */
  sites: UsageSite[]
  total: number
  specifiers: string[]
  /** Every name used from the package across all sites. */
  usedNames: string[]
}

export const MAX_SITES = 30
const MAX_SNIPPET_LINES = 5
const SOURCE_EXTENSIONS = /\.(?:[cm]?[jt]s|[jt]sx)$/

function under(file: string, dir: string): boolean {
  return file === dir || file.startsWith(`${dir}/`)
}

function inScope(
  file: string,
  importers: string[],
  allImporters: string[],
): boolean {
  return importers.some((importer) =>
    importer === '.'
      ? !allImporters.some((other) => other !== '.' && under(file, other))
      : under(file, importer),
  )
}

interface PendingSite extends UsageSite {
  locals: string[]
}

function scanFile(
  file: string,
  text: string,
  matches: (spec: string) => boolean,
): UsageSite[] {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(file),
  )
  const sites: PendingSite[] = []
  const lineOf = (node: ts.Node) =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
  const add = (
    node: ts.Node,
    specifier: string,
    kind: UsageSite['kind'],
  ): PendingSite => {
    const site: PendingSite = {
      file,
      line: lineOf(node),
      specifier,
      kind,
      imported: [],
      members: [],
      snippet: [],
      locals: [],
    }
    sites.push(site)
    return site
  }

  const bindRequireResult = (call: ts.Expression, site: PendingSite) => {
    let node: ts.Node = call
    if (ts.isAwaitExpression(node.parent)) node = node.parent
    const parent = node.parent
    if (ts.isVariableDeclaration(parent) && parent.initializer === node) {
      if (ts.isObjectBindingPattern(parent.name)) {
        for (const element of parent.name.elements) {
          const key = element.propertyName ?? element.name
          if (ts.isIdentifier(key)) site.members.push(key.text)
        }
      } else if (ts.isIdentifier(parent.name)) {
        site.locals.push(parent.name.text)
      }
    } else if (
      ts.isPropertyAccessExpression(parent) &&
      parent.expression === node
    ) {
      site.members.push(parent.name.text)
    } else if (ts.isCallExpression(parent) && parent.expression === node) {
      site.imported.push('default')
    }
  }

  const visit = (node: ts.Node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      matches(node.moduleSpecifier.text)
    ) {
      const site = add(node, node.moduleSpecifier.text, 'import')
      const clause = node.importClause
      if (clause?.name) {
        site.imported.push('default')
        site.locals.push(clause.name.text)
      }
      const bindings = clause?.namedBindings
      if (bindings && ts.isNamespaceImport(bindings)) {
        site.imported.push('*')
        site.locals.push(bindings.name.text)
      } else if (bindings) {
        for (const element of bindings.elements)
          site.imported.push((element.propertyName ?? element.name).text)
      }
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      matches(node.moduleSpecifier.text)
    ) {
      const site = add(node, node.moduleSpecifier.text, 'export-from')
      const clause = node.exportClause
      if (clause && ts.isNamedExports(clause)) {
        for (const element of clause.elements)
          site.imported.push((element.propertyName ?? element.name).text)
      } else {
        site.imported.push('*')
      }
    } else if (ts.isCallExpression(node) && node.arguments.length === 1) {
      const [arg] = node.arguments
      const isRequire =
        ts.isIdentifier(node.expression) && node.expression.text === 'require'
      const isDynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword
      if (
        arg &&
        ts.isStringLiteralLike(arg) &&
        (isRequire || isDynamic) &&
        matches(arg.text)
      ) {
        bindRequireResult(
          node,
          add(node, arg.text, isRequire ? 'require' : 'dynamic'),
        )
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)

  const owner = new Map<string, PendingSite>()
  for (const site of sites)
    for (const local of site.locals) owner.set(local, site)
  if (owner.size > 0) {
    const collectMembers = (node: ts.Node) => {
      if (
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression)
      ) {
        owner.get(node.expression.text)?.members.push(node.name.text)
      }
      ts.forEachChild(node, collectMembers)
    }
    collectMembers(source)
  }

  const lines = text.split('\n')
  return sites.map(({locals, ...site}) => {
    const pattern =
      locals.length > 0
        ? new RegExp(`\\b(?:${locals.map(escapeRegExp).join('|')})\\b`)
        : null
    const snippet = pattern
      ? lines
          .map((line, index) => ({line, number: index + 1}))
          .filter(
            ({line, number}) => number !== site.line && pattern.test(line),
          )
          .slice(0, MAX_SNIPPET_LINES)
          .map(({line, number}) => `${number}: ${line.trim().slice(0, 200)}`)
      : []
    return {
      ...site,
      imported: [...new Set(site.imported)],
      members: [...new Set(site.members)].sort(),
      snippet:
        snippet.length > 0
          ? snippet
          : [
              `${site.line}: ${(lines[site.line - 1] ?? '').trim().slice(0, 200)}`,
            ],
    }
  })
}

function scriptKind(file: string): ts.ScriptKind {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (file.endsWith('.jsx')) return ts.ScriptKind.JSX
  if (/\.[cm]?ts$/.test(file)) return ts.ScriptKind.TS
  return ts.ScriptKind.JS
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export async function scanUsage(opts: {
  cwd: string
  importNames: string[]
  importers: string[]
  allImporters: string[]
}): Promise<Usage> {
  const empty: Usage = {
    status: 'disabled',
    sites: [],
    total: 0,
    specifiers: [],
    usedNames: [],
  }
  const listed = await run('git', ['ls-files', '-z'], {cwd: opts.cwd})
  if (listed.code !== 0) return empty
  const matches = (spec: string) =>
    opts.importNames.some(
      (name) => spec === name || spec.startsWith(`${name}/`),
    )
  const all: UsageSite[] = []
  for (const file of listed.stdout.split('\0')) {
    if (
      !SOURCE_EXTENSIONS.test(file) ||
      !inScope(file, opts.importers, opts.allImporters)
    )
      continue
    let text: string
    try {
      text = readFileSync(join(opts.cwd, file), 'utf8')
    } catch {
      continue
    }
    if (!opts.importNames.some((name) => text.includes(name))) continue
    all.push(...scanFile(file, text, matches))
  }
  all.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  const used = new Set<string>()
  for (const site of all) {
    for (const name of site.imported) if (name !== '*') used.add(name)
    for (const member of site.members) used.add(member)
  }
  return {
    status: 'ok',
    sites: all.slice(0, MAX_SITES),
    total: all.length,
    specifiers: [...new Set(all.map((s) => s.specifier))].sort(),
    usedNames: [...used].sort(),
  }
}
