import { buildTriggerEventStream, type BattleTriggerEvent, type TriggerEventStream } from '@/core/triggerEventStream'
import { classifyLuciaSummonExecution } from '@/mechanics/timelines/luciaTriggerSemantics'

export interface ReplayTriggerHit {
  readonly seq: number
  readonly time_s: number
  readonly moveId?: string | null
  readonly skill_id?: number | null
  readonly damage_owner_id?: string | null
  readonly attack_tags?: string | null
}
export interface ReplayTriggerCast extends ReplayTriggerHit {
  readonly hitSeqs?: readonly number[]
}
export interface ReplayTriggerSource {
  readonly hits?: readonly ReplayTriggerHit[] | null
  readonly casts?: readonly ReplayTriggerCast[] | null
  readonly meta?: { readonly durationSeconds?: number }
}
export interface ObservedLuciaExecution {
  readonly id: string
  readonly kind: 'additionalAttack' | 'skillUpgrade'
  readonly moveId?: string
  readonly startMs: number
  readonly endMs: number
  readonly castTimeMs: number | null
  readonly hitSeqs: readonly number[]
  readonly hitTimesMs: readonly number[]
}
export interface ObservedReplayTriggers {
  readonly stream: TriggerEventStream
  readonly luciaExecutions: readonly ObservedLuciaExecution[]
}

const moveIdOf = (hit: ReplayTriggerHit): string | undefined => hit.moveId ?? (hit.skill_id == null ? undefined : String(hit.skill_id))
const tagsOf = (hit: ReplayTriggerHit): string[] => (hit.attack_tags ?? '').split('|').filter(Boolean)

/** Adapt observed raw rows without promoting a damage hit to a cast or contact interval. */
export function buildObservedReplayTriggers(source: ReplayTriggerSource, battleEndMs?: number): ObservedReplayTriggers {
  const endMs = battleEndMs ?? (source.meta?.durationSeconds === undefined ? NaN : source.meta.durationSeconds * 1000)
  if (!Number.isFinite(endMs) || endMs < 0) throw new RangeError('battleEndMs must be finite and non-negative')
  const hasHitLog = source.hits != null
  const hits = [...(source.hits ?? [])].sort((a, b) => a.time_s - b.time_s || a.seq - b.seq)
  const seqs = new Set<number>()
  for (const hit of hits) {
    if (!Number.isInteger(hit.seq) || hit.seq < 0 || seqs.has(hit.seq)) throw new RangeError('hit seq must be a unique non-negative integer')
    if (!Number.isFinite(hit.time_s)) throw new RangeError('hit time_s must be finite')
    seqs.add(hit.seq)
  }

  const closedGroups: ReplayTriggerHit[][] = []
  let current: ReplayTriggerHit[] = []
  for (const hit of hits) {
    if (String(hit.damage_owner_id ?? '') !== '1451') continue
    const tags = tagsOf(hit)
    if (!tags.includes('ExSummonHit')) continue
    current.push(hit)
    if (tags.includes('ExSummonLastHit')) {
      closedGroups.push(current)
      current = []
    }
  }
  const kindOf = (group: readonly ReplayTriggerHit[]) => classifyLuciaSummonExecution({
    moveIds: group.map(moveIdOf),
    attackTags: [...new Set(group.flatMap(tagsOf))],
  })
  const unclosedTrigger = current.length > 0 && kindOf(current) !== null

  const events: BattleTriggerEvent[] = []
  const luciaExecutions: ObservedLuciaExecution[] = []
  const triggerBySeq = new Map<number, { kind: 'additionalAttack' | 'skillUpgrade'; executionId: string }>()
  closedGroups.forEach((group, groupIndex) => {
    const kind = kindOf(group)
    if (!kind) return
    const first = group[0]
    const last = group[group.length - 1]
    const executionId = 'lucia:' + groupIndex + ':' + first.seq
    const groupSeqs = new Set(group.map(hit => hit.seq))
    const linkedCasts = (source.casts ?? []).filter(cast => cast.hitSeqs?.some(seq => groupSeqs.has(seq)))
    if (linkedCasts.length > 1) throw new RangeError('ambiguous casts linked to one Lucia execution')
    const cast = linkedCasts[0]
    if (cast && cast.damage_owner_id != null && String(cast.damage_owner_id) !== '1451') throw new RangeError('linked Lucia cast has a different owner')
    const castKind = cast ? classifyLuciaSummonExecution({ moveIds: [moveIdOf(cast)], attackTags: tagsOf(cast) }) : null
    if (castKind && castKind !== kind) throw new RangeError('linked Lucia cast/hit semantics differ')
    const castTimeMs = cast ? cast.time_s * 1000 : null
    const startMs = first.time_s * 1000
    if (castTimeMs !== null && (!Number.isFinite(castTimeMs) || castTimeMs > startMs)) throw new RangeError('linked cast must not follow the first hit')
    const ids = [...new Set(group.map(moveIdOf).filter((id): id is string => id !== undefined))]
    const execution: ObservedLuciaExecution = {
      id: executionId, kind, moveId: ids.length === 1 ? ids[0] : undefined,
      startMs, endMs: last.time_s * 1000, castTimeMs,
      hitSeqs: group.map(hit => hit.seq), hitTimesMs: group.map(hit => hit.time_s * 1000),
    }
    luciaExecutions.push(execution)
    for (const hit of group) triggerBySeq.set(hit.seq, { kind, executionId })
    if (castTimeMs !== null) events.push({
      owner: '1451', kind, moveId: execution.moveId, timeMs: castTimeMs,
      source: 'replay.observed', phase: 'cast', executionId,
    })
  })

  for (const hit of hits) {
    const owner = String(hit.damage_owner_id ?? '')
    const moveId = moveIdOf(hit)
    const trigger = triggerBySeq.get(hit.seq)
    const kind = trigger?.kind ?? (owner === '1391' && moveId === '1391010' ? 'jufufuSpinHit' : 'actionHit')
    events.push({
      owner, kind, moveId, timeMs: hit.time_s * 1000, source: 'replay.observed',
      phase: 'hit', executionId: trigger?.executionId, hitSeq: hit.seq,
    })
  }
  events.sort((a, b) => a.timeMs - b.timeMs
    || Number(a.phase !== 'cast') - Number(b.phase !== 'cast')
    || (a.hitSeq ?? -1) - (b.hitSeq ?? -1))

  const castsComplete = hasHitLog && !unclosedTrigger && luciaExecutions.every(execution => execution.castTimeMs !== null)
  const limitations: string[] = []
  if (!hasHitLog) limitations.push('replay hit log missing')
  if (!castsComplete) limitations.push('Lucia trigger cast times unavailable; hit ticks are not casts')
  if (unclosedTrigger) limitations.push('unclosed Lucia trigger execution: ExSummonLastHit missing')
  limitations.push('replay contact intervals unavailable; spin gaps are no-hit gaps only')
  const stream = buildTriggerEventStream({
    battleStartMs: 0, battleEndMs: endMs, complete: false,
    coverage: { casts: castsComplete, hits: hasHitLog, contacts: false },
    events, windowEvents: [], intervals: [], gaps: [], limitations,
  })
  return { stream, luciaExecutions }
}
