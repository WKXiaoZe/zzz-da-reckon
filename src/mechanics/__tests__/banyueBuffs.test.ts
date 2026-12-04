import { describe, expect, it } from 'vitest'
import { useCatalogStore } from '@/stores/catalog'
import { useConfigStore } from '@/stores/config'
import { baseConfig, setupBanyueTest } from './banyueTestSetup'

setupBanyueTest()

describe('核心被动·群山如我（hp→贯穿力 0.1/点 = 命破通用公式，不重复叠加）', () => {
  it('sheerForceFlat 只含怒相增益 300×覆盖率（hp×0.1 由引擎通用基底承担）', async () => {
    const catalog = useCatalogStore()
    await catalog.load()
    const config = useConfigStore()
    config.team[0] = { slot: 0, agentId: '1471', cinemaLevel: 0, ...baseConfig } as any
    config.team[1] = { slot: 1, agentId: '', cinemaLevel: 0, ...baseConfig } as any
    config.team[2] = { slot: 2, agentId: '', cinemaLevel: 0, ...baseConfig } as any
    const { computePanelPhases } = await import('@/composables/resourceCalc/panelPhases')
    const p = computePanelPhases(0, config, catalog)!
    // sheerForceFlat = 怒相增益 300（覆盖率1），不含额外 hp×0.1（避免重复计入）
    expect(p.inCombat.sheerForceFlat ?? 0).toBeCloseTo(300, 1)
    // 贯穿力基底 = atk×0.3 + hp×0.1（通用，含核心被动描述）+ sheerForceFlat
    const base = p.inCombat.atk * 0.3 + p.inCombat.hp * 0.1 + (p.inCombat.sheerForceFlat ?? 0)
    expect(base).toBeGreaterThan(0)
  })
})

describe('般岳命座逐项验收（用户口径）', () => {
  async function panelAt(cinema: number) {
    const catalog = useCatalogStore()
    await catalog.load()
    await catalog.loadTeammateBuffs()
    const config = useConfigStore()
    config.team[0] = { slot: 0, agentId: '1471', cinemaLevel: cinema, ...baseConfig } as any
    config.team[1] = { slot: 1, agentId: '', cinemaLevel: 0, ...baseConfig } as any
    config.team[2] = { slot: 2, agentId: '', cinemaLevel: 0, ...baseConfig } as any
    config.syncTeammateBuffsFromTeam()
    const { computePanelPhases } = await import('@/composables/resourceCalc/panelPhases')
    return computePanelPhases(0, config, catalog)!.inCombat as any
  }

  it('C1：10 贯穿增伤区 + 2s 失衡延长（减抗在 teamBuff 已有）', async () => {
    const p0 = await panelAt(0)
    const p1 = await panelAt(1)
    expect(p1.sheerDmgBonus - p0.sheerDmgBonus).toBeCloseTo(10, 1)
    expect(p1.stunDurationBonusSeconds - p0.stunDurationBonusSeconds).toBeCloseTo(2, 1)
  })

  it('C2：怒相增益暴伤/火伤各 +15（回闪 +5 已有独立测试）', async () => {
    const p0 = await panelAt(0)
    const p2 = await panelAt(2)
    expect(p2.critDmg - p0.critDmg).toBeCloseTo(15, 1)
    expect(p2.fireDmg - p0.fireDmg).toBeCloseTo(15, 1)
  })

  it('C4：狮子吼·怒/山摇·怒/倾山/摧岳 +30% 普通增伤区（moveId 级）', async () => {
    const banyueModule = await import('@/mechanics/agents/banyue') as any
    const executions: any[] = []
    for (const id of ['1471016', '1471017', '1471009', '1471010']) {
      executions.push({ moveId: id, moveName: `m${id}`, category: 'special', count: 1, actionTime: 1, comboAlignRatio: 0, totalTime: 1, totalComboAlignTime: 0, energyConsume: 0, totalEnergyConsume: 0, decibelRecovery: 0, totalDecibelRecovery: 0, energyRecovery: 0, totalEnergyRecovery: 0, damageMultiplier: 100, damageMultiplierOverride: true })
    }
    executions.push({ moveId: '1471013', moveName: 'm地动', category: 'special', count: 1, actionTime: 1, comboAlignRatio: 0, totalTime: 1, totalComboAlignTime: 0, energyConsume: 20, totalEnergyConsume: 20, decibelRecovery: 0, totalDecibelRecovery: 0, energyRecovery: 0, totalEnergyRecovery: 0, damageMultiplier: 100, damageMultiplierOverride: true })
    const cfg = { dualCounterCount: 0, blockCount: 0, banyueCinemaLevel: 4 } as any
    banyueModule.banyueMechanic.patchExecutions?.({ cfg, state: {} as any, executions })
    for (const e of executions) {
      if (['1471016', '1471017', '1471009', '1471010'].includes(e.moveId)) {
        expect(e.dmgBonus).toBeCloseTo(30, 1)
      } else {
        expect(e.dmgBonus ?? 0).toBe(0) // 地动不受 C4 加成
      }
    }
  })

  it('本体怒相增益：贯穿+300 / 火伤+36% / 暴伤+36%（覆盖率100% = 永续口径）', async () => {
    const p = await panelAt(0)
    expect(p.sheerForceFlat).toBeCloseTo(300, 1)
    expect(p.fireDmg).toBeGreaterThanOrEqual(36)
    expect(p.critDmg).toBeGreaterThanOrEqual(36)
  })
})

describe('C1 战栗减抗生效（teammate-buffs 1471 组）', () => {
  it('1命时 enemyFireResReduction = 10（0命 = 0）；C1 提升显著高于无减抗', async () => {
    const catalog = useCatalogStore()
    await catalog.load()
    await catalog.loadTeammateBuffs()
    const config = useConfigStore()
    config.team[0] = { slot: 0, agentId: '1471', cinemaLevel: 0, ...baseConfig } as any
    config.team[1] = { slot: 1, agentId: '1481', cinemaLevel: 0, ...baseConfig } as any
    config.team[2] = { slot: 2, agentId: '1451', cinemaLevel: 0, ...baseConfig } as any
    config.syncTeammateBuffsFromTeam()
    const { computePanelPhases } = await import('@/composables/resourceCalc/panelPhases')
    expect(computePanelPhases(0, config, catalog)!.inCombat.enemyFireResReduction ?? 0).toBe(0)
    config.setCinemaLevel(0, 1)
    config.syncTeammateBuffsFromTeam()
    const p1 = computePanelPhases(0, config, catalog)!
    expect(p1.inCombat.enemyFireResReduction).toBe(10)
  })
})
