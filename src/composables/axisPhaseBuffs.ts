import type { DamagePoolRow } from '@/composables/resourceCalc/helpers'
import type { StunAxis } from '@/types/resource'
import type { TeammateBuff } from '@/types/catalog'
import type { AxisMoveDurationOf } from '@/composables/axisSequenceComparison'
import { isTeammateBuffInteractive } from '@/utils/teammateBuffRows'

export type AxisBuffPhase = 'before' | 'inside' | 'after'
export type AxisPhaseBuffSelections = Record<AxisBuffPhase, string[]>

export const AXIS_BUFF_PHASES: readonly AxisBuffPhase[] = ['before', 'inside', 'after']

/**
 * 这些字段只改伤害结算，不改能量、喧响、动作次数、失衡/异常轨迹或窗口长度。
 * 分时段求值会把同一轨迹的三份伤害行按时段合并，所以结构型 Buff 不能进入该选择器。
 */
const DAMAGE_ONLY_BUFF_STATS = new Set([
  'atkFlat', 'atkPct', 'atkBasePct', 'hpFlat', 'hpPct', 'defFlat', 'defPct',
  'anomalyProficiency', 'anomalyProficiencyPct',
  'critRate', 'critDmg', 'dmgBonus', 'sheerDmgBonus', 'flatDamageBonus',
  'penRatio', 'penFlat', 'defIgnore', 'resIgnore', 'skillDmgBonus',
  'enemyDefReduction', 'enemyResReduction', 'enemyAllDmgTakenBonus', 'enemyStunDmgTakenBonus',
  'stunDmgMultiplierBonus', 'stunDmgMultiplierBonusAlways',
  'disorderDamageBonus', 'corruptionDamageBonus', 'corruptionCoefficient',
  'iceBreakDamage', 'iceBreakCritRate', 'iceBreakCritDmg', 'chaosDamageBonus',
  'sheerForceFlat', 'sheerForcePct',
])

export function isAxisPhaseBuffEligible(
  buff: Pick<TeammateBuff, 'singleSourced' | 'effects' | 'buffModifiers'>,
): boolean {
  return isTeammateBuffInteractive(buff)
    && (buff.buffModifiers?.length ?? 0) === 0
    && buff.effects.length > 0
    && buff.effects.every(effect => DAMAGE_ONLY_BUFF_STATS.has(effect.stat))
}

export function emptyAxisPhaseBuffSelections(): AxisPhaseBuffSelections {
  return { before: [], inside: [], after: [] }
}

export function normalizeAxisPhaseBuffSelections(
  value: Partial<AxisPhaseBuffSelections> | null | undefined,
  allowedIds?: readonly string[],
): AxisPhaseBuffSelections {
  const allowed = allowedIds ? new Set(allowedIds) : null
  const normalize = (ids: readonly string[] | undefined) => [...new Set((ids ?? [])
    .filter((id): id is string => typeof id === 'string' && id.length > 0 && (!allowed || allowed.has(id))))]
  return {
    before: normalize(value?.before),
    inside: normalize(value?.inside),
    after: normalize(value?.after),
  }
}

export function axisPhaseBuffSignature(
  selections: AxisPhaseBuffSelections,
  phase: AxisBuffPhase,
  candidateIds: readonly string[],
): string {
  const selected = new Set(selections[phase])
  return candidateIds.filter(id => selected.has(id)).sort().join('|')
}

function moveMatches(row: Pick<DamagePoolRow, 'moveId'>, moveId: string): boolean {
  if (!row.moveId) return false
  if (row.moveId === moveId) return true
  return (row.moveId === 'basic_attack' && moveId === 'basic')
    || (row.moveId === 'basic' && moveId === 'basic_attack')
}

function overlap(start: number, end: number, left: number, right: number): number {
  return Math.max(0, Math.min(end, right) - Math.max(start, left))
}

/**
 * 轴外行再按原始动作块的几何位置拆成轴前/轴后。引擎已经把越窗动作拆成 -in/-out，
 * 这里只分配“轴外”那一份，不重新判定失衡易伤。
 */
export function axisOutsidePhaseWeights(
  row: Pick<DamagePoolRow, 'slot' | 'moveId' | 'sourceTag'>,
  axis: StunAxis,
  windowSeconds: number,
  durationOf: AxisMoveDurationOf,
): { before: number; after: number } {
  let before = 0
  let after = 0
  for (const action of axis.actions) {
    if (action.slot !== row.slot || !moveMatches(row, action.moveId)) continue
    if ((row.sourceTag === 'gift') !== (action.sourceTag === 'gift')) continue
    const start = Number(action.startTime ?? 0)
    const seconds = Math.max(0, Number(action.count)) * Math.max(0, durationOf(action.moveId, action.slot, action.duration))
    const end = start + seconds
    before += overlap(start, end, -Infinity, 0)
    after += overlap(start, end, windowSeconds, Infinity)
  }
  const total = before + after
  // 后台 DoT、异常结算等没有可认领的手动块：它们不是轴前动作，归轴外后段。
  if (total <= 1e-12) return { before: 0, after: 1 }
  return { before: before / total, after: after / total }
}

function scaledRow(row: DamagePoolRow, ratio: number, id: string, note: string): DamagePoolRow {
  return {
    ...row,
    id,
    count: row.count * ratio,
    totalDamage: row.totalDamage * ratio,
    note: note ? `${row.note} · ${note}` : row.note,
  }
}

function assertSameStructure(base: readonly DamagePoolRow[], other: readonly DamagePoolRow[], phase: AxisBuffPhase): void {
  const byId = new Map(other.map(row => [row.id, row]))
  for (const row of base) {
    const candidate = byId.get(row.id)
    if (!candidate || Math.abs(candidate.count - row.count) > 1e-7
      || Math.abs((candidate.multiplier ?? 0) - (row.multiplier ?? 0)) > 1e-7) {
      throw new Error(`分时段 Buff 改变了伤害行结构（${phase} / ${row.id}）。请把会改变资源或动作轨迹的 Buff 留在主界面统一设置。`)
    }
  }
  if (base.length !== other.length) throw new Error(`分时段 Buff 改变了伤害行数量（${phase}），无法按同一轨迹合并。`)
}

/**
 * @fact ui:轴对比/分时段Buff 口径: 轴前/轴内/轴后分别勾选伤害类队友 Buff；相同选择只跑一次，不同选择在独立场景串行整队求值，轴内行取轴内场景，轴外行按动作几何拆前后；普通失衡易伤与 Always 易伤仍走原乘区。会改变资源/动作轨迹的 Buff 不进候选，合并前校验行 id/次数/倍率同构 | 据 用户@2026-11-29「给前面轴，轴内，轴后面加三个可选buff……扳机让轴外也有失衡易伤」·复核@2026-12-02 | 验 src/composables/__tests__/axisPhaseBuffs.test.ts | 锚 src/composables/axisPhaseBuffs.ts#mergeAxisPhaseDamageRows | 信 确认
 * ⟳复核: 若分时段开放到资源/结构 Buff，或引擎直接支持三段面板，重核同构合并限制与轨迹一致性判据 | 到期 2027-06-30
 * 三个场景必须是同一动作轨迹；逐行取对应时段的完整引擎伤害，不做伤害乘区近似。
 */
export function mergeAxisPhaseDamageRows(
  rowsByPhase: Record<AxisBuffPhase, readonly DamagePoolRow[]>,
  axis: StunAxis,
  windowSeconds: number,
  durationOf: AxisMoveDurationOf,
): DamagePoolRow[] {
  assertSameStructure(rowsByPhase.inside, rowsByPhase.before, 'before')
  assertSameStructure(rowsByPhase.inside, rowsByPhase.after, 'after')
  const maps = {
    before: new Map(rowsByPhase.before.map(row => [row.id, row])),
    inside: new Map(rowsByPhase.inside.map(row => [row.id, row])),
    after: new Map(rowsByPhase.after.map(row => [row.id, row])),
  }
  const merged: DamagePoolRow[] = []
  for (const base of rowsByPhase.inside) {
    if (base.id.endsWith('-out')) {
      const weights = axisOutsidePhaseWeights(base, axis, windowSeconds, durationOf)
      const split = weights.before > 1e-12 && weights.after > 1e-12
      if (weights.before > 1e-12) {
        merged.push(scaledRow(maps.before.get(base.id)!, weights.before,
          split ? `${base.id}-axis-before` : base.id, split ? '轴前 Buff' : ''))
      }
      if (weights.after > 1e-12) {
        merged.push(scaledRow(maps.after.get(base.id)!, weights.after,
          split ? `${base.id}-axis-after` : base.id, split ? '轴后 Buff' : ''))
      }
      continue
    }
    const phase: AxisBuffPhase = base.id.endsWith('-in') || (base.stunCoverage ?? 0) > 0 ? 'inside' : 'after'
    merged.push({ ...maps[phase].get(base.id)! })
  }
  return merged
}
