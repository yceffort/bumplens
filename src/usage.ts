import {lstatSync, readFileSync, realpathSync} from 'node:fs'
import {dirname, isAbsolute, join, relative, sep} from 'node:path'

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
  /**
   * Calls on the package's bindings and on values that come from them (`app` from `Fastify()`, a
   * callback's `reply`), with the top-level keys of object arguments: what our code does with it.
   */
  calls?: UsageCall[]
  /** Calls past `MAX_CALLS`, seen but not kept: the list is not all the site does. */
  callsOmitted?: number
  /**
   * Members taken from a named import, by the imported name: `{z: ['object']}` for `z.object()`,
   * with `*` when the import is also used whole (called, passed on), so any member may be taken.
   * Under the name `*` when the site holds the package whole (a namespace, a default import, a
   * re-export): any member of any export may then be taken through it.
   */
  namedMembers?: Record<string, string[]>
}

export interface UsageCall {
  line: number
  /** The call as written, whitespace collapsed, at most `CALL_TEXT` characters. */
  text: string
  /**
   * Key paths of object literal arguments (`logger`, `schema.headers`), level by level down to
   * `MAX_OPTION_DEPTH`, at most `MAX_OPTIONS`.
   */
  options: string[]
}

/** A package.json script that runs the package as a command (`tsc --noEmit`), not by importing it. */
export interface ScriptUse {
  /** The package.json the script is in, from the repository directory, and the script's line in it. */
  file: string
  line: number
  name: string
  command: string
}

export interface Usage {
  status: EvidenceStatus
  /** At most `MAX_SITES` sites, for display. */
  sites: UsageSite[]
  total: number
  specifiers: string[]
  /** Every name used from the package across all sites. */
  usedNames: string[]
  /** Names used per specifier (`pkg`, `pkg/sub`), across all sites. */
  usedBySpecifier: Record<string, string[]>
  /**
   * Members our code takes from a named import, per specifier and imported name, across all sites:
   * `z.object` of `import {z} from 'zod'`, with `*` when the import is also used whole and any
   * member may be taken. They are no exports of the package and never count as used names; they
   * tell which changes of a namespace export are in what our code takes from it.
   */
  usedMembers?: Record<string, Record<string, string[]>>
  /**
   * The condition every site resolves the package under, when each file tells and they all tell
   * the same one (`conditionOf`). Absent otherwise: a compiler or a bundler then decides.
   */
  condition?: 'import' | 'require'
  /**
   * Scripts of the importers' package.json that run a command the package installs: how a compiler
   * or a test runner is used, which no import shows. For the report and the LLM; no rule reads it.
   */
  scripts?: ScriptUse[]
  /** Scripts past `MAX_SCRIPTS`, found but not kept. */
  scriptsOmitted?: number
}

export const MAX_SITES = 30
const MAX_CALLS = 30
const CALL_TEXT = 120
const MAX_OPTIONS = 12
const MAX_OPTION_DEPTH = 3
/** Values followed per file, and rounds of following: a value from a value from a binding, and so on. */
const MAX_DERIVED = 64
const DERIVE_ROUNDS = 4
/** Lines where a binding appears, plus the lines right after it for context. */
const MAX_SNIPPET_LINES = 12
const SNIPPET_CONTEXT = 2
const SOURCE_EXTENSIONS = /\.(?:[cm]?[jt]s|[jt]sx)$/

const BIND_OPTIONS: ts.CompilerOptions = {
  allowJs: true,
  noLib: true,
  noResolve: true,
  types: [],
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
}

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

function scriptKind(file: string): ts.ScriptKind {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (file.endsWith('.jsx')) return ts.ScriptKind.JSX
  if (/\.[cm]?ts$/.test(file)) return ts.ScriptKind.TS
  return ts.ScriptKind.JS
}

/** Parses and binds one file on its own, so identifiers resolve to their declarations with scopes. */
function bind(
  file: string,
  text: string,
): {source: ts.SourceFile; checker: ts.TypeChecker} {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(file),
  )
  const host = ts.createCompilerHost(BIND_OPTIONS)
  host.getSourceFile = (name) => (name === file ? source : undefined)
  host.fileExists = (name) => name === file
  host.readFile = (name) => (name === file ? text : undefined)
  const program = ts.createProgram({
    rootNames: [file],
    options: BIND_OPTIONS,
    host,
  })
  return {source, checker: program.getTypeChecker()}
}

interface PendingSite extends UsageSite {
  /** Namespace, default and `require()` bindings: member accesses and calls on them count as usage. */
  owners: ts.Identifier[]
  /** Every local binding (named imports and destructured names too), used to pick snippet lines. */
  bindings: ts.Identifier[]
  /** The imported name behind a binding that is a named import or a destructured name. */
  names: Map<ts.Identifier, string>
  /** Members taken from those bindings, by imported name. */
  taken: Map<string, Set<string>>
}

/** Every identifier a binding name declares, through nested object and array patterns. */
function identifiersIn(name: ts.BindingName): ts.Identifier[] {
  if (ts.isIdentifier(name)) return [name]
  return name.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : identifiersIn(element.name),
  )
}

function scanFile(
  file: string,
  text: string,
  matches: (spec: string) => boolean,
): UsageSite[] {
  const {source, checker} = bind(file, text)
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
      calls: [],
      owners: [],
      bindings: [],
      names: new Map(),
      taken: new Map(),
    }
    sites.push(site)
    return site
  }
  /** Records the property names a pattern takes; returns `...rest` identifiers, which act as owners. */
  const destructure = (
    pattern: ts.ObjectBindingPattern,
    site: PendingSite,
  ): ts.Identifier[] => {
    const rests: ts.Identifier[] = []
    for (const element of pattern.elements) {
      if (element.dotDotDotToken) {
        // `...rest` holds the remaining exports: accesses on it are usage, its own name is not.
        if (ts.isIdentifier(element.name)) {
          site.bindings.push(element.name)
          site.owners.push(element.name)
          rests.push(element.name)
        }
        continue
      }
      // `{config: {timeout}}` uses the export `config`; the nested name is not a package export.
      const key = element.propertyName ?? element.name
      if (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) {
        site.members.push(key.text)
        if (ts.isIdentifier(element.name))
          site.names.set(element.name, key.text)
      }
      site.bindings.push(...identifiersIn(element.name))
    }
    return rests
  }

  /** Climbs over wrappers that do not change the value: parentheses, type assertions, `!`. */
  const unwrap = (node: ts.Node): ts.Node => {
    let current = node
    while (
      ts.isParenthesizedExpression(current.parent) ||
      ts.isAsExpression(current.parent) ||
      ts.isTypeAssertionExpression(current.parent) ||
      ts.isNonNullExpression(current.parent) ||
      ts.isSatisfiesExpression(current.parent)
    ) {
      current = current.parent
    }
    return current
  }

  const bindRequireResult = (
    call: ts.Expression,
    site: PendingSite,
    dynamic: boolean,
  ) => {
    let node = unwrap(call)
    if (ts.isAwaitExpression(node.parent)) node = unwrap(node.parent)
    // A dynamic import that is not awaited is a Promise; `then` and `catch` on it are not package usage.
    else if (dynamic) return
    const parent = node.parent
    if (ts.isVariableDeclaration(parent) && parent.initializer === node) {
      if (ts.isObjectBindingPattern(parent.name)) destructure(parent.name, site)
      else if (ts.isIdentifier(parent.name)) {
        site.owners.push(parent.name)
        site.bindings.push(parent.name)
      }
    } else if (
      ts.isPropertyAccessExpression(parent) &&
      parent.expression === node
    ) {
      site.members.push(parent.name.text)
    } else if (
      ts.isElementAccessExpression(parent) &&
      parent.expression === node &&
      ts.isStringLiteralLike(parent.argumentExpression)
    ) {
      site.members.push(parent.argumentExpression.text)
    } else if (ts.isCallExpression(parent) && parent.expression === node) {
      site.imported.push('default')
    }
  }

  const requireCalls = new Map<ts.Node, PendingSite>()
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
        site.owners.push(clause.name)
        site.bindings.push(clause.name)
      }
      const named = clause?.namedBindings
      if (named && ts.isNamespaceImport(named)) {
        site.imported.push('*')
        site.owners.push(named.name)
        site.bindings.push(named.name)
      } else if (named) {
        for (const element of named.elements) {
          const imported = (element.propertyName ?? element.name).text
          site.imported.push(imported)
          site.bindings.push(element.name)
          site.names.set(element.name, imported)
        }
      }
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteral(node.moduleReference.expression) &&
      matches(node.moduleReference.expression.text)
    ) {
      // `import p = require('pkg')` in TypeScript: p is the module object, like a require binding.
      const site = add(node, node.moduleReference.expression.text, 'require')
      site.owners.push(node.name)
      site.bindings.push(node.name)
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
    } else if (ts.isCallExpression(node)) {
      const [arg] = node.arguments
      const isRequire =
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require' &&
        node.arguments.length === 1
      // import() may carry an options argument (import attributes) after the specifier.
      const isDynamic =
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length >= 1
      if (
        arg &&
        ts.isStringLiteralLike(arg) &&
        (isRequire || isDynamic) &&
        matches(arg.text)
      ) {
        const site = add(node, arg.text, isRequire ? 'require' : 'dynamic')
        // `require('fastify')()` starts a chain at the call itself, and so does an awaited import.
        // A dynamic import left unawaited is a Promise: `then` on it is not package usage.
        if (isRequire || ts.isAwaitExpression(unwrap(node).parent))
          requireCalls.set(node, site)
        bindRequireResult(node, site, isDynamic)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)

  // Resolve every later reference through the checker, so a parameter or local variable that
  // shadows the binding is not mistaken for the package, neither for usage nor for snippet lines.
  const owner = new Map<ts.Symbol, PendingSite>()
  const binding = new Map<ts.Symbol, PendingSite>()
  const declared = new Set<ts.Node>()
  /** The imported name a binding stands for, when it is a named import or a destructured name. */
  const named = new Map<ts.Symbol, string>()
  const register = (
    map: Map<ts.Symbol, PendingSite>,
    id: ts.Identifier,
    site: PendingSite,
  ) => {
    declared.add(id)
    const symbol = checker.getSymbolAtLocation(id)
    if (!symbol) return
    map.set(symbol, site)
    const name = site.names.get(id)
    if (name !== undefined) named.set(symbol, name)
  }
  for (const site of sites) {
    for (const id of site.owners) register(owner, id, site)
    for (const id of site.bindings) register(binding, id, site)
  }
  // Calls can start at a binding or, as in `require('fastify')()`, at a require call itself.
  const rooted = binding.size > 0 || requireCalls.size > 0
  const siteOf = (node: ts.Expression) => {
    if (!ts.isIdentifier(node)) return undefined
    const symbol = checker.getSymbolAtLocation(node)
    return symbol && owner.get(symbol)
  }
  /** The value under wrappers that keep it: parentheses, type assertions, `satisfies`, `!`, `f<T>`. */
  const unwrapValue = (node: ts.Node): ts.Node =>
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isExpressionWithTypeArguments(node)
      ? unwrapValue(node.expression)
      : node
  // A variable assigned again later may hold anything: it is not followed.
  const reassigned = new Set<ts.Symbol>()
  const markTargets = (target: ts.Node): void => {
    if (ts.isIdentifier(target)) {
      const symbol = checker.getSymbolAtLocation(target)
      if (symbol) reassigned.add(symbol)
    } else if (unwrapValue(target) !== target)
      // `(app as any) = other` and `app! = other` assign app.
      markTargets(unwrapValue(target))
    else if (ts.isArrayLiteralExpression(target)) {
      for (const element of target.elements)
        markTargets(ts.isSpreadElement(element) ? element.expression : element)
    } else if (ts.isObjectLiteralExpression(target)) {
      for (const prop of target.properties) {
        if (ts.isShorthandPropertyAssignment(prop)) {
          // `({app} = other)` and `({app = x} = other)` assign the variable, not the property.
          const symbol = checker.getShorthandAssignmentValueSymbol(prop)
          if (symbol) reassigned.add(symbol)
        } else if (ts.isPropertyAssignment(prop)) markTargets(prop.initializer)
        else if (ts.isSpreadAssignment(prop)) markTargets(prop.expression)
      }
    } else if (
      ts.isBinaryExpression(target) &&
      target.operatorToken.kind === ts.SyntaxKind.EqualsToken
    )
      markTargets(target.left)
  }
  // A parameter holds a value from the start, as a destructured name does.
  const assigns = (d: ts.Declaration) =>
    ts.isParameter(d) ||
    ts.isBindingElement(d) ||
    (ts.isVariableDeclaration(d) &&
      (d.initializer !== undefined ||
        ts.isForInStatement(d.parent.parent) ||
        ts.isForOfStatement(d.parent.parent)))
  const findAssignments = (node: ts.Node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    )
      markTargets(node.left)
    else if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken)
    )
      markTargets(node.operand)
    else if (
      (ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
      !ts.isVariableDeclarationList(node.initializer)
    )
      markTargets(node.initializer)
    else if (ts.isVariableDeclaration(node))
      // `var` declares one variable however often it is written: `for (var app of others)`, a second
      // `var app = other` or `var {app} = other` assign the first one; a bare `var app` does not.
      for (const id of identifiersIn(node.name)) {
        const symbol = checker.getSymbolAtLocation(id)
        if (symbol && (symbol.declarations ?? []).filter(assigns).length > 1)
          reassigned.add(symbol)
      }
    ts.forEachChild(node, findAssignments)
  }
  if (rooted) findAssignments(source)
  // Phase 1: destructuring of an owner (`const {a, ...rest} = p`) creates more owners. Register
  // them all before collecting, so a reference that appears earlier in the file still counts.
  const destructured = new Set<ts.Node>()
  for (let changed = owner.size > 0; changed;) {
    changed = false
    const visitDeclarations = (node: ts.Node) => {
      if (
        ts.isVariableDeclaration(node) &&
        node.initializer &&
        ts.isObjectBindingPattern(node.name) &&
        !destructured.has(node)
      ) {
        const site = siteOf(node.initializer)
        if (site) {
          destructured.add(node)
          changed = true
          for (const rest of destructure(node.name, site))
            register(owner, rest, site)
          for (const element of node.name.elements) {
            for (const id of identifiersIn(element.name))
              register(binding, id, site)
          }
          // Taken from a binding assigned again, they hold whatever it held: calls on them are not
          // followed either, while their member names still count.
          const from = checker.getSymbolAtLocation(node.initializer)
          if (from && reassigned.has(from))
            for (const id of identifiersIn(node.name)) {
              const symbol = checker.getSymbolAtLocation(id)
              if (symbol) reassigned.add(symbol)
            }
        }
      }
      ts.forEachChild(node, visitDeclarations)
    }
    visitDeclarations(source)
  }

  // Phase 1b: values that come from the package. A variable set from a call, `new` or member access on
  // a binding (`const app = Fastify()`, `const api = axios.create()`), the parameters of a callback
  // passed to such a call (`app.get('/', (request, reply) => …)`), and parameters or variables typed
  // with a type from the package (`(app: FastifyInstance) => …`, a function assigned to
  // `const plugin: FastifyPluginAsync`) are followed, so calls on them are seen. Their member names
  // are not package exports and never count as used names.
  const derived = new Map<ts.Symbol, PendingSite>()
  // A binding assigned again (`client = other`) may hold anything by the time it is called: calls on
  // it are not followed. Its member names still count as used, the cautious side for the floor.
  const tracked = (node: ts.Node): PendingSite | undefined => {
    const required = requireCalls.get(node)
    if (required) return required
    if (!ts.isIdentifier(node)) return undefined
    const symbol = checker.getSymbolAtLocation(node)
    return symbol && !reassigned.has(symbol)
      ? (binding.get(symbol) ?? owner.get(symbol) ?? derived.get(symbol))
      : undefined
  }
  const wrapper = (
    node: ts.Node,
  ): node is
    | ts.AwaitExpression
    | ts.ParenthesizedExpression
    | ts.NonNullExpression
    | ts.AsExpression
    | ts.SatisfiesExpression
    | ts.TypeAssertion
    | ts.ExpressionWithTypeArguments =>
    ts.isAwaitExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isExpressionWithTypeArguments(node)
  const link = (
    node: ts.Node,
  ): node is
    | ts.CallExpression
    | ts.NewExpression
    | ts.PropertyAccessExpression
    | ts.ElementAccessExpression =>
    ts.isCallExpression(node) ||
    ts.isNewExpression(node) ||
    ts.isPropertyAccessExpression(node) ||
    ts.isElementAccessExpression(node)
  /** The identifier, or package require call, a chain of calls, `new`, accesses and wrappers starts from. */
  const rootOf = (expr: ts.Node): ts.Node => {
    let node = expr
    while ((wrapper(node) || link(node)) && !requireCalls.has(node))
      node = node.expression
    return node
  }
  const typeSite = (type: ts.TypeNode | undefined): PendingSite | undefined => {
    if (!type || !ts.isTypeReferenceNode(type)) return undefined
    let name: ts.EntityName = type.typeName
    while (ts.isQualifiedName(name)) name = name.left
    return tracked(name)
  }
  const follow = (id: ts.Identifier, site: PendingSite): boolean => {
    const symbol = checker.getSymbolAtLocation(id)
    if (
      !symbol ||
      derived.size >= MAX_DERIVED ||
      derived.has(symbol) ||
      binding.has(symbol) ||
      owner.has(symbol) ||
      reassigned.has(symbol)
    )
      return false
    derived.set(symbol, site)
    declared.add(id)
    return true
  }
  /** The function a callback argument is: written inline, or named and declared in this file. */
  const functionOf = (
    written: ts.Node,
  ): ts.SignatureDeclaration | undefined => {
    // `handler as Handler`, `(handler)`, `handler satisfies Handler` are still the handler.
    const node = unwrapValue(written)
    if (
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isFunctionDeclaration(node)
    )
      return node
    const symbol = ts.isShorthandPropertyAssignment(node)
      ? checker.getShorthandAssignmentValueSymbol(node)
      : ts.isIdentifier(node)
        ? checker.getSymbolAtLocation(node)
        : undefined
    const declaration = symbol?.valueDeclaration
    if (!symbol || !declaration || reassigned.has(symbol)) return undefined
    if (ts.isFunctionDeclaration(declaration)) return declaration
    if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
      const value = unwrapValue(declaration.initializer)
      if (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
        return value
    }
    return undefined
  }
  const followParams = (node: ts.Node, site: PendingSite): boolean => {
    const fn = functionOf(node)
    if (!fn) return false
    let added = false
    for (const p of fn.parameters)
      for (const id of identifiersIn(p.name)) added = follow(id, site) || added
    return added
  }
  for (let round = 0; round < DERIVE_ROUNDS && rooted; round++) {
    let changed = false
    const visitValues = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node)) {
        const typed = typeSite(node.type)
        const from = node.initializer && tracked(rootOf(node.initializer))
        const site = from ?? typed
        if (site)
          for (const id of identifiersIn(node.name))
            changed = follow(id, site) || changed
        if (typed && node.initializer)
          changed = followParams(node.initializer, typed) || changed
      } else if (ts.isParameter(node)) {
        const site = typeSite(node.type)
        if (site)
          for (const id of identifiersIn(node.name))
            changed = follow(id, site) || changed
      } else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const site = tracked(rootOf(node.expression))
        if (site) {
          for (const arg of node.arguments ?? []) {
            changed = followParams(arg, site) || changed
            // Route options and the like: `{handler: (request, reply) => …}`, one level deep.
            const options = unwrapValue(arg)
            if (ts.isObjectLiteralExpression(options))
              for (const prop of options.properties) {
                if (ts.isPropertyAssignment(prop))
                  changed = followParams(prop.initializer, site) || changed
                else if (
                  ts.isMethodDeclaration(prop) ||
                  ts.isShorthandPropertyAssignment(prop)
                )
                  changed = followParams(prop, site) || changed
              }
          }
        }
      }
      ts.forEachChild(node, visitValues)
    }
    visitValues(source)
    if (!changed) break
  }

  // Phase 2: collect member accesses, calls and the lines where bindings are referenced.
  const usedLines = new Map<PendingSite, Set<number>>()
  const recordCall = (node: ts.CallExpression | ts.NewExpression) => {
    // A chain is recorded once, as its outermost call: `api.get(url).then(…)`, `make()['get']()`,
    // `(make()).get()`.
    for (let step: ts.Node = node; ;) {
      const parent = step.parent
      if (!(wrapper(parent) || link(parent)) || parent.expression !== step)
        break
      if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) return
      step = parent
    }
    const site = tracked(rootOf(node.expression))
    if (!site) return
    const calls = (site.calls ??= [])
    if (calls.length >= MAX_CALLS) {
      site.callsOmitted = (site.callsOmitted ?? 0) + 1
      return
    }
    const written = node.getText(source).replace(/\s+/g, ' ')
    // Key paths of object arguments, level by level (`schema`, then `schema.headers`, then
    // `schema.headers.properties`), at most MAX_OPTIONS; a last `…` when some could not be read (a
    // spread, a computed key) or did not fit, so their absence is never taken as proof.
    const options = new Set<string>()
    let left = false
    const objects: {
      value: ts.ObjectLiteralExpression
      path: string
      depth: number
    }[] = []
    // Every call of the chain: in `api.get(url, {params}).then(h)` the options are get's.
    const chain: (ts.CallExpression | ts.NewExpression)[] = []
    for (
      let step: ts.Node = node;
      wrapper(step) || link(step);
      step = step.expression
    )
      if (ts.isCallExpression(step) || ts.isNewExpression(step))
        chain.push(step)
    for (const call of chain.reverse())
      for (const arg of call.arguments ?? []) {
        const value = unwrapValue(arg)
        if (ts.isObjectLiteralExpression(value))
          objects.push({value, path: '', depth: 1})
      }
    for (
      let i = 0;
      i < objects.length && !(left && options.size >= MAX_OPTIONS);
      i++
    ) {
      const {value, path, depth} = objects[i] as (typeof objects)[number]
      for (const prop of value.properties) {
        const name = prop.name
        if (
          options.size >= MAX_OPTIONS ||
          !name ||
          !(
            ts.isIdentifier(name) ||
            ts.isStringLiteralLike(name) ||
            ts.isNumericLiteral(name)
          )
        ) {
          left = true
          if (options.size >= MAX_OPTIONS) break
          continue
        }
        const key = `${path}${name.text}`
        options.add(key)
        if (depth >= MAX_OPTION_DEPTH || !ts.isPropertyAssignment(prop))
          continue
        const inner = unwrapValue(prop.initializer)
        if (ts.isObjectLiteralExpression(inner))
          objects.push({value: inner, path: `${key}.`, depth: depth + 1})
      }
    }
    calls.push({
      line: lineOf(node),
      text:
        written.length > CALL_TEXT
          ? `${written.slice(0, CALL_TEXT - 1)}…`
          : written,
      options: left ? [...options, '…'] : [...options],
    })
  }
  if (rooted) {
    /**
     * What a reference to a named import takes from it: the member of `z.object`, `z['object']` and
     * the type `z.infer`, the names of `const {object} = z`, and `*` for any other use (a call, an
     * argument, a re-export), after which any member may be taken.
     */
    const take = (id: ts.Identifier, symbol: ts.Symbol, site: PendingSite) => {
      const name = named.get(symbol)
      if (name === undefined) return
      let members = site.taken.get(name)
      if (!members) site.taken.set(name, (members = new Set()))
      const parent = id.parent
      if (ts.isPropertyAccessExpression(parent) && parent.expression === id)
        members.add(parent.name.text)
      else if (
        ts.isElementAccessExpression(parent) &&
        parent.expression === id &&
        ts.isStringLiteralLike(parent.argumentExpression)
      )
        members.add(parent.argumentExpression.text)
      else if (ts.isQualifiedName(parent) && parent.left === id)
        members.add(parent.right.text)
      else if (
        ts.isVariableDeclaration(parent) &&
        parent.initializer === id &&
        ts.isObjectBindingPattern(parent.name)
      )
        for (const element of parent.name.elements) {
          const key = element.propertyName ?? element.name
          members.add(
            !element.dotDotDotToken &&
              (ts.isIdentifier(key) || ts.isStringLiteralLike(key))
              ? key.text
              : '*',
          )
        }
      else members.add('*')
    }
    const collect = (node: ts.Node) => {
      if (ts.isIdentifier(node) && !declared.has(node)) {
        // In `{create}` the identifier resolves to the property, and in `export {create}` to the
        // export; the value is the import binding.
        const symbol =
          ts.isShorthandPropertyAssignment(node.parent) &&
          node.parent.name === node
            ? checker.getShorthandAssignmentValueSymbol(node.parent)
            : ts.isExportSpecifier(node.parent)
              ? checker.getExportSpecifierLocalTargetSymbol(node.parent)
              : checker.getSymbolAtLocation(node)
        const site = symbol && binding.get(symbol)
        if (symbol && site) {
          let set = usedLines.get(site)
          if (!set) usedLines.set(site, (set = new Set()))
          set.add(lineOf(node) - 1)
          take(node, symbol, site)
        }
      }
      if (ts.isPropertyAccessExpression(node)) {
        siteOf(node.expression)?.members.push(node.name.text)
      } else if (
        ts.isElementAccessExpression(node) &&
        ts.isStringLiteralLike(node.argumentExpression)
      ) {
        siteOf(node.expression)?.members.push(node.argumentExpression.text)
      } else if (ts.isCallExpression(node))
        siteOf(node.expression)?.imported.push('default')
      if (ts.isCallExpression(node) || ts.isNewExpression(node))
        recordCall(node)
      ts.forEachChild(node, collect)
    }
    collect(source)
  }

  const lines = text.split('\n')
  return sites.map((pending) => {
    const {owners, bindings: _bindings, names: _names, taken, ...site} = pending
    // Held whole, the package gives up its exports where the scan does not follow: `p.z.string()`
    // through a namespace or a default import (`import {default as p}` too), a re-export,
    // `require('p').z.string()`. Only a static import of names alone is followed all the way.
    const whole =
      owners.length > 0 ||
      site.kind !== 'import' ||
      site.imported.includes('default')
    const picked = new Set<number>()
    for (const index of usedLines.get(pending) ?? []) {
      for (
        let i = index;
        i <= index + SNIPPET_CONTEXT && i < lines.length;
        i++
      ) {
        if ((lines[i] ?? '').trim()) picked.add(i)
      }
    }
    const snippet = [...picked]
      .sort((a, b) => a - b)
      .slice(0, MAX_SNIPPET_LINES)
      .map((i) => `${i + 1}: ${(lines[i] ?? '').trim().slice(0, 200)}`)
    return {
      ...site,
      imported: [...new Set(site.imported)],
      members: [...new Set(site.members)].sort(),
      calls: (site.calls ?? []).sort((a, b) => a.line - b.line),
      ...(taken.size > 0 || whole
        ? {
            namedMembers: Object.fromEntries([
              ...[...taken].map(([name, members]) => [
                name,
                [...members].sort(),
              ]),
              ...(whole ? [['*', ['*']]] : []),
            ]),
          }
        : {}),
      snippet:
        snippet.length > 0
          ? snippet
          : [
              `${site.line}: ${(lines[site.line - 1] ?? '').trim().slice(0, 200)}`,
            ],
    }
  })
}

/**
 * The condition a site resolves the package under, where the file itself tells: `require()` is
 * CommonJS wherever it is written, `.mjs` and `.mts` are ES modules and `.cjs` and `.cts` CommonJS,
 * and any other file is an ES module in a package whose package.json says `"type": "module"`.
 * Elsewhere a compiler or a bundler decides (a TypeScript `import` compiled to CommonJS reads the
 * require condition), and nothing is said.
 */
function conditionOf(
  file: string,
  kind: UsageSite['kind'],
  type: unknown,
): Usage['condition'] {
  if (kind === 'require') return 'require'
  if (/\.m[jt]s$/.test(file)) return 'import'
  // An `import()` in a CommonJS file is still an import.
  if (/\.c[jt]s$/.test(file)) return kind === 'dynamic' ? undefined : 'require'
  return type === 'module' ? 'import' : undefined
}

export async function scanUsage(opts: {
  cwd: string
  importNames: string[]
  importers: string[]
  allImporters: string[]
}): Promise<Usage> {
  const result = (
    status: EvidenceStatus,
    all: UsageSite[] = [],
    condition?: Usage['condition'],
  ): Usage => {
    const used = new Set<string>()
    const bySpecifier = new Map<string, Set<string>>()
    for (const site of all) {
      let names = bySpecifier.get(site.specifier)
      if (!names) bySpecifier.set(site.specifier, (names = new Set()))
      for (const name of [
        ...site.imported.filter((n) => n !== '*'),
        ...site.members,
      ]) {
        used.add(name)
        names.add(name)
      }
    }
    // Maps, not records: an import named `toString` must not find what every object has.
    const members = new Map<string, Map<string, Set<string>>>()
    for (const site of all)
      for (const [name, taken] of Object.entries(site.namedMembers ?? {})) {
        let names = members.get(site.specifier)
        if (!names) members.set(site.specifier, (names = new Map()))
        let all = names.get(name)
        if (!all) names.set(name, (all = new Set()))
        for (const member of taken) all.add(member)
      }
    return {
      status,
      sites: all.slice(0, MAX_SITES),
      total: all.length,
      specifiers: [...new Set(all.map((s) => s.specifier))].sort(),
      usedNames: [...used].sort(),
      usedBySpecifier: Object.fromEntries(
        [...bySpecifier].map(([spec, names]) => [spec, [...names].sort()]),
      ),
      ...(members.size > 0
        ? {
            usedMembers: Object.fromEntries(
              [...members].map(([spec, names]) => [
                spec,
                Object.fromEntries(
                  [...names].map(([name, taken]) => [name, [...taken].sort()]),
                ),
              ]),
            ),
          }
        : {}),
      ...(condition ? {condition} : {}),
    }
  }
  const listed = await run('git', ['ls-files', '-z'], {cwd: opts.cwd})
  if (listed.code !== 0) {
    return result(
      /not a git repository/i.test(listed.stderr) ? 'disabled' : 'failed',
    )
  }
  const matches = (spec: string) =>
    opts.importNames.some(
      (name) => spec === name || spec.startsWith(`${name}/`),
    )
  const all: UsageSite[] = []
  let failed = false
  const files = listed.stdout.split('\0')
  // The `type` of the nearest tracked package.json above a file, as Node reads it for the file.
  const tracked = new Set(files)
  const types = new Map<string, unknown>()
  const typeFor = (file: string): unknown => {
    for (let dir = dirname(file); ; dir = dirname(dir)) {
      const manifest = dir === '.' ? 'package.json' : `${dir}/package.json`
      if (tracked.has(manifest)) {
        if (!types.has(manifest)) {
          let type: unknown
          try {
            const path = join(opts.cwd, manifest)
            if (lstatSync(path).isFile())
              type = (
                JSON.parse(readFileSync(path, 'utf8')) as {type?: unknown}
              ).type
          } catch {
            // Unread, it tells nothing: the condition of its files is then not known.
          }
          types.set(manifest, type)
        }
        return types.get(manifest)
      }
      if (dir === '.') return undefined
    }
  }
  const conditions = new Set<Usage['condition']>()
  for (const file of files) {
    if (
      !SOURCE_EXTENSIONS.test(file) ||
      !inScope(file, opts.importers, opts.allImporters)
    )
      continue
    const path = join(opts.cwd, file)
    let text: string
    try {
      // Tracked symlinks may point into another importer or outside the repository.
      if (!lstatSync(path).isFile()) continue
      text = readFileSync(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      // The other files still count: what they use can still raise the floor.
      failed = true
      continue
    }
    if (!opts.importNames.some((name) => text.includes(name))) continue
    try {
      const sites = scanFile(file, text, matches)
      all.push(...sites)
      // A file can name the mode itself (`with {'resolution-mode': 'require'}`): what it reads is
      // then what it names, not what its extension would tell.
      const named = text.includes('resolution-mode')
      for (const site of sites)
        conditions.add(
          named ? undefined : conditionOf(file, site.kind, typeFor(file)),
        )
    } catch {
      // A file nested too deep to walk (minified code, say) leaves the scan incomplete, not crashed.
      failed = true
    }
  }
  all.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  // A file that could not be scanned may read the package under the other condition.
  const [condition] = conditions
  return result(
    failed ? 'failed' : 'ok',
    all,
    failed || conditions.size !== 1 ? undefined : condition,
  )
}

const MAX_SCRIPTS = 10
const SCRIPT_TEXT = 200

/**
 * The commands a package installs: the keys of `bin`, or its own name without the scope for a path.
 * Only names that are one command word: an empty one, or one with a space, would match any script.
 */
export function binNames(manifest: Record<string, unknown>): string[] {
  const {bin, name} = manifest
  const names =
    typeof bin === 'string'
      ? typeof name === 'string'
        ? [name.slice(name.lastIndexOf('/') + 1)]
        : []
      : bin && typeof bin === 'object'
        ? Object.keys(bin)
        : []
  return names.filter((n) => /^[\w.-]+$/.test(n))
}

/**
 * Words that run the command named after them: package runners, wrappers that set its environment,
 * and the shell's own words before a command.
 */
const RUNNERS = new Set([
  'npx',
  'pnpx',
  'bunx',
  'npm',
  'pnpm',
  'yarn',
  'bun',
  'exec',
  'dlx',
  'x',
  'run',
  'cross-env',
  'env',
  'dotenv',
  'if',
  'then',
  'elif',
  'else',
  'while',
  'until',
  'do',
  '!',
])

/** Runners that take a word for a script of that name before a command of that name. */
const DISPATCHERS = new Set(['run', 'pnpm', 'yarn', 'bun'])

/**
 * Flags that take the next word as their value under every one of those runners, which is then no
 * command. `-w` is not among them: a workspace for npm, a switch for pnpm.
 */
const VALUE_FLAGS = new Set([
  '--filter',
  '-F',
  '-C',
  '--dir',
  '--prefix',
  '--workspace',
  '--cwd',
  '-p',
  '--package',
  '-e',
])

/**
 * A script as its commands, each a list of words, split the way a shell does: quotes group words
 * and are dropped, so a quoted sentence is one word and a quoted path is the path.
 */
function shellCommands(script: string): string[][] {
  const commands: string[][] = [[]]
  // The command being read, and those around it when it is inside `$(…)`, `(…)` or backticks:
  // after one of those closes, the words belong to the command around it again.
  let current = commands[0] as string[]
  const outer: string[][] = []
  let word: string | undefined
  let quote = ''
  let ticked = false
  const end = () => {
    if (word !== undefined) current.push(word)
    word = undefined
  }
  const start = () => {
    commands.push((current = []))
  }
  for (let i = 0; i < script.length; i++) {
    const ch = script[i] as string
    if (quote) {
      if (ch === quote) quote = ''
      else word += ch === '\\' && quote === '"' ? (script[++i] ?? '') : ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      word ??= ''
    } else if (ch === '\\') word = (word ?? '') + (script[++i] ?? '')
    else if (ch === '#' && word === undefined) {
      // A comment runs nothing, up to the end of its line.
      while (i + 1 < script.length && script[i + 1] !== '\n') i++
    } else if (ch === '\n' || ';&|'.includes(ch)) {
      end()
      start()
    } else if (/\s/.test(ch)) end()
    else if (ch === '(' || ch === ')' || ch === '`') {
      end()
      const opens: boolean = ch === '`' ? !ticked : ch === '('
      if (ch === '`') ticked = opens
      if (opens) {
        outer.push(current)
        start()
      } else current = outer.pop() ?? current
    } else word = (word ?? '') + ch
  }
  end()
  return commands
}

/**
 * Whether a script runs one of `bins`: as the first word of a command, or after `VAR=value` words,
 * runners (`npx`, `pnpm exec`, `cross-env`) and their flags, by its name or by its path in
 * `node_modules/.bin`. A name that is an argument is not a run: `rimraf coverage/vitest`,
 * `echo "run tsc first"`. Nor is one a runner takes for a script of that name (`npm run tsc`,
 * `pnpm tsc`): that script is read on its own. A wrapper not listed here hides the command it runs.
 */
function runs(
  script: string,
  bins: Set<string>,
  scripts: Set<string>,
): boolean {
  for (const words of shellCommands(script)) {
    let runner = ''
    // The package manager named last reads what follows: `npx pnpm -w tsc` is pnpm's `-w`.
    let manager = ''
    for (let i = 0; i < words.length; i++) {
      const word = words[i] as string
      if (word.startsWith('-')) {
        if (
          VALUE_FLAGS.has(word) ||
          (word === '-w' && (manager === 'npm' || manager === 'npx'))
        )
          i++
        continue
      }
      // `VAR=value` sets the environment of the command after it, whatever the value names.
      if (/^\w+=/.test(word)) continue
      const at = word.lastIndexOf('.bin/')
      if (bins.has(at === -1 ? word : word.slice(at + 5))) {
        // `run` of npm and pnpm runs scripts alone; yarn and bun fall back to the command.
        const scriptsOnly =
          runner === 'run' && (manager === 'npm' || manager === 'pnpm')
        if (scriptsOnly || (DISPATCHERS.has(runner) && scripts.has(word))) break
        return true
      }
      if (!RUNNERS.has(word)) break
      runner = word
      if (/^(npm|npx|pnpm|pnpx|yarn|bun|bunx)$/.test(word)) manager = word
    }
  }
  return false
}

/**
 * Scripts in the importers' package.json files that run one of `bins` (see `runs`), at most
 * `MAX_SCRIPTS` of them and `omitted` more. `failed` when a package.json that is there could not be
 * read: the scripts found are then not all of them.
 */
export function scanScripts(opts: {
  cwd: string
  importers: string[]
  bins: string[]
}): {scripts: ScriptUse[]; omitted: number; failed: boolean} {
  const scripts: ScriptUse[] = []
  let omitted = 0
  let failed = false
  if (opts.bins.length === 0) return {scripts, omitted, failed}
  const bins = new Set(opts.bins)
  for (const importer of opts.importers) {
    const file = importer === '.' ? 'package.json' : `${importer}/package.json`
    let source: ts.JsonSourceFile
    try {
      // The importer paths come from the lockfile, which the pull request writes: only a file
      // inside the repository is read, wherever a link in its path leads.
      const path = realpathSync(join(opts.cwd, file))
      const inside = relative(realpathSync(opts.cwd), path)
      if (isAbsolute(inside) || inside.split(sep)[0] === '..') continue
      source = ts.parseJsonText(file, readFileSync(path, 'utf8'))
    } catch (error) {
      // No package.json here: there is nothing to find in it.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') failed = true
      continue
    }
    const properties = (node: ts.Node | undefined) =>
      node && ts.isObjectLiteralExpression(node)
        ? node.properties.filter(ts.isPropertyAssignment)
        : []
    const listed = properties(source.statements[0]?.expression).findLast(
      (p) => ts.isStringLiteral(p.name) && p.name.text === 'scripts',
    )
    const all = properties(listed?.initializer)
    const names = new Set(
      all.flatMap((p) => (ts.isStringLiteral(p.name) ? [p.name.text] : [])),
    )
    for (const script of all) {
      const {name, initializer: text} = script
      if (
        !ts.isStringLiteral(name) ||
        !ts.isStringLiteral(text) ||
        !runs(text.text, bins, names)
      )
        continue
      if (scripts.length >= MAX_SCRIPTS) {
        omitted++
        continue
      }
      scripts.push({
        file,
        line:
          source.getLineAndCharacterOfPosition(script.getStart(source)).line +
          1,
        name: name.text,
        command:
          text.text.length > SCRIPT_TEXT
            ? `${text.text.slice(0, SCRIPT_TEXT - 1)}…`
            : text.text,
      })
    }
  }
  return {scripts, omitted, failed}
}
