#!/usr/bin/env node
/**
 * 异常族逐击闭式校验（**现实侧**逐击伤害能不能由日志自己的因子列算出来）。
 *
 * 为什么要有它（2026-11-28）：逆向侧给出「七因子闭式」，我方独立复跑得 630/630 闭合，
 * 但那份复跑写在临时脚本里（跑完就删）⇒ 下次对账又要重新推一遍公式。
 * 本文件把公式、作用域和踩过的坑**钉成可复跑的一条命令**。
 *
 * 闭式（`ANSWER-2026-11-28-recon-v4.md` §4，我方独立复核通过）：
 *
 *   damage = base_damage
 *          × dmg_bonus_multiplier × def_multiplier × res_multiplier × level_multiplier
 *          × anomaly_proficiency_multiplier × anomaly_dmg_multiplier × anomaly_crit_multiplier
 *          × (during_stun == 'Yes' ? 1.5 : 1.0)
 *          × 异化系数（蕾米埃尔场级常数，B22–B43 六场实测 1.2434）
 *
 * 用法：
 *   node scripts/anomaly-closure.mjs '2026-11-28/Battle 43'
 *   node scripts/anomaly-closure.mjs '2026-11-28/Battle 43' --rc 1.2434 --json
 *   node scripts/anomaly-closure.mjs --list
 *
 * ⚠ 四条口径（每条都踩过，别再踩）：
 *  1. **基数是 `base_damage`，不是 `atk × damage_mv_pct`** —— 后者与实伤差 33–84 倍（异常行的 mv 不乘面板）。
 *  2. **异常行不吃 `crit_multiplier`**（那列在异常行上是空的、且空是对的），吃的是 `anomaly_crit_multiplier`。
 *  3. **失衡加成读 `during_stun` 的 1.5，不要读 `stun_multiplier`**（后者在异常行上大多为空）。
 *  4. 异化系数**不在** `refringe_coefficient` 列里（该列只出现在耀变行与部分直伤行）⇒ 它是场级常数参数。
 *     换队/换配装必须用 `--rc` 重标定。
 *
 * ⚠ 版本作用域（2026-11-28 全库普查）：闭式在 **3.4.5 六场 630/630** 成立（`during_stun` 与
 * `stun_multiplier` 在异常行上 0 分歧）。但 **3.4.4 有 237/899 行两列互相矛盾**（闭式在争议行上按任一列都
 * 只闭合 58/237）⇒ 那条闭式**只在 3.4.5 上成立**。工具在 3.4.4 及更早的场次上会打`版本不在作用域`警告。
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.env.COMBAT_LOG_ROOT || '/mnt/f/3.2/Combat Logs'

/** 异常四族 → ability 判定（与 `docs/COMBAT_RECONCILE.md` §2.3 的现实 7 类同一套词） */
export const ANOMALY_FAMILIES = [
  { id: 'abloom', label: '异放', match: (ability) => ability.startsWith('Abloom') },
  { id: 'luminize', label: '耀变', match: (ability) => ability.startsWith('Luminize') },
  { id: 'vortex', label: '乱流', match: (ability) => ability === 'Vortex' || ability.startsWith('Vortex') },
  { id: 'wind', label: '风化', match: (ability) => ability === 'Windswept' },
]

/** 闭式里乘的 9 项（顺序即公式顺序，便于读公式文本对账） */
export const CLOSURE_FACTORS = [
  'dmg_bonus_multiplier',
  'def_multiplier',
  'res_multiplier',
  'level_multiplier',
  'anomaly_proficiency_multiplier',
  'anomaly_dmg_multiplier',
  'anomaly_crit_multiplier',
]

const num = (value, fallback = 1) => {
  const n = Number(value)
  return Number.isFinite(n) && n !== 0 ? n : fallback
}

/**
 * 单行闭式（纯函数，可单测）：返回 damage 与理论值的比。
 * `ratio === 1` 才算闭合；`ratio === rc` 说明该行**没吃到**异化系数（日志自己的标注，见下）。
 */
export function closureOfRow(row, rc = 1.2434) {
  const base = num(row?.base_damage, 0)
  const damage = Number(row?.damage) || 0
  if (!base || damage <= 0) return null
  let product = base
  for (const factor of CLOSURE_FACTORS) product *= num(row?.[factor])
  if (String(row?.during_stun) === 'Yes') product *= 1.5
  const ratio = damage / product
  // 比例只会落在 1 或 rc 附近：落在 rc ⇒ 这一击**吃到了**异化系数；落在 1 ⇒ 没吃到。
  // 两者都是"闭合"（日志用 damage_check = 1/rc 自己标注了是哪一档），差别只在解释时别混。
  const consumesRc = Math.abs(ratio - rc) < Math.abs(ratio - 1)
  const expected = consumesRc ? rc : 1
  return { ratio, consumesRc, errorPct: (ratio / expected - 1) * 100 }
}

function decodeRows(table) {
  const col = {}
  table.columns.forEach((c, i) => (col[c] = i))
  const values = table.values || {}
  const get = (row, name) => (col[name] === undefined ? undefined : (values[name] ? values[name][row[col[name]]] : row[col[name]]))
  return { col, get, rows: table.rows }
}

/**
 * 对一场战斗跑闭式校验。返回每族 { rows, closed, ratioMin, ratioMax, damage }，
 * 以及整场的汇总（`closed === rows` 才算这条闭式在本场成立）。
 */
export function analyzeClosure(dir, { rc = 1.2434 } = {}) {
  const battle = JSON.parse(readFileSync(join(dir, 'combat-log.json'), 'utf8'))
  const hits = battle.hits
  if (!hits) throw new Error('无 hits 表')
  const { get, rows } = decodeRows(hits)

  const byFamily = new Map(ANOMALY_FAMILIES.map((f) => [f.id, { label: f.label, rows: 0, closed: 0, withRc: 0, skipped: 0, damage: 0, ratios: [], missing: new Set() }]))
  for (const family of ANOMALY_FAMILIES) {
    const bucket = byFamily.get(family.id)
    for (const factor of ['base_damage', ...CLOSURE_FACTORS, 'during_stun', 'damage']) {
      if (!hits.columns.includes(factor)) bucket.missing.add(factor)
    }
  }
  if (hits.columns.some((c) => !CLOSURE_FACTORS.includes(c) && false)) { /* no-op: 保结构 */ }

  for (const row of rows) {
    const ability = String(get(row, 'ability') ?? '')
    const family = ANOMALY_FAMILIES.find((f) => f.match(ability))
    if (!family) continue
    const bucket = byFamily.get(family.id)
    const sample = {}
    for (const key of ['base_damage', 'dmg_bonus_multiplier', 'def_multiplier', 'res_multiplier', 'level_multiplier',
      'anomaly_proficiency_multiplier', 'anomaly_dmg_multiplier', 'anomaly_crit_multiplier', 'during_stun', 'damage']) {
      sample[key] = get(row, key)
    }
    const result = closureOfRow(sample, rc)
    if (!result) { bucket.skipped++; continue }
    const damage = Number(sample.damage) || 0
    bucket.rows++
    bucket.damage += damage
    bucket.ratios.push(result.ratio)
    // 闭 = 命中的那一档（吃到异化 or 明确没吃到）都对得上
    if (Math.abs(result.errorPct) < 1e-3) bucket.closed++
    if (result.consumesRc) bucket.withRc++
  }

  const families = {}
  let totalRows = 0
  let totalClosed = 0
  let maxError = 0
  for (const [id, bucket] of byFamily) {
    const ratios = bucket.ratios.slice().sort((a, b) => a - b)
    maxError = Math.max(maxError, ...bucket.ratios.map((r) => Math.abs(r / (Math.abs(r - 1) < Math.abs(r - rc) ? 1 : rc) - 1)))
    families[id] = {
      label: bucket.label,
      rows: bucket.rows,
      closed: bucket.closed,
      /** 吃到异化系数的行数（其余行 `damage_check = 1/rc`，是日志自己标注的「这一档不吃」） */
      withRc: bucket.withRc,
      withoutRc: bucket.rows - bucket.withRc,
      skipped: bucket.skipped,
      damage: bucket.damage,
      ratioMin: ratios.length ? ratios[0] : null,
      ratioMax: ratios.length ? ratios[ratios.length - 1] : null,
      missingColumns: [...bucket.missing],
    }
    totalRows += bucket.rows
    totalClosed += bucket.closed
  }
  // ⚠ 作用域：闭式在 3.4.5 上成立（六场 630/630）。3.4.4 的异常行里 `during_stun` 与 `stun_multiplier`
  // 有 237/899 行互相矛盾，闭式在争议行上两列都只闭合 58/237 ⇒ 更早版本一律只作**参考**，不作判据。
  const gameVersion = String(battle.gameVersion ?? '')
  const inScope = gameVersion === 'CNBetaWin3.4.5'
  const warnings = inScope ? [] : [`版本 ${gameVersion || '(未知)'} 不在闭式作用域（仅 CNBetaWin3.4.5 六场验过；3.4.4 的 during_stun 与 stun_multiplier 在 237/899 异常行上互相矛盾）⇒ 本场结果只作参考`]
  return {
    battle: battle.battle, gameVersion, inScope, warnings, rc, families,
    totalRows, totalClosed, maxErrorPct: maxError * 100,
    ok: inScope && totalRows > 0 && totalRows === totalClosed,
  }
}

function listBattles() {
  const out = []
  for (const day of readdirSync(ROOT).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))) {
    for (const b of readdirSync(join(ROOT, day))) {
      if (existsSync(join(ROOT, day, b, 'combat-log.json'))) out.push(day + '/' + b)
    }
  }
  return out.sort()
}

function main() {
  const args = process.argv.slice(2)
  if (args.includes('--list') || args.length === 0) { console.log(listBattles().join('\n')); return }
  const target = args.find((a) => !a.startsWith('--'))
  const rcIndex = args.indexOf('--rc')
  const rc = rcIndex >= 0 ? Number(args[rcIndex + 1]) : 1.2434
  const dir = join(ROOT, target)
  if (!existsSync(dir)) { console.error('not found: ' + dir); process.exit(1) }
  const r = analyzeClosure(dir, { rc })
  if (args.includes('--json')) { console.log(JSON.stringify(r, null, 1)); return }
  for (const w of r.warnings) console.log('  ⚠ ' + w)
  console.log('# ' + r.battle + '  (' + (r.gameVersion || '?') + ') 异化系数 rc=' + rc)
  for (const [id, f] of Object.entries(r.families)) {
    if (!f.rows) { console.log('  ' + f.label.padEnd(3) + ' 无行' + (f.skipped ? `（跳过 ${f.skipped} 行：缺 base_damage 或零伤）` : '')); continue }
    console.log('  ' + f.label.padEnd(3) + ' 闭合 ' + String(f.closed).padStart(4) + '/' + String(f.rows).padEnd(4)
      + ' ratio[' + f.ratioMin.toFixed(6) + ', ' + f.ratioMax.toFixed(6) + ']'
      + ' 吃异化 ' + f.withRc + ' 行 / 不吃 ' + f.withoutRc + ' 行 · 伤害 ' + (f.damage / 1e6).toFixed(1) + 'M')
  }
  console.log('  合计 ' + r.totalClosed + '/' + r.totalRows + ' · 最大相对误差 ' + r.maxErrorPct.toFixed(6) + '% · ' + (r.ok ? 'PASS' : 'FAIL'))
  if (!r.ok) process.exitCode = 1
}

const invoked = process.argv[1] && process.argv[1].endsWith('anomaly-closure.mjs')
if (invoked) main()
