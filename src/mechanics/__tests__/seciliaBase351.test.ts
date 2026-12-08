import { describe, expect, it } from 'vitest'
import { computeSeciliaCycle, seciliaMechanic, seciliaTeamAtkBonus } from '@/mechanics/agents/secilia'

const baseCycle = {
  exCount: 0, chainCount: 0, ultimateCount: 0, battleTime: 180,
  frontGlanceCoverage: 1, coopCoverage: 0, stunCount: 0, hasAttackTeammate: true,
}

function panelAt(options: {
  critRate?: number
  cinema?: number
  self?: boolean
  additional?: boolean
  windows?: any
} = {}) {
  const panel: any = {
    atk: 0, atkFlat: 0, critDmg: 0, stunDmgMultiplierBonus: 0, anomalyMastery: 0,
    enemyResIgnoreDirect: 0, enemyResIgnoreAnomaly: 0, dmgBonus: 0,
    additionalAbilityActive: options.additional ? 1 : 0,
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
const hitAt = (currentCombatTime: number) => [{
  kind: 'hit', sourceSlot: 2, moveId: '1671011', lastHitAt: 50, currentCombatTime,
}]

function entryEnergy(initial: number, additional: boolean, teammateSpecialty = 'attack') {
  const cfg: any = { slot: 2, initialEnergyGift: initial, panel: { additionalAbilityActive: additional ? 1 : 0 } }
  // 真实CharacterOperationConfig只有agentId；队友身份由ReadonlyTeam的agent提供。
  const characters = [{ slot: 2, agentId: '1671' }, { slot: 3, agentId: '1081' }]
  const team = [
    { slot: 2, agentId: '1671', agent: { specialty: 'support' } },
    { slot: 3, agentId: '1081', agent: { specialty: teammateSpecialty } },
  ]
  const input = { phase: 'build', cfg, characters, team } as any
  seciliaMechanic.applyTeamConfig!(input)
  seciliaMechanic.applyTeamConfig!(input)
  return cfg
}

function patchRows(exCount: number, backstageTime: number) {
  const executions: any[] = []
  const cfg: any = { slot: 2, seciliaEx2Count: 1, seciliaEx2ActionTime: 2, seciliaFollowDamage: 0, invincibleTime: 0, seciliaHasAttackTeammate: true }
  const state: any = { exSpecialCount: exCount, chainCountTotal: 0, ultimateCount: 0, frontlineTime: 0, backstageTime, invincibleTime: 0 }
  seciliaMechanic.patchExecutions!({ cfg, state, executions } as any)
  return executions
}

describe('塞西莉亚 base 3.5.1', () => {
  it('3.5.1 核心被动：200+超出50暴击×20且额外1000封顶', () => {
    expect(seciliaTeamAtkBonus(75)).toBe(700)
    expect(seciliaTeamAtkBonus(49.9)).toBe(200)
    expect(seciliaTeamAtkBonus(100)).toBe(1200)
    expect(panelAt({ critRate: 75, windows: [] }).atk).toBe(700)
  })

  it('3.5.1 强特暴伤：Lv12全队20%自身再20%且50秒窗', () => {
    expect(panelAt({ windows: castAt(100) }).critDmg).toBe(20)
    expect(panelAt({ self: true, windows: castAt(100) }).critDmg).toBe(40)
    expect(panelAt({ windows: [] }).critDmg).toBe(0)
    expect(panelAt({ windows: castAt(100.001) }).critDmg).toBe(0)
  })

  it('3.5.1 额外能力：强特命中20%失衡易伤50秒', () => {
    expect(panelAt({ additional: true, windows: hitAt(100) }).stunDmgMultiplierBonus).toBe(20)
    expect(panelAt({ additional: false, windows: hitAt(100) }).stunDmgMultiplierBonus).toBe(0)
    expect(panelAt({ additional: true, windows: hitAt(100.001) }).stunDmgMultiplierBonus).toBe(0)
  })

  it('3.5.1 额外能力：进场能量不足补至80且幂等', () => {
    expect(entryEnergy(20, true).initialEnergyGift).toBe(80)
    expect(entryEnergy(20, false).initialEnergyGift).toBe(20)
    expect(entryEnergy(90, true).initialEnergyGift).toBe(90)
    expect(entryEnergy(20, true).seciliaHasAttackTeammate).toBe(true)
    expect(entryEnergy(20, true, 'stun').seciliaHasAttackTeammate).toBe(false)
  })

  it('3.5.1 额外能力：初始暴击转异常掌控每点2且100封顶', () => {
    expect(panelAt({ critRate: 75, additional: true, self: true, windows: [] }).anomalyMastery).toBe(50)
    expect(panelAt({ critRate: 75, additional: true, self: false, windows: [] }).anomalyMastery).toBe(0)
    expect(panelAt({ critRate: 75, additional: false, self: true, windows: [] }).anomalyMastery).toBe(0)
    expect(panelAt({ critRate: 100, additional: true, self: true, windows: [] }).anomalyMastery).toBe(100)
  })

  it('3.5.1 资源循环：仅强特01追加发动与剩余机会产资源', () => {
    const positive = computeSeciliaCycle({ ...baseCycle, exCount: 2, battleTime: 20, stunCount: 1, chainCount: 4, ultimateCount: 2 })
    expect(positive.noteGainBySource).toMatchObject({ EX01: 6, followUp: 2, leftoverConversion: 3, chain: 0, ultimate: 0, coop: 0 })
    expect(positive.resourceGain).toBe(11)
    expect(positive.ex2Count).toBe(1)
    expect(positive.resourceSpend).toBe(9)
    expect(positive.resourceHeldEnd).toBe(2)
    const negative = computeSeciliaCycle({ ...baseCycle, chainCount: 4, ultimateCount: 2 })
    expect(negative.resourceGain).toBe(0)
    expect(negative.ex2Count).toBe(0)
    const six = computeSeciliaCycle({ ...baseCycle, exCount: 2, battleTime: 18, frontGlanceCoverage: 0 })
    expect(six).toMatchObject({ resourceGain: 6, ex2Count: 1, resourceSpend: 6, resourceHeldEnd: 0 })
    const five = computeSeciliaCycle({ ...baseCycle, exCount: 1, battleTime: 20 })
    expect(five).toMatchObject({ resourceGain: 5, ex2Count: 0, resourceHeldEnd: 5 })
  })

  it('3.5.1 前奏：每次3次追加机会且命中CD10秒', () => {
    const positive = computeSeciliaCycle({ ...baseCycle, exCount: 2, battleTime: 100 })
    expect(positive.chancePool).toBe(6)
    expect(positive.followChances).toBe(6)
    const chorus = computeSeciliaCycle({ ...baseCycle, exCount: 2, battleTime: 10 })
    expect(chorus.secretChorusSeconds).toBe(10)
    expect(chorus.followChances).toBe(0)
    expect(computeSeciliaCycle({ ...baseCycle, exCount: 1, battleTime: 9.999 }).followChances).toBe(1)
    expect(computeSeciliaCycle({ ...baseCycle, exCount: 1, battleTime: 10 }).followChances).toBe(1)
    expect(computeSeciliaCycle({ ...baseCycle, exCount: 1, battleTime: 10.001 }).followChances).toBe(2)
  })

  it('3.5.1 资源消耗：450%附伤与2秒CD及强特等价', () => {
    const cycle = computeSeciliaCycle({ ...baseCycle, exCount: 2, ex2Count: 1, battleTime: 18, frontGlanceCoverage: 0 })
    expect(cycle.spendBonusCount).toBe(6)
    expect(cycle.seciliaExEquivalentCount).toBe(7)
    const rows = patchRows(2, 18)
    const bonus = rows.find(row => row.moveId === '1671_spend_bonus')
    expect(bonus).toMatchObject({ count: 6, damageMultiplier: 450 })
    const feedback = seciliaMechanic.nextRoundFeedback!({
      slot: 2, teamResult: { characters: [{ slot: 2, seciliaCycle: cycle }] },
    } as any)
    expect(feedback).toMatchObject({ seciliaExtraExHitCount: 7 })
    const zero = computeSeciliaCycle({ ...baseCycle, ex2Count: 1, battleTime: 18 })
    expect(zero.spendBonusCount).toBe(0)
    const boundary = computeSeciliaCycle({ ...baseCycle, exCount: 3, ex2Count: 1, battleTime: 10 })
    expect(boundary.spendBonusCount).toBe(5)
  })

  it('3.5.1 C1：增益窗全队增伤15%自身额外15%且核心攻击×1.3', () => {
    const c1 = panelAt({ cinema: 1, critRate: 75, windows: castAt(100) })
    expect(c1.atk).toBeCloseTo(910, 10)
    expect(c1.dmgBonus).toBe(15)
    expect(c1.enemyResIgnoreDirect).toBe(0)
    expect(c1.enemyResIgnoreAnomaly).toBe(0)
    const self = panelAt({ cinema: 1, critRate: 75, self: true, windows: castAt(100) })
    expect(self.dmgBonus).toBe(30)
    const closed = panelAt({ cinema: 1, critRate: 75, windows: [] })
    expect(closed.atk).toBeCloseTo(910, 10)
    expect(closed.dmgBonus).toBe(0)
    const c0 = panelAt({ cinema: 0, critRate: 75, windows: castAt(100) })
    expect(c0.atk).toBe(700)
    expect(c0.dmgBonus).toBe(0)
  })

  it('3.5.1 C2：全队攻击直伤无视15%且旧增伤移除', () => {
    const c2 = panelAt({ cinema: 2, windows: [] })
    expect(c2.enemyResIgnoreDirect).toBe(15)
    expect(c2.enemyResIgnoreAnomaly).toBe(0)
    expect(c2.dmgBonus).toBe(0)
    const self = panelAt({ cinema: 2, self: true, windows: [] })
    expect(self.enemyResIgnoreDirect).toBe(15)
    expect(self.dmgBonus).toBe(0)
    expect(panelAt({ cinema: 1, self: true, windows: [] }).enemyResIgnoreDirect).toBe(0)
  })
})
