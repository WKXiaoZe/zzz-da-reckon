/** 异常伤害汇总器：把共享结算公式与窗口投影汇总为紊乱、乱流和畏缩 DoT 结果。 */
import type { PanelValues } from '@/types/catalog'
import type { TeamMechanic } from '@/mechanics/types'
import type {
  AnomalyContribution, AnomalyElementTriggers, CorrosionSource, CoweringDotResult,
  DamageCalcConfig, DisorderApproximationOption, DisorderDamageDetail, DisorderDamageResult,
  ExplicitAnomalyLifecycleEvent, TurbulenceDamageDetail, TurbulenceDamageResult,
} from '@/types/resource'
import { getBaseElement } from '@/data/anomalyElement'
import { enemyResistanceOf } from '@/utils/elementStatKeys'
import { enemyResReductionOf, selfResIgnoreOf } from '@/core/resistanceChannels'
import { emptyPanel, panelAt } from '../panel'
import { resolveExplicitAnomalyLifecycle } from './explicitEvents'
import { resolveAnomalyCorrosion } from './corrosion'
import { TURBULENCE_BASE_MULTIPLIER } from './scenarioRows'
import { resolveDisorderApproximation } from './disorderApproximation'
import {
  anomalyTickProfile, calcAnomalyCritExpect, calcAnomalyMass,
  calcDisorderEventSettlement, calcDisorderSettlement, calcEnemySideMultiplier,
  getAnomalyDuration, getMainApplierSlot,
  planDisorderEvents, remainingTickMultiplier, round,
  type DisorderElementInput,
} from './helpers'

/** 无维琳娜时的空风蚀状态（队里有别的风角色时的逐位等价替身：boosted=0 ⇒ 乱流不加 +150%） */
const EMPTY_CORROSION: CorrosionSource = {
  turbulenceCount: 0,
  microCycloneCount: 0,
  broadCycloneCount: 0,
  boostedTurbulenceCount: 0,
  c2WindGainExpected: 0,
  cinema6RefundCount: 0,
  finalCorrosion: 0,
  note: '',
}

function allocateBoostedEvents(globalTotalEvents: number, elementEvents: number, boostedEvents: number, processedBefore: number): number {
  if (globalTotalEvents <= 0 || elementEvents <= 0 || boostedEvents <= 0) return 0
  const before = Math.floor((processedBefore / globalTotalEvents) * boostedEvents)
  const after = Math.floor(((processedBefore + elementEvents) / globalTotalEvents) * boostedEvents)
  return Math.max(0, Math.min(elementEvents, after - before))
}

/**
 * @fact engine:anomaly/普通紊乱·显式生命周期 口径: 仅当 apply/overwrite 覆盖完整普通紊乱次数时逐事件取 victim naturalEnd−overwrittenAt，tick 按 victim 元素查共享表并 floor；缺时序入口默认继续 α，显式 approximation 仅 aggregate fallback 调 resolver，explicit details 每行 events=1，不把 trigger/assault/shatter/后台 DoT 当 victim | 据 用户显式事件任务@2026-12-03 + B37/B42 tick锚 + disorder-algorithm-options@2026-12-05·复核@2026-12-08 | 验 src/core/anomalyPool/__tests__/explicitEvents.test.ts + src/composables/__tests__/anomalyAlgorithmOptions.test.ts | 锚 src/core/anomalyPool/damageSummary.ts#calcDisorderDamage | 信 高
 * ⟳复核: 显式 apply/overwrite 生命周期、victim 元素 tick 表或 aggregate fallback 优先级变化时，重跑逐事件、floor 边界、负面对照与缺省 α 测试 | 到期 2027-03-31
 */
export function calcDisorderDamage(
  elements: DisorderElementInput[],
  disorderCount: number,
  panels: PanelValues[],
  config: DamageCalcConfig,
  /**
   * 开局空窗（秒）：紊乱 T 也要减它（见 `disorderRemainingTime`）。
   * 有风属性时内部自动忽略（`hasWindChar`）。
   */
  openingGapSeconds = 0,
  hasWindChar = false,
  /** 完整显式生命周期：提供后逐事件结算；缺省保留旧聚合近似，不制造实例精度。 */
  explicitEvents?: readonly ExplicitAnomalyLifecycleEvent[],
  /** 仅 aggregate fallback 消费；显式生命周期优先且逐位不变。 */
  disorderApproximation?: DisorderApproximationOption,
): DisorderDamageResult | undefined {
  const explicitDisorders = explicitEvents === undefined
    ? undefined
    : resolveExplicitAnomalyLifecycle(explicitEvents).disorders
  if (explicitDisorders && explicitDisorders.length !== disorderCount) {
    throw new RangeError(`explicit Disorder count ${explicitDisorders.length} does not complete aggregate count ${disorderCount}`)
  }
  const plan = explicitDisorders
    ? explicitDisorders.map(event => ({
      element: event.element,
      applierSlot: event.applierSlot,
      triggerSlot: event.triggerSlot,
      events: 1,
    }))
    : planDisorderEvents(elements, disorderCount)
  if (plan.length === 0) return undefined

  const details: DisorderDamageDetail[] = []
  let totalDamage = 0

  // 被覆盖次数与触发者由 planDisorderEvents 统一分配（与 calcPerSlotDisorderTriggers 同一份规则，CC-487）
  for (let eventIndex = 0; eventIndex < plan.length; eventIndex++) {
    const { element, applierSlot, triggerSlot, events } = plan[eventIndex]
    const explicit = explicitDisorders?.[eventIndex]
    const applierPanel = panelAt(panels, applierSlot) ?? emptyPanel()
    const triggerPanel = panelAt(panels, triggerSlot) ?? emptyPanel()

    // 显式事件永远优先；只有 aggregate fallback 才调用候选 resolver。
    // 异常持续时间加成只影响完整时长，不影响积蓄；物理畏缩秒数 bonus 仍读 profile.remainingTime。
    const profile = explicit ? undefined : resolveDisorderApproximation(
      elements, element, getAnomalyDuration(applierPanel, element),
      openingGapSeconds, hasWindChar, disorderApproximation,
    )
    const T = explicit?.remainingTime ?? profile!.remainingTime
    const tick = explicit ? anomalyTickProfile(getBaseElement(element), T) : undefined

    const settled = calcDisorderEventSettlement(
      element, applierPanel, triggerPanel, T, config, profile?.remainingTickMultiplier,
    )
    const { anomalyMass, settlementMultiplier, disorderMultiplier } = settled
    const perEventDamage = settled.damage
    const damage = perEventDamage * events * config.globalAnomalyMultiplier

    details.push({
      element,
      applierSlot,
      triggerSlot,
      // 显式路径保留原始 remaining：展示舍入不得把 0.999/0.499 的 0-tick 边界显示成 1/0.5。
      remainingTime: explicit ? T : round(T),
      disorderMultiplier: round(disorderMultiplier),
      anomalyMass: round(anomalyMass),
      settlementMultiplier: round(settlementMultiplier, 4),
      events,
      perEventDamage: round(perEventDamage),
      damage: round(damage),
      ...(explicit ? {
        eventId: explicit.eventId,
        victimInstanceId: explicit.victimInstanceId,
        appliedAt: explicit.appliedAt,
        fullDuration: explicit.fullDuration,
        overwrittenAt: explicit.overwrittenAt,
        remainingTimeSource: 'explicit-apply-overwrite' as const,
        source: explicit.source,
        applySource: explicit.applySource,
        tickCount: tick!.tickCount,
        tickInterval: tick!.tickInterval,
        tickMultiplier: tick!.tickMultiplier,
        remainingTickMultiplier: tick!.remainingTickMultiplier,
      } : profile!.algorithm !== 'legacy-alpha' ? {
        algorithm: profile!.algorithm,
        modelVersions: profile!.modelVersions,
        expectedTicks: profile!.expectedTicks,
        tickInterval: profile!.tickInterval,
        tickMultiplier: profile!.tickMultiplier,
        remainingTickMultiplier: profile!.remainingTickMultiplier,
      } : {}),
    })

    totalDamage += damage
  }

  return {
    details,
    totalDamage: round(totalDamage),
    count: disorderCount,
    avgDamage: round(disorderCount > 0 ? totalDamage / disorderCount : 0),
  }
}

/**
 * 计算乱流结算区乘数（继承异常增伤和异常暴击）
 *
 * 结算区 = 抗性区 × 易伤区 × 失衡易伤区 × 异常增伤区 × 异常暴击区
 *
 * 注意：乱流继承异常增伤和异常暴击（与紊乱不同）
 * 乱流由风底属性提供者结算，结算区使用风属性角色面板（不限维琳娜；风蚀强化另按维琳娜认人，CC-D3）
 *
 * @param windPanel 风属性角色面板（乱流触发者）
 * @param element 非风异常元素（用于查找boss抗性）
 * @param enemyResistances 各元素伤害抗性（boss有偏好，如火抗冰弱）
 * @param enemyResReduction 全局减抗（百分比）
 * @param stunned 是否处于失衡状态
 * @param stunMultiplier 失衡易伤基础倍率
 */
function calcTurbulenceSettlement(
  windPanel: PanelValues,
  sourcePanel: PanelValues,
  element: string,
  enemyResistances: Record<string, number>,
  enemyResReduction: number,
  stunned: boolean | number,
  stunMultiplier: number,
): number {
  const p = windPanel

  // 1. 抗性乘区（非风元素的伤害抗性；按属性口径元素取，与元素减抗同口径）
  const baseRes = enemyResistanceOf(enemyResistances, element)
  // 乱流抗性无视（%）：通用面板字段，由角色模块 applyPanel 写入（现为维琳娜 1 命 20；CC-36b 2026-09-27，原读 velinaCinema1）
  // 三通道（2026-11-09）：乱流属异常族 ⇒ 吃「通用 + 异常无视」，**不吃**直伤无视。
  const turbulenceResIgnore = p.turbulenceResIgnore
  const totalResReduction = enemyResReduction + enemyResReductionOf(p, element)
    + selfResIgnoreOf(p, 'anomaly', element) + turbulenceResIgnore
  // 1–3. 抗性区 × 易伤区 × 失衡易伤区
  const enemyMult = calcEnemySideMultiplier(p, baseRes, totalResReduction, stunned, stunMultiplier)

  // 4. 异常增伤区（乱流继承异常增伤）
  const anomalyDmgBonus = p.anomalyDmgBonus + (element === 'wind' ? p.windAnomalyDmgBonus : 0) + p.turbulenceDamageBonus
  const anomalyDmgMult = 1 + anomalyDmgBonus / 100

  // 5. 异常暴击区：乱流继承触发者的通用异常暴击；物理强击乱流额外继承强击暴击
  // 乱流不吃简的潜能强击爆伤：简潜能只给简自身触发的强击。
  const critMult = calcAnomalyCritExpect(p, element, sourcePanel, { includeSelfAssaultBonus: false })

  return enemyMult * anomalyDmgMult * critMult
}

/**
 * 计算乱流伤害详情（有风属性时）
 *
 * 实现逻辑：
 * - 风化窗口内 DoT / 冻结不结算（被乱流吸收；伤害侧折算见 windEffectiveTriggerCount）
 * - 风化窗口内不触发紊乱，触发乱流
 * - 结算区用 windSlot（风底属性提供者）的面板，继承异常增伤和异常暴击；风蚀强化只认维琳娜（CC-D3）
 * - 异常质量来自非风角色
 * - T = 非风异常默认持续时间（风化不被覆盖，T可吃满）
 * - 乱流次数 = 非风元素触发次数之和，按风化时长 / 3秒CD 的槽位封顶（多次风化窗口合并，不封顶）
 *
 * @param nonWindElements 非风元素列表（element, triggerCount, applierSlot）
 * @param windSlot 风属性角色slot（用于乱流结算区）
 * @param panels 各角色面板
 * @param config 伤害计算全局配置
 * @param teamMechanics 在队角色机制模块 + 槽位（风蚀状态经 `anomalyCorrosion` 能力查询；r399 CC-373）
 */
export function calcTurbulenceDamage(
  nonWindElements: AnomalyElementTriggers[],
  windSlot: number,
  panels: PanelValues[],
  config: DamageCalcConfig,
  windTriggerCount = 0,
  maxCount = Number.POSITIVE_INFINITY,
  teamMechanics: readonly TeamMechanic[],
): TurbulenceDamageResult | undefined {
  if (nonWindElements.length === 0) return undefined

  // 乱流次数 = 非风元素触发次数之和
  const rawCount = nonWindElements.reduce((sum, e) => sum + e.triggerCount, 0)
  // 乱流3秒CD：按实际风化时长折算 maxCount
  const turbulenceCount = Math.min(rawCount, Math.max(0, maxCount))

  if (turbulenceCount <= 0) return undefined

  // 风蚀 = 维琳娜专属资源 ⇒ 按在队模块的 `self` 认人（r399 CC-373），不按「队里第一个风属性角色」
  // （CC-D3 2026-09-25）。队里无维琳娜 ⇒ `undefined` ⇒ 本次乱流**不吃** +150% 强化倍率
  // （旧的按风槽取面板的写法会给 1621/1631 队凭空加 150% 倍率区）。
  // 结算区仍用 `windPanel`（乱流触发者 = 风底属性提供者，**与风蚀归属无关**：乱流本身是
  // 风化状态的通用机制，谁提供风化谁结算；只有风蚀/气旋是维琳娜专属）。
  const windPanel = panelAt(panels, windSlot) ?? emptyPanel()
  const corrosionState = resolveAnomalyCorrosion(
    teamMechanics,
    panels,
    turbulenceCount,
    windTriggerCount,
  ) ?? EMPTY_CORROSION

  // 如果总数超过上限，按比例缩减各元素的次数
  const scale = rawCount > turbulenceCount ? turbulenceCount / rawCount : 1

  const details: TurbulenceDamageDetail[] = []
  let totalDamage = 0
  let totalBoostedCount = 0

  let processedTurbulenceEvents = 0

  for (const { element, triggerCount, applierSlot } of nonWindElements) {
    const applierPanel = panelAt(panels, applierSlot) ?? emptyPanel()

    // T = 非风异常剩余时间；异常持续时间加成只影响这里，不影响积蓄
    const T = getAnomalyDuration(applierPanel, element)

    // 乱流倍率 = 基础倍率 + 剩余 T 秒按跳折算；维琳娜2风蚀强化在倍率区加算+150%。
    const baseElement = getBaseElement(element)
    const turbulenceMultiplier =
      (TURBULENCE_BASE_MULTIPLIER[baseElement] ?? TURBULENCE_BASE_MULTIPLIER.ice) +
      remainingTickMultiplier(baseElement, T)

    // 该元素的乱流次数（按CD上限缩放）
    const events = Math.floor(triggerCount * scale)
    const boostedEvents = allocateBoostedEvents(turbulenceCount, events, corrosionState.boostedTurbulenceCount, processedTurbulenceEvents)
    processedTurbulenceEvents += events
    totalBoostedCount += boostedEvents

    // 异常质量（乱流不继承 anomalyDmgBonus，结算区已通过 calcTurbulenceSettlement 独立应用）
    const anomalyMass = calcAnomalyMass(
      applierPanel,
      turbulenceMultiplier,
      element,
      config.enemyDefense,
      config.enemyDefReduction,
      false,
    )
    const boostedAnomalyMass = boostedEvents > 0 ? calcAnomalyMass(
      applierPanel,
      turbulenceMultiplier + 150,
      element,
      config.enemyDefense,
      config.enemyDefReduction,
      false,
    ) : anomalyMass

    // 结算区（风底属性提供者的面板，继承异常增伤和异常暴击）
    const settlementMultiplier = calcTurbulenceSettlement(
      windPanel,
      applierPanel,
      element,
      config.enemyResistances,
      config.enemyResReduction,
      config.stunned,
      config.stunMultiplier,
    )

    // 单次乱流伤害 = 异常质量 × 结算区
    const perEventDamage = anomalyMass * settlementMultiplier

    const boostedPerEventDamage = boostedAnomalyMass * settlementMultiplier
    const normalEvents = Math.max(0, events - boostedEvents)
    const damage = (perEventDamage * normalEvents + boostedPerEventDamage * boostedEvents) * config.globalAnomalyMultiplier

    details.push({
      element,
      applierSlot,
      count: events,
      boostedCount: boostedEvents,
      remainingTime: round(T),
      turbulenceMultiplier: round(boostedEvents > 0 ? turbulenceMultiplier + 150 : turbulenceMultiplier),
      anomalyMass: round(anomalyMass),
      settlementMultiplier: round(settlementMultiplier, 4),
      damage: round(damage),
    })

    totalDamage += damage
  }

  return {
    details,
    totalDamage: round(totalDamage),
    count: turbulenceCount,
    boostedCount: totalBoostedCount,
    avgDamage: round(turbulenceCount > 0 ? totalDamage / turbulenceCount : 0),
  }
}

/**
 * 计算爱丽丝畏缩固定 DOT 伤害
 *
 * 机制：畏缩状态下，每 dotInterval 秒造成 assaultDamage × dotRatio% 的固定异常伤害。
 * DOT 持续整个物理异常覆盖时间（覆盖率 100% 等效于 180 秒）。
 *
 * @param physicalContribs 物理元素积蓄贡献明细（用于找到施加者面板）
 * @param panels 各角色面板
 * @param dotCoverageTime 物理异常覆盖时间（秒）
 * @param config 伤害计算全局配置
 */
export function calcCoweringDot(
  physicalContribs: AnomalyContribution[],
  panels: PanelValues[],
  dotCoverageTime: number,
  config: DamageCalcConfig,
): CoweringDotResult | undefined {
  const cc = config.coweringConfig
  if (!cc) return undefined
  if (!physicalContribs || physicalContribs.length === 0) return undefined
  if (dotCoverageTime <= 0) return undefined

  // 找到主要物理施加者
  const applierSlot = getMainApplierSlot(physicalContribs)
  const applierPanel = panelAt(panels, applierSlot) ?? emptyPanel()

  // 计算单次强击（物理异常）伤害
  const assaultDamage = calcAnomalyMass(
    applierPanel,
    cc.assaultBaseMultiplier,
    'physical',
    config.enemyDefense,
    config.enemyDefReduction,
  )

  // 结算区乘数（来自施加者 + 全局debuff）
  const settlementMultiplier = calcDisorderSettlement(
    applierPanel,
    'physical',
    config.enemyResistances,
    config.enemyResReduction,
    config.stunned,
    config.stunMultiplier,
  )

  // 单次强击伤害 = 异常质量 × 结算区（异常伤害吃异常增伤和暴击，这里简化不继承紊乱增伤）
  const assaultDamagePerTrigger = assaultDamage * settlementMultiplier * config.globalAnomalyMultiplier

  // DOT 每 tick 伤害 = assaultDamage × dotRatio%
  const dotDamagePerTick = assaultDamagePerTrigger * (cc.dotRatio / 100)

  // 总 tick 数 = DOT 覆盖时间 / dotInterval
  const totalTicks = dotCoverageTime / cc.dotInterval

  // 总 DOT 伤害
  const totalDotDamage = dotDamagePerTick * totalTicks

  return {
    dotInterval: cc.dotInterval,
    dotRatio: cc.dotRatio,
    assaultDamagePerTrigger: round(assaultDamagePerTrigger),
    dotDamagePerTick: round(dotDamagePerTick),
    totalTicks: round(totalTicks),
    totalDotDamage: round(totalDotDamage),
  }
}

