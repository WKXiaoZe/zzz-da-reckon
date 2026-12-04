import type { StackTraversalResult } from '@/core/stunAxisStack'
import { buildTriggerEventStream, type TriggerEventStream } from '@/core/triggerEventStream'
import {
  buildLuciaDreamSongTimeline, isLuciaDreamSongActiveAt, luciaDreamSongExpiryWindow,
  type LuciaDreamSongTimeline, type LuciaDreamSongWindow,
} from '@/mechanics/timelines/luciaDreamSongTimeline'
import { buildJufufuSpinTimeline, type JufufuSpinTimelineResult } from '@/mechanics/timelines/jufufuSpinTimeline'

export type MechanicTriggerTimeline<T> =
  | { readonly status: 'ready'; readonly timeline: T }
  | { readonly status: 'unavailable'; readonly reasons: readonly string[] }

export interface AgentTriggerTimelines {
  readonly lucia: MechanicTriggerTimeline<LuciaDreamSongTimeline>
  readonly jufufu: MechanicTriggerTimeline<JufufuSpinTimelineResult>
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
    source: 'stack.windowTrace' as const,
  })))
  windowEvents.sort((a, b) => a.windowIndex - b.windowIndex || a.windowTimeMs - b.windowTimeMs || a.sequence - b.sequence)
  return buildTriggerEventStream({
    battleStartMs: 0,
    battleEndMs: battleTimeMs,
    complete: false,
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

/** Connect the two existing timeline implementations only to complete, ordered battle evidence. */
export function buildAgentTriggerTimelines(stream: TriggerEventStream): AgentTriggerTimelines {
  if (!stream.complete) {
    const reasons = unavailableReasons(stream)
    return { lucia: { status: 'unavailable', reasons }, jufufu: { status: 'unavailable', reasons } }
  }
  const luciaTimeline = buildLuciaDreamSongTimeline(stream.events
    .filter(event => event.owner === '1451' && (event.kind === 'additionalAttack' || event.kind === 'skillUpgrade'))
    .map(event => ({ timeMs: event.timeMs, kind: event.kind as 'additionalAttack' | 'skillUpgrade' })))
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
    lucia: { status: 'ready', timeline: luciaTimeline },
    jufufu: { status: 'ready', timeline: spinTimeline },
  }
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
