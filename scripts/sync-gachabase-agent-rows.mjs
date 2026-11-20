#!/usr/bin/env node
/* 【base（gachabase）增量写回】按 base 缓存刷新**已录入角色**的招式数值行与动作时间。
 *
 * 为什么需要它：测试服批次（如 3.4.5 / Rev.20691792）只存在于 base，nanoka live 仍是 3.4.4。
 * `sync-nanoka-agent-rows.mjs` 只认 nanoka 全量包，无法表达「只在测试服出现的一版数值」，
 * 于是录 3.4.5 会出现「代码改了、倍率表还是 3.4.4」的混血。本脚本是它的 base 对应物。
 *
 * 口径（与 fetch-gachabase-agent.mjs 头注释、nanoka-move-rows 一致，单一事实源）：
 *   damage / daze = (base + step×11) / 100        （Lv12）
 *   anomaly / ether_purify / gash_buildup = base / 100
 *   energy / decibel / sharpness / adrenaline = base / 10000
 *   actionTime    = 同一份 ether_purify 经 nanoka-move-rows#actionTime（类型加成折减同口径）
 *
 * 刻意不做：不新增 catalog 没有的招式 id（无名字/分类依据）、不改招式名、不动 level60 与 attack_data。
 *
 * 用法：node scripts/sync-gachabase-agent-rows.mjs <agentId>... [--write]
 */
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeJsonCompact } from './lib/jsonio.mjs'
import { actionTime } from './lib/nanoka-move-rows.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const write = args.includes('--write')
const ids = args.filter(a => !a.startsWith('--'))
if (!ids.length) {
  console.error('用法: node scripts/sync-gachabase-agent-rows.mjs <agentId>... [--write]')
  process.exit(1)
}

/** 字段 → catalog 行；anchor 决定新增行的插入锚点（跟在同族行后，避免行序抖动）。 */
const FIELD_ROWS = [
  { field: 'damage_multiplier_base', step: 'damage_multiplier_step', rowId: 'damage', scaled: true, div: 100 },
  { field: 'daze_multiplier_base', step: 'daze_multiplier_step', rowId: 'daze', scaled: true, div: 100 },
  { field: 'anomaly_buildup', rowId: 'anomaly_buildup', div: 100, anchor: 'daze' },
  { field: 'ether_purify', rowId: 'ether_purify', div: 100, anchor: 'anomaly_buildup' },
  { field: 'gash_buildup', rowId: 'gash_buildup', div: 100, anchor: 'anomaly_buildup' },
  { field: 'energy_gain_base', rowId: 'energy_recovery', div: 10000, anchor: 'daze' },
  { field: 'individual_decibel_gain_base', rowId: 'decibel_recovery', div: 10000, anchor: 'daze' },
  { field: 'sharpness_gain_base', rowId: 'sharpness_gain', div: 10000, anchor: 'ether_purify' },
  { field: 'adrenaline_base', rowId: 'flash_energy_recovery', div: 10000, anchor: 'ether_purify' },
]
const NEW_ROW_META = {
  gash_buildup: { kind: 'gash', label: { zhCN: '残痕积累', en: 'Gash Buildup' } },
  sharpness_gain: { kind: 'sharpness', label: { zhCN: '锐能回复', en: 'Sharpness Gain' } },
  flash_energy_recovery: { kind: 'flashEnergy', label: { zhCN: '闪能回复', en: 'Adrenaline (Flash Energy)' } },
}
const round4 = v => Math.round(v * 10000) / 10000

const catalogPath = resolve(root, 'public/static/catalog.json')
const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'))
let totalChanged = 0
let totalAdded = 0

for (const agentId of ids) {
  const gbPath = resolve(root, 'data', 'raw', 'gachabase', agentId + '.json')
  const gb = JSON.parse(readFileSync(gbPath, 'utf8'))
  const skills = (catalog.agentSkills ?? []).find(s => String(s.agentId) === agentId)
  if (!skills) throw new Error('catalog 无 agentSkills[' + agentId + ']')
  const moves = new Map()
  for (const cat of skills.categories) for (const m of cat.moves) moves.set(String(m.id), m)

  let changed = 0
  let added = 0
  const unknown = []
  for (const src of gb.skill_data) {
    const move = moves.get(String(src.id))
    if (!move) { unknown.push(src.id); continue }
    move.rows = move.rows ?? []
    for (const spec of FIELD_ROWS) {
      const base = src[spec.field]
      if (typeof base !== 'number') continue
      const raw = spec.scaled ? base + 11 * (src[spec.step] ?? 0) : base
      const want = round4(raw / spec.div)
      const row = move.rows.find(r => r.id === spec.rowId)
      if (!row) {
        if (want === 0) continue
        const meta = NEW_ROW_META[spec.rowId]
        if (!meta) throw new Error('意外缺行 ' + move.id + ' ' + spec.rowId)
        const entry = { id: spec.rowId, ...meta, values: [want] }
        const anchorIdx = move.rows.findIndex(r => r.id === spec.anchor)
        if (anchorIdx >= 0) move.rows.splice(anchorIdx + 1, 0, entry)
        else move.rows.push(entry)
        added++
        continue
      }
      const prev = row.values?.[0]
      if (prev === want) continue
      row.values = [want]
      changed++
    }
    // 动作时间随秽盾同步（ether_purify 是唯一来源）
    if (typeof src.ether_purify === 'number') {
      const next = actionTime(src.ether_purify, move.name?.zhCN ?? '', String(move.id))
      if (Math.abs((move.actionTime ?? 0) - next) > 0.0005) {
        move.actionTime = next
        changed++
      }
    }
  }
  totalChanged += changed
  totalAdded += added
  console.log(agentId + ': 刷值 ' + changed + ' 处 · 新增行 ' + added + ' 条（base 缓存 ' + gb.source + '）')
  if (unknown.length) console.log('  未入 catalog 的 base 行（不新增）：' + unknown.join(', '))
}

if (write) {
  writeJsonCompact(catalogPath, catalog)
  console.log('已写入 ' + catalogPath + '（紧凑格式；跑 npm run validate:data 验收）')
} else {
  console.log('（dry-run；共 ' + totalChanged + ' 处刷值 / ' + totalAdded + ' 条新增行，加 --write 落盘）')
}
