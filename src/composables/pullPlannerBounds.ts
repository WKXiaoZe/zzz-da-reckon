/**
 * 抽卡规划的可证最优区间与禁购（leave-one-out）价值区间。
 *
 * 纯函数：不重跑 beam/LNS。调用方负责传入同模型、同搜索口径得到的可行结果；
 * 本模块只提供边界构造与区间运算。
 */
import type { PlannerOptions, PlannerResult } from '@/composables/pullPlanner'
import { DEADLY_ASSAULT_SCORE_CAP } from '@/data/deadlyAssaultScore'

export interface PlannerBounds {
  /** 任一可行 beam/LNS 计划的总分：最大化问题的下界。 */
  lowerBound: number
  /** 已证明覆盖 OPT 的上界。 */
  upperBound: number
  /** upperBound - lowerBound。 */
  absoluteGap: number
  /** absoluteGap / lowerBound；下界为零且区间非点时无定义，返回 null。 */
  relativeGap: number | null
  /** 仅表示上下界已经闭合成点，不表示搜索过程曾经完整穷举。 */
  exact: boolean
}

export interface LooValueInterval extends PlannerBounds {
  /** 未与理论非负条件取交：LB_A - UB_B。 */
  rawLowerBound: number
  /** 未截断：UB_A - LB_B。 */
  rawUpperBound: number
  /** 两个可行下界之差 LB_A - LB_B；不是经过零截断的“价值”。 */
  rawGap: number
  /** rawGap < 0：同模型禁购不可能扩大最优值，故两次近似搜索不自洽。 */
  searchInconsistent: boolean
  /** 区间含零但不是点，当前分辨率不能区分零价值与正价值。 */
  resolutionInsufficient: boolean
}

export type PlannerPeriodWindow = Pick<PlannerOptions, 'periods' | 'startDate'>
export type FeasiblePlannerResult = number | Pick<PlannerResult, 'totalScore'>

function assertNonNegativeFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} 必须是有限非负数，收到 ${value}`)
  }
}

/** 构造最优值区间；拒绝 NaN、负分以及已被可行解证伪的上界。 */
export function makePlannerBounds(lowerBound: number, upperBound: number): PlannerBounds {
  assertNonNegativeFinite(lowerBound, 'lowerBound')
  assertNonNegativeFinite(upperBound, 'upperBound')
  if (lowerBound > upperBound) {
    throw new RangeError(`上界被可行下界证伪：lowerBound=${lowerBound} > upperBound=${upperBound}`)
  }
  const absoluteGap = upperBound - lowerBound
  return {
    lowerBound,
    upperBound,
    absoluteGap,
    relativeGap: absoluteGap === 0 ? 0 : lowerBound === 0 ? null : absoluteGap / lowerBound,
    exact: lowerBound === upperBound,
  }
}

/**
 * @fact engine:抽卡规划/首版可证上界 口径: UB=起点日期（含）之后各期实际房间数×危局单房伤害分cap；不依赖全卡满档或候选排序 | 据 用户@2026-12-03·复核@2026-12-08 | 验 src/composables/__tests__/pullPlannerBounds.test.ts | 锚 src/composables/pullPlannerBounds.ts#plannerDamageCapUpperBound | 信 确认
 * ⟳复核: 危局单房伤害分 cap、startDate 含端点过滤或实际房间计数口径变化时，重跑上界与反证测试 | 到期 2027-03-31
 *
 * 与 planPullStrategy 使用完全相同的字符串日期过滤 p.date >= startDate。
 * 即使 MATE_TOP、持有档排序或 lead×mate 截断漏掉真实最优队，每房得分仍不超过 cap，
 * 因而该松弛不继承候选集的伪上界。
 */
export function plannerDamageCapUpperBound(opts: PlannerPeriodWindow): number {
  const activeRoomCount = opts.periods
    .filter(period => period.date >= opts.startDate)
    .reduce((count, period) => count + period.bosses.length, 0)
  return activeRoomCount * DEADLY_ASSAULT_SCORE_CAP
}

/** 任一可行 beam/LNS 结果都可作为 LB；无需知道它来自哪种搜索。 */
export function computePlannerBounds(
  opts: PlannerPeriodWindow,
  feasible: FeasiblePlannerResult,
): PlannerBounds {
  const lowerBound = typeof feasible === 'number' ? feasible : feasible.totalScore
  return makePlannerBounds(lowerBound, plannerDamageCapUpperBound(opts))
}

/**
 * A = 允许购卡，B = 禁购该卡并重规划。精确值满足
 * LOO ∈ [LB_A−UB_B, UB_A−LB_B]；再与禁购只缩小可行域所得 LOO≥0 取交。
 * rawGap 与 raw bounds 始终保留，跨零时不输出“零价值”结论。
 */
export function computeLooValueInterval(withCard: PlannerBounds, withoutCard: PlannerBounds): LooValueInterval {
  const rawLowerBound = withCard.lowerBound - withoutCard.upperBound
  const rawUpperBound = withCard.upperBound - withoutCard.lowerBound
  const lowerBound = Math.max(0, rawLowerBound)
  if (rawUpperBound < lowerBound) {
    throw new RangeError(
      `LOO 两侧边界不属于同一禁购嵌套模型：rawUpperBound=${rawUpperBound} < lowerBound=${lowerBound}`,
    )
  }
  const rawGap = withCard.lowerBound - withoutCard.lowerBound
  const bounds = makePlannerBounds(lowerBound, rawUpperBound)
  return {
    ...bounds,
    rawLowerBound,
    rawUpperBound,
    rawGap,
    searchInconsistent: rawGap < 0,
    resolutionInsufficient: !bounds.exact && bounds.lowerBound === 0,
  }
}
