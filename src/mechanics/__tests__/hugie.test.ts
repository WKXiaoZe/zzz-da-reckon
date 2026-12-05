import { describe, expect, it } from 'vitest'
import { emptyPanel } from '@/core/panel'
import { calcDirectDamage, resolveSpecialDamageProfile } from '@/core/damage'
import { hugieAdditionalCritRate, hugieC4TriggerCount, hugieMechanic } from '@/mechanics/agents/hugie'
import { moduleExecRow } from '@/mechanics/moduleExecRow'

function panelAt(cinemaLevel: number, hp = 17500, additional = true, wEngineId = '') {
  const panel = emptyPanel() as any
  panel.additionalAbilityActive = additional
  const outOfCombatPanel = { ...emptyPanel(), hp }
  hugieMechanic.applyPanel!({
    slot: 0, cinemaLevel, panel, outOfCombatPanel,
    team: [{ slot: 0, wEngineId }], settings: {},
  } as any)
  return panel
}

function groundSkills() {
  return { categories: [{ id: 'special', moves: [{
    id: '1691012', actionTime: 1.384,
    rows: [{ id: 'decibel_recovery', kind: 'decibel', values: [171.6825] }],
  }] }] } as any
}

describe('[1691] 休琪机制', () => {
  it('休琪 hugie_hp_to_sheer_force 正/反/边界：原生公式只记录不双计', () => {
    expect(hugieMechanic.agentIds).toEqual(['1691'])
    const profile = resolveSpecialDamageProfile({ specialty: 'rupture' } as any)
    const basis = (hp: number) => calcDirectDamage({
      panel: { ...emptyPanel(), atk: 1000, hp, sheerForceFlat: 300 },
      skillMultiplier: 100, damageElement: 'ice', specialDamageProfile: profile,
      enemyDefense: 0, enemyDefReduction: 0, enemyDefFlatReduction: 0,
      enemyResistance: 0, enemyResReduction: 0, stunMultiplier: 1,
      stunned: false, critMode: 'nonCrit', count: 1,
    }).breakdown[0].value
    expect(basis(12000)).toBe(1800)
    expect(basis(0)).toBe(600)
    expect(hugieAdditionalCritRate(12000, true)).toBe(0)
  })

  it('休琪 hugie_core_sheer_bonus 正/反/边界：核心F+15且C1/C0不重复', () => {
    expect(panelAt(0).sheerDmgBonus).toBe(15)
    expect(panelAt(1).sheerDmgBonus).toBe(15)
    expect(panelAt(6).sheerDmgBonus).toBe(15)
  })

  it('休琪 hugie_additional_hp_crit 正/反/边界：500整阶、阈值与60封顶', () => {
    expect(hugieAdditionalCritRate(17500, true)).toBe(44)
    expect(hugieAdditionalCritRate(12000, true)).toBe(0)
    expect(hugieAdditionalCritRate(12001, true)).toBe(0)
    expect(hugieAdditionalCritRate(12499, true)).toBe(0)
    expect(hugieAdditionalCritRate(12500, true)).toBe(4)
    expect(hugieAdditionalCritRate(19500, true)).toBe(60)
    expect(hugieAdditionalCritRate(17500, false)).toBe(0)
    expect(panelAt(0, 17500, false).critRate).toBe(5)
  })

  it('休琪 hugie_c1_ice_res_ignore 正/反/边界：全攻击冰抗无视15', () => {
    expect(panelAt(0).enemyIceResIgnoreDirect).toBe(0)
    expect(panelAt(1).enemyIceResIgnoreDirect).toBe(15)
    expect(panelAt(6).enemyIceResIgnoreDirect).toBe(15)
  })

  it('休琪 hugie_c2_ex 正/反/边界：地空50闪能、EX+15', () => {
    const cfg: any = { exSpecialEnergyConsume: 60 }
    hugieMechanic.buildCharConfig!({ cfg, cinemaLevel: 2, wEngineId: '', skills: groundSkills() } as any)
    const rows = ['1691012', '1691013', '1691001'].map(moveId => moduleExecRow({
      moveId, moveName: moveId, category: moveId === '1691001' ? 'basic' : 'special', count: 2,
      energyConsume: 60, totalEnergyConsume: 120,
    }))
    hugieMechanic.patchExecutions!({ cfg, executions: rows } as any)
    expect(cfg.exSpecialEnergyConsume).toBe(50)
    expect(rows[0].energyConsume).toBe(50)
    expect(rows[0].totalEnergyConsume).toBe(100)
    expect(rows[1].energyConsume).toBe(50)
    expect(rows[0].dmgBonus).toBe(15)
    expect(rows[1].dmgBonus).toBe(15)
    expect(rows[2].dmgBonus).toBeUndefined()
    expect(rows[2].energyConsume).toBe(60)
  })

  it('休琪 hugie_c4_decibel 正/反/边界：20s一次且只补喧响', () => {
    expect(hugieC4TriggerCount(180)).toBe(9)
    expect([0, 1, 20, 21].map(t => hugieC4TriggerCount(t))).toEqual([0, 1, 1, 2])
    expect(hugieC4TriggerCount(180, 0, 0)).toBe(0)
    const rows: any[] = []
    hugieMechanic.buildExecutions!({ cfg: { hugieCinemaLevel: 4, hugieC4Coverage: 1, battleTime: 180, invincibleTime: 0 }, executions: rows } as any)
    expect(rows).toHaveLength(1)
    expect(rows[0].totalDecibelRecovery).toBe(2430)
    expect(rows[0].totalTime).toBe(0)
    expect(rows[0].damageMultiplier).toBe(0)
    const off: any[] = []
    hugieMechanic.buildExecutions!({ cfg: { hugieCinemaLevel: 0, hugieC4Coverage: 0, battleTime: 180 }, executions: off } as any)
    expect(off).toHaveLength(0)
  })

  it('休琪 hugie_signature_14169 正/反/边界：48暴伤与0~3层贯穿增伤', () => {
    expect(panelAt(0, 17500, true, '').critDmg).toBe(50)
    expect(panelAt(0, 17500, true, '14169').critDmg).toBe(98)
    const cfg: any = {}
    hugieMechanic.buildCharConfig!({ cfg, cinemaLevel: 0, wEngineId: '14169', skills: groundSkills() } as any)
    const row = moduleExecRow({ moveId: '1691012', moveName: 'EX', category: 'special', count: 1 })
    hugieMechanic.patchExecutions!({ cfg, executions: [row] } as any)
    expect(cfg.hugieSignatureStacks).toBe(3)
    expect(row.sheerDmgBonus).toBe(24)
    const off: any = {}
    hugieMechanic.buildCharConfig!({ cfg: off, cinemaLevel: 0, wEngineId: '14124', skills: groundSkills() } as any)
    expect(off.hugieSignatureStacks).toBe(0)
  })
})
