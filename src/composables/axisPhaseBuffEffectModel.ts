// @zc-candidate axis-buff-effect-model
/**
 * 轴对比逐 Buff effect 的纯草稿模型。候选模块：没有生产 caller，不写配置、面板或缓存。
 * 缺省 overrideResolvedValue 的语义是“沿用引擎 resolveEffectValue 的原解析值”，这里绝不试算公式。
 */
import type { BuffEffect, TeammateBuff } from '@/types/catalog'
import {
  AXIS_BUFF_PHASES,
  isAxisPhaseBuffEligible,
  type AxisBuffPhase,
  type AxisPhaseBuffSelections,
} from '@/composables/axisPhaseBuffs'
import { getStatMeta } from '@/utils/statMeta'

export type AxisPhaseBuffEffectBuff = Pick<
  TeammateBuff, 'id' | 'singleSourced' | 'effects' | 'buffModifiers'
>

export interface AxisPhaseBuffEffectChoice {
  buffId: string
  effectId: string
  /** 覆盖率前的最终解析值覆盖；undefined = 原解析值。 */
  overrideResolvedValue?: number
  /** UI 覆盖率，finite 数值规范化到 0..100；undefined = 继承原 Buff 覆盖率。 */
  coverage?: number
}

/**
 * 缺 phase / 整个 selections 缺省 = 该时段继承；显式 [] = 该时段没有任何已选 effect。
 * 这两者在草稿与签名里都不能合并成同一种“空”。
 */
export type AxisPhaseBuffEffectSelections = {
  [P in AxisBuffPhase]?: AxisPhaseBuffEffectChoice[]
}

export interface AxisPhaseBuffEffectCandidate {
  key: string
  buffId: string
  effectId: string
  stat: BuffEffect['stat']
  mode: BuffEffect['mode']
  target: BuffEffect['target']
  targetSkillType: BuffEffect['targetSkillType']
  label: string
  /** 静态通道标注；true 仍不承诺本次经 target/gate 后实际消费或产生非零伤害。 */
  hasSettlementConsumer: boolean
  /** 原 effect 完整保留 type/formula/stacks/target/mode，覆盖值只写 choice。 */
  effect: BuffEffect
}

/** 可序列化的二元组键，避免分隔符注入造成跨 Buff 碰撞。 */
export function axisPhaseBuffEffectKey(buffId: string, effectId: string): string {
  return JSON.stringify([buffId, effectId])
}

// 当前事实源：草案 §1.3 的 13 项，扣除通道提交 cab99fc8（def/res）与
// 5bbf734a（sheerForcePct/iceBreakCritRate）后的 9 项；实现证据由报告追踪。
// 后续仅在新的结算证据落地时更新此集合和测试，本纯模型不实现或迁移结算通道。
const AXIS_PHASE_BUFF_EFFECT_UNCONSUMED_STATS: ReadonlySet<string> = new Set([
  'atkBasePct',
  // debt: anomalyProficiencyPct 缺精确百分比通道, 百分比基底未定，同名 panel 键不进入 AP 结算。
  'anomalyProficiencyPct',
  'enemyAllDmgTakenBonus',
  'enemyStunDmgTakenBonus',
  // debt: corruptionDamageBonus 缺精确对象通道, 风蚀/侵蚀对象未绑定，通用异常增伤会污染非目标事件。
  'corruptionDamageBonus',
  // debt: corruptionCoefficient 缺单位与加乘区口径, 同名 panel 键不进入任何腐蚀/侵蚀系数计算。
  'corruptionCoefficient',
  // debt: iceBreakDamage 缺单位与增伤区口径, 不得当作 ANOMALY_SINGLE_HIT_MULTIPLIER.ice=500 基础倍率。
  'iceBreakDamage',
  'iceBreakCritDmg',
  // debt: chaosDamageBonus 缺游戏事件映射, 同名 panel 键无结算读点，不得默认等同紊乱或通用异常增伤。
  'chaosDamageBonus',
])

/** 当前静态消费通道查询，不是一次求值的审计结果；白名单资格不等于本次结算消费。 */
export function isAxisPhaseBuffEffectConsumed(stat: string): boolean {
  return !AXIS_PHASE_BUFF_EFFECT_UNCONSUMED_STATS.has(stat)
}

/**
 * 先保持“整条 Buff eligible”的现有候选集，再复用同一判定检查每个单 effect。
 * 因此混合资源/轨迹 Buff 仍整条排除，也不会在这里复制第二份 34 字段白名单。
 */
export function axisPhaseBuffEffectCandidates(
  buff: AxisPhaseBuffEffectBuff,
): AxisPhaseBuffEffectCandidate[] {
  if (!isAxisPhaseBuffEligible(buff)) return []
  return buff.effects.flatMap(effect => {
    if (!isAxisPhaseBuffEligible({ ...buff, effects: [effect] })) return []
    return [{
      key: axisPhaseBuffEffectKey(buff.id, effect.id),
      buffId: buff.id,
      effectId: effect.id,
      stat: effect.stat,
      mode: effect.mode,
      target: effect.target,
      targetSkillType: effect.targetSkillType,
      label: getStatMeta(effect.stat).label,
      hasSettlementConsumer: isAxisPhaseBuffEffectConsumed(effect.stat),
      effect,
    }]
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizeCoverage(value: number): number {
  return Math.max(0, Math.min(100, value))
}

function normalizeChoiceList(
  value: readonly unknown[],
  allowedKeys: ReadonlySet<string> | null,
): AxisPhaseBuffEffectChoice[] {
  const out: AxisPhaseBuffEffectChoice[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (!isRecord(raw) || typeof raw.buffId !== 'string' || !raw.buffId
      || typeof raw.effectId !== 'string' || !raw.effectId) continue
    const key = axisPhaseBuffEffectKey(raw.buffId, raw.effectId)
    if (seen.has(key) || (allowedKeys && !allowedKeys.has(key))) continue
    seen.add(key)
    const choice: AxisPhaseBuffEffectChoice = { buffId: raw.buffId, effectId: raw.effectId }
    if (typeof raw.overrideResolvedValue === 'number' && Number.isFinite(raw.overrideResolvedValue)) {
      choice.overrideResolvedValue = raw.overrideResolvedValue
    }
    if (typeof raw.coverage === 'number' && Number.isFinite(raw.coverage)) {
      choice.coverage = normalizeCoverage(raw.coverage)
    }
    out.push(choice)
  }
  return out
}

/** 不可信草稿逐 phase 规范化；非法条目丢弃，非 finite 值回到各自缺省继承。 */
export function normalizeAxisPhaseBuffEffectSelections(
  value: unknown,
  candidateKeys?: readonly string[],
): AxisPhaseBuffEffectSelections | undefined {
  if (!isRecord(value)) return undefined
  const allowed = candidateKeys ? new Set(candidateKeys) : null
  const out: AxisPhaseBuffEffectSelections = {}
  for (const phase of AXIS_BUFF_PHASES) {
    const choices = value[phase]
    if (Array.isArray(choices)) out[phase] = normalizeChoiceList(choices, allowed)
  }
  return out
}

/** 旧 string[] 草稿逐 Buff 展开为其全部 eligible effects；值与覆盖率均保持继承。 */
export function axisPhaseBuffEffectSelectionsFromLegacy(
  legacy: Partial<AxisPhaseBuffSelections> | null | undefined,
  buffs: readonly AxisPhaseBuffEffectBuff[],
): AxisPhaseBuffEffectSelections | undefined {
  if (!legacy) return undefined
  const candidatesByBuff = new Map<string, AxisPhaseBuffEffectCandidate[]>()
  for (const buff of buffs) {
    const candidates = axisPhaseBuffEffectCandidates(buff)
    if (candidates.length > 0) candidatesByBuff.set(buff.id, candidates)
  }
  const out: AxisPhaseBuffEffectSelections = {}
  for (const phase of AXIS_BUFF_PHASES) {
    const ids = legacy[phase]
    if (!Array.isArray(ids)) continue
    const seenBuffs = new Set<string>()
    const seenEffects = new Set<string>()
    const choices: AxisPhaseBuffEffectChoice[] = []
    for (const buffId of ids) {
      if (typeof buffId !== 'string' || seenBuffs.has(buffId)) continue
      seenBuffs.add(buffId)
      for (const candidate of candidatesByBuff.get(buffId) ?? []) {
        if (seenEffects.has(candidate.key)) continue
        seenEffects.add(candidate.key)
        choices.push({ buffId: candidate.buffId, effectId: candidate.effectId })
      }
    }
    out[phase] = choices
  }
  return out
}

/** 只改目标复合键的覆盖率前解析值覆盖；undefined 恢复原解析值，其它 effect 不变。 */
export function setAxisPhaseBuffEffectOverrideResolvedValue(
  choices: readonly AxisPhaseBuffEffectChoice[],
  buffId: string,
  effectId: string,
  value: number | undefined,
): AxisPhaseBuffEffectChoice[] {
  if (value !== undefined && !Number.isFinite(value)) {
    throw new RangeError('overrideResolvedValue 必须是 finite number 或 undefined')
  }
  return choices.map(choice => {
    if (choice.buffId !== buffId || choice.effectId !== effectId) return { ...choice }
    const next = { ...choice }
    if (value === undefined) delete next.overrideResolvedValue
    else next.overrideResolvedValue = value
    return next
  })
}

/** 只改目标复合键的 UI 覆盖率；undefined 恢复继承，finite 输入夹到 0..100。 */
export function setAxisPhaseBuffEffectCoverage(
  choices: readonly AxisPhaseBuffEffectChoice[],
  buffId: string,
  effectId: string,
  coverage: number | undefined,
): AxisPhaseBuffEffectChoice[] {
  if (coverage !== undefined && !Number.isFinite(coverage)) {
    throw new RangeError('coverage 必须是 finite number 或 undefined')
  }
  return choices.map(choice => {
    if (choice.buffId !== buffId || choice.effectId !== effectId) return { ...choice }
    const next = { ...choice }
    if (coverage === undefined) delete next.coverage
    else next.coverage = normalizeCoverage(coverage)
    return next
  })
}

/**
 * 与选择顺序无关的稳定签名。数组项完整编码复合键、覆盖值、覆盖率；
 * null 只表示该字段缺省继承，所以手调 0 与未覆盖不会混淆。
 */
export function axisPhaseBuffEffectSignature(
  selections: AxisPhaseBuffEffectSelections | null | undefined,
  phase: AxisBuffPhase,
  candidateKeys?: readonly string[],
): string {
  const raw = selections?.[phase]
  if (!Array.isArray(raw)) return JSON.stringify({ phase, inherited: true, choices: null })
  const allowed = candidateKeys ? new Set(candidateKeys) : null
  const choices = normalizeChoiceList(raw, allowed)
    .map(choice => ({
      key: axisPhaseBuffEffectKey(choice.buffId, choice.effectId),
      overrideResolvedValue: choice.overrideResolvedValue ?? null,
      coverage: choice.coverage ?? null,
    }))
    .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  return JSON.stringify({ phase, inherited: false, choices })
}
