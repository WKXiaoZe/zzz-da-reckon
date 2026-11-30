import { describe, expect, it } from 'vitest'
import { calcPolarDisorderDamage } from '@/core/anomalyPool/helpers'
import { emptyPanel } from '@/core/panel'
import type { DamageCalcConfig } from '@/types/resource'

function testPanel() {
  const panel = emptyPanel()
  panel.atk = 1000
  panel.anomalyProficiency = 100
  return panel
}

function testConfig(globalAnomalyMultiplier = 1): DamageCalcConfig {
  return {
    enemyDefense: 0,
    enemyDefReduction: 0,
    enemyResistances: { electric: 0 },
    enemyResReduction: 0,
    stunned: false,
    stunMultiplier: 1.5,
    globalAnomalyMultiplier,
  }
}

describe('极性紊乱独立结算', () => {
  it('完整紊乱倍率 × 比例 + 精通附伤；附伤不再乘比例', () => {
    const damage = calcPolarDisorderDamage({
      element: 'electric',
      applierPanel: testPanel(),
      triggerPanel: testPanel(),
      remainingTime: 10,
      pulseRatio: 0.25,
      apPctBonus: 28,
      config: testConfig(),
    })
    // 紊乱倍率 = 450 + floor(10/1)×125 = 1700%；质量 = 1000×17×(100/100)×2 = 34000。
    expect(damage.fullDisorderDamage).toBeCloseTo(34000, 8)
    expect(damage.baseDamage).toBeCloseTo(8500, 8)
    // 附伤 = 100 精通×28%×60级等级区2 = 56，不能再乘 0.25。
    expect(damage.apBonusDamage).toBeCloseTo(56, 8)
    expect(damage.damage).toBeCloseTo(8556, 8)

    const doublePulse = calcPolarDisorderDamage({
      element: 'electric', applierPanel: testPanel(), triggerPanel: testPanel(),
      remainingTime: 10, pulseRatio: 0.5, apPctBonus: 28, config: testConfig(),
    })
    expect(doublePulse.baseDamage).toBeCloseTo(damage.baseDamage * 2, 8)
    expect(doublePulse.apBonusDamage).toBeCloseTo(damage.apBonusDamage, 8)
  })

  it('全局异化对基底与精通附伤只乘一次', () => {
    const damage = calcPolarDisorderDamage({
      element: 'electric', applierPanel: testPanel(), triggerPanel: testPanel(),
      remainingTime: 10, pulseRatio: 0.25, apPctBonus: 28, config: testConfig(1.5),
    })
    expect(damage.baseDamage).toBeCloseTo(12750, 8)
    expect(damage.apBonusDamage).toBeCloseTo(84, 8)
    expect(damage.damage).toBeCloseTo(12834, 8)
  })

  it('基底与附伤都走紊乱增伤和紊乱暴击，不走普通异常暴击', () => {
    const triggerPanel = testPanel()
    triggerPanel.disorderDamageBonus = 50
    triggerPanel.disorderCritDmg = 20
    triggerPanel.anomalyCritRate = 100
    triggerPanel.anomalyCritDmg = 100
    const damage = calcPolarDisorderDamage({
      element: 'electric', applierPanel: testPanel(), triggerPanel,
      remainingTime: 10, pulseRatio: 0.25, apPctBonus: 28, config: testConfig(),
    })
    expect(damage.damage).toBeCloseTo(8556 * 1.5 * 1.2, 8)
  })
})
