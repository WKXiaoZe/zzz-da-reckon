// @zc-candidate damage-bonus-condition-adapter-2026-12-09
import type { PanelValues, SkillDamageTarget } from '@/types/catalog'
import { resolveStatElement } from '@/data/anomalyElement'
import { SKILL_DMG_TARGETS } from '@/data/skillDamageTargets'
import { DAMAGE_ELEMENTS } from '@/utils/damageElements'
import { elementStatKey } from '@/utils/elementStatKeys'
import { getPanelStat } from '@/utils/panelStat'

/** 本次伤害已经确定的属性；条件引用了某一维时，该维必须存在。 */
export type DamageHitAttributes = Readonly<{
  element?: string
  skillDamageTarget?: SkillDamageTarget
  moveId?: string
}>

/** 维度间 AND、维度内 OR；未声明的维度通配。 */
export type DamageCondition = Readonly<{
  elements?: readonly string[]
  skillDamageTargets?: readonly SkillDamageTarget[]
  moveIds?: readonly string[]
}>

export class DamageConditionAttributeError extends Error {
  override readonly name = 'DamageConditionAttributeError'

  constructor(readonly dimension: 'element' | 'skillDamageTarget' | 'moveId') {
    super(`Damage condition requires hit.${dimension}; refusing to evaluate a partial hit`)
  }
}

function requireHitAttribute(
  condition: DamageCondition,
  hit: DamageHitAttributes,
  dimension: 'element' | 'skillDamageTarget' | 'moveId',
  conditionKey: 'elements' | 'skillDamageTargets' | 'moveIds',
): void {
  if (condition[conditionKey] !== undefined && hit[dimension] === undefined) {
    throw new DamageConditionAttributeError(dimension)
  }
}

/**
 * 元素按“元素 → 数值”口径比较：烈霜按冰、玄墨/极性强击按基础元素。
 * 先校验全部已声明维度，再做 AND，避免前一个维度不匹配把缺属性错误短路掉。
 */
export function matchesDamageCondition(condition: DamageCondition, hit: DamageHitAttributes): boolean {
  requireHitAttribute(condition, hit, 'element', 'elements')
  requireHitAttribute(condition, hit, 'skillDamageTarget', 'skillDamageTargets')
  requireHitAttribute(condition, hit, 'moveId', 'moveIds')

  const elementMatches = condition.elements === undefined
    || (hit.element !== undefined && condition.elements.some(element =>
      resolveStatElement(element) === resolveStatElement(hit.element)))
  const skillMatches = condition.skillDamageTargets === undefined
    || (hit.skillDamageTarget !== undefined && condition.skillDamageTargets.includes(hit.skillDamageTarget))
  const moveMatches = condition.moveIds === undefined
    || (hit.moveId !== undefined && condition.moveIds.includes(hit.moveId))
  return elementMatches && skillMatches && moveMatches
}

/** 普通增伤唯一求值入口；返回值单位为百分比点，不含 1+ 的乘区转换。 */
export interface DirectDmgBonusReader {
  sumDmgBonus(hit: DamageHitAttributes): number
}

/** 旧面板 8 个 canonical 基础键 + 当前执行行输入；adapter 内部展开 targeted 后缀。 */
export type LegacyDirectDmgBonusSource = Readonly<{
  panel: PanelValues
  execution?: Readonly<{
    moveId?: string
    dmgBonus?: number
  }>
}>

function panelValue(panel: PanelValues, stat: string): number {
  return getPanelStat(panel, stat) ?? 0
}

/** 与旧 getTargetedStat 相同：base + 当前招式后缀；all/未识别具体后缀只取 base。 */
function readLegacyTargetedStat(panel: PanelValues, stat: string, hit: DamageHitAttributes): number {
  const base = panelValue(panel, stat)
  for (const target of SKILL_DMG_TARGETS) {
    if (target === 'all') continue
    if (matchesDamageCondition({ skillDamageTargets: [target] }, hit)) {
      return base + panelValue(panel, `${stat}__${target}`)
    }
  }
  return base
}

/** 命中元素最多一个；直接返回该组 base + suffix，避免重排旧公式的浮点加法。 */
function readLegacyElementDmg(panel: PanelValues, hit: DamageHitAttributes): number {
  for (const element of DAMAGE_ELEMENTS) {
    if (!matchesDamageCondition({ elements: [element] }, hit)) continue
    const stat = elementStatKey('dmg', element)
    return stat ? readLegacyTargetedStat(panel, stat, hit) : 0
  }
  return 0
}

/**
 * Phase 1 legacy adapter：只读 dmgBonus、六元素 Dmg、skillDmgBonus 及执行行 dmgBonus。
 * 不读取其他乘区，也不写回 panel；生产 consumer 尚未接入。
 */
export function createLegacyDirectDmgBonusReader(source: LegacyDirectDmgBonusSource): DirectDmgBonusReader {
  return {
    sumDmgBonus(hit: DamageHitAttributes): number {
      const elementDmg = readLegacyElementDmg(source.panel, hit)
      const dmgBonus = readLegacyTargetedStat(source.panel, 'dmgBonus', hit)
      const skillDmgBonus = readLegacyTargetedStat(source.panel, 'skillDmgBonus', hit)
      const execution = source.execution
      const executionDmgBonus = execution && matchesDamageCondition(
        execution.moveId === undefined ? {} : { moveIds: [execution.moveId] },
        hit,
      ) ? execution.dmgBonus ?? 0 : 0
      return elementDmg + dmgBonus + skillDmgBonus + executionDmgBonus
    },
  }
}
