import { ANOMALY_DURATION } from './scenarioRows'
import { standardDot } from './helpers'
import { resolveExplicitAnomalyLifecycle, type ExplicitAnomalyLifecycleOptions } from './explicitEvents'
import type { ExplicitAnomalyLifecycleEvent } from '@/types/resource'

export interface DotActiveSegment {
  readonly start: number
  readonly end: number
}

export interface StandardDotTickTimesInput {
  readonly element: string
  readonly durationBonusSeconds: number
  readonly activeSegments: readonly DotActiveSegment[]
}

// Comparison is done in tick-index space so accumulated active-time error cannot drop an endpoint tick.
const TICK_EPSILON = 1e-9
const TIME_EPSILON_SECONDS = 1e-9

/**
 * Convert one DoT instance's active intervals to tick times in the same time domain.
 * Suspended time is represented by gaps between segments and does not advance the tick schedule.
 * Refresh, overwrite, and battle end are represented by the caller ending the final segment.
 */
export function standardDotTickTimes({
  element,
  durationBonusSeconds,
  activeSegments,
}: StandardDotTickTimesInput): readonly number[] | undefined {
  if (!Number.isFinite(durationBonusSeconds) || durationBonusSeconds < 0) {
    throw new RangeError('durationBonusSeconds must be a finite, non-negative number')
  }
  if (!Array.isArray(activeSegments)) {
    throw new TypeError('activeSegments must be an array')
  }

  // Copy before sorting: caller-owned segments are immutable input, including frozen arrays/objects.
  const sorted = activeSegments.map((segment, index) => {
    if (!segment || !Number.isFinite(segment.start) || !Number.isFinite(segment.end)) {
      throw new RangeError(`activeSegments[${index}] start/end must be finite numbers`)
    }
    if (segment.end < segment.start) {
      throw new RangeError(`activeSegments[${index}] end must not precede start`)
    }
    return { start: segment.start, end: segment.end }
  }).sort((a, b) => a.start - b.start || a.end - b.end)

  const fullDot = standardDot(element, durationBonusSeconds)
  if (!fullDot) return undefined
  if (!Number.isSafeInteger(fullDot.ticks) || fullDot.ticks <= 0) {
    throw new RangeError('durationBonusSeconds produces an invalid DoT tick limit')
  }

  const baseDot = standardDot(element, 0)!
  const tickInterval = ANOMALY_DURATION[element] / baseDot.ticks
  const merged: { start: number; end: number }[] = []
  for (const segment of sorted) {
    const previous = merged[merged.length - 1]
    if (previous && segment.start <= previous.end + TIME_EPSILON_SECONDS) {
      previous.end = Math.max(previous.end, segment.end)
    } else {
      merged.push(segment)
    }
  }

  const times: number[] = []
  let activeBefore = 0
  for (const segment of merged) {
    const segmentDuration = segment.end - segment.start
    if (segmentDuration === 0) continue

    const activeAfter = activeBefore + segmentDuration
    // Strictly after activeBefore: a tick at a prior segment's inclusive end must not repeat on resume.
    const firstTick = Math.max(1, Math.floor(activeBefore / tickInterval + TICK_EPSILON) + 1)
    const lastTick = Math.min(fullDot.ticks, Math.floor(activeAfter / tickInterval + TICK_EPSILON))
    for (let tick = firstTick; tick <= lastTick; tick++) {
      const rawTime = segment.start + tick * tickInterval - activeBefore
      // Snap only an epsilon-close endpoint; interior tick times retain the caller's time domain.
      if (Math.abs(rawTime - segment.start) <= TIME_EPSILON_SECONDS) times.push(segment.start)
      else if (Math.abs(rawTime - segment.end) <= TIME_EPSILON_SECONDS) times.push(segment.end)
      else times.push(rawTime)
    }
    if (times.length === fullDot.ticks) break
    activeBefore = activeAfter
  }
  return times
}

export interface ExplicitDotInstanceTicks {
  readonly instanceId: string
  readonly element: string
  readonly applierSlot: number
  readonly appliedAt: number
  readonly endedAt: number
  readonly endReason: 'overwrite' | 'refresh' | 'natural-end' | 'battle-end'
  readonly overwrittenAt?: number
  readonly source: string
  readonly tickSource: 'explicit-instance-active-segment'
  readonly tickInterval: number
  readonly tickMultiplier: number
  readonly tickTimes: readonly number[]
  readonly tickCount: number
}

/**
 * Attribute standard DoT ticks to explicit victim instances. Non-DoT assault/shatter/wind
 * instances are omitted; no aggregate average, background tick or post-overwrite tick is
 * reassigned to the new anomaly. Production callers must supply a complete lifecycle;
 * incomplete evidence stays on the aggregate fallback.
 */
export function standardDotTicksByExplicitLifecycle(
  events: readonly ExplicitAnomalyLifecycleEvent[],
  options: ExplicitAnomalyLifecycleOptions = {},
): readonly ExplicitDotInstanceTicks[] {
  const { instances } = resolveExplicitAnomalyLifecycle(events, options)
  const rows: ExplicitDotInstanceTicks[] = []
  for (const instance of instances) {
    const base = standardDot(instance.element, 0)
    if (!base) continue
    const rawBonus = instance.fullDuration - ANOMALY_DURATION[instance.element]
    if (rawBonus < -1e-9) {
      throw new RangeError('explicit DoT fullDuration must not be below the shared base duration: ' + instance.instanceId)
    }
    const tickTimes = standardDotTickTimes({
      element: instance.element,
      durationBonusSeconds: Math.max(0, rawBonus),
      activeSegments: [{ start: instance.appliedAt, end: instance.endedAt }],
    })!
    rows.push({
      instanceId: instance.instanceId,
      element: instance.element,
      applierSlot: instance.applierSlot,
      appliedAt: instance.appliedAt,
      endedAt: instance.endedAt,
      endReason: instance.endReason,
      ...(instance.overwrittenAt === undefined ? {} : { overwrittenAt: instance.overwrittenAt }),
      source: instance.source,
      tickSource: 'explicit-instance-active-segment',
      tickInterval: ANOMALY_DURATION[instance.element] / base.ticks,
      tickMultiplier: base.tickMultiplier,
      tickTimes,
      tickCount: tickTimes.length,
    })
  }
  return rows
}

