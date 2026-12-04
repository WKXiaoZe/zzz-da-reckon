import { describe, expect, it } from 'vitest'
import { ANOMALY_DURATION } from '@/core/anomalyPool/scenarioRows'
import { standardDot } from '@/core/anomalyPool/helpers'
import { standardDotTickTimes, standardDotTicksByExplicitLifecycle } from '@/core/anomalyPool/dotInstances'
import type { ExplicitAnomalyLifecycleEvent } from '@/types/resource'

const fireTicks = (
  durationBonusSeconds = 0,
  activeSegments: readonly { start: number; end: number }[] = [{ start: 0, end: 10 }],
) => standardDotTickTimes({ element: 'fire', durationBonusSeconds, activeSegments })!

describe('standardDotTickTimes', () => {
  it('schedules a complete unextended fire instance at 20 half-second ticks', () => {
    expect(fireTicks()).toEqual(Array.from({ length: 20 }, (_, index) => (index + 1) / 2))
  })

  it('uses standardDot for the 24-tick cap of a fire instance extended by two seconds', () => {
    const expected = Array.from({ length: 24 }, (_, index) => (index + 1) / 2)
    expect(fireTicks(2, [{ start: 0, end: 12 }])).toEqual(expected)
    expect(fireTicks(2, [{ start: 0, end: 30 }])).toEqual(expected)
  })

  it.each(['electric', 'ether'] as const)('derives the %s interval from shared anomaly constants', (element) => {
    const base = standardDot(element, 0)!
    const interval = ANOMALY_DURATION[element] / base.ticks
    const expected = Array.from({ length: base.ticks }, (_, index) => 4 + (index + 1) * interval)
    expect(standardDotTickTimes({
      element,
      durationBonusSeconds: 0,
      activeSegments: [{ start: 4, end: 4 + ANOMALY_DURATION[element] }],
    })).toEqual(expected)
  })

  it('includes a tick exactly at the complete segment end', () => {
    expect(fireTicks(0, [{ start: 2, end: 12 }]).at(-1)).toBe(12)
  })

  it('truncates an early refresh at the final active segment', () => {
    expect(fireTicks(0, [{ start: 0, end: 3.25 }])).toEqual([0.5, 1, 1.5, 2, 2.5, 3])
  })

  it('truncates battle end without inferring any later instance activity', () => {
    expect(fireTicks(0, [{ start: 4, end: 7 }])).toEqual([4.5, 5, 5.5, 6, 6.5, 7])
  })

  it('continues from accumulated active time after suspension instead of skipping wall-clock ticks', () => {
    expect(fireTicks(0, [{ start: 0, end: 1 }, { start: 4, end: 5 }])).toEqual([0.5, 1, 4.5, 5])
  })

  it('does not duplicate an endpoint tick when activity resumes after a gap', () => {
    expect(fireTicks(0, [{ start: 0, end: 0.5 }, { start: 4, end: 5 }])).toEqual([0.5, 4.5, 5])
  })

  it('sorts and merges unordered, overlapping, and adjacent segments', () => {
    expect(fireTicks(0, [
      { start: 2, end: 3 },
      { start: 0, end: 1 },
      { start: 1, end: 2 },
      { start: 0.5, end: 1.5 },
    ])).toEqual([0.5, 1, 1.5, 2, 2.5, 3])
  })

  it('returns an empty array for empty or zero-duration activity', () => {
    expect(fireTicks(0, [])).toEqual([])
    expect(fireTicks(0, [{ start: 2, end: 2 }])).toEqual([])
  })

  it.each(['physical', 'ice', 'wind', 'frostfire'])('returns undefined for non-DoT element %s', (element) => {
    expect(standardDotTickTimes({
      element,
      durationBonusSeconds: 0,
      activeSegments: [{ start: 0, end: 10 }],
    })).toBeUndefined()
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects non-finite segment time %s',
    (value) => {
      expect(() => fireTicks(0, [{ start: value, end: 2 }])).toThrow(/finite/)
      expect(() => fireTicks(0, [{ start: 0, end: value }])).toThrow(/finite/)
    },
  )

  it('rejects reversed segments and invalid duration bonuses explicitly', () => {
    expect(() => fireTicks(0, [{ start: 2, end: 1 }])).toThrow(/end must not precede start/)
    for (const durationBonusSeconds of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1]) {
      expect(() => fireTicks(durationBonusSeconds)).toThrow(/durationBonusSeconds/)
    }
  })

  it('does not mutate the input array or its segment objects', () => {
    const activeSegments = Object.freeze([
      Object.freeze({ start: 4, end: 5 }),
      Object.freeze({ start: 0, end: 1 }),
    ])
    expect(fireTicks(0, activeSegments)).toEqual([0.5, 1, 4.5, 5])
    expect(activeSegments).toEqual([{ start: 4, end: 5 }, { start: 0, end: 1 }])
  })

  it('uses epsilon comparisons to retain a tick after decimal active-time accumulation', () => {
    const activeSegments = Array.from({ length: 10 }, (_, index) => ({
      start: index * 2,
      end: index * 2 + 0.1,
    }))
    const times = standardDotTickTimes({ element: 'electric', durationBonusSeconds: 0, activeSegments })!
    expect(times).toHaveLength(1)
    expect(times[0]).toBe(18.1)
  })
})

describe('standardDotTicksByExplicitLifecycle', () => {
  const apply = (instanceId: string, element = 'fire', at = 0, fullDuration = 10): ExplicitAnomalyLifecycleEvent => ({
    kind: 'apply', instanceId, element, at, fullDuration, applierSlot: 0, source: 'test://apply/' + instanceId,
  })
  const overwrite = (eventId: string, victimInstanceId: string, at: number, triggerElement = 'physical'): ExplicitAnomalyLifecycleEvent => ({
    kind: 'overwrite', eventId, victimInstanceId, at, triggerElement, triggerSlot: 1, source: 'test://overwrite/' + eventId,
  })

  it('attributes ticks before and after overwrite to their own instances', () => {
    const rows = standardDotTicksByExplicitLifecycle([
      apply('old-fire'), overwrite('new-anomaly', 'old-fire', 3.25, 'electric'), apply('new-electric', 'electric', 3.25),
    ], { battleEnd: 5.25 })
    expect(rows.map(row => [row.instanceId, row.tickCount, row.tickSource, row.endReason])).toEqual([
      ['old-fire', 6, 'explicit-instance-active-segment', 'overwrite'],
      ['new-electric', 2, 'explicit-instance-active-segment', 'battle-end'],
    ])
    expect(rows[0].tickTimes).toEqual([0.5, 1, 1.5, 2, 2.5, 3])
    expect(rows[1].tickTimes).toEqual([4.25, 5.25])
    expect(rows[0].tickTimes.some(t => t > 3.25)).toBe(false)
    expect(rows[1].tickTimes.some(t => t <= 3.25)).toBe(false)
  })

  it('same-hit overwrite gives the victim zero ticks and does not lend them to the new anomaly', () => {
    const rows = standardDotTicksByExplicitLifecycle([
      apply('zero-old'), overwrite('zero-cover', 'zero-old', 0, 'electric'), apply('zero-new', 'electric', 0),
    ], { battleEnd: 2 })
    expect(rows.map(row => [row.instanceId, row.tickCount])).toEqual([['zero-old', 0], ['zero-new', 2]])
    expect(rows[0].tickTimes).toEqual([])
    expect(rows[1].tickTimes).toEqual([1, 2])
  })

  it('uses each DoT element interval and omits assault, shatter and wind instances', () => {
    const rows = standardDotTicksByExplicitLifecycle([
      apply('assault', 'physical'), apply('shatter', 'ice'), apply('wind', 'wind'),
      apply('electric', 'electric'), apply('ether', 'ether'),
    ], { battleEnd: 2 })
    expect(rows.map(row => [row.element, row.tickInterval, row.tickTimes])).toEqual([
      ['electric', 1, [1, 2]],
      ['ether', 0.5, [0.5, 1, 1.5, 2]],
    ])
  })

  it('rejects background DoT impersonating a lifecycle event and invalid short full durations', () => {
    expect(() => standardDotTicksByExplicitLifecycle([
      { kind: 'background-dot', at: 0, source: 'test://background' } as unknown as ExplicitAnomalyLifecycleEvent,
    ])).toThrow(/only explicit anomaly apply/)
    expect(() => standardDotTicksByExplicitLifecycle([
      apply('short-fire', 'fire', 0, 9),
    ])).toThrow(/must not be below the shared base duration/)
  })
})
