import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, relative} from 'node:path'

import ts from 'typescript'

export interface MemberChange {
  name: string
  kind: 'removed' | 'added' | 'changed'
  before?: string
  after?: string
}

/** A referenced type that changed, with its declaration on each side from near where they differ. */
export interface ViaChange {
  name: string
  before?: string
  after?: string
}

export interface ApiChange {
  name: string
  kind: 'removed' | 'added' | 'changed' | 'deprecated'
  before?: string
  after?: string
  via?: string[]
  /** What changed in the first of the `via` types, for the report; the prompt gets the names only. */
  viaDetails?: ViaChange[]
  members?: MemberChange[]
  /** A module namespace (`export * as z from './z.js'`): `members` are the exports of that module. */
  namespace?: boolean
}

export interface ApiDiff {
  specifier: string
  condition: 'import' | 'require' | 'both'
  status: 'bundled' | 'none' | 'entry-removed' | 'entry-added'
  changes: ApiChange[]
  /** Exports whose declaration lives outside the package (for example re-exports of another package). */
  unresolved: string[]
}

interface ExportInfo {
  text: string
  /** Exported with `export type`, so it cannot be used as a value. */
  typeOnly: boolean
  deprecated: boolean
  members: Map<string, string> | null
  /** A module namespace (`export * as z from './z.js'`): `members` are the module's exports. */
  namespace: boolean
  refs: Map<string, string>
}

interface Surface {
  entry: string
  exports: Map<string, ExportInfo>
  unresolved: string[]
}

const UNRESOLVED = '(re-exported from a module outside the package)'
const MAX_REF_DEPTH = 3
const MAX_REFS = 50
/** Referenced types whose change is kept, and how much of each declaration around the difference. */
const MAX_VIA_DETAILS = 5
const VIA_LEAD = 100
const VIA_WINDOW = 400

const OPTIONS: ts.CompilerOptions = {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ESNext,
  noLib: true,
  types: [],
  skipLibCheck: true,
  noEmit: true,
}

const printer = ts.createPrinter({removeComments: true})

function print(node: ts.Node): string {
  return printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile())
}

function memberName(member: ts.ClassElement | ts.TypeElement): string | null {
  if (ts.isConstructorDeclaration(member)) return 'constructor'
  if (ts.isIndexSignatureDeclaration(member))
    return `[${member.parameters.map(print).join(', ')}]`
  if (ts.isCallSignatureDeclaration(member)) return '()'
  if (ts.isConstructSignatureDeclaration(member)) return 'new()'
  const name = member.name
  if (!name) return null
  return ts.isIdentifier(name) ||
    ts.isPrivateIdentifier(name) ||
    ts.isStringLiteral(name)
    ? name.text
    : print(name)
}

function membersOf(
  decls: readonly ts.Declaration[],
): Map<string, string> | null {
  const containers = decls.filter(
    (d): d is ts.ClassDeclaration | ts.InterfaceDeclaration =>
      ts.isClassDeclaration(d) || ts.isInterfaceDeclaration(d),
  )
  if (containers.length === 0) return null
  const members = new Map<string, string>()
  for (const container of containers) {
    for (const member of container.members) {
      const name = memberName(member)
      if (name === null) continue
      const text = print(member)
      members.set(
        name,
        members.has(name) ? `${members.get(name)}\n${text}` : text,
      )
    }
  }
  return members
}

function within(file: string, root: string): boolean {
  return !relative(root, file).startsWith('..')
}

/**
 * The exports of a module namespace, each with its declarations, or null when the symbol is not
 * one. Its own text is only the file that lists them (`export * from './schemas.js'`), which says
 * that something changed and not what.
 */
function namespaceMembers(
  checker: ts.TypeChecker,
  target: ts.Symbol,
  root: string,
): Map<string, string> | null {
  const files = (target.declarations ?? []).filter(ts.isSourceFile)
  // What `export * from 'another-package'` exports cannot be read: a member missing from the list
  // is then not known to be gone. Its members cannot show a wildcard turned type-only either. In
  // both cases the text of the module is all there is to compare.
  const seen = new Set<ts.SourceFile>()
  const unreadable = (file: ts.SourceFile): boolean => {
    if (seen.has(file)) return false
    seen.add(file)
    return file.statements.some((statement) => {
      if (
        !ts.isExportDeclaration(statement) ||
        statement.exportClause ||
        !statement.moduleSpecifier
      )
        return false
      // `export type * from` takes the values of a module away with every declaration as it was.
      if (statement.isTypeOnly) return true
      const next = checker.getSymbolAtLocation(
        statement.moduleSpecifier,
      )?.valueDeclaration
      if (!next || !ts.isSourceFile(next)) return true
      return within(next.fileName, root) ? unreadable(next) : true
    })
  }
  if (files.length === 0 || files.some(unreadable)) return null
  const members = new Map<string, string>()
  for (const symbol of checker.getExportsOfModule(target)) {
    const alias = Boolean(symbol.flags & ts.SymbolFlags.Alias)
    const resolved = alias ? checker.getAliasedSymbol(symbol) : symbol
    const decls = (resolved.declarations ?? []).filter((d) =>
      within(d.getSourceFile().fileName, root),
    )
    // `export type {foo}`, `export type * as sub` and an `import type {foo}` exported as it is leave
    // the declaration as it was and take the value away: any step of the alias can be type-only.
    let typeOnly = false
    for (
      let step: ts.Symbol | undefined = symbol, hops = 0;
      step && step.flags & ts.SymbolFlags.Alias && hops < 16 && !typeOnly;
      step = checker.getImmediateAliasedSymbol(step), hops++
    )
      typeOnly = (step.declarations ?? []).some(
        ts.isTypeOnlyImportOrExportDeclaration,
      )
    members.set(
      symbol.name,
      decls.length > 0
        ? `${typeOnly ? 'export type ' : ''}${decls.map(print).join('\n')}`
        : UNRESOLVED,
    )
  }
  return members
}

function collectRefs(
  checker: ts.TypeChecker,
  decls: readonly ts.Declaration[],
  root: string,
  self: ts.Symbol,
): Map<string, string> {
  const refs = new Map<string, string>()
  const seen = new Set<ts.Symbol>([self])
  let frontier: ts.Node[] = [...decls]
  for (let depth = 0; depth < MAX_REF_DEPTH && frontier.length > 0; depth++) {
    const next: ts.Node[] = []
    const visit = (node: ts.Node) => {
      let target: ts.Node | undefined
      if (ts.isTypeReferenceNode(node)) target = node.typeName
      else if (ts.isExpressionWithTypeArguments(node)) target = node.expression
      else if (ts.isTypeQueryNode(node)) target = node.exprName
      else if (ts.isImportTypeNode(node)) {
        target =
          node.qualifier ??
          (ts.isLiteralTypeNode(node.argument)
            ? node.argument.literal
            : undefined)
      } else if (ts.isComputedPropertyName(node)) target = node.expression
      if (target && refs.size < MAX_REFS) {
        let symbol = checker.getSymbolAtLocation(target)
        if (symbol && symbol.flags & ts.SymbolFlags.Alias)
          symbol = checker.getAliasedSymbol(symbol)
        if (symbol && !seen.has(symbol)) {
          seen.add(symbol)
          const inside = (symbol.declarations ?? []).filter((d) =>
            within(d.getSourceFile().fileName, root),
          )
          if (inside.length > 0) {
            // Same-named types in different files must not overwrite each other.
            const file = relative(root, inside[0]!.getSourceFile().fileName)
            // Qualified within its file (A.Options vs B.Options), without the absolute module path.
            const qualified = checker
              .getFullyQualifiedName(symbol)
              .replace(/^"[^"]*"\./, '')
            const key = `${file}:${qualified}`
            refs.set(key, inside.map(print).join('\n'))
            next.push(...inside)
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    frontier.forEach(visit)
    frontier = next
  }
  return refs
}

function surface(
  pkgDir: string,
  name: string,
  specifier: string,
  mode: ts.ResolutionMode,
): Surface | null {
  const root = mkdtempSync(join(tmpdir(), 'bumplens-api-'))
  try {
    const link = join(root, 'node_modules', name)
    mkdirSync(dirname(link), {recursive: true})
    symlinkSync(pkgDir, link, 'dir')
    const containing = join(
      root,
      mode === ts.ModuleKind.ESNext ? 'index.mts' : 'index.cts',
    )
    const resolved = ts.resolveModuleName(
      specifier,
      containing,
      OPTIONS,
      ts.sys,
      undefined,
      undefined,
      mode,
    ).resolvedModule
    if (!resolved || !/\.d\.[cm]?ts$/.test(resolved.resolvedFileName))
      return null
    const program = ts.createProgram([resolved.resolvedFileName], OPTIONS)
    const checker = program.getTypeChecker()
    const realRoot = realpathSync(pkgDir)
    const source = program.getSourceFile(resolved.resolvedFileName)
    const moduleSymbol = source && checker.getSymbolAtLocation(source)
    const result: Surface = {
      entry: relative(realRoot, resolved.resolvedFileName),
      exports: new Map(),
      unresolved: [],
    }
    if (!moduleSymbol) return result
    const exported: [string, ts.Symbol][] = checker
      .getExportsOfModule(moduleSymbol)
      .map((symbol) => [symbol.name, symbol])
    // `export = fn` exposes fn itself, which getExportsOfModule leaves out; treat it as the default.
    const exportEquals = moduleSymbol.exports?.get(
      ts.InternalSymbolName.ExportEquals,
    )
    if (exportEquals && !exported.some(([name]) => name === 'default')) {
      exported.push(['default', exportEquals])
    }
    // Walk the public `export *` graph from the entry: a wildcard is public only if the entry reaches
    // it, and a file reached only through `export type *` exports types, not values.
    const valueFiles = new Set<string>()
    const typeFiles = new Set<string>()
    const ambientSeen = {value: new Set<ts.Node>(), type: new Set<ts.Node>()}
    const walk = (
      file: ts.SourceFile | ts.ModuleDeclaration,
      typeOnly: boolean,
    ) => {
      let statements: readonly ts.Statement[]
      if (ts.isSourceFile(file)) {
        const seen = typeOnly ? typeFiles : valueFiles
        if (seen.has(file.fileName)) return
        seen.add(file.fileName)
        statements = file.statements
      } else {
        // An ambient `declare module` body can re-export further, including unresolved wildcards.
        const seen = typeOnly ? ambientSeen.type : ambientSeen.value
        if (seen.has(file) || !file.body || !ts.isModuleBlock(file.body)) return
        seen.add(file)
        statements = file.body.statements
      }
      for (const statement of statements) {
        if (
          !ts.isExportDeclaration(statement) ||
          !statement.moduleSpecifier ||
          !ts.isStringLiteral(statement.moduleSpecifier)
        ) {
          continue
        }
        const target = checker.getSymbolAtLocation(statement.moduleSpecifier)
        const next = target?.valueDeclaration
        if (statement.exportClause) {
          // A named value re-export makes its file a value source, whatever the statement order.
          if (
            !typeOnly &&
            !statement.isTypeOnly &&
            next &&
            ts.isSourceFile(next)
          ) {
            valueFiles.add(next.fileName)
          }
          continue
        }
        if (!target) {
          const label = `* from ${statement.moduleSpecifier.text}`
          if (!result.unresolved.includes(label)) result.unresolved.push(label)
          continue
        }
        // Merged `declare module` blocks (and augmentations of a real file) keep every body in
        // declarations; walk them all, plus the file itself when there is one.
        const ambient = (target.declarations ?? []).filter(
          (d): d is ts.ModuleDeclaration =>
            ts.isModuleDeclaration(d) &&
            within(d.getSourceFile().fileName, realRoot),
        )
        for (const declaration of ambient)
          walk(declaration, typeOnly || statement.isTypeOnly)
        if (!next || !ts.isSourceFile(next)) continue
        if (within(next.fileName, realRoot)) {
          walk(next, typeOnly || statement.isTypeOnly)
        }
      }
    }
    walk(source, false)
    // `z` and `default` are often the same module: its exports are printed once.
    const namespaces = new Map<ts.Symbol, Map<string, string> | null>()
    for (const [name, symbol] of exported) {
      const target =
        symbol.flags & ts.SymbolFlags.Alias
          ? checker.getAliasedSymbol(symbol)
          : symbol
      const decls = (target.declarations ?? []).filter((d) =>
        within(d.getSourceFile().fileName, realRoot),
      )
      if (checker.isUnknownSymbol(target) || decls.length === 0) {
        result.unresolved.push(name)
        continue
      }
      if (!namespaces.has(target))
        namespaces.set(target, namespaceMembers(checker, target, realRoot))
      const namespace = namespaces.get(target) ?? null
      result.exports.set(name, {
        text: decls.map(print).join('\n'),
        typeOnly:
          symbol.flags & ts.SymbolFlags.Alias
            ? Boolean(
                symbol.declarations?.some(
                  (d) =>
                    (ts.isExportSpecifier(d) &&
                      (d.isTypeOnly || d.parent.parent.isTypeOnly)) ||
                    (ts.isExportDeclaration(d) && d.isTypeOnly),
                ),
              )
            : // Reached through `export *`: type-only when its file is reachable only via `export type *`.
              decls.every((d) => {
                const file = d.getSourceFile().fileName
                return typeFiles.has(file) && !valueFiles.has(file)
              }),
        deprecated: decls.some(
          (d) => ts.getJSDocDeprecatedTag(d) !== undefined,
        ),
        members: namespace ?? membersOf(decls),
        namespace: namespace !== null,
        refs: collectRefs(checker, decls, realRoot, target),
      })
    }
    result.unresolved.sort()
    return result
  } finally {
    rmSync(root, {recursive: true, force: true})
  }
}

function diffMembers(
  a: Map<string, string>,
  b: Map<string, string>,
): MemberChange[] {
  const changes: MemberChange[] = []
  for (const name of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const before = a.get(name)
    const after = b.get(name)
    if (before === after) continue
    if (before === undefined) changes.push({name, kind: 'added', after: after!})
    else if (after === undefined) changes.push({name, kind: 'removed', before})
    else changes.push({name, kind: 'changed', before, after})
  }
  return changes
}

/**
 * Both declarations from a little before where they first differ: a whole interface can run to
 * thousands of characters, and the difference is what a reader needs. The text stays as printed,
 * since whitespace can be the difference (a string literal type).
 */
function around(
  before: string | undefined,
  after: string | undefined,
): {before?: string; after?: string} {
  let same = 0
  if (before !== undefined && after !== undefined)
    while (
      same < before.length &&
      same < after.length &&
      before[same] === after[same]
    )
      same++
  const start = Math.max(0, same - VIA_LEAD)
  const cut = (text: string) => text.slice(start, start + VIA_WINDOW)
  return {
    ...(before === undefined ? {} : {before: cut(before)}),
    ...(after === undefined ? {} : {after: cut(after)}),
  }
}

function compareSurfaces(a: Surface, b: Surface): ApiChange[] {
  const changes: ApiChange[] = []
  for (const name of [
    ...new Set([...a.exports.keys(), ...b.exports.keys()]),
  ].sort()) {
    const before = a.exports.get(name)
    const after = b.exports.get(name)
    // A name that moved to (or from) a re-export we cannot resolve is a change we cannot verify,
    // not a removal or an addition.
    if (!after) {
      changes.push(
        b.unresolved.includes(name) ||
          (name !== 'default' &&
            b.unresolved.some((u) => u.startsWith('* from ')))
          ? {name, kind: 'changed', before: before!.text, after: UNRESOLVED}
          : {name, kind: 'removed', before: before!.text},
      )
      continue
    }
    if (!before) {
      changes.push(
        a.unresolved.includes(name) ||
          (name !== 'default' &&
            a.unresolved.some((u) => u.startsWith('* from ')))
          ? {name, kind: 'changed', before: UNRESOLVED, after: after.text}
          : {name, kind: 'added', after: after.text},
      )
      continue
    }
    if (before.typeOnly !== after.typeOnly) {
      const members =
        before.members && after.members
          ? diffMembers(before.members, after.members)
          : []
      changes.push({
        name,
        kind: 'changed',
        before: `${before.typeOnly ? 'export type ' : ''}${before.text}`,
        after: `${after.typeOnly ? 'export type ' : ''}${after.text}`,
        ...(members.length > 0 ? {members} : {}),
      })
    } else if (before.text !== after.text) {
      const members =
        before.members && after.members
          ? diffMembers(before.members, after.members)
          : []
      // The text of a module namespace is the file that lists its exports: when the exports tell
      // what changed, it adds nothing to them.
      const listed = before.namespace && after.namespace && members.length > 0
      changes.push({
        name,
        kind: 'changed',
        ...(listed
          ? {namespace: true}
          : {before: before.text, after: after.text}),
        ...(members.length > 0 ? {members} : {}),
      })
    } else {
      const changed = [
        ...new Set([...before.refs.keys(), ...after.refs.keys()]),
      ].filter((ref) => before.refs.get(ref) !== after.refs.get(ref))
      const typeName = (ref: string) => ref.slice(ref.lastIndexOf(':') + 1)
      // As `sort()` orders the names, so the details come in the order of the names shown.
      const order = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0)
      const via = changed
        .map(typeName)
        .filter((ref, index, all) => all.indexOf(ref) === index)
        .sort()
      if (via.length > 0)
        changes.push({
          name,
          kind: 'changed',
          before: before.text,
          after: after.text,
          via,
          // By reference, not by name: two types of one name in two files each keep their change,
          // told apart by their file.
          viaDetails: [...changed]
            .sort((x, y) => order(typeName(x), typeName(y)) || order(x, y))
            .slice(0, MAX_VIA_DETAILS)
            .map((ref) => ({
              name:
                changed.filter((r) => typeName(r) === typeName(ref)).length > 1
                  ? ref
                  : typeName(ref),
              ...around(before.refs.get(ref), after.refs.get(ref)),
            })),
        })
    }
    if (after.deprecated && !before.deprecated)
      changes.push({name, kind: 'deprecated', after: after.text})
  }
  return changes
}

function compareEntries(
  specifier: string,
  condition: ApiDiff['condition'],
  a: Surface | null,
  b: Surface | null,
): ApiDiff {
  if (!a && !b)
    return {specifier, condition, status: 'none', changes: [], unresolved: []}
  if (!b)
    return {
      specifier,
      condition,
      status: 'entry-removed',
      changes: [],
      unresolved: [],
    }
  if (!a)
    return {
      specifier,
      condition,
      status: 'entry-added',
      changes: [],
      unresolved: b.unresolved,
    }
  return {
    specifier,
    condition,
    status: 'bundled',
    changes: compareSurfaces(a, b),
    unresolved: b.unresolved,
  }
}

export async function diffApi(input: {
  name: string
  dirA: string
  dirB: string
  specifiers: string[]
}): Promise<ApiDiff[]> {
  const specifiers =
    input.specifiers.length > 0 ? [...new Set(input.specifiers)] : [input.name]
  const diffs: ApiDiff[] = []
  for (const specifier of specifiers) {
    const at = (dir: string, mode: ts.ResolutionMode) =>
      surface(dir, input.name, specifier, mode)
    const esmA = at(input.dirA, ts.ModuleKind.ESNext)
    const cjsA = at(input.dirA, ts.ModuleKind.CommonJS)
    const esmB = at(input.dirB, ts.ModuleKind.ESNext)
    const cjsB = at(input.dirB, ts.ModuleKind.CommonJS)
    if (esmA?.entry === cjsA?.entry && esmB?.entry === cjsB?.entry) {
      diffs.push(compareEntries(specifier, 'both', esmA, esmB))
    } else {
      diffs.push(compareEntries(specifier, 'import', esmA, esmB))
      diffs.push(compareEntries(specifier, 'require', cjsA, cjsB))
    }
  }
  return diffs
}
