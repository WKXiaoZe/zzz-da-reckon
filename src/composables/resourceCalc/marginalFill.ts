import { TIME_BUDGET_TOLERANCE_SECONDS } from '@/core/resource'
import { netFrontlineOccupation } from '@/core/resource/timeOccupation'
import { activeRowFusionRulesSnapshot } from '@/logicEditor/fusion'
import type { EvalConfig } from '@/stores/config'
import type { useCatalogStore } from '@/stores/catalog'
import type { ResourceCalcConfig } from '@/types/resource'
import { setPendingFillSeed } from './convergence'
import { fillCacheEnabled, fillCacheKey, fillCacheLookup, fillCacheStats, fillCacheStore } from './fillCache'
import { freezeCached } from './freezeCached'
import { identityOf } from './memoIdentity'
import type { CalcRoundResult } from './roundResult'

/**
 * 边际填充求值器：拥有填充缓存键、候选搜索与“宁可留白也不退步”的采纳护栏。
 * 调用方只提供真实求值入口与显式场景；候选不得绕回另一份配置快照。
 */
export function createMarginalFillEvaluator({
  configStore,
  catalogStore,
  memoNamespace,
  computeCalcOutput,
}: {
  configStore: EvalConfig
  catalogStore: ReturnType<typeof useCatalogStore>
  memoNamespace: string
  computeCalcOutput: (base: ResourceCalcConfig) => CalcRoundResult
}): (base: ResourceCalcConfig) => CalcRoundResult {
  /**
   * **填充搜索的跨渲染缓存**（2026-11-10，动机 / 键纪律 / 容量实测见 `resourceCalc/fillCache.ts` 头注释）。
   *
   * 键 = 引擎真正读到的输入（`configStore.$state` **逐项** + 目录身份 + 行融合规则 + 引擎入参派生面 +
   * 探针旗标取值），**不是**整份 state 深拷贝、也不把 store 对象当键。
   * 命中直接返回上一次的 `CalcRoundResult`（外层已 `freezeCached` 深冻结；引擎对同一输入逐位确定）。
   *
   * 为什么值得有第二层（外层 `calcOutputMemo` 已经缓存整条 calcOutput）：外层键是**整份** `$state`，
   * 里面有几项**引擎零读点却会换键**（`timeWeightStrategy` / `subStatAllocationManual` / `appliedBoss.at`），
   * 且容量只有 16（105 队扫描一轮就淘汰）⇒ 「同一份引擎输入被重复求值」在外层仍会落空、填充搜索重跑。
   * 实测（2026-11-10）：外层关掉时，全库 102 队扫两轮，本层第二轮整轮命中、墙钟 12.6s → 0.25s（51×）。
   * ⚠ 副作用边界：外层开着的**单队交互**本层命中率是 0%（外层先接住）—— 本层不为此放宽键。
   */
  function fillCacheKeyOf(base: ResourceCalcConfig): string {
    return fillCacheKey({
      state: configStore.$state as unknown as Record<string, unknown>,
      catalogIdentity: identityOf(catalogStore.catalog),
      teammateBuffGroupsIdentity: identityOf(catalogStore.teammateBuffGroups),
      buildRecommendationsIdentity: identityOf(catalogStore.buildRecommendations),
      teammateBuffsReady: catalogStore.teammateBuffsReady,
      rowFusionRules: activeRowFusionRulesSnapshot(),
      // build 阶段面板（天赋 / 音擎 / 驱动盘 / 队友 buff 的折算产物）＋局外面板：直接取引擎入参，
      // 派生输入不必逐条登记（登记漏一项 = 静默错值）。
      panels: base.characters.map(c => [c.panel, c.outOfCombatPanel ?? null]),
      // 操作轴候选共享 store 状态，但引擎实际读到的 setting 不同；填充缓存同样按档隔离。
      operationAxisMemoNamespace: memoNamespace,
      // 预算标量 + 失衡计划投影 + 合轴吸收比 + 手动锁定 + 锁定失衡次数：`computeCalcOutput` 的另外几个入参
      engineScalars: [
        base.totalTime, base.invincibleTime, base.bossStunValue, base.shieldCount, base.energyShieldCount,
        base.maxIterations, base.stunPlanProjection, base.comboAlignAbsorbRatio, base.interactionsLocked,
        configStore.enemy.stunCountLock,
      ],
    })
  }

  function computeWithFill(base: ResourceCalcConfig): CalcRoundResult {
    // 均衡（快）允许近似：只算基线，不为留白额外跑 1~2 组候选。开关经 mechanicSettings 进缓存键。
    if (base.balancedFastApproximation) return computeCalcOutput(base)
    // 关缓存（测试对拍 / 诊断）⇒ 与接缓存前逐位相同的旧路径（连键都不算，零额外开销）
    if (!fillCacheEnabled()) {
      fillCacheStats.bypass++
      return computeWithFillUncached(base)
    }
    const key = fillCacheKeyOf(base)
    const hit = fillCacheLookup(key)
    if (hit !== undefined) return hit
    const out = freezeCached(computeWithFillUncached(base))
    fillCacheStore(key, out)
    return out
  }

  /**
   * ===== 边际填充搜索（2026-11-10）=====
   *
   * 用户口径：「生产一点点消耗一点点」，并且**即便超时也不触发动作切换**（切换会反向砍一批招式、失衡次数也掉）；
   * 临界填充要自动停在超时之前。
   *
   * 实测依据（roxy 队 1601/1621/1661，2026-11-10）：留白 11.93s；把「平A 填充量」当连续旋钮逐档钉住后，
   * 落点是**双峰**的 —— {5.5 … 7.2} 一档盆内：留白 4.51s、失衡仍 3 窗、零截断、伤害 18.12M→**19.17M**；
   * 再多 0.05s 就跳崖（失衡 3→2、截断 10.3s、伤害 16.7M）。旧「从满额折半下探」只采 {11.96, 5.98, 2.99, 1.50}，
   * 四档全在坏盆 ⇒ 全被拒 ⇒ 留白原样留着。
   *
   * 为什么放在**顶层求值**这一层而不是引擎内部：引擎的候选重跑会污染外层不动点（实测把同一队从
   * 18.1222M/3 窗变成 18.0224M/2 窗，cfg 深拷贝也隔离不了模块级状态），而顶层重算是本仓既有模式
   * （轴退化/降配/kStar 重跑都走这条）。
   *
   * 护栏（两条都过才采纳，否则原样返回基线 = 宁可留白，不退步）：
   *   ① 截断不变多（`overflowSeconds ≤ 基线 + 容差`）—— 「买留白」的代价不许是砍招式；
   *   ② 失衡次数不下降；③ 留白确实变小。
   *
   * 成本：只有留白 > 1s 的队才会搜（全库 102 队里实测 10 队），且只在此类队上多 1~2 次顶层求值。
   *
   * ⚠ 本函数只在缓存 **miss** 时跑（2026-11-10 起）；`computeWithFill` 是带缓存的外层。
   *   搜索与护栏语义一字未改 —— 缓存只决定「要不要重跑」，不参与任何判定。
   */
  function computeWithFillUncached(base: ResourceCalcConfig): CalcRoundResult {
    fillCacheStats.baselines++
    const baseOut = computeCalcOutput(base)
    const baseRr = baseOut.resourceResult
    if (!baseRr) return baseOut
    const idle = baseRr.convergence.timeBudgetIdleSeconds
    if (!(idle > TIME_BUDGET_TOLERANCE_SECONDS)) return baseOut
    const baseCut = baseRr.overflowSeconds ?? 0
    const baseStun = baseOut.stunPool.stunCount
    // 档位预算：留白 > 2s 试两档（{0.6, 1}×留白），否则一档就够（实测多数 T1 队一档即命中）。
    const fractions = idle > 2 ? [0.6, 1] : [0.6]
    let best: CalcRoundResult | null = null
    let bestIdle = idle
    for (const frac of fractions) {
      const seed = idle * frac
      /**
       * ⚠ **候选必须走与真实求值同一条入口**（2026-11-11，实测归因）。
       *
       * 旧写法在这里另造一份 `{...base, characters: 深拷贝, timeBudgetRefundSeed: seed}` 传给
       * `computeCalcOutput`。但 `runCalcRound` 读的是 `resourceConfig.value`（composable 的 computed），
       * **不是** solveTeam 的入参 —— 于是「外层深拷贝」与「引擎实际读的那份」是两个不同对象：
       * 引擎看到的 characters 是原件，而 solveTeam 拿到的标量/引用来自拷贝。
       * 实测后果（`auto-1051-1481-1451`，seed 0.69）：候选帧读出 gross=62060 / 失衡 2 窗，
       * 而同一份输入走干净求值是 gross=62488 / 3 窗 —— 428 点毛失衡值的假分歧，
       * 恰好够把一支「余量为 0」的队伍从 3 窗翻到 2 窗，于是护栏按「宁可留白也不退步」拒填。
       *
       * 修法：**不再另造 cfg**。种子本来就有专用通道（`convergence#setPendingFillSeed`），
       * 而 `runCalcRound` 在种子存在时**自己**会深拷贝 characters（那一层才是引擎真正读的、
       * 也是真正需要隔离相位/记录写回的那一层）⇒ 这里传 `base` 本身就是「与真实求值同一条入口」。
       *
       * 判据：`marginalFill` 的「同一 seed，冷求值 ≡ 候选求值」逐位相同。
       */
      setPendingFillSeed(seed)
      let cand: CalcRoundResult
      fillCacheStats.candidates++
      try {
        cand = computeCalcOutput(base)
      } finally {
        setPendingFillSeed(null)
      }
      const candRr = cand.resourceResult
      if (!candRr) continue
      const candIdle = candRr.convergence.timeBudgetIdleSeconds
      const candCut = candRr.overflowSeconds ?? 0
      if (candCut > baseCut + TIME_BUDGET_TOLERANCE_SECONDS) continue
      if (cand.stunPool.stunCount < baseStun) continue
      // ⚠ 截断为 0 ≠ 没超预算：装配截断只削招式行，物化净占用仍可能 > 预算（实测 4 支队 over 0→0.1~2.1）。
      // 超预算是被轴退化/降配/队伍对比消费的硬不变量，候选一并拒掉。
      const candNet = netFrontlineOccupation(candRr)
      const candBudget = candRr.totalTime - configStore.enemy.invincibleTime
      // 零容差（只留浮点余量）：棘轮的自洽断言按零容差比对 `over`，1s 容差会把 0.1~0.4s 的超预算放过去。
      if (candNet > candBudget + 1e-3) continue
      if (!(candIdle < bestIdle - 0.1)) continue
      best = cand
      bestIdle = candIdle
    }
    return best ?? baseOut
  }
  return computeWithFill
}
