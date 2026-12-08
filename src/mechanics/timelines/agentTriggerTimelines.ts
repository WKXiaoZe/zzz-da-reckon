import type { StackTraversalResult } from '@/core/stunAxisStack'
import { buildTriggerEventStream, type TriggerEventStream } from '@/core/triggerEventStream'
import {
  buildLuciaDreamSongTimeline, isLuciaDreamSongActiveAt, luciaDreamSongExpiryWindow,
  type LuciaDreamSongTimeline, type LuciaDreamSongWindow,
} from '@/mechanics/timelines/luciaDreamSongTimeline'
import { buildJufufuObservedHitTimeline, buildJufufuSpinTimeline, type JufufuSpinTimelineResult } from '@/mechanics/timelines/jufufuSpinTimeline'

export type MechanicTriggerTimeline<T> =
  | { readonly status: 'ready'; readonly timeline: T }
  | { readonly status: 'unavailable'; readonly reasons: readonly string[] }

export interface AgentTriggerTimelines {
  readonly lucia: MechanicTriggerTimeline<LuciaDreamSongTimeline>
  readonly jufufu: MechanicTriggerTimeline<JufufuSpinTimelineResult>
}

/** Final-round diagnostic payload: one evidence stream and every consumer derived from it. */
export interface AgentTriggerDiagnostics {
  readonly triggerEventStream: TriggerEventStream
  readonly agentTriggerTimelines: AgentTriggerTimelines
}

const unavailableReasons = (stream: TriggerEventStream): readonly string[] => [
  ...stream.limitations,
  ...stream.gaps.map(gap => gap.reason + ' [' + gap.startMs + ',' + gap.endMs + ')'),
]

/** Preserve the stack's real local observations; never reinterpret them as battle timestamps. */
export function buildDefaultTriggerEventStream(stack: StackTraversalResult | null, battleTimeMs: number): TriggerEventStream {
  let sequence = 0
  const windowEvents = (stack?.windowTrace ?? []).flatMap((window, windowIndex) => window.actions.map(action => ({
    owner: 'slot:' + action.slot,
    kind: action.moveId === '1451007' ? 'additionalAttack' : action.moveId === '1391010' ? 'jufufuSpinHit' : 'actionStart',
    moveId: action.moveId,
    windowIndex,
    windowTimeMs: action.startTime * 1000,
    sequence: sequence++,
    timeBasis: 'stunWindow' as const,
    phase: 'actionStart' as const,
    source: 'stack.windowTrace' as const,
  })))
  windowEvents.sort((a, b) => a.windowIndex - b.windowIndex || a.windowTimeMs - b.windowTimeMs || a.sequence - b.sequence)
  return buildTriggerEventStream({
    battleStartMs: 0,
    battleEndMs: battleTimeMs,
    complete: false,
    coverage: { casts: false, hits: false, contacts: false },
    events: [],
    windowEvents,
    intervals: [],
    gaps: battleTimeMs > 0 ? [{
      startMs: 0, endMs: battleTimeMs,
      reason: 'default scheduler has no full-field hit/contact clock',
    }] : [],
    limitations: [
      'windowTrace clocks are stun-window relative',
      'outside-window, backstage and filler hits are aggregate only',
      'Lucia skillUpgrade has no default trigger classification hook',
    ],
  })
}

/** Consume only the evidence dimension each mechanic actually has; hit-only is not cast/contact. */
export function buildAgentTriggerTimelines(stream: TriggerEventStream): AgentTriggerTimelines {
  const coverage = stream.coverage ?? { casts: stream.complete, hits: stream.complete, contacts: stream.complete }
  const reasons = unavailableReasons(stream)
  const luciaEvents = stream.events.filter(event => event.owner === '1451' && (event.kind === 'additionalAttack' || event.kind === 'skillUpgrade'))
  if (coverage.casts && luciaEvents.some(event => event.phase !== 'cast' && event.phase !== 'hit')) {
    throw new RangeError('Lucia trigger events require explicit cast/hit phase')
  }
  if (coverage.casts && luciaEvents.length > 0 && !luciaEvents.some(event => event.phase === 'cast')) {
    throw new RangeError('Lucia cast coverage cannot be complete with hit-only triggers')
  }
  const lucia = coverage.casts
    ? { status: 'ready' as const, timeline: buildLuciaDreamSongTimeline(luciaEvents
        .filter(event => event.phase === 'cast')
        .map(event => ({ timeMs: event.timeMs, kind: event.kind as 'additionalAttack' | 'skillUpgrade' }))) }
    : { status: 'unavailable' as const, reasons: ['Lucia cast coverage unavailable; hit ticks are not cast times', ...reasons] }
  const spinEvents = stream.events.filter(event => event.owner === '1391' && event.kind === 'jufufuSpinHit')
  if (!coverage.contacts && coverage.hits) {
    return {
      lucia,
      jufufu: { status: 'ready', timeline: buildJufufuObservedHitTimeline(spinEvents.map(event => event.timeMs), {
        battleStartMs: stream.battleStartMs, battleEndMs: stream.battleEndMs,
      }) },
    }
  }
  if (!coverage.contacts) return { lucia, jufufu: { status: 'unavailable', reasons: ['Jufufu hit/contact coverage unavailable', ...reasons] } }
  const contacts = stream.intervals.filter(interval => interval.owner === '1391' && interval.kind === 'jufufuSpinContact')
  const contactIds = new Set(contacts.map(contact => contact.id))
  const hitsByContact = new Map<string, number[]>()
  for (const event of stream.events) {
    if (event.owner !== '1391' || event.kind !== 'jufufuSpinHit') continue
    if (!event.intervalId) throw new RangeError('jufufuSpinHit requires intervalId')
    if (!contactIds.has(event.intervalId)) throw new RangeError('jufufuSpinHit references an unknown contact interval')
    const hits = hitsByContact.get(event.intervalId) ?? []
    hits.push(event.timeMs)
    hitsByContact.set(event.intervalId, hits)
  }
  const spinTimeline = buildJufufuSpinTimeline(contacts.map(contact => ({
    startMs: contact.startMs,
    endMs: contact.endMs,
    hitTimesMs: hitsByContact.get(contact.id) ?? [],
  })), { battleStartMs: stream.battleStartMs, battleEndMs: stream.battleEndMs })
  return {
    lucia,
    jufufu: { status: 'ready', timeline: spinTimeline },
  }
}

/** Build the shared stream once, then derive all final-round mechanic diagnostics from that same evidence. */
export function buildAgentTriggerDiagnostics(stack: StackTraversalResult | null, battleTimeMs: number): AgentTriggerDiagnostics {
  const stream = buildDefaultTriggerEventStream(stack, battleTimeMs)
  return { triggerEventStream: stream, agentTriggerTimelines: buildAgentTriggerTimelines(stream) }
}

/** Per-hit consumer: null means unavailable, never the same thing as a proven zero buff. */
export function luciaDreamSongBonusAt(input: AgentTriggerTimelines['lucia'], timeMs: number, activeBonus: number): number | null {
  if (!Number.isFinite(timeMs) || !Number.isFinite(activeBonus)) throw new RangeError('timeMs and activeBonus must be finite')
  if (input.status === 'unavailable') return null
  return isLuciaDreamSongActiveAt(input.timeline, timeMs) ? activeBonus : 0
}

/** Last-trigger observation: active before the earliest expiry, zero after the latest, unknown between. */
export function observedLuciaDreamSongTailBonusAt(trigger: LuciaDreamSongWindow, timeMs: number, activeBonus: number): number | null {
  if (!Number.isFinite(timeMs) || !Number.isFinite(activeBonus)) throw new RangeError('timeMs and activeBonus must be finite')
  if (trigger.endMs < trigger.startMs) throw new RangeError('invalid trigger window')
  if (timeMs < trigger.endMs) throw new RangeError('tail query must be at or after the last trigger window')
  const expiry = luciaDreamSongExpiryWindow(trigger)
  if (timeMs < expiry.startMs) return activeBonus
  if (timeMs >= expiry.endMs) return 0
  return null
}
