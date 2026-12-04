/**
 *
 * Production diagnostic: explicit contact intervals for Jufufu spin hits.
 * The caller owns the contact schedule and either exact hit timestamps or an
 * aggregate count per interval. This module deliberately has no CD inference,
 * enemy-contact inference, resource generation, or realReplay imports.
 */

export interface JufufuSpinContactSegment {
  readonly startMs: number
  readonly endMs: number
  /** Exact, explicitly scheduled hits; endMs is exclusive. */
  readonly hitTimesMs?: readonly number[]
  /** Aggregate-only input; no timestamps are invented for these hits. */
  readonly hitCount?: number
  readonly label?: string
}

export interface JufufuSpinTimelineEvent {
  readonly timeMs: number
  readonly segmentIndex: number
}

export interface JufufuSpinTimelineGap {
  readonly startMs: number
  readonly endMs: number
  readonly durationMs: number
}

export interface JufufuSpinTimelineSegmentResult {
  readonly startMs: number
  readonly endMs: number
  readonly count: number
  readonly precision: 'event' | 'aggregate'
  readonly label?: string
}

export interface JufufuSpinTimelineResult {
  readonly precision: 'event' | 'aggregate' | 'mixed'
  readonly segments: readonly JufufuSpinTimelineSegmentResult[]
  readonly events: readonly JufufuSpinTimelineEvent[]
  readonly gaps: readonly JufufuSpinTimelineGap[]
  /** contactIntervals gaps prove no contact segment; observedHits gaps only prove no logged hit. */
  readonly gapBasis: 'contactIntervals' | 'observedHits'
  readonly totalCount: number
  readonly contactDurationMs: number
  readonly emptyContactSegmentCount: number
}

export interface JufufuSpinTimelineOptions {
  readonly battleStartMs?: number
  readonly battleEndMs?: number
}

const finite = (value: number, name: string): void => {
  if (!Number.isFinite(value)) throw new Error(name + ' must be finite')
}

/**
 * Build only the timeline justified by the input. Empty contact intervals and
 * uncovered gaps remain visible; neither can manufacture a spin hit.
 */
export function buildJufufuSpinTimeline(
  input: readonly JufufuSpinContactSegment[],
  options: JufufuSpinTimelineOptions = {},
): JufufuSpinTimelineResult {
  const battleStartMs = options.battleStartMs
  const battleEndMs = options.battleEndMs
  if (battleStartMs !== undefined) finite(battleStartMs, 'battleStartMs')
  if (battleEndMs !== undefined) finite(battleEndMs, 'battleEndMs')
  if (battleStartMs !== undefined && battleStartMs < 0) throw new Error('battleStartMs must be >= 0')
  if (battleEndMs !== undefined && battleEndMs < 0) throw new Error('battleEndMs must be >= 0')
  if (battleStartMs !== undefined && battleEndMs !== undefined && battleEndMs < battleStartMs) {
    throw new Error('battleEndMs must be >= battleStartMs')
  }

  const segments: JufufuSpinTimelineSegmentResult[] = []
  const events: JufufuSpinTimelineEvent[] = []
  let previousEnd: number | undefined
  let totalCount = 0
  let contactDurationMs = 0
  let emptyContactSegmentCount = 0
  let hasEvent = false
  let hasAggregate = false
  const gaps: JufufuSpinTimelineGap[] = []
  const addGap = (startMs: number, endMs: number): void => {
    if (endMs > startMs) gaps.push({ startMs, endMs, durationMs: endMs - startMs })
  }

  input.forEach((segment, segmentIndex) => {
    finite(segment.startMs, 'segment.startMs')
    finite(segment.endMs, 'segment.endMs')
    if (segment.startMs < 0) throw new Error('segment.startMs must be >= 0')
    if (segment.endMs <= segment.startMs) throw new Error('segment.endMs must be > startMs')
    if (previousEnd !== undefined && segment.startMs < previousEnd) throw new Error('contact segments must be sorted and non-overlapping')
    if (battleStartMs !== undefined && segmentIndex === 0) addGap(battleStartMs, segment.startMs)
    if (previousEnd !== undefined) addGap(previousEnd, segment.startMs)
    if (segment.hitTimesMs !== undefined && segment.hitCount !== undefined) {
      throw new Error('use either hitTimesMs or hitCount, not both')
    }

    let count = 0
    let precision: 'event' | 'aggregate' = 'aggregate'
    if (segment.hitTimesMs !== undefined) {
      precision = 'event'
      hasEvent = true
      let previousHit: number | undefined
      for (const timeMs of segment.hitTimesMs) {
        finite(timeMs, 'hitTimesMs')
        if (timeMs < segment.startMs || timeMs >= segment.endMs) throw new Error('hit time must be inside its contact segment')
        if (previousHit !== undefined && timeMs < previousHit) throw new Error('hit times must be sorted')
        events.push({ timeMs, segmentIndex })
        previousHit = timeMs
        count += 1
      }
    } else {
      hasAggregate = true
      count = segment.hitCount ?? 0
      finite(count, 'hitCount')
      if (!Number.isInteger(count) || count < 0) throw new Error('hitCount must be a non-negative integer')
    }

    totalCount += count
    contactDurationMs += segment.endMs - segment.startMs
    if (count === 0) emptyContactSegmentCount += 1
    segments.push({ startMs: segment.startMs, endMs: segment.endMs, count, precision, label: segment.label })
    previousEnd = segment.endMs
  })
  if (battleEndMs !== undefined && previousEnd !== undefined) addGap(previousEnd, battleEndMs)
  else if (battleEndMs !== undefined && previousEnd === undefined && battleStartMs !== undefined) addGap(battleStartMs, battleEndMs)

  return {
    precision: hasEvent && hasAggregate ? 'mixed' : hasEvent ? 'event' : 'aggregate',
    segments,
    events,
    gaps,
    gapBasis: 'contactIntervals',
    totalCount,
    contactDurationMs,
    emptyContactSegmentCount,
  }
}

/** Hit-only replay evidence: preserve duplicate ticks and never call a no-hit gap a no-contact gap. */
export function buildJufufuObservedHitTimeline(
  hitTimesMs: readonly number[],
  options: JufufuSpinTimelineOptions = {},
): JufufuSpinTimelineResult {
  const battleStartMs = options.battleStartMs ?? 0
  const battleEndMs = options.battleEndMs
  finite(battleStartMs, 'battleStartMs')
  if (battleStartMs < 0) throw new Error('battleStartMs must be >= 0')
  if (battleEndMs !== undefined) {
    finite(battleEndMs, 'battleEndMs')
    if (battleEndMs < battleStartMs) throw new Error('battleEndMs must be >= battleStartMs')
  }
  let previousHit: number | undefined
  const events = hitTimesMs.map(timeMs => {
    finite(timeMs, 'hitTimesMs')
    if (timeMs < battleStartMs || (battleEndMs !== undefined && timeMs > battleEndMs)) throw new Error('hit time outside battle bounds')
    if (previousHit !== undefined && timeMs < previousHit) throw new Error('hit times must be sorted')
    previousHit = timeMs
    return { timeMs, segmentIndex: -1 }
  })
  const gaps: JufufuSpinTimelineGap[] = []
  const addGap = (startMs: number, endMs: number): void => {
    if (endMs > startMs) gaps.push({ startMs, endMs, durationMs: endMs - startMs })
  }
  let cursor = battleStartMs
  for (const event of events) {
    addGap(cursor, event.timeMs)
    cursor = event.timeMs
  }
  if (battleEndMs !== undefined) addGap(cursor, battleEndMs)
  return {
    precision: 'event', segments: [], events, gaps, gapBasis: 'observedHits',
    totalCount: events.length, contactDurationMs: 0, emptyContactSegmentCount: 0,
  }
}
