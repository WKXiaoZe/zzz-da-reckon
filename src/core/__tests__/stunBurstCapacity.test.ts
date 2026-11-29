import { describe, it, expect } from 'vitest'
import {
  stunBurstRowPartsOf,
  stunBurstAggregateOf,
  stunBurstCapacityOf,
  stunBurstUpliftOf,
  type StunBurstRowLike,
} from '@/core/stunVulnRow'

describe('stunBurstRowPartsOf · 基数反推', () => {
  it('窗内 100%：基数 = 总伤 / 易伤倍数', () => {
    const p = stunBurstRowPartsOf({ totalDamage: 150, stunWindowCoverage: 1, stunAppliedMult: 1.5 })
    expect(p.base).toBeCloseTo(100, 10)
    expect(p.baseInWindow).toBeCloseTo(100, 10)
    expect(p.coverage).toBe(1)
  })

  it('窗外 0%：基数 = 总伤原值', () => {
    const p = stunBurstRowPartsOf({ totalDamage: 100, stunWindowCoverage: 0, stunAppliedMult: 1.5 })
    expect(p.base).toBeCloseTo(100, 10)
    expect(p.baseInWindow).toBe(0)
  })

  it('半窗：基数 = 总伤 / 1.25，窗内基数 = 基数 × 0.5', () => {
    const p = stunBurstRowPartsOf({ totalDamage: 125, stunWindowCoverage: 0.5, stunAppliedMult: 1.5 })
    expect(p.base).toBeCloseTo(100, 10)
    expect(p.baseInWindow).toBeCloseTo(50, 10)
  })

  it('无 appliedMult ⇒ 基数 = 原值', () => {
    const p = stunBurstRowPartsOf({ totalDamage: 100, stunWindowCoverage: 1 })
    expect(p.base).toBeCloseTo(100, 10)
  })

  it('stunWindowCoverage 优先于 stunCoverage', () => {
    const p = stunBurstRowPartsOf({ totalDamage: 100, stunWindowCoverage: 0.25, stunCoverage: 0.9, stunAppliedMult: 1.5 })
    expect(p.coverage).toBeCloseTo(0.25, 10)
  })
})

describe('stunBurstAggregateOf · 必须基数加权', () => {
  const rows: StunBurstRowLike[] = [
    { totalDamage: 150, stunWindowCoverage: 1, stunAppliedMult: 1.5 },
    { totalDamage: 900, stunWindowCoverage: 0, stunAppliedMult: 1.5 },
  ]

  it('c̄ = 0.1（基数加权），不是 0.143（伤害加权）', () => {
    const a = stunBurstAggregateOf(rows)
    expect(a.base).toBeCloseTo(1000, 8)
    expect(a.baseInWindow).toBeCloseTo(100, 8)
    expect(a.baseWeightedCoverage).toBeCloseTo(0.1, 10)
    const dmgWeighted = (150 * 1 + 900 * 0) / (150 + 900)
    expect(dmgWeighted).toBeCloseTo(0.142857, 5)
    expect(Math.abs(a.baseWeightedCoverage - dmgWeighted)).toBeGreaterThan(0.04)
  })

  it('空数组 ⇒ 全 0（不 NaN）', () => {
    const a = stunBurstAggregateOf([])
    expect(a.base).toBe(0)
    expect(a.baseWeightedCoverage).toBe(0)
  })
})

describe('stunBurstCapacityOf · B 系数', () => {
  it('池口径两端同值 ⇒ B = 1', () => {
    const tc = 0.3167
    const rows: StunBurstRowLike[] = [
      { totalDamage: 100 * (tc * 1.5 + (1 - tc)), stunWindowCoverage: tc, stunAppliedMult: 1.5 },
      { totalDamage: 300 * (tc * 1.5 + (1 - tc)), stunWindowCoverage: tc, stunAppliedMult: 1.5 },
    ]
    const agg = stunBurstAggregateOf(rows)
    expect(agg.baseWeightedCoverage).toBeCloseTo(tc, 8)
    expect(stunBurstCapacityOf(agg, tc)).toBeCloseTo(1, 8)
  })

  it('轴模式把伤害挪进窗 ⇒ B = c̄轴/c̄池', () => {
    const pool = stunBurstAggregateOf([
      { totalDamage: 100 * (0.3 * 1.5 + 0.7), stunWindowCoverage: 0.3, stunAppliedMult: 1.5 },
    ])
    const axis = stunBurstAggregateOf([
      { totalDamage: 100 * (0.5 * 1.5 + 0.5), stunWindowCoverage: 0.5, stunAppliedMult: 1.5 },
    ])
    expect(stunBurstCapacityOf(pool, 0.3)).toBeCloseTo(1, 8)
    expect(stunBurstCapacityOf(axis, 0.3)).toBeCloseTo(0.5 / 0.3, 8)
  })

  it('poolCoverage = 0 ⇒ 返回 1', () => {
    const agg = stunBurstAggregateOf([{ totalDamage: 100, stunWindowCoverage: 1, stunAppliedMult: 1.5 }])
    expect(stunBurstCapacityOf(agg, 0)).toBe(1)
  })
})

describe('stunBurstUpliftOf · 轴/非轴加成', () => {
  it('c̄ 相同 ⇒ 1.0', () => {
    expect(stunBurstUpliftOf(0.3, 0.3, 1.5)).toBeCloseTo(1, 10)
  })

  it('m=1 ⇒ 1.0，与 c̄ 无关', () => {
    expect(stunBurstUpliftOf(0.9, 0.1, 1)).toBeCloseTo(1, 10)
  })

  it('木桩 m=1.5：0.3167→0.3550 ⇒ +1.65%', () => {
    expect(stunBurstUpliftOf(0.355, 0.3167, 1.5) - 1).toBeCloseTo(0.0165, 3)
  })

  it('c̄ 到 1.0 的天花板 ⇒ +29.5%', () => {
    expect(stunBurstUpliftOf(1, 0.3167, 1.5) - 1).toBeCloseTo(0.2952, 3)
  })
})

describe('反空洞：伤害加权会把均匀队读成 1.31×', () => {
  it('「窗内伤害/总伤」不乘覆盖率时，完全均匀也读成 0.391', () => {
    const tc = 0.2997
    const m = 1.5
    const row: StunBurstRowLike = { totalDamage: 100 * (tc * m + (1 - tc)), stunWindowCoverage: tc, stunAppliedMult: m }
    const agg = stunBurstAggregateOf([row])
    expect(agg.baseWeightedCoverage).toBeCloseTo(tc, 8)
    const naive = (tc * m) / (tc * m + (1 - tc))
    expect(naive).toBeCloseTo(0.391, 2)
    expect(naive / tc).toBeGreaterThan(1.3)
  })
})