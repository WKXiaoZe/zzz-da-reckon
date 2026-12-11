/**
 * 外层失衡不动点求解器（Vue 无关）。
 *
 * 负责 runOuterLoop 的完整实现：轮次迭代、2-循环/长环规范停点、容量与残痕
 * 自洽结算。S3 可行化与最终覆盖率仍由 solveTeam 编排；共享判据在
 * stunWindowDelivery，单轮计算由调用方注入。
 */
import { TIME_BUDGET_TOLERANCE_SECONDS } from '@/core/resource'
import { netFrontlineOccupation } from '@/core/resource/timeOccupation'
import { continuousStunClip, continuousStunCount, withStunCount, withStunCountRebuilt } from '@/core/stunPool'
import { stunWindowFraction } from '@/core/effectiveTime'
import { buildStunTimeline, realizeStunWindows } from '@/core/stunTimeline'
import type { OuterExit, ResourceCalcConfig } from '@/types/resource'
import { GASH_PER_LAYER, collectSharpenGashClaims, collectTeamMaimCount } from '@/mechanics/gashMaim'
import type { GashPoolClaims } from '@/mechanics/gashMaim'
import { initialCalcRoundThreads } from './roundThreads'
import { findOuterLongCycleLag, isOuterTwoCycle, moduleFeedbackSignature, outerFeedbackSignature, pickOuterCycleMember } from './outerCycle'
import { probeFlag, probeKey, probePush } from '@/core/probeTrace'
import type { createRunCalcRound } from './convergence'
import type { CalcRoundResult } from './roundResult'
import {
  AXIS_FALLBACK_TOLERANCE_SEC,
  candidateFitsBudget,
  continuityTruncEnabled,
  minimumOutsideStunSeconds,
  pendingTopUpSecondsOf,
  stableBandEnabled,
} from './stunWindowDelivery'

/**
 * 失衡次数 ↔ 资源池（连携=每失衡连携×失衡次数）↔ 失衡池 外不动点迭代上限。
 * 2026-08-24 实证（南宫羽C6+踉跄失衡延长+3s）：窗口延长加强「窗口↑→前台预算↓→失衡值↓→
 * 失衡次数↓」负反馈，整数边界间呈阻尼震荡（振幅≈×0.55/轮），12 轮不够落定 → 提到 20；
 * 收敛后结果不变，只多花极少数非收敛场景的轮次成本。
 */
const MAX_OUTER_ITER = 20
/**
 * 外层失衡次数的量化容差（判稳 / 真 2-循环 / 长环同相位比对 / 环内选点共用）。
 * 小数失衡的浮点比较容差，同相位判据见 resourceCalc/outerCycle.ts。
 */
const OUTER_STUN_TOLERANCE = 0.05

type RunCalcRound = ReturnType<typeof createRunCalcRound>

export interface OuterLoopContext {
  runCalcRound: RunCalcRound
  lockedStunCount: number
  stunWindowDur: number
  stunEffTime: number
  resourceConfig: ResourceCalcConfig
  /** 缺省 clip 必须晚绑定：solveTeam 的轮内两趟会在后续调用前更新它。 */
  defaultStunLastWindowClip: () => number | undefined
}

/** 创建一次队伍求值所使用的外层求解函数；所有可变状态都留在本次闭包调用内。 */
export function createOuterLoopSolver(ctx: OuterLoopContext) {
  const { runCalcRound, lockedStunCount, stunWindowDur, stunEffTime, resourceConfig, defaultStunLastWindowClip } = ctx
  /** Σ前台行净占用（扣轴内合轴节省 + 招式合轴抵扣，max 不叠加；与 iterate 平A池、
   *  teamCompare.actionTimeTotal 同口径，单一事实源 netFrontlineOccupation） */
  const frontlineTotalOf = (r: CalcRoundResult): number => {
    if (!r.resourceResult) return 0
    return netFrontlineOccupation(r.resourceResult)
  }
  /**
   * **待装补齐**（⑥″，2026-09-19）：般岳补齐（轴自动补齐 / 保底4喧响补弹刀）是反馈线程——本轮算出的 `interactionTopUp`
   * 要到**下一轮**才装进计划。外层落进环时，「输入补齐 = 0、本轮才算出要补 N 次」的成员计划看似最贴预算，实则少装了它自己
   * 声明的补齐（般岳厚轴 4-环实测：179.2s 的计划装上 46.66s 补齐是 225.9s；保底4喧响 2-环：180.0s 的计划少装 7 弹刀 16.3s）。
   * 待装 = 本轮补齐时长 − 上一轮（= 本轮输入）补齐时长，取正；stable 停点两轮相等 ⇒ 0，对已收敛的队零影响。
   * 环内选点、轴退化判据、非轴降配的净占用**都**按「计划 + 待装」算。
   * 2-环根因（CC-296 实测）：补齐缺口按「已含本轮补齐弹刀喧响」的 decibelHave 算 ⇒ 装 N → 算 0 → 装 N。
   * ⚠ 别用「补齐量单调夹住上一轮」根治：模块按 215/弹刀估，实测 ≈291/弹刀，夹住 = 锁死首轮超补（1471 锚 12→20 弹刀），
   *   见 docs/mcp-stun-dual-source.md §24.135；要根治应改割线步（用实测 Δ喧响/Δ弹刀）。
   */
  const pendingTopUpSeconds = (x: CalcRoundResult, prev: CalcRoundResult | null): number => pendingTopUpSecondsOf(x, prev)
  /** 试算净占用（探针用；`resourceResult` 缺失时 0，与 `frontlineTotalOf` 同口径） */
  function resourceResultSafeNet(x: CalcRoundResult): number {
    return x.resourceResult ? netFrontlineOccupation(x.resourceResult) : 0
  }
  /**
   * 跑完整外层不动点。forceNoAxis = 轴退化重算（用户口径 2026-08：轴的资源需求
   * （喧响/嗔火/轴内块 × 窗口数）超出时间预算 → 必要时间 > 战斗时间 → 该轴不可操作
   * （需 boss 秽盾等外界环境才打得成）→ 退化为一般轴（不注入轴块/连携覆盖/自动补齐）重算）。
   */
  /**
   * @param stunLastWindowClip **A10 轮内两趟**（2026-11-01 稳定化）：本次整轮求值用的**末窗时钟截短秒**
   *   （= pass1 的 `resourceResult.overflowSeconds`）。undefined ⇒ 不截短（逐位不变）。
   *   为什么不再用线程滞后注入：滞后 = 本轮轴栈按**上一轮**溢出重排，而本轮溢出已变 ⇒
   *   `auto-1051-1141-1451` K 6→5 双稳态（`zzIso`：stackOnly 就 6→5）。轮内两趟把「测溢出 → 用它重排」
   *   放进同一轮，clip 在整次求值内恒定 ⇒ 没有滞后通道。
   */
  return function runOuterLoop(forceNoAxis: boolean, interactionScale?: number, interruptTopUp?: boolean, axisAutoTrim?: number, overrideLock?: number, stunLastWindowClip: number | undefined = defaultStunLastWindowClip(), warmStartOut?: CalcRoundResult): { out: CalcRoundResult; outPrev: CalcRoundResult | null; outerRounds: number; outerConverged: boolean; outerExit: OuterExit; outerCyclePickedEarlier: boolean; capacityResolved: boolean } {
    /**
     * 有效锁定值：`overrideLock` 优先（连续失衡「按时间可容纳次数重跑」用，2026-10-20）。
     * 缺省 undefined ⇒ 与原来逐位相同（读用户配置的 `lockedStunCount`）。
     */
    const effLock = overrideLock ?? lockedStunCount
    const warm = resourceConfig.balancedFastApproximation ? warmStartOut : undefined
    let stunCount = effLock >= 0 ? effLock : (warm?.stunPool.stunCount ?? 0)
    /** CC-418：`MAX_OUTER_ITER ≥ 1` ⇒ 循环体至少执行一次、首轮即赋值（runCalcRound 无 null 出口），故可定赋值断言。 */
    let out!: CalcRoundResult
    let threads = warm
      ? { ...warm.threadsNext, anomalyDecibelBonus: warm.anomalyPool.perSlotBonus }
      : initialCalcRoundThreads()
    let prevFeedbackSignature: string | null = null
    /** 上一轮输入 x[k-1]：与本轮推导的 x[k+1] 比较，首轮没有候选。 */
    let prevStunValue: number | null = null
    /** 已完成轮次的反馈快照（二周期/长周期共用），不包含当前轮。 */
    const outerSigHistory: string[] = []
    /** 与 `outerSigHistory` 同步的 `stunCount` 历史（同相位比对用）。 */
    const outerStunHistory: number[] = []
    /** 与上面两个历史同步的每轮结果（cycle 规范停点选点用；轮数 ≤ MAX_OUTER_ITER，持有引用不复制） */
    const outerOutHistory: CalcRoundResult[] = []
    /** 与 `outerStunHistory` 同步的每轮**输出**失衡次数（= 下一轮输入；环内成员失衡自洽度用） */
    const outerNextHistory: number[] = []
    let outerCyclePickedEarlier = false
    /**
     * 环内停点选点（R37-J5 ⑥，用户裁决 2026-09-19「治本」；⑥′ 同日二次校准，见 docs/mcp-debt2-blade1-feasibility-v4.md §19）。
     * 外层不动点落进 2-循环 / 长环时，成员在失衡次数上互为映射、都「合法」，旧实现返回碰巧最后算的那轮
     * ⇒ 同一支队默认口径 −1.4s 超预算 / +3.7s 留白两个落点全看运气（auto-1431-1341-1311 实测）。
     * 用户口径「循环算到最后应只溢出一点或不溢出」⇒ 环内按判据取点，判据按序：
     *   ① **失衡自洽度** |输出 next − 输入 stunCount| 最小（容差 `OUTER_STUN_TOLERANCE`，与判稳/判环同源）——
     *      外层循环的目的就是失衡不动点，离不动点最近的成员才是环的规范代表。⑥ 首版只看时间自洽度，实测被两类成员骗过：
     *      - **反馈线程滞后成员**：般岳厚轴 4-环里「输入补齐=0、本轮才算出要补 20 弹刀/24 双反」的那轮前台 179.2s
     *        看似最贴预算，实则它的计划根本没装自己要的补齐（装上是 259.6s）⇒ 误判轴可操作、轴退化不触发；
     *      - **冷启动 0 窗成员**：2-环 0 ↔ 1.02 里 k=0（0 个失衡窗、窗内内容全缺席）前台 179.999 vs k=1 的 179.996，
     *        差 0.003s 就被判「更自洽」⇒ 落点变成没有失衡窗的计划（1431013 次数 16.6→7.3）。
     *      2-循环两成员的失衡自洽度恒相等（互为映射）⇒ 该判据只在长环上分高下；
     *   ② **时间自洽度** |预算 − Σ物化净占用| + 装配截断秒数 最小，**差 ≤ `AXIS_FALLBACK_TOLERANCE_SEC`（2s，
     *      合轴可覆盖的量化残差、轴退化同源容差）视为同级**——动态合轴（R37-J5 ①）把超必要队的前台一律吸收到 ≈预算，
     *      成员间时间差常落在 1e-3 量级，⑥ 首版的 1e-9 容差等于重新掷骰子；
     *   ③ 同级取最后一轮（与旧行为一致 ⇒ 对既有 stable / 未分出高下的 cycle 队逐位零影响）。
     * 选点纯函数见 outerCycle.ts#pickOuterCycleMember。
     */
    type OuterCycleMember = { out: CalcRoundResult; prev: CalcRoundResult | null; stunIn: number; next: number }
    const timeInconsistencyOf = (m: OuterCycleMember): number => {
      const r = m.out
      if (!r.resourceResult) return Number.POSITIVE_INFINITY
      return Math.abs(stunEffTime - (frontlineTotalOf(r) + pendingTopUpSeconds(r, m.prev))) + (r.resourceResult.convergence.timeTruncatedSeconds ?? 0)
    }
    /**
     * 终局整数化后的环成员离散自洽度（2026-09-20，叶瞬光 integer-finalize 配套）。
     *
     * 为什么需要它：终局整数化把「资源推导的离散触发次数」（照影/喧响进轮）在收敛后 floor，
     * 于是环成员之间差**一整次离散动作**（叶瞬光实测 C1 短轴：`dec=3/tot=12/net=178.24/截断 11.0s`
     * ↔ `dec=2/tot=11/net=178.84/截断 0`）。两个成员在失衡维度上完全相等（`stunIn` 都是 0、
     * `next` 都是 0），在时间维度上只差 2.6s —— 而 `timeInconsistencyOf` 的 **2s 同级容差**
     * （`AXIS_FALLBACK_TOLERANCE_SEC`，为「动态合轴把前台一律吸收到 ≈预算」设计）恰好把这一整次
     * 动作的差别抹平，取点退回「最后一轮」⇒ 报 12（高估，那 11s 实际装不下被截断）。
     *
     * 判据 = **截断秒数为零的成员优先**（装得下 > 装不下），再用截断量本身做次级排序。
     * 这是「离散动作只兑现装得下的部分」的直接表达，与 `@fact agent:1431/终局整数化` 同源；
     * 对没有终局整数化的队，环成员通常共享同一截断量（差 ≤ 量化残差）⇒ 逐位零影响。
     */
    const discreteInconsistencyOf = (m: OuterCycleMember): number => {
      const r = m.out
      if (!r.resourceResult) return Number.POSITIVE_INFINITY
      return r.resourceResult.convergence.timeTruncatedSeconds ?? 0
    }
    /** 选中成员的前一轮结果（= 它的输入线程来源；轴退化判据用它算「还没装进计划的补齐量」） */
    let outPrev: CalcRoundResult | null = null
    /**
     * 最近一次环内选点的成员集合。**kStar 结算直接用它**（见 capacity 块）：每个成员都是一次
     * 「按 K 排窗」的实测（K = 它前一轮的池次数，池 = 它的输出），所以「哪个 K 自洽」不必再求值。
     */
    let lastCycleMembers: OuterCycleMember[] = []
    /**
     * **必要招式优先**（用户口径 2026-11-10，逐字：「必要强力招式挤占可以变化的可选平A时间」）。
     *
     * 纯反馈环里两个成员**都不自洽**（本轮输入反馈 ≠ 本轮输出反馈 —— 失衡已静止，残痕/愿火两个整数
     * 台阶互相追，实测钉 26 出 28、钉 28 出 26，环里没有不动点）时，取**必要时间更大**的那相：
     * 多发的那一次聚锋/长暗/永昼是真实打得出的强力招式，被挤掉的只能是可变的平A时间。
     * 既有 `pickOuterCycleMember` 的判据（零窗 / 可行 / 截断 / 时间自洽）在两相完全相同时会落到
     * 「最后一轮」，与这条口径无关 ⇒ 这里只在「选中成员不自洽」时介入。
     *
     * ⚠ 有任一自洽成员 ⇒ 原样返回既有选点，不改任何既有环的落点。
     */
    const pickNecessaryPriority = (members: OuterCycleMember[], picked: CalcRoundResult): CalcRoundResult => {
      const inconsistent = (r: CalcRoundResult) => moduleFeedbackSignature(r.threadsApplied.moduleFeedback) !== moduleFeedbackSignature(r.threadsNext.moduleFeedback)
      if (!inconsistent(picked)) return picked
      const necessaryOf = (r: CalcRoundResult) => r.resourceResult.characters
        .reduce((a, c) => a + Math.max(0, Number(c.timeAllocation.necessaryTime)), 0)
      /**
       * 池不变量：全队毁伤次数 ≤ floor(Σ残痕点数 / 600)。这是「毁伤只能花攒出来的层」的直接表达
       * （`gashMaimDualPipeline.test.ts` 一直在守它）。环里的成员靠**上一轮**申报拿层 ⇒ 有的成员会
       * 违反它（打出比本局攒到的更多的毁伤）⇒ 这种成员不能当停点，哪怕它的必要时间更短。
       * 单锋御（申报 < 2 槽）没有跨槽不变量 ⇒ 恒可行。
       */
      const poolFeasible = (r: CalcRoundResult): boolean => {
        const claims = collectSharpenGashClaims(r.resourceResult.characters)
        if (!claims) return true
        const points = Object.values(claims).reduce((a, c) => a + c.points, 0)
        return collectTeamMaimCount(r.resourceResult.characters) <= Math.floor(points / GASH_PER_LAYER)
      }
      const feasible = members.filter(m => poolFeasible(m.out))
      if (feasible.length === 0) return picked
      let best = feasible[0]!.out
      let bestNecessary = necessaryOf(best)
      for (const m of feasible) {
        const nec = necessaryOf(m.out)
        if (nec > bestNecessary + 1e-9) { best = m.out; bestNecessary = nec }
      }
      return best
    }
    const pickCanonical = (all: OuterCycleMember[]): CalcRoundResult => {
      lastCycleMembers = all
      /**
       * ⓪ **零窗成员不参选**（⑥″，2026-09-19 吸收上限落地时实测）：输入 stunCount ≈ 0（冷启动首轮 / 时间充足性约束把
       * 次数钳到 0 的那轮，计划里一个失衡窗都没有）的成员是瞬态——失衡是积蓄的结果不是玩家的选择，只要环里还有带窗成员，
       * 零窗成员就不能当规范停点。反例：1431/1481/1311 默认口径 0 ↔ 1.02 的 2-环，上限 0.4 后 1 窗成员截断 4.4s
       * （时间自洽度 8.6 vs 0.001）⇒ 光看时间会再次落到「没有失衡窗」的计划（1431013 次数 16.6→7.3）。
       * 门槛 = 判稳容差（≈0），**不是** 1：小数失衡（如 0.84 窗）是合法状态，按 1 划线会把 agent:1301 一类 0.84 ↔ 1.82 的环
       * 误判成「零窗 vs 带窗」而改落点。全员零窗（真 0 失衡队）时照旧全体参选。
       */
      // ⓪″ CC-153（第 176 轮，CC-150 残差的对称侧）：physical 下「池 < 读入」的成员不可行——引擎按读入 K（= 成员前一轮池
      // `m.prev.stunPool`，即 `threads.prevPoolStunCount`）分配了 K 个窗，池却撑不住（实测 yixuan-trigger-lucia 读入 4 → 池 3，
      // 资源行连携 4 / 池与轴栈 3）。判据在纯函数 outerCycle.ts#pickOuterCycleMember ⓪″；这里只算 `feasible`（非 physical 不传）。
      // 同理 physical 下 ⓪ 零窗判据的「窗数」= 读入 K（`windowsIn`），不是规划值 stunIn（实测 auto-1401-1511-1411 可行成员读入 2、规划 0.015）。
      const physical = resourceConfig.stunPlanProjection === 'physical'
      const feasibleOf = (m: OuterCycleMember): boolean | undefined => {
        if (!physical) return undefined
        const kIn = m.prev?.stunPool.stunCount
        const pool = m.out.stunPool.stunCount
        return kIn === undefined || pool >= kIn
      }
      const picked = pickOuterCycleMember(
        all.map(m => ({ stunIn: m.stunIn, next: m.next, disc: discreteInconsistencyOf(m), time: timeInconsistencyOf(m), feasible: feasibleOf(m), windowsIn: physical ? m.prev?.stunPool.stunCount : undefined })),
        { stun: OUTER_STUN_TOLERANCE, disc: TIME_BUDGET_TOLERANCE_SECONDS, time: AXIS_FALLBACK_TOLERANCE_SEC },
      )
      const best = all[picked.index]
      if (picked.pickedEarlier) outerCyclePickedEarlier = true
      outPrev = best.prev
      return best.out
    }
    let outerRounds = 0
    let outerConverged = false
    let outerExit: OuterExit = 'maxIter'
    /** 末轮自己的失衡输入（残痕自洽结算要在同一帧重跑，2026-11-10） */
    let lastStunIn = 0
    // 净失衡迭代（用户 Excel 口径）：覆盖率由上一轮失衡次数得出，非失衡占比缩放全来源净失衡，
    // 时间预算把超出的残失衡折成小数——正反馈被全局负反馈对抗，收敛到静止
    for (let k = 0; k < MAX_OUTER_ITER; k++) {
      outerRounds = k + 1
      // 锁定次数（用户明确意图）不走净失衡缩放与小数截断，仍用原始池计数
      // 2026-10-20 round 20：判据改读 **effLock**（= overrideLock ?? lockedStunCount）——
      // 「按次数重跑」（kStar 结算）同样是「次数已定」，必须走锁定分支；否则重跑出来的不是
      // 「按 K 打一整轮」而是又一条发散迭代（实测只传 overrideLock 时池仍回弹）。
      const locked = effLock >= 0
      // CC-418：runCalcRound 无 null 出口（CC-417 删空失衡池 null 后，剩余守卫与 calcOutput 同条件不可达），
      // 原「null 轮 ⇒ threadsAfterNullRound 回退 + 签名清空 + continue」分支随之删除。
      out = runCalcRound(stunCount, threads, { forceNoAxis, interactionScale, interruptTopUp, axisAutoTrim, stunLastWindowClip })
      lastStunIn = stunCount
      const t = out.threadsNext
      /**
       * ===== 步 4 实验（`PROBE_STUN_NEXT=trace`）：喂给下一轮计划的窗数改用**轴栈实测兑现窗数** =====
       *
       * 用户 2026-10-25 逐字：「你无法打出 7 个窗啊……连携次数看你的离散失衡怎么做的，
       * 你如果是按照时间截断轴模式，那就可以看**残疾轴在这时间前打了几个失衡**。非轴另算。」
       *
       * 一窗算不算数不再是 `floor(净失衡值 / b)` 的整数跳变，而是**这一窗实际打进去多少**
       * （`core/stunTimeline.ts#realizeStunWindows` = Σ 每窗填充率），**小数原样喂回去**：
       * 外不动点迭代的是连续量 ⇒ §0 的「按 4 排 ⇄ 按 5 排」双稳态从根上消失。
       * 非轴队没有轴栈轨迹（`hasTrace=false`）⇒ 退回池的整数次数（用户「非轴另算」）。
       */
      const realizedWindowsOf = (r: CalcRoundResult): number => {
        const realization = realizeStunWindows(buildStunTimeline({
          stunCount: r.stunPool.stunCount,
          windowDuration: stunWindowDur,
          effectiveTime: stunEffTime,
          windows: r.axisStack?.windowTrace,
        }))
        return realization.hasTrace ? realization.realizedWindows : r.stunPool.stunCount
      }
      const rawNext = probeFlag('PROBE_STUN_NEXT') === 'trace' && stunWindowDur > 0 && stunEffTime > 0
        ? realizedWindowsOf(out)
        : out.stunPool.stunCount
      // 净失衡缩放 + 时间可行性截断：非失衡占比缩放全来源净失衡，超出可容纳窗口数的残失衡按残差时间系数折成小数
      let next = rawNext
      if (!locked && stunWindowDur > 0 && stunEffTime > 0) {
        const coverage = stunWindowFraction(stunCount, stunWindowDur, stunEffTime)
        next = rawNext * (1 - coverage)
        const maxFull = Math.floor(stunEffTime / stunWindowDur)
        if (next > maxFull) {
          const residualFactor = stunEffTime / stunWindowDur - maxFull
          const excess = next - maxFull
          next = maxFull + Math.min(Math.max(0, excess), residualFactor)
        }
      }
      // 非失衡时间充足性约束：失衡次数过高时，角色的必做动作（回能/强特/喧响）时间
      // 会被挤到没有足够非失衡时间去执行，打法循环本身就不成立。
      // 收敛到非失衡时间 ≥ 该轮实际必要时间（含链的保守上界，但安全）。
      if (!locked && stunEffTime > 0 && stunWindowDur > 0) {
        const totalNecessary = out.resourceResult.characters.reduce(
          (s, c) => s + c.timeAllocation.necessaryTime, 0)
        const nonStunTime = stunEffTime - next * stunWindowDur
        if (nonStunTime < totalNecessary) {
          next = Math.max(0, (stunEffTime - totalNecessary) / stunWindowDur)
        }
      }
      // 本轮测量先成快照，再判 stable/cycle；严禁把上轮签名当成当前签名。
      const curSig = outerFeedbackSignature(out)
      // CC-479：外层不动点逐轮打表（`PROBE_TRACE_OUTER=1` 开，关着零成本）。签名各段含义见 outerCycle.ts#outerFeedbackSignature。
      probePush('PROBE_TRACE_OUTER', '__outerRounds', () => ({
        key: probeKey(), round: outerStunHistory.length + 1, stunIn: stunCount, stunNext: next, sig: curSig,
        poolStun: out.stunPool.stunCount, forceNoAxis, interactionScale: interactionScale ?? null,
        lock: effLock, totalStunBuildUp: out.stunPool.totalStunBuildUp, chainCountTotal: out.stunPool.chainCountTotal,
        moveCounts: out.resourceResult.characters.map(c => ({ slot: c.slot, counts: c.executions.map(e => [e.moveId, e.count]) })),
        axis: out.axisStack?.executed,
        // CC-542：K 线程（= 下一轮喂给轴栈窗数与 countStun 的量）——环载体判据
        prevPoolIn: threads.prevPoolStunCount ?? null,
        topUpParry: out.threadsApplied.interactionTopUp.parry,
        topUpParryNext: out.interactionTopUp.parry,
      }))
      const feedbackStable = curSig === prevFeedbackSignature
      if (effLock >= 0) {
        if (feedbackStable) { outerConverged = true; outerExit = 'stable'; break }
      } else {
        // 失衡次数与反馈签名双稳定才收敛。CC-318：原先另比 `auricInkFlash`（仪玄玄墨触发，异常触发 → 回闪能 →
        // 强特 → 积蓄 → 触发），现在它在 moduleFeedback 里、随签名比较（锁定分支与环检测也一并覆盖）。
        // 失衡值用既有容差；反馈签名的量化与同相位判据见 outerCycle.ts。
        if (Math.abs(next - stunCount) < OUTER_STUN_TOLERANCE && feedbackStable) { outerConverged = true; outerExit = 'stable'; break }
        const isTwoCycle = isOuterTwoCycle({
          previousInput: prevStunValue,
          currentInput: stunCount,
          nextInput: next,
          currentSignature: curSig,
          signatureHistory: outerSigHistory,
          tolerance: OUTER_STUN_TOLERANCE,
        })
        /**
         * **纯反馈环早退**（2026-11-10，用户口径「40 轮代价太高了」）。
         *
         * `isOuterTwoCycle` 要求「失衡输入仍在变」才认环；而残痕/愿火这条链的环**失衡是静止的**
         * （实测 1661/1601/1611：输入输出都锁在 1.698），只有模块反馈在 26↔28 翻面 ⇒ 上面那条判据
         * 永远不命中，环要跑满 40 轮上限才停（纯耗时，结果再由 kStar 式的层数结算纠正）。
         *
         * 判据 = **稳定的 2 周期**：本轮签名 == 两轮前签名，且上一轮 == 三轮前（即整个「两相」重复了一遍），
         * 同时失衡已静止（本轮输入 ≈ 输出）。要求「两相自身重复」而不是只看一次相等 —— 避免把还在缓慢
         * 漂移的序列误判成环（那只会在收敛路上少跑几轮）。
         *
         * 早退后走的选点与「跑到 40 轮上限后由 `findOuterLongCycleLag` 取最近一个周期」**同一组成员**
         * （最近两轮），故结论一致、只省轮数。
         */
        const feedbackCycle = Math.abs(next - stunCount) < OUTER_STUN_TOLERANCE
          && outerSigHistory.length >= 3
          && curSig === outerSigHistory[outerSigHistory.length - 2]
          && outerSigHistory[outerSigHistory.length - 1] === outerSigHistory[outerSigHistory.length - 3]
        if (feedbackCycle) {
          outerExit = 'cycle'
          const membersCycle = [
            { out: outerOutHistory[outerOutHistory.length - 1]!, prev: outerOutHistory[outerOutHistory.length - 2] ?? null, stunIn: prevStunValue ?? stunCount, next: stunCount },
            { out, prev: outerOutHistory[outerOutHistory.length - 1] ?? null, stunIn: stunCount, next },
          ]
          out = pickNecessaryPriority(membersCycle, pickCanonical(membersCycle))
          break
        }
        if (isTwoCycle) {
          outerExit = 'cycle'
          // 2-循环两个成员 = 上一轮（输入 prevStunValue → 输出 stunCount）与本轮（输入 stunCount → 输出 next）；按环内判据取点
          const members2 = [
            // 2-环判定要求 history 非空（签名历史里有同相位轮）⇒ history[-1] 必存在；`!` 仅为类型收窄
            { out: outerOutHistory[outerOutHistory.length - 1]!, prev: outerOutHistory[outerOutHistory.length - 2] ?? null, stunIn: prevStunValue ?? stunCount, next: stunCount },
            { out, prev: outerOutHistory[outerOutHistory.length - 1] ?? null, stunIn: stunCount, next },
          ]
          out = pickNecessaryPriority(members2, pickCanonical(members2))
          break
        }
        // 必须在判据之后追加，保证 history[-1] 是上一轮、history[-2] 是同相位轮。
        // 周期 ≥3 不在这里提前退出，保留轨迹供耗尽后的判定与规范选点使用。
        outerSigHistory.push(curSig)
        outerStunHistory.push(stunCount)
        outerNextHistory.push(next)
        outerOutHistory.push(out)
        prevStunValue = stunCount
        stunCount = next
      }
      // 线程推进：anomalyDecibelBonus 旧版从 out.anomalyPool 现取（threadsNext 内置空数组占位），
      // 其余 = threadsNext（runCalcRound 已按 prev 兜底算好下一轮值）
      threads = { ...t, anomalyDecibelBonus: out.anomalyPool.perSlotBonus }
      prevFeedbackSignature = curSig
    }
    /**
     * 周期 ≥3：只在迭代耗尽后查历史重复（签名相等且同相位失衡输入在容差内）。
     * 命中后复用规范选点，可能替换末轮结果；不是只重标注标签。
     */
    if (outerExit === 'maxIter') {
      const lag = findOuterLongCycleLag(outerSigHistory, outerStunHistory, OUTER_STUN_TOLERANCE)
      if (lag !== null) {
        outerExit = 'cycle'
        // 长环（周期 lag）：成员 = 最近一个周期内的各轮结果，按环内判据取点
        const from = Math.max(0, outerOutHistory.length - lag)
        const membersLag = outerOutHistory.slice(from).map((o, j) => ({ out: o, prev: outerOutHistory[from + j - 1] ?? null, stunIn: outerStunHistory[from + j], next: outerNextHistory[from + j] }))
        out = pickNecessaryPriority(membersLag, pickCanonical(membersLag))
      }
    }
    /**
     * **环退出 ⇒ 结算为「最大自洽可行整数」**（round 20，2026-10-20）。
     *
     * ## 为什么不再用 cap 公式
     * 上一版按 `ceil((effTime − Σnec)/W)` 认领次数，只在 `nec < effTime` 时生效。实测剩余 3 支环队
     * `nec = 199~224s > 180` ⇒ cap 退化成物理上限（10~11）⇒ **从不构成约束**（实测 `capApplies=false`），
     * 环照旧。更根本的是：那个公式回答的是「时间还容得下几次」，而环的成因是
     * 「**计划 K 窗 ⇒ 摊薄 ⇒ 池只攒出 floor(cont(K)) 次**」，两者不是同一个量。
     *
     * ## 环的真正形态（`PROBE_TRACE_OUTER` 实测，与用户 §33 裁决一致）
     * ```
     * auto-1501: prev=3 → pool=2（t/b=2.96）；prev=2 → pool=3（t/b=3.02）  ⇒ 2-环 {2,3}
     * banyue   : prev=5 → pool=4（5.21→4.89）；prev=4 → pool=5            ⇒ 2-环 {4,5}
     * auto-1591: prevPool 恒 4，只有 |decibelRegenBySlot| 在环（跨轮测量反馈）
     * ```
     * 两条映射都是**真实物理结果**（用户 §33：2.96 = 第 3 次没开启、3.1 = 开启了但吞失衡值）
     * ⇒ 不是数值 bug，是「规划与产出互相追」。迭代 `next = f(prev)` 在两个相邻吸引子之间
     * **没有交点**时必然成环。
     *
     * ## 修法 = 直接求解「哪个 K 是自洽的」
     * 判据沿用本仓已立的 **最大自洽可行整数**（CC-150 / CC-153 / CC-329：按 K 分配时池撑得住 ≥ K 的最大 K）：
     * ```
     * kStar = max { K ∈ [0, floor(effTime/W)] : floor(continuousStunCount(pool(K))) ≥ K }
     * ```
     * 实测 cont(K)（锁定 K 窗时的连续失衡次数；`floor(cont(K))` 随 K 单调不增）：
     * | K | 2 | 3 | 4 | 5 | 6 |
     * |---|---|---|---|---|---|
     * | auto-1501 | 3.39 | 2.95 | 2.61 | 2.24 | 1.88 | ⇒ kStar **2**（cont(3)=2.95 < 3：第 3 次没开启）
     * | banyue    | 5.60 | 5.33 | 5.11 | 4.90 | 5.07 | ⇒ kStar **4**（cont(5)=4.90 < 5）
     * 这正是用户 §33 的判据：`floor` 不动，只是**把计划钉在自洽的那个 K 上**，不再让规划去追产出。
     *
     * ⚠ **搜索上界必须同时满足时间账**（实测踩过）：只按池自洽搜时 `auto-1051-1141-1451` 会取到
     * K=6（cont(6)=6.32 ⇒ 自洽），但 6 窗 × 16s + 必要 129s = 225s **远超 180s** ⇒ 物理不可能。
     * 上一版 cap 的「时间容得下几次」那部分是对的，只是对 `nec ≥ effTime` 的队无意义（那时它退化成
     * 物理上限、从不约束）。故两者**并联**：时间上界照旧算（有 room 时生效），池自洽做下扫判据。
     *
     * ## 为什么必须重跑一整轮
     * 只改 `stunPool.stunCount` 字段不会改贡献明细（实测 auto-1611：葬血强袭整行消失、伤害反而更低）。
     * 重跑 = 「按 kStar 窗排时间重新算一遍」，与锁定失衡次数（CC-305）走同一条 locked 路径
     * （`runOuterLoop` 的 `locked` 判据已改读 `effLock`，见该处注释）。
     *
     * ⚠ 深度闸：`overrideLock !== undefined` 时不进本块（否则递归无界，实测栈溢出）。
     * 回退点：删本块（`capacityResolved` 分支随之消失）。
     */
    /** 按 K 窗锁定的整轮（内层 promote 也走锁定路径，否则池不被钉到 K ⇒ cont 读数不成立） */
    const evalLocked = (k: number): ReturnType<typeof runOuterLoop> => {
      const prevOverride = resourceConfig.stunCountLockOverride
      const prevProjection = resourceConfig.stunPlanProjection
      resourceConfig.stunCountLockOverride = k
      /**
       * ⚠ **投影也要一起回落 off**（实测踩过）：用户锁定失衡次数时 `useResourceCalc` 会把
       * `stunPlanProjection` 从 physical 改成 off（CC-151），因为 physical 读的是**上一轮池**、
       * 会把锁定值旁路掉。这里走 override 通道，`useResourceCalc` 那层看不到，必须自己改——
       * 否则 core/resource 的计数通道仍按 physical 读上一轮池，等于**没按 K 排窗**
       * （实测 auto-1591：K=4 时内层 20 轮不收敛，而用户锁定同 K 只跑 3 轮即 stable）。
       */
      if (resourceConfig.stunPlanProjection === 'physical') resourceConfig.stunPlanProjection = 'off'
      try {
        return runOuterLoop(forceNoAxis, interactionScale, interruptTopUp, axisAutoTrim, k, stunLastWindowClip, out)
      } finally {
        resourceConfig.stunCountLockOverride = prevOverride
        resourceConfig.stunPlanProjection = prevProjection
      }
    }

    let capacityResolved = false
    /**
     * ## 稳定停点也要能进结算块（2026-11-08，第一优先修法）
     *
     * 旧门 = 只认 `outerExit === 'cycle'`。实测（`.zc/perf/bandGate*.probe.perf.ts`，105 预设）：
     * 带宽下端 `cont ∈ (2.625, 3)` 里 **27 支队自由收敛是 stable(K)`，不是环** ⇒ 整块不执行 ⇒
     * `feasibleAtK` / 判据⑦ / 截短 δ **一个都没被调用**（三个候选在 lock=K+1 帧上逐点全过：
     * fits 失败 0 / exit 非 stable 0 / 判据⑦ 失败 0）。所以「入口陡升、带内几乎水平」不是判据错，
     * 是**判据没有调用点**。
     *
     * ### 为什么稳定停点结构上永远进不了带（代数，不是参数）
     * 无锁映射 `next = floor(cont(plan))·(1 − plan·W/eff)` ⇒ 不动点
     * `plan* = P·eff/(eff + P·W)`，`P = floor(cont(plan*))`。W=18/eff=180 时
     * `P=2 → plan*=1.667`、`P=3 → plan*=2.308`；要让 `plan*=3` 需 P = 3·180/126 = **4.286**
     * ⇒ 必须 `cont(3) ≥ 5`（物理不可能）。**K=3 只能经由 2↔3 环 + kStar 结算进来**，
     * 于是入口被钉在 `cont(自由规划) = 3.0` 那一刻（实测入口处 `cont(K+1)` 已只剩
     * 2.87 / 2.82，δ 只剩 5.8s / 8.2s，而带宽下端 δ→W=18s 那 12 秒永远走不到）。
     *
     * ### 本块只做一件事：稳定停点**向上试一格**
     * `k0 = 收敛停点的池次数` → `evalLocked(k0+1)` 一次 → `outerExit==='stable'` 且
     * `feasibleAtK(…, k0+1)` 才采纳；否则 `kStar` 保持 0 ⇒ 下方 for 循环空转 ⇒
     * **逐位落回原路径**（不做二分、不重跑 k0，故对既有交付零影响）。
     *
     * 为什么是「一格」而不是上扫到底：实测 `feasible K` 集合在这 9 支扫描队上**恒为前缀**
     * （`[1..k]`，`.zc/perf/contShape.probe.perf.ts`），而 `cont(K)` 本身**不单调**
     * （`auto-1461` 的 3→4→5→6 上升）⇒ 不能用二分，只能逐档真求值。
     * 每档都是一次完整外层求值（`charIncrement` 单位工作量判据线 1.0×，线性下扫 11 档实测顶到
     * 1.52× 红）⇒ **只试一格**是成本与覆盖率的下沿，且这一格正好是「带宽下端缺失缓坡」那一段。
     *
     * ⚠ **三道闸缺一不可**：
     * - `lockedStunCount < 0`：用户锁定失衡次数（命座对比口径）时 `effLock ≥ 0` 走 locked 分支、
     *   `outerExit` 也报 stable —— 不加这条就会**覆盖用户明确意图**（把用户锁的 K 顶成 K+1）。
     * - `continuityTruncEnabled()`：`PROBE_STUN_CONT_TRUNC=off` ⇒ 本块整体不生效 ⇒ 逐位等于改动前。
     * - `overrideLock === undefined`：递归深度闸（与旧门同一条）。
     * 回退点：把 `stableExit` 恒置 false（其余代码原样保留，环路径逐位不变）。
     */
    const stableExit = outerExit === 'stable' && lockedStunCount < 0 && continuityTruncEnabled()
      && stableBandEnabled()
    // 快速近似直接交付环内规范成员，不为同一自由环重复锁 K；cycle 与伤害/失衡变化如实上报。
    const settleCycle = outerExit === 'cycle' && !resourceConfig.balancedFastApproximation
    if ((settleCycle || stableExit) && stunWindowDur > 0 && stunEffTime > 0 && overrideLock === undefined) {
      /**
       * ⚠ **这一行把「连续失衡」钳掉了**（用户 2026-11-01 裁明机制）：满条开出 18s 窗后，若
       * 「非失衡攒条时间 + K×W」超过 180s，溢出应从**最后一窗的时间里丢掉**（时钟截断 `clippedByClock`）。
       * `floor(effTime/W)` 先封顶 ⇒ 该状态永远构造不出来（全库 `clippedByClock=0`）。
       * 放开 = A10 四步（①池可超上限 ②排被截短末窗 ③覆盖率扣截断秒 ④展示读时间轴）。
       */
      const physicalMax = Math.max(1, Math.floor(stunEffTime / stunWindowDur))
      /**
       * **搜索上界 = 物理上限**（T180，用户 2026-11-04 专项第三轮）。
       *
       * 上一版在这里加了一条「时间上界」：`nec < effTime` ⇒ `ceil((effTime−nec)/W)`。
       * 它假设「`nec` 与 K 无关 ⇒ 窗口余地 = (effTime−nec)/W」，**该假设为假**：
       * `nec(K)` 随 K 变化且非单调（实测 `yixuan-roxy-lucia` parry=16 / C4，W=21、effTime=180：
       * `nec = 176.0 / 181.8 / 179.9 / 178.1 / 177.6` 对应 K=1..5）。
       *
       * 环里选中的成员是 **K=1**（上界起点）那一轮，它报 `nec=176.0` ⇒ `ceil(4/21)=1` ⇒ `searchMax=1`
       * ⇒ 成员扫描只看得到 K=1 ⇒ kStar=1 ⇒ 交付 24.66M。而**环里本来就有** K=2 / K=3 两个自洽成员，
       * 钉窗实测 28.86M / 31.92M（自由收敛交付的是环里最差的那个）。
       *
       * 关键：**「上界」只该回答物理问题**——"180s 里排得下几个 W 窗" = `floor(effTime/W)`。
       * 「这个 K 的时间账装不装得下」是**逐候选实测**的事，用与 `stageResolveFeasibility` 完全同一把尺
       * （`netFrontlineOccupation + pendingTopUpSeconds` ≤ `effTime + AXIS_FALLBACK_TOLERANCE_SEC`）。
       * 上界做可行性筛选 ⇒ 必然选中错误的 K（`nec` 是 K 的函数，用它当常量就是循环论证）。
       *
       * ⚠ 别退回「nec 用池/覆盖率修正后再算」：那只是把同一个错误前提换个算法（同一条 `necUsed` 仍是
       * 单个成员的读数）。要判"装不装得下"就得**真跑那一轮**——按 K 排窗本来就已是一整轮求值。
       *
       * 性能：成员扫描覆盖「迭代真正走过的 K」，仍 0 次额外求值；只有全部成员都不合格才走二分回落
       * （判据 O(log K) 次 `evalLocked`，与改动前同量级）。
       */
      const searchMax = physicalMax
      /**
       * **逐候选实测可行性**（与轴退化/非轴降配同一把尺）：净占用（含待装补齐）不得超过
       * `effTime + AXIS_FALLBACK_TOLERANCE_SEC`。只回答"这一轮排得下吗"，不再回头看 `nec`。
       */
      const fitsBudget = (x: CalcRoundResult, prev: CalcRoundResult | null): boolean =>
        candidateFitsBudget(x, prev, stunEffTime)

      /**
       * **先从环成员里找 kStar —— 零额外求值**（2026-10-21 性能实测驱动）。
       *
       * 关键洞察：环里每个成员本来就是「按 K 排窗」的一次实测（K = 它前一轮的池次数
       * `m.prev.stunPool.stunCount`，池 = 它自己的输出 `m.out.stunPool`）。所以「哪个 K 自洽」
       * 在已经跑过的轮次里就有答案，**不必再求值**：
       *   kStar = max{ m.prev.pool : floor(continuousStunCount(m.out.stunPool)) ≥ m.prev.pool }
       *
       * 为什么必须走这条（实测）：每个 K 都是一次**完整外层求值**。线性下扫 11 档把
       * `charIncrement` 的单位工作量判据顶到 **1.52×**（线 1.0×），二分降到 **1.13×** 仍红；
       * 从环成员取 = **0 次额外求值**（实测回到阈值内）。
       *
       * 覆盖性：环成员只覆盖「迭代真正走过的 K」（实测 3 支环队各 2~4 个 K）。
       * 若环成员里没有自洽者（理论上可能：吸引子之间被跳过），才回落到二分下扫。
       *
       * ## 候选集 = 全部「自洽 **且** 排得下」的 K，再按**伤害**取最大（T180 第二轮，用户 2026-11-04 口径）
       *
       * ⚠ 此前是「**最大自洽可行整数**」（CC-150 / CC-153 / CC-329）。那条口径**只对了一半**：
       * 「最大」隐含假设「窗越多伤害越高」，而实测该假设为假——窗是**彼此挤占**的资源。
       * 反例（`outerCycleColdStart` 叶瞬光 C1 / `formAxis=0`）：K=2 ⇒ 10 次白毛 **30.98M**，
       * K=1 ⇒ 11 次白毛 **32.14M**。max-K 交付了**更差**的那个。
       *
       * 用户口径（逐字）：「即便有像喧响提升这类影响动作的因素，也只是提供了更多选择而不是强制降低……
       * 且不说你辅助可以不放这个额外的招式，直接相当于 0 提升，也比负提升好」。⇒ 窗数不是目标，
       * **伤害**才是；候选集里挑伤害最大的那个才符合「只提供选择」。故 `kStar` 改为：
       * 候选 = 全部可行 K（环成员已实测的优先，剩下的二分补），**按伤害取 argmax**，同伤害取大 K。
       *
       * ⚠ 别再退回「取最小」：min-K 会让 `auto-1051`/`auto-1611` 落到 K=1（自洽但**严重少打**，
       * 实测 stun 4→5 反跳、slack +1.68s、伤害 ±6~13%）。也不是"最小"，是"最值钱"。
       *
       * 成员扫描判据 = 「池撑得住 K」（自洽）**且** 「这一轮排得下」（`fitsBudget`，与轴退化同一把尺）。
       * 两条缺一不可：只按自洽取会交付 `net > effTime` 的成员（实测 C4 的 K=6：cont=2.52 < 6 仅差 0.48，
       * 池会被钳到 6 而 `net=194.6s` ⇒ 物理装不下，伤害 42.85M 是透支出来的）。
       */
      /**
       * **末窗攒条截短的 δ**（`core/stunPool#continuousStunClip`，单源）：给定「按 K 排窗」的那一轮，
       * 它的池撑不撑得住第 K 窗——撑得住（cont ≥ K）⇒ 0；差一点点（δ < W）⇒ 截短 δ 秒即可；
       * 差一窗以上（δ ≥ W）或时间排不下 ⇒ null（不采纳，负控）。
       *
       * ⚠ **必须读未重建的那一帧**（`withStunCountRebuilt` 会把 `totalStunBuildUp` 按 K 重建成
       * 整数 ⇒ 此时 `cont` 恒等于 K，任何截短都读成 0）。`m.out` 是那一轮原始输出，
       * 重建只发生在**交付时**（`chosenRun` 之后）⇒ 读 `m.out.stunPool` 即未重建帧。
       */
      const continuityOn = continuityTruncEnabled()
      const truncationOf = (round: CalcRoundResult, k: number): number | null =>
        continuousStunClip({
          cont: continuousStunCount(round.stunPool),
          minimumOutsideSeconds: round.axisActive ? minimumOutsideStunSeconds(round.resourceResult, round.stunPool) : 0,
          k,
          windowDuration: stunWindowDur,
          effectiveTime: stunEffTime,
        })
      /** **自洽且排得下**——给「按 K 排窗的那一轮」用（`k` = 该轮实际排的窗数）。 */
      const feasibleAtK = (x: CalcRoundResult, prev: CalcRoundResult | null, k: number): boolean => {
        if (k <= 0 || k > searchMax) return false
        const cont = continuousStunCount(x.stunPool)
        const integral = Math.floor(cont) >= k
        const trunc = continuityOn && !integral ? truncationOf(x, k) : null
        const selfConsistent = integral || (trunc !== null && trunc > 0)
        if (!selfConsistent) return false
        /**
         * ## ⚠ **截短档只用「真的扣得出这 δ 秒」时才采纳**（2026-11-07 实测，反空洞）
         *
         * 这条排除的是一类**假截短**：环里那一轮已经因为「必要行装不下」被装配期砍了
         * `overflowSeconds` 秒（`truncationCuts` 逐行有账），而末窗的缩短幅度**本来就由它决定**
         * （`stunClipPass` 钳到一窗）。此时再加一个 δ 进去，**没有任何秒数真的被扣两次**——
         * 末窗丢的是那 5.93s 装配截断，不是本卡的 δ ⇒ 「第 K 窗被时钟截短 δ 秒」这句话不成立。
         *
         * 实测反例（全库 21 个升 K 格中唯一为负的一格）：`auto-1431-1481-1491` C2 的 K=2 ——
         * δ=0.94s 但装配溢出 **5.93s**（4 条行被砍），交付 37.446M **低于** K=1 的 37.541M（−0.25%）。
         * 判据「装配溢出 ≤ δ」把全库 21 格切成 **20 采纳 / 1 拒绝**，且采纳侧**零负值**。
         *
         * 为什么这条判据是对的（不是挑参数）：δ 的定义是「要让第 K 窗开出来，需要从末窗让出 δ 秒」，
         * 它的前提是**末窗还能让**。若装配期已经从这一窗砍掉比 δ 更多的动作，那个前提就不成立——
         * 这与 §5.7「装不下的钉 K 是透支」同族：**先证明让得出，再谈开了窗**。
         */
        if (!integral && (x.resourceResult.overflowSeconds ?? 0) > (trunc ?? 0) + 1e-9) return false
        return fitsBudget(x, prev)
      }
      const feasibleAt = (m: OuterCycleMember): boolean => {
        const kIn = m.prev?.stunPool.stunCount
        if (kIn === undefined || kIn <= 0 || kIn > searchMax) return false
        /**
         * **自洽判据两条并列**（2026-11-07 第七轮，连续失衡进结算侧）：
         * ① 原口径：`floor(cont) ≥ K`（池攒得出整整 K 窗）；
         * ② 新口径：`cont < K` 但**δ ∈ (0, W)** ⇒ 第 K 窗满条开出了、只是被时钟截短 δ 秒
         *    （`plan = K − δ/W` 兑现）。δ 的定义就是「把 δ 秒还给攒条刚好够开 K 窗」⇒ 按构造自洽。
         *
         * ⚠ δ ≥ W 一律不采纳（负控）：那种情况第 K 窗**一秒都分不到**，等价 K−1 窗，
         * 把它算成开窗就是「把开不了的窗当开窗」（§5.7「装不下的钉 K 是透支」同族）。
         */
        return feasibleAtK(m.out, m.prev, kIn)
      }
      /**
       * **候选 = 全部可行 K，取最大可行 K**（贪心上扫）。
       *
       * ⚠ 环内注释与 `cinemaUpliftFrontier#pickDelivery` 都提到「按伤害取 argmax」，但**本函数读不到伤害**：
       * `CalcRoundResult` 只有资源面，伤害池算在 composable（`useResourceCalc#teamTotalDamage`）。
       * 往这里注入伤害求值器会重入（`cinemaUpliftFrontier` 头注释记的两次实测否决）⇒ argmax 只能留在
       * 分析层；它的候选集**含收敛停点**，故页面读数不会被 max-K 拖低。
       *
       * 实测反例（2026-11-07 普查）：`auto-1431-1481-1491` C2 的钉 K1 **37.541M** > 钉 K2（δ=0.94s 可截短）
       * **37.446M** ⇒ 「窗越多伤害越高」在结算层**不是**恒真。本层按 K 上扫，该队的交付上限由
       * `pickDelivery` 的 argmax 兜住（收敛停点 K1 在候选集里）。
       */
      /**
       * ## ⚠ **稳定停点也必须能进「连续失衡带」**（2026-11-08，用户裁决「大胆做、以长期为主」）
       *
       * 本块的入口此前是 `outerExit === 'cycle'` **独一门**，而实测（`.zc/perf/PREDICTION-band-entry.md`）
       * 全库 105 预设里 **100 支是 stable 退出**，其中 **27 支「理论带存在却进不去」**：它们的
       * `lock(K+1)` 帧 27/27 `stable`、27/27 `fits`、判据⑦ 26/27 通过 ⇒ **只要求值就会采纳**，
       * 卡的是门本身，不是任何判据（A/B/C 三个候选在带宽内逐点 0 失败，已证伪）。
       *
       * ### 为什么 stable 停点结构性进不了带
       * 无锁映射 `next = floor(cont(plan))·(1 − plan·W/eff)` 的不动点是
       * `plan* = P·eff/(eff + P·W)`（P = floor(cont)）。W=18/eff=180 时 P=2 ⇒ **plan*=1.667**、
       * P=3 ⇒ **plan*=2.308**；要让 `plan*` 落在 K 上需 `P = K·eff/T = 4.286` ⇒ `cont(K) ≥ 5`，
       * 物理不可能 ⇒ **K≥2 的整数窗数在自由口径下没有稳定不动点**，只能经由 2↔3 环 + 本块进来。
       * 于是入口被钉在 `cont(自由规划) 跨过整数 K+1` 的那一刻（实测差 0.003~0.008），
       * 等价于 `cont(K+1) ≈ 2.87` 而不是带宽下端 `K·T/(T+W) = 2.625` ⇒
       * **带宽下端那 12~16 秒的缓坡永远走不到**，这正是用户看到的「入口陡升、带内几乎水平」。
       *
       * ### 为什么「只看 K0+1 一格」而不是重扫
       * ① 带的口径就是「**多开那一窗**被时钟截短」，再往上一格 δ 会翻倍并越界（δ ≥ W ⇒ null 负控）；
       * ② 成员扫描对 stable 天然为空（`lastCycleMembers` 是每次 `runOuterLoop` 新建的），
       *    二分回落要 O(log searchMax) 次整轮求值 ⇒ 会把 `charIncrement` 的单位工作量判据顶红；
       * ③ K0 档**不需要重跑**——收敛结果 `out` 就是它，失败时原样返回（下面 `kTry < kStar` 直接 break）。
       *
       * ### 非回归的两道闸
       * - `continuityOn`（`PROBE_STUN_CONT_TRUNC=off` ⇒ 整条路径不存在，逐位等于改动前）；
       * - `lockedStunCount < 0`（用户锁失衡次数 = 明确意图，引擎不许替他改 K）。
       */
      const stableBandProbe = continuityOn && stableBandEnabled() && !resourceConfig.balancedFastApproximation && outerExit === 'stable'
        && lockedStunCount < 0 && lastCycleMembers.length === 0
      /** 收敛停点的窗数（stable 路径的「不许更差」下界；失败时原样交付它） */
      const baseK = out.stunPool.stunCount
      let kStar = 0
      /**
       * **旧口径 kStar**（只按 `floor(cont) ≥ K`，不含截短）= 下扫的**下界**。
       * 为什么需要它：连续失衡开的只是「多认一档 δ<W 的 K」，它**不许**让交付比改动前更差。
       * 旧路径在「选中档重跑不收敛」时落回环内选点；若我们下扫到比旧 kStar 更低的档，
       * 就是拿一个**更差的** K 顶替那条路径（实测 `auto-1591-1481-1211` p16 C1：
       * 新档 K3 重跑不收敛 ⇒ 下扫到 K1 ⇒ 26.66M，而旧路径本可交付 40.02M）。
       */
      let kStarOld = 0
      for (const m of lastCycleMembers) {
        const kIn = m.prev?.stunPool.stunCount as number
        if (!(kIn > 0) || kIn > searchMax) continue
        if (Math.floor(continuousStunCount(m.out.stunPool)) < kIn) continue
        if (!fitsBudget(m.out, m.prev)) continue
        if (kIn > kStarOld) kStarOld = kIn
      }
      for (const m of lastCycleMembers) {
        const kIn = m.prev?.stunPool.stunCount as number
        if (kIn > kStar && feasibleAt(m)) kStar = kIn
      }
      // 快速近似直接交付首个 stable K0：既不试 K0+1，也不能落进下面的全 K 二分。
      if (kStar === 0 && !stableBandProbe && !resourceConfig.balancedFastApproximation) {
        /**
         * 回落：二分求**最大**自洽 K（与上面的成员扫描同一口径，别混两把尺——实测混用会把
         * `auto-1051`/`auto-1611` 从成员给的 K=4 拉到 K=1）。单调性依据 =
         * `continuousStunCount(pool(K))` 随 K 单调不增、判据右边随 K 增 ⇒ 谓词单调递减 ⇒ 二分合法。
         *
         * ⚠ 二分谓词必须**与成员扫描同一口径**（自洽 **且** 排得下）：只按自洽二分会在环成员全被
         * `fitsBudget` 拒掉时取到一个 `net > effTime` 的 K，把实测筛选原样绕过。
         */
        let lo = 1
        let hi = searchMax
        while (lo <= hi) {
          const mid = (lo + hi) >> 1
          const trial = evalLocked(mid)
          /**
           * ⚠ **与成员扫描同一口径**（新增「δ < W 也算自洽」那一条必须两处都有）：
           * 只按 `floor(cont) ≥ mid` 二分，会让「恰好靠截短才可行的 K」在二分里被判不可行
           * ⇒ 成员扫描放行的 K 被回落路径否掉（两套账）。
           */
          const trunc = continuityOn ? truncationOf(trial.out, mid) : null
          const ok = (Math.floor(continuousStunCount(trial.out.stunPool)) >= mid || (trunc !== null && trunc > 0))
            && fitsBudget(trial.out, trial.outPrev)
          if (ok) { kStar = mid; lo = mid + 1 } else hi = mid - 1
        }
      }
      /**
       * **stable 路径的候选 = 收敛 K0 之上的一格**（见上方 `stableBandProbe` 头注释）。
       * `kStarOld = baseK` ⇒ `K_FLOOR = baseK` ⇒ 下扫下界就是"不许比改动前更差"；
       * `baseK + 1 > searchMax`（时间排不下再多一窗）⇒ `kStar = 0` ⇒ 循环不执行 ⇒ 原样交付。
       */
      if (stableBandProbe) {
        kStarOld = baseK
        kStar = baseK + 1 <= searchMax ? baseK + 1 : 0
      }
      /**
       * ⚠ **必须按 K 真跑一整轮，不能拿环成员的结果顶替**（实测踩过）：环成员那次跑的是
       * 「计划 m.stunIn、计数通道 K = 它前一轮的池」——池可能**大于** K（CC-150 的 `池 > 读入` 形态），
       * 直接拿它当结算结果就得人为把池钳到 K ⇒ 覆盖率与池不同源（实测 3 支队各差 1 窗）。
       * 重跑一次 = 「按 K 窗排时间重新算一遍」，池与覆盖率都由这一次自己产出 ⇒ 天然同源。
       *
       * ## ⚠⚠ 候选按 K **降序逐个试**，首个「重跑 stable」者即交付（2026-11-07 实测修）
       * 旧写法「选中最大可行 K 后就只重跑它一次，不 stable 就整块放弃」在连续失衡进判据后**会退化**：
       * 实测 `yidhari-trigger-lucia` C4/C5 —— 成员扫描选中 K=3（δ=0 可截短），但 `evalLocked(3)` 重跑
       * 报 `cycle` ⇒ 整块放弃 ⇒ 落回环内选点 `cycle` 路径，交付 27.449M **低于**改动前的 27.550M（−0.37%）。
       * 那不是「新判据算错了」，是**回落粒度太粗**：更高的 K 不收敛，不该把更低的可行 K 一起丢掉。
       * 降序逐个试 = 「上一个可行 K 仍然可用」这条单调性（`cont` 随 K 单调不增 ⇒ 低 K 更易自洽）的诚实表达。
       * 代价：多试的每个不可行档都是一次完整外层求值，但只在**最高档不收敛**时才发生（全库实测 2 格）。
       */
      /**
       * 试的顺序 = **`kStar`（可能含截短新档）→ 逐档往下，到 `kStarOld` 为止**。
       *
       * 两条纪律：
       * - **下界 = `kStarOld`**：截短只许「多认一档」，不许把交付拉到比改动前的口径更差的 K
       *   （实测 `auto-1591-1481-1211` p16 C1：新档 K3 重跑不收敛、若下扫到 K1 = 26.66M，
       *   而旧口径本可交付 K3 的 40.02M）；
       * - **只有 `continuityOn` 才下扫**：`=off` 时 `kStar === kStarOld` ⇒ 循环只跑一次，逐位等于改动前。
       */
      const K_FLOOR = continuityOn ? Math.max(1, Math.min(kStarOld > 0 ? kStarOld : 1, kStar)) : kStar
      let chosenRun: ReturnType<typeof runOuterLoop> | null = null
      let chosenK = kStar
      /**
       * ⚠ **降档下扫只在连续失衡开（`continuityOn`）时发生**：`=off` 必须逐位等于改动前——
       * 那时 `truncationOf` 恒 null ⇒ `feasibleAtK` 与原判据逐一相等，但**下扫粒度本身**是新增行为，
       * 若不加闸，`=off` 的交付也会跟着变（实测 4 条判据红，`auto-1591` 的 K3 被下扫成 K1）。
       */
      for (let kTry = kStar; kTry >= K_FLOOR; kTry--) {
        /**
         * **stable 路径只试 K0+1 这一格**：`kStar` 已经是 `baseK+1`，再往下是 `baseK`——
         * 那一档就是当前收敛结果本身，重跑一次纯属浪费（且会得到逐位相同的值）。
         * 直接 break ⇒ `chosenRun` 保持 null ⇒ 原样交付 `out`（= 改动前的读数，零回归）。
         */
        if (stableBandProbe && kTry < kStar) break
        /**
         * **能复用环成员就复用，省掉那次整轮重跑**（性能实测驱动）。
         * 可复用的条件 = 该成员**本身就是「按 K 排窗」的产物**：`m.prev.pool === K` 且
         * `m.out.stunPool.stunCount === K`（池恰好等于读入 K，不存在「池 > 读入」需要钳位的情况）。
         * 收益：`charIncrement` 的单位工作量判据从 1.01×（差 1% 就红）回到阈值内。
         *
         * ⚠⚠ **还要求「计划输入 == K」**（T180 实测踩过，别删这一条）：
         * 上面两条只保证「**计数通道**读入 K = K 且池也回到 K」，但环成员那次跑的是
         * 「计划 `stunIn`（一个**小数**）+ 计数通道 K」——两者可以不同！实测
         * `auto-1431-1481-1031`（非轴队，零交互）的环成员是 `stunIn=1.135 / prev.pool=3 / out.pool=3`：
         * 池对了、K 对了，但**计划只排了 1.135 个窗** ⇒ 复用它的 71.62M，而 `evalLocked(3)`（计划真排 3 窗）
         * 是 **89.94M**。旧代码只看池 ⇒ 交付了「窗口数对但伤害错 18M」的结果，且把 `outerExit` 谎报成 stable。
         * 因此复用条件 = 三条全中；不满足就**真跑** `evalLocked(K)`（少一次求值远不如交付错值重要）。
         */
        const reusable = lastCycleMembers.find(m =>
          m.prev?.stunPool.stunCount === kTry
          && m.out.stunPool.stunCount === kTry
          && Math.abs(m.stunIn - kTry) < OUTER_STUN_TOLERANCE)
        const run = reusable
          ? { out: reusable.out, outPrev: reusable.prev, outerRounds: 0, outerConverged: true, outerExit: 'stable' as const, outerCyclePickedEarlier: false, capacityResolved: false }
          : evalLocked(kTry)
        /**
         * ## ⚠ 只有「新口径才多认的档」才复核自洽（`kTry > kStarOld`），不得复核旧口径已经交付的 kStar
         *
         * 两条纪律的先后顺序曾经写反，代价是**交付比改动前更差**（实测回归，见下）：
         *
         * `kTry <= kStarOld`——**这一档 = 改动前的 `kStar` 本身**（`K_FLOOR` 恒 ≤ `kStarOld`，
         * 故循环里出现的 `kTry < kStarOld` 只有 `kStarOld = 0` 那一种，而那时 `kTry > 0 = kStarOld`）。
         * 改动前对它的采纳条件**只有** `outerExit === 'stable'`（重跑=按 K 窗重排一整轮，收敛即交付）。
         * 在这里再加 `feasibleAtK` 就等于**改判旧口径已交付的点**——而旧口径从不对重跑帧复核
         * `floor(cont) ≥ K`：重跑帧是**按 K 窗重排后的自己**，它的 `cont` 与成员帧（按上一轮池排窗）
         * 本来就不是同一个读数。实测反例（本判据的原点）：
         * `auto-1431-1481-1491` C1（投影 off）：成员 `cont = 2.019 / 2.111 / 2.110`（全部 `floor ≥ 2`，fits，
         * ⇒ kStar = kStarOld = 2），而 `evalLocked(2)` 重跑帧 `cont = 1.9896`（差 0.0104 窗）、
         * `overflow = 6.257s`、`δ = 0.755s` ⇒ 判据⑦ 判「假截短」⇒ 整块放弃 ⇒ 落回环内 cycle 帧
         * ⇒ 收敛帧 30.3989M **→ 30.1053M（−0.97%）**。这正是 `kStarOld` 那条「不许更差」要防的事，
         * 却在**同一段代码里先被自己违反**。
         *
         * `kTry > kStarOld`——**只有连续失衡（δ）才多认得出的档**，也是判据⑦ 真正要守的那一格：
         * 它的可行性**完全**依赖 δ，所以必须复核（`continuousStunClip` + 「装配溢出 ≤ δ」）。
         * 实测 witness = `auto-1431-1481-1491` C2 的 K=2（δ=0.94s 但装配溢出 5.93s ⇒ 拒绝），
         * 该格现在走的是 `stableBandProbe` 路径（`kStarOld = baseK`，`kTry = baseK + 1 > kStarOld`）⇒ 判据⑦ 照旧生效。
         *
         * ⚠ `PROBE_STUN_CONT_TRUNC=off` 的「逐位退回改动前」也**要求这个顺序**：off 时 `trunc ≡ null`，
         * 若这里仍无条件复核，`feasibleAtK` 会退化成 `floor(cont) ≥ K && fits`——那**不是**改动前的判据
         * （改动前根本不看 `cont`），于是 off 也复现不了旧值（实测 off 仍 −1.0942，本卡声称的「逐位退回」不成立）。
         */
        if (kTry > kStarOld && !feasibleAtK(run.out, run.outPrev, kTry)) continue
        if (run.outerExit !== 'stable') continue
        /**
         * ## ⚠ **那一窗必须真的有轴内动作可放**（2026-11-08 实测，入口门默认开启后暴露）
         *
         * `feasibleAtK` 只回答「**池**攒得出 K 窗、**时间**排得下」，它读不到「轴栈到底往这几窗里
         * 放没放进动作」。用户自组轴（`config.stunAxes` 里只声明 1 个决算块）时，轴栈只填了 K−1 窗
         * （`windowsUsed < K`），第 K 窗**空着** —— 而交付仍然宣称 K 窗。
         *
         * 实测（`stunTimeline` / `peiluoVerdictTruncation` 两条判据）：佩洛伊斯夹具 K=5 时
         * `windowsUsed=4`、第 5 窗 `actions=[]` 且 `truncated=false`，而 `stunCoverage` 由
         * `(stunCount × W − 决算损失)/effTime` 算出**恰好 0** ——「5 个失衡窗、0 覆盖率」自相矛盾。
         * 这正是用户 2026-11-08 点名的「窗的本意是移动或者认领动作，结果你开窗给我动作挤掉了」。
         *
         * 判据与同块已有的「装配溢出 ≤ δ」「δ < W」**同一族**：**先证明这一窗放得进动作，再谈开了窗**。
         * 放不进 ⇒ 不采纳这一档 ⇒ 回落 `K0`（原样交付收敛停点，零回归）。
         *
         * 影响面实测：全库 105 预设上本闸**一次都不触发**（差异 0 条 —— 轴栈本来就把每窗填满），
         * 只在**用户自组轴**（动作块数少于窗口数）时生效。`PROBE_STUN_STABLE_BAND=off`
         * ⇒ `stableBandProbe=false` ⇒ 本闸不存在 ⇒ 逐位等于改动前。
         */
        if (stableBandProbe && run.out.axisStack && run.out.axisStack.windowsUsed < kTry) continue
        chosenRun = run
        chosenK = kTry
        break
      }
      if (chosenRun) {
        /**
         * 池按 kStar 重建失衡值合计（`withStunCountRebuilt` = `stunBuildUpForCount` 反函数）：
         * locked 路径只钉「次数」，`totalStunBuildUp` 仍按自算值累加 ⇒ 不重建则
         * `floor(连续) === stunCount` 破掉（实测 auto-1371：池报 1、连续 6.349）。
         * 语义 = 「只兑现 kStar 次，多攒出来的那部分进不了下一次」——与用户 §33 同向。
         */
        const rebuiltPool = withStunCountRebuilt(chosenRun.out.stunPool, chosenK)
        /**
         * ⚠ **覆盖率必须随池一起重算**（C 项同源，与下方 CC-150 钳位块同一条纪律）。
         * 实测（3 支队）：环成员那一轮的 `stunCoverage` 是按**它自己**的池算的；把池换成 kStar
         * 之后不重算，就会出现「池报 4 窗 / 覆盖率隐含 5 窗」两个物理量
         * （`yidhari-trigger` / `auto-1501` / `banyue-jufufu` 实测各差 1 窗）。
         * 算式与 `computeStunCoverage` 完全同源（`stunWindowFraction` + 同一个 `verdictSecondsLost`）。
         */
        /**
         * **本轮的攒条侧截短 δ**（连续失衡；读**未重建**的那一帧——`withStunCountRebuilt` 已经把
         * `totalStunBuildUp` 按 K 重建，重建后 `cont` 恒等于 K，δ 会被读成 0）。
         *
         * ⚠ **覆盖率这里不扣 δ**：扣在 A10 的 clip 通道（`deliveredStunWindowClip` 与下方两趟 /
         * 覆盖率最终口）——两处都扣就是同一笔秒数扣两遍。本函数只负责**如实报出** δ，
         * 让「末窗缩短」这一条通道的引擎侧与展示侧同源（`useResourceCalc#a10LastWindowClipOf`）。
         */
        const continuityClip = continuityOn ? (truncationOf(chosenRun.out, chosenK) ?? 0) : 0
        const aligned = {
          ...chosenRun.out,
          stunPool: rebuiltPool,
          resourceResult: {
            ...chosenRun.out.resourceResult,
            convergence: {
              ...chosenRun.out.resourceResult.convergence,
              ...(continuityClip > 0 ? { stunContinuityClip: continuityClip } : {}),
            },
          },
          stunCoverage: stunEffTime > 0
            ? stunWindowFraction(rebuiltPool.stunCount, stunWindowDur, stunEffTime, chosenRun.out.stunVerdictLostSeconds)
            : chosenRun.out.stunCoverage,
        }
        return {
          out: aligned,
          outPrev: chosenRun.outPrev,
          outerRounds: outerRounds + chosenRun.outerRounds,
          outerConverged: true,
          outerExit: 'stable',
          outerCyclePickedEarlier,
          capacityResolved: true,
        }
      }
    }

    // 非环停点（stable / 真 maxIter）：前一轮 = 历史末项（stable 的本轮未入历史；maxIter 的本轮是历史末项，取其前一项）
    if (outerExit === 'stable') outPrev = outerOutHistory[outerOutHistory.length - 1] ?? null
    else if (outerExit === 'maxIter') outPrev = outerOutHistory[outerOutHistory.length - 2] ?? null

    /**
     * ★ **锁定帧也必须报出时钟截短 δ**（2026-11-09 第 54 轮，实测归因）。
     *
     * 病灶：`stunContinuityClip` 只在下方「环退出 ⇒ kStar 结算」的 `chosenRun` 块里写。
     * 锁失衡次数走的是**非环停点**出口 ⇒ 那个字段永远 undefined ⇒ 交付时
     * `deliveredStunWindowClip` 只看到装配溢出（这两队都是 0）⇒ 覆盖率按**整窗**报。
     *
     * 实测（探针 MONO / LK7，三支队，自由 vs 锁同 K，W=18、effTime=180）：
     * | 队 | 自由帧 | 锁同 K 帧 | 伤害差 |
     * |---|---|---|---|
     * | auto-1611-1141-1211 | cont 6.00 / clip **8.677s** / cov 0.4851 | cont 5.42 / clip **0** / cov 0.5333 | +2.17% |
     * | auto-1051-1141-1451 | cont 5.00 / clip **7.658s** / cov 0.4019 | cont 4.54 / clip **0** / cov 0.4444 | +2.59% |
     * | yidhari-trigger-lucia | clip 0 / cov 0.3556 | clip 0 / cov 0.3556 | **0（逐位相同）** |
     *
     * 两队的分歧**完全**来自这一项：覆盖率差 = clip/180（8.677/180 = 4.82pp = 0.5333−0.4851 ✓）。
     * 第三队两边 clip 都是 0，伤害也逐位相同 ⇒ 不是「锁定口径天然不同源」，而是**这一项没写**。
     * 而且锁定帧自己的 δ 实测非零（1611: 7.639s、1051: 9.022s），它只是没被记进结果。
     *
     * 为什么锁定帧本就该有 δ：δ 的定义是「要让第 K 窗开出来，得从末窗让出多少秒」
     * （`continuousStunClip`：δ = (K/cont − 1) × 窗外可用时间）。锁定帧 cont < K 时第 K 窗
     * 同样是挤出来的 —— 池并没攒到 K 次。此时报「K 个整窗的覆盖率」等于宣称末窗是满的，
     * 与它自己的池自相矛盾；自由帧在**同一个 K** 上报的正是扣过 δ 的值。
     *
     * 语义边界（与锁窗纪律一致）：只**如实报出** δ，不动 K、不动池、不动资源分配
     * （「锁窗 = 用户明确意图 ⇒ 一律不动」，超时/挤窗都如实上报）。
     * `cont >= K`（自洽）⇒ δ = 0 ⇒ 不写字段 ⇒ 逐位不变。
     * 回退开关：`PROBE_STUN_CONT_TRUNC=off` ⇒ 本块整体不生效 ⇒ 逐位等于改动前。
     */
    if (effLock >= 0 && continuityTruncEnabled() && outerExit === 'stable'
      && stunWindowDur > 0 && stunEffTime > 0 && out.resourceResult) {
      const lockedDelta = continuousStunClip({
        cont: continuousStunCount(out.stunPool),
        k: effLock,
        minimumOutsideSeconds: out.axisActive ? minimumOutsideStunSeconds(out.resourceResult, out.stunPool) : 0,
        windowDuration: stunWindowDur,
        effectiveTime: stunEffTime,
      })
      const prevClip = out.resourceResult.convergence.stunContinuityClip ?? 0
      if (lockedDelta !== null && lockedDelta > prevClip) {
        out = {
          ...out,
          resourceResult: {
            ...out.resourceResult,
            convergence: { ...out.resourceResult.convergence, stunContinuityClip: lockedDelta },
          },
        }
      }
    }
    // CC-150（第 174 轮）：physical 计数下外层 2-环 = 整数物理次数无不动点（实测雨果 0 命轴 hugo-c0-e：
    // 读入 5 → 池 4、读入 4 → 池 5）。规范成员的引擎按读入 K（= 其前一轮池 `outPrev.stunPool`，即
    // `threads.prevPoolStunCount`）分配时间与计数，池却报 K+1 ⇒ 资源行（决算 4）与池 / 轴栈 / 伤害侧（5）不同源。
    // 取读入 K（按 K 分配时池撑得住 ≥ K，即最大自洽可行整数），报告池同步钳到 K；K+1 那次没有分配时间，不兑现。
    // 只处理「池 > 读入」的一侧；「池 < 读入」（引擎多分配了窗口）的成员已在 pickOuterCycleMember ⓪″（CC-153）排除出参选。
    // 回退点：删本块与 `core/stunPool.ts#withStunCount`。
    let clamped = false
    if (outerExit === 'cycle' && resourceConfig.stunPlanProjection === 'physical' && outPrev) {
      const kIn = outPrev.stunPool.stunCount
      if (out.stunPool.stunCount > kIn) {
        out = { ...out, stunPool: withStunCount(out.stunPool, kIn) }
        clamped = true
      }
    }
    /**
     * **覆盖率与池同源**（C 项，2026-10-20）：池次数被上一步钳到 K 之后，覆盖率必须按**同一个 N** 重算。
     *
     * 病灶（实测 3 支队）：`runCalcRound` 内的 `stunCoverage` 用的是**钳之前**的池
     * （`auto-1051-1141-1451` / `auto-1611-1141-1211` 池报 5、覆盖率隐含 **7** 窗；
     * `auto-1501-1561-1411` 池报 2、覆盖率隐含 **3** 窗）⇒ 同一份结果里两个物理量。
     * 覆盖率是**伤害易伤**与「攒条无效时间」的唯一输入（`damagePoolDirect` 直接读它），
     * 所以这不是展示口径问题——多算的那两窗会同时推高易伤覆盖与本轮攒条扣除。
     *
     * ⚠ 只在**真的钳过**时才重算（`clamped`）：stable / 未钳成员逐位不变。
     * 重算算式与 `computeStunCoverage` 完全同源（`stunWindowFraction` + 同一个 `verdictSecondsLost`）。
     */
    if (clamped) {
      const cov = stunEffTime > 0
        ? stunWindowFraction(out.stunPool.stunCount, stunWindowDur, stunEffTime, out.stunVerdictLostSeconds)
        : 0
      if (cov !== out.stunCoverage) out = { ...out, stunCoverage: cov }
    }
    /**
     * ===== 步 4 实验（`PROBE_STUN_NEXT=trace`）：按「残疾轴实际打了几个失衡」结算窗数 =====
     *
     * 用户 2026-10-25：「你无法打出 7 个窗啊……你如果是按照时间截断轴模式，那就可以看
     * **残疾轴在这时间前打了几个失衡**。非轴另算。」
     *
     * 做法：拿当前这一轮**轴栈实际填充**的等效窗数（`core/stunTimeline.ts#realizeStunWindows`），
     * floor 成整数后**按这个 K 重排一整轮**（与 `kStar` 同一条 locked 通道），再读一轮实测，
     * 直到实测与计划对上（最多 3 次）。非轴队没有轴栈轨迹 ⇒ 直接不动（「非轴另算」）。
     *
     * ⚠ 与 `kStar`（环退出时的拉合器）是**两件事**：kStar 判的是「池攒不攒得出 K」，
     * 本块判的是「这一轮排进去的窗，队伍有没有牌打满」。两者可同时命中，本块在后面。
     */
    if (probeFlag('PROBE_STUN_NEXT') === 'trace' && overrideLock === undefined && stunEffTime > 0 && stunWindowDur > 0) {
      for (let settle = 0; settle < 3; settle++) {
        const realization = realizeStunWindows(buildStunTimeline({
          stunCount: out.stunPool.stunCount,
          windowDuration: stunWindowDur,
          effectiveTime: stunEffTime,
          windows: out.axisStack?.windowTrace,
        }))
        if (!realization.hasTrace) break
        const target = Math.floor(realization.realizedWindows + 1e-9)
        if (target === out.stunPool.stunCount || target < 1) break
        const re = evalLocked(target)
        if (re.outerExit !== 'stable') break
        out = {
          ...re.out,
          stunPool: withStunCountRebuilt(re.out.stunPool, target),
          stunCoverage: stunWindowFraction(target, stunWindowDur, stunEffTime, re.out.stunVerdictLostSeconds),
        }
        capacityResolved = capacityResolved || true
      }
    }
    /**
     * ## 残痕/毁伤：**最大自洽层数**结算（kStar 同款，2026-11-10；用户口径「残痕和异常条差不多都是积攒的
     * 格式……感觉都是所有角色通用的」）。
     *
     * 环的成因（实测 1661/1601/1611）：毁伤次数来自**上一轮**池申报，而本局点数取决于本轮平A时间。
     * 两相在「池层数 27↔28」「愿火 440↔480（聚锋 3↔4）」两个整数台阶之间互相追 ⇒ 环里不存在不动点
     * （实测钉 26 出 28、钉 28 出 26）。与本仓既有的「失衡窗数 ↔ 覆盖率」环同形，故沿用同一条修法：
     * **不迭代追，直接求解「哪个层数 K 是自洽的」**——
     * K★ = max { K : floor(本局残痕点数(K) / 600) ≥ 本局毁伤总数(K) }（毁伤只能花攒出来的层）。
     *
     * 落地 = 按 K 等比缩放本轮申报点数（份额分配仍走 resolveTeamGashPool：按点数比例 + 需求封顶），
     * 用**同一帧**（同失衡输入 / 同交互）重跑一整轮，从高往低扫，取第一个自洽的 K。
     * ⚠ 只在**返回结果本身违反该不变量**时才扫 ⇒ 正常队零开销、逐位不变。
     */
    {
      const gashConsistent = (r: CalcRoundResult): boolean => {
        const claimsOf = collectSharpenGashClaims(r.resourceResult.characters)
        if (!claimsOf) return true
        const points = Object.values(claimsOf).reduce((a, c) => a + c.points, 0)
        return collectTeamMaimCount(r.resourceResult.characters) <= Math.floor(points / GASH_PER_LAYER)
      }
      const claims = collectSharpenGashClaims(out.resourceResult.characters)
      if (claims && !gashConsistent(out)) {
        const totalPoints = Object.values(claims).reduce((a, c) => a + c.points, 0)
        const kHi = Math.floor(totalPoints / GASH_PER_LAYER)
        for (let k = kHi; k >= Math.max(0, kHi - 8); k--) {
          const scale = totalPoints > 0 ? (k * GASH_PER_LAYER) / totalPoints : 0
          const scaled: GashPoolClaims = {}
          for (const [slot, c] of Object.entries(claims)) scaled[Number(slot)] = { ...c, points: c.points * scale }
          const trial = runCalcRound(lastStunIn, {
            ...out.threadsApplied,
            moduleFeedback: { ...out.threadsApplied.moduleFeedback, gashPoolClaims: scaled },
          }, { forceNoAxis, interactionScale, interruptTopUp, axisAutoTrim, stunLastWindowClip })
          if (!gashConsistent(trial)) continue
          out = trial
          outerExit = 'cycle'
          break
        }
      }
    }
    /**
     * 探针：每次外层求解的**调用结果**（`PROBE_TRACE_OUTER=1` 开，关着零成本）。
     *
     * 为什么需要：`__outerRounds` 只记「轮」，看不到「这一次试算是不是可行性阶梯里的某档」。
     * 而阶梯成本恰恰由「试算次数 × 每次几轮」决定（用户 2026-11-28「均衡（快）也不快呢」）。
     */
    probePush('PROBE_TRACE_OUTER', '__outerCalls', () => ({
      key: probeKey(), forceNoAxis, scale: interactionScale ?? null, trim: axisAutoTrim ?? null,
      interrupt: interruptTopUp === true, lock: overrideLock ?? null,
      rounds: outerRounds, exit: outerExit, converged: outerConverged,
      net: resourceResultSafeNet(out), truncated: out.resourceResult.convergence.timeTruncatedSeconds ?? 0,
      resolvedAxes: out.resolvedAxes.length,
    }))
    return { out, outPrev, outerRounds, outerConverged, outerExit, outerCyclePickedEarlier, capacityResolved }
  }
}
