/** Stable Lucia execution semantics; names and damage size are deliberately not inputs. */
export const LUCIA_ADDITIONAL_ATTACK_MOVE_IDS = new Set(['1451007', '1451010', '1451015'])
export const LUCIA_SKILL_UPGRADE_MOVE_IDS = new Set(['1451006', '1451009', '1451014', '1451023'])
export const LUCIA_SKILL_UPGRADE_TAG = 'ExSummonUpgrade'

export function classifyLuciaSummonExecution(input: {
  readonly moveIds: readonly (string | null | undefined)[]
  readonly attackTags: readonly string[]
}): 'additionalAttack' | 'skillUpgrade' | null {
  const ids = new Set(input.moveIds.filter((id): id is string => typeof id === 'string' && id.length > 0))
  const additional = [...ids].some(id => LUCIA_ADDITIONAL_ATTACK_MOVE_IDS.has(id))
  const upgrade = input.attackTags.includes(LUCIA_SKILL_UPGRADE_TAG)
    || [...ids].some(id => LUCIA_SKILL_UPGRADE_MOVE_IDS.has(id))
  if (additional && upgrade) throw new RangeError('conflicting Lucia additionalAttack/skillUpgrade execution semantics')
  return additional ? 'additionalAttack' : upgrade ? 'skillUpgrade' : null
}
