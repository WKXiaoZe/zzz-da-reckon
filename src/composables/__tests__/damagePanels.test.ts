import { describe, expect, it } from 'vitest'
import { emptyPanel } from '@/core/panel'
import { applyDamagePanelCoverage } from '@/composables/resourceCalc/damagePanels'

describe('伤害结算面板覆盖率盖章', () => {
  it('霜寒加法保留原值，风化保留角色额外加成并乘同帧覆盖率', () => {
    const panel = {
      ...emptyPanel(),
      slot: 1,
      enemyCritDmgTakenBonus: 7,
      infectionZoneBonus: 18,
    }
    expect(applyDamagePanelCoverage([panel], 4.5, 0.625, true)).toEqual([{
      ...panel,
      enemyCritDmgTakenBonus: 11.5,
      infectionZoneBonus: 11.25,
      windInfectionRate: 0.625,
    }])
  })

  it('无风角色清零侵染区；负来源仍按既有口径先截零', () => {
    const panel = { ...emptyPanel(), infectionZoneBonus: -3, enemyCritDmgTakenBonus: 2 }
    expect(applyDamagePanelCoverage([panel], 1, 0.8, false)[0]).toMatchObject({
      enemyCritDmgTakenBonus: 3,
      infectionZoneBonus: 0,
      windInfectionRate: 0,
    })
    expect(applyDamagePanelCoverage([panel], 0, 0.8, true)[0].infectionZoneBonus).toBe(0)
  })
})
