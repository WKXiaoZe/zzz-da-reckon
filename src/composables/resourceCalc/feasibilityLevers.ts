/**
 * 「这条臂在这支队上**有没有杠杆**」的纯判据（2026-11-28）。
 *
 * ## 为什么需要
 *
 * 用户报「选挽昼+洛克茜+知更鸟要等很久」「均衡（快）也不快呢」。实测（`PROBE_TRACE_OUTER`）：
 * 该队一次求值触发 **127 次完整外层求解**，其中
 * · 轴挤压臂 `axisAutoTrim = 1..12`：12 次；
 * · 轴态降配 `scale = 0.9…0.1`：9 次；
 * · 非轴降配 `scale = 0.875…0.0625`：8 次。
 * 这三条臂在这支队上**全都改不动输入**：
 * · 挤压臂只削「模块自动多打」，全库唯一读者是般岳 `axisAutoTrim`（`isSwayTrimLeverAgent`）；
 * · 降配只缩 `DOWNSCALED_INTERACTION_FIELDS`（弹刀/格挡/双反/闪反击数五字段），这支队三个槽全是 0。
 * 输入逐位不变 ⇒ 试算结果必然与基线逐位相同 ⇒ **纯浪费**，且成本是「29 次 × 每次 3~5 轮外层不动点」。
 *
 * ## 口径（判据要保守：只跳过「证明改不动输入」的档）
 *
 * - `hasDownscaleLever`：**任一**可缩字段 > 0 才算有杠杆。全 0 ⇒ 任何 scale 都映射到同一份输入
 *   （`downscaleInteractionCount(0, s) = 0`）⇒ 整条降配扫描可以跳过。**用晚于最小档的判据**：
 *   只要有一个字段 > 0，最小档 `0.0625` 就可能把它舍入成 0 ⇒ 视为有杠杆，照旧扫。
 * - `hasAxisAutoTrimLever`：**队里存在声明了 `axisAutoTrim` 的模块**（能力声明驱动，不认 agentId）。
 *   现在的唯一声明者 = 般岳（`axisSwaySupply` / `axisAutoTrim` 消费方）；别处一律无杠杆 ⇒ 跳过挤压臂。
 *
 * ⚠ 本判据**只能跳过「输入不变」的臂**，不得用来跳过「输入会变但大概没救」的臂——
 * 后者会改落点，而落点是用户口径的产物（见 `docs/ENGINE_PIPELINE_GUIDE.md` §4 坑 19）。
 */
import type { CharacterOperationConfig } from '@/types/resource'
import { getAgentMechanic } from '@/mechanics/registry'
import { DOWNSCALED_INTERACTION_FIELDS } from './feasibilitySearch'

/**
 * 该队是否有「缩交互次数」这个杠杆（任一可缩字段 > 0）。
 *
 * 全 0 ⇒ `runOuterLoop(…, scale)` 与不带 scale 的那次**输入逐位相同** ⇒ 试算必然同结果，
 * 降配扫描 17 档（轴 9 + 非轴 8）可以整块跳过。
 */
export function hasDownscaleLever(characters: ReadonlyArray<Pick<CharacterOperationConfig, typeof DOWNSCALED_INTERACTION_FIELDS[number]>>): boolean {
  for (const cfg of characters) {
    for (const field of DOWNSCALED_INTERACTION_FIELDS) {
      if (Number(cfg[field] ?? 0) > 0) return true
    }
  }
  return false
}

/**
 * 该队是否有「削自动多打」这个杠杆（队里有角色模块声明了 `axisAutoTrim` 的消费方）。
 *
 * 判定走**能力声明**（`axisSwaySupply`，与 `axisAutoTrim` 是同一组声明：能削的前提是模块会读它），
 * 不认 agentId —— 新角色只要声明了这个能力就自动获得挤压臂。
 */
export function hasAxisAutoTrimLever(characters: ReadonlyArray<{ readonly agentId: string }>): boolean {
  for (const cfg of characters) {
    if (getAgentMechanic(cfg.agentId)?.axisSwaySupply) return true
  }
  return false
}
