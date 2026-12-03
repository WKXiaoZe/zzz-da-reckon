import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useConfigStore } from '@/stores/config'
import { useCatalogStore } from '@/stores/catalog'
import { computePanelPhases } from '@/composables/resourceCalc/panelPhases'
import {
  SECILIA_ADDITIONAL_STUN_VULN,
  SECILIA_COOP_MOVE_IDS,
  SECILIA_FIELD_ENTRY_ENERGY,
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

  it('正例：8 次强特01 + 2 次强特02 ⇒ 机会 16 被前奏吃光，副歌 2 窗 × (5s + 2.5s×持有5) = 35s，附伤受持有池约束', () => {
    const cyc = computeSeciliaCycle({
      exCount: 8, ex2Count: 2, chainCount: 4, ultimateCount: 3,
      battleTime: 180, frontGlanceCoverage: 1, coopCoverage: 1,
    })
    // 机会池 = 8 × 2 = 16；两个消费者按需求比例分配（原文未给优先级，见模块文件头近似 7）：
    // 前奏需求 16、协同需求 35 ⇒ 前奏 floor(16×16/51)=5、协同 floor(16×35/51)=10
    expect(cyc.chancePool).toBe(16)
    expect(cyc.followChances).toBe(5) // 执行行也只能用分配后的 5 次，不能再按机会池全量打 16 次
    // 获取 = 8×2(强特) + 5×1(前奏追加) + 4×1(连携) + 3×2(终结) + 10×1(协同) = 41
    expect(cyc.resourceGain).toBe(41)
    expect(cyc.coopSegments).toBe(10)
    expect(cyc.secretChorusEntries).toBe(2)
    expect(cyc.secretChorusSeconds).toBeCloseTo(2 * (5 + 2.5 * 5), 6)
    // 副歌期间新资源进暂存池 ⇒ 每窗可消耗的只有进入时持有的 ≤5 点
    expect(cyc.spendBonusCount).toBe(10)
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
    expect(cyc.spendBonusCount).toBe(5) // 进入时持有 5 点，窗口 17.5s 但可消耗只有 5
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

  it('16 机会只执行 5 追加 + 10 协同段；强特02本体与前台时间同时进账', () => {
    const rows = patch()
    expect(rows.find(r => r.moveId === '1671014')?.count).toBe(5)
    const coop = rows.filter(r => SECILIA_COOP_MOVE_IDS.includes(r.moveId))
    expect(coop.map(r => r.count)).toEqual([2, 2, 2, 2, 2])
    const ex2 = rows.find(r => r.moveId === '1671012')
    expect(ex2?.count).toBe(2)
    expect(ex2?.actionTime).toBeCloseTo(3.834, 6)
    expect(ex2?.totalTime).toBeCloseTo(2 * 3.834, 6)
    expect(5 + coop.reduce((sum, r) => sum + r.count, 0)).toBeLessThanOrEqual(16)
  })

  it('13 协同段保留余段：五段真实行按 3/3/3/2/2 分配，不再 floor 丢 3 段', () => {
    const rows = patch(0.5)
    const coop = rows.filter(r => SECILIA_COOP_MOVE_IDS.includes(r.moveId))
    expect(coop.map(r => r.moveId)).toEqual([...SECILIA_COOP_MOVE_IDS])
    expect(coop.map(r => r.count)).toEqual([3, 3, 3, 2, 2])
    expect(coop.reduce((sum, r) => sum + r.count, 0)).toBe(13)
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
    expect(full.coopSegments).toBe(10)
    expect(half.coopSegments).toBe(13)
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

  it('正例：资源每满 5 点 ⇒ 1 次强特02；每次失衡再给 1 次换入机会（两者相加）', () => {
    const cfg: any = { slot: 0, exSpecialCount: 0, chainCountPerStun: 1 }
    converge(cfg, { countStun: 2, threads: { postRoundInput: { exCounts: [6], ultimateCounts: [1] } } })
    // 资源 = 6×2(强特) + (2×1)(连携按失衡×每失衡1次 = 2) + 1×2(终结) = 16 ⇒ 资源满 3 次；失衡 2 次
    expect(cfg.seciliaEx2Count).toBe(3 + 2)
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
