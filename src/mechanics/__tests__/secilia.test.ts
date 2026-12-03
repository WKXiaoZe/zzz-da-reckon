import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useConfigStore } from '@/stores/config'
import { useCatalogStore } from '@/stores/catalog'
import { computePanelPhases } from '@/composables/resourceCalc/panelPhases'
import {
  SECILIA_ADDITIONAL_STUN_VULN,
  SECILIA_COOP_MOVE_IDS,
  SECILIA_FIELD_ENTRY_ENERGY,
  SECILIA_RESOURCE_MAX,
  seciliaMechanic,
  SECILIA_CORE_ATK_PER_CRIT_PCT,
  SECILIA_CORE_CRIT_THRESHOLD,
  SECILIA_CORE_TEAM_ATK,
  SECILIA_SELF_CRIT_DMG,
  SECILIA_TEAM_CRIT_DMG,
  computeSeciliaCycle,
  seciliaTeamAtkBonus,
} from '@/mechanics/agents/secilia'

/** 塞西莉亚（1671·风·支援）机制判据：面板拐力 / 个人资源循环 / 真管线执行行。 */

describe('塞西莉亚 面板拐力（核心被动 + 强特01 全队增益 + 额外能力）', () => {
  it('核心被动攻击公式：<50% 只有 400；每超 1% +24（floor，边界 50/51/59.9）', () => {
    expect(seciliaTeamAtkBonus(0)).toBe(SECILIA_CORE_TEAM_ATK)
    expect(seciliaTeamAtkBonus(SECILIA_CORE_CRIT_THRESHOLD)).toBe(SECILIA_CORE_TEAM_ATK)
    expect(seciliaTeamAtkBonus(51)).toBe(SECILIA_CORE_TEAM_ATK + SECILIA_CORE_ATK_PER_CRIT_PCT)
    expect(seciliaTeamAtkBonus(59.9)).toBe(SECILIA_CORE_TEAM_ATK + 9 * SECILIA_CORE_ATK_PER_CRIT_PCT)
    expect(seciliaTeamAtkBonus(19.4)).toBe(SECILIA_CORE_TEAM_ATK)
  })

  it('正例：强攻队友在队 ⇒ 额外能力激活，全队失衡易伤 +25%、攻击 +atkFlat、暴伤 +30%/+45%', async () => {
    await setupHarness([
      { agentId: '1671' },
      { agentId: '1081' }, // 比利 = 物理·强攻 ⇒ 触发额外能力
      '',
    ])
    const c = useConfigStore()
    const phasesSecilia = computePanelPhases(0, c, useCatalogStore())!
    const sec = phasesSecilia.inCombat as any
    expect(sec.additionalAbilityActive).toBe(1)
    expect(sec.stunDmgMultiplierBonus).toBeCloseTo(SECILIA_ADDITIONAL_STUN_VULN, 5)
    const mate = (computePanelPhases(1, c, useCatalogStore())!).inCombat as any
    // 队友面板：攻击 +400（暴击率 19.4 <50 ⇒ 只吃固定项）、暴伤 +30%（不吃自身额外 15%）
    expect(mate.critDmg - (computePanelPhases(1, c, useCatalogStore())!).outOfCombat.critDmg)
      .toBeCloseTo(SECILIA_TEAM_CRIT_DMG, 5)
    expect(sec.critDmg - phasesSecilia.outOfCombat.critDmg).toBeCloseTo(SECILIA_TEAM_CRIT_DMG + SECILIA_SELF_CRIT_DMG, 5)
  })

  it('负例：没有[强攻]/[击破]/同阵营队友 ⇒ 额外能力不激活，失衡易伤为 0', async () => {
    await setupHarness([{ agentId: '1671' }, { agentId: '1211' }, ''], {})
    const c = useConfigStore()
    const phases = computePanelPhases(0, c, useCatalogStore())!
    const p = phases.inCombat as any
    expect(p.additionalAbilityActive ?? 0).toBe(0)
    expect(p.stunDmgMultiplierBonus ?? 0).toBeCloseTo(0, 5)
    // 核心被动攻击仍生效（它没有门控）：+400
    expect(seciliaTeamAtkBonus(19.4)).toBe(400)
  })
})

describe('塞西莉亚 个人资源 / 副歌循环（纯函数）', () => {
  it('边界：零强特 ⇒ 无追加机会、无副歌、无附伤、无协同', () => {
    const cyc = computeSeciliaCycle({
      exCount: 0, ex2Count: 0, chainCount: 0, ultimateCount: 0,
      battleTime: 180, frontGlanceCoverage: 1, coopCoverage: 1,
    })
    expect(cyc.followChances).toBe(0)
    expect(cyc.resourceGain).toBe(0)
    expect(cyc.secretChorusSeconds).toBe(0)
    expect(cyc.spendBonusCount).toBe(0)
    expect(cyc.coopSegments).toBe(0)
  })

  it('顺序账：2次EX2后终结簇独立开窗；机会与双池都守恒', () => {
    const cyc = computeSeciliaCycle({
      exCount: 8, ex2Count: 2, chainCount: 4, ultimateCount: 3,
      battleTime: 180, frontGlanceCoverage: 1, coopCoverage: 1,
    })
    // 估计需求：追加16、协同60 ⇒ 追加3、协同12、未用1；终结不再被EX2序列吞掉。
    expect(cyc.chancePool).toBe(16)
    expect(cyc.followChances).toBe(3)
    expect(cyc.coopSegments).toBe(12)
    expect(cyc.chanceUnused).toBe(1)
    expect(cyc.followChances + cyc.coopSegments + cyc.chanceUnused).toBe(cyc.chancePool)
    expect(cyc.chanceLedger).toEqual({
      source: { EX01: { casts: 8, chancesPerCast: 2, gained: 16 } },
      followUp: 3, coop: 12, unused: 1, total: 16, conserved: true,
    })
    expect(cyc.coopSegmentsByMoveId).toEqual({
      '1671006': 3, '1671007': 3, '1671008': 2, '1671009': 2, '1671025': 2,
    })
    // 获取 = 16(强特) + 3(追加) + 4(连携) + 6(终结) + 12(协同) = 41
    expect(cyc.resourceGain).toBe(41)
    expect(cyc.noteGainBySource).toEqual({ EX01: 16, chain: 4, ultimate: 6, followUp: 3, coop: 12 })
    expect(Object.values(cyc.noteGainBySource).reduce((sum, gain) => sum + gain, 0)).toBe(cyc.resourceGain)
    expect(cyc.noteSourceGainTotal).toBe(cyc.resourceGain)
    expect(cyc.secretChorusEntries).toBe(3)
    expect(cyc.secretChorusSeconds).toBeCloseTo(3 * (5 + 2.5 * 6), 6)
    expect(cyc.spendBonusCount).toBe(18)
    expect(cyc.resourceHeldEnd).toBe(6)
    expect(cyc.resourceStagedEnd).toBe(17)
    expect(cyc.resourceSpend + cyc.resourceCleared + cyc.resourceHeldEnd + cyc.resourceStagedEnd)
      .toBe(cyc.resourceGain)
  })

  it('derived持有上限：Note可到5→6，第6点后的新增资源转BackUp_Note（暂存）', () => {
    const withChain = (chainCount: number) => computeSeciliaCycle({
      exCount: 2, ex2Count: 0, chainCount, ultimateCount: 0,
      battleTime: 180, frontGlanceCoverage: 0, coopCoverage: 0,
    })
    // Battle9/Battle10 resourceEvents：balance_after到6后，下一增益写BackUp_Note；MaxNote本身未观测。
    expect(SECILIA_RESOURCE_MAX).toBe(6)
    expect(withChain(1).resourceHeldEnd).toBe(5)
    expect(withChain(2).resourceHeldEnd).toBe(6)
    expect(withChain(2).resourceStagedEnd).toBe(0)
    expect(withChain(3).resourceHeldEnd).toBe(6)
    expect(withChain(3).resourceStagedEnd).toBe(1)
  })

  it('持有4点进入EX2必须给15秒；多窗结束时清持有并回补暂存', () => {
    const four = computeSeciliaCycle({
      exCount: 2, ex2Count: 1, chainCount: 0, ultimateCount: 0,
      battleTime: 180, frontGlanceCoverage: 0, coopCoverage: 0,
    })
    expect(four.secretChorusSeconds).toBe(15)
    expect(four.spendBonusCount).toBe(4)
    const twoWindows = computeSeciliaCycle({
      exCount: 0, ex2Count: 2, chainCount: 10, ultimateCount: 0,
      battleTime: 180, frontGlanceCoverage: 0, coopCoverage: 0,
    })
    expect(twoWindows.secretChorusSeconds).toBe(20 + 15)
    expect(twoWindows.spendBonusCount).toBe(10)
    expect(twoWindows.resourceHeldEnd + twoWindows.resourceStagedEnd + twoWindows.resourceCleared)
      .toBe(twoWindows.resourceGain - twoWindows.resourceSpend)
  })

  it('EX2不得吞终结资源：3次终结只给首终结一个顺序窗，其余4点暂存后回补', () => {
    const cyc = computeSeciliaCycle({
      exCount: 0, ex2Count: 1, chainCount: 0, ultimateCount: 3,
      battleTime: 180, frontGlanceCoverage: 0, coopCoverage: 0,
    })
    expect(cyc.secretChorusEntries).toBe(2)
    expect(cyc.secretChorusSeconds).toBe(5 + 10)
    expect(cyc.resourceGain).toBe(6)
    expect(cyc.spendBonusCount).toBe(2)
    expect(cyc.resourceHeldEnd).toBe(4)
    expect(cyc.resourceStagedEnd).toBe(0)
    expect(cyc.resourceSpend + cyc.resourceCleared + cyc.resourceHeldEnd + cyc.resourceStagedEnd)
      .toBe(cyc.resourceGain)
  })

  it('反例：短时多次EX1不能突破8s命中CD；5s只报闪避/突击单来源容量', () => {
    const at4 = computeSeciliaCycle({
      exCount: 10, ex2Count: 0, chainCount: 0, ultimateCount: 0,
      battleTime: 4, frontGlanceCoverage: 1, coopCoverage: 1,
    })
    expect(at4.chancePool).toBe(20)
    expect(at4.followChances).toBe(1)
    expect(at4.coopSegments).toBe(0)
    expect(at4.chanceUnused).toBe(19)
    const at6 = computeSeciliaCycle({
      exCount: 10, ex2Count: 0, chainCount: 0, ultimateCount: 0,
      battleTime: 6, frontGlanceCoverage: 1, coopCoverage: 1,
    })
    expect(at6.followHitOnlyCap).toBe(1)
    expect(at6.followDodgeAssistOnlyCap).toBe(2)
    expect(at6.followChances).toBe(1)
    expect(at6.followDodgeAssistChanceCap).toBe(2)
    expect(at6.cooldownSemantics).toBe('unresolved')
    expect(at6.followCooldownComparison).toEqual({
      productionPolicy: 'hit-8s-conservative',
      scenario: 'hit-and-dodge-assist-classes-both-available',
      sharedCD: { assumedCooldownSeconds: 8, chanceCap: 1 },
      independentCD: { hitCooldownSeconds: 8, dodgeAssistCooldownSeconds: 5, chanceCap: 3 },
      generalMixedSourceCap: null,
    })
    expect(at6.followChances + at6.coopSegments + at6.chanceUnused).toBe(20)
  })

  it('负控：前奏覆盖率 0 ⇒ 追加行消失，副歌与附伤仍按强特/连携/终结获得的资源成立', () => {
    const cyc = computeSeciliaCycle({
      exCount: 5, ex2Count: 1, chainCount: 0, ultimateCount: 0,
      battleTime: 180, frontGlanceCoverage: 0, coopCoverage: 0,
    })
    expect(cyc.chancePool).toBe(10)
    expect(cyc.followChances).toBe(0)
    expect(cyc.resourceGain).toBe(10) // 只有强特01 的 2×5
    expect(cyc.coopSegments).toBe(0)
    expect(cyc.spendBonusCount).toBe(6) // 进入时持有6点，窗口20s；余4点在副歌末由暂存回补
    expect(cyc.secretChorusSeconds).toBe(20)
    expect(cyc.resourceHeldEnd).toBe(4)
    expect(cyc.chanceUnused).toBe(10)
  })
})
describe('塞西莉亚 执行行与机会池同源', () => {
  function patch(frontGlanceCoverage = 1) {
    const executions: any[] = []
    seciliaMechanic.patchExecutions!({
      cfg: {
        invincibleTime: 0, seciliaEx2Count: 2, seciliaEx2ActionTime: 3.834,
        seciliaFollowDamage: 362.1, seciliaCoopDamage: 261.6,
        'setting:secilia.frontGlanceCoverage': frontGlanceCoverage,
        'setting:secilia.coopCoverage': 1,
      },
      state: {
        exSpecialCount: 8, ultimateCount: 3, chainCountTotal: 4,
        frontlineTime: 0, backstageTime: 180,
      },
      executions,
    } as any)
    return executions
  }

  it('16机会只执行3追加+12协同段；强特02本体与前台时间同时进账', () => {
    const rows = patch()
    expect(rows.find(r => r.moveId === '1671014')?.count).toBe(3)
    const coop = rows.filter(r => SECILIA_COOP_MOVE_IDS.includes(r.moveId))
    expect(coop.map(r => r.count)).toEqual([3, 3, 2, 2, 2])
    const cycle = computeSeciliaCycle({
      exCount: 8, ex2Count: 2, chainCount: 4, ultimateCount: 3,
      battleTime: 180, frontGlanceCoverage: 1, coopCoverage: 1,
    })
    expect(Object.fromEntries(coop.map(r => [r.moveId, r.count]))).toEqual(cycle.coopSegmentsByMoveId)
    expect(coop.reduce((sum, r) => sum + r.count, 0)).toBe(cycle.chanceLedger.coop)
    const ex2 = rows.find(r => r.moveId === '1671012')
    expect(ex2?.count).toBe(2)
    expect(ex2?.actionTime).toBeCloseTo(3.834, 6)
    expect(ex2?.totalTime).toBeCloseTo(2 * 3.834, 6)
    expect(3 + coop.reduce((sum, r) => sum + r.count, 0)).toBe(15)
    expect(rows.find(r => r.moveId === '1671_spend_bonus')?.count).toBe(18)
  })

  it('14协同段保留余段：五段真实行按3/3/3/3/2分配，不丢余段', () => {
    const rows = patch(0.5)
    const coop = rows.filter(r => SECILIA_COOP_MOVE_IDS.includes(r.moveId))
    expect(coop.map(r => r.moveId)).toEqual([...SECILIA_COOP_MOVE_IDS])
    expect(coop.map(r => r.count)).toEqual([3, 3, 3, 3, 2])
    expect(coop.reduce((sum, r) => sum + r.count, 0)).toBe(14)
  })
})

describe('塞西莉亚 额外能力·进场能量兜底（build 相位）', () => {
  function runTeamConfig(panel: any, initialEnergyGift = 0) {
    const cfg: any = { initialEnergyGift, panel }
    seciliaMechanic.applyTeamConfig!({ phase: 'build', cfg, characters: [cfg], team: [], settings: {}, slot: 0, agent: null, cinemaLevel: 0, potentialLevel: 0, combatTime: 180 } as any)
    return cfg
  }

  it('正例：额外能力激活 ⇒ initialEnergyGift +60；未激活 ⇒ 0（且 build 相位之外不写）', () => {
    expect(runTeamConfig({ additionalAbilityActive: 1 } as any).initialEnergyGift).toBe(SECILIA_FIELD_ENTRY_ENERGY)
    expect(runTeamConfig({ additionalAbilityActive: 0 } as any).initialEnergyGift ?? 0).toBe(0)
    expect(runTeamConfig(undefined).initialEnergyGift ?? 0).toBe(0)
  })

  it('原文是回复至 60：基础 40 只补 20，已有 70 不再额外加 60', () => {
    expect(runTeamConfig({ additionalAbilityActive: 1 } as any, 40).initialEnergyGift).toBe(60)
    expect(runTeamConfig({ additionalAbilityActive: 1 } as any, 70).initialEnergyGift).toBe(70)
  })

  it('边界：重复调用不累加（seciliaEntryEnergyApplied 防重入），converge 相位不写', () => {
    const cfg: any = { initialEnergyGift: 0, panel: { additionalAbilityActive: 1 } }
    for (let i = 0; i < 3; i++) {
      seciliaMechanic.applyTeamConfig!({ phase: 'build', cfg, characters: [cfg], team: [], settings: {}, slot: 0, agent: null, cinemaLevel: 0, potentialLevel: 0, combatTime: 180 } as any)
    }
    expect(cfg.initialEnergyGift).toBe(SECILIA_FIELD_ENTRY_ENERGY)
    const later: any = { initialEnergyGift: 0, panel: { additionalAbilityActive: 1 } }
    seciliaMechanic.applyTeamConfig!({ phase: 'converge', cfg: later, characters: [later], team: [], settings: {}, slot: 0, agent: null, cinemaLevel: 0, potentialLevel: 0, combatTime: 180 } as any)
    expect(later.initialEnergyGift).toBe(0)
  })

  it('其他来源后到 30 能量：重跑仍按其他来源后的总量补差额，不多发已触发的兜底', () => {
    const cfg: any = { initialEnergyGift: 40, panel: { additionalAbilityActive: 1 } }
    const input = { phase: 'build', cfg, characters: [cfg], team: [], settings: {}, slot: 0, agent: null, cinemaLevel: 0, potentialLevel: 0, combatTime: 180 } as any
    seciliaMechanic.applyTeamConfig!(input)
    expect(cfg.initialEnergyGift).toBe(60)
    cfg.initialEnergyGift += 30
    seciliaMechanic.applyTeamConfig!(input)
    expect(cfg.initialEnergyGift).toBe(70)
  })
})

describe('塞西莉亚 轮末强特事件反馈', () => {
  it('只额外回报强特02与耗点视同强特；普通强特01已在 exCounts，不得重复', () => {
    const feedback = seciliaMechanic.nextRoundFeedback!({
      slot: 0,
      teamResult: { characters: [{ slot: 0, exSpecialCount: 8, seciliaCycle: { ex2Count: 2, spendBonusCount: 3 } }] },
    } as any)
    expect(feedback).toEqual({ seciliaExtraExHitCount: 5 })
  })

  it('缺少循环读数时回报 0，不伪造事件', () => {
    expect(seciliaMechanic.nextRoundFeedback!({ slot: 0, teamResult: { characters: [] } } as any)).toEqual({ seciliaExtraExHitCount: 0 })
  })
})
describe('塞西莉亚 覆盖率滑块（改滑块 ⇒ 结果确实变）', () => {
  function cycleWith(front: number, coop: number) {
    return computeSeciliaCycle({
      exCount: 8, ex2Count: 2, chainCount: 4, ultimateCount: 3,
      battleTime: 180, frontGlanceCoverage: front, coopCoverage: coop,
    })
  }

  it('secilia.frontGlanceCoverage：100% → 50% 时机会池分配从追加强特转向协同普攻（段数确实变）', () => {
    const full = cycleWith(1, 1)
    const half = cycleWith(0.5, 1)
    expect(full.coopSegments).toBe(12)
    expect(half.coopSegments).toBe(14)
    expect(half.coopSegments).not.toBe(full.coopSegments)
  })

  it('secilia.coopCoverage：100% → 0% 时协同段数归零、机会全给追加强特（总获取不变但行构成变了）', () => {
    const full = cycleWith(1, 1)
    const zero = cycleWith(1, 0)
    expect(zero.coopSegments).toBe(0)
    expect(zero.resourceGain).toBeGreaterThan(full.resourceGain)
  })
})
describe('塞西莉亚 强特02 次数来源（applyTeamConfig converge 相位）', () => {
  function converge(cfg: any, extra: Record<string, unknown>) {
    seciliaMechanic.applyTeamConfig!({
      phase: 'converge', cfg, characters: [cfg], team: [], settings: {}, slot: 0, agent: null,
      cinemaLevel: 0, potentialLevel: 0, combatTime: 180, stunCount: 0, countStun: 0,
      teamEnergyConsumed: 0, exCounts: [], ...extra,
    } as any)
  }

  it('同次资源满+失衡不重复：生产取max保守档，sum仅保留为不重叠上界', () => {
    const cfg: any = { slot: 0, exSpecialCount: 0, chainCountPerStun: 1 }
    converge(cfg, { countStun: 2, threads: { postRoundInput: { exCounts: [6], ultimateCounts: [1] } } })
    // 资源=16 ⇒ 6点持有上限下资源入口2次；失衡入口2次。实际重叠时点unknown，执行2而不是4。
    expect(cfg.seciliaEx2Count).toBe(2)
    expect(cfg.seciliaEx2CountUpperBound).toBe(4)
  })

  it('负控：build 相位不写次数（只写能量兜底）；converge 缺 countStun ⇒ 不写（契约没接上 ≠ 0 次）', () => {
    const cfg: any = { slot: 0, panel: { additionalAbilityActive: 0 } }
    seciliaMechanic.applyTeamConfig!({ phase: 'build', cfg, characters: [cfg], team: [], settings: {}, slot: 0, agent: null, cinemaLevel: 0, potentialLevel: 0, combatTime: 180, stunCount: 0, teamEnergyConsumed: 0, exCounts: [] } as any)
    expect(cfg.seciliaEx2Count).toBeUndefined()
    const cfg2: any = { slot: 0, chainCountPerStun: 1 }
    seciliaMechanic.applyTeamConfig!({ phase: 'converge', cfg: cfg2, characters: [cfg2], team: [], settings: {}, slot: 0, agent: null, cinemaLevel: 0, potentialLevel: 0, combatTime: 180, stunCount: 0, teamEnergyConsumed: 0, exCounts: [] } as any)
    expect(cfg2.seciliaEx2Count).toBeUndefined()
  })

  it('边界：零次数 ⇒ 强特02 = 0（副歌、协同、附伤全归零）', () => {
    const cfg: any = { slot: 0, chainCountPerStun: 0 }
    converge(cfg, { countStun: 0, threads: { postRoundInput: { exCounts: [0], ultimateCounts: [0] } } })
    expect(cfg.seciliaEx2Count).toBe(0)
  })
})
