import { beforeEach, describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { computeSeciliaCycle, seciliaMechanic, seciliaTeamAtkBonus } from '@/mechanics/agents/secilia'

beforeEach(async () => {
  await setupHarness([{ agentId: '1671' }, { agentId: '1081' }, ''])
})

function panelAt(options: {
  critRate?: number
  cinema?: number
  self?: boolean
  windows?: any
} = {}) {
  const panel: any = {
    atk: 0, atkFlat: 0, critDmg: 0, stunDmgMultiplierBonus: 0, anomalyMastery: 0,
    enemyResIgnoreDirect: 0, enemyResIgnoreAnomaly: 0, dmgBonus: 0,
    additionalAbilityActive: 0,
  }
  seciliaMechanic.teamPanelEffects!({
    agent: { id: '1671' }, panel,
    sourcePanels: { 2: { outOfCombat: { critRate: options.critRate ?? 50 } } },
    slot: 2, targetSlot: options.self ? 2 : 3, cinemaLevel: options.cinema ?? 0,
    sourceHitWindows: options.windows,
  } as any)
  return panel
}

const castAt = (currentCombatTime: number) => [{
  kind: 'cast', sourceSlot: 2, moveId: '1671011', lastCastAt: 50, currentCombatTime,
}]

const chorusInput = (hasAttackTeammate: boolean) => ({
  exCount: 2, ex2Count: 1, chainCount: 0, ultimateCount: 0, battleTime: 18,
  frontGlanceCoverage: 0, stunCount: 0, hasAttackTeammate,
})

function chorusRows(hasAttackTeammate: boolean) {
  const executions: any[] = []
  const cfg: any = {
    slot: 2, seciliaEx2Count: 1, seciliaEx2ActionTime: 2, seciliaFollowDamage: 0,
    invincibleTime: 0, seciliaHasAttackTeammate: hasAttackTeammate,
  }
  const state: any = {
    exSpecialCount: 2, chainCountTotal: 0, ultimateCount: 0,
    frontlineTime: 0, backstageTime: 18, invincibleTime: 0,
  }
  seciliaMechanic.patchExecutions!({ cfg, state, executions } as any)
  return executions
}

describe('塞西莉亚 base 3.5.1+21079778 热更', () => {
  it('21079778 核心Lv7：200+20每点且额外1000封顶，C1总量×1.3', () => {
    expect(seciliaTeamAtkBonus(49.9)).toBe(200)
    expect(seciliaTeamAtkBonus(75)).toBe(700)
    expect(seciliaTeamAtkBonus(100)).toBe(1200)
    expect(panelAt({ critRate: 49.9, cinema: 0, windows: [] }).atk).toBe(200)
    expect(panelAt({ critRate: 100, cinema: 0, windows: [] }).atk).toBe(1200)
    expect(panelAt({ critRate: 75, cinema: 1, windows: [] }).atk).toBeCloseTo(910, 10)
    expect(panelAt({ critRate: 100, cinema: 1, windows: [] }).atk).toBeCloseTo(1560, 10)
  })

  it('21079778 C1：增益窗全队15%自身额外15%，核心攻击×1.3', () => {
    const teammate = panelAt({ cinema: 1, critRate: 75, windows: castAt(100) })
    expect(teammate.atk).toBeCloseTo(910, 10)
    expect(teammate.dmgBonus).toBe(15)
    expect(teammate.enemyResIgnoreDirect).toBe(0)
    expect(teammate.enemyResIgnoreAnomaly).toBe(0)
    const self = panelAt({ cinema: 1, critRate: 75, self: true, windows: castAt(100) })
    expect(self.dmgBonus).toBe(30)
    const closed = panelAt({ cinema: 1, critRate: 75, windows: [] })
    expect(closed.atk).toBeCloseTo(910, 10)
    expect(closed.dmgBonus).toBe(0)
    const c6 = panelAt({ cinema: 6, critRate: 100, self: true, windows: castAt(100) })
    expect(c6.atk).toBeCloseTo(1560, 10)
    expect(c6.dmgBonus).toBe(30)
  })

  it('21079778 C2：全队攻击直伤无视15%，旧增伤与旧C1负控', () => {
    const c2 = panelAt({ cinema: 2, windows: [] })
    expect(c2.enemyResIgnoreDirect).toBe(15)
    expect(c2.enemyResIgnoreAnomaly).toBe(0)
    expect(c2.dmgBonus).toBe(0)
    const c2self = panelAt({ cinema: 2, self: true, windows: [] })
    expect(c2self.dmgBonus).toBe(0)
    const c1 = panelAt({ cinema: 1, windows: [] })
    expect(c1.enemyResIgnoreDirect).toBe(0)
    expect(c1.enemyResIgnoreAnomaly).toBe(0)
    const c6 = panelAt({ cinema: 6, self: true, windows: [] })
    expect(c6.enemyResIgnoreDirect).toBe(15)
    expect(c6.enemyResIgnoreAnomaly).toBe(0)
  })

  it('21079778 耗点附伤：前台强攻门控与追加发动资源口径', () => {
    const withAttack = computeSeciliaCycle(chorusInput(true))
    const withoutAttack = computeSeciliaCycle(chorusInput(false))
    expect(withAttack).toMatchObject({ resourceGain: 6, ex2Count: 1, spendBonusCount: 6, seciliaExEquivalentCount: 7 })
    expect(withoutAttack).toMatchObject({ resourceGain: 6, ex2Count: 1, spendBonusCount: 0, resourceSpend: 0, seciliaExEquivalentCount: 1 })
    expect(chorusRows(true).find(row => row.moveId === '1671_spend_bonus')).toMatchObject({ count: 6, damageMultiplier: 450 })
    expect(chorusRows(false).some(row => row.moveId === '1671_spend_bonus')).toBe(false)
    expect(chorusRows(false).find(row => row.moveId === '1671012')).toMatchObject({ count: 1 })

    // 该纯函数没有命中次数输入：followChances就是追加发动/物化行数，获资源不再等待命中。
    const follow = computeSeciliaCycle({
      exCount: 1, chainCount: 0, ultimateCount: 0, battleTime: 20,
      frontGlanceCoverage: 1, hasAttackTeammate: false,
    })
    expect(follow.followChances).toBe(2)
    expect(follow.resourceGainBySource.follow).toBe(follow.followChances)
    expect(follow.noteGainBySource.followUp).toBe(2)
  })
})
