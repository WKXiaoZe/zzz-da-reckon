#!/usr/bin/env node
/**
 * 抓取 base（gachabase）beta 音擎最新构建的原文与构建证据。
 *
 * 用法：node scripts/fetch-gachabase-wengine.mjs <id> [slug] [lang]
 * 默认 slug=id、lang=chs；输出 data/raw/gachabase/wengine-<id>-<lang>.json。
 * 不写 catalog；catalog 仍由 import-nanoka-wengine.mjs --base 重跑生成。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import ts from 'typescript'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [id, slug = id, lang = 'chs'] = process.argv.slice(2)
if (!id || !/^\d+$/.test(id)) {
  console.error('用法：node scripts/fetch-gachabase-wengine.mjs <id> [slug] [lang]')
  process.exit(1)
}
const url = 'https://zzz.gachabase.net/w-engines/' + id + '/' + slug + '/beta?lang=' + lang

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
  if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + u)
  return r.text()
})
const revisions = html.match(/revisions:\{latest:\{branch:"beta",version:"([^"]+)",design_revision:(\d+),resource_revision:(\d+)/)
if (!revisions) throw new Error('页面缺少 beta revisions.latest，拒绝冒充最新构建：' + url)
const build = { version: revisions[1], designRevision: Number(revisions[2]), resourceRevision: Number(revisions[3]) }

function decode(n) {
  if (ts.isObjectLiteralExpression(n)) {
    return Object.fromEntries(n.properties.map(p => [p.name?.text ?? p.name?.getText(), decode(p.initializer)]))
  }
  if (ts.isArrayLiteralExpression(n)) return n.elements.map(decode)
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text
  if (ts.isNumericLiteral(n)) return Number(n.text)
  if (n.kind === ts.SyntaxKind.NullKeyword) return null
  if (n.kind === ts.SyntaxKind.TrueKeyword) return true
  if (n.kind === ts.SyntaxKind.FalseKeyword) return false
  if (ts.isPrefixUnaryExpression(n)) return -decode(n.operand)
  if (ts.isVoidExpression(n)) return undefined
  throw new Error('DTO 表达式超出当前解码范围：' + n.getText().slice(0, 120))
}

function extractDto(source) {
  const marker = 'dto:{id:' + id
  const start = source.lastIndexOf(marker)
  if (start < 0) throw new Error('页面缺少 dto:' + id + '（slug 可能已变更）：' + url)
  const scriptEnd = source.indexOf('</script>', start)
  const src = source.slice(start + 'dto:'.length, scriptEnd < 0 ? undefined : scriptEnd)
  const file = ts.createSourceFile('dto.js', 'const x=' + src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const init = file.statements[0]?.declarationList?.declarations?.[0]?.initializer
  if (!init) throw new Error('DTO 解析失败：' + url)
  return decode(init)
}

const dto = extractDto(html)
if (String(dto.id) !== id) throw new Error('DTO id 不匹配：' + id)
const trimmed = {
  id: dto.id,
  slug: dto.slug,
  first_seen: dto.first_seen,
  last_updated: dto.last_updated,
  name: dto.name,
  rarity_id: dto.rarity_id,
  specialty_id: dto.specialty_id,
  signature_agent_id: dto.signature_agent_id,
  short_flavor_text: dto.short_flavor_text,
  long_flavor_text: dto.long_flavor_text,
  base_stat: dto.base_stat,
  advanced_stat: dto.advanced_stat,
  effects: dto.effects,
  modifications: dto.modifications,
}
const out = resolve(root, 'data/raw/gachabase/wengine-' + id + '-' + lang + '.json')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, JSON.stringify({ source: url, fetchedAt: new Date().toISOString(), build, dto: trimmed }, null, 2) + '\n')
console.log('OK ' + id + ' ' + build.version + '+' + build.designRevision + ' / R' + build.resourceRevision + '，effects=' + (dto.effects?.length ?? 0) + ' → ' + out)
