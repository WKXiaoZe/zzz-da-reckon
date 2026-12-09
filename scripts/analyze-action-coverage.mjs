#!/usr/bin/env node
// @zc-candidate action-coverage-unknown-triage-2026-12-09
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import ts from 'typescript'

const PARSER_LEVELS = ['baseline', 'local-literals', 'imports-and-config']

export function parseProducerReference(reference) {
  const first = String(reference).split(' + ')[0]
  const hash = first.indexOf('#')
  if (hash <= 0) throw new Error('invalid producer reference: ' + reference)
  return { file: first.slice(0, hash), symbol: first.slice(hash + 1) }
}

function isMoveId(value) {
  return typeof value === 'string' && (/^\d{7}(?:_[a-z0-9_:-]+)?$/.test(value) || /^[a-z][a-z0-9_:-]{3,}$/.test(value))
}

function namedNode(sf, symbol) {
  let found = null
  function visit(node) {
    if (found) return
    if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) && node.name?.text === symbol) found = node
    else if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === symbol) found = node
    else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === symbol) found = node
    else ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

export function extractLocalMoveEvidence(source, symbol, options = {}) {
  const sf = ts.createSourceFile('producer.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const target = namedNode(sf, symbol)
  if (!target) return { found: false, moveIds: [], unresolvedExpressions: ['missing-symbol:' + symbol], directMoveProperties: 0 }
  const values = new Map()
  function record(name, initializer) { if (name && initializer) values.set(name, initializer) }
  function visitDeclarations(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) record(node.name.text, node.initializer)
    ts.forEachChild(node, visitDeclarations)
  }
  visitDeclarations(sf)
  const cache = new Map()
  const configValues = new Map()
  function visitConfig(node) {
    if (ts.isFunctionDeclaration(node) && node.name && /CharConfig$/.test(node.name.text) && node.body) {
      function visitProperty(child) {
        if (ts.isPropertyAssignment(child) && ts.isIdentifier(child.name)) configValues.set(child.name.text, child.initializer)
        ts.forEachChild(child, visitProperty)
      }
      visitProperty(node.body)
    }
    ts.forEachChild(node, visitConfig)
  }
  visitConfig(sf)
  const external = expr => options.resolveExternal ? options.resolveExternal(expr) : []
  function evaluate(node, seen = new Set()) {
    if (!node) return []
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return isMoveId(node.text) ? [node.text] : []
    if (ts.isParenthesizedExpression(node)) return evaluate(node.expression, seen)
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) return evaluate(node.expression, seen)
    if (ts.isConditionalExpression(node)) return [...evaluate(node.whenTrue, seen), ...evaluate(node.whenFalse, seen)]
    if (ts.isBinaryExpression(node)) return [...evaluate(node.left, seen), ...evaluate(node.right, seen)]
    if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(element => evaluate(element, seen))
    if (ts.isIdentifier(node)) {
      if (seen.has(node.text)) return []
      const initializer = values.get(node.text)
      if (!initializer) return external(node.text)
      const next = new Set(seen); next.add(node.text)
      const key = 'id:' + node.text
      if (!cache.has(key)) cache.set(key, evaluate(initializer, next))
      return cache.get(key)
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      if (node.expression.text === 'cfg' && configValues.has(node.name.text)) return evaluate(configValues.get(node.name.text), seen)
      const root = values.get(node.expression.text)
      const unwrapped = root && (ts.isAsExpression(root) || ts.isSatisfiesExpression(root) ? root.expression : root)
      if (!root) return external(node.getText(sf))
      if (unwrapped && ts.isObjectLiteralExpression(unwrapped)) {
        const property = unwrapped.properties.find(p => ts.isPropertyAssignment(p) && ((ts.isIdentifier(p.name) && p.name.text === node.name.text) || (ts.isStringLiteral(p.name) && p.name.text === node.name.text)))
        if (property) return evaluate(property.initializer, seen)
      }
    }
    if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression)) {
      const root = values.get(node.expression.text)
      if (!root) return external(node.getText(sf))
      const unwrapped = ts.isAsExpression(root) || ts.isSatisfiesExpression(root) ? root.expression : root
      if (unwrapped) {
        if (ts.isArrayLiteralExpression(unwrapped)) {
          if (node.argumentExpression && ts.isNumericLiteral(node.argumentExpression)) return evaluate(unwrapped.elements[Number(node.argumentExpression.text)], seen)
          return unwrapped.elements.flatMap(element => evaluate(element, seen))
        }
        if (ts.isObjectLiteralExpression(unwrapped)) return unwrapped.properties.flatMap(p => ts.isPropertyAssignment(p) ? evaluate(p.initializer, seen) : [])
      }
    }
    return []
  }
  const moveIds = new Set(), unresolvedExpressions = []
  let directMoveProperties = 0
  const visitedHelpers = new Set()
  function visitMoves(node) {
    if (options.followLocalHelpers && ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const helper = namedNode(sf, node.expression.text)
      if (helper && helper !== target && !visitedHelpers.has(node.expression.text)) {
        visitedHelpers.add(node.expression.text)
        visitMoves(helper)
      }
    }
    if (ts.isPropertyAssignment(node) && ((ts.isIdentifier(node.name) && node.name.text === 'moveId') || (ts.isStringLiteral(node.name) && node.name.text === 'moveId'))) {
      directMoveProperties++
      const ids = evaluate(node.initializer)
      if (ids.length) ids.forEach(id => moveIds.add(id))
      else unresolvedExpressions.push(node.initializer.getText(sf).slice(0, 160))
    }
    ts.forEachChild(node, visitMoves)
  }
  visitMoves(target)
  return { found: true, moveIds: [...moveIds].sort(), unresolvedExpressions, directMoveProperties }
}

function createExternalResolver(sourcePath, source) {
  const sf = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const imports = new Map()
  for (const statement of sf.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    const clause = statement.importClause
    const bindings = clause?.namedBindings
    if (!bindings || !ts.isNamedImports(bindings)) continue
    const specifier = statement.moduleSpecifier.text
    const base = specifier.startsWith('@/') ? path.join(path.dirname(sourcePath), '..', '..', specifier.slice(2)) : path.resolve(path.dirname(sourcePath), specifier)
    const candidates = [base + '.ts', base + '.mts', path.join(base, 'index.ts')]
    const importedPath = candidates.find(candidate => { try { return !!readFileSync(candidate) } catch { return false } })
    if (!importedPath) continue
    for (const element of bindings.elements) imports.set(element.name.text, { imported: element.propertyName?.text || element.name.text, importedPath })
  }
  const cache = new Map()
  return expression => {
    if (cache.has(expression)) return cache.get(expression)
    const match = expression.match(/^([A-Za-z_$][\w$]*)([.\[].*)?$/)
    const local = match?.[1]
    const binding = local && imports.get(local)
    if (!binding) return []
    const importedExpression = binding.imported + (match?.[2] || '')
    const importedSource = readFileSync(binding.importedPath, 'utf8')
    const probe = importedSource + '\nfunction __actionCoverageProbe() { return { moveId: ' + importedExpression + ' } }'
    const result = extractLocalMoveEvidence(probe, '__actionCoverageProbe').moveIds
    cache.set(expression, result)
    return result
  }
}

function moduleEntries(matrix) {
  return matrix.agents.flatMap(agent => agent.actions
    .filter(action => action.key === 'module-direct')
    .map(action => ({ agentId: agent.agentId, name: agent.name, producer: agent.producer, verification: agent.verification })))
}

export function analyzeActionCoverage({ root, parserLevel = 0 } = {}) {
  if (!Number.isInteger(parserLevel) || parserLevel < 0 || parserLevel >= PARSER_LEVELS.length) throw new Error('invalid parser level: ' + parserLevel)
  const matrixText = readFileSync(path.join(root, '.claude/action-coverage-matrix.json'), 'utf8')
  const matrix = JSON.parse(matrixText)
  const entries = moduleEntries(matrix).map(entry => {
    const ref = parseProducerReference(entry.producer)
    const sourcePath = path.join(root, 'src/mechanics/agents', ref.file)
    let evidence = { found: false, moveIds: [], unresolvedExpressions: ['baseline-not-run'], directMoveProperties: 0 }
    if (parserLevel >= 1) {
      const source = readFileSync(sourcePath, 'utf8')
      evidence = extractLocalMoveEvidence(source, ref.symbol, parserLevel >= 2 ? { followLocalHelpers: true, resolveExternal: createExternalResolver(sourcePath, source) } : {})
    }
    const resolved = evidence.found && evidence.directMoveProperties > 0 && evidence.moveIds.length > 0 && evidence.unresolvedExpressions.length === 0
    return { agentId: entry.agentId, name: entry.name, verification: entry.verification, producer: entry.producer, sourcePath, symbol: ref.symbol, ...evidence, resolution: resolved ? 'resolved-static-rows' : 'unresolved', parserClass: PARSER_LEVELS[parserLevel] }
  })
  const unknown = entries.filter(row => row.resolution !== 'resolved-static-rows').length
  return { parserLevel, parserClass: PARSER_LEVELS[parserLevel], sourceMatrixSha256: createHash('sha256').update(matrixText).digest('hex'), baselineUnknown: entries.length, unknown, resolved: entries.length - unknown, entries }
}

export function parseArgs(argv) {
  const options = { parserLevel: 0, jsonPath: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--level') options.parserLevel = Number(argv[++i])
    else if (arg === '--json') options.jsonPath = argv[++i]
    else throw new Error('unknown argument: ' + arg)
  }
  if (!Number.isInteger(options.parserLevel)) throw new Error('--level requires an integer')
  return options
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const options = parseArgs(process.argv.slice(2))
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const result = analyzeActionCoverage({ root, parserLevel: options.parserLevel })
  const text = JSON.stringify(result, null, 2) + '\n'
  if (options.jsonPath) writeFileSync(options.jsonPath, text)
  console.log(JSON.stringify({ parserClass: result.parserClass, baselineUnknown: result.baselineUnknown, resolved: result.resolved, unknown: result.unknown }))
}
