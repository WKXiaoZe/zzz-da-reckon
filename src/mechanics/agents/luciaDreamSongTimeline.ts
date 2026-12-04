/**
 * @zc-candidate lucia-dream-song-default-timeline
 * Explicit trigger-driven 12 s windows for Lucia's Dream Song.
 * No trigger timestamps are inferred from aggregate counts or replay data.
 */

export const LUCIA_DREAM_SONG_DURATION_MS = 12000

export type LuciaDreamSongTriggerKind = 'additionalAttack' | 'skillUpgrade'

export interface LuciaDreamSongTrigger {
  readonly timeMs: number
  readonly kind: LuciaDreamSongTriggerKind
}

export interface LuciaDreamSongWindow {
  readonly startMs: number
  readonly endMs: number
}

export interface LuciaDreamSongTimeline {
  readonly durationMs: number
  readonly triggers: readonly LuciaDreamSongTrigger[]
  readonly activeWindows: readonly LuciaDreamSongWindow[]
}

/** Build only the windows justified by exact triggers; endMs is exclusive. */
export function buildLuciaDreamSongTimeline(
  triggers: readonly LuciaDreamSongTrigger[],
): LuciaDreamSongTimeline {
  const activeWindows: LuciaDreamSongWindow[] = []
  let previousTimeMs: number | undefined
  for (const trigger of triggers) {
    if (!Number.isFinite(trigger.timeMs)) throw new Error('trigger timeMs must be finite')
    if (trigger.timeMs < 0) throw new Error('trigger timeMs must be >= 0')
    if (trigger.kind !== 'additionalAttack' && trigger.kind !== 'skillUpgrade') throw new Error('unsupported trigger kind')
    if (previousTimeMs !== undefined && trigger.timeMs < previousTimeMs) throw new Error('triggers must be sorted')
    previousTimeMs = trigger.timeMs
    const next = { startMs: trigger.timeMs, endMs: trigger.timeMs + LUCIA_DREAM_SONG_DURATION_MS }
    const previous = activeWindows[activeWindows.length - 1]
    if (previous && next.startMs <= previous.endMs) {
      activeWindows[activeWindows.length - 1] = { startMs: previous.startMs, endMs: Math.max(previous.endMs, next.endMs) }
    } else {
      activeWindows.push(next)
    }
  }
  return {
    durationMs: LUCIA_DREAM_SONG_DURATION_MS,
    triggers: triggers.map(trigger => ({ ...trigger })),
    activeWindows,
  }
}

/** Observation-only adapter: a split attack window yields an expiry window, never an exact trigger. */
export function luciaDreamSongExpiryWindow(trigger: LuciaDreamSongWindow): LuciaDreamSongWindow {
  if (!Number.isFinite(trigger.startMs) || !Number.isFinite(trigger.endMs)) throw new Error('trigger window must be finite')
  if (trigger.startMs < 0) throw new Error('trigger startMs must be >= 0')
  if (trigger.endMs < trigger.startMs) throw new Error('trigger endMs must be >= startMs')
  return {
    startMs: trigger.startMs + LUCIA_DREAM_SONG_DURATION_MS,
    endMs: trigger.endMs + LUCIA_DREAM_SONG_DURATION_MS,
  }
}

export function isLuciaDreamSongActiveAt(timeline: LuciaDreamSongTimeline, timeMs: number): boolean {
  return timeline.activeWindows.some(window => window.startMs <= timeMs && timeMs < window.endMs)
}
