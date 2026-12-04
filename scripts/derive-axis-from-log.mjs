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
 *   - hit / cast / 倍率行调用是三个不同单位：本工具输出 hitCount 与 rowCalls，不把 hit 当次数。
 *     数字 skill_id 的正伤行按 hit_split 折算完整伤害倍率行（rowCalls = Σhit_split）；
 *     countFrac = 窗内 rowCalls / 全场 rowCalls，由消费方乘引擎池 count 得轴块 count。
 *     cast 只服务施放成本/时间账，不从伤害 hit 强行折算；缺 hit_split 直接拒绝，禁止回落 hit 计数。
 *
 * 用法：
 *   node scripts/derive-axis-from-log.mjs '2026-11-28/Battle 43'
 *   node scripts/derive-axis-from-log.mjs '2026-11-28/Battle 43' --json
 */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { slotMapOf } from './extract-battle-fixture.mjs'
import { getCinemaSkillLevelBonus, getSkillLevelCoef } from '../src/core/skillLevel.ts'

const ROOT = process.env.COMBAT_LOG_ROOT || '/mnt/f/3.2/Combat Logs'
const STUN_GAP = 10
const CALCULATOR_MOVE_ALIASES = {
  '1371': {
    '1371027': { moveId: '1371_fufa_po', damageMvPctPerRowCall: 1200 },
  },
}

// @fact reconcile:仪玄C2/1371027 口径: 仅1371名下的原始派生行映射到既有合成机制1371_fufa_po，每个完整rowCall为1200%；原始moveId保留作溯源，不得全局套同数字id | 据 逆向x21五组派生链与逐击证据@2026-12-02 | 验 src/scripts/__tests__/deriveAxisFromLog.test.ts | 锚 scripts/derive-axis-from-log.mjs#calculatorMoveAlias | 信 高 | ⟳复核: 新日志版本或 descriptor/派生链变化时重查1371027归属及1200%总量 | 到期 2027-01-31
export function calculatorMoveAlias(agentId, moveId) {
  return CALCULATOR_MOVE_ALIASES[String(agentId)]?.[String(moveId)] ?? null
}

function decode(T) {
  const col = {}
  T.columns.forEach((c, i) => (col[c] = i))
  const val = T.values || {}
  const get = (r, c) => (val[c] ? val[c][r[col[c]]] : r[col[c]])
  return { col, get, rows: T.rows }
}

let cachedDamageRows = null
/** catalog 是倍率唯一事实源：hit_split 只有经 damage_mv_pct 对回倍率行后才可用。 */
function damageRowsByMove() {
  if (cachedDamageRows) return cachedDamageRows
  const catalog = JSON.parse(readFileSync(new URL('../public/static/catalog.json', import.meta.url), 'utf8'))
  const out = new Map()
  for (const agent of catalog.agentSkills ?? []) {
    for (const category of agent.categories ?? []) {
      for (const move of category.moves ?? []) {
        const values = (move.rows ?? [])
          .filter(row => row.kind === 'damageMultiplier')
          .flatMap(row => row.values ?? [])
          .map(Number)
          .filter(value => Number.isFinite(value) && value > 0)
        if (values.length) out.set(String(move.id), values)
      }
    }
  }
  cachedDamageRows = out
  return out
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
  const sidecar = JSON.parse(readFileSync(sidePath, 'utf8'))
  const cd = sidecar.countdown_s
  if (cd.length !== j.hits.rows.length) throw new Error('sidecar len != hits len')
  const clockMode = sidecar?.clock ?? j?.clock?.mode ?? null
  if (clockMode === 'wall') throw new Error('clock=wall: countdown sidecar is not a countdown clock; refusing time normalization')

  // startingStats 给槽位，build 给代理人身份；交集可避免把邦布数字 skill_id 当角色 moveId。
  // 没有 build 时不猜哪些 startingStats 是代理人，因此不会生成角色轴。
  const buildMembers = new Set()
  const buildAgentByMember = new Map()
  const buildCinemaByMember = new Map()
  if (j.build?.columns) {
    const B = decode(j.build)
    for (const row of B.rows) {
      const member = String(B.get(row, 'member') ?? '').trim().toLowerCase()
      buildMembers.add(member)
      buildAgentByMember.set(member, String(B.get(row, 'agent_id') ?? ''))
      const rawCinema = B.get(row, 'cinema_level')
      const cinema = Number(rawCinema)
      buildCinemaByMember.set(member, rawCinema === null || rawCinema === undefined || rawCinema === '' || !Number.isFinite(cinema) ? null : cinema)
    }
  }
  const slots = slotMapOf(j)
  const normalizedSlots = new Map()
  const agentIdBySlot = new Map()
  const cinemaBySlot = new Map()
  const slotOf = {}
  for (const [name, slot] of slots) {
    const key = name.trim().toLowerCase()
    if (!buildMembers.has(key)) continue
    normalizedSlots.set(key, slot)
    agentIdBySlot.set(slot, buildAgentByMember.get(key))
    cinemaBySlot.set(slot, buildCinemaByMember.get(key) ?? null)
    slotOf[name] = slot
  }

  const H = decode(j.hits)
  const rows = []
  for (let i = 0; i < H.rows.length; i++) {
    const r = H.rows[i]
    const dmg = H.get(r, 'damage') || 0
    if (dmg <= 0) continue
    const sm = H.get(r, 'stun_multiplier')
    const skillId = String(H.get(r, 'skill_id') || '')
    const directMove = /^[0-9]{7}$/.test(skillId)
    const hitSplit = Number(H.get(r, 'hit_split'))
    const damageMv = Number(H.get(r, 'damage_mv_pct'))
    if (directMove && (!(hitSplit > 0) || !(damageMv > 0))) {
      throw new Error(`positive-damage direct hit without hit_split/damage_mv_pct: ${skillId} row ${i}; refusing to treat hits as multiplier-row calls`)
    }
    rows.push({
      t: Number(cd[i]),
      attacker: String(H.get(r, 'attacker') || ''),
      skillId,
      rowCall: directMove ? hitSplit : 0,
      damageMv: directMove ? damageMv : 0,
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
    const attackerSlot = slotOf[r.attacker] ?? normalizedSlots.get(r.attacker.trim().toLowerCase())
    if (attackerSlot === undefined) continue
    if (!/^[0-9]{7}$/.test(r.skillId)) continue
    const alias = calculatorMoveAlias(agentIdBySlot.get(attackerSlot), r.skillId)
    const moveKey = alias?.moveId ?? r.skillId
    let o = per.get(moveKey)
    if (!o) {
      o = { slot: attackerSlot, cinemaLevel: cinemaBySlot.get(attackerSlot) ?? null, hits: 0, rowCalls: 0, mvSum: 0, perWindow: windows.map(() => []), alias }
      if (alias) o.sourceMoveIds = [r.skillId]
      per.set(moveKey, o)
    }
    o.hits++
    o.rowCalls += r.rowCall
    o.mvSum += r.damageMv
    for (let w = 0; w < windows.length; w++) {
      if (r.t >= windows[w].start && r.t <= windows[w].end) { o.perWindow[w].push({ t: r.t, rowCall: r.rowCall }); break }
    }
  }

  // 身份校验：damage_mv_pct / hit_split 必须能落回 catalog 的某个伤害倍率值。
  // 失败通常意味着技能等级/形态映射错、日志字段缺失或把多行倍率误并成一行；此时不许静默按 hit 计数。
  const catalogRows = damageRowsByMove()
  for (const [moveId, o] of per) {
    if (!(o.rowCalls > 0)) throw new Error(`${moveId}: only hit_split=0 supplemental damage; no base multiplier-row calls`)
    const observedImplied = o.mvSum / o.rowCalls
    // @fact reconcile:日志damage_mv/C3-C5 口径: damage_mv_pct含当局技能等级；build.cinema_level可观测时先除getSkillLevelCoef再匹配Lv12 catalog，缺命座只许直接匹配、不得猜C0 | 据 Battle3/1651010=238.3752与Battle38/1541017=1964.8002均≈Lv12×26/22@2026-12-03 | 验 src/scripts/__tests__/deriveAxisFromLog.test.ts | 锚 scripts/derive-axis-from-log.mjs#deriveAxis + src/core/skillLevel.ts#getCinemaSkillLevelBonus | 信 高
    const skillBonus = o.cinemaLevel === null ? null : getCinemaSkillLevelBonus(o.cinemaLevel)
    const skillDamageCoef = skillBonus === null ? 1 : getSkillLevelCoef(skillBonus).damageCoef
    const implied = observedImplied / skillDamageCoef
    if (o.alias) {
      if (Math.abs(observedImplied - o.alias.damageMvPctPerRowCall) > 1e-6) {
        throw new Error(`${moveId}: alias damage_mv_pct/rowCall=${observedImplied.toFixed(4)} != ${o.alias.damageMvPctPerRowCall}`)
      }
      if (Math.abs(o.rowCalls - Math.round(o.rowCalls)) > 1e-6) {
        throw new Error(`${moveId}: incomplete alias rowCalls=${o.rowCalls.toFixed(6)}; refusing to round residual damage into a full rowCall`)
      }
      continue
    }
    const candidates = catalogRows.get(moveId) ?? []
    const matched = candidates.find(value => Math.abs(value - implied) / implied <= 0.002)
    if (!matched) {
      throw new Error(`${moveId}: damage_mv_pct/hit_split=${observedImplied.toFixed(4)} / skillCoef=${skillDamageCoef.toFixed(6)} => ${implied.toFixed(4)} does not match catalog [${candidates.join(', ')}]`)
    }
    o.catalogDamageMultiplier = matched
  }

  const axes = windows.map((win, w) => {
    const actions = []
    for (const [moveId, o] of per) {
      const hits = o.perWindow[w]
      if (hits.length === 0) continue
      // @fact reconcile:日志/倍率行调用 口径: 数字 skill_id 的正伤 hit 按 hit_split 折算完整伤害倍率行；rowCalls=Σhit_split、countFrac=窗内rowCalls/全场rowCalls，hit/cast 不得代替；持续 tick 每行 hit_split=1 自然每跳一次调用，普通多段允许 rowCalls 为非整数（未兑现的倍率不补满）；缺 split 直接拒绝 | 据 用户@2026-11-29「hit 和次数必须区分」+ B43 实测@2026-11-29（31 个 skill 的 damage_mv_pct/hit_split 与 catalog 倍率一致） | 验 src/scripts/__tests__/deriveAxisFromLog.test.ts | 锚 scripts/derive-axis-from-log.mjs#deriveAxis | 信 高
      // ⟳复核: 若 logger 改 hit_split 语义、出现多伤害倍率行映射或新场次校验失败，先重验反解式再扩白名单；禁止回落 hit 计数 | 到期 2027-06-30
      const rowCalls = hits.reduce((sum, hit) => sum + hit.rowCall, 0)
      const times = hits.map(hit => hit.t)
      actions.push({
        slot: o.slot,
        moveId,
        ...(o.sourceMoveIds ? { sourceMoveIds: [...o.sourceMoveIds] } : {}),
        hitCount: hits.length,
        rowCalls: Math.round(rowCalls * 1000) / 1000,
        countFrac: Math.round((rowCalls / o.rowCalls) * 1000) / 1000,
        startTime: Math.round(Math.max(0, Math.min.apply(null, times) - win.start) * 100) / 100,
      })
    }
    actions.sort((a, b) => a.startTime - b.startTime)
    return { name: 'window' + (w + 1), actions }
  })

  return {
    battle: dir.replace(ROOT + '/', ''),
    windows: windows.map(w => ({ start: +w.start.toFixed(2), end: +w.end.toFixed(2), len: +(w.end - w.start).toFixed(2) })),
    moves: [...per.entries()].map(([moveId, o]) => ({
      slot: o.slot,
      moveId,
      ...(o.sourceMoveIds ? { sourceMoveIds: [...o.sourceMoveIds] } : {}),
      hitCount: o.hits,
      rowCalls: Math.round(o.rowCalls * 1000) / 1000,
      catalogDamageMultiplier: o.catalogDamageMultiplier,
    })),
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
    for (const a of ax.actions) console.log('  slot' + a.slot + ' ' + a.moveId + '  hitCount=' + a.hitCount + ' rowCalls=' + a.rowCalls + ' countFrac=' + a.countFrac + '  @' + a.startTime + 's')
  }
}

if (process.argv[1] && process.argv[1].endsWith('derive-axis-from-log.mjs')) main()
