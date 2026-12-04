import { describe, expect, it } from 'vitest'
import { calcAnomalyPool, calcAnomalyPoolDamage } from '@/core/anomalyPool'
import { type AnomalyPoolInput } from '@/core/anomalyPool/helpers'
import { emptyPanel } from '@/core/panel'

// 公共 seam = calcAnomalyPool + calcAnomalyPoolDamage。真实四场的冻结预测由 docs-local 原探针重放，
// 标准全机制装配的人工板总伤由 manualBoardScene.test.ts 锁定；两种配置不交叉写预期。
function syntheticPool(giftedTriggerCounts: Record<string, number>, totalTime = 180, openingGapSeconds = 0) {
  const input = {
    executions: [], panels: [0, 1, 2].map(() => emptyPanel()),
    giftedTriggerCounts, giftedTriggerSlot: 0,
    totalTime, invincibleTime: 0, openingGapSeconds,
    enemyDefense: 953, enemyDefReduction: 0, enemyResistances: {}, enemyResReduction: 0,
    enemyAnomalyResistances: {}, enemyAnomalyDefReduction: 0, enemyDefFlatReduction: 0,
    bossCoeff: 1, anomalyCoeff: 1.1, stunned: false, stunMultiplier: 1.5,
    hasWindChar: false, windCharSlot: 0, teamMechanics: [],
  } as unknown as AnomalyPoolInput
  const pool = calcAnomalyPool(input)
  return { ...pool, ...calcAnomalyPoolDamage(pool.damageInputs, input.panels, { globalAnomalyMultiplier: 1, teamMechanics: [] }) }
}

const disorderSeconds = (pool: ReturnType<typeof syntheticPool>, element: string) =>
  (pool.disorderDamage?.details ?? []).filter(d => d.element === element)
    .reduce((sum, d) => sum + d.remainingTime * d.events, 0)

describe('聚合 DoT 每元素总量预算', () => {
  it('零紊乱保持满持续；仅 gap 时保留旧 tick 舍入', () => {
    const full = syntheticPool({ fire: 10 }).coverage.aggregateDotBudgets?.fire
    expect(full?.effectiveTicksPerInstance).toBe(20)
    expect(full?.effectiveDoTSeconds).toBe(100)
    expect(full?.battleTailLossSeconds).toBe(0)

    const gap = syntheticPool({ fire: 10 }, 180, 16).coverage.aggregateDotBudgets?.fire
    expect(gap?.chargedOpeningGapSeconds).toBe(15)
    expect(gap?.effectiveTicksPerInstance).toBe(17)
    expect(gap?.effectiveDoTSeconds).toBe(85)
    expect(gap?.battleTailLossSeconds).toBe(0)
  })

  it('满持续实例超过战斗剩余时间时只截未兑现 DoT', () => {
    const budget = syntheticPool({ fire: 21 }).coverage.aggregateDotBudgets?.fire
    expect(budget?.rawInstanceSeconds).toBe(210)
    expect(budget?.effectiveDoTSeconds).toBe(180)
    expect(budget?.battleTailLossSeconds).toBe(30)
    expect(budget?.effectiveTicksPerInstance).toBeCloseTo(360 / 21, 12)
  })

  it('战斗截尾不减少已触发紊乱的 remaining T 或伤害', () => {
    const short = syntheticPool({ fire: 21, physical: 2 }, 20)
    const long = syntheticPool({ fire: 21, physical: 2 }, 180)
    expect(short.coverage.aggregateDotBudgets?.fire.effectiveDoTSeconds).toBe(20)
    expect(long.coverage.aggregateDotBudgets?.fire.effectiveDoTSeconds).toBe(180)
    expect(disorderSeconds(short, 'fire')).toBeCloseTo(1.74, 10)
    expect(short.disorderDamage).toEqual(long.disorderDamage)
  })

  it('多元素分别扣本元素紊乱损失，不伪装成全场逐时互斥模拟', () => {
    const pool = syntheticPool({ fire: 21, electric: 2 })
    const fire = pool.coverage.aggregateDotBudgets?.fire
    const electric = pool.coverage.aggregateDotBudgets?.electric
    expect(fire?.disorderRemainingSeconds).toBeCloseTo(40 / 23, 10)
    expect(electric?.disorderRemainingSeconds).toBeCloseTo(420 / 23, 10)
    expect(fire?.effectiveDoTSeconds).toBe(180)
    expect(electric?.effectiveDoTSeconds).toBeCloseTo(40 / 23, 10)
    expect((electric?.effectiveDoTSeconds ?? 0) + (electric?.disorderRemainingSeconds ?? 0)).toBeCloseTo(20, 10)
  })

  it.each([
    { name: 'B26 池', fire: 21, physical: 2, savedT: 1.74, gapT: 1.58 },
    { name: 'B26 轴', fire: 22, physical: 2, savedT: 1.66, gapT: 1.52 },
    { name: 'B25C2 池', fire: 25, physical: 3, savedT: 3.21, gapT: 2.97 },
    { name: 'B25C2 轴', fire: 27, physical: 3, savedT: 3, gapT: 2.79 },
  ])('$name：saved 截到 180s，gap20 截到 160s，T 不截尾', ({ fire, physical, savedT, gapT }) => {
    const saved = syntheticPool({ fire, physical })
    const gap = syntheticPool({ fire, physical }, 180, 20)
    expect(saved.coverage.aggregateDotBudgets?.fire.effectiveDoTSeconds).toBe(180)
    expect(gap.coverage.aggregateDotBudgets?.fire.effectiveDoTSeconds).toBe(160)
    expect(disorderSeconds(saved, 'fire')).toBeCloseTo(savedT, 10)
    expect(disorderSeconds(gap, 'fire')).toBeCloseTo(gapT, 10)
    for (const pool of [saved, gap]) {
      const budget = pool.coverage.aggregateDotBudgets!.fire
      expect(budget.chargedOpeningGapSeconds + budget.disorderRemainingSeconds
        + budget.effectiveDoTSeconds + budget.battleTailLossSeconds).toBeCloseTo(budget.rawInstanceSeconds, 10)
    }
  })
});
