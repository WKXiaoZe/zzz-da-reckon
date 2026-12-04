import type {
  CalculatorConfigPackage,
  CalculatorReplayPackage,
  ReplayHitRecord,
  ReplayProvenanceSource,
} from '@/composables/runReplayAdapter'
import {
  buildMoveReleaseLedger,
  type MoveReleaseResource,
  type ObservedMoveRelease,
} from '@/composables/resourceCalc/moveReleaseLedger'
import {
  formatReplayUnmappedEventSource,
  matchReplayUnmappedEvent,
  replayUnmappedEventRowCalls,
  type ReplayUnmappedEventDefinition,
} from '@/data/replayUnmappedEvents'
import type {
  MoveReleaseConfigEvidence,
  MoveReleaseDamageRow,
  MoveReleaseLedger,
  MoveReleaseScalarEvidence,
} from '@/types/resource'

export const REPLAY_MOVE_RELEASE_FIXED_HEAD = '5650b771fa4bc9b7c3c20d7c1487f258d2a4bee4'

export type ReplayMoveReleaseConfig = CalculatorConfigPackage & {
  replayDiagnostics?: {
    teamOrder?: { value?: string[]; source?: string; note?: string }
  }
  mechanicSettings?: Record<string, number>
}

export interface ReplayMoveReleaseHit extends ReplayHitRecord {
  readonly damage_final?: number | null
  readonly damage?: number | null
  readonly damage_owner_kind?: string | null
  readonly hit_split?: number | null
  readonly added_damage?: number | null
  readonly other_modifiers?: string | null
}

export interface ReplayOwnerEvidenceProvenance {
  readonly packSource: string
  readonly rawSource: string
  readonly matchedRows: number
  readonly identityFields: readonly string[]
}

export type ReplayMoveReleasePackage = Omit<CalculatorReplayPackage, 'hits' | 'summary' | 'meta'> & {
  hits?: readonly ReplayMoveReleaseHit[] | null
  ownerEvidence?: ReplayOwnerEvidenceProvenance
  summary?: (Readonly<Record<string, unknown>> & {
    readonly actionCounts?: Readonly<Record<string, number | null>> | null
  }) | null
  meta?: CalculatorReplayPackage['meta'] & { readonly battle?: string | null }
  interactions?: {
    readonly battle?: string | null
    readonly teamOrder?: readonly {
      order?: number | null
      member?: string | null
      agentId?: string | number | null
      source?: string | null
    }[] | null
  } | null
}

export interface BuildReplayMoveReleaseLedgerInput {
  battleId: string
  config: ReplayMoveReleaseConfig
  replay: ReplayMoveReleasePackage
  resource: MoveReleaseResource
  damageRows: readonly MoveReleaseDamageRow[]
  /** 缺省使用 brief 的固定起点，绝不读取会持续前进的共享 HEAD。 */
  head?: string
  nonDamageReasons?: Readonly<Record<string, string>>
}

export interface ReplayMoveReleaseLedgerPair {
  predicted: MoveReleaseLedger
  observed: MoveReleaseLedger
  observedReleases: ObservedMoveRelease[]
  configEvidence: MoveReleaseConfigEvidence
}

interface HitGroup {
  agentId: string | null
  moveId: string | null
  rawSkillId: string | null
  eventId: string | null
  unmappedEvent: ReplayUnmappedEventDefinition | null
  source: string
  adjacentSamples: Record<string, number[]>
  damage: number | null
  rowCalls: number
  hitRows: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null
  const result = Number(value)
  return Number.isFinite(result) ? result : null
}

function idOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const result = String(value)
  return result.length > 0 && result !== 'unknown' ? result : null
}

function moveOfHit(hit: ReplayMoveReleaseHit): { moveId: string | null; rawSkillId: string | null } {
  return {
    moveId: idOrNull(hit.calculatorMoveId ?? hit.moveId ?? hit.skill_id),
    rawSkillId: idOrNull(hit.skill_id) ?? idOrNull(hit.moveId),
  }
}

const OWNER_IDENTITY_FIELDS = ['time_s', 'skill_id', 'damage_final', 'attacker', 'hit_split'] as const

/**
 * 仅当 pack/raw 每行稳定身份完全一致时补 owner_kind；attacker 只参与对行，不参与角色归属。
 * 任一长度/字段不一致都 fail loud，禁止把不同快照的 owner 标签拼到同一批伤害上。
 */
export function enrichReplayOwnerEvidence(
  replay: ReplayMoveReleasePackage,
  rawHits: readonly ReplayMoveReleaseHit[],
  sources: Pick<ReplayOwnerEvidenceProvenance, 'packSource' | 'rawSource'>,
): ReplayMoveReleasePackage {
  const packHits = replay.hits ?? []
  if (packHits.length !== rawHits.length) {
    throw new Error('Replay owner evidence length mismatch: pack=' + packHits.length + ' raw=' + rawHits.length)
  }
  const hits = packHits.map((hit, index) => {
    const raw = rawHits[index]!
    for (const field of OWNER_IDENTITY_FIELDS) {
      if (!Object.is(hit[field], raw[field])) {
        throw new Error('Replay owner evidence identity mismatch at row ' + index + ' field=' + field
          + ' pack=' + JSON.stringify(hit[field]) + ' raw=' + JSON.stringify(raw[field]))
      }
    }
    return { ...hit, damage_owner_kind: raw.damage_owner_kind ?? null }
  })
  return {
    ...replay,
    hits,
    ownerEvidence: {
      ...sources,
      matchedRows: packHits.length,
      identityFields: [...OWNER_IDENTITY_FIELDS],
    },
  }
}

function sortedTeam(config: ReplayMoveReleaseConfig) {
  return [...config.CharacterConfig].sort((a, b) => a.slot - b.slot || a.agentId.localeCompare(b.agentId))
}

function provenanceForPlainValue(
  configPath: string,
  replay: ReplayMoveReleasePackage,
): ReplayProvenanceSource | 'config-unwrapped' {
  const replayPath = configPath.replace(/^EnemyConfig./, 'enemy.')
  for (const source of ['derived', 'modeled'] as const) {
    if (replay.meta?.provenance?.[source]?.includes(replayPath)) return source
  }
  return 'config-unwrapped'
}

function resistanceEvidence(
  raw: unknown,
  path: string,
  replay: ReplayMoveReleasePackage,
): MoveReleaseScalarEvidence<number> {
  const wrapped = isRecord(raw) && 'value' in raw
  const value = numberOrNull(wrapped ? raw.value : raw)
  const provenance = wrapped && typeof raw.source === 'string'
    ? raw.source
    : wrapped ? 'unknown' : provenanceForPlainValue(path, replay)
  const details = [path + '|provenance=' + provenance]
  if (wrapped && typeof raw.assumption === 'string') details.push('assumption=' + raw.assumption)
  if (wrapped && typeof raw.note === 'string') details.push('note=' + raw.note)
  if (wrapped && (typeof raw.affectedRows === 'number' || raw.affectedRows === null)) {
    details.push('affectedRows=' + String(raw.affectedRows))
  }
  return {
    status: value === null ? 'unknown' : 'known',
    value,
    source: details.join('|'),
  }
}

export function adaptReplayMoveReleaseConfigEvidence(
  input: Pick<BuildReplayMoveReleaseLedgerInput, 'battleId' | 'config' | 'replay' | 'head'>,
): MoveReleaseConfigEvidence {
  const team = sortedTeam(input.config)
  const interactions = input.replay.interactions?.teamOrder ?? []
  const diagnostic = input.config.replayDiagnostics?.teamOrder
  const teamOrder = team.map(row => row.agentId)
  const diagnosticMatches = diagnostic?.value?.join(',') === teamOrder.join(',')
  const teamSource = diagnostic?.source && diagnosticMatches
    ? 'config.replayDiagnostics.teamOrder|' + diagnostic.source + (diagnostic.note ? '|' + diagnostic.note : '')
    : interactions.length > 0
      ? 'replay.interactions.teamOrder|provenance=' + interactions.map(row => row.source ?? 'unknown').join(',')
      : 'config.CharacterConfig|provenance=config-unwrapped'
  const resistances: MoveReleaseConfigEvidence['resistances'] = {}
  for (const table of ['damageResistances', 'stunResistances', 'anomalyResistances'] as const) {
    const values = input.config.EnemyConfig[table]
    if (!isRecord(values)) continue
    for (const element of Object.keys(values).sort()) {
      const prefix = table === 'damageResistances' ? 'damage' : table === 'stunResistances' ? 'stun' : 'anomaly'
      resistances[prefix + '.' + element] = resistanceEvidence(
        (values as Record<string, unknown>)[element],
        'EnemyConfig.' + table + '.' + element,
        input.replay,
      )
    }
  }
  const hits = input.replay.hits ?? []
  const agentIds = new Set(teamOrder)
  const ownerAvailable = hits.some(hit => agentIds.has(String(hit.damage_owner_id ?? '')))
  const sources: Record<string, string> = {
    battleId: input.replay.interactions?.battle ?? input.replay.meta?.battle ?? input.battleId,
    head: 'brief fixed task start; shared workspace HEAD is deliberately not read',
    replay: input.battleId + '.calculator-replay.json|' + String(input.replay.format ?? 'unknown-format'),
    teamOrder: teamSource,
    actionCounts: input.battleId + '.summary.actionCounts|only explicit release evidence enters observed.counts.final',
    predicted: 'useResourceCalc.moveReleaseLedger + adjustedResourceResult + production damagePoolRows',
    ownerAttribution: (ownerAvailable
      ? input.battleId + '.hits.damage_owner_id|known owner only; empty/other owner remains unknown'
      : input.battleId + '.hits.attacker|raw-attacker fallback solely because all damage_owner_id are empty')
      + '; damage_owner_kind=enemy always remains agent=null',
  }
  if (input.replay.ownerEvidence) {
    const evidence = input.replay.ownerEvidence
    sources.ownerEvidence = 'identity=[' + evidence.identityFields.join(',') + ']; matchedRows=' + evidence.matchedRows
      + '; pack=' + evidence.packSource + '; raw=' + evidence.rawSource
  }
  if (input.config.EnemyConfig.anomalyBase) {
    const base = input.config.EnemyConfig.anomalyBase
    sources.anomalyBase = 'state=' + String(base.state ?? 'unknown') + '|source=' + String(base.source ?? 'unknown')
      + (base.reason ? '|reason=' + base.reason : '')
  }
  return {
    battleId: input.battleId,
    head: input.head ?? REPLAY_MOVE_RELEASE_FIXED_HEAD,
    teamOrder: { status: 'known', value: teamOrder, source: teamSource },
    cinemas: team.map(row => ({
      slot: row.slot,
      agentId: row.agentId,
      level: {
        status: Number.isFinite(row.cinemaLevel) ? 'known' : 'unknown',
        value: Number.isFinite(row.cinemaLevel) ? row.cinemaLevel : null,
        source: 'config.CharacterConfig[slot=' + row.slot + '].cinemaLevel',
      },
    })),
    resistances,
    sources,
  }
}

/** summary.actionCounts 的 owner 段经 interactions.teamOrder 显式映射；不按招式名或 moveId 前缀猜角色。 */
export function adaptReplayObservedMoveReleases(
  input: Pick<BuildReplayMoveReleaseLedgerInput, 'battleId' | 'config' | 'replay'>,
): ObservedMoveRelease[] {
  const team = sortedTeam(input.config)
  const slotByAgent = new Map(team.map(row => [row.agentId, row.slot]))
  const agentIds = new Set(team.map(row => row.agentId))
  const agentByMember = new Map<string, string>()
  for (const row of input.replay.interactions?.teamOrder ?? []) {
    const agentId = idOrNull(row.agentId)
    if (row.member && agentId && agentIds.has(agentId)) agentByMember.set(row.member, agentId)
  }
  const agentForMember = (member: string): string | null => {
    if (agentIds.has(member)) return member
    return agentByMember.get(member) ?? null
  }
  const hits = input.replay.hits ?? []
  // 只有整场没有任何已知 owner 时才允许既有 raw-attacker 回退；否则空 owner 必须留在 unknown。
  const ownerAvailable = hits.some(hit => agentIds.has(String(hit.damage_owner_id ?? '')))
  const hitSource = ownerAvailable
    ? input.battleId + '.hits[damage_owner_id]'
    : input.battleId + '.hits[raw-attacker:owner-all-empty]'
  const groups = new Map<string, HitGroup>()
  let previousResolvedMoveId: string | null = null
  for (const hit of hits) {
    const ownerId = idOrNull(hit.damage_owner_id)
    const enemyOwned = hit.damage_owner_kind === 'enemy'
    const agentId = enemyOwned ? null : ownerAvailable
      ? ownerId && agentIds.has(ownerId) ? ownerId : null
      : agentForMember(String(hit.attacker ?? ''))
    const groupSource = enemyOwned ? input.battleId + '.hits[damage_owner_kind=enemy]' : hitSource
    const identity = moveOfHit(hit)
    const unmappedEvent = matchReplayUnmappedEvent({
      battleId: input.battleId,
      agentId,
      moveId: identity.moveId,
      rawSkillId: identity.rawSkillId,
      hitSplit: numberOrNull(hit.hit_split),
      addedDamage: numberOrNull(hit.added_damage),
      otherModifiers: hit.other_modifiers ?? null,
    })
    const eventId: string | null = unmappedEvent?.eventId ?? null
    const adjacentMoveId = eventId ? previousResolvedMoveId : null
    const key = JSON.stringify([agentId, identity.moveId, eventId, enemyOwned ? 'enemy' : 'agent'])
    const group: HitGroup = groups.get(key) ?? {
      agentId,
      moveId: identity.moveId,
      rawSkillId: identity.rawSkillId,
      eventId,
      unmappedEvent,
      source: groupSource,
      adjacentSamples: {} as Record<string, number[]>,
      damage: 0,
      rowCalls: 0,
      hitRows: 0,
    }
    if (adjacentMoveId) {
      const samples: number[] = group.adjacentSamples[adjacentMoveId] ?? []
      const time = numberOrNull(hit.time_s)
      if (time !== null && samples.length < 3) samples.push(time)
      group.adjacentSamples[adjacentMoveId] = samples
    }
    if (identity.moveId !== null) previousResolvedMoveId = identity.moveId
    const damage = numberOrNull(hit.damage_final ?? hit.damage)
    if (damage === null || group.damage === null) group.damage = null
    else group.damage += damage
    // 注册事件的 hit_split=0 是原始字段，不把真实日志行消成 0 次 rowCall。
    group.rowCalls += group.unmappedEvent
      ? replayUnmappedEventRowCalls(group.unmappedEvent) : numberOrNull(hit.hit_split) ?? 1
    group.hitRows += 1
    groups.set(key, group)
  }
  const actionInstances = input.replay.axis?.actionInstances ?? []
  const actionCounts = Object.entries(input.replay.summary?.actionCounts ?? {}).map(([key, count]) => {
    const parts = key.split('|')
    const rawMoveId = parts.pop() ?? ''
    const member = parts.shift() ?? ''
    const category = parts.join('|')
    const moveId = idOrNull(rawMoveId)
    const agentId = agentForMember(member)
    const instanceIds = actionInstances.filter(candidate => {
      if (!agentId || idOrNull(candidate.castMoveId ?? candidate.moveId) !== moveId) return false
      const candidateCategory = idOrNull(candidate.category)
      if (candidateCategory && category && candidateCategory !== category) return false
      const explicitAgentId = idOrNull(candidate.agentId)
      const candidateAgentId = explicitAgentId ?? agentForMember(String(candidate.owner ?? ''))
      return candidateAgentId === agentId
    }).map(candidate => idOrNull(candidate.instanceId)).filter((value): value is string => value !== null)
    return { key, member, category, moveId, agentId, releaseCount: numberOrNull(count), instanceIds }
  }).sort((a, b) => {
    const slotA = a.agentId ? slotByAgent.get(a.agentId) ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER
    const slotB = b.agentId ? slotByAgent.get(b.agentId) ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER
    return slotA - slotB || (a.moveId ?? '').localeCompare(b.moveId ?? '')
      || a.category.localeCompare(b.category) || a.key.localeCompare(b.key)
  })
  const consumedGroups = new Set<string>()
  const releases: ObservedMoveRelease[] = actionCounts.map(action => {
    const groupKey = action.moveId === null ? null : JSON.stringify([action.agentId, action.moveId, null, 'agent'])
    const group = groupKey === null ? undefined : groups.get(groupKey)
    if (groupKey !== null && group) consumedGroups.add(groupKey)
    return {
      slot: action.agentId ? slotByAgent.get(action.agentId) ?? null : null,
      agentId: action.agentId,
      moveId: action.moveId,
      rawSkillId: action.moveId,
      releaseId: 'observed:' + input.battleId + ':actionCounts:' + action.key,
      association: 'aggregate' as const,
      ...(action.instanceIds.length ? { instanceIds: action.instanceIds } : {}),
      count: group?.rowCalls ?? null,
      countUnit: group ? 'rowCall' : 'unknown',
      releaseCount: action.releaseCount,
      hitCount: group?.hitRows ?? null,
      damage: group?.damage ?? null,
      source: input.battleId + '.summary.actionCounts[' + action.key + ']' + (group ? ';' + group.source : ''),
    }
  })
  const remaining = [...groups.entries()].filter(([key]) => !consumedGroups.has(key))
    .sort(([a], [b]) => a.localeCompare(b))
  for (const [, group] of remaining) {
    const adjacency = Object.keys(group.adjacentSamples).sort().map(moveId =>
      moveId + '@' + group.adjacentSamples[moveId]!.join(',')).join('/')
    releases.push({
      slot: group.agentId ? slotByAgent.get(group.agentId) ?? null : null,
      agentId: group.agentId,
      moveId: group.moveId,
      rawSkillId: group.rawSkillId,
      ...(group.eventId ? { eventId: group.eventId } : {}),
      count: group.rowCalls,
      countUnit: 'rowCall',
      releaseCount: null,
      hitCount: group.hitRows,
      damage: group.damage,
      source: group.source + (group.unmappedEvent ? formatReplayUnmappedEventSource(group.unmappedEvent, adjacency) : ''),
      status: 'unknown',
    })
  }
  return releases
}

export function buildReplayMoveReleaseLedgers(input: BuildReplayMoveReleaseLedgerInput): ReplayMoveReleaseLedgerPair {
  const configEvidence = adaptReplayMoveReleaseConfigEvidence(input)
  const observedReleases = adaptReplayObservedMoveReleases(input)
  const common = {
    resource: input.resource,
    damageRows: input.damageRows,
    configEvidence,
    nonDamageReasons: input.nonDamageReasons,
  }
  const predicted = buildMoveReleaseLedger({ mode: 'predicted', ...common })
  const observed = buildMoveReleaseLedger({
    mode: 'observed',
    ...common,
    observedReleases,
  })
  return { predicted, observed, observedReleases, configEvidence }
}
