/**
 * 复刻中无法映射到计算器招式的独立事件注册表。
 * 只匹配结构化字段；展示名、attacker 文本与邻接招式名都不是事件身份。
 */
export interface ReplayUnmappedEventDefinition {
  eventId: string
  battleId: string
  agentId: string
  hitSplit: number
  addedDamage: number
  modifierKey: string
  rowCallBasis: 'logRow'
}

export interface ReplayUnmappedEventEvidence {
  battleId: string
  agentId: string | null
  moveId: string | null
  rawSkillId: string | null
  hitSplit: number | null
  addedDamage: number | null
  otherModifiers: string | null
}

export const REPLAY_UNMAPPED_EVENTS: readonly ReplayUnmappedEventDefinition[] = [{
  eventId: 'ye_unmapped_added_attack',
  battleId: 'B43',
  agentId: '1431',
  hitSplit: 0,
  addedDamage: 6390.7998,
  modifierKey: 'AddedAttackDelta',
  rowCallBasis: 'logRow',
}]

export function matchReplayUnmappedEvent(
  evidence: ReplayUnmappedEventEvidence,
): ReplayUnmappedEventDefinition | null {
  return REPLAY_UNMAPPED_EVENTS.find(definition => {
    const modifier = definition.modifierKey + '=' + definition.addedDamage.toFixed(4)
    return evidence.battleId === definition.battleId
      && evidence.agentId === definition.agentId
      && evidence.moveId === null && evidence.rawSkillId === null
      && evidence.hitSplit === definition.hitSplit
      && evidence.addedDamage === definition.addedDamage
      && (evidence.otherModifiers ?? '').includes(modifier)
  }) ?? null
}

export function replayUnmappedEventRowCalls(
  definition: ReplayUnmappedEventDefinition,
): number {
  return definition.rowCallBasis === 'logRow' ? 1 : 0
}

export function formatReplayUnmappedEventSource(
  definition: ReplayUnmappedEventDefinition,
  adjacency: string,
): string {
  return ';' + definition.modifierKey + '=' + definition.addedDamage.toFixed(4)
    + ';hit_split=' + definition.hitSplit + ';adjacent=' + adjacency
}
