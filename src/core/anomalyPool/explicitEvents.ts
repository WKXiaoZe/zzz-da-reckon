import { getBaseElement } from '@/data/anomalyElement'
import type {
  ExplicitAnomalyLifetime,
  ExplicitAnomalyLifecycleEvent,
  ExplicitDisorderEvent,
} from '@/types/resource'

/**
 * Strict apply/refresh/overwrite lifecycle kernel for ordinary Disorder.
 *
 * Every apply starts a distinct instance. Within this explicit-input kernel, refresh ends only its
 * named same-element victim and never creates Disorder. That refresh behavior is caller-declared
 * semantics, not a verified universal game rule; production callers without game evidence must keep
 * the aggregate fallback. Direct game event ids and scheduled-end corrections are not inferred:
 * callers without those facts keep the aggregate approximation instead of manufacturing precision.
 */
export interface ExplicitAnomalyLifecycleResult {
  readonly instances: readonly ExplicitAnomalyLifetime[]
  readonly disorders: readonly ExplicitDisorderEvent[]
}

export interface ExplicitAnomalyLifecycleOptions {
  /** Optional battle clock truncation for DoT consumers; it does not create Disorder events. */
  readonly battleEnd?: number
}

function finiteNonNegative(value: number, field: string): number {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(field + ' must be finite and non-negative')
  return value
}

function validSlot(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(field + ' must be a non-negative integer')
  return value
}

/** Resolve only explicitly supplied facts; no nearest-span, timestamp-only or trigger-element guessing. */
export function resolveExplicitAnomalyLifecycle(
  events: readonly ExplicitAnomalyLifecycleEvent[],
  options: ExplicitAnomalyLifecycleOptions = {},
): ExplicitAnomalyLifecycleResult {
  if (!Array.isArray(events)) throw new TypeError('explicit anomaly events must be an array')
  const battleEnd = options.battleEnd === undefined
    ? undefined
    : finiteNonNegative(options.battleEnd, 'battleEnd')
  const ordered = events.map((event, index) => ({ event, index }))
    .sort((a, b) => a.event.at - b.event.at || a.index - b.index)
  const instances = new Map<string, ExplicitAnomalyLifetime>()
  const terminated = new Set<string>()
  const lifecycleEventIds = new Set<string>()
  const disorders: ExplicitDisorderEvent[] = []

  for (const { event } of ordered) {
    if (!event || (event.kind !== 'apply' && event.kind !== 'overwrite' && event.kind !== 'refresh')) {
      throw new RangeError('only explicit anomaly apply/overwrite/refresh events are accepted')
    }
    const at = finiteNonNegative(event.at, 'event.at')
    if (battleEnd !== undefined && at > battleEnd) throw new RangeError('event.at must not exceed battleEnd')
    if (!event.source.trim()) throw new RangeError('event.source must identify the explicit input source')

    if (event.kind === 'apply') {
      if (!event.instanceId.trim()) throw new RangeError('apply.instanceId must not be empty')
      if (instances.has(event.instanceId)) throw new RangeError('duplicate apply.instanceId: ' + event.instanceId)
      validSlot(event.applierSlot, 'apply.applierSlot')
      const fullDuration = finiteNonNegative(event.fullDuration, 'apply.fullDuration')
      if (fullDuration <= 0) throw new RangeError('apply.fullDuration must be positive')
      const naturalEnd = at + fullDuration
      if (!Number.isFinite(naturalEnd)) throw new RangeError('apply naturalEnd must be finite')
      instances.set(event.instanceId, {
        instanceId: event.instanceId,
        element: event.element,
        applierSlot: event.applierSlot,
        appliedAt: at,
        fullDuration,
        naturalEnd,
        endedAt: naturalEnd,
        endReason: 'natural-end',
        source: event.source,
      })
      continue
    }

    const isRefresh = event.kind === 'refresh'
    const transitionElement = event.triggerElement
    if (!event.eventId.trim()) throw new RangeError(event.kind + '.eventId must not be empty')
    if (lifecycleEventIds.has(event.eventId)) throw new RangeError('duplicate lifecycle eventId: ' + event.eventId)
    lifecycleEventIds.add(event.eventId)
    validSlot(event.triggerSlot, event.kind + '.triggerSlot')
    const victim = instances.get(event.victimInstanceId)
    if (!victim) throw new RangeError(event.kind + ' victim has no explicit apply: ' + event.victimInstanceId)
    if (terminated.has(victim.instanceId)) throw new RangeError('victim is terminated more than once: ' + victim.instanceId)
    if (getBaseElement(victim.element) === 'wind' || getBaseElement(transitionElement) === 'wind') {
      throw new RangeError('wind overlay is not an ordinary Disorder overwrite')
    }
    if (!isRefresh && victim.element === transitionElement) {
      throw new RangeError('same-element refresh is not an ordinary Disorder overwrite')
    }
    if (isRefresh && getBaseElement(victim.element) !== getBaseElement(transitionElement)) {
      throw new RangeError('refresh must name the same base element as its victim')
    }
    if (at < victim.appliedAt) throw new RangeError(event.kind + ' must not precede victim apply')
    if (at >= victim.naturalEnd) throw new RangeError(event.kind + ' of a naturally ended victim is not Disorder')

    if (isRefresh) victim.refreshedAt = at
    else victim.overwrittenAt = at
    terminated.add(victim.instanceId)
    if (!isRefresh) disorders.push({
      eventId: event.eventId,
      victimInstanceId: victim.instanceId,
      element: victim.element,
      applierSlot: victim.applierSlot,
      appliedAt: victim.appliedAt,
      fullDuration: victim.fullDuration,
      overwrittenAt: at,
      triggerElement: transitionElement,
      triggerSlot: event.triggerSlot,
      remainingTime: victim.naturalEnd - at,
      source: event.source,
      applySource: victim.source,
    })
  }

  const completed: ExplicitAnomalyLifetime[] = [...instances.values()].map(instance => {
    const overwrittenAt = instance.overwrittenAt
    const refreshedAt = instance.refreshedAt
    const candidates = [
      instance.naturalEnd,
      overwrittenAt ?? Number.POSITIVE_INFINITY,
      refreshedAt ?? Number.POSITIVE_INFINITY,
      battleEnd ?? Number.POSITIVE_INFINITY,
    ]
    const rawEnd = Math.min(...candidates)
    const endedAt = Math.max(instance.appliedAt, rawEnd)
    const endReason: ExplicitAnomalyLifetime['endReason'] = overwrittenAt === endedAt
      ? 'overwrite'
      : refreshedAt === endedAt
        ? 'refresh'
        : battleEnd === endedAt && battleEnd < instance.naturalEnd
          ? 'battle-end'
          : 'natural-end'
    return { ...instance, endedAt, endReason }
  })
  return { instances: completed, disorders }
}
