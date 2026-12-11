/**
 * 外层求解与结算共享的「装得下 / 末窗截短」判据。
 *
 * 这里是纯函数叶子：既被外层不动点使用，也被命座前沿与最终覆盖率使用，
 * 避免 outerLoop ↔ solveTeam 为共享口径形成运行时循环依赖。
 */
import { axisOverlapBySlot, netFrontlineOccupation, slotNetFrontline } from '@/core/resource/timeOccupation'
import { probeFlag } from '@/core/probeTrace'
import type { StunPoolResult, TeamResourceResult } from '@/types/resource'
import type { CalcRoundResult } from './roundResult'

/**
 *只计整行都在窗外产失衡的前台动作，不把伤害份额当作时长份额。把本槽的合轴抵扣
 * 全部让给这些行，再取各槽最大值：即使队友完全并行，也至少需要这么久。
 */
export function minimumOutsideStunSeconds(rr: TeamResourceResult, pool: StunPoolResult): number {
  const outside = new Set<string>()
  const alsoInside = new Set<string>()
  for (const row of pool.contributions) {
    const key = row.slot + ':' + row.moveId
    if (row.inAxisFraction > 0) alsoInside.add(key)
    else if (row.effectiveStun > 0) outside.add(key)
  }
  const overlap = axisOverlapBySlot(rr.axisOverlapByAction)
  let minimum = 0
  for (const c of rr.characters) {
    const rows = c.executions.filter(row => {
      const key = c.slot + ':' + row.moveId
      return outside.has(key) && !alsoInside.has(key)
    })
    const net = slotNetFrontline(rows, overlap[c.slot] ?? 0, c.timeAllocation.comboAlignCredit).net
    minimum = Math.max(minimum, net)
  }
  return minimum
}

/**
 * 轴退化判据容差（秒）：收敛后仍留 ~2s 合轴可覆盖的量化残差（与 timeLedger 测试口径一致）。
 *
 * ⚠ **从本文件引用，不许在别处复制字面量**（规则 11）：`cinemaUpliftFrontier` 的钉 K 扫描用它判
 * 「这一轮排得下吗」，与环退出结算（kStar）、轴退化、非轴降配是**同一把尺**。
 */
export const AXIS_FALLBACK_TOLERANCE_SEC = 2

/**
 * **待装补齐**（⑥″，2026-09-19）：般岳补齐（轴自动补齐 / 保底4喧响补弹刀）是反馈线程——本轮算出的 `interactionTopUp`
 * 要到**下一轮**才装进计划。外层落进环时，「输入补齐 = 0、本轮才算出要补 N 次」的成员计划看似最贴预算，实则少装了它自己
 * 声明的补齐（般岳厚轴 4-环实测：179.2s 的计划装上 46.66s 补齐是 225.9s；保底4喧响 2-环：180.0s 的计划少装 7 弹刀 16.3s）。
 * 待装 = 本轮补齐时长 − 上一轮（= 本轮输入）补齐时长，取正；stable 停点两轮相等 ⇒ 0，对已收敛的队零影响。
 * 环内选点、轴退化判据、非轴降配的净占用**都**按「计划 + 待装」算。
 * 2-环根因（CC-296 实测）：补齐缺口按「已含本轮补齐弹刀喧响」的 decibelHave 算 ⇒ 装 N → 算 0 → 装 N。
 * ⚠ 别用「补齐量单调夹住上一轮」根治：模块按 215/弹刀估，实测 ≈291/弹刀，夹住 = 锁死首轮超补（1471 锚 12→20 弹刀），
 *   见 docs/mcp-stun-dual-source.md §24.135；要根治应改割线步（用实测 Δ喧响/Δ弹刀）。
 *
 * 提升到模块级（唯一目的 = 让 `candidateFitsBudget` 与升命座扫描共用同一份）：字面量算式**一字未改**。
 */
export function pendingTopUpSecondsOf(x: CalcRoundResult, prev: CalcRoundResult | null): number {
  return Math.max(0, x.interactionTopUp.requiredSeconds - (prev?.interactionTopUp.requiredSeconds ?? 0))
}

/**
 * **这一轮排得下吗**——环退出结算（kStar 成员扫描 / 二分回落）与 `cinemaUpliftFrontier` 的钉 K 扫描
 * 共用的**唯一**可行性判据（规则 11：跨文件常量/算式只从单一来源引用）。
 *
 * 口径 = 净占用（`netFrontlineOccupation`，**计划本身**）+ 待装补齐 ≤ `effTime + AXIS_FALLBACK_TOLERANCE_SEC`。
 *
 * ⚠ **不含**「池撑得住 K」（`floor(continuousStunCount) ≥ K`）那一条：那是**自洽**判据，与本条（**装得下**）
 * 是两把不同的尺，调用方必须两条都过。本函数只回答后者。
 * ⚠ 别把它替换成 `stageResolveFeasibility` 的 `netOf`（只算计划、不含待装补齐）：那也是对的，但它判的是
 * **轴退不退化**（见该处 `@fact engine:轴可行性/净占用`），不是「这个候选 K 装不装得下」。
 */
export function candidateFitsBudget(
  x: CalcRoundResult,
  prev: CalcRoundResult | null,
  effTime: number,
): boolean {
  if (!x.resourceResult) return false
  return netFitsBudget(netFrontlineOccupation(x.resourceResult), pendingTopUpSecondsOf(x, prev), effTime)
}

/**
 * 「`net + 待装补齐 ≤ effTime + 容差`」的**字面算式**（唯一一处：`candidateFitsBudget` 与
 * `cinemaUpliftFrontier` 的钉 K 扫描都经由它 ⇒ 两处不可能各写一把尺）。
 *
 * 为什么单独拆出来：钉 K 扫描手里是 `TeamResourceResult`（`calc.resourceResult.value`）而不是
 * `CalcRoundResult`，且它跑的是**稳定停点**（`prev = null` ⇒ 待装补齐 = 0）。
 * 曾经把 `TeamResourceResult` 当 `CalcRoundResult` 传进去 ⇒ `!x.resourceResult` 恒真 ⇒
 * **每个点都判不可行**（实测 `auto-1591` C0 的 K0 net=178.37 也报 `fits=false`），
 * 前沿扩展静默退化成「永远不扩展」。本函数让那个错误在类型上不可能再犯。
 */
export function netFitsBudget(net: number, pendingTopUpSeconds: number, effTime: number): boolean {
  return net + pendingTopUpSeconds <= effTime + AXIS_FALLBACK_TOLERANCE_SEC
}

/**
 * **交付时末窗被时钟截短的秒数**（连续失衡 `docs/mcp-cinema-interval-uplift.md` §5.9 ⑧ + 本卡结算侧）。
 *
 * 两笔成因不同、表征相同的截断，**共用这一条通道**（规则 11：三处读者只此一份算式）：
 * - 装配溢出 `overflowSeconds`（必要行排不下 ⇒ 砍招式，A10 已进默认）；
 * - 攒条截短 `convergence.stunContinuityClip`（满条开出第 K 窗、但窗外攒条时间不够 δ 秒）。
 *
 * 取 **max 而不是相加**：两者都是「末窗到底还剩几秒」的估计，相加会把末窗压成负数。
 * 上限 = **一窗**（不是 K 窗）：时间轴只把最后一窗缩短并钳到 0 ⇒ 一窗最多丢 W 秒。
 *
 * 读者：`solveTeam` 的轮内两趟 `clampClip` + 覆盖率最终口径、展示侧
 * `useResourceCalc#a10LastWindowClipOf`（显示必须与引擎同值，否则屏幕上会出现一个引擎没算的完整末窗）。
 */
export function deliveredStunWindowClip(
  rr: Pick<TeamResourceResult, 'overflowSeconds' | 'convergence'>,
  windowDuration: number,
  enabled = true,
): number {
  const cap = Math.max(0, windowDuration)
  const assembly = Math.min(Math.max(0, rr.overflowSeconds ?? 0), cap)
  if (!enabled) return assembly
  return Math.max(assembly, Math.min(Math.max(0, rr.convergence.stunContinuityClip ?? 0), cap))
}

/**
 * **连续失衡进结算侧的开关**（`PROBE_STUN_CONT_TRUNC`，与 A10 的 `PROBE_STUN_CLIP_ITER` 同一习语）。
 *
 * 回退 = `PROBE_STUN_CONT_TRUNC=off` ⇒ kStar 判据不多认「δ < W 可行」、交付不写
 * `stunContinuityClip`、末窗截短退回只看装配溢出 ⇒ **逐位等于改动前**（对拍/探针用）。
 *
 * ⚠ 默认**开**（2026-11-07 第七轮：全库 delta 实测后定的，见 `.zc/perf/PREDICTION-continuous-engine.md`
 * 的实测对账表）。判据 `continuityTruncation.test.ts` 的负控用 `=off` 复现改动前的读数。
 */
export function continuityTruncEnabled(): boolean {
  return probeFlag('PROBE_STUN_CONT_TRUNC') !== 'off'
}

/**
 * **稳定停点入口门开关**（`PROBE_STUN_STABLE_BAND`，默认**开**；`=off` 逐位退回改动前）。
 *
 * 做什么：让自由收敛到 `stable(K0)` 的队也跑一次「向上试一格 `K0+1`」的截短结算
 * （旧门只认 `outerExit === 'cycle'`，105 预设里 100 支是 stable ⇒ 带宽下端的缓坡进不来）。
 *
 * ## 默认**开**（2026-11-08 用户裁决）
 *
 * 用户逐字：「下降无所谓啊，又没人说现在才是标准的。下降后明天改个东西又要变呢。」
 * ⇒ **不把「改动前那套数」当金标准**。本卡选的是「按机制兑现」而不是「保住今天的读数」：
 * 带宽下端的缓坡要进来，就必须让这些队真的多开一窗、按 δ 截短兑现，
 * 代价是 3 支队的伤害下降（不是算错，是机制说了它更差）。
 *
 * ### 已知的 3 条下降（如实留痕，不掩盖）
 * 全库 A/B：25 队 K 上升、**3 队伤害下降**：
 * `auto-1611-1361-1211` −5.76%、`auto-1611-1141-1211` −15.40%、`auto-1611-1571-1211` −9.81%。
 * 根因是**结构性**的：`solveTeam` 的 `CalcRoundResult` 只有资源面、**读不到伤害**
 * ⇒ 结算层只能按「K 大就是好」上扫，而这 3 支队的「多开一窗」会把一个整行技能挤掉
 * （实测 `auto-1611-1141-1211` slot1 `ex 9→8`、nec 23.48→25.98，即既有注释点名的
 * 「葬血强袭整行消失、伤害反而更低」同族）。
 * 钉 K 探针实证（`.zc/perf/pinVsDelivered.json`）：这 3 支「钉 K+1」**本身就低于**「钉 K」——
 * `auto-1611-1361-1211` 钉K5 22.36M > 钉K6 21.30M；`auto-1611-1141-1211` 钉K5 20.33M > 钉K6 18.32M。
 *
 * ### 仍然开着的理由（用户裁决 = 「今天的数不是标准」）
 * 这 3 条的差不是判据错，是**同一个物理模型的诚实结果**：K+1 窗确实分不到足够时长，
 * 多出来的那窗会挤掉一行技能。要同时保住「缓坡连续」和「这 3 队不降」，
 * 唯一干净的路是**交付层按伤害 argmax**（现在只有分析层 `cinemaUpliftFrontier#pickDelivery` 会做，
 * 引擎自身的自由收敛结果没有这一层）—— 那是另一张卡，不在本条塞。
 *
 * 回退 = `PROBE_STUN_STABLE_BAND=off`（逐位退回改动前，判据⑩ 的负控用它）。
 * 探针：`.zc/perf/stableBandAB.probe.perf.ts`（全库 A/B）、`.zc/perf/pinVsDelivered.probe.perf.ts`（钉 K 对照）。
 */
export function stableBandEnabled(): boolean {
  return probeFlag('PROBE_STUN_STABLE_BAND') !== 'off'
}
