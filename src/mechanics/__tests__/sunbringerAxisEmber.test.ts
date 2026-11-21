import { describe, expect, it } from 'vitest'
import { analyzeSunbringerAxisEmber } from '@/mechanics/agents/sunbringer'
import type { SkillExecution } from '@/types/resource'

const exec = (moveId: string, damageMultiplier: number, count = 1): SkillExecution => ({
  moveId, moveName: moveId, category: 'special', count, actionTime: 1,
  comboAlignRatio: 0, totalTime: count, totalComboAlignTime: 0,
  energyConsume: 0, totalEnergyConsume: 0, damageMultiplier,
})

function input(cinemaLevel: number) {
  const ult = {
    ...exec('1601011', 12000),
    preOverrideDamageMultiplier: 5000,
    damageMultiplierOverride: true,
  }
  return {
    cinemaLevel,
    executions: [
      exec('1601106', 1000),
      exec('1601107', 2000),
      { ...exec('basic_attack', 100, 2), benchmarkMoveId: '1601001' },
      ult,
    ],
    directDamageByMoveId: {
      '1601106': 20000,
      '1601107': 40000,
      basic_attack: 5000,
      '1601011': 120000,
    },
  }
}

describe('挽昼·源招实际伤害烬痕分解', () => {
  it('C2：E2 吃易伤会增加其他招式烬痕，平A也进入源招重算', () => {
    const r = analyzeSunbringerAxisEmber(input(2))
    expect(r.settlementMoveId).toBe('1601011')
    expect(r.engineTotalDamage).toBeCloseTo(70000, 8)
    expect(r.ownEngineDamage).toBeCloseTo(57850, 8)
    expect(r.ownSourceWeightedDamage).toBeCloseTo(78325, 8)
    expect(r.correctedTotalDamage - r.engineTotalDamage)
      .toBeCloseTo(r.ownSourceWeightedDamage - r.ownEngineDamage, 8)
    expect(r.sources.find(s => s.moveId === '1601106')?.sourceWeightedDamage).toBeCloseTo(6500, 8)
    expect(r.sources.find(s => s.moveId === 'basic_attack')?.sourceWeightedDamage).toBeCloseTo(1625, 8)
  })

  it('C0：其他招式不产烬痕，五个积攒招式仍按 60%', () => {
    const r = analyzeSunbringerAxisEmber(input(0))
    expect(r.sources.find(s => s.moveId === '1601106')?.rate).toBe(0)
    expect(r.sources.find(s => s.moveId === '1601107')?.rate).toBeCloseTo(0.6, 8)
    expect(r.sources.find(s => s.moveId === 'basic_attack')?.rate).toBe(0)
  })

  it('没有二段终结技结算时，已积攒但未结算的烬痕不计伤害', () => {
    const r = analyzeSunbringerAxisEmber({ ...input(2), executions: input(2).executions.filter(e => e.moveId !== '1601011') })
    expect(r.correctedTotalDamage).toBe(0)
    expect(r.ownSourceWeightedDamage).toBe(0)
  })
})
