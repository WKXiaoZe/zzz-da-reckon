/**
 * 外层求解器（**Vue 无关**）—— 自 `composables/useResourceCalc.ts#computeCalcOutput` 的
 * :254–652 原样外提（CC-10，2026-09-25，零行为搬迁）。
 *
 * 职责：跑完整外层不动点 `runOuterLoop`（失衡次数 ↔ 资源池 ↔ 失衡池 全链路收敛，含 2-循环 /
 * 长环的规范停点选点），再做 S3 可行化决策 `stageResolveFeasibility`（轴退化 + 非轴降配），
 * 最后把收敛读数覆写进 `CalcRoundResult.resourceResult.convergence`。
 *
 * 与 composable 的通信面 = `SolveTeamInput`：把原先闭包读取的 4 个量显式化
 * （`lockedStunCount` / `stunWindowDur` / `stunEffTime` / `resourceConfig`）+ 注入单轮工厂
 * `runCalcRound`。**无 store 副作用**：只读输入、只返回结果（原唯一写回 = 降配档单调闸门下调
 * ceiling，已随闸门删除，T23）。
 *
 * 依赖方向：本文件**不得** import `vue` / `pinia` / `@/stores/*` / `./useResourceCalc`——
 * 抽离的意义就是求解器可脱 Vue 调用，判据 `__tests__/solveTeamPurity.test.ts` 锁死。
 * 只依赖同目录纯函数模块（`./outerLoop` / `./stunWindowDelivery` / `./feasibilitySearch`）、
 * 单轮工厂 `./convergence`（仅类型 + `ReturnType`）与 `@/core/*` 纯函数。外层不动点实现
 * 在 `outerLoop.ts`，本文件只保留轮内两趟、S3 可行化和最终结算编排。
 */
import { TIME_BUDGET_TOLERANCE_SECONDS } from '@/core/resource'
import { netFrontlineOccupation } from '@/core/resource/timeOccupation'
import { continuousStunCount } from '@/core/stunPool'
import { stunWindowFraction } from '@/core/effectiveTime'
import { continuousStunSplitOf } from '@/core/continuousStun'
import { buildStunTimeline, realizeStunWindows } from '@/core/stunTimeline'
import type { ResourceCalcConfig } from '@/types/resource'
import { getAgentMechanic } from '@/mechanics/registry'
import { probeFlag } from '@/core/probeTrace'
import { DOWNSCALE_SCALES, selectDownscaleScale, downscaleTrialAccepted, downscaleTrialFeasible } from './feasibilitySearch'
import { hasAxisAutoTrimLever, hasDownscaleLever } from './feasibilityLevers'
// 仅类型：`ReturnType<typeof createRunCalcRound>` 与 `CalcRoundResult` 都用不到运行时值，
// 故 type-only import（不引入 convergence.ts 的运行时依赖）。
import type { createRunCalcRound } from './convergence'
import type { CalcRoundResult } from './roundResult'
import { createOuterLoopSolver } from './outerLoop'
import { AXIS_FALLBACK_TOLERANCE_SEC, continuityTruncEnabled, deliveredStunWindowClip } from './stunWindowDelivery'
import { buildAgentTriggerTimelines, buildDefaultTriggerEventStream } from '@/mechanics/timelines/agentTriggerTimelines'


/** 单轮计算工厂的返回类型（= composable 里 `createRunCalcRound(...)` 的产物）。 */
export type RunCalcRound = ReturnType<typeof createRunCalcRound>

/** 外层求解的显式输入：原 `computeCalcOutput` 闭包读取的 4 个量 + 单轮工厂注入。 */
export interface SolveTeamInput {
  /** 单轮计算：给定失衡次数输入与上一轮收敛线程，返回本轮结果 */
  runCalcRound: RunCalcRound
  /** 原 :251 —— 锁定失衡次数（命座对比固定场景），-1 = 不锁 */
  lockedStunCount: number
  /** 原 :252 —— 单次失衡窗口时长（秒） */
  stunWindowDur: number
  /** 原 :253 —— 有效战斗时间（扣无敌时间） */
  stunEffTime: number
  /** = 守卫后的 `resourceConfig.value`（CC-419 起非 null：`calcOutput` 已前置守卫并显式下传） */
  resourceConfig: ResourceCalcConfig
}

/** 外层求解产物：`out` = 组装好的整轮结果。 */
export interface SolveTeamResult {
  /** CC-418：恒非 null —— `runCalcRound` 已无 null 出口（null 轮概念退役），外层至少跑一轮。 */
  out: CalcRoundResult
}


/** 外层不动点 + S3 可行化决策（函数体 = 原 `useResourceCalc.ts:254–652` 外提，CC-10；只读输入、不写 store）。 */
export function solveTeam(input: SolveTeamInput): SolveTeamResult {
  const { runCalcRound, lockedStunCount, stunWindowDur, stunEffTime, resourceConfig } = input
  /**
   * **可行性阶梯的杠杆访问器**（2026-11-28，用户报「均衡（快）也不快」）。
   *
   * 三条臂（轴挤压 / 轴态降配 / 非轴降配）的候选都是**完整外层求解**，成本 3~5 轮不动点。
   * 但它们的杠杆都很窄：挤压臂只对声明 `axisSwaySupply` 的模块（现唯一 = 般岳）有效；
   * 降配只缩 `DOWNSCALED_INTERACTION_FIELDS` 五个交互字段。杠杆不在时，候选**输入逐位相同**
   * ⇒ 结果必然与基线一致 ⇒ 整条臂是纯浪费。
   * ⚠ 读的是**本轮配置**（`resourceConfig.characters` = 用户输入态）而不是试算态 —— 杠杆与试算无关。
   * 惰性缓存：一次求解内最多各算一遍。
   */
  let downscaleLeverCache: boolean | null = null
  function downscaleLeverAvailable(): boolean {
    downscaleLeverCache ??= hasDownscaleLever(resourceConfig.characters)
    return downscaleLeverCache
  }
  let axisTrimLeverCache: boolean | null = null
  function axisTrimLeverAvailable(): boolean {
    axisTrimLeverCache ??= hasAxisAutoTrimLever(resourceConfig.characters)
    return axisTrimLeverCache
  }
  /**
   * T165 挤压臂的削减上限（份）。**为什么是小数字**：每个候选都是一次**完整外层求值**
   * （含外层不动点），且现实里「自动多打」的量级有限（般岳怒相外连段实测 4~10 组）。
   * 到顶仍装不下 ⇒ 落回原路径（退化臂），行为与改动前一致 ⇒ 上限只影响成本、不影响正确性。
   */
  const AXIS_AUTO_TRIM_MAX = 12
  /** Σ前台行净占用（扣轴内合轴节省 + 招式合轴抵扣，max 不叠加；与 iterate 平A池、
   *  teamCompare.actionTimeTotal 同口径，单一事实源 netFrontlineOccupation） */
  const frontlineTotalOf = (r: CalcRoundResult): number => {
    if (!r.resourceResult) return 0
    return netFrontlineOccupation(r.resourceResult)
  }
  /** 轮内两趟共享的末窗截短秒；factory 经 getter 晚绑定，后续试算读取最新值。 */
  let stunClipPass: number | undefined
  const runOuterLoop = createOuterLoopSolver({
    runCalcRound, lockedStunCount, stunWindowDur, stunEffTime, resourceConfig,
    defaultStunLastWindowClip: () => stunClipPass,
  })

  let r = runOuterLoop(false)
  /**
   * ===== A10 轮内两趟（连续失衡稳定化，2026-11-01）=====
   *
   * 用户 2026-11-01 裁明机制：满条开出 18s 窗，但「非失衡攒条时间 + K×W」超过 180s ⇒
   * **溢出从最后一窗的时间里丢掉**（战斗时钟截断）。
   *
   * ## 为什么必须轮内两趟（旧实现的病灶）
   * 旧实现把 clip 走 `threads.prevStunOverflowSeconds` **滞后一轮**注入轴栈（与 energy/decibel 同款）：
   * 本轮轴栈按**上一轮**的溢出重排窗，而本轮溢出已经变了 ⇒ 反馈通道有延迟 ⇒
   * `auto-1051-1141-1451` 出现 K **6→5** 双稳态（`zzIso.perf.ts` 隔离：`stackOnly` 就 6→5，`covOnly` 稳定 6）。
   * 轮内两趟把「测溢出 → 用它重排」放进**同一次外层求解**里：clip 在整次求值内是**常量**，
   * 没有滞后通道，也没有 K 的第二不动点。
   *
   * ## 收敛
   * pass1（无截短）给出溢出 ⇒ 作为 pass2 的 clip 重跑；若 pass2 自己的装配溢出又变了（说明
   * 「按截短排窗」改变了装不下的量），再带新值跑一趟，最多 2 次重跑（`|Δclip| ≤ 1e-6` 即停）。
   * `stunClipPass` 留在作用域里 ⇒ 后续 `stageResolveFeasibility` 的全部试算（中断/挤压/轴态降配/
   * 弃轴/非轴降配）**继承同一个 clip**，不会出现「主路径带截短、试算不带」的两套账。
   *
   * ## 已进默认（2026-11-01，A10 第 2 步）
   * 本块与覆盖率 `clip` 口径**已进默认**（用户 2026-11-01 裁明机制 = 时钟截断是连续失衡的终点）。
   * 回退开关：`PROBE_STUN_CLIP_ITER=off` ⇒ 两趟与覆盖率截短一起退回改动前（零 delta，对拍/探针用）。
   *
   * ## 稳定化实测（`zzClipIter` / `zzClipExit` / `zzIso`，全库 103 队，闸开）
   * 7 队动、全部下降 up=0/down=7（−0.075%~−0.705%），**KChanged=0 / exitChanged=0 / rounds 逐位不变**；
   * 滞后注入时代 `auto-1051-1141-1451` 的 K **6→5** 双稳态已消失（`zzIso`：改前 stackOnly 就 6→5）。
   * 进默认的实测影响面（`zzDefaultOn` 与 timeGolden 闸开跑）：timeGolden **23 条 dmg 全降**、时间账零变化，
   * 回退闸下全绿（归因闭合）。详见提交说明 delta 表。
   */
  if (probeFlag('PROBE_STUN_CLIP_ITER') !== 'off' && stunWindowDur > 0) {
    /**
     * **末窗最多被截到 0**：clip 上限 = **一窗**（不是 K 窗）。
     *
     * 为什么是一窗（2026-11-01 修正，与 `buildStunTimeline` 对齐）：时间轴只把**最后一窗**按
     * `W − clip` 缩短并钳到 0 ⇒ 一窗最多丢 `W` 秒。覆盖率若按 `K×W` 上限扣（旧实现），
     * 两个量就不同源：溢出 > 一窗的那些队被**过度扣减**。实测反例 `billy-trigger-lucia`
     * parry=20：overflow 44.81s > W 16s ⇒ 旧上限把覆盖率从 0.3556 扣到 0.1066（时间轴只丢 16s），
     * 连带把「加弹刀不降伤」的单调性打破。改一窗上限后 7 支 golden 溢出队**逐位不变**
     * （overflow 0.24~10.70s 全部 < W）。
     */
    /**
     * **末窗截短秒数 = max(装配溢出, 攒条截短 δ)，上限仍是一窗**（单一算式，三处读者共用）。
     *
     * 两笔截断成因不同但表征相同（末窗只分到 `W − clip` 秒）：
     * · 装配溢出 `overflowSeconds` = 必要行排不下、砍掉招式（A10 已进默认）；
     * · 攒条截短 δ = 满条开出第 K 窗但窗外攒条时间不够（本卡新开，`convergence.stunContinuityClip`）。
     * 取 **max 而不是相加**：两者都是「末窗到底剩几秒」的估计，相加会把末窗压成负数。
     */
    const clampClip = (x: CalcRoundResult): number => deliveredStunWindowClip(x.resourceResult, stunWindowDur, continuityTruncEnabled())
    for (let pass = 0, clip = clampClip(r.out); pass < 2; pass++) {
      if (!(clip > 1e-9) || Math.abs(clip - (stunClipPass ?? 0)) <= 1e-6) break
      stunClipPass = clip
      r = runOuterLoop(false, undefined, undefined, undefined, undefined, stunClipPass, r.out)
      const nextClip = clampClip(r.out)
      if (Math.abs(nextClip - clip) <= 1e-6) break
      clip = nextClip
    }
  }
  // 轴退化检测（用户口径 2026-08）：轴的资源需求（轴内块/自动补齐交互 × 窗口数）超出战斗时间预算
  // → 轴不可操作（需 boss 秽盾等外界环境才打得成）→ 退化为一般轴重算。
  // 误伤护栏：般岳等角色「配置本身的交互行」（金身20/招架10 等）也会把必要时间推超预算
  // （banyue.test 锁窗注释：2026-08-23 已知现状）——这与轴无关，弃轴解决不了。
  // 故先跑一次非轴对照：仅当**非轴模式可行**（Σ前台净占用 ≤ 预算+容差）时才认定「轴需求是超时主因」并退化。
  // 非轴也超 = 配置本身超预算 → 走下方**非轴降配**（二分缩放交互次数）。
  // ⛔ **否决记录（2026-10-05，§20.5-3）**：曾拟把本处（连同下方降配试算两处）改成「在轴态跑」，
  // 理由是「对照在非轴态吃到了动态合轴吸收 ⇒ 被救活 ⇒ 误判轴可操作」。**三重实测否决**：
  // ① 前提证伪——吸收比扫 0/0.4/1 而弃轴集合逐位相同（本处对照在 ratio=0 下净占用 174~180 照样可行）；
  //    吸收是溢出驱动、主路径与本处同吃，对照不是「被救活」。
  // ② 处方自毁——改轴态 ⇒ 本处 = 重跑主路径 ⇒ `axisFallback` 恒假（13 队不再上报）、
  //    净占用静默涨到 234~264s、破 `timeFillRatchet` **绝对不变量**（该断言禁止靠重生成基线绕过）。
  // ③ 归属误诊——所谓「轴态队掉 10~23%」= **最终结果自己吃 `comboAlignAbsorbRatio` 上限**的效应
  //    （实测 9.4~28.9%）；真杠杆是那个机制参数（队伍配置页可调），与对照口径无关。
  // 另：下方 `r = noAxis` 是**无条件**写回，故任何触碰对照的改动都会外溢到降配档基线
  // （实测 4 队落点位移）——要做先落「时间账不恶化」闸门（见本文件 S3 契约注释的「下一步②」）。
  // 完整对账：`.claude/axis205c-predictions.md`；复现探针：`.zc/perf/axis205c.perf.ts`。
  /**
   * ===== 阶段 S3：可行化决策（`stageResolveFeasibility`，2026-09-11 显式化）=====
   * 「轮结果 ⇒ 时间账能不能接受，不能接受就收拾」的唯一入口（此前这段是内联在 `calcOutput` 里的
   * 匿名代码块，改动要读 60 行上下文）。**契约**：
   *   输入：`r0` = 当前接受的整轮结果（含 resolvedAxes 判定轴/非轴态）；
   *        隐含输入：`runOuterLoop` 闭包（重跑整轮）、`stunEffTime`（预算）、`lockedStunCount`（锁窗）。
   *   输出：`{ r, axisFallback, interactionScale }` —— `r` 可能被换成**非轴态**或**某个降配档**。
   *   判据：① 轴太厚（`overBudgetNet` 或补齐非法）⇒ 退化非轴；② 非轴仍撑不下
   *         （`overBudgetNet` **或** 装配期真截断 `truncatedToo`）⇒ 二分缩放交互次数（6 轮，~1.6%）。
   *   锁窗（`lockedStunCount >= 0`）= 用户明确意图 ⇒ **一律不动**，超时如实上报。
   * 现状两条臂的语义与生效面见下方注释；**下一步**（账本 round 4 工作单）：
   *   ① 给每次试算加快照/还原（试算纯化——实测被拒试算的副作用会留进最终态）；
   *   ② 给轴侧 `r = noAxis` 加「时间账不恶化」闸门（现在是无条件替换，实测能掉 2.9s 净占用）。
   */
  type RoundOut = ReturnType<typeof runOuterLoop>
  const stageResolveFeasibility = (
    r0: RoundOut,
  ): { r: RoundOut; axisFallback: boolean; interactionScale: number | undefined; axisAutoTrimmed: number } => {
    let r = r0
    /**
     * **触发判据两条臂**（2026-09-11 用户口径：「交互次数导致的必要招式，通常是达成目标的最少要求；
     * 如果必须溢出才能达成目标，那就不会强行往上加交互次数了」）：
     *  - `overBudgetNet`（原口径，轴退化仍用它）：截断**之后**的净占用超预算。注意它读的是装配期
     *    截断后的量，截断保证净占用恒 ≤ 预算 ⇒ 对「必要行本来就装不下」的队**永不成立**；
     *  - `truncatedToo`（新增，只给**非轴降配**用）：装配期真截断 `overflowSeconds > 1s` ⇒ 手改配置
     *    （应用主流程）里那些"必要行装不下、装配期按比例砍行"的队现在会真正进入降配二分。
     *
     * **生效面（实测，2026-09-11）**：对 119 个预设 **0 delta**（`timeGolden` 全绿）——预设场景本来就被
     * 净占用臂/轴路径覆盖；对**默认配置的手组队**有效（实测 `仪玄+洛克茜+卢西娅`：截断 10.7→1.6s、
     * 超预算 1.0→0.96s、降配 ×0.906）。**仍有 19 个预设结构性截断**（必要行本身超预算，缩交互也装不下），
     * 那要靠轴侧触发 + 逐模块退化（口径见 `docs/ENGINE_PIPELINE_GUIDE.md` §4 坑 19⑤）。
     *
     * ⚠️ **验收臂决定结果**（2026-09-11 复核，纠正早前「试算不纯」的判断）：把「截断 ≤1s」也当验收
     * 条件会把好试算拒掉，于是 `r` 停在**二分前的基线态**——实测 `yixuan-roxy-lucia` 基线（非轴态）
     * 超预算 3.78s，而接受 scale=0.90625 的试算后是 0.96s（≈棘轮基线 1.0）。**被拒试算没有留下可观测
     * 副作用**（受控实验：显式拒绝全部试算得到的就是基线值；关掉热启动、关掉本触发臂也都复现同一基线）。
     * 所以「+2.8s 回归」= 验收太严 ⇒ 停在基线态，不是污染。**验收目标怎么定**（消截断 / 时间账不恶化 /
     * 伤害不降）是需要设计的口径问题，别再用「收紧验收」当修法。
     * 另：本队两次等价调用的 `axisFallback` true/false 分叉，2026-09-13 复现定性 = **验收臂 + 非单调
     * 可行集的必然产物**，不是状态泄漏：每个 scale 的试算结果与试算次序无关（实测 0.25 单独 vs 跟在
     * 0.0625 后，net 均 180.191/计数均 16/6）；次序只改「哪个 scale 先被采纳」。要动这条得先证可行集下闭。
     */
    /**
     * 净占用（**计划本身**的占用；补齐量不再计入——T140a）。口径见下方 `@fact`。
     */
    // @fact engine:轴可行性/净占用 口径: 轴退化的净占用判据 `netOf` **只算计划本身**（`frontlineTotalOf`），不含 `pendingTopUpSeconds`（待装补齐秒数）——补齐是「在 off 基线上做增量」，算进去会让**补得越多越容易判轴装不下**（方向反了，实测 r=0.8：ON 45.477M/弃轴 vs OFF 57.074M/保轴）；超预算的补齐由「中断臂」（同函数 `stageResolveFeasibility`：轴态超预算时先试「补齐整条通道不生效」，保住轴）在**收敛级**中断，而不是弃轴。⚠ `timeInconsistencyOf`（环内选点）里那份 `pendingTopUpSeconds` **保留**（它算「还欠多少补齐没装」，语义正确，不是同一把尺） | 据 用户@2026-10-12「补齐应该是在 off 的基础上去补招式，如果中途超预算，那就只能中断，而不是去选一个更烂的结果……一定大于非补齐」·复核@2026-12-02 | 验 src/composables/__tests__/topUpMonotonic.test.ts | 锚 src/composables/resourceCalc/solveTeam.ts#stageResolveFeasibility | 信 确认
    // ⟳复核: 若「补齐的秒数是否参与轴退化判定」再被改动（如重新引入预算封顶、或改 `AXIS_FALLBACK_TOLERANCE_SEC` 容差口径），重跑 `.zc/perf/T140cross.perf.ts` 的 9 档 ON/OFF 单调性扫描确认无 VIOLATION | 到期 2027-04-30
    const netOf = (x: RoundOut) => frontlineTotalOf(x.out)
    const overBudgetNet = (x: RoundOut) =>
      stunEffTime > 0 && netOf(x) > stunEffTime + AXIS_FALLBACK_TOLERANCE_SEC
    const truncatedToo = (x: CalcRoundResult) =>
      (x.resourceResult.overflowSeconds ?? 0) > TIME_BUDGET_TOLERANCE_SECONDS
    const overBudget = overBudgetNet
    let axisFallback = false
    let interactionScale: number | undefined
    /** T165 挤压臂：本轮为保轴削掉的「自动多打」份数（0 = 没削，逐位不变）；供展示与归因 */
    let axisAutoTrimmed = 0
    /** 中断臂是否已生效（挤压臂必须沿用该状态，否则会撤销中断成果 —— 见挤压臂注释） */
    let interrupted = false
    let hadAxis = false
    // 锁定失衡次数（命座对比/锁窗测试）= 用户明确意图「操作够就能打 N 次失衡」，同锁定不回填口径：
    // 退化/降配会改变次数与交互结构，锁窗场景一律不触发（超时如实上报）。
    if (lockedStunCount < 0) {
      // 非法补齐（自动填充交互 > 200s，用户口径 2026-09-01）与超预算同等对待：
      // 轴要的资源根本填不出来 ⇒ 轴不可操作 ⇒ 走同一条退化路径（补齐次数已在源头清零）
      // 非法补齐判据（沿用用户裁决 2026-09-01「>200s 判非法 ⇒ 次数清零并走轴退化」）：
      // ⚠ 除「下一轮量」外**还要看本轮已装量**（`threadsApplied`）。实测（`banyue.test` 厚轴夹具）：
      // 模块在环的某一轮返回过非法量（`applied.illegal === true`），但外层环内选点落到的那个成员
      // 其「下一轮量」已经回到合法（`interactionTopUp.illegal === false`）⇒ 只看前者会漏判，
      // 该裁决退化成**轨迹依赖**（T140a 前它靠 `netOf` 里那份 232s 的待装秒数「顺带」触发弃轴）。
      // 看已装量不重新引入病根：病根是「合法补齐的**秒数量级**参与轴可行性」，而本判据是
      // 用户裁决的**非法旗标**（>200s = 轴要的资源根本填不出来），两者不是一回事。
      const topUpIllegal = (x: CalcRoundResult) =>
        x.interactionTopUp.illegal === true || x.threadsApplied.interactionTopUp.illegal === true
      /**
       * **本轮算出的**补齐需求是否非法（**不看** `threadsApplied` 那份上一轮遗留的标志）。
       *
       * 为什么需要与 `topUpIllegal` 并存（T167，2026-10-15）：
       * - `topUpIllegal`（OR 形态）是**保守/粘滞**判据，用于**退化臂**——它宁可多判一次非法，
       *   这正是上方注释要的「防漏判」；
       * - 但把同一把尺拿去当**救援臂的入场闸门**就错了：`threadsApplied` 是**上一轮**的遗留量，
       *   与本轮计划无关。实测 `banyue-liuyin-lucia`（`.zc/perf/T167gate.perf.ts`）：
       *   `illNext = {parry:60, dual:12, illegal:false}`（本轮需求**合法**）却因
       *   `illApp = {0,0,illegal:true}`（遗留）⇒ 旧判据 `!(false||true) && true` = false
       *   ⇒ 中断臂与挤压臂**同时被挡** ⇒ 直接退化（76.62M → 71.50M）；
       *   而挤压臂其实**装得下**（trim=3 ⇒ net 179.47 ≤ 182，实测）。
       * ⇒ 救援臂的入场只看**本轮**需求（用户口径 2026-09-01 的「非法 ⇒ 走轴退化」由
       *   `topUpIllegalNow` 在入场处以 `!` 的形式保住：本轮真非法 ⇒ 两臂都不进场 ⇒ 落退化臂）。
       */
      const topUpIllegalNow = (x: CalcRoundResult) => x.interactionTopUp.illegal === true
      // ===== T140a「中断臂」：补齐超预算 ⇒ 先中断补齐，**不是**弃轴（用户口径 2026-10-11）=====
      // > 「补齐应该是在 off 的基础上去补招式，如果中途超预算，那就只能中断，而不是去选一个更烂的结果」
      //
      // 病根（T140a 前）：`netOf` 把 `pendingTopUpSeconds`（待装补齐）算进了「轴装不装得下」的判定
      // ⇒ **补齐越多越容易判「轴装不下」⇒ 越容易弃轴**，方向正好反了（r=0.8 实测：ON 45.477M/3 次失衡/弃轴
      // vs OFF 57.074M/5 次失衡/保轴）。本块的 `netOf` 已只算计划本身，补齐量不再参与该判定。
      //
      // 为什么还需要「中断」这一臂：`netOf` 摘掉补齐后，轴态的**计划本身**仍可能超预算——那可能是
      // ① 轴本身超预算（与补齐无关）或 ② **补齐已经装进计划**、把计划顶出预算（补齐行是真前台行，
      // `applyBanyueTeamConfig` 把它累加进 `parryCount`/`dualCounterCount`）。②必须与①区分：
      // 用户口径要求在②时**中断补齐**（退回非补齐基线），而不是弃轴（弃轴是「更烂的结果」）。
      //
      // 判据与次序（**中断优先于弃轴**）：轴态 + 超预算 ⇒ 先试「轴态 + 补齐整条通道不生效」
      // （`interruptTopUp`；轴块/连携覆盖照旧注入，只有补齐让位）；
      // ① 中断后不超预算 ⇒ 采纳它：轴保住、补齐中断，`axisFallback` **保持 false**（轴没退化）；
      // ② 中断后仍超预算 ⇒ 轴自身超预算，走原有轴退化路径（下面那个 `if`）。
      // ⚠ **不用更严的真预算（`net > stunEffTime`，无 2s 容差）当判据**：实测那会把「计划净占用
      // 180.00s、落在既有 2s 容差内」的落点（`axisAutoGuarantee` 夹具）也判成超预算 ⇒ 误中断
      // 一个本来可行的补齐（该点 ON 与 OFF 产出同值，中断它纯属有害）。容差与轴退化同源、同一把尺。
      // ⚠ 只在本轮**真的有补齐量**时试（否则纯增一次完整外层求值而无收益）；非法补齐没有可中断的量。
      // ⚠ 锁定失衡次数（`lockedStunCount >= 0`）不进来：本块本来就在 `lockedStunCount < 0` 分支内。
      const loadedTopUp = (x: CalcRoundResult): number => {
        const t = x.threadsApplied.interactionTopUp
        return t.parry + t.dual
      }
      const wantsTopUp = (x: RoundOut): boolean =>
        loadedTopUp(x.out) > 0 || x.out.interactionTopUp.parry > 0 || x.out.interactionTopUp.dual > 0
      if ((overBudget(r) || topUpIllegal(r.out)) && r.out.resolvedAxes.length) {
        hadAxis = true
        // ① 中断臂（入场判据 = 「本轮需求合法 且 真有补齐量可中断」，见 `topUpIllegalNow` 说明）
        if (!topUpIllegalNow(r.out) && wantsTopUp(r)) {
          r = runOuterLoop(false, undefined, true)
          // ⚠ 记下「本轮是否已中断补齐」：挤压臂必须沿用这个状态（否则会把中断成果撤销，
          // 见下方挤压臂注释的 `banyue-liuyin-lucia` 实测）。
          interrupted = true
        }
      }
      // ===== T165「挤压臂」：装不下就**削掉自动多打的那部分**，而不是丢整个轴 =====
      // 用户口径 2026-10-14（逐字）：
      // > 「我不希望**多打一次资源就导致挤不下然后取消轴模式导致巨大退化**，我希望你**挤不下就不要多打**。」
      //
      // 次序：**中断臂 → 挤压臂 → 退化臂**（越靠后代价越大）。
      // · 中断臂治「补齐把计划顶出去」；本臂治「模块自己自动打满的内容把计划顶出去」；
      // · 两者都救不回才退化为非轴（原行为）。
      //
      // 判据与终止：从 `axisAutoTrim = 1` 起逐个试到装得下为止，上限 `AXIS_AUTO_TRIM_MAX`。
      // **为什么由引擎循环而不是模块自己循环**：只有引擎能回答「这样装得下吗」（要跑完整轮 +
      // 净占用判定），模块侧看不到全队预算 ⇒ 循环只能住在这里。
      // ⚠ 每个候选都是**一次完整外层求值**（含外层不动点），故上限取小（般岳怒相外连段现实量级
      // ≤ 10 组）；到顶仍装不下 ⇒ 落回原路径（退化臂），行为与改动前一致。
      // ⚠ **只在轴态**（`resolvedAxes.length`）且**非锁窗**（本块已在 `lockedStunCount < 0` 内）：
      // 锁窗 = 用户明确意图，引擎不改结构（与退化/降配同款纪律）。
      // ⚠ 只在**没有非法补齐**时试：非法补齐（>200s = 轴要的资源根本填不出来）不是「多打了」，
      // 削内容救不了它，应直接走既有退化路径。
      //
      // ⚠ **必须沿用中断臂的结果状态**（`interrupted`）：若中断臂已经把补齐关掉（`r` 是中断后的
      // 态），挤压臂再以「补齐开着」重跑就等于**把中断臂的成果撤销**——实测 `banyue-liuyin-lucia`
      // 正是这样被拒的：中断臂关掉补齐后候选 net 已到 179.23（≤ 182，装得下），
      // 而挤压臂重开补齐 ⇒ `illegalNext=true` ⇒ 采纳条件 `!topUpIllegal` 判假 ⇒ 12 个候选全被拒。
      // ⇒ 本臂在「中断后」的基线上继续削，与次序「中断 → 挤压 → 退化」的语义一致。
      // ⚠ **本臂入场同样只看「本轮需求是否合法」**（`topUpIllegalNow`，理由同中断臂）：
      // 上一轮遗留的 `threadsApplied.illegal` 与本轮计划无关，不该挡住「削内容保轴」这条路。
      // ⚠ **如实记录：本行对 93 预设是零 delta**（实测「只改中断臂」与「两臂都改」逐位相同）——
      // 因为中断臂跑过之后 `threads` 被整块清零（`convergence.ts`：`interactionTopUp` 重置为
      // `{0,0,0,false}`）⇒ 该路径上 `topUpIllegal ≡ topUpIllegalNow`。二者只在「中断臂**没跑**
      // （本轮无补齐量可中断）而遗留标志为真」时分歧，而那一态未被任何预设触及。
      // **保留理由 = 语义一致性而非实测增益**：同一问题（「本轮需求合不合法」）不该在两条臂上
      // 用两把尺——那正是本卡修的「两套账」形态；且采纳条件（`!overBudget && !topUpIllegal`）
      // 一字未动 ⇒ 只会让本臂**有机会尝试**，永不放行装不下的候选。
      /**
       * **杠杆前置判据**（2026-11-28，用户报「均衡（快）也不快」）：挤压臂只削「模块自动多打」，
       * 全库唯一读者是般岳 `axisAutoTrim`。队里没有这类模块 ⇒ 12 个 trim 候选**输入逐位相同**、
       * 结果必然与基线一致 ⇒ 跳过整条臂。**不改落点**（跳过的档本来就只能产出同一个结果）。
       * 实测该判据在 `sunbringer-roxy-robin` 上省 12 次完整外层求解（w=[2,0,0]：127 → 115 次）。
       */
      const trimLever = axisTrimLeverAvailable()
      if (trimLever && (overBudget(r) || topUpIllegal(r.out)) && r.out.resolvedAxes.length && !topUpIllegalNow(r.out)) {
        hadAxis = true
        for (let trim = 1; trim <= AXIS_AUTO_TRIM_MAX; trim++) {
          const squeezed = runOuterLoop(false, undefined, interrupted, trim)
          // 采纳条件 = **真的装得下**（与中断臂同款「绝对可行」口径：净占用进容差且补齐合法）
          if (!overBudget(squeezed) && !topUpIllegal(squeezed.out)) {
            r = squeezed
            axisAutoTrimmed = trim
            break
          }
        }
      }
      /**
       * ===== 用户裁决（2026-10-21 round 29）：**弃轴之前先试「轴态降配」** =====
       *
       * 用户原话：
       * > 「合轴率上限寻常情况不能动，你说的这个**合轴到上限依旧溢出，那就截断招式**，和 1 一样。」
       * > 「大胆试。**这个连续失衡也能解决一个队伍在两个离散失衡突变的情况**」
       *
       * ## 为什么不是直接保轴（前一轮失败的原因，留痕）
       *
       * 试过「无条件保轴」，但 `1471/1191/1481` 的净占用 207.4s（超 27.4s）撑爆
       * —— 那个规模**截断救不回来**（截断只能砍动作次数，砍不掉「计划本身排不下」）。
       * 试过 6 个「保轴门槛」（溢出 ≤2s / ≤2 窗 / 净占用 ≤预算+2s / +2 窗 / +1 窗 / +1窗+2s），
       * **每个都在别处制造新断崖** —— 因为净占用是连续量、保轴是二元决策，
       * 用连续量的固定阈值切二元决策，必然在阈值处跳变（只是把断崖搬家）。
       *
       * ## 正确顺序：挤压臂 → **轴态降配** → 弃轴
       *
       * 轴态超预算时，先像非轴那样**二分缩交互**（`interactionScale`），
       * 缩到装得下就保轴（轴还在、只是交互次数少了）；缩到 0 仍不行才弃轴。
       * 这样保轴不再有「阈值跳变」——它是**连续降配**的自然结果。
       */
      if ((overBudget(r) || topUpIllegal(r.out)) && r.out.resolvedAxes.length) {
        hadAxis = true
        /**
         * 轴态降配搜索：与非轴降配同一个验收口径（三条相对臂），但**保留轴**。
         * 候选 = `runOuterLoop(false, scale)`（false = 不弃轴）。
         */
        /**
         * **杠杆前置判据**（同前）：轴态降配缩的是 `DOWNSCALED_INTERACTION_FIELDS`（弹刀/格挡/双反/闪反击数）。
         * 三槽全 0 ⇒ 每个 scale 都映射到同一份输入 ⇒ 9 档试算必然同结果 ⇒ 整块跳过。
         */
        const axisScaleCandidates = downscaleLeverAvailable() ? [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1] : []
        let axisKept = false
        for (const scale of axisScaleCandidates) {
          const trial = runOuterLoop(false, scale)
          if (!overBudget(trial) && !topUpIllegal(trial.out)) {
            r = trial
            interactionScale = scale
            axisFallback = false
            axisKept = true
            break
          }
        }
        if (!axisKept) {
          const noAxis = runOuterLoop(true, undefined, undefined, undefined, undefined, stunClipPass, r.out)
          if (!overBudget(noAxis) && !topUpIllegal(noAxis.out)) axisFallback = true
          r = noAxis // 可行与否都进入非轴态：不可行则走下方降配
        }
      }
      // 非轴降配（用户口径 2026-08-30 + 2026-09-11「必须溢出才能达成目标，就不会强行往上加交互次数」）：
      // 金身/招架这类手填交互与轴厚需求本质相同——撑不下都要降配。二分找**最大可行 scale**
      // （6 轮，精度 ~1.6%）；scale→0 仍不行 = 非交互必要时间本身超预算，如实保留报超时。
      //
      // ===== 验收目标（2026-09-11 设计，替换原来的「净占用 ≤ 预算+2s」单臂）=====
      // 单臂的毛病：① 它只看净占用、看不见「还在按比例砍行」（截断）；② 把「截断 ≤1s」并进单臂去收紧
      // 又会把好试算一起拒掉（实测 `yixuan-roxy-lucia`：拒绝全部试算 ⇒ 停在基线态 3.78s 超预算，
      // 而接受 scale=0.90625 ⇒ 0.96s 超预算 + 截断 10.7→1.6s）。所以改成**三条臂、都相对「二分前的基线态」
      // （不是相对绝对阈值）**、各自带 1s 量化容差（与棘轮同源）：
      //   ① `truncation(trial) ≤ truncation(base) + 1s` —— 不许砍得更多；
      //   ② `overBudget(trial) ≤ overBudget(base) + 1s` —— 不许更超预算；
      //   ③ `slack(trial) ≤ slack(base) + 1s` —— 不许把省下的时间变成留白/发呆（用户：「不搞表面工程」）。
      // 这三条一起 = 「**不比改动前更差**，且尽量消掉截断」⇒ 相对棘轮（只拦变差）**构造上不可能变红**，
      // 变红的只可能是 timeGolden 的硬字段（那是有意的改进，按规则 10 归因后重生）。
      /**
       * **手动锁定交互闸门**（用户口径 2026-10-06）：配装页勾「手动锁定交互」后，用户在交互栏填的
       * 次数 = **用户明确意图**（「用户选择交互次数已经确定了交互这一块的难度设置，就可以尽量满足，
       * 自动调整合轴率和其他内容来做到。实在做不到就说哪里做不到」）⇒ 非轴降配**整块不执行**：
       * 不缩交互、不改结构，`interactionScale` 保持 `undefined`，装不下时由
       * `overflowSeconds` / `convergence.truncationBySlot` **如实上报截断**。
       *
       * 同款先例 = 上方 `lockedStunCount < 0` 的「用户明确意图 ⇒ 引擎不改结构」（锁失衡次数时
       * 退化/降配一律不触发，超时如实上报）——本闸门是同一原则补到交互次数上。
       * ⚠ **不删降配代码**：不勾选（缺省 `false`）时下方整块仍服务难度曲线，逐位不变。
       * ⚠ **不需要新增「先提高合轴率」的调用**：合轴吸收（G5 / `comboAlignAbsorbRatio`）在
       * `core/resource/helpers.ts#iterate` 内部，**本来就在降配之前**生效 ⇒ 锁定后它自然先跑
       * （队友前台按溢出量并行吸收），只有吸收不完的剩余才成为截断。
       * ⚠ 只闸**非轴降配**（本块）：上方轴退化换的是「用不用轴」，不缩交互次数（其 `runOuterLoop`
       * 不带 scale），故不在本闸门语义内。
       */
      // @fact engine:降配搜索/手动锁定交互 口径: `ResourceCalcConfig.interactionsLocked === true`（配装页「手动锁定交互」勾选）= 用户在交互栏填的次数是**用户明确意图** ⇒ 非轴降配整块不执行（`downscaleAllowed` 闸门），**非轴路径的** `interactionScale` 保持 `undefined`，装不下时由 `overflowSeconds`/`truncationCuts` 如实上报截断；**2026-10-21 起弃轴前的轴态降配不经过 `downscaleAllowed`，轴态超预算时锁定交互仍会试 scale 并写入 `interactionScale`**；缺省 false ⇒ 本条路径逐位不变（全库预设 ×6 场景 zd DIFF 0）。同款先例 = 锁失衡次数（`lockedStunCount < 0`）。**不新增「先提高合轴率」的调用**——合轴吸收（G5）本就在 `core/resource/helpers.ts#iterate` 内、降配之前生效，锁定后自然先跑（实测 ratio 0→缺省→1 截断 93.69→93.61→31.23s）| 据 用户@2026-10-06·复核@2026-10-08·复核@2026-12-02 | 验 src/composables/__tests__/interactionsLocked.test.ts | 锚 src/composables/resourceCalc/solveTeam.ts#stageResolveFeasibility | 信 确认
      // ⟳复核: 若降配触发臂（`overBudget`/`truncatedToo`）或合轴吸收在 `iterate` 内的**先后顺序**再动，须重对「锁定态下合轴先跑」与「缺省路径逐位不变」（interactionsLocked.test.ts ①②③ + zd.sh）| 到期 2027-01-31
      const downscaleAllowed = resourceConfig.interactionsLocked !== true
      /**
       * **杠杆前置判据**（同前）：非轴降配同样只缩 `DOWNSCALED_INTERACTION_FIELDS`。
       * 全 0 ⇒ 8 档枚举必然同结果 ⇒ 跳过（不改落点：原路径最终也只是「不动」）。
       */
      if (downscaleAllowed && downscaleLeverAvailable() && (overBudget(r) || truncatedToo(r.out)) && !r.out.resolvedAxes.length) {
        // 搜索策略（2026-09-11 第三版，用户裁决）：**枚举候选 scale + 硬约束「真撑得下」取最大可行**。
        // 前两版教训：① 二分假定"可行域是 scale 的下闭区间"，把「截断 ≤1s」并进验收后会在
        // `yixuan-roxy-lucia` 上把好试算全拒（基线 3.78s 超预算）；② "最小截断优先"会把结构性溢出队压到
        // scale=0.0625（交互几乎清零）只为少几秒截断 —— 与「交互只取达成目标的**最少要求**」相反。
        // 本版：SCALES 由大到小扫，**首个「绝对可行」（截断 ≤1s 且净占用超预算 ≤1s）者即采纳**
        // （= 真装进 180s 的最大 scale、保留最多交互）；无绝对可行档 ⇒ 退回首个「三臂不比基线更差且
        // 截断 ≤1s」的相对档（第四版，2026-09-18 R32：相对臂降为兜底——旧版把「比基线好」当终点，
        // yixuan-roxy-lucia 在 0.875 档超预算 1.74s 就停了，真可行的 0.625 档试不到）；
        // 无相对档 ⇒ 第三层「缓解档」（CC-143，2026-09-28：三臂不劣 + 截断比基线少 >1s + 外层 stable，取截断最小；
        // 否则会留下「满交互 + 最大截断」，与「交互只取最少要求」相反）；**仍无人满足 ⇒ 不动**（保基线态、截断如实上报）。
        // **策略的单一事实源 = `resourceCalc/feasibilitySearch.ts`**（纯函数 + 回归测试；判据⑤的`@fact`在那里）。
        // **否决记录（2026-09-13 复现定性）**：曾试过「先用最小候选探一次、失败即跳过扫描」的成本闸门，实测改结果。
        // **根因不是"试算不纯/状态泄漏"**——受控实验证明每个 scale 的试算结果与它前面跑过哪些试算**无关**
        // （0.25 单独跑与跟在 0.0625 后跑，net 均 180.191）；真因是**可行集非下闭**（全库 21 队中 7 队
        // 「存在可行 x 且存在 y<x 不可行」，3 队最小档不可行但更大档可行）⇒「最小档不行 ⇒ 全体不行」的前提为假。
        const baseNet = netOf(r)
        const baseTruncation = r.out.resourceResult.overflowSeconds ?? 0
        const acceptsTrial = (x: RoundOut): boolean => downscaleTrialAccepted({
          trialNet: netOf(x),
          trialTruncation: x.out.resourceResult.overflowSeconds ?? 0,
          baseNet,
          baseTruncation,
          stunEffTime,
          toleranceSeconds: TIME_BUDGET_TOLERANCE_SECONDS,
        })
        const candidates = DOWNSCALE_SCALES
        const best = selectDownscaleScale(candidates, scale => {
          const trial = runOuterLoop(true, scale)
          const trialTruncation = trial.out.resourceResult.overflowSeconds ?? 0
          // CC-149（第 179 轮）：绝对可行**独立判定**，且绝对可行即接受。
          // 旧写法 `feasible = accepted && …` 让兜底的相对三臂否决了首选的绝对可行——违背两层字典序
          // （@fact engine:降配搜索/绝对可行优先）。绝对可行 ⇒ 臂①②必然满足，差别只在臂③「留白不增」：
          // 基线态大量截断时（实测 52.6s）其「留白」是截断后的残量，不代表真实余量，拿它否决真装得下的档
          // ⇒ 最大可行档沿合轴率锯齿（0.125/0.0625/0.125/0.0625，docs/mcp-stun-dual-source.md §21）。
          // 回退点：改回 `const accepted = acceptsTrial(trial) && trialTruncation <= TOL; const feasible = accepted && downscaleTrialFeasible(...)`。
          const feasible = downscaleTrialFeasible({
            trialNet: netOf(trial),
            trialTruncation,
            stunEffTime,
            toleranceSeconds: TIME_BUDGET_TOLERANCE_SECONDS,
          })
          const accepted = feasible || (acceptsTrial(trial) && trialTruncation <= TIME_BUDGET_TOLERANCE_SECONDS)
          // CC-143 第三层「缓解档」：截断仍 > 容差（未 accepted），但三臂不劣且截断比基线少一个容差以上
          // 另要求该档外层 stable：cycle 停点是环内选点（路径依赖），兜底档不拿它（实测不加此条 cycle 2→4）
          const relief = !accepted && trial.outerExit === 'stable' && acceptsTrial(trial)
            && trialTruncation < baseTruncation - TIME_BUDGET_TOLERANCE_SECONDS
          return { accepted, feasible, relief, reliefTruncation: trialTruncation, value: { ...trial, scale } }
        })
        if (best) {
          r = best.value
          axisFallback = hadAxis
          interactionScale = best.scale
        }
      }
    }
    return { r, axisFallback, interactionScale, axisAutoTrimmed }
  }

  const { r: rAfterFeasibility, axisFallback, interactionScale, axisAutoTrimmed } = stageResolveFeasibility(r)
  r = rAfterFeasibility
  const { out: baseOut, outerRounds, outerConverged, outerExit, outerCyclePickedEarlier, capacityResolved } = r
  const out = baseOut.resourceResult
    ? {
        ...baseOut,
        resourceResult: {
          ...baseOut.resourceResult,
          convergence: {
            ...baseOut.resourceResult.convergence,
            outerConverged,
            outerRounds,
            outerExit,
            axisFallback,
            interactionScale,
            // T165 挤压臂读数：0 = 没削（缺省不带该字段，与既有停点逐位同形）
            axisAutoTrimmed: axisAutoTrimmed > 0 ? axisAutoTrimmed : undefined,
            outerCyclePickedEarlier: outerCyclePickedEarlier || undefined,
            /**
             * **T180**：本结果是否走过「环退出 ⇒ kStar 结算」那条通道（含 `PROBE_STUN_NEXT=trace` 的按实测窗数重排）。
             * 在此之前该变量只写不读（`runOuterLoop` 的返回值里最后一个字段没人消费）⇒ 判据想断"这一格确实走了
             * 结算路径"只能去猜 `outerExit`，而两种实现下 `outerExit` 都是 `stable`（**负控证明它无判别力**：
             * 还原旧上界后 ① 仍绿）。暴露成读数后，判据直接断它。
             */
            capacityResolved: capacityResolved || undefined,
          },
        },
      }
    : baseOut
  /**
   * ===== 步 3 实验：连续失衡覆盖率**只喂结算侧**（施工图 §8c 第 1 步）=====
   *
   * 开关 `PROBE_STUN_CONT_COV`：`formula` = 失衡值公式（§1 口径，e = 每秒失衡值 × 窗长），
   * `trace` = 轴栈逐窗实测填充率（用户 2026-10-25「应该有前面失衡期的数据」），
   * `clip` = ★ A10 口径：装配溢出 `overflowSeconds` 记到**最后一窗的时间里**（覆盖率扣它，不砍行）——
   *   用户 2026-11-01 裁明的连续失衡机制。**已进默认**（2026-11-01，A10 第 2 步）；
   *   回退 = `PROBE_STUN_CONT_COV=off`（与 `PROBE_STUN_CLIP_ITER=off` 配套 ⇒ 退回改动前）。
   * `phase` = 试过的「按余量比例给部分窗」口径（= 池 `continuousStunCount` 的整数+小数，与
   *   `stunPhaseTimeline#trailingFraction` 同源）。**不设 = 逐位不变**（默认关）。
   *   ⛔ **已否决（2026-11-01，用户裁明机制后）**：失衡只有「开窗 / 不开窗」两态
   *   （`stunWindowDuration` 按队伍固定），「攒 X% 条 ⇒ 给 X% 窗」是额外假设。
   *   **连续失衡的真正机制 = 满条开窗后总时间超 180s，把溢出从最后一窗的时间里丢弃（时钟截断）**
   *   ——那是 A10 四步放开 `physicalMax` 的活，不是本条。实测 97/103 队全上升 +0.03%~+7.11%，
   *   仅留作否决记录，**不要改成默认**。
   *
   * 换的是 `out.stunCoverage`（= 伤害池易伤与行级 `stunCoverage` 的唯一输入），
   * **不换**迭代内部用的那份（`runOuterLoop` 每轮用的是它自己的局部 `stunWindowFraction(stunCount, …)`），
   * 所以失衡次数 / 时间账 / 轴栈全部保持整数口径 —— 这正是实验目的：
   * 先量「把末窗兑现折进易伤」对伤害的影响，以及会不会触发 §41 那种「覆盖率↑ ⇒ 攒条↓ ⇒ 池塌陷」。
   */
  let finalOut = out
  /**
   * 口径选择：**缺省 = `clip`**（A10 已进默认）；`off` = 整块不生效（回退到改动前，零 delta）；
   * `formula` / `trace` / `phase` = 保留的实验口径（`phase` 已被用户否决，仅留否决记录）。
   */
  const contRaw = probeFlag('PROBE_STUN_CONT_COV')
  const contMode = contRaw === 'off' ? '' : (contRaw || 'clip')
  if (contMode && stunEffTime > 0 && stunWindowDur > 0) {
    if (contMode === 'clip') {
      /**
       * ★ A10 口径（用户 2026-11-01 裁明机制）：满条开出的窗装不进 180s 时，
       * **溢出从最后一窗的时间里丢掉**（不是砍非失衡招式）——
       * 覆盖率 = 原覆盖率 − overflow/eff（同分母，不重算、不引入不同源）。
       * ⚠ 覆盖率只扣截断秒，**行侧的 cut 仍在**（A10 第 2 步未做行恢复）⇒ 本口径是下界。
       */
      /**
       * **上限 = 一窗，口径 = max(装配溢出, 攒条截短 δ)**——与两趟块内 `clampClip` **同一算式**，
       * 且已按 `stunClipPass`（本次求值实际生效的 clip）收敛过 ⇒ 覆盖率扣的就是轴栈真按它排窗的那个量。
       */
      /**
       * **冻结失衡状态时用钉住的 δ**（2026-11-09）：stunClipLock 由分析器给（副词条评分），
       * 语义 = 「这两帧处在**同一个**失衡状态上」——次数由 enemy.stunCountLock 钉，
       * 末窗截短由本条钉。两帧同 K、同 δ ⇒ 覆盖率逐位相同 ⇒ 主评分退化成纯属性收益。
       * 缺省 undefined ⇒ 逐位不变（生产路径不受影响）。
       *
       * ⚠ 同时把 δ 写回 convergence.stunContinuityClip：否则会出现「覆盖率按冻结值算、
       * 展示按帧自算值显示」两个物理量（同 R37 的 C 项纪律）。
       * 恒等式依旧成立：K×W − coverage×effTime ≡ clip（coverage 就是由它扣出来的）。
       */
      const clipOverride = resourceConfig.stunClipLock
      const clipSec = clipOverride ?? deliveredStunWindowClip(out.resourceResult, stunWindowDur, continuityTruncEnabled())
      const clipped = Math.max(0, out.stunCoverage - clipSec / stunEffTime)
      if (clipped !== out.stunCoverage) finalOut = { ...out, stunCoverage: clipped }
      if (clipOverride !== undefined && clipOverride !== (out.resourceResult.convergence.stunContinuityClip ?? 0)) {
        finalOut = {
          ...finalOut,
          resourceResult: {
            ...finalOut.resourceResult,
            convergence: { ...finalOut.resourceResult.convergence, stunContinuityClip: clipOverride },
          },
        }
      }
    } else {
      /** 已兑现的等效窗数：`trace` 用轴栈逐窗实测、`phase` 用池连续计数、其余用公式 */
      const realized = contMode === 'trace'
        ? realizeStunWindows(buildStunTimeline({
            stunCount: out.stunPool.stunCount,
            windowDuration: stunWindowDur,
            effectiveTime: stunEffTime,
            windows: out.axisStack?.windowTrace,
          })).realizedWindows
        : contMode === 'phase'
          ? continuousStunCount(out.stunPool)
          : continuousStunSplitOf(out.stunPool).realizedWindows
      const contCoverage = stunWindowFraction(realized, stunWindowDur, stunEffTime, out.stunVerdictLostSeconds)
      if (contCoverage !== out.stunCoverage) finalOut = { ...out, stunCoverage: contCoverage }
    }
  }
  /**
   * **滞后读数回填**（2026-11-10，用户报「知更鸟每毁伤回能 420，可全队毁伤只有 26 次」）。
   *
   * 有些读数天然走**上一轮**资源解（外层不动点通道，如「全队毁伤次数」）。外层停点若落在环上
   * （1661/1601/1611 实测：失衡静止、反馈 26↔28 翻面，环里不存在自洽成员），末轮用到的滞后值
   * 就会与它自己的输出差一拍 ⇒ 明细 15×28 与结果 26 次自相矛盾。
   *
   * 落点 = **停点确定之后**（此处），因此回填**不参与任何循环输入**：只把本槽的滞后读数按本局
   * 最终结果绝对重写，收敛轨迹与资源/时间账逐位不变。模块声明能力 patchTeamReadouts
   * （规则 6：引擎不认 agentId）；未声明的模块零影响。
   */
  const chars = finalOut.resourceResult.characters
  for (const c of chars) getAgentMechanic(c.agentId)?.patchTeamReadouts?.({ characters: chars })
  // 纯追加诊断：只读最终接受轮，不回写资源、选点、覆盖或伤害。
  const triggerEventStream = buildDefaultTriggerEventStream(
    finalOut.axisStack,
    stunEffTime * 1000,
  )
  return { out: { ...finalOut, triggerEventStream, agentTriggerTimelines: buildAgentTriggerTimelines(triggerEventStream) } }
}
