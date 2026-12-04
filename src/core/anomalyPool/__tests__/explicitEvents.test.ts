import { describe, expect, it } from 'vitest'
import { calcDisorderDamage } from '@/core/anomalyPool/damageSummary'
import { calcAnomalyPoolDamage } from '@/core/anomalyPool'
import { resolveExplicitAnomalyLifecycle } from '@/core/anomalyPool/explicitEvents'
import { emptyPanel } from '@/core/panel'
import type { AnomalyPoolDamageInputs, ExplicitAnomalyLifecycleEvent } from '@/types/resource'

const panels = [
  { ...emptyPanel(), atk: 3000, anomalyProficiency: 400, anomalyMastery: 150 },
  { ...emptyPanel(), atk: 2800, anomalyProficiency: 350, anomalyMastery: 130 },
]
const config = {
  enemyDefense: 953,
  enemyDefReduction: 0,
  enemyResistances: {},
  enemyResReduction: 0,
  stunned: 0,
  stunMultiplier: 1.5,
  globalAnomalyMultiplier: 1,
}
const elements = [
  { element: 'fire', triggerCount: 1, totalBuildUp: 7000, applierSlot: 0 },
  { element: 'electric', triggerCount: 1, totalBuildUp: 3000, applierSlot: 0 },
  { element: 'physical', triggerCount: 1, totalBuildUp: 3000, applierSlot: 0 },
]
const apply = (
  instanceId: string,
  element: string,
  fullDuration: number,
  at = 0,
): ExplicitAnomalyLifecycleEvent => ({
  kind: 'apply', instanceId, element, fullDuration, at, applierSlot: 0, source: 'test://apply/' + instanceId,
})
const overwrite = (
  eventId: string,
  victimInstanceId: string,
  at: number,
  triggerElement = 'ice',
): ExplicitAnomalyLifecycleEvent => ({
  kind: 'overwrite', eventId, victimInstanceId, at, triggerElement, triggerSlot: 1, source: 'test://overwrite/' + eventId,
})

describe('explicit anomaly lifecycle → per-event Disorder', () => {
  it('Electric remaining=8s gives 8 ticks and keeps explicit provenance', () => {
    const result = calcDisorderDamage(elements, 1, panels, config, 0, false, [
      apply('electric-1', 'electric', 10, 2), overwrite('disorder-1', 'electric-1', 4, 'physical'),
    ])!
    expect(result.details).toHaveLength(1)
    expect(result.details[0]).toMatchObject({
      eventId: 'disorder-1', victimInstanceId: 'electric-1', element: 'electric',
      applierSlot: 0, triggerSlot: 1, events: 1, remainingTime: 8,
      remainingTimeSource: 'explicit-apply-overwrite', tickCount: 8, tickInterval: 1,
      tickMultiplier: 125, remainingTickMultiplier: 1000, disorderMultiplier: 1450,
      source: 'test://overwrite/disorder-1', applySource: 'test://apply/electric-1',
    })
    expect(result.totalDamage).toBeCloseTo(result.details[0].damage, 10)
  })

  it('Fire remaining=10.5s gives 21 ticks from the shared tick table', () => {
    const result = calcDisorderDamage(elements, 1, panels, config, 0, false, [
      apply('fire-1', 'fire', 13, 10), overwrite('disorder-fire', 'fire-1', 12.5, 'physical'),
    ])!
    expect(result.details[0]).toMatchObject({
      remainingTime: 10.5, tickCount: 21, tickInterval: 0.5,
      tickMultiplier: 50, remainingTickMultiplier: 1050, disorderMultiplier: 1500,
    })
  })

  it('multi-element offline-shaped anchors stay per-event and never use trigger-element ticks', () => {
    const events = [
      apply('fire-21', 'fire', 10.5), overwrite('fire-21-end', 'fire-21', 0, 'physical'),
      apply('physical-0', 'physical', 0.999, 1), overwrite('physical-0-end', 'physical-0', 1, 'fire'),
      apply('fire-0', 'fire', 0.499, 2), overwrite('fire-0-end', 'fire-0', 2, 'physical'),
      apply('electric-8', 'electric', 8, 3), overwrite('electric-8-end', 'electric-8', 3, 'physical'),
      apply('physical-8', 'physical', 8, 4), overwrite('physical-8-end', 'physical-8', 4, 'fire'),
    ]
    const result = calcDisorderDamage(elements, 5, panels, config, 0, false, events)!
    expect(result.details.map(d => [d.element, d.tickCount, d.remainingTickMultiplier])).toEqual([
      ['fire', 21, 1050],
      ['physical', 0, 0],
      ['fire', 0, 0],
      ['electric', 8, 1000],
      ['physical', 8, 60],
    ])
    for (const [index, remaining] of [10.5, 0.999, 0.499, 8, 8].entries()) {
      expect(result.details[index].remainingTime).toBeCloseTo(remaining, 12)
    }
    expect(result.details.map(d => d.eventId)).toEqual([
      'fire-21-end', 'physical-0-end', 'fire-0-end', 'electric-8-end', 'physical-8-end',
    ])
  })

  it('floor boundaries are exact for Fire and Physical', () => {
    const result = calcDisorderDamage(elements, 4, panels, config, 0, false, [
      apply('fire-half', 'fire', 0.5, 0), overwrite('fire-half-end', 'fire-half', 0, 'physical'),
      apply('fire-under', 'fire', 0.499, 1), overwrite('fire-under-end', 'fire-under', 1, 'physical'),
      apply('physical-one', 'physical', 1, 2), overwrite('physical-one-end', 'physical-one', 2, 'fire'),
      apply('physical-under', 'physical', 0.999, 3), overwrite('physical-under-end', 'physical-under', 3, 'fire'),
    ])!
    expect(result.details.map(d => d.tickCount)).toEqual([1, 0, 1, 0])
  })

  it('legacy aggregate fallback is numerically and structurally unchanged without explicit timing', () => {
    const legacyElements = [
      { element: 'fire', triggerCount: 10, totalBuildUp: 7000, applierSlot: 0 },
      { element: 'physical', triggerCount: 2, totalBuildUp: 3000, applierSlot: 1 },
    ]
    const result = calcDisorderDamage(legacyElements, 2, panels, config, 2, false)!
    expect(result.details[0].remainingTime).toBeCloseTo(2.94, 10)
    expect(result.details[0].events).toBe(1)
    expect(result.details[0]).not.toHaveProperty('eventId')
    expect(result.details[0]).not.toHaveProperty('tickCount')
    expect(result.details[0]).not.toHaveProperty('remainingTimeSource')
  })

  it('quantifies the explicit-vs-aggregate delta for the same Electric victim and panels', () => {
    const pair = [
      { element: 'electric', triggerCount: 1, totalBuildUp: 7000, applierSlot: 0 },
      { element: 'physical', triggerCount: 1, totalBuildUp: 3000, applierSlot: 1 },
    ]
    const aggregate = calcDisorderDamage(pair, 1, panels, config)!
    const explicit = calcDisorderDamage(pair, 1, panels, config, 0, false, [
      apply('electric-delta', 'electric', 10, 2), overwrite('electric-delta-end', 'electric-delta', 4, 'physical'),
    ])!
    expect(aggregate.details[0].remainingTime).toBe(3)
    expect(explicit.details[0].remainingTime).toBe(8)
    expect(explicit.totalDamage).toBeGreaterThan(aggregate.totalDamage)
    expect(aggregate.totalDamage).toBe(89989.7)
    expect(explicit.totalDamage).toBe(158163.71)
    expect(explicit.totalDamage - aggregate.totalDamage).toBeCloseTo(68174.01, 8)
  })

  it('public damage wrapper consumes explicit timing only when supplied', () => {
    const inputs = {
      dmgConfig: { ...config, globalAnomalyMultiplier: undefined },
      disorder: {
        elements, count: 1,
        explicitEvents: [apply('electric-wrap', 'electric', 10, 2), overwrite('wrap-end', 'electric-wrap', 4, 'physical')],
      },
    } as unknown as AnomalyPoolDamageInputs
    const result = calcAnomalyPoolDamage(inputs, panels, { globalAnomalyMultiplier: 1, teamMechanics: [] })
    expect(result.disorderDamage?.details[0]).toMatchObject({ eventId: 'wrap-end', remainingTime: 8, tickCount: 8 })
  })

  it('rejects partial explicit timing instead of mixing it into a full aggregate count', () => {
    expect(() => calcDisorderDamage(elements, 2, panels, config, 0, false, [
      apply('only-one', 'fire', 10), overwrite('only-one-end', 'only-one', 1, 'physical'),
    ])).toThrow(/does not complete aggregate count 2/)
  })

  it('rejects missing apply, duplicate overwrite and naturally ended victims', () => {
    expect(() => resolveExplicitAnomalyLifecycle([overwrite('missing', 'none', 1)])).toThrow(/no explicit apply/)
    expect(() => resolveExplicitAnomalyLifecycle([
      apply('twice', 'fire', 10), overwrite('twice-1', 'twice', 1, 'physical'), overwrite('twice-2', 'twice', 2, 'physical'),
    ])).toThrow(/more than once/)
    expect(() => resolveExplicitAnomalyLifecycle([
      apply('ended', 'fire', 10), overwrite('ended-later', 'ended', 10, 'physical'),
    ])).toThrow(/naturally ended/)
  })

  it('wind, same-element refresh and non-lifecycle damage events are negative controls', () => {
    expect(() => resolveExplicitAnomalyLifecycle([
      apply('wind-victim', 'wind', 30), overwrite('wind-end', 'wind-victim', 1, 'fire'),
    ])).toThrow(/wind overlay/)
    expect(() => resolveExplicitAnomalyLifecycle([
      apply('refresh', 'fire', 10), overwrite('refresh-end', 'refresh', 1, 'fire'),
    ])).toThrow(/same-element refresh/)
    expect(() => resolveExplicitAnomalyLifecycle([
      { kind: 'assault', at: 0, source: 'test://assault' } as unknown as ExplicitAnomalyLifecycleEvent,
    ])).toThrow(/only explicit anomaly apply/)
    expect(() => resolveExplicitAnomalyLifecycle([
      { kind: 'shatter', at: 0, source: 'test://shatter' } as unknown as ExplicitAnomalyLifecycleEvent,
    ])).toThrow(/only explicit anomaly apply/)
  })
})
