/**
 * 失衡**轴内异常触发占比**（唯一实现，2026-11-28）。
 *
 * 轴模式下「异常事件吃不吃失衡易伤」按**轴内触发占比**结算，替代池级时间覆盖率
 * （`stunWindowFraction` = min(1, K×W/T) —— 那是「非轴均匀分布假设」的产物）。
 * 用户 2026-11-28 裁决：「入窗率不同正是非轴和精确轴的差距……想完全精确，一定要轴模式」。
 *
 * 两条口径（调用方按行族选，不要自己再写第三份）：
 *   - `inWindowFractionOf`      —— 该元素自己的轴内触发占比（标准异常行、异放拆段）；
 *   - `nonWindInAxisFractionOf` —— **非风**元素合计占比（乱流 / 风异放：乱流由非风异常触发，
 *     风异放随乱流触发，风化覆盖率在分子分母里约掉）。
 *
 * ⚠ 分子必须用 `triggerCountTotal`（**整场**口径），不能用 `triggerCount`（代表窗口径）：
 * `InStunAnomalySummary` 是「每条生效轴条目模拟一个代表窗」的产物（v3.2 用户裁决），
 * 条目 `count > 1` 时只跑 1 个代表窗 ⇒ 拿 `triggerCount` 当分子会把占比压到 1/N。
 * 2026-11-28 实测：1 条目 count=3 → 0.133；同样的动作拆成 3 条目 count=1 → 0.400（差 3 倍，
 * 同一条轴两种写法读数不一致）。
 */
import { getBaseElement } from '@/data/anomalyElement'
import { distributeIntegerByWeight } from '@/core/anomalyPool/helpers'
import type { AnomalyProgress, InStunAnomalySummary } from '@/types/resource'

/**
 * 某元素在**整场**失衡窗内的触发次数（= `triggerCountTotal`）。
 *
 * 不回落 `triggerCount`：后者是**代表窗口径**，`count > 1` 时只有整场的 1/N，
 * 拿它兜底等于把错误读数静默放行。字段是必选的（`InStunAnomalyElementState`），
 * 缺整场口径的调用方应当在构造侧补齐，不在这里猜。
 */
export function inAxisTriggerCountOf(
  state: InStunAnomalySummary | null | undefined,
  element: string,
): number {
  const base = getBaseElement(element)
  const entry = state?.elements.find(e => getBaseElement(e.element) === base)
  return entry ? Math.max(0, entry.triggerCountTotal) : 0
}

/** 某元素在整场的异常触发总数（= 池里的 `triggerCount`，基础元素归并） */
export function poolTriggerCountOf(
  perElement: readonly AnomalyProgress[] | null | undefined,
  element: string,
): number {
  const base = getBaseElement(element)
  let total = 0
  for (const p of perElement ?? []) {
    if (getBaseElement(p.element) === base) total += p.triggerCount
  }
  return total
}

/**
 * 该元素的**轴内触发占比** = 整场轴内触发 / 整场池触发，夹到 [0, 1]。
 * 池里该元素无数据 ⇒ 0（全部视为轴外）；轴内状态缺省 ⇒ 0（**不是** 1）。
 */
export function inWindowFractionOf(
  state: InStunAnomalySummary | null | undefined,
  perElement: readonly AnomalyProgress[] | null | undefined,
  element: string,
): number {
  const total = poolTriggerCountOf(perElement, element)
  if (total <= 0) return 0
  return Math.max(0, Math.min(1, inAxisTriggerCountOf(state, element) / total))
}

/**
 * **非风**异常触发的轴内占比（乱流 / 维琳娜风异放）。
 * 分子分母都只算非风元素 ⇒ 风化覆盖率约掉，剩下「非风事件有多少落在失衡窗内」。
 * 池里没有非风触发 ⇒ 0。
 */
export function nonWindInAxisFractionOf(
  state: InStunAnomalySummary | null | undefined,
  perElement: readonly AnomalyProgress[] | null | undefined,
): number {
  let inside = 0
  for (const e of state?.elements ?? []) {
    if (getBaseElement(e.element) === 'wind') continue
    inside += Math.max(0, e.triggerCountTotal)
  }
  let total = 0
  for (const p of perElement ?? []) {
    if (getBaseElement(p.element) !== 'wind') total += p.triggerCount
  }
  if (total <= 0) return 0
  return Math.max(0, Math.min(1, inside / total))
}

/** 轴内紊乱点（`bossAnomalyState.disorders` 的最小形状；只读 `windowIndex`/`element`） */
export interface AxisDisorderPointLike {
  windowIndex: number
  element: string
}

/**
 * **轴内紊乱次数**（整场口径）：`bossAnomalyState.disorders` 是**代表窗**内的替换型紊乱点，
 * 每个代表窗代表 `windowAlloc[w]` 个真实失衡窗 ⇒ 整场 = Σ(该窗紊乱点数 × windowAlloc)。
 *
 * ⚠ 与 `triggerCount` 同一个坑：代表窗只模拟一遍，不乘 `windowAlloc` 会少算 N 倍。
 *
 * @param element 给了就只数该（基础）元素被覆盖的那些点；缺省数全部
 */
export function inAxisDisorderCountOf(
  boss: { disorders: readonly AxisDisorderPointLike[] } | null | undefined,
  windowAlloc: readonly number[] | null | undefined,
  element?: string,
): number {
  let inside = 0
  for (const d of boss?.disorders ?? []) {
    if (element !== undefined && getBaseElement(d.element) !== getBaseElement(element)) continue
    inside += Math.max(1, Math.floor(windowAlloc?.[d.windowIndex] ?? 1))
  }
  return inside
}

/**
 * 紊乱的**轴内次数分摊**：把每个元素的事件数按「该元素在轴内的紊乱点数」切成轴内/轴外，
 * 总量守恒（Σ in ≤ Σ events，轴内多了按权重整分回来）。
 *
 * 用户 2026-11-29 裁决：「紊乱可以接啊，**失衡轴内有异常状态计算，覆盖就是失衡了**」
 * ⇒ 轴模式用 `bossAnomalyState` 逐窗状态链推出的替换型紊乱点计数，不再用池级时间覆盖率。
 * 「剩下的自动计算模块再算 out」= 总次数（池 `disorderCount`）减去轴内那部分。
 *
 * ⚠ 已知近似（写在明面上，别当 bug 追）：轴内模拟未建模风化覆盖对非风触发的吸收，
 * 所以轴内点数之和可能大于池 `disorderCount` ⇒ 这里按权重整分压回总量，不让它超发。
 *
 * @param items 与紊乱 plan 同序的 `{ element, events }`（`calcDisorderDamage` 的 detail 就够用）
 * @returns 与 items 索引对齐的**轴内事件数**
 */
export function disorderInAxisSplitOf(
  boss: { disorders: readonly AxisDisorderPointLike[] } | null | undefined,
  windowAlloc: readonly number[] | null | undefined,
  items: ReadonlyArray<{ element: string; events: number }>,
): number[] {
  const raw = items.map(it => Math.min(
    Math.max(0, Math.floor(it.events)),
    inAxisDisorderCountOf(boss, windowAlloc, it.element),
  ))
  const rawSum = raw.reduce((a, b) => a + b, 0)
  const cap = items.reduce((s, it) => s + Math.max(0, Math.floor(it.events)), 0)
  if (rawSum <= 0 || cap <= 0) return items.map(() => 0)
  if (rawSum <= cap) return raw
  return distributeIntegerByWeight(cap, raw)
}

/**
 * 紊乱的轴内次数占比（= Σ 轴内 / Σ 事件数）。池里没有紊乱 ⇒ 0。
 * 非轴没有逐窗状态机 ⇒ 调用方不要走这里（回落 `stunCoverage`）。
 */
export function disorderInAxisFractionOf(
  boss: { disorders: readonly AxisDisorderPointLike[] } | null | undefined,
  windowAlloc: readonly number[] | null | undefined,
  items: ReadonlyArray<{ element: string; events: number }>,
): number {
  const cap = items.reduce((s, it) => s + Math.max(0, Math.floor(it.events)), 0)
  if (cap <= 0) return 0
  const inside = disorderInAxisSplitOf(boss, windowAlloc, items).reduce((a, b) => a + b, 0)
  return Math.max(0, Math.min(1, inside / cap))
}

/**
 * **招式载体的轴内占比**（极性紊乱 / 掣电等「某个招式每次带一发」的伴随事件）：
 * `轴内单位 / 该招式的整场施放次数`，夹到 [0, 1]。
 *
 * 分母必须是**执行行里的施放次数**（不是事件次数、不是行数）——量纲错配会把占比压到 1/倍率，
 * 耀变那边就踩过（C6 翻倍时 0.143 → 0.071）。载体次数为 0 ⇒ 0（无可归属的载体）。
 *
 * @param inAxisUnits  `axisAllocation["${slot}:${moveId}"].inAxisUnits`
 * @param totalCount   该 moveId 的整场施放次数
 */
export function moveCarrierInAxisFractionOf(inAxisUnits: number, totalCount: number): number {
  if (!(totalCount > 0)) return 0
  return Math.max(0, Math.min(1, inAxisUnits / totalCount))
}
