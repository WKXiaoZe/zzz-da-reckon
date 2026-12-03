import { describe, expect, it } from 'vitest'
import {
  computeLooValueInterval,
  computePlannerBounds,
  makePlannerBounds,
  plannerDamageCapUpperBound,
} from '@/composables/pullPlannerBounds'
import type { PlannerBossRoom, PlannerOptions, PlannerPeriod } from '@/composables/pullPlanner'

function room(id: string): PlannerBossRoom {
  return { bossId: id, phaseId: `${id}-phase`, bossName: id, hp: 100 }
}

function period(id: string, date: string, roomCount: number): PlannerPeriod {
  return {
    id,
    label: id,
    date,
    bosses: Array.from({ length: roomCount }, (_, index) => room(`${id}-R${index}`)),
  }
}

function options(periods: PlannerPeriod[], startDate = '2026-01-10'): PlannerOptions {
  return {
    cards: [],
    periods,
    startDate,
    initialBank: 0,
    filmPerVersion: 25000,
    versionStartDates: [],
    beamWidth: 1,
    oracle: { candidates: () => [] },
  }
}

describe('pullPlannerBounds · cap 上界与起点过滤', () => {
  it('只数 startDate（含）后的实际房间：2 个活跃期共 3 房 ⇒ UB=180000', () => {
    const opts = options([
      period('before', '2026-01-09', 3),
      period('at-start', '2026-01-10', 1),
      period('after', '2026-01-11', 2),
    ])
    expect(plannerDamageCapUpperBound(opts)).toBe(180000)
    expect(computePlannerBounds(opts, 120000)).toEqual({
      lowerBound: 120000,
      upperBound: 180000,
      absoluteGap: 60000,
      relativeGap: 0.5,
      exact: false,
    })
  })

  it('空期与全部早于起点都为精确零点 [0,0]；非空期零 LB 的相对 gap 无定义', () => {
    for (const opts of [
      options([]),
      options([period('before', '2026-01-09', 3)]),
    ]) {
      expect(plannerDamageCapUpperBound(opts)).toBe(0)
      expect(computePlannerBounds(opts, 0)).toEqual({
        lowerBound: 0,
        upperBound: 0,
        absoluteGap: 0,
        relativeGap: 0,
        exact: true,
      })
    }
    expect(computePlannerBounds(options([period('active', '2026-01-10', 1)]), 0).relativeGap).toBeNull()
  })

  it('MATE_TOP/持有档排序漏掉满分队时 cap 仍包住 OPT；LB>cap 则明确拒绝', () => {
    const opts = options([period('active', '2026-01-10', 1)])
    const truncatedOracleBest = 100
    const omittedTrueOptimum = 60000
    const bounds = computePlannerBounds(opts, truncatedOracleBest)
    expect(bounds.upperBound).toBe(60000)
    expect(bounds.upperBound).toBeGreaterThanOrEqual(omittedTrueOptimum)
    expect(bounds.exact).toBe(false)
    expect(computePlannerBounds(opts, omittedTrueOptimum).exact).toBe(true)
    expect(() => computePlannerBounds(opts, 60001)).toThrow(/上界被可行下界证伪/)
    expect(() => makePlannerBounds(2, 1)).toThrow(/上界被可行下界证伪/)
  })
})

describe('pullPlannerBounds · 任意可行结果与 LOO 区间', () => {
  it('beam/LNS 的 totalScore 直接作为 LB；精确上下界闭合成点', () => {
    const opts = options([period('active', '2026-01-10', 2)])
    expect(computePlannerBounds(opts, { totalScore: 120000 })).toMatchObject({
      lowerBound: 120000,
      upperBound: 120000,
      absoluteGap: 0,
      relativeGap: 0,
      exact: true,
    })
  })

  it('精确点区间：A=[120000,120000]、B=[90000,90000] ⇒ LOO=[30000,30000]', () => {
    const interval = computeLooValueInterval(
      makePlannerBounds(120000, 120000),
      makePlannerBounds(90000, 90000),
    )
    expect(interval).toEqual({
      lowerBound: 30000,
      upperBound: 30000,
      absoluteGap: 0,
      relativeGap: 0,
      exact: true,
      rawLowerBound: 30000,
      rawUpperBound: 30000,
      rawGap: 30000,
      searchInconsistent: false,
      resolutionInsufficient: false,
    })
  })

  it('跨零保留 raw [-30000,80000]，展示为 [0,80000]，不得误报零价值', () => {
    const interval = computeLooValueInterval(
      makePlannerBounds(120000, 180000),
      makePlannerBounds(100000, 150000),
    )
    expect(interval).toMatchObject({
      lowerBound: 0,
      upperBound: 80000,
      absoluteGap: 80000,
      relativeGap: null,
      exact: false,
      rawLowerBound: -30000,
      rawUpperBound: 80000,
      rawGap: 20000,
      searchInconsistent: false,
      resolutionInsufficient: true,
    })
    expect(interval).not.toHaveProperty('value')
  })

  it('负 rawGap 原样保留并标 searchInconsistent，不用 max(0,rawGap) 掩盖', () => {
    const interval = computeLooValueInterval(
      makePlannerBounds(150000, 180000),
      makePlannerBounds(160000, 160000),
    )
    expect(interval).toMatchObject({
      lowerBound: 0,
      upperBound: 20000,
      rawLowerBound: -10000,
      rawUpperBound: 20000,
      rawGap: -10000,
      searchInconsistent: true,
      resolutionInsufficient: true,
    })
  })

  it('相同输入确定且不调用 oracle、不改 periods；LOO 重复计算逐字段一致', () => {
    let oracleCalls = 0
    const opts = options([
      period('before', '2026-01-09', 1),
      period('active', '2026-01-10', 2),
    ])
    opts.oracle = {
      candidates: () => {
        oracleCalls++
        return []
      },
    }
    const periodsBefore = JSON.stringify(opts.periods)
    const first = computePlannerBounds(opts, 60000)
    const second = computePlannerBounds(opts, 60000)
    expect(second).toEqual(first)
    expect(JSON.stringify(opts.periods)).toBe(periodsBefore)
    expect(oracleCalls).toBe(0)

    const without = computePlannerBounds(opts, 50000)
    expect(computeLooValueInterval(first, without)).toEqual(computeLooValueInterval(first, without))
  })
})
