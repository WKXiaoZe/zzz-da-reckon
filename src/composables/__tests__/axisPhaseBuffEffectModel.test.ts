// @zc-candidate axis-buff-effect-model
import { describe, expect, it } from 'vitest'
import type { BuffEffect } from '@/types/catalog'
import {
  axisPhaseBuffEffectCandidates,
  axisPhaseBuffEffectKey,
  axisPhaseBuffEffectSelectionsFromLegacy,
  axisPhaseBuffEffectSignature,
  isAxisPhaseBuffEffectConsumed,
  normalizeAxisPhaseBuffEffectSelections,
  setAxisPhaseBuffEffectCoverage,
  setAxisPhaseBuffEffectOverrideResolvedValue,
  type AxisPhaseBuffEffectBuff,
  type AxisPhaseBuffEffectChoice,
} from '@/composables/axisPhaseBuffEffectModel'

function fixedEffect(
  id: string,
  stat: string,
  target: BuffEffect['target'] = { kind: 'default' },
  mode: BuffEffect['mode'] = 'pct',
): BuffEffect {
  return { id, type: 'fixed', stat, mode, value: 12, target }
}

function buff(id: string, effects: BuffEffect[]): AxisPhaseBuffEffectBuff {
  return { id, effects, buffModifiers: [], singleSourced: false }
}

describe('轴对比逐 effect 纯模型候选', () => {
  it('复合键让同 effectId 跨 Buff 不碰撞，手调只改目标 Buff', () => {
    const a = axisPhaseBuffEffectCandidates(buff('buff-a', [fixedEffect('shared', 'dmgBonus')]))[0]!
    const b = axisPhaseBuffEffectCandidates(buff('buff-b', [fixedEffect('shared', 'dmgBonus')]))[0]!
    expect(a.key).not.toBe(b.key)
    expect(axisPhaseBuffEffectKey('buff-a', 'shared')).not.toBe(axisPhaseBuffEffectKey('buff-b', 'shared'))
    const choices = [a, b].map(c => ({ buffId: c.buffId, effectId: c.effectId }))
    const changed = setAxisPhaseBuffEffectOverrideResolvedValue(choices, 'buff-a', 'shared', 30)
    expect(changed).toEqual([
      { buffId: 'buff-a', effectId: 'shared', overrideResolvedValue: 30 },
      { buffId: 'buff-b', effectId: 'shared' },
    ])
    expect(axisPhaseBuffEffectSignature({ before: choices }, 'before'))
      .not.toBe(axisPhaseBuffEffectSignature({ before: changed }, 'before'))
  })

  it('同 stat 不同 target 是两个候选，并逐位保留 target/mode', () => {
    const basic = { ...fixedEffect('basic', 'skillDmgBonus', { kind: 'self' }, 'pct'), targetSkillType: 'basic' } as BuffEffect
    const special = { ...fixedEffect('special', 'skillDmgBonus', { kind: 'teammate' }, 'decimal'), targetSkillType: 'special' } as BuffEffect
    const candidates = axisPhaseBuffEffectCandidates(buff('jufufu', [basic, special]))
    expect(candidates).toHaveLength(2)
    expect(candidates.map(c => c.effectId)).toEqual(['basic', 'special'])
    expect(candidates[0]).toMatchObject({ stat: 'skillDmgBonus', target: { kind: 'self' }, mode: 'pct', targetSkillType: 'basic' })
    expect(candidates[1]).toMatchObject({ stat: 'skillDmgBonus', target: { kind: 'teammate' }, mode: 'decimal', targetSkillType: 'special' })
    expect(candidates[0]!.effect).toBe(basic)
    expect(candidates[1]!.effect).toBe(special)
  })

  it('白名单沿用整条 eligible 判定，混合资源 Buff 不借逐 effect 放开', () => {
    expect(axisPhaseBuffEffectCandidates(buff('mixed', [
      fixedEffect('damage', 'dmgBonus'), fixedEffect('energy', 'energyRegen'),
    ]))).toEqual([])
    expect(axisPhaseBuffEffectCandidates(buff('resource', [fixedEffect('energy', 'energyRegen')]))).toEqual([])
    expect(axisPhaseBuffEffectCandidates(buff('damage', [fixedEffect('damage', 'dmgBonus')]))).toHaveLength(1)
  })

  it('旧 string[] 草稿展开全部 eligible effects，空数组与缺省继承不合并', () => {
    const migrated = axisPhaseBuffEffectSelectionsFromLegacy({
      before: ['eligible', 'resource', 'eligible'],
      inside: [],
    }, [
      buff('eligible', [fixedEffect('one', 'atkPct'), fixedEffect('two', 'critDmg')]),
      buff('resource', [fixedEffect('energy', 'energyRegen')]),
    ])
    expect(migrated).toEqual({
      before: [
        { buffId: 'eligible', effectId: 'one' },
        { buffId: 'eligible', effectId: 'two' },
      ],
      inside: [],
    })
    expect(migrated).not.toHaveProperty('after')
    expect(axisPhaseBuffEffectSelectionsFromLegacy(undefined, [])).toBeUndefined()
  })

  it('手调覆盖率前值可恢复 undefined，formula 原 effect 不退化也不被试算', () => {
    const formula = {
      id: 'formula', type: 'formula', stat: 'dmgBonus', mode: 'pct',
      formula: { expression: 'source * 2' }, target: { kind: 'self' },
    } as BuffEffect
    const candidate = axisPhaseBuffEffectCandidates(buff('formula-buff', [formula]))[0]!
    const original: AxisPhaseBuffEffectChoice[] = [{ buffId: 'formula-buff', effectId: 'formula' }]
    const changed = setAxisPhaseBuffEffectOverrideResolvedValue(original, 'formula-buff', 'formula', 88)
    const restored = setAxisPhaseBuffEffectOverrideResolvedValue(changed, 'formula-buff', 'formula', undefined)
    expect(changed[0]!.overrideResolvedValue).toBe(88)
    expect(restored).toEqual(original)
    expect(original[0]).not.toHaveProperty('overrideResolvedValue')
    expect(candidate.effect).toBe(formula)
    expect(candidate.effect.type).toBe('formula')
    expect(candidate.effect).toMatchObject({ formula: { expression: 'source * 2' } })
    expect(() => setAxisPhaseBuffEffectOverrideResolvedValue(original, 'formula-buff', 'formula', Number.NaN)).toThrow(RangeError)
  })

  it('覆盖率有限值夹到 0..100，非 finite 回落继承且可恢复', () => {
    const normalized = normalizeAxisPhaseBuffEffectSelections({ before: [
      { buffId: 'b', effectId: 'low', coverage: -5 },
      { buffId: 'b', effectId: 'high', coverage: 125 },
      { buffId: 'b', effectId: 'bad', coverage: Number.POSITIVE_INFINITY },
    ] })
    expect(normalized?.before).toEqual([
      { buffId: 'b', effectId: 'low', coverage: 0 },
      { buffId: 'b', effectId: 'high', coverage: 100 },
      { buffId: 'b', effectId: 'bad' },
    ])
    const original: AxisPhaseBuffEffectChoice[] = [{ buffId: 'b', effectId: 'e' }]
    const changed = setAxisPhaseBuffEffectCoverage(original, 'b', 'e', 42.5)
    expect(changed[0]!.coverage).toBe(42.5)
    expect(setAxisPhaseBuffEffectCoverage(changed, 'b', 'e', undefined)).toEqual(original)
    expect(() => setAxisPhaseBuffEffectCoverage(original, 'b', 'e', Number.NaN)).toThrow(RangeError)
  })

  it('显式空数组是清空而非继承，非数组缺省才不写 phase', () => {
    const inherited = normalizeAxisPhaseBuffEffectSelections({})
    const explicit = normalizeAxisPhaseBuffEffectSelections({ before: [] })
    expect(inherited).toEqual({})
    expect(explicit).toEqual({ before: [] })
    expect(axisPhaseBuffEffectSignature(inherited, 'before'))
      .not.toBe(axisPhaseBuffEffectSignature(explicit, 'before'))
  })

  it('签名与排列无关，覆盖值或覆盖率变值必变，缺省不等于手调零', () => {
    const forward: AxisPhaseBuffEffectChoice[] = [
      { buffId: 'b', effectId: 'two', overrideResolvedValue: 20, coverage: 50 },
      { buffId: 'a', effectId: 'one', overrideResolvedValue: 10, coverage: 25 },
    ]
    const backward = [...forward].reverse()
    const base = axisPhaseBuffEffectSignature({ before: forward }, 'before')
    expect(axisPhaseBuffEffectSignature({ before: backward }, 'before')).toBe(base)
    const valueChanged = forward.map((c, i) => i === 1 ? { ...c, overrideResolvedValue: 11 } : c)
    const coverageChanged = forward.map((c, i) => i === 0 ? { ...c, coverage: 51 } : c)
    expect(axisPhaseBuffEffectSignature({ before: valueChanged }, 'before')).not.toBe(base)
    expect(axisPhaseBuffEffectSignature({ before: coverageChanged }, 'before')).not.toBe(base)
    expect(axisPhaseBuffEffectSignature({ before: [{ buffId: 'a', effectId: 'one' }] }, 'before'))
      .not.toBe(axisPhaseBuffEffectSignature({ before: [{ buffId: 'a', effectId: 'one', overrideResolvedValue: 0, coverage: 0 }] }, 'before'))
  })

  it('def/res 通道确认后 11 项仍标注未消费，白名单有资格不等于结算消费', () => {
    const unconsumed = [
      'atkBasePct', 'anomalyProficiencyPct',
      'enemyAllDmgTakenBonus', 'enemyStunDmgTakenBonus',
      'corruptionDamageBonus', 'corruptionCoefficient',
      'iceBreakDamage', 'iceBreakCritRate', 'iceBreakCritDmg',
      'chaosDamageBonus', 'sheerForcePct',
    ]
    expect(unconsumed).toHaveLength(11)
    expect(unconsumed.map(isAxisPhaseBuffEffectConsumed)).toEqual(Array(11).fill(false))
    expect(isAxisPhaseBuffEffectConsumed('atkPct')).toBe(true)
    // lead 转交另一通道的 applyEffect + 真实完整引擎共 4 绿；提交 hash 由报告追踪。
    expect(isAxisPhaseBuffEffectConsumed('defIgnore')).toBe(true)
    expect(isAxisPhaseBuffEffectConsumed('resIgnore')).toBe(true)
    expect(isAxisPhaseBuffEffectConsumed('sheerForcePct')).toBe(false)
    expect(isAxisPhaseBuffEffectConsumed('iceBreakCritRate')).toBe(false)
    const candidate = axisPhaseBuffEffectCandidates(buff('legacy', [fixedEffect('sheer', 'sheerForcePct')]))[0]!
    expect(candidate.hasSettlementConsumer).toBe(false)
  })
})
