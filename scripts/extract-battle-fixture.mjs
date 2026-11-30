#!/usr/bin/env node
//
// 虚实对账 · **夹具**取数（从 combat-log.json 还原「实战那一局敌人与配装」）
//
// 为什么要有它（2026-11-28）：
//   对账的三条夹具口径一直靠手抄——敌人用 `BASELINE_ENEMY`（判据基线，不是实战敌人）、配装用
//   `recommendedBuild`（推荐，不是实战穿的）。实测这套抄法在 B43 上叠了三个混淆项：
//     ① 危局 buff（atk+20 / dmg+15）       +11.8pp
//     ② 推荐配装（实战副词条与推荐不同）   +8.2pp
//     ③ 敌人防御 953 vs 实测 952.8（同值，但 `defenseIncoming` 有分档）
//   逐项消掉后引擎从 1.166× 落到 0.938×——**方向反转**。所以夹具必须从日志里取，不能手抄。
//
// 口径（全部来自日志自证字段，不做拟合）：
//   - 配装：`build`（音擎/套装）+ `buildDiscs`（主词条）+ `buildDiscSubs`（副词条原始值）
//          副词条按 catalog `statRules.driveDisc.sRankSubStatBaseStep` 折算成**步数**（引擎口径）
//   - 敌人：`enemy.defense`（`defenseState: observed` 时的实测值）
//   - 反解校验：逐击 `def_multiplier` 反解有效防御 ⇒ 794/(794+eff)，与上面给的防御再对一次
//
// 用法：
//   node scripts/extract-battle-fixture.mjs '2026-11-28/Battle 43'          # 打印 JSON
//   node scripts/extract-battle-fixture.mjs '2026-11-28/Battle 43' --json
//   node scripts/extract-battle-fixture.mjs --list
//
// ⚠ 日志根目录可由 `COMBAT_LOG_ROOT` 覆盖（缺省 /mnt/f/3.2/Combat Logs）。
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.env.COMBAT_LOG_ROOT || '/mnt/f/3.2/Combat Logs'
const CATALOG = new URL('../public/static/catalog.json', import.meta.url)
const LEVEL_COEFF_60 = 794

function table(T, fields) {
  if (!T || !T.columns) return []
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

/** 百分比类副词条（`buildDiscSubs.value` 对它们是「×100 的百分点值」；固定值词条不是） */
const PERCENT_SUBSTAT = new Set(['hpPct', 'atkPct', 'defPct', 'critRate', 'critDmg'])

/** 3.5.0 起 build.member 使用存档小写名，startingStats 仍用显示名；只归一化大小写，不猜别名。 */
function memberKey(member) {
  return String(member ?? '').trim().toLowerCase()
}

/** catalog 的副词条步长表（引擎 `core/panel.ts#applyDriveDiscConfig` 用的同一张） */
let cachedSubstatStepTable = null
function substatStepTable() {
  if (cachedSubstatStepTable) return cachedSubstatStepTable
  const cat = JSON.parse(readFileSync(CATALOG, 'utf8'))
  cachedSubstatStepTable = cat.statRules?.driveDisc?.sRankSubStatBaseStep ?? {}
  return cachedSubstatStepTable
}

/**
 * `member` 名 → 槽位号。
 *
 * 为什么不能写死一张表（2026-11-29 实测）：旧实现是
 * `{ Phoenix: 0, Velina: 1, Remielle: 2 }` —— 三个角色名硬编码，导致
 * ① 任何别的队伍（菲柚丹 1641/1411/1581、B43 的蕾米+菲+维）里 `slot` 全落 −1，
 *    整队被**静默丢弃**，`extractBuild` 只返回 2 条甚至 0 条；
 * ② 就算名字对上，**顺序也是错的**：B43 的 `startingStats` 行序实测是
 *    `[Remielle, Phoenix, Velina, Ariel]`，硬编码表却把 Phoenix 放 0、Velina 放 1、Remielle 放 2
 *    ⇒ 三个人全部错位。
 *
 * 正确来源 = `startingStats` 的**行序**：日志自己给出「本场参战者按槽位排列」，且有两条独立佐证
 * （B27 与 B43 均实测成立）：
 *   ① 每行的 `basis: derived:first_hit_live` + `time_s` 递增，与换人顺序一致；
 *   ② 各成员的首个命中 `attacker` 槽位号与行号一一对应（B27：attacker 0/1/2 分别只打
 *      物理/物理/火，与 Remielle/Yuzuha/Phoenix 的属性一致）。
 *
 * 名对不上时**不猜**：返回 −1 由调用方丢弃该行（与旧行为一致，但不静默错位）。
 */
export function slotMapOf(j) {
  const rows = Array.isArray(j?.startingStats) ? j.startingStats : []
  const map = new Map()
  rows.forEach((row, i) => {
    const member = row?.member
    if (member == null) return
    map.set(String(member), i)
  })
  return map
}

/**
 * 从 combat-log 还原一局的配装。
 *
 * `buildDiscSubs` 每行给 `stat` + `value`（原始值）+ `rolls`；引擎吃的是**步数**
 * （`subStatAllocation[stat] = 步数`），所以这里按基础步长折算并取整。
 *
 * ⚠ 若某场次没有 `build` 表，返回 `null` 而不是猜——
 * 「没有配装表」与「配装是默认档」是两件事，猜了会让对账多一个静默混淆项。
 */
export function extractBuild(j) {
  const buildRows = table(j.build, ['member', 'agent_id', 'cinema_level', 'wengine_id', 'wengine_mod_level', 'set_4pc', 'set_2pc'])
  if (buildRows.length === 0) return null
  const step = substatStepTable()
  const slotOf = slotMapOf(j)
  const normalizedSlotOf = new Map([...slotOf].map(([name, slot]) => [memberKey(name), slot]))
  const discs = table(j.buildDiscs, ['member', 'slot', 'set_id', 'main_stat'])
  const subs = table(j.buildDiscSubs, ['member', 'stat', 'value'])
  return buildRows
    .map(b => {
      const slot = slotOf.get(b.member) ?? normalizedSlotOf.get(memberKey(b.member))
      if (slot == null) return null
      const mine = discs.filter(d => d.member === b.member)
      const mainStats = {}
      for (const d of mine) {
        const n = Number(d.slot)
        if (n >= 4 && n <= 6 && d.main_stat) mainStats[n] = String(d.main_stat)
      }
      const subStatAllocation = {}
      for (const s of subs.filter(x => x.member === b.member)) {
        const per = step[s.stat]
        if (!per) continue
        // ⚠ 反直觉：buildDiscSubs.value 在**百分比类**词条上是「放大 100 倍」的
        // （atkPct 原始值是 600 = 6%，而基础步长 atkPct=3 是「3%」这种**百分点**写法）。
        // 所以百分比词条要除 100 再折步；固定值词条（atkFlat 19 / anomalyProficiency 9）不除。
        // 判据：折算后的面板必须与 hits.atk / hits.anomaly_proficiency 对上（B43 实测 4144.8/4229.8/5490.8）。
        const raw = Number(s.value) / (PERCENT_SUBSTAT.has(s.stat) ? 100 : 1)
        subStatAllocation[s.stat] = (subStatAllocation[s.stat] ?? 0) + Math.round(raw / per)
      }
      return {
        slot,
        agentId: String(b.agent_id),
        cinemaLevel: Number(b.cinema_level) || 0,
        wEngineId: String(b.wengine_id),
        wEngineModLevel: Number(b.wengine_mod_level) || 1,
        driveDisc: {
          fourPieceSetId: String(b.set_4pc ?? ''),
          twoPieceSetId: String(b.set_2pc ?? ''),
          mainStats,
          subStatAllocation,
        },
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.slot - b.slot)
}

/** 敌人夹具（只取日志自证的两个量：防御与失衡上限） */
export function extractEnemy(j) {
  const out = {}
  if (j.enemy?.defenseState === 'observed') out.defense = Number(j.enemy.defense)
  if (j.enemy?.fingerprint?.max_daze) out.stunValue = Number(j.enemy.fingerprint.max_daze)
  return out
}

/**
 * 反解校验：逐击 `def_multiplier` ⇒ 有效防御 ⇒ 敌人防御（穿前）。
 *
 * 判据不是「等于多少」而是**与 `extractEnemy` 给的值是否一致**——
 * 不一致说明这一击吃到了穿防/减防 buff，或者 `defenseState` 不是 observed。
 */
export function backSolveDefense(j) {
  const hits = table(j.hits, ['def_multiplier', 'pen_ratio_pct', 'pen_flat', 'damage'])
  const solved = []
  for (const h of hits) {
    if (Number(h.damage ?? 0) === 0) continue
    const m = Number(h.def_multiplier)
    if (!Number.isFinite(m) || m <= 0 || m >= 1) continue
    const eff = LEVEL_COEFF_60 / m - LEVEL_COEFF_60
    const penRatio = Number(h.pen_ratio_pct ?? 0)
    const penFlat = Number(h.pen_flat ?? 0)
    solved.push((eff + penFlat) / (1 - penRatio / 100))
  }
  if (solved.length === 0) return null
  solved.sort((a, b) => a - b)
  return {
    n: solved.length,
    median: solved[Math.floor(solved.length / 2)],
    min: solved[0],
    max: solved[solved.length - 1],
  }
}

export function fixtureFromJson(j) {
  const team = extractBuild(j)
  const buildRowCount = table(j.build, ['member']).length
  const startingMembers = Array.isArray(j.startingStats) ? j.startingStats.map(row => String(row.member ?? '')) : []
  const buildMembers = new Set(table(j.build, ['member']).map(row => memberKey(row.member)))
  const unmatchedStartingMembers = startingMembers.filter(name => !buildMembers.has(memberKey(name)))
  const teamAvailable = team !== null && team.length > 0 && team.length === buildRowCount
  return {
    battle: j.battle,
    gameVersion: j.gameVersion,
    team,
    teamAvailable,
    buildRowCount,
    startingMembers,
    unmatchedStartingMembers,
    rosterCountMatches: unmatchedStartingMembers.length === 0 && startingMembers.length === buildRowCount,
    buildAlignment: j.capability?.entries?.['build.alignment']?.state ?? 'unspecified',
    enemy: extractEnemy(j),
    defenseBackSolve: backSolveDefense(j),
    caveats: [
      ...(team === null ? ['本场无 build 表 ⇒ 配装不可还原，对账会多一个混淆项'] : []),
      ...(team !== null && team.length === 0 ? ['build 表存在但没有成员能映射到 startingStats ⇒ 配装不可用'] : []),
      ...(team !== null && team.length > 0 && team.length < buildRowCount ? [`build 仅还原 ${team.length}/${buildRowCount} 人 ⇒ 不得按整队同夹具对账`] : []),
      ...(unmatchedStartingMembers.length > 0 ? [`startingStats 未出现在 build：${unmatchedStartingMembers.join('/')} ⇒ 可能是非代理人，也可能缺配装，须核对`] : []),
      ...(j.enemy?.defenseState !== 'observed' ? ['enemy.defenseState 不是 observed ⇒ 防御不可信'] : []),
    ],
  }
}

export function extractFixture(dir) {
  return fixtureFromJson(JSON.parse(readFileSync(join(dir, 'combat-log.json'), 'utf8')))
}

function listBattles() {
  const out = []
  for (const day of readdirSync(ROOT).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))) {
    for (const b of readdirSync(join(ROOT, day))) {
      if (existsSync(join(ROOT, day, b, 'combat-log.json'))) out.push(day + '/' + b)
    }
  }
  return out.sort()
}

function main() {
  const args = process.argv.slice(2)
  if (args.includes('--list') || args.length === 0) {
    console.log(listBattles().join('\n'))
    return
  }
  const target = args.find(a => !a.startsWith('--'))
  const dir = join(ROOT, target)
  if (!existsSync(dir)) { console.error('not found: ' + dir); process.exit(1) }
  const r = extractFixture(dir)
  if (args.includes('--json')) { console.log(JSON.stringify(r, null, 1)); return }
  console.log('# ' + r.battle + '  (' + r.gameVersion + ')')
  console.log('  配装 ' + (r.teamAvailable ? r.team.length + ' 人（build 行均已还原）' : '❌ 配装不可完整还原'))
  if (r.team) {
    for (const t of r.team) {
      console.log('   slot' + t.slot + ' ' + t.agentId + ' C' + t.cinemaLevel + ' 音擎 ' + t.wEngineId
        + ' 套装 ' + t.driveDisc.fourPieceSetId + '/' + t.driveDisc.twoPieceSetId
        + ' 主词条 ' + JSON.stringify(t.driveDisc.mainStats)
        + ' 副词条 ' + JSON.stringify(t.driveDisc.subStatAllocation))
    }
  }
  console.log('  敌人 ' + JSON.stringify(r.enemy))
  if (r.defenseBackSolve) console.log('  防御反解 n=' + r.defenseBackSolve.n + ' 中位 ' + r.defenseBackSolve.median.toFixed(2) + '（' + r.defenseBackSolve.min.toFixed(1) + '~' + r.defenseBackSolve.max.toFixed(1) + '）')
  for (const c of r.caveats) console.log('  ⚠ ' + c)
}

const invoked = process.argv[1] && process.argv[1].endsWith('extract-battle-fixture.mjs')
if (invoked) main()
