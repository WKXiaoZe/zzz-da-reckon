/**
 * 抽卡规划的可证上界：不假设 oracle 随持有档单调。
 *
 * 全部持有档向量包含任何真实购买轨迹的 holdings；逐期逐房独立取最高分，
 * 再忽略银行、购买窗口和跨房不重叠约束，所得和必覆盖原问题 OPT。
 * 枚举不完整时，max-seen 只是下界，必须退回每房伤害分上限。
 */
import { DEADLY_ASSAULT_SCORE_CAP } from '@/data/deadlyAssaultScore'
import { nextPurchase, type PlannerCard, type PlannerOptions } from '@/composables/pullPlanner'

export interface PlannerUpperBound {
  upperBound: number
  /** true 仅表示全部 期×持有档×房间 已求值；false 时 upperBound 必是 score-cap。 */
  complete: boolean
  certificate: 'all-holdings' | 'score-cap'
  /** 实际访问的 期×持有向量 数；预算不足而预先退回时为 0。 */
  states: number
  oracleCalls: number
  requiredOracleCalls: number
  periodUpperBounds: Array<{ periodId: string; upperBound: number }>
}

export function plannerActivePeriods(opts: PlannerOptions) {
  return opts.periods.filter(p => p.date >= opts.startDate)
}

export function plannerScoreCapUpperBound(opts: PlannerOptions): number {
  return plannerActivePeriods(opts).reduce((sum, p) => sum + p.bosses.length * DEADLY_ASSAULT_SCORE_CAP, 0)
}

/**
 * 初始档与窗口内重复购买可达的档位。复用 nextPurchase，不把越界初始档钳回阶梯顶：
 * beam/DP 保留 customHoldings 原始 tier，UB 的 holdings 超集必须覆盖同一种实际状态。
 * 忽略银行与真实期窗口只会放宽可行域，不会漏解。
 */
function reachableTierStates(c: PlannerCard): number[] {
  const out: number[] = []
  let tier = c.initialTier ?? 0
  for (;;) {
    out.push(tier)
    const next = nextPurchase(c, tier, c.windowStart)
    if (!next) return out
    tier = next.tier
  }
}

/**
 * 完整枚举才收紧；预算在开工前核对，避免跑完一大半才发现只能退回 cap。
 * maxOracleCalls 是硬上限，不是近似许可证。
 */
export function enumeratePlannerUpperBound(
  opts: PlannerOptions,
  budget: { maxOracleCalls: number },
): PlannerUpperBound {
  const requestedOracleCalls = budget.maxOracleCalls ?? Infinity
  if (Number.isNaN(requestedOracleCalls)) {
    throw new RangeError('maxOracleCalls 不能是 NaN：必须在求值前明确预算')
  }
  const maxOracleCalls = Math.max(0, Math.floor(requestedOracleCalls))
  const periods = plannerActivePeriods(opts)
  const rooms = periods.reduce((sum, p) => sum + p.bosses.length, 0)
  const cap = plannerScoreCapUpperBound(opts)
  const perCard = opts.cards.map(reachableTierStates)
  const statesPerPeriod = perCard.reduce((product, tiers) => product * tiers.length, 1)
  const requiredOracleCalls = statesPerPeriod * rooms
  const fallback = (): PlannerUpperBound => ({
    upperBound: cap,
    complete: false,
    certificate: 'score-cap',
    states: 0,
    oracleCalls: 0,
    requiredOracleCalls,
    periodUpperBounds: periods.map(p => ({
      periodId: p.id,
      upperBound: p.bosses.length * DEADLY_ASSAULT_SCORE_CAP,
    })),
  })
  if (requiredOracleCalls > maxOracleCalls) return fallback()

  const holdings: Record<string, number> = {}
  const tiers = perCard.map(states => states[0])
  let states = 0
  let oracleCalls = 0
  let upperBound = 0
  const periodUpperBounds: PlannerUpperBound['periodUpperBounds'] = []
  for (const period of periods) {
    opts.onPeriod?.(period)
    const roomBest = period.bosses.map(() => 0)
    const visit = () => {
      states++
      for (let i = 0; i < opts.cards.length; i++) {
        const id = opts.cards[i].agentId
        if (tiers[i] > 0) holdings[id] = tiers[i]
        else delete holdings[id]
      }
      period.bosses.forEach((room, roomIndex) => {
        const candidates = opts.oracle.candidates(room, holdings)
        oracleCalls++
        for (const candidate of candidates) {
          const score = Number.isFinite(candidate.score)
            ? Math.min(DEADLY_ASSAULT_SCORE_CAP, Math.max(0, candidate.score))
            : DEADLY_ASSAULT_SCORE_CAP
          if (score > roomBest[roomIndex]) roomBest[roomIndex] = score
        }
      })
    }
    const walk = (cardIndex: number): void => {
      if (cardIndex === opts.cards.length) { visit(); return }
      for (const tier of perCard[cardIndex]) {
        tiers[cardIndex] = tier
        walk(cardIndex + 1)
      }
    }
    walk(0)
    const periodUpperBound = roomBest.reduce((sum, score) => sum + score, 0)
    upperBound += periodUpperBound
    periodUpperBounds.push({ periodId: period.id, upperBound: periodUpperBound })
  }
  return {
    upperBound: Math.min(cap, upperBound),
    complete: true,
    certificate: 'all-holdings',
    states,
    oracleCalls,
    requiredOracleCalls,
    periodUpperBounds,
  }
}
