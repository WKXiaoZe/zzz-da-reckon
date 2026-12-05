import { describe, expect, it } from 'vitest'
import { emptyPanel } from '@/core/panel'
import { computePanelPhases } from '@/composables/resourceCalc/panelPhases'
import { setupHarness } from '@/test/harness'
import type { AgentPanelInput, AgentSkillTransformInput } from '@/mechanics/types'
import {
  VIVIAN_LUOYU_MOVE_ID,
  VIVIAN_POTENTIAL_BUILDUP_EFF_BY_LEVEL,
  VIVIAN_POTENTIAL_MASTERY_BY_LEVEL,
  VIVIAN_POTENTIAL_RELEASE_RATIO_BONUS_BY_LEVEL,
  VIVIAN_RELEASE_RATIO_PER_TEN,
  computeVivianCycle,
  vivianMechanic,
} from '@/mechanics/agents/vivian'

describe('1331 薇薇安 · base 3.5.1+21067791', () => {
  it('3.5.1 潜能 II–VI：积蓄效率与满层异常掌控逐档生效', () => {
    for (const [index, potentialLevel] of [2, 3, 4, 5, 6].entries()) {
      const panel = emptyPanel()
      vivianMechanic.applyPanel!({ panel, potentialLevel } as AgentPanelInput)
      expect(panel.anomalyMastery, '潜能 ' + potentialLevel).toBe(VIVIAN_POTENTIAL_MASTERY_BY_LEVEL[index]!)
      expect(panel.anomalyReleaseDmgBonus, '旧独立增伤必须归零').toBe(0)
      const exec = { moveId: VIVIAN_LUOYU_MOVE_ID } as any
      vivianMechanic.transformSkillExecutions!({ anomalyExecs: [exec], potentialLevel } as AgentSkillTransformInput)
      expect(exec.buildUpEfficiencyBonusPct, '潜能 ' + potentialLevel).toBe(VIVIAN_POTENTIAL_BUILDUP_EFF_BY_LEVEL[index]!)
    }
    const off = emptyPanel()
    vivianMechanic.applyPanel!({ panel: off, potentialLevel: 1 } as AgentPanelInput)
    expect(off.anomalyMastery).toBe(0)
  })

  it('3.5.1 潜能 II–VI：异放比例乘 perTen，且 C2/C6 连乘不丢', () => {
    for (const [index, potentialLevel] of [2, 3, 4, 5, 6].entries()) {
      const events: any[] = []
      vivianMechanic.buildAnomalyEvents!({
        cfg: { panel: { potentialLevel }, battleTime: 180, invincibleTime: 0, 'setting:vivian.releaseCoverage': 1 },
        state: { exSpecialCount: 4 }, events, totalTime: 180,
      } as never)
      const release = events.find(e => e.eventId === 'vivian_luoyu_release')
      expect(release.releaseRatio.perTenByElement.ether).toBeCloseTo(
        VIVIAN_RELEASE_RATIO_PER_TEN.ether * (1 + VIVIAN_POTENTIAL_RELEASE_RATIO_BONUS_BY_LEVEL[index]! / 100), 10,
      )
    }
    const events: any[] = []
    vivianMechanic.buildAnomalyEvents!({
      cfg: { panel: { potentialLevel: 6 }, vivianCinemaLevel: 6, battleTime: 180, invincibleTime: 0, 'setting:vivian.releaseCoverage': 1 },
      state: { teamExSpecialCount: 6, exSpecialCount: 6, teammateAnomalyCount: 6, chainCount: 2, ultimateCount: 1, assistCount: 1, cinemaLevel: 6 }, events, totalTime: 180,
    } as never)
    const c6 = events.find(e => e.eventId === 'vivian_xuanluo_c6_release')
    const cycle = computeVivianCycle({ teamExSpecialCount: 6, selfExSpecialCount: 6, teammateAnomalyCount: 6, chainCount: 2, ultimateCount: 1, assistCount: 1, cinemaLevel: 6, battleTime: 180, danceHitCount: 0, additionalActive: true, c4AtkCoverage: 1 })
    expect(cycle.c6ReleaseMult).toBeGreaterThan(1)
    expect(c6).toBeDefined()
    expect(c6.releaseRatio.perTenByElement.ether).toBeCloseTo(6.15 * 1.65 * 1.3 * cycle.c6ReleaseMult, 10)
  })

  it('3.5.1 潜能全队伤害21%/紊乱15%且旧独立异放增伤为0', async () => {
    const setup = async (potentialEnabled: boolean) => {
      const result = await setupHarness([{ agentId: '1331', potentialEnabled, cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 }])
      for (const buff of result.config.globalBuffs) buff.enabled = false
      return computePanelPhases(0, result.config, result.catalog)!.inCombat
    }
    const off = await setup(false)
    const on = await setup(true)
    expect(on.dmgBonus - off.dmgBonus).toBeCloseTo(21, 6)
    expect(on.disorderDamageBonus - off.disorderDamageBonus).toBeCloseTo(15, 6)
    expect(on.anomalyMastery - off.anomalyMastery).toBeCloseTo(18, 6)
    expect(on.anomalyReleaseDmgBonus - off.anomalyReleaseDmgBonus).toBeCloseTo(0, 6)
  })
})
