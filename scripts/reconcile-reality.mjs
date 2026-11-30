#!/usr/bin/env node
/**
 * 虚实对账 · 实战侧取数（耀变/失衡/交互/分母三口径 一次性出表）
 *
 * 为什么要有它：每次「我打了一把，你帮我看看」都要重写一遍 combat-log.json 的解析
 * （hits 字典化 / 活跃轴 / cast 聚类 / 豆子账 / 失衡窗）。口径散在 docs/COMBAT_RECONCILE.md
 * 的 §2.2 / §5.2 / §5.4 里，但**取数代码**此前只在 `.zc/perf/*.cjs`（gitignored）⇒ 下次还得重写。
 *
 * 用法：
 *   node scripts/reconcile-reality.mjs '2026-11-28/Battle 43'
 *   node scripts/reconcile-reality.mjs --list                 # 列出所有场次
 *   node scripts/reconcile-reality.mjs --inventory [--json]   # 场次输入体检（配装/时钟/casts/pack）
 *   node scripts/reconcile-reality.mjs '2026-11-28/Battle 43' --json
 *
 * 输出口径（全部来自 docs/COMBAT_RECONCILE.md，改这里必须同步那份文档）：
 *   - 时钟     §2.3 ①：**优先读侧车 `combat-log-countdown-per-hit.json` 的 countdown_s**（clock=wall 的场
 *              必须重建后才能用于任何「覆盖率 / 秒均 / 次数归一」）。无侧车才回落 `time_s` + 冻结段，
 *              并在输出里**显式打警告**（回落口径已作废，见 §2.2 表下「时钟口径」段）。
 *   - 活跃轴   §2.2 规则①（**仅回落分支**）：相邻命中间隔 > 0.8s 视为冻结
 *   - 测量窗口 §2.2 规则②：首个命中的 180s 窗
 *   - 失衡     §5：stun_multiplier 非空（游戏自己的判定），间隙 > 10s 断开
 *   - 豆子     资源通道 CurrentLumenBullet（蕾米埃尔虚曜），一次 cast 扣 3
 *   - 弹刀     §5.2：hits.attack_tags 的 ParryAid_H，Auto 单独计
 *
 * ⚠ 日志根目录可由 `COMBAT_LOG_ROOT` 覆盖（缺省 /mnt/f/3.2/Combat Logs）。
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fixtureFromJson } from './extract-battle-fixture.mjs'

const ROOT = process.env.COMBAT_LOG_ROOT || '/mnt/f/3.2/Combat Logs'
const FREEZE_GAP = 0.8      // §2.2 规则①（仅「无侧车」回落分支使用，已作废口径）
const STUN_GAP = 10         // 失衡窗断开阈值（1.5s 会把窗切碎，见 §5.3 注）
const CAST_GAP = 1.5        // §5.2 支援突击聚类阈值
const VOIDFLARE_PER_ROUND = 3

/** combat-log.json 的字典化表 → 行对象（`values.<列>` 是去重取值表，`rows` 存索引） */
function decodeTable(T) {
  const col = {}
  T.columns.forEach((c, i) => (col[c] = i))
  const val = T.values || {}
  const get = (r, c) => (val[c] ? val[c][r[col[c]]] : r[col[c]])
  return T.rows.map(r => ({ get, row: r, col }))
}
function toRows(T) {
  const col = {}
  T.columns.forEach((c, i) => (col[c] = i))
  const val = T.values || {}
  const get = (r, c) => (val[c] ? val[c][r[col[c]]] : r[col[c]])
  return T.rows.map(r => { const o = { _r: r, _get: get }; return o })
}

/** 通用：把表折成普通对象数组 */
function table(T, fields) {
  const col = {}
  T.columns.forEach((c, i) => (col[c] = i))
  const val = T.values || {}
  const get = (r, c) => (val[c] ? val[c][r[col[c]]] : r[col[c]])
  return T.rows.map(r => {
    const o = {}
    for (const f of fields) o[f] = get(r, f)
    return o
  })
}

/**
 * 侧车时钟（§2.3 ①）：`countdown_s[i]` 对应 `combat-log.json` 的 `hits.rows[i]`，**同序同长**。
 * 返回 null = 本场没有侧车 ⇒ 调用方回落已作废的墙钟活跃轴，并把警告打进结果。
 */
function readCountdownSidecar(dir, expectHits) {
  const path = join(dir, 'combat-log-countdown-per-hit.json')
  if (!existsSync(path)) return null
  let side
  try { side = JSON.parse(readFileSync(path, 'utf8')) } catch { return null }
  const cd = side?.countdown_s
  if (!Array.isArray(cd)) return null
  if (cd.length !== expectHits) {
    return { invalid: `countdown_s 长度 ${cd.length} ≠ hits 行数 ${expectHits}`, scale: side.scale ?? null }
  }
  let inversions = 0
  for (let i = 1; i < cd.length; i++) if (!(Number(cd[i]) >= Number(cd[i - 1]))) inversions++
  return {
    scale: side.scale ?? null,
    anchored: side.anchored ?? null,
    freezeSeconds: side.freezeSeconds ?? null,
    clock: side.clock ?? null,
    countdown: cd.map(Number),
    inversions,
    invalid: inversions > 0 ? `countdown_s 非单调递增（${inversions} 处）` : null,
  }
}

function countdownClockMode(side, j) {
  return side?.clock ?? j?.clock?.mode ?? null
}
function countdownSidecarUsable(side, j) {
  return side !== null && !side.invalid && countdownClockMode(side, j) !== 'wall'
}

export function inspectBattle(dir) {
  const j = JSON.parse(readFileSync(join(dir, 'combat-log.json'), 'utf8'))
  const fixture = fixtureFromJson(j)
  const hitCount = j.hits?.rows?.length ?? 0
  const side = readCountdownSidecar(dir, hitCount)
  const capabilities = j.capability?.entries ?? {}
  return {
    battle: j.battle,
    gameVersion: j.gameVersion,
    hitCount,
    startingMembers: fixture.startingMembers,
    build: {
      state: capabilities.build?.state ?? 'unspecified',
      alignment: fixture.buildAlignment,
      rows: fixture.buildRowCount,
      restoredRows: fixture.team?.length ?? 0,
      discsRows: j.buildDiscs?.rows?.length ?? 0,
      substatRows: j.buildDiscSubs?.rows?.length ?? 0,
      agents: fixture.team?.map(row => ({ slot: row.slot, agentId: row.agentId })) ?? [],
      unmatchedStartingMembers: fixture.unmatchedStartingMembers,
    },
    clock: {
      sidecar: side !== null && !side.invalid,
      mode: countdownClockMode(side, j),
      usableForTime: countdownSidecarUsable(side, j),
      invalid: side?.invalid ?? (side === null ? 'missing' : null),
      inversions: side?.inversions ?? null,
    },
    casts: {
      state: capabilities.casts?.state ?? 'unspecified',
      rows: capabilities.casts?.rows ?? j.casts?.rows?.length ?? 0,
    },
    pack: existsSync(join(dir, 'pack', 'calculator-config.json')),
    caveats: fixture.caveats,
  }
}

export function listBattleInventory() {
  return listBattles().map(id => ({ id, ...inspectBattle(join(ROOT, id)) }))
}

export function analyzeBattle(dir) {
  const j = JSON.parse(readFileSync(join(dir, 'combat-log.json'), 'utf8'))
  const hits = table(j.hits, ['time_s', 'ability', 'skill_id', 'element', 'damage', 'stun_multiplier', 'attack_tags', 'damage_owner', 'damage_mv_pct'])
    .map((r, i) => ({
      i, t: Number(r.time_s), ability: String(r.ability ?? ''), skillId: String(r.skill_id ?? ''),
      element: String(r.element ?? ''), dmg: Number(r.damage) || 0,
      stunned: r.stun_multiplier !== null && r.stun_multiplier !== undefined && Number.isFinite(Number(r.stun_multiplier)),
      tags: String(r.attack_tags ?? ''), owner: String(r.damage_owner ?? ''),
      mvPct: Number(r.damage_mv_pct) || 0,
    }))
    .sort((a, b) => a.t - b.t)

  // ---- 时钟（§2.3 ①）：侧车优先；无侧车才回落（回落口径作废，结果里必带 warn）----
  const side = readCountdownSidecar(dir, hits.length)
  const warnings = []
  const sideUsable = countdownSidecarUsable(side, j)
  let clockSource = sideUsable ? 'countdown-sidecar' : 'wall-fallback'
  if (!sideUsable) {
    if (!side) warnings.push('本场无 combat-log-countdown-per-hit.json ⇒ 回落墙钟活跃轴；该口径已作废，覆盖率/秒均/次数归一不得采用')
    else if (side.invalid) warnings.push(`侧车不可用（${side.invalid}）⇒ 回落墙钟活跃轴；该口径已作废`)
    else warnings.push('侧车 clock=wall ⇒ 不是倒计时；回落墙钟活跃轴仅作对照，覆盖率/秒均/次数归一不得采用')
  }
  // 统一时钟：`clockSec` = 侧车倒计时秒；回落时 = 墙钟 time_s
  for (const h of hits) h.clock = clockSource === 'countdown-sidecar' ? side.countdown[h.i] : h.t

  // ---- 活跃轴（§2.2 规则①；只在回落分支有意义）----
  let active = 0
  const actAt = new Map()
  let prev = hits.length ? hits.t : 0
  for (const h of hits) {
    const dt = h.t - prev
    if (dt > 0 && dt <= FREEZE_GAP) active += dt
    actAt.set(h, active)
    prev = h.t
  }

  // ---- 耀变族（ability = Luminize）----
  const lum = hits.filter(h => /^Luminize/.test(h.ability))
  const castGroups = new Map()
  for (const h of lum) {
    const k = h.clock.toFixed(3)
    if (!castGroups.has(k)) castGroups.set(k, [])
    castGroups.get(k).push(h)
  }
  const casts = [...castGroups.entries()].map(([t, rs]) => ({ t: Number(t), rows: rs, mvPct: Number(rs[0].mvPct) }))
    .sort((a, b) => a.t - b.t)

  // 载体分类：mv 档（>800 终结技 / <500 垂虹）+ 最近一次 carrier hit
  const carrierIds = ['1581015', '1581008', '1581016', '1581007']
  const carriers = hits.filter(h => carrierIds.includes(h.skillId))
  const kinds = { assist: 0, basic: 0, ult: 0, rainbow: 0, unknown: 0 }
  for (const c of casts) {
    if (c.mvPct > 800) { kinds.ult++; continue }
    if (c.mvPct > 0 && c.mvPct < 500) { kinds.rainbow++; continue }
    let best = null
    for (const h of carriers) if (h.clock <= c.t + 0.05 && (best === null || h.clock > best.clock)) best = h
    if (!best || c.t - best.clock > 3.6) { kinds.unknown++; continue }
    if (best.skillId === '1581015') kinds.assist++
    else if (best.skillId === '1581008') kinds.basic++
    else if (best.skillId === '1581016') kinds.ult++
    else kinds.rainbow++
  }

  // ---- 虚曜豆（资源通道）----
  let beans = []
  if (j.resourceEvents) {
    beans = table(j.resourceEvents, ['time_s', 'resource', 'change', 'balance_after'])
      .filter(r => String(r.resource) === 'CurrentLumenBullet')
      .map(r => ({ t: Number(r.time_s), ch: Number(r.change), bal: Number(r.balance_after) }))
  }
  const gain = beans.filter(b => b.ch > 0).reduce((a, b) => a + b.ch, 0)
  const rounds = beans.filter(b => b.ch <= -VOIDFLARE_PER_ROUND + 0.1).length

  // ---- 失衡窗（§5：stun_multiplier 非空；间隙 > 10s 断开；时钟 = 统一时钟）----
  const stunHits = [...hits.filter(h => h.stunned)].sort((a, b) => a.clock - b.clock)
  const windows = []
  let cur = null
  for (const h of stunHits) {
    if (cur === null || h.clock - cur.e > STUN_GAP) { cur = { s: h.clock, e: h.clock }; windows.push(cur) }
    else cur.e = h.clock
  }

  // ---- 交互（§5.2）----
  const parryH = hits.filter(h => h.tags.includes('ParryAid_H'))
  const parryAuto = hits.filter(h => h.tags.includes('ParryAid_Auto'))

  // ---- 伤害与分母三口径 ----
  const lumDmg = lum.reduce((a, h) => a + h.dmg, 0)
  // 首要口径：统一时钟下的「0 → 180 倒计时」窗（侧车场即真实 180s 倒计时窗）。
  // 回落场没有倒计时 ⇒ 用墙钟首击 +180s，并把口径打进口径名里，不假装是倒计时。
  const dmgClock180 = lum.filter(h => h.clock <= 180).reduce((a, h) => a + h.dmg, 0)
  // 活跃轴窗永远按墙钟活跃轴定义（它本来就是「扣冻结后的墙钟」），用于 §5.4 的三口径对照
  const dmgAct180 = lum.filter(h => (actAt.get(h) ?? 0) <= 180).reduce((a, h) => a + h.dmg, 0)
  const norm180 = active > 0 ? lumDmg * 180 / active : 0
  const clockSpan = hits.length ? hits[hits.length - 1].clock : 0

  // ---- 队总与归属 ----
  const byOwner = {}
  let teamTotal = 0
  for (const h of hits) { teamTotal += h.dmg; byOwner[h.owner] = (byOwner[h.owner] || 0) + h.dmg }

  const stunSeconds = windows.reduce((a, w) => a + (w.e - w.s), 0)

  return {
    battle: j.battle, gameVersion: j.gameVersion, wallSeconds: j.durationSeconds,
    hitCount: hits.length, activeSeconds: active,
    /** 时钟来源：`countdown-sidecar`（可用）/ `wall-fallback`（已作废口径，warnings 非空） */
    clockSource, clockSpanSeconds: clockSpan, warnings,
    countdownSidecar: sideUsable
      ? { scale: side.scale, anchored: side.anchored, freezeSeconds: side.freezeSeconds, clock: side.clock, inversions: side.inversions }
      : null,
    luminize: {
      hits: lum.length, casts: casts.length, kinds,
      dmgM: lumDmg / 1e6, perHitK: lum.length ? lumDmg / lum.length / 1e3 : 0,
      byElement: Object.fromEntries(Object.entries(lum.reduce((a, h) => {
        a[h.element] = a[h.element] || { n: 0, d: 0 }; a[h.element].n++; a[h.element].d += h.dmg; return a
      }, {})).map(([k, v]) => [k, { n: v.n, perHitK: v.d / v.n / 1e3 }])),
      inStunShare: lum.length ? lum.filter(h => h.stunned).length / lum.length : 0,
    },
    beans: { gain, spent: beans.filter(b => b.ch < 0).reduce((a, b) => a + -b.ch, 0), rounds, events: beans.length },
    stun: {
      windows: windows.length, totalSeconds: stunSeconds, avgSeconds: windows.length ? stunSeconds / windows.length : 0,
      coverage: stunSeconds / 180,
      lumInWindowShare: lum.length ? lum.filter(h => h.stunned).length / lum.length : 0,
    },
    parry: { H: parryH.length, Auto: parryAuto.length, byOwnerH: parryH.reduce((a, h) => { a[h.owner] = (a[h.owner] || 0) + 1; return a }, {}) },
    damage: {
      teamTotalM: teamTotal / 1e6, byOwnerM: Object.fromEntries(Object.entries(byOwner).map(([k, v]) => [k, v / 1e6])),
      // 分母口径（§5.4 + §2.3 ①）：
      //   lumWholeM      = A 整场（正确时钟下 = 0→180 倒计时整场）
      //   lumClock180M   = **首个 0→180 倒计时窗**（侧车场才成立；回落场 = 墙钟首窗，口径名见 clockSource）
      //   lumNorm180M    = C 归一到 180 活跃（回落口径，作废）
      //   lumActive180M  = 墙钟活跃轴首窗（回落口径，作废）
      lumWholeM: lumDmg / 1e6, lumNorm180M: norm180 / 1e6,
      lumClock180M: dmgClock180 / 1e6, lumActive180M: dmgAct180 / 1e6,
    },
  }
}

function listBattles() {
  const out = []
  for (const day of readdirSync(ROOT).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))) {
    for (const b of readdirSync(join(ROOT, day))) {
      if (existsSync(join(ROOT, day, b, 'combat-log.json')) && existsSync(join(ROOT, day, b, 'endbattle_' + b.replace(/[^0-9]/g, '') + '.pb'))) out.push(day + '/' + b)
      else if (existsSync(join(ROOT, day, b, 'combat-log.json'))) out.push(day + '/' + b)
    }
  }
  return out.sort()
}

function main() {
  const args = process.argv.slice(2)
  if (args.includes('--inventory')) {
    const rows = listBattleInventory()
    if (args.includes('--json')) { console.log(JSON.stringify(rows, null, 1)); return }
    for (const r of rows) {
      const missing = r.build.unmatchedStartingMembers.join('/') || '-'
      console.log(`${r.id} | ${r.gameVersion} | ${r.startingMembers.join('/')} | build ${r.build.restoredRows}/${r.build.rows} ${r.build.alignment} unmatched=${missing} | clock=${r.clock.sidecar ? (r.clock.usableForTime ? 'ok' : 'wall-unusable') : r.clock.invalid} | casts=${r.casts.state} | pack=${r.pack ? 'yes' : 'no'}`)
    }
    return
  }
  if (args.includes('--list') || args.length === 0) {
    console.log(listBattles().join('\n'))
    return
  }
  const target = args.find(a => !a.startsWith('--'))
  const asJson = args.includes('--json')
  const dir = join(ROOT, target)
  if (!existsSync(dir)) { console.error('not found: ' + dir); process.exit(1) }
  const r = analyzeBattle(dir)
  if (asJson) { console.log(JSON.stringify(r, null, 1)); return }
  const f = (n, d = 2) => Number.isFinite(n) ? n.toFixed(d) : String(n)
  console.log('# ' + r.battle + '  (' + r.gameVersion + ')')
  for (const w of r.warnings) console.log('  ⚠ ' + w)
  console.log('  时钟 ' + r.clockSource + (r.countdownSidecar
    ? ' · 侧车末击 ' + f(r.clockSpanSeconds, 3) + 's · scale ' + r.countdownSidecar.scale + ' · anchored ' + r.countdownSidecar.anchored
    : ' · 末击(墙钟) ' + f(r.clockSpanSeconds, 1) + 's'))
  console.log('  墙钟 ' + f(r.wallSeconds, 1) + 's · 活跃轴 ' + f(r.activeSeconds, 1) + 's · 命中 ' + r.hitCount)
  console.log('  耀变 hit ' + r.luminize.hits + ' · cast ' + r.luminize.casts + ' · ' + JSON.stringify(r.luminize.kinds))
  console.log('  单发 ' + f(r.luminize.perHitK, 0) + 'K · 伤害 ' + f(r.luminize.dmgM) + 'M · 占队 ' + f(r.damage.lumWholeM / r.damage.teamTotalM * 100, 1) + '%')
  console.log('  虚曜豆 入 ' + r.beans.gain + ' / 扣 ' + r.beans.spent + ' · 轮次 ' + r.beans.rounds)
  console.log('  失衡 ' + r.stun.windows + ' 窗 / ' + f(r.stun.totalSeconds, 1) + 's · 覆盖 ' + f(r.stun.coverage, 3) + ' · 耀变入窗 ' + f(r.stun.lumInWindowShare * 100, 0) + '%')
  console.log('  弹刀 H ' + r.parry.H + ' / Auto ' + r.parry.Auto + ' ' + JSON.stringify(r.parry.byOwnerH))
  const denom = r.clockSource === 'countdown-sidecar'
    ? '  分母 A 整场(0→180倒计时) ' + f(r.damage.lumWholeM) + 'M | B 倒计时180窗 ' + f(r.damage.lumClock180M) + 'M'
    : '  分母 A 整场(墙钟) ' + f(r.damage.lumWholeM) + 'M | C 归一180 ' + f(r.damage.lumNorm180M) + 'M | 活跃180 ' + f(r.damage.lumActive180M) + 'M（作废口径）'
  console.log(denom)
}

const invoked = process.argv[1] && process.argv[1].endsWith('reconcile-reality.mjs')
if (invoked) main()
