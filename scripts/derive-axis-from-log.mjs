#!/usr/bin/env node
/**
 * 虚实对账 · 从实战日志推导失衡轴（可复用的推轴器）
 *
 * 为什么要有它：每轮虚实对账都要在 .zc/perf/*.cjs 里重写一遍「读 combat-log → 找失衡窗 →
 * 按窗聚合招式 → 拼成轴 JSON」，下次又得重来。这份是固定工具。
 *
 * 口径（全部来自 docs/COMBAT_RECONCILE.md，改这里必须同步那份文档）：
 *   - 时钟：只认侧车 combat-log-countdown-per-hit.json（§2.3 ①）。无侧车的场直接拒绝——
 *     墙钟活跃轴口径已作废，拿它推出来的轴时刻会整体偏。
 *   - 失衡窗：hits.stun_multiplier 非空（游戏自己的判定），间隙 > 10s 断开（§5）。
 *   - damage = 0 的行先剔掉（§2.2；B43 占 14.7%）。
 *   - count 的单位 = 引擎池单位，不是 cast：轴块 count 必须与全局池同一单位。
 *     所以本工具输出 countFrac（窗内命中占比 0~1），由消费方乘引擎池 count 得轴块 count。
 *
 * 用法：
 *   node scripts/derive-axis-from-log.mjs '2026-11-28/Battle 43'
 *   node scripts/derive-axis-from-log.mjs '2026-11-28/Battle 43' --json
 */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.env.COMBAT_LOG_ROOT || '/mnt/f/3.2/Combat Logs'
const STUN_GAP = 10
const NAME_TO_AGENT = { Phoenix: '1641', Velina: '1561', Remielle: '1581' }

function decode(T) {
  const col = {}
  T.columns.forEach((c, i) => (col[c] = i))
  const val = T.values || {}
  const get = (r, c) => (val[c] ? val[c][r[col[c]]] : r[col[c]])
  return { col, get, rows: T.rows }
}

export function deriveAxis(dir) {
  const logPath = join(dir, 'combat-log.json')
  const sidePath = join(dir, 'combat-log-countdown-per-hit.json')
  if (!existsSync(logPath)) throw new Error('no combat-log.json: ' + dir)
  if (!existsSync(sidePath)) {
    throw new Error('no countdown sidecar: ' + dir + '\n' +
      '  COMBAT_RECONCILE §2.3 ①: clock=wall battles need the sidecar; wall-active-axis is deprecated.')
  }
  const j = JSON.parse(readFileSync(logPath, 'utf8'))
  const cd = JSON.parse(readFileSync(sidePath, 'utf8')).countdown_s
  if (cd.length !== j.hits.rows.length) throw new Error('sidecar len != hits len')

  const idOf = Object.assign({}, NAME_TO_AGENT)
  if (j.build) {
    const B = decode(j.build)
    for (const r of B.rows) idOf[B.get(r, 'member')] = String(B.get(r, 'agent_id'))
  }
  const slotOf = {}
  let n = 0
  for (const name of Object.keys(idOf)) slotOf[name] = n++

  const H = decode(j.hits)
  const rows = []
  for (let i = 0; i < H.rows.length; i++) {
    const r = H.rows[i]
    const dmg = H.get(r, 'damage') || 0
    if (dmg <= 0) continue
    const sm = H.get(r, 'stun_multiplier')
    rows.push({
      t: Number(cd[i]),
      attacker: String(H.get(r, 'attacker') || ''),
      skillId: String(H.get(r, 'skill_id') || ''),
      stunned: sm !== null && sm !== undefined && sm !== '',
    })
  }
  rows.sort((a, b) => a.t - b.t)

  const windows = []
  let cur = null
  for (const r of rows) {
    if (!r.stunned) continue
    if (!cur || r.t - cur.end > STUN_GAP) { cur = { start: r.t, end: r.t }; windows.push(cur) }
    cur.end = r.t
  }

  const per = new Map()
  for (const r of rows) {
    if (!slotOf[r.attacker] && slotOf[r.attacker] !== 0) continue
    if (!/^[0-9]{7}$/.test(r.skillId)) continue
    let o = per.get(r.skillId)
    if (!o) { o = { slot: slotOf[r.attacker], hits: 0, perWindow: windows.map(() => []) }; per.set(r.skillId, o) }
    o.hits++
    for (let w = 0; w < windows.length; w++) {
      if (r.t >= windows[w].start && r.t <= windows[w].end) { o.perWindow[w].push(r.t); break }
    }
  }

  const axes = windows.map((win, w) => {
    const actions = []
    for (const [moveId, o] of per) {
      const times = o.perWindow[w]
      if (times.length === 0) continue
      actions.push({
        slot: o.slot,
        moveId,
        countFrac: Math.round((times.length / o.hits) * 1000) / 1000,
        startTime: Math.round(Math.max(0, Math.min.apply(null, times) - win.start) * 100) / 100,
      })
    }
    actions.sort((a, b) => a.startTime - b.startTime)
    return { name: 'window' + (w + 1), actions }
  })

  return {
    battle: dir.replace(ROOT + '/', ''),
    windows: windows.map(w => ({ start: +w.start.toFixed(2), end: +w.end.toFixed(2), len: +(w.end - w.start).toFixed(2) })),
    axes,
  }
}

function main() {
  const arg = process.argv[2]
  if (!arg || arg === '--help' || arg === '-h') {
    console.log('usage: node scripts/derive-axis-from-log.mjs <日期>/<场次> [--json]')
    process.exit(arg ? 0 : 1)
  }
  const out = deriveAxis(join(ROOT, arg))
  if (process.argv.includes('--json')) { console.log(JSON.stringify(out, null, 1)); return }
  console.log('# ' + out.battle + '  ' + out.windows.length + ' windows')
  for (const w of out.windows) console.log('  ' + w.start + '~' + w.end + ' (' + w.len + 's)')
  for (const ax of out.axes) {
    console.log('\n' + ax.name + '  ' + ax.actions.length + ' blocks')
    for (const a of ax.actions) console.log('  slot' + a.slot + ' ' + a.moveId + '  countFrac=' + a.countFrac + '  @' + a.startTime + 's')
  }
}

if (process.argv[1] && process.argv[1].endsWith('derive-axis-from-log.mjs')) main()
