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
