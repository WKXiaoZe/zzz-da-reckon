#!/usr/bin/env node
/**
 * 从 gachabase 的 SSR 引用表同步一名代理人的圆形头像。
 *
 * 用法：node scripts/sync-agent-image.mjs <agentId> <slug>
 * 例：node scripts/sync-agent-image.mjs 1491 qianxia
 *
 * 产物：
 * - public/assets/agents/<agentId>.png（本地优先，页面零跨站请求）
 * - catalog.agents[agentId].images = { icon: 本地路径, source: CDN 直图 }
 *
 * 只改目标代理人的 images；catalog 必须已是紧凑格式，避免整份 JSON 格式化漂移。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [agentId, slug] = process.argv.slice(2)
if (!/^\d{4}$/.test(agentId || '') || !/^[a-z0-9-]+$/.test(slug || '')) {
  console.error('用法: node scripts/sync-agent-image.mjs <agentId> <slug>')
  process.exit(1)
}

const pageUrl = `https://zzz.gachabase.net/agents/${agentId}/${slug}/beta?lang=chs`
const html = execFileSync('curl', ['-fsSL', '--max-time', '60', pageUrl], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
const hash = html.match(/circle_icon_path_hash:"(\d+)"/)?.[1]
if (!hash) throw new Error(`页面缺少 circle_icon_path_hash：${pageUrl}`)

const assetPattern = new RegExp(
  `"${hash}":\\{id:"${hash}",name:"([^"]+)",url:"([^"]+)",file_size:(\\d+),width:(\\d+),height:(\\d+)\\}`,
)
const match = html.match(assetPattern)
if (!match) throw new Error(`refs.assets 缺少圆形头像 ${hash}`)
const [, assetName, assetUrl, fileSizeText, widthText, heightText] = match
if (!assetName.startsWith('IconRoleCircle')) {
  throw new Error(`头像资源名异常：${assetName}`)
}
if (assetName !== `IconRoleCircle${agentId}`) {
  throw new Error(`头像资源名与角色 id 不符：${assetName} ≠ IconRoleCircle${agentId}`)
}
// ⚠ 占位页防线（2026-11-29 事故）：新角色在 gachabase 上未建真 slug 时，页面是
// /agents/<id>/<id>/beta（数字 slug），circle_icon 会**回落到上一个角色的图**，而资源名仍写成
// IconRoleCircle<id> ⇒ 抓下来是一张「别人的头像」，且看起来完全正常（1671 拿到的是知更鸟 1661 的图，
// 两文件逐字节相同）。所以：数字 slug 一律拒绝，等正式 slug 出现再跑。
if (slug === agentId) {
  throw new Error(`${agentId} 在 gachabase 上还是占位页（数字 slug ${slug}）⇒ 拒绝抓图：` +
    '该页的圆形头像会回落到别的角色。等正式 slug 出现后重跑；若确需先占位，请人工提供图并写进 catalog images。')
}
if (!/^https:\/\/cdn\.gachabase\.net\/zzz\/assets\/[a-f0-9]+\.png$/.test(assetUrl)) {
  throw new Error(`头像 CDN 地址异常：${assetUrl}`)
}

const png = execFileSync('curl', ['-fsSL', '--max-time', '60', assetUrl], {
  maxBuffer: 8 * 1024 * 1024,
})
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
if (png.length < 8 || !png.subarray(0, 8).equals(pngSignature)) {
  throw new Error('下载结果不是 PNG')
}
if (png.length !== Number(fileSizeText)) {
  throw new Error(`头像字节数不符：页面 ${fileSizeText}，下载 ${png.length}`)
}

const assetDir = resolve(root, 'public', 'assets', 'agents')
const assetPath = resolve(assetDir, `${agentId}.png`)
if (!assetPath.startsWith(assetDir + sep)) throw new Error(`非法头像输出路径：${assetPath}`)
mkdirSync(assetDir, { recursive: true })
writeFileSync(assetPath, png)

const catalogPath = resolve(root, 'public', 'static', 'catalog.json')
const before = readFileSync(catalogPath, 'utf8')
const newline = before.endsWith('\n') ? '\n' : ''
const catalog = JSON.parse(before)
if (before !== JSON.stringify(catalog) + newline) {
  throw new Error('catalog.json 不是紧凑格式；请先走仓库的静态产物瘦身流程')
}
const agent = catalog.agents.find(a => String(a.id) === agentId)
if (!agent) throw new Error(`catalog 缺少代理人 ${agentId}`)
const icon = `/assets/agents/${agentId}.png`
agent.images = { ...(agent.images || {}), icon, source: assetUrl }
writeFileSync(catalogPath, JSON.stringify(catalog) + newline)

console.log(JSON.stringify({
  agentId,
  assetName,
  width: Number(widthText),
  height: Number(heightText),
  bytes: png.length,
  icon,
  source: assetUrl,
}, null, 2))