#!/usr/bin/env node
/**
 * 抓取 gachabase 敌人相邻构建 diff，保留 DTO 与全部 enemy_variants 原文。
 *
 * 用法：node scripts/fetch-gachabase-enemy-diff.mjs <id> <category> <slug> <prev> <cur> [lang]
 * 例：node scripts/fetch-gachabase-enemy-diff.mjs 40012 notorious-boss etheric-other-truvia \
 *   beta_3.5.1_21067791 beta_3.5.1_21079778 chs
 *
 * 只写 data/raw/gachabase/，不直接改 boss-presets.json；variant 与期数的映射必须另证。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [id, category, slug, prev, cur, lang = 'chs'] = process.argv.slice(2)
if (!/^\d+$/.test(id ?? '') || !/^[a-z-]+$/.test(category ?? '') || !/^[a-z0-9-]+$/.test(slug ?? '')
  || !/^beta_\d+\.\d+\.\d+_\d+$/.test(prev ?? '') || !/^beta_\d+\.\d+\.\d+_\d+$/.test(cur ?? '')) {
  console.error('用法：node scripts/fetch-gachabase-enemy-diff.mjs <id> <category> <slug> <prev> <cur> [lang]')
  process.exit(1)
}
const url = 'https://zzz.gachabase.net/diff/enemies/' + category + '/' + id + '/' + slug
  + '?prev=' + prev + '&cur=' + cur + '&lang=' + lang

function loadHtml(u) {
  try {
    const raw = execFileSync('curl', ['-sS', '-L', '--max-time', '60', u], {
      encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    })
    if (raw) return raw
  } catch { /* node fetch 退路 */ }
  return null
}
const html = loadHtml(url) ?? await fetch(url).then(r => {
  if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + url)
  return r.text()
})

function decode(n) {
  if (ts.isObjectLiteralExpression(n)) {
    return Object.fromEntries(n.properties.map(p => [
      p.name?.text ?? p.name?.getText(),
      ts.isShorthandPropertyAssignment(p) ? undefined : decode(p.initializer),
    ]))
  }
  if (ts.isArrayLiteralExpression(n)) return n.elements.map(decode)
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text
  if (ts.isNumericLiteral(n)) return Number(n.text)
  if (n.kind === ts.SyntaxKind.NullKeyword) return null
  if (n.kind === ts.SyntaxKind.TrueKeyword) return true
  if (n.kind === ts.SyntaxKind.FalseKeyword) return false
  if (ts.isPrefixUnaryExpression(n)) return -decode(n.operand)
  // SSR 可引用本对象外的色板等变量（如 colors:a）；这些标识符不属于保存的数值证据。
  if (ts.isVoidExpression(n) || ts.isIdentifier(n)) return undefined
  throw new Error('SSR 表达式超出解码范围：' + n.getText().slice(0, 120))
}
function extractObject(source, start) {
  const scriptEnd = source.indexOf('</script>', start)
  const src = source.slice(start, scriptEnd < 0 ? undefined : scriptEnd)
  const file = ts.createSourceFile('enemy.js', 'const x=' + src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const init = file.statements[0]?.declarationList?.declarations?.[0]?.initializer
  if (!init) throw new Error('SSR 对象解析失败：' + url)
  return decode(init)
}
function extractPacket(kind) {
  const marker = kind + ':{'
  const start = html.lastIndexOf(marker)
  if (start < 0) throw new Error('页面缺少 ' + kind + '：' + url)
  const packet = extractObject(html, start + kind.length + 1)
  if (String(packet.dto?.id) !== id || !packet.refs?.enemy_variants) {
    throw new Error(kind + ' DTO/enemy_variants 不完整：' + url)
  }
  return { dto: packet.dto, enemyVariants: packet.refs.enemy_variants }
}
const previous = extractPacket('source')
const current = extractPacket('target')
const previousRevision = Number(prev.match(/_(\d+)$/)?.[1])
const currentRevision = Number(cur.match(/_(\d+)$/)?.[1])
if (previous.dto.last_updated?.design_revision !== previousRevision
  || current.dto.last_updated?.design_revision !== currentRevision) {
  throw new Error('source/target 实际构建与请求不符：'
    + JSON.stringify([previous.dto.last_updated, current.dto.last_updated]))
}
const out = resolve(root, 'data/raw/gachabase/enemy-' + id + '-' + previousRevision + '-' + currentRevision + '-' + lang + '.json')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, JSON.stringify({
  source: url,
  fetchedAt: new Date().toISOString(),
  previous: previous.dto.last_updated,
  current: current.dto.last_updated,
  dto: { previous: previous.dto, current: current.dto },
  enemyVariants: { previous: previous.enemyVariants, current: current.enemyVariants },
}, null, 2) + '\n')
console.log('OK ' + id + ' ' + previousRevision + '→' + currentRevision
  + '，variants=' + Object.keys(current.enemyVariants).length + ' → ' + out)
