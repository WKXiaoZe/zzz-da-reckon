export type TriggerEventSource = 'stack.windowTrace' | 'module.exact' | 'replay.observed'
export type TriggerEventPhase = 'cast' | 'hit' | 'actionStart'

export interface TriggerEvidenceCoverage {
  readonly casts: boolean
  readonly hits: boolean
  readonly contacts: boolean
}

export interface BattleTriggerEvent {
  readonly owner: string
  readonly kind: string
  readonly moveId?: string
  readonly timeMs: number
  readonly source: TriggerEventSource
  /** Cast refreshes and damage/contact hits are different clocks. */
  readonly phase?: TriggerEventPhase
  readonly executionId?: string
  readonly hitSeq?: number
  readonly intervalId?: string
}

/** A real stack observation whose clock is local to one stun window, not battle time. */
export interface WindowTriggerEvent extends Omit<BattleTriggerEvent, 'timeMs'> {
  readonly windowIndex: number
  readonly windowTimeMs: number
  /** Original stack execution order, retained when chronological order differs under overlap. */
  readonly sequence: number
  readonly timeBasis: 'stunWindow'
}

export interface BattleTriggerInterval {
  readonly id: string
  readonly owner: string
  readonly kind: string
  readonly startMs: number
  readonly endMs: number
  readonly source: TriggerEventSource
}

export interface TriggerCoverageGap {
  readonly startMs: number
  readonly endMs: number
  readonly reason: string
}

/**
 * Ordered trigger evidence over the whole battle envelope.
 * complete=false is an observability result, never permission to invent timestamps.
 */
export interface TriggerEventStream {
  readonly battleStartMs: number
  readonly battleEndMs: number
  readonly complete: boolean
  /** Independent evidence dimensions; overall complete may be false while hits are usable. */
  readonly coverage?: TriggerEvidenceCoverage
  readonly events: readonly BattleTriggerEvent[]
  readonly windowEvents: readonly WindowTriggerEvent[]
  readonly intervals: readonly BattleTriggerInterval[]
  readonly gaps: readonly TriggerCoverageGap[]
  readonly limitations: readonly string[]
}

const finite = (value: number, label: string): number => {
  if (!Number.isFinite(value)) throw new RangeError(label + ' must be finite')
  return value
}

export function buildTriggerEventStream(input: TriggerEventStream): TriggerEventStream {
  const battleStartMs = finite(input.battleStartMs, 'battleStartMs')
  const battleEndMs = finite(input.battleEndMs, 'battleEndMs')
  if (battleStartMs < 0 || battleEndMs < battleStartMs) throw new RangeError('invalid battle bounds')
  let previousEventMs = -Infinity
  for (const event of input.events) {
    const timeMs = finite(event.timeMs, 'event.timeMs')
    if (timeMs < battleStartMs || timeMs > battleEndMs) throw new RangeError('event outside battle bounds')
    if (timeMs < previousEventMs) throw new RangeError('events must be ordered by timeMs')
    previousEventMs = timeMs
  }
  let previousWindow = -1
  let previousWindowMs = -Infinity
  for (const event of input.windowEvents) {
    const windowIndex = finite(event.windowIndex, 'windowEvent.windowIndex')
    const windowTimeMs = finite(event.windowTimeMs, 'windowEvent.windowTimeMs')
    if (!Number.isInteger(windowIndex) || windowIndex < 0 || !Number.isInteger(event.sequence) || event.sequence < 0) {
      throw new RangeError('invalid window event: index=' + windowIndex + ', timeMs=' + windowTimeMs + ', moveId=' + (event.moveId ?? 'unknown'))
    }
    if (windowIndex < previousWindow || (windowIndex === previousWindow && windowTimeMs < previousWindowMs)) {
      throw new RangeError('windowEvents must be ordered by windowIndex and windowTimeMs')
    }
    previousWindow = windowIndex
    previousWindowMs = windowTimeMs
  }
  const intervalIds = new Set<string>()
  let previousIntervalEnd = -Infinity
  for (const interval of input.intervals) {
    const startMs = finite(interval.startMs, 'interval.startMs')
    const endMs = finite(interval.endMs, 'interval.endMs')
    if (!interval.id || intervalIds.has(interval.id)) throw new RangeError('interval ids must be unique')
    if (startMs < battleStartMs || endMs <= startMs || endMs > battleEndMs) throw new RangeError('invalid interval bounds')
    if (startMs < previousIntervalEnd) throw new RangeError('intervals must be ordered and non-overlapping')
    intervalIds.add(interval.id)
    previousIntervalEnd = endMs
  }
  let previousGapEnd = -Infinity
  for (const gap of input.gaps) {
    const startMs = finite(gap.startMs, 'gap.startMs')
    const endMs = finite(gap.endMs, 'gap.endMs')
    if (startMs < battleStartMs || endMs <= startMs || endMs > battleEndMs) throw new RangeError('invalid coverage gap')
    if (startMs < previousGapEnd) throw new RangeError('gaps must be ordered and non-overlapping')
    if (!gap.reason) throw new RangeError('coverage gap requires a reason')
    previousGapEnd = endMs
  }
  if (input.complete && (input.gaps.length > 0 || input.limitations.length > 0)) {
    throw new RangeError('complete stream cannot retain coverage gaps or limitations')
  }
  if (!input.complete && input.gaps.length === 0 && input.limitations.length === 0) {
    throw new RangeError('incomplete stream requires a coverage reason')
  }
  return {
    ...input,
    coverage: input.coverage ?? { casts: input.complete, hits: input.complete, contacts: input.complete },
    events: input.events.map(event => ({ ...event })),
    windowEvents: input.windowEvents.map(event => ({ ...event })),
    intervals: input.intervals.map(interval => ({ ...interval })),
    gaps: input.gaps.map(gap => ({ ...gap })),
    limitations: [...input.limitations],
  }
}
