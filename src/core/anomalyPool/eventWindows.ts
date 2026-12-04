/** 紊乱事件窗口投影：由元素份额与开局空窗计算被覆盖异常的剩余时长。 */
import type { DisorderElementInput } from './helpers'

/**
 * 紊乱覆盖时该元素异常的**剩余时长占比** α（用户 2026-11-17 口径，无滑块、无特殊常数）：
 *
 *   α_e = 1 − 该元素积蓄总量占比
 *
 * 语义：积蓄快的那门会快速紊乱掉别人、自己的 DoT 基本打满（α→0）；积蓄弱的那门刚挂上就被顶掉
 * （α→1，DoT 几乎清零、紊乱吃满 T）。两门势均力敌时自然落到 0.5——**不是常数，是占比的推论**。
 * 缺 totalBuildUp 的元素回落按触发次数占比。
 *
 * 不变式（这条是修双计的关键）：一次异常实例「已跳 DoT 秒数 + α·d = d」，
 * 所以 DoT 与紊乱的 T 加起来永远等于该实例的总时长。
 */
export function disorderRemainingFraction(elements: DisorderElementInput[], element: string): number {
  const useBuild = elements.every((e) => Number(e.totalBuildUp ?? 0) > 0)
  const weightOf = (e: DisorderElementInput) => (useBuild ? Number(e.totalBuildUp ?? 0) : Math.max(0, e.triggerCount))
  const total = elements.reduce((s, e) => s + weightOf(e), 0)
  if (!(total > 0)) return 0.5
  const mine = elements.filter((e) => e.element === element).reduce((s, e) => s + weightOf(e), 0)
  return Math.min(1, Math.max(0, 1 - mine / total))
}

/**
 * **紊乱单次结算用的 T（秒）= 被覆盖异常在紊乱时刻的剩余时长**（单一出口）。
 *
 * 构成 = `完整时长 × α_e` **再减去开局空窗**（用户口径 2026-11-29）：
 * > 「在紊乱队中计算紊乱的结余 t 和 dot 的 t 通常是总异常时间，
 * >   但此处就需要减去第一次这个首次进入时间和尾部浪费时间（不知道咋建模，大概是丢 0-10s 的 dot）」
 *
 * 为什么是「减」而不是「乘覆盖率」：α_e 描述的是**被覆盖时**还剩多少（份额），
 * 开局空窗描述的是**这管异常从一开始就没能覆盖到**的那几秒（绝对秒数）。
 * 两者维度不同，混成一次乘法会把「份额」和「秒」揉在一起。
 *
 * 位置取在**第一个异常实例**上（减 secs），其余实例保持 α·d：
 * 空窗只发生在开局，后面每管都是紧接上一管挂上的，不存在同样的空白。
 * ⇒ 这里对 `events` 的分摊按「每管均匀」处理（空窗 secs 只从 `α·d` 里扣一次，
 *    再平摊到该元素全部紊乱事件上），而不是把整段空窗乘进每一次紊乱。
 *
 * 不变式：`T ∈ [0, 完整时长]`。扣除后可能变负 ⇒ clamp 到 0（不乱扣）。
 * 有风属性时恒为 0 扣减（与 `calcCoverage` 的门控同源：乱流已经把异常吃满）。
 */
export function disorderRemainingTime(
  elements: DisorderElementInput[],
  element: string,
  fullDuration: number,
  openingGapSeconds: number,
  hasWindChar: boolean,
): number {
  const gap = hasWindChar ? 0 : Math.max(0, Number(openingGapSeconds) || 0)
  if (gap <= 0) return fullDuration * disorderRemainingFraction(elements, element)
  // 空窗是**整场一次**的开销：摊到该元素的**全部异常实例**上，每管少 gap/N 秒。
  // ⚠ 分母必须是 triggerCount（实例数），不是紊乱事件数——紊乱事件只是其中被顶掉的那几次，
  //   用后者会把 20s 的空窗摊成每管 10s，直接把 T 扣到 0（实测过，见本文件 2026-11-29 注）。
  const mine = elements.filter(e => e.element === element)
  const instances = mine.reduce((a, e) => a + Math.max(0, Number(e.triggerCount) || 0), 0)
  const n = Math.max(1, instances)
  const effectiveDuration = Math.max(0, fullDuration - gap / n)
  // 有效时长先缩，再按 α 取剩余——不是「α·d 再减 gap/n」：
  // 后者会按 1:1 扣秒数，而 α 描述的是剩余**份额**，总时长缩水时剩余也等比缩。
  return effectiveDuration * disorderRemainingFraction(elements, element)
}

