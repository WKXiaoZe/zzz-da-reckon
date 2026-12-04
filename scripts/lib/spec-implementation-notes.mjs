/** spec「实现位置：」静态证据审计；只证明引用存在，不证明机制语义已实现。 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

const REF_RE = /\b((?:src|scripts)\/[A-Za-z0-9_./-]+\.(?:ts|tsx|vue|mjs|mts))(?:#([A-Za-z_$][\w$]*))?/g

export function implementationRefs(text) {
  const refs = []
  const seen = new Set()
  for (const match of String(text).matchAll(REF_RE)) {
    const key = match[1] + '#' + (match[2] ?? '')
    if (seen.has(key)) continue
    seen.add(key)
    refs.push({ path: match[1], symbol: match[2] })
  }
  return refs
}

function scriptOf(filePath, source) {
  if (!filePath.endsWith('.vue')) return source
  return [...source.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(match => match[1]).join('\n')
}

/** AST 声明判定：import/export/call、注释和字符串提及都不算声明。 */
export function hasDeclaration(source, symbol, filePath = 'audit.ts') {
  const body = scriptOf(filePath, source)
  const kind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const tree = ts.createSourceFile(filePath, body, ts.ScriptTarget.Latest, true, kind)
  const nameOf = name => name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name))
    ? name.text : undefined
  let found = false
  function visit(node) {
    if (found) return
    let named = false
    if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)
      || ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node) || ts.isModuleDeclaration(node)
      || ts.isVariableDeclaration(node) || ts.isMethodDeclaration(node) || ts.isPropertyDeclaration(node)
      || ts.isPropertyAssignment(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)
      || ts.isEnumMember(node)) named = true
    if (named && nameOf(node.name) === symbol) found = true
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return found
}

export const hasSpecImplementationFailures = items => items.some(item =>
  item.status === 'missing-file' || item.status === 'missing-symbol')

export function auditSpecImplementationNotes(root) {
  const dir = join(root, 'src/specs/agents')
  const files = readdirSync(dir).filter(file => file.endsWith('.json')).sort()
  const items = []
  let notes = 0
  function walk(value, specFile, agentId, pointer) {
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, specFile, agentId, pointer + '/' + index))
      return
    }
    if (value && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) walk(item, specFile, agentId, pointer + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1'))
      return
    }
    if (typeof value !== 'string' || !value.includes('实现位置：')) return
    notes++
    const base = { specFile, agentId, jsonPath: pointer, excerpt: value.slice(Math.max(0, value.indexOf('实现位置：')), value.indexOf('实现位置：') + 240) }
    const refs = implementationRefs(value)
    if (!refs.length) {
      items.push({ ...base, status: 'weak', reason: '没有带 src/ 或 scripts/ 前缀的明确源码路径' })
      return
    }
    for (const ref of refs) {
      const absolute = join(root, ref.path)
      const item = { ...base, reference: ref.path + (ref.symbol ? '#' + ref.symbol : '') }
      if (!existsSync(absolute)) {
        items.push({ ...item, status: 'missing-file', reason: '明确引用的文件不存在' })
        continue
      }
      if (!ref.symbol) {
        items.push({ ...item, status: 'resolved-file', reason: '只证明文件存在，不证明机制语义' })
        continue
      }
      const source = readFileSync(absolute, 'utf8')
      items.push(hasDeclaration(source, ref.symbol, ref.path)
        ? { ...item, status: 'resolved-symbol', reason: 'AST 找到声明；不证明该声明消费本条 spec' }
        : { ...item, status: 'missing-symbol', reason: '文件存在，但 AST 无该声明（调用/注释/字符串不算）' })
    }
  }
  for (const file of files) {
    const spec = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    walk(spec, 'src/specs/agents/' + file, String(spec.agentIds?.[0] ?? file.replace(/\.json$/, '')), '')
  }
  const count = status => items.filter(item => item.status === status).length
  const summary = {
    specFiles: files.length, notes, references: items.filter(item => item.reference).length,
    resolved: count('resolved-file') + count('resolved-symbol'), resolvedFiles: count('resolved-file'),
    resolvedSymbols: count('resolved-symbol'), weak: count('weak'),
    missingFile: count('missing-file'), missingSymbol: count('missing-symbol'),
  }
  return { summary, items }
}
