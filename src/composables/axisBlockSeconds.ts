import { AXIS_BASIC_UNIT_SECONDS } from '@/core/stunAxis'
import { agentAxisBlockActionTime, agentCombos } from './agentMechanicView'

/** 每个预设块的单次时长；份额用尽不改变招式时长，次数另乘。 */
export function axisBlockSeconds(agentId: string, moveId: string, catalogSeconds: (id: string) => number, override?: number): number {
  if (override !== undefined && Number.isFinite(override) && override >= 0) return override
  if (moveId === 'basic') return AXIS_BASIC_UNIT_SECONDS
  const declared = agentAxisBlockActionTime(agentId, { moveId, catalogActionTimeOf: catalogSeconds })
  if (declared !== undefined) return declared
  const combo = agentCombos(agentId)?.[moveId]
  return combo ? combo.moves.reduce((sum, term) => sum + term.count * catalogSeconds(term.moveId), 0) : catalogSeconds(moveId)
}
