import { describe, expect, it } from 'vitest'
import { setupHarness, TRAINING_DUMMY_ENEMY } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { calcAnomalyPoolDamage } from '@/core/anomalyPool'
import { computeBossAnomalyStateTimeline } from '@/core/stunAxis/inStunAnomaly'
import { buildDamagePoolRows, type DamagePoolContext } from '@/composables/resourceCalc/damagePool'
import type { ExplicitAnomalyLifecycleEvent } from '@/types/resource'

const TRIO = [
  { agentId: '1641', cinemaLevel: 2, chainCountPerStun: 2 },
  { agentId: '1181', cinemaLevel: 0, chainCountPerStun: 2 },
  { agentId: '1031', cinemaLevel: 0, chainCountPerStun: 2 },
] as any
const apply = (instanceId: string, element: string, at: number, fullDuration: number, applierSlot = 0): ExplicitAnomalyLifecycleEvent => ({
  kind: 'apply', instanceId, element, at, fullDuration, applierSlot, axisWindowDuration: 10, source: 'test://' + instanceId,
})
const overwrite = (eventId: string, victimInstanceId: string, at: number, triggerElement: string, triggerSlot = 1): ExplicitAnomalyLifecycleEvent => ({
  kind: 'overwrite', eventId, victimInstanceId, at, triggerElement, triggerSlot, axisWindowDuration: 10, source: 'test://' + eventId,
})

async function realCalc(fireCount: number, electricCount: number) {
  const axes = [{ name: 'W1', kind: 'fixed', count: 1, basicFillerSlot: 0, actions: [
    { slot: 0, moveId: '1641008', count: fireCount, startTime: 0 },
    { slot: 1, moveId: '1181006', count: electricCount, startTime: 4 },
  ] }]
  const { config } = await setupHarness(TRIO, { productionBasicWeights: true,
    fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
  config.setAxisState({ stunAxes: axes as any, stunAxisPlans: [], useStunAxis: true })
  await new Promise(r => setTimeout(r, 350))
  return useResourceCalc() as any
}

async function explicitRows(events: ExplicitAnomalyLifecycleEvent[]) {
  await setupHarness(TRIO, { productionBasicWeights: true,
    fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
  const calc = useResourceCalc() as any
  const base = calc.damagePoolContext.value as DamagePoolContext
  const disorderCount = events.filter(e => e.kind === 'overwrite').length
  const damageInputs = {
    ...base.anomalyPoolResult!.damageInputs,
    disorder: { elements: [], count: disorderCount, explicitEvents: events },
  }
  const damages = calcAnomalyPoolDamage(damageInputs, base.damagePanels, {
    globalAnomalyMultiplier: base.globalAnomalyMultiplier, teamMechanics: [],
  })
  const counts = new Map<string, number>()
  for (const e of events) if (e.kind === 'apply') counts.set(e.element, (counts.get(e.element) ?? 0) + 1)
  const perElement = [...counts].map(([element, triggerCount]) => ({
    element, triggerCount, totalBuildUp: 0, buildUpCap: 0, decibelBonus: 0,
    perSlotTriggerCounts: [3, 3, 3].map((_, slot) => events.some(e => e.kind === 'apply' && e.element === element && e.applierSlot === slot) ? triggerCount : 0),
    contributions: [],
  }))
  const ctx: DamagePoolContext = {
    ...base, isAxis: true, bossAnomalyState: null, inStunAnomalyState: null,
    anomalyPoolResult: { ...base.anomalyPoolResult!, perElement, damageInputs, ...damages },
  }
  return { rows: buildDamagePoolRows(ctx), details: damages.disorderDamage?.details ?? [] }
}

describe('Boss 并行生命周期', () => {
  it('stateChain 合并 refresh 时仍保留新 apply 时点', () => {
    const r = computeBossAnomalyStateTimeline({
      triggers: [{ windowIndex: 0, element: 'fire', offsetSeconds: 1 }, { windowIndex: 0, element: 'fire', offsetSeconds: 5 }],
      windowDuration: 16, windowCount: 1,
    })
    expect(r.stateChainsPerWindow[0]).toEqual([{ start: 1, end: 15, element: 'fire' }])
    expect(r.lifecycleEvents?.map(e => [e.kind, e.at])).toEqual([['apply', 1], ['refresh', 5], ['apply', 5]])
  })
})

describe('默认生产显式事件接线', () => {
  it('含 refresh 时整池回退聚合：DoT 按元素预算，紊乱与喧响不变', async () => {
    const calc = await realCalc(70, 50)
    const ctx = calc.damagePoolContext.value as DamagePoolContext
    const pool = ctx.anomalyPoolResult!
    expect(calc.bossAnomalyState.value.lifecycleEvents.some((e: any) => e.kind === 'refresh')).toBe(true)
    expect(pool.damageInputs.disorder?.explicitEvents).toBeUndefined()

    // 聚合池的 7 Fire + 6 Electric apply、12 次紊乱与喧响总账全部保留。
    expect(pool.disorderCount).toBe(12)
    expect(pool.damageInputs.disorder?.count).toBe(12)
    expect(pool.disorderDamage?.details.every((d: any) => d.eventId === undefined)).toBe(true)
    expect(pool.disorderDamage?.details.map(d => [d.element, d.events, d.disorderMultiplier, d.remainingTime])).toEqual([
      ['fire', 6, 1000, 5.54], ['electric', 6, 1075, 5.38],
    ])
    expect(pool.perSlotAnomalyTriggers).toEqual([7, 6, 0])
    expect(pool.perSlotDisorderTriggers.reduce((s: number, n: number) => s + n, 0)).toBe(12)
    expect(pool.decibelBonus).toBe(13 * 170 + 12 * 85)
    expect(pool.perSlotOwnBonus.reduce((s: number, n: number) => s + n, 0)).toBe(pool.decibelBonus)

    const rows = calc.damagePoolRows.value as any[]
    const disorders = rows.filter(r => r.type === '紊乱')
    const fire = rows.filter(r => r.type === '灼烧')
    const electric = rows.filter(r => r.type === '感电')
    const countSum = (rs: any[]) => rs.reduce((s, r) => s + r.count, 0)
    const damageSum = (rs: any[]) => rs.reduce((s, r) => s + r.totalDamage, 0)
    expect(countSum(disorders)).toBe(12)
    expect(disorders.map(r => [r.count, r.multiplier])).toEqual([[1, 1000], [5, 1000], [6, 1075]])
    // count 是异常触发次数；note 保留满额展示 tick，multiplier 改用预算后的有效等效 tick。
    expect(fire.map(r => [r.count, r.note])).toEqual([[7, expect.stringContaining('× 24 tick')]])
    expect(electric.map(r => [r.count, r.note])).toEqual([[6, expect.stringContaining('× 10 tick')]])
    expect([...disorders, ...fire, ...electric].every(r => !r.id.includes(':r') && !r.name.includes('显式'))).toBe(true)
    expect(fire.every(r => r.id.startsWith('anomaly-damage-fire-'))).toBe(true)
    expect(electric.every(r => r.id.startsWith('anomaly-damage-electric-'))).toBe(true)

    const openingGap = pool.coverage.openingGapSeconds
    const availableBattleSeconds = TRAINING_DUMMY_ENEMY.battleTime - openingGap
    const fireBudget = pool.coverage.aggregateDotBudgets!.fire
    const electricBudget = pool.coverage.aggregateDotBudgets!.electric
    expect(openingGap).toBe(0)
    expect(availableBattleSeconds).toBe(180)
    expect(fireBudget).toMatchObject({ rawInstanceSeconds: 84, chargedOpeningGapSeconds: 0, battleTailLossSeconds: 0, fullTicksPerInstance: 24 })
    expect(electricBudget).toMatchObject({ rawInstanceSeconds: 60, chargedOpeningGapSeconds: 0, battleTailLossSeconds: 0, fullTicksPerInstance: 10 })
    expect(fireBudget.disorderRemainingSeconds).toBeCloseTo(33.230769230769226, 12)
    expect(fireBudget.effectiveDoTSeconds).toBeCloseTo(50.769230769230774, 12)
    expect(fireBudget.effectiveTicksPerInstance).toBeCloseTo(14.505494505494507, 12)
    expect(electricBudget.disorderRemainingSeconds).toBeCloseTo(32.30769230769231, 12)
    expect(electricBudget.effectiveDoTSeconds).toBeCloseTo(27.692307692307693, 12)
    expect(electricBudget.effectiveTicksPerInstance).toBeCloseTo(4.615384615384616, 12)
    for (const budget of [fireBudget, electricBudget]) {
      const beforeTail = budget.rawInstanceSeconds - budget.chargedOpeningGapSeconds - budget.disorderRemainingSeconds
      expect(budget.effectiveDoTSeconds).toBeCloseTo(Math.min(beforeTail, availableBattleSeconds), 12)
      expect(budget.battleTailLossSeconds).toBeCloseTo(Math.max(0, beforeTail - availableBattleSeconds), 12)
      expect(budget.chargedOpeningGapSeconds + budget.disorderRemainingSeconds
        + budget.effectiveDoTSeconds + budget.battleTailLossSeconds).toBeCloseTo(budget.rawInstanceSeconds, 12)
    }
    expect(fire[0].multiplier).toBeCloseTo(50 * fireBudget.effectiveTicksPerInstance, 10)
    expect(electric[0].multiplier).toBeCloseTo(125 * electricBudget.effectiveTicksPerInstance, 10)

    // 旧满 tick 分解为紊乱 349613.3947225582 + 灼烧 549168.4960093256 + 感电 366113.8198868861。
    // 新总额只减少两项 DoT；紊乱补偿的次数、倍率、remaining T 与伤害均不截尾。
    const disorderTotal = damageSum(disorders)
    const fireTotal = damageSum(fire)
    const electricTotal = damageSum(electric)
    const total = disorderTotal + fireTotal + electricTotal
    const oldTotal = 349_613.3947225582 + 549_168.4960093256 + 366_113.8198868861
    expect(disorderTotal).toBeCloseTo(349_613.3947225582, 6)
    expect(fireTotal).toBeCloseTo(331_915.02506058145, 6)
    expect(electricTotal).toBeCloseTo(168_975.60917856282, 6)
    expect(oldTotal).toBeCloseTo(1_264_895.71, 2)
    expect((549_168.4960093256 - fireTotal) + (366_113.8198868861 - electricTotal)).toBeCloseTo(oldTotal - total, 6)
    expect(total).toBeCloseTo(850_504.0289617025, 6)
  }, 120_000)

  it('轴事件覆盖不了整场 apply 时完整保留旧 fallback', async () => {
    const calc = await realCalc(10, 8)
    const pool = calc.damagePoolContext.value.anomalyPoolResult
    expect(pool.damageInputs.disorder?.explicitEvents).toBeUndefined()
    expect(pool.disorderCount).toBe(12)
    expect(pool.disorderDamage?.details.every((d: any) => d.eventId === undefined)).toBe(true)
    const rows = calc.damagePoolRows.value as any[]
    expect(rows.some(r => r.id === 'anomaly-damage-fire-0')).toBe(true)
    expect(rows.some(r => r.id === 'disorder-fire-0-1-in')).toBe(true)
  }, 120_000)
})

describe('生产行消费显式时点与 DoT 实例', () => {
  it('Electric 8s=8tick、Fire 10.5s=21tick、0.999s=0tick，overwrite 各自按轴内时点拆分', async () => {
    const events = [
      apply('electric-8', 'electric', 2, 10, 0), overwrite('electric-8-end', 'electric-8', 4, 'fire', 1),
      apply('fire-21', 'fire', 10, 13, 0), overwrite('fire-21-end', 'fire-21', 12.5, 'electric', 1),
      apply('physical-0', 'physical', 0, 10, 0), overwrite('physical-0-end', 'physical-0', 9.001, 'fire', 1),
    ]
    const { rows, details } = await explicitRows(events)
    expect(details.map(d => [d.eventId, d.tickCount])).toEqual([
      ['electric-8-end', 8], ['physical-0-end', 0], ['fire-21-end', 21],
    ])
    expect(details.find(d => d.eventId === 'electric-8-end')?.remainingTime).toBe(8)
    expect(details.find(d => d.eventId === 'fire-21-end')?.remainingTime).toBe(10.5)
    expect(details.find(d => d.eventId === 'physical-0-end')?.remainingTime).toBeCloseTo(0.999, 12)
    const disorders = rows.filter(r => r.type === '紊乱')
    expect(disorders.map(r => [r.id, r.stunWindowCoverage])).toEqual([
      ['disorder-electric-0-1-electric-8-end', 1],
      ['disorder-physical-0-1-physical-0-end', 1],
      ['disorder-fire-0-1-fire-21-end', 0],
    ])
  })

  it('DoT 覆盖前后按实例结算，同击旧实例 0 tick，新实例首跳不继承', async () => {
    const sameHit = [
      apply('old-fire-0', 'fire', 0, 10, 0), overwrite('cover-at-0', 'old-fire-0', 0, 'electric', 1), apply('new-electric-0', 'electric', 0, 10, 1),
    ]
    const zero = await explicitRows(sameHit)
    expect(zero.rows.filter(r => r.type === '灼烧')).toEqual([])
    expect(zero.rows.filter(r => r.type === '感电').map(r => [r.count, r.stunWindowCoverage])).toEqual([[9, 1], [1, 0]])

    const events = [
      apply('old-fire', 'fire', 0, 10, 0), overwrite('cover', 'old-fire', 3.25, 'electric', 1), apply('new-electric', 'electric', 3.25, 10, 1),
    ].map(event => ({ ...event, axisWindowDuration: 4.5 }))
    const { rows } = await explicitRows(events)
    expect(rows.filter(r => r.type === '灼烧').map(r => [r.count, r.stunWindowCoverage])).toEqual([[6, 1]])
    expect(rows.filter(r => r.type === '感电').map(r => [r.count, r.stunWindowCoverage])).toEqual([[1, 1], [9, 0]])
    const electricRows = rows.filter(r => r.type === '感电')
    expect(electricRows[0].note).toContain('tick=4.25')
    expect(electricRows[1].note).toContain('5.25')
  })
})
