/**
 * 引擎探针 —— 战斗日志里的积蓄恒等式（「异常掌控 196 vs 112」之争的事实源）。
 *
 * 用途：把「计算器用的 AM 是不是日志里真实生效的那个」变成可复算的一条判据，而不是两边各说一句。
 * 运行（env 驱动，普通 vitest run 自动跳过，同 panelProbe 的模式）：
 *
 *   PROBE_BUILDUP_LOG="/mnt/f/3.2/Combat Logs/2026-11-26/Battle 22/combat-log.json" \
 *     npx vitest run src/core/__tests__/buildupLogProbe.test.ts
 *
 * 判据（脚本自己算，不抄结论）：
 *  I1 风积蓄行的 `buildup_mastery` 是**单值**，且 = `anomaly_mastery` + `other_modifiers` 里的
 *     `ElementAbnormalPowerDelta`（B22 维琳娜：112 + 84 = 196）。`hits.anomaly_mastery` 列是**基础面板**，
 *     不是这一击真正参与乘积的那个数。
 *  I2 `anomaly_buildup / (buildup_base × buildup_mastery)` 只随 `buildup_multiplier` 变，比值恒定
 *     = 面板积蓄效率 × buildup_multiplier ⇒ 该乘子是**逐击实测**的，不是敌人系数，比较两侧积蓄前先除掉。
 *  I3 用引擎自己的 `simulateTriggerCount` 把总量换成触发次数：给出系数扫描，说明「10 次」需要哪个系数，
 *     而不是把 10 当已知去反解倍率。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { simulateTriggerCount } from '@/core/anomalyPool/helpers'

type Enc = { columns: string[]; values?: Record<string, unknown[]>; rows: unknown[][] }

function decode(table: Enc): Array<Record<string, unknown>> {
  const idx = new Map(table.columns.map((c, i) => [c, i]))
  const values = table.values ?? {}
  const cell = (column: string, raw: unknown): unknown => {
    const dict = values[column]
    return dict && typeof raw === 'number' ? dict[raw] : raw
  }
  return table.rows.map(row => {
    const out: Record<string, unknown> = {}
    for (const [column, i] of idx) out[column] = cell(column, row[i])
    return out
  })
}

const LOG = process.env.PROBE_BUILDUP_LOG ?? ''
const probing = LOG !== ''

describe('引擎探针：日志积蓄恒等式（异常掌控 / 积蓄倍率 / 触发次数）', () => {
  it.runIf(probing)('I1/I2/I3 —— 逐击复算并打印触发次数系数扫描', () => {
    const doc = JSON.parse(readFileSync(LOG, 'utf8')) as { hits: Enc; enemy?: unknown }
    const hits = decode(doc.hits)
    // Number(null) === 0 / Number('') === 0：日志里的「没这一列」必须当 null，不能当 0
    const num = (v: unknown) => {
      if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null
      const n = Number(v)
      return Number.isFinite(n) ? n : null
    }

    // ---- I1：风积蓄行上的掌控是单值，且 = 基础 + 逐击 delta ----
    const windRows = hits.filter(row =>
      String(row.element) === 'Wind'
      && (num(row.anomaly_buildup) ?? 0) > 0
      && (num(row.buildup_mastery) ?? 0) > 0)
    const masteryValues = new Set(windRows.map(row => num(row.buildup_mastery)))
    const baseValues = new Set(windRows.map(row => num(row.anomaly_mastery)))
    expect(baseValues.size, '基础掌控 anomaly_mastery 列也应单值').toBe(1)
    expect(masteryValues.size, `风积蓄行 buildup_mastery 应单值，实得 ${[...masteryValues]}`).toBe(1)
    const mastery = [...masteryValues][0]!
    const baseMastery = [...baseValues][0]!

    for (const row of windRows) {
      const mods = String(row.other_modifiers ?? '')
      const delta = Number(/ElementAbnormalPowerDelta=(-?[0-9.]+)/.exec(mods)?.[1] ?? 0)
      expect(baseMastery + delta, 'buildup_mastery 必须等于基础掌控 + 逐击 delta').toBeCloseTo(mastery, 6)
    }

    // ---- I2：除以 base × mastery 后只剩「面板效率 × buildup_multiplier」 ----
    // 乘子优先读逐击 modifiers 里的 AddedElementAccumulationRatio（游戏自己算这一击用的那个）；
    // buildup_multiplier 列是它的镜像，用来对账「镜像有没有漏乘」。
    const byMultiplier = new Map<number, number[]>()
    let mirrorMismatch = 0
    for (const row of windRows) {
      const base = num(row.buildup_base)
      const observed = num(row.anomaly_buildup)
      if (!base || !observed) continue
      const mods = String(row.other_modifiers ?? '')
      const fromMods = Number(/AddedElementAccumulationRatio=(-?[0-9.]+)/.exec(mods)?.[1] ?? 0)
      const multiplier = 1 + fromMods
      const mirror = num(row.buildup_multiplier) ?? 1
      if (Math.abs(mirror - multiplier) > 1e-6) mirrorMismatch += 1
      const ratio = observed / (base * mastery)
      const list = byMultiplier.get(multiplier) ?? []
      list.push(ratio / multiplier)
      byMultiplier.set(multiplier, list)
    }
    console.log(`buildup_multiplier 列与 other_modifiers 的 AddedElementAccumulationRatio 不一致行数：${mirrorMismatch} / ${windRows.length}`)
    const panelRatios: number[] = []
    for (const [multiplier, values] of [...byMultiplier].sort((a, b) => a[0] - b[0])) {
      const sorted = values.slice().sort((a, b) => a - b)
      const median = sorted[Math.floor(sorted.length / 2)]!
      // 用「众数±1% 的行占比」而不是极差：单行瞬态（开局未叠上）不该判红，系统性多因子才会
      const outliers = values.filter(v => Math.abs(v / median - 1) >= 0.01)
      const share = 1 - outliers.length / values.length
      panelRatios.push(median)
      const band = outliers.length ? `；带外 ${outliers.length} 行 ∈ [${Math.min(...outliers).toFixed(4)}, ${Math.max(...outliers).toFixed(4)}]` : ''
      console.log(`buildup_multiplier=${multiplier.toFixed(2)} → 面板积蓄比 ${median.toFixed(6)}（n=${values.length}，带内 ${(share * 100).toFixed(2)}%${band}）`)
      expect(share, '同一倍的逐击面板比应恒定（带外行多 = 还有别的因子）').toBeGreaterThan(0.95)
    }
    const panelRatio = panelRatios[0]!

    // ---- I3：触发次数用引擎自己的判定 ----
    const totalAll = windRows.reduce((sum, row) => sum + (num(row.anomaly_buildup) ?? 0), 0)
    const positive = windRows.filter(row => (num(row.damage) ?? 0) > 0)
    const totalPositive = positive.reduce((sum, row) => sum + (num(row.anomaly_buildup) ?? 0), 0)
    const twins = totalAll - totalPositive

    console.log(`\n风积蓄行 ${windRows.length}（正伤 ${positive.length}）；buildup_mastery=${mastery}（基础 ${baseMastery}）；面板积蓄比 ${panelRatio.toFixed(6)}`)
    console.log(`总积蓄 全部行 ${totalAll.toFixed(2)} / 只算正伤 ${totalPositive.toFixed(2)}（零伤孪生 ${twins.toFixed(2)} = ${((twins / totalAll) * 100).toFixed(2)}%）`)

    for (const coefficient of [1, 1.1, 1.25, 1.35, 1.4, 1.5, 1.87]) {
      const all = simulateTriggerCount(totalAll, 'wind', coefficient, 1).triggerCount
      const dedup = simulateTriggerCount(totalPositive, 'wind', coefficient, 1).triggerCount
      const noMastery = simulateTriggerCount(totalPositive * (baseMastery / mastery), 'wind', coefficient, 1).triggerCount
      console.log(
        `系数 ${coefficient.toFixed(2)} → 触发 全部行 ${all} / 去孪生 ${dedup} / 若掌控按 ${baseMastery} 算 ${noMastery}`,
      )
    }
  })
})