import { beforeEach, describe, expect, it } from 'vitest'
import { mockStaticFetch, newPinia, setupHarness } from '@/test/harness'
import { useCatalogStore } from '@/stores/catalog'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { baseGoldOf, computeTeamComparePoints } from '@/composables/teamCompare'
import {
  applyBossImpactRoom,
  buildBossImpactTarget,
  computeBossImpact,
} from '@/composables/bossImpact'
import { TRAINING_DUMMY_BOSS, TRAINING_DUMMY_VALUES } from '@/data/trainingDummy'
import type { BossPresetPhase, PhaseBuffCard } from '@/types/bossPreset'
import type { TeamPreset } from '@/types/teamPreset'

beforeEach(() => {
  newPinia()
  mockStaticFetch()
})

const ENV_CARD: PhaseBuffCard = {
  title: '测试环境',
  testOnly: false,
  effects: [{ stat: 'atkPct', value: 20 }],
  unparsed: [],
}

function fixture() {
  const boss = structuredClone(TRAINING_DUMMY_BOSS)
  boss.id = 'impact-fixture'
  boss.name = '分解测试 Boss'
  boss.bodySize = 'small'
  boss.monster = { ...boss.monster, stunTime: 15, stunVuln: 1.25 }
  boss.defaults = {
    ...boss.defaults,
    parryTotal: 3,
    parryNoFollowUpTotal: 2,
    parryDecibelOnlyTotal: 4,
    counterAssistGroups: [4],
    stunGiftRatio: 0.3,
    decibelGift: { slot: 1, amount: 6000 },
  }
  const phase: BossPresetPhase = {
    ...structuredClone(TRAINING_DUMMY_BOSS.phases[0]!),
    phaseId: 'impact-phase',
    label: '测试期',
    defenseExact: 1100,
    defense: 1100,
    stunValue: 20000,
    bossAnomalyCoeff: 1.1,
    damageResistances: { ...TRAINING_DUMMY_BOSS.phases[0]!.damageResistances, fire: 20 },
    layerBuffs: [{
      title: '锐化与异常',
      testOnly: false,
      effects: [
        { stat: 'sharpDmgBonus', value: 20 },
        { stat: 'anomalyDmgBonus', value: 30 },
      ],
      unparsed: ['未解析的关卡原文'],
    }],
  }
  return { boss, phase }
}

const TEST_PRESET: TeamPreset = {
  id: 'impact-team',
  name: '分解测试队',
  team: ['1091', '1511', '1411'],
  wEngines: ['', '', ''],
  goldSteps: [],
  interactions: [],
}

describe('buildBossImpactTarget · 木桩中性场只替换一个输入', () => {
  it('核心属性、逐条关卡 buff、机制与环境牌各自独立，未变化项不重复求值', () => {
    const { boss, phase } = fixture()
    const target = buildBossImpactTarget(boss, phase, [ENV_CARD])
    const byId = new Map(target.factors.map(item => [item.id, item]))
    const neutral = byId.get('environment:0')!
    expect(neutral.phase.defenseExact).toBe(952.8)
    expect(neutral.phase.defense).toBe(TRAINING_DUMMY_BOSS.phases[0]!.defense)
    expect(neutral.phase.layerBuffs).toEqual([])
    expect(neutral.boss.defaults).toEqual(TRAINING_DUMMY_BOSS.defaults)
    expect(neutral.environmentCard).toBe(ENV_CARD)

    const defense = byId.get('enemy:defense')!
    expect(defense.phase.defenseExact).toBe(1100)
    expect(defense.phase.defense).toBe(1100)
    expect(defense.before).toContain('952.8')
    expect(defense.phase.stunValue).toBe(neutral.phase.stunValue)
    expect(defense.boss.monster.stunTime).toBe(neutral.boss.monster.stunTime)
    expect(byId.get('enemy:damageResistances')!.after).toContain('火+20%')
    expect(byId.get('enemy:damageResistances')!.after).not.toContain('2000%')

    const stunTime = byId.get('enemy:stunTime')!
    expect(stunTime.boss.monster.stunTime).toBe(15)
    expect(stunTime.boss.monster.stunVuln).toBe(neutral.boss.monster.stunVuln)
    expect(stunTime.phase.defense).toBe(neutral.phase.defense)

    const layers = target.factors.filter(item => item.group === 'layer')
    expect(layers).toHaveLength(3)
    expect(layers.slice(0, 2).map(item => item.phase.layerBuffs?.[0]?.effects)).toEqual([
      [{ stat: 'sharpDmgBonus', value: 20 }],
      [{ stat: 'anomalyDmgBonus', value: 30 }],
    ])
    expect(layers[2]!.computable).toBe(false)
    expect(layers[2]!.after).toBe('未解析的关卡原文')
    for (const item of target.factors) {
      if (item.group !== 'layer') expect(item.phase.layerBuffs, item.id).toEqual([])
      if (item.group !== 'mechanic') expect(item.boss.defaults, item.id).toEqual(TRAINING_DUMMY_BOSS.defaults)
      if (item.group !== 'environment') expect(item.environmentCard, item.id).toBeUndefined()
    }
    expect(byId.get('mechanic:counterAssistGroups')?.boss.defaults.counterAssistGroups).toEqual([4])
    expect(byId.get('mechanic:stunGiftRatio')?.boss.defaults.stunGiftRatio).toBe(0.3)
    expect(byId.get('mechanic:decibelGift')?.boss.defaults.decibelGift).toEqual({ slot: 1, amount: 6000 })
  })

  it('分解房间保留木桩 952.8 防御，紫光组仍经既有 Boss 入口折算', async () => {
    const { config } = await setupHarness([])
    const { boss, phase } = fixture()
    const target = buildBossImpactTarget(boss, phase, [ENV_CARD])
    const neutral = target.factors.find(item => item.id === 'environment:0')!
    applyBossImpactRoom(config, neutral.boss, neutral.phase)
    expect(config.enemy.defense).toBe(952.8)
    expect(config.enemy.anomalyCoeff).toBe(TRAINING_DUMMY_VALUES.anomalyCoeff)
    expect(config.appliedBoss?.counterAssistGroups).toBeUndefined()

    const purple = target.factors.find(item => item.id === 'mechanic:counterAssistGroups')!
    applyBossImpactRoom(config, purple.boss, purple.phase)
    expect(config.enemy.defense).toBe(952.8)
    expect(config.appliedBoss?.counterAssistGroups).toEqual([4])
    expect(config.bossParryTotals.parryTotal).toBe(1)
    expect(config.bossParryTotals.parryNoFollowUpTotal).toBe(3)
  })
})

describe('computeBossImpact · 真实引擎与既有队伍对比同口径', () => {
  it('未建模原文只展示，不消耗求值也不伪装成 0%', async () => {
    await setupHarness(TEST_PRESET.team.map(agentId => ({ agentId })))
    const catalog = useCatalogStore()
    await catalog.load()
    await catalog.loadTeammateBuffs()
    const { boss, phase } = fixture()
    const result = await withAnalysisScenario(scenario => computeBossImpact(scenario, {
      preset: TEST_PRESET,
      targets: [buildBossImpactTarget(boss, phase)],
      groups: ['layer'],
    }))
    // 木桩 + 完整 Boss + 两条真实效果；unparsed 原文不算第三次。
    expect(result.evaluations).toBe(4)
    const layers = result.rows[0]!.factors
    expect(layers).toHaveLength(3)
    expect(layers[2]!.result).toBeNull()
    expect(layers[2]!.computable).toBe(false)
  }, 120000)

  it('完整 Boss 总伤逐位对齐固定配置散点；未选分组不产生求值', async () => {
    await setupHarness(TEST_PRESET.team.map(agentId => ({ agentId })))
    const catalog = useCatalogStore()
    await catalog.load()
    await catalog.loadTeammateBuffs()
    const { boss, phase } = fixture()
    const target = buildBossImpactTarget(boss, phase, [ENV_CARD])
    const result = await withAnalysisScenario(scenario => computeBossImpact(scenario, {
      preset: TEST_PRESET,
      targets: [target],
      groups: ['enemy'],
    }))
    expect(result.aborted).toBe(false)
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]!.factors.every(item => item.group === 'enemy')).toBe(true)
    expect(result.rows[0]!.factors.filter(item => item.changed).length).toBe(7)
    // 1 次木桩 + 1 次完整 Boss + 防御/失衡上限/失衡时间/失衡易伤/异常系数/伤害抗性/体型。
    expect(result.evaluations).toBe(9)
    const points = await withAnalysisScenario(scenario => {
      // 与分解相同，先从木桩出发，避免夹具初始的 anomalyCoeff=1 成为未声明的隐藏变量。
      applyBossImpactRoom(scenario.config, TRAINING_DUMMY_BOSS, TRAINING_DUMMY_BOSS.phases[0]!)
      return computeTeamComparePoints(scenario, {
      presets: [TEST_PRESET],
      goldLevels: [baseGoldOf(TEST_PRESET)],
      autoEngine: false,
      boss,
      phase,
      buffs: [],
      })
    })
    expect(points).toHaveLength(1)
    expect(result.rows[0]!.full.damage).toBeCloseTo(points[0]!.damage, 6)
    expect(result.rows[0]!.full.dps).toBeCloseTo(points[0]!.damage / 180, 6)
    expect(result.baseline.dps).toBeGreaterThan(0)
    const unchanged = result.rows[0]!.factors.find(item => item.id === 'enemy:stunResistances')!
    expect(unchanged.result?.deltaPct).toBe(0)
  }, 120000)
})
