import { describe, expect, it } from 'vitest'
import { calcAnomalyPool, calcAnomalyPoolDamage } from '@/core/anomalyPool'
import { calcDisorderPerEventDamage, type AnomalyPoolInput } from '@/core/anomalyPool/helpers'
import { emptyPanel, panelAt } from '@/core/panel'
import { setupHarness, TRAINING_DUMMY_ENEMY } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { buildDamagePoolRows, type DamagePoolContext } from '@/composables/resourceCalc/damagePool'
import type { DisorderApproximationOption, ExplicitAnomalyLifecycleEvent } from '@/types/resource'
import { DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT, DISORDER_GLOBAL_MEAN_FULL_FIT, DISORDER_NESTED_MEAN_EXP_FULL_FIT } from '@/core/anomalyPool/disorderApproximation'

function inputOf(giftedTriggerCounts: Record<string, number>, option?: DisorderApproximationOption): AnomalyPoolInput {
  return {
    executions: [], panels: [0, 1, 2].map(() => ({ ...emptyPanel(), atk: 1000, anomalyProficiency: 100 })),
    giftedTriggerCounts, giftedTriggerSlot: 0,
    totalTime: 180, invincibleTime: 0, openingGapSeconds: 0,
    enemyDefense: 953, enemyDefReduction: 0, enemyResistances: {}, enemyResReduction: 0,
    enemyAnomalyResistances: {}, enemyAnomalyDefReduction: 0, enemyDefFlatReduction: 0,
    bossCoeff: 1, anomalyCoeff: 1.1, stunned: false, stunMultiplier: 1.5,
    hasWindChar: false, windCharSlot: 0, teamMechanics: [],
    ...(option ? { disorderApproximation: option } : {}),
  } as unknown as AnomalyPoolInput
}

function runPool(giftedTriggerCounts: Record<string, number>, option?: DisorderApproximationOption) {
  const input = inputOf(giftedTriggerCounts, option)
  const pool = calcAnomalyPool(input)
  const damages = calcAnomalyPoolDamage(pool.damageInputs, input.panels, { globalAnomalyMultiplier: 1, teamMechanics: [] })
  return { input, pool, damages, result: { ...pool, ...damages } }
}

const detailOf = (run: ReturnType<typeof runPool>, element: string) => {
  const detail = run.damages.disorderDamage?.details.find(d => d.element === element)
  if (!detail) throw new Error('missing Disorder detail: ' + element)
  return detail
}

describe('Disorder algorithm options · production seams', () => {
  it('undefined 与显式 legacy-alpha 逐位一致，且默认 detail 不增加候选字段', () => {
    const implicit = runPool({ fire: 21, physical: 2 })
    const legacy = runPool({ fire: 21, physical: 2 }, { algorithm: 'legacy-alpha' })
    const { approximation, ...legacyDisorder } = legacy.pool.damageInputs.disorder!
    expect(approximation).toEqual({ algorithm: 'legacy-alpha' })
    expect({
      ...legacy.result,
      damageInputs: { ...legacy.result.damageInputs, disorder: legacyDisorder },
    }).toStrictEqual(implicit.result)
    expect(implicit.pool.damageInputs.disorder).not.toHaveProperty('approximation')
    for (const detail of implicit.damages.disorderDamage!.details) {
      expect(detail).not.toHaveProperty('algorithm')
      expect(detail).not.toHaveProperty('modelVersions')
      expect(detail).not.toHaveProperty('expectedTicks')
      expect(detail).not.toHaveProperty('remainingTickMultiplier')
    }
    expect(implicit.pool.coverage.aggregateDotBudgets!.fire.disorderRemainingSeconds).toBeCloseTo(40 / 23, 12)
  })

  it('continuous-tick 经 calcAnomalyPool→calcAnomalyPoolDamage 生效并保留 fractional tick', () => {
    const legacy = runPool({ fire: 2, electric: 1 })
    const continuous = runPool({ fire: 2, electric: 1 }, { algorithm: 'continuous-tick' })
    const oldFire = detailOf(legacy, 'fire')
    const fire = detailOf(continuous, 'fire')
    expect(fire).toMatchObject({
      algorithm: 'continuous-tick', tickInterval: 0.5, tickMultiplier: 50, remainingTime: 3.33,
    })
    expect(fire.expectedTicks).toBeCloseTo(20 / 3, 12)
    expect(fire.remainingTickMultiplier).toBeCloseTo(1000 / 3, 12)
    expect(fire.perEventDamage).not.toBe(oldFire.perEventDamage)
    expect(continuous.pool.coverage.aggregateDotBudgets!.fire.disorderRemainingSeconds).toBeCloseTo(10 / 3, 12)
    expect(continuous.pool.coverage.aggregateDotBudgets!.fire.disorderRemainingSeconds)
      .toBe(legacy.pool.coverage.aggregateDotBudgets!.fire.disorderRemainingSeconds)
  })

  it('global-mean 的 remainingTime 与同元素 DoT budget 同源', () => {
    const run = runPool({ fire: 2, electric: 1 }, {
      algorithm: 'global-mean',
      model: { version: 'test-mean-v1', datasetHash: 'test-dataset', expectedTicks: 7.25 },
    })
    expect(detailOf(run, 'fire').expectedTicks).toBe(7.25)
    expect(detailOf(run, 'fire').modelVersions).toContain('test-mean-v1')
    const fire = run.pool.coverage.aggregateDotBudgets!.fire
    const electric = run.pool.coverage.aggregateDotBudgets!.electric
    expect(fire.disorderRemainingSeconds).toBeCloseTo(7.25 * 0.5, 12)
    expect(electric.disorderRemainingSeconds).toBeCloseTo(7.25, 12)
    expect(fire.effectiveDoTSeconds).toBeCloseTo(20 - 7.25 * 0.5, 12)
    expect(electric.effectiveDoTSeconds).toBeCloseTo(10 - 7.25, 12)
    expect(fire.effectiveTicksPerInstance).toBeCloseTo(16.375, 12)
    expect(electric.effectiveTicksPerInstance).toBeCloseTo(2.75, 12)
  })

  it('命名 nested full-fit 组合经生产接缝生效，并与两个原子选项的 0.6/0.4 对拍', () => {
    const mean = runPool({ fire: 2, electric: 1 }, DISORDER_GLOBAL_MEAN_FULL_FIT)
    const exponential = runPool({ fire: 2, electric: 1 }, DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT)
    const mixed = runPool({ fire: 2, electric: 1 }, DISORDER_NESTED_MEAN_EXP_FULL_FIT)
    for (const element of ['fire', 'electric']) {
      const meanDetail = detailOf(mean, element)
      const exponentialDetail = detailOf(exponential, element)
      const mixedDetail = detailOf(mixed, element)
      expect(mixedDetail.algorithm).toBe('weighted-mixture')
      expect(mixedDetail.modelVersions).toEqual(['nested-mean-exp-full-fit-20261205', 'full-fit-20261205'])
      expect(mixedDetail.expectedTicks).toBeCloseTo(0.6 * meanDetail.expectedTicks! + 0.4 * exponentialDetail.expectedTicks!, 12)
      // detail.remainingTime 是 3 位展示舍入；未舍入精确加权由 pure resolver 测试覆盖。
      expect(mixedDetail.remainingTime).toBeCloseTo(0.6 * meanDetail.remainingTime + 0.4 * exponentialDetail.remainingTime, 2)
      expect(mixedDetail.remainingTickMultiplier).toBeCloseTo(
        0.6 * meanDetail.remainingTickMultiplier! + 0.4 * exponentialDetail.remainingTickMultiplier!, 12,
      )
      expect(mixed.pool.coverage.aggregateDotBudgets![element].disorderRemainingSeconds).toBeCloseTo(
        0.6 * mean.pool.coverage.aggregateDotBudgets![element].disorderRemainingSeconds
        + 0.4 * exponential.pool.coverage.aggregateDotBudgets![element].disorderRemainingSeconds, 12,
      )
    }
  })

  it('显式 apply/overwrite 生命周期优先于候选，结果与无候选逐位一致', () => {
    const events: ExplicitAnomalyLifecycleEvent[] = [
      { kind: 'apply', instanceId: 'fire-1', element: 'fire', at: 0, fullDuration: 10, applierSlot: 0, source: 'test://fire' },
      { kind: 'overwrite', eventId: 'fire-end', victimInstanceId: 'fire-1', at: 9.5, triggerElement: 'electric', triggerSlot: 1, source: 'test://fire-end' },
      { kind: 'apply', instanceId: 'electric-1', element: 'electric', at: 0, fullDuration: 10, applierSlot: 1, source: 'test://electric' },
      { kind: 'overwrite', eventId: 'electric-end', victimInstanceId: 'electric-1', at: 4, triggerElement: 'fire', triggerSlot: 0, source: 'test://electric-end' },
    ]
    const settle = (option?: DisorderApproximationOption) => {
      const { input, pool } = runPool({ fire: 2, electric: 1 }, option)
      const damageInputs = {
        ...pool.damageInputs,
        disorder: { ...pool.damageInputs.disorder!, explicitEvents: events },
      }
      return calcAnomalyPoolDamage(damageInputs, input.panels, { globalAnomalyMultiplier: 1, teamMechanics: [] }).disorderDamage!
    }
    const candidate = settle({ algorithm: 'global-mean', model: { version: 'must-not-win', datasetHash: 'x', expectedTicks: 7.25 } })
    expect(candidate).toStrictEqual(settle())
    expect(candidate.details.map(d => d.remainingTime).sort((a, b) => a - b)).toEqual([0.5, 6])
    expect(candidate.details.every(d => d.remainingTimeSource === 'explicit-apply-overwrite')).toBe(true)
    expect(candidate.details.every(d => d.algorithm === undefined && d.expectedTicks === undefined)).toBe(true)
  })
})

describe('Disorder algorithm options · axis recalculation', () => {
  it('轴外重算复用同一 remainingTickMultiplier，不回退旧 floor', async () => {
    const trio = [
      { agentId: '1641', cinemaLevel: 2, chainCountPerStun: 2 },
      { agentId: '1181', cinemaLevel: 0, chainCountPerStun: 2 },
      { agentId: '1031', cinemaLevel: 0, chainCountPerStun: 2 },
    ] as any
    const axes = [{ name: 'W1', kind: 'fixed', count: 1, basicFillerSlot: 0, actions: [
      { slot: 0, moveId: '1641008', count: 10 },
      { slot: 1, moveId: '1181006', count: 8 },
      { slot: 2, moveId: '1031010', count: 10 },
    ] }]
    const { config } = await setupHarness(trio, { productionBasicWeights: true,
      fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
    config.setAxisState({ stunAxes: axes as any, stunAxisPlans: [], useStunAxis: true })
    await new Promise(resolve => setTimeout(resolve, 350))
    const calc = useResourceCalc() as any
    const base = calc.damagePoolContext.value as DamagePoolContext
    const pool = base.anomalyPoolResult!
    const damageInputs = {
      ...pool.damageInputs,
      disorder: { ...pool.damageInputs.disorder!, approximation: { algorithm: 'continuous-tick' } as const },
    }
    const damages = calcAnomalyPoolDamage(damageInputs, base.damagePanels, {
      globalAnomalyMultiplier: base.globalAnomalyMultiplier, teamMechanics: [],
    })
    const rows = buildDamagePoolRows({
      ...base, anomalyPoolResult: { ...pool, damageInputs, ...damages },
    }) as any[]
    const outRows = rows.filter(row => row.type === '紊乱' && String(row.id).endsWith('-out'))
    expect(outRows.length).toBeGreaterThan(0)
    let checkedFractional = 0
    for (const row of outRows) {
      const detail = damages.disorderDamage!.details.find(d => d.element === row.element)!
      const applierPanel = panelAt(base.damagePanels, detail.applierSlot)!
      const triggerPanel = panelAt(base.damagePanels, detail.triggerSlot)!
      const input = {
        element: detail.element, applierPanel, triggerPanel, remainingTime: detail.remainingTime,
        stunned: 0, config: { ...damageInputs.dmgConfig, globalAnomalyMultiplier: base.globalAnomalyMultiplier },
      }
      const expected = calcDisorderPerEventDamage({ ...input, remainingTickMultiplier: detail.remainingTickMultiplier })
      expect(row.perDamage).toBeCloseTo(expected, 10)
      if (!Number.isInteger(detail.expectedTicks)) {
        const staleFloor = calcDisorderPerEventDamage(input)
        expect(row.perDamage).not.toBeCloseTo(staleFloor, 8)
        checkedFractional++
      }
    }
    expect(checkedFractional).toBeGreaterThan(0)
  }, 120_000)
})
