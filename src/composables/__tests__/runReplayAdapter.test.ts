import { afterEach, describe, expect, it, vi } from 'vitest'
import { setupHarness, TRAINING_DUMMY_ENEMY } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import {
  adaptRunReplay,
  applyRunReplayToConfigStore,
  assertRunReplayCalculatorReady,
  deriveRunReplayPanels,
  RunReplayModeledRejectionError,
  summarizeAnomalySegmentCoverage,
  type CalculatorConfigPackage,
  type ReplayCharacterInput,
} from '@/composables/runReplayAdapter'

const neutralResistances = {
  physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, frostfire: 0, auricInk: 0, wind: 0,
}

function character(slot = 0): ReplayCharacterInput {
  return {
    slot,
    agentId: '1611',
    cinemaLevel: 0,
    potentialLevel: null,
    potentialEnabled: false,
    wEngineId: '14161',
    wEngineModLevel: 1,
    driveDisc: {
      fourPieceSetId: '34200',
      twoPieceSetId: '31100',
      thirdTwoPieceSetId: null,
      mainStats: { 4: 'critRate', 5: 'penRatio', 6: 'defPct' },
      subStatAllocation: { critRate: 3 },
    },
  }
}

function config(): CalculatorConfigPackage {
  return {
    format: 'calculator-config/1',
    replayFormat: 'calculator-replay/1',
    EnemyConfig: {
      ...TRAINING_DUMMY_ENEMY,
      kind: 'unknown',
      damageResistances: { ...neutralResistances },
      stunResistances: { ...neutralResistances },
      anomalyResistances: { ...neutralResistances },
      defReduction: { deliverAs: 'perRow', perRowPath: 'enemy.observed.defReductionPerRow' },
    },
    GlobalBuffRow: [],
    CharacterConfig: [character()],
    nullPolicy: { rejectOnModeled: [] },
  }
}

const battle16Team = [
  {
    slot: 0, agentId: '1611', cinemaLevel: 0, potentialLevel: null, potentialEnabled: false,
    wEngineId: '14161', wEngineModLevel: 1,
    driveDisc: {
      fourPieceSetId: '34200', twoPieceSetId: '31100', thirdTwoPieceSetId: null,
      mainStats: { 4: 'critRate', 5: 'penRatio', 6: 'defPct' },
      subStatAllocation: { penFlat: 8, defPct: 17, anomalyProficiency: 3, critRate: 23, defFlat: 5, atkPct: 1, hpFlat: 1, atkFlat: 2 },
    },
  },
  {
    slot: 1, agentId: '1621', cinemaLevel: 0, potentialLevel: null, potentialEnabled: false,
    wEngineId: '13005', wEngineModLevel: 5,
    driveDisc: {
      fourPieceSetId: '34400', twoPieceSetId: '33400', thirdTwoPieceSetId: null,
      mainStats: { 4: 'critRate', 5: 'penRatio', 6: 'energyRegen' },
      subStatAllocation: { penFlat: 2, critRate: 20, critDmg: 9, atkPct: 6, hpPct: 2, anomalyProficiency: 1, hpFlat: 1, defFlat: 2 },
    },
  },
  {
    slot: 2, agentId: '1211', cinemaLevel: 6, potentialLevel: 6, potentialEnabled: true,
    wEngineId: '14121', wEngineModLevel: 5,
    driveDisc: {
      fourPieceSetId: '33400', twoPieceSetId: '31100', thirdTwoPieceSetId: null,
      mainStats: { 4: 'critRate', 5: 'penRatio', 6: 'energyRegen' },
      subStatAllocation: { atkPct: 11, anomalyProficiency: 6, penFlat: 7, critDmg: 14, critRate: 6, defFlat: 1, atkFlat: 3, hpFlat: 2, defPct: 1 },
    },
  },
] as ReplayCharacterInput[]

afterEach(() => vi.unstubAllGlobals())

describe('runReplayAdapter 三态与 null 契约', () => {
  it('① observed 直接用、derived 标反解值、modeled 标假设值并保留 affectedRows', () => {
    const pkg = config()
    pkg.EnemyConfig.hp = { value: 123456, source: 'observed' }
    pkg.EnemyConfig.defense = { value: 2816, source: 'derived', affectedRows: 1527 }
    pkg.EnemyConfig.bodySize = { value: 'large', source: 'modeled', assumption: 'dummy', affectedRows: 3 }
    pkg.EnemyConfig.stunVuln = { value: null, source: 'modeled', assumption: 'unknown', affectedRows: 9 }

    const result = adaptRunReplay(pkg)
    expect(result.enemy.hp).toBe(123456)
    expect(result.enemy.defense).toBe(2816)
    expect(result.enemy.bodySize).toBe('large')
    expect(result.enemy.stunVuln).toBeNull()
    expect(result.provenance).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'hp', source: 'observed', label: '实测值' }),
      expect.objectContaining({ path: 'defense', source: 'derived', label: '反解值', affectedRows: 1527 }),
      expect.objectContaining({ path: 'bodySize', source: 'modeled', label: '假设值', affectedRows: 3, assumption: 'dummy' }),
    ]))
  })

  it('② rejectOnModeled 只拒绝 modeled，且错误带路径与 affectedRows', () => {
    const pkg = config()
    pkg.nullPolicy = { rejectOnModeled: ['bodySize'] }
    pkg.EnemyConfig.bodySize = { value: 'large', source: 'modeled', assumption: 'dummy', affectedRows: 1745 }
    expect(() => adaptRunReplay(pkg)).toThrowError(RunReplayModeledRejectionError)
    try {
      adaptRunReplay(pkg)
      expect.unreachable()
    } catch (error) {
      expect(error).toMatchObject({ issues: [expect.objectContaining({ path: 'bodySize', affectedRows: 1745 })] })
    }

    pkg.EnemyConfig.bodySize = { value: 'large', source: 'observed' }
    expect(adaptRunReplay(pkg).enemy.bodySize).toBe('large')
  })

  it('②b config-only 的 rejectOnModeled 同样拒绝真实包形态', () => {
    const pkg = config()
    pkg.nullPolicy = { rejectOnModeled: ['bodySize'] }
    pkg.EnemyConfig.bodySize = 'large'
    expect(() => adaptRunReplay(pkg)).toThrow(/bodySize.*假设值.*rejectOnModeled/)
    try {
      adaptRunReplay(pkg, {
        format: 'calculator-replay/1',
        meta: { provenance: { modeled: ['enemy.bodySize'] } },
        openGaps: [{ message: 'modeled value at enemy.bodySize with a non-identifiable split', affectedRows: 1745 }],
      })
      expect.unreachable()
    } catch (error) {
      expect(error).toMatchObject({ issues: [expect.objectContaining({ path: 'bodySize', affectedRows: 1745, assumption: expect.stringContaining('enemy.bodySize') })] })
    }
  })

  it('③ null 不变成满潜能、木桩防御或默认抗性，入引擎前显式拒绝未知', () => {
    const pkg = config()
    pkg.EnemyConfig.defense = null
    pkg.EnemyConfig.damageResistances = { ...neutralResistances, ice: { value: null, source: 'modeled', affectedRows: 4 } }
    pkg.CharacterConfig[0].skillLevels = [12, 12, 12, 12, 12, 7, 12]

    const result = adaptRunReplay(pkg)
    expect(result.enemy.defense).toBeNull()
    expect(result.enemy.damageResistances).toMatchObject({ ice: null, fire: 0 })
    expect(result.team[0].potentialLevel).toBeNull()
    expect(result.team[0].potentialEnabled).toBe(false)
    expect(result.team[0].driveDisc.thirdTwoPieceSetId).toBeNull()
    expect(result.team[0].skillLevels).toEqual([12, 12, 12, 12, 12, 7, 12])
    expect(result.inputGaps.join('\n')).toContain('无逐技能等级配置通道')
    expect(() => assertRunReplayCalculatorReady(result)).toThrow(/enemy.defense.*damageResistances.ice|damageResistances.ice.*enemy.defense/)
  })

  it('④ defReduction 保持 perRow，不取 candidates、不平均、不写成 EnemyConfig 常数', () => {
    const pkg = config()
    pkg.EnemyConfig.defReduction = { identifiable: false, perRowDerivable: true, candidates: [0, 54.01, 74.5], deliverAs: 'perRow', spread: 74.5 }
    const rows = [
      { seq: 1, defReduction: 0, defBase: 952.8 },
      { seq: 2, defReduction: 54.01, defBase: 952.8 },
      { seq: 3, defReduction: null, defBase: 952.8 },
    ]
    const result = adaptRunReplay(pkg, { format: 'calculator-replay/1', enemy: { observed: { defReductionPerRow: rows } } })
    expect(result.defReductionPerRow).toEqual(rows)
    expect(result.defReductionPerRow).not.toBe(rows)
    expect(result.enemy.defReduction).toMatchObject({ deliverAs: 'perRow', candidates: [0, 54.01, 74.5] })
    expect(result.enemy).not.toHaveProperty('defReduction.value')
  })
})

describe('runReplayAdapter 2026-11-27 enemy 三块与覆盖率', () => {
  it('⑥ anomaly.base external：fraction -> 百分比，带 source；标定窗口只记 gap', () => {
    const pkg = config()
    pkg.EnemyConfig.anomalyBase = {
      state: 'external', value: 0.2, source: 'public table: boss 2.1', window: null,
      confidence: 'medium', unit: 'fraction', use: 'calculator-input',
    }
    pkg.EnemyConfig.resistanceModifiers = [{ modifier: 'AbnormalResistDeltaModifier_201_Suit_Ability_50431300', use: 'calibration-evidence' }]
    pkg.EnemyConfig.anomalyCoverage = { ratio: 0.797 }
    const result = adaptRunReplay(pkg)
    expect(result.enemy.anomalyResistances).toMatchObject({ physical: 20, fire: 20, wind: 20 })
    expect(result.enemy).not.toHaveProperty('anomalyBase')
    expect(result.enemy).not.toHaveProperty('resistanceModifiers')
    expect(result.provenance).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'anomalyBase', source: 'external', label: '外注值' }),
    ]))
    expect(result.inputGaps.join('\n')).toContain('标定证据')
    expect(() => assertRunReplayCalculatorReady(result)).not.toThrow()
  })

  it('⑦ anomaly.base unavailable：保留 null，不报错、不当 0', async () => {
    const pkg = config()
    pkg.EnemyConfig.anomalyBase = {
      state: 'unavailable', value: null, source: null, window: null, confidence: null,
      unit: 'fraction', use: 'calculator-input', reason: 'no capture column carries enemy anomaly RES',
    }
    const result = adaptRunReplay(pkg)
    expect(result.enemy.anomalyResistances).toBeNull()
    expect(result.inputGaps.join('\n')).toContain('unavailable')
    expect(() => assertRunReplayCalculatorReady(result)).not.toThrow()

    const { config: store } = await setupHarness([])
    store.setResistance('anomaly', 'fire', 33)
    applyRunReplayToConfigStore(result, store)
    // 未知值不写表：不是把 33 变成 0，也不是把 0 当实测。
    expect(store.enemy.anomalyResistances.fire).toBe(33)
  })

  it('⑧ discEffectCoverages 覆盖 31300 4pc 覆盖率，单位 0..100', async () => {
    const pkg = config()
    pkg.discEffectCoverages = { effect_freedom_blues_4pc_anomaly_res: 79.7, other_effect: 150 }
    const result = adaptRunReplay(pkg)
    expect(result.discEffectCoverages).toEqual({
      effect_freedom_blues_4pc_anomaly_res: 79.7,
      other_effect: 100,
    })
    const { config: store } = await setupHarness([])
    applyRunReplayToConfigStore(result, store)
    expect(store.getDiscEffectCoverage('effect_freedom_blues_4pc_anomaly_res')).toBe(79.7)
  })

  it('⑩ 覆盖率必须按 element 取：segments 只有 Fire，ratio 是全属性并集', () => {
    const pkg = config()
    pkg.EnemyConfig.resistanceModifiers = [{
      modifier: 'AbnormalResistDeltaModifier_201_Suit_Ability_50431300',
      holder: 'enemy (main)',
      segments: [
        { element: 'Fire', valuePct: -20, from_s: 12.953, to_s: 112.953, durationS: 100 },
        { element: 'Fire', valuePct: -20, from_s: 116.562, to_s: 221.061, durationS: 104.499 },
      ],
    }]
    pkg.EnemyConfig.anomalyCoverage = { windowSeconds: 204.499, battleSeconds: 256.6, ratio: 0.796956 }
    const result = adaptRunReplay(pkg)
    const summary = summarizeAnomalySegmentCoverage(pkg.EnemyConfig)
    // 逐属性：只有 Fire，其它属性连键都不存在（= 覆盖 0，不是「等于并集」）
    expect(Object.keys(summary.perElement)).toEqual(['Fire'])
    expect(summary.perElement.Fire.seconds).toBeCloseTo(204.499, 3)
    expect(summary.perElement.Fire.share!).toBeCloseTo(0.796956, 5)
    expect(summary.perElement).not.toHaveProperty('Wind')
    expect(summary.unionRatio).toBeCloseTo(0.796956, 6)
    // 措辞必须把「并集」与「本属性覆盖」分开，避免把 79.7% 当风属性的减抗覆盖
    const gap = result.inputGaps.join('\n')
    expect(gap).toContain('Fire')
    expect(gap).toContain('全属性并集')
    expect(gap).toContain('不得套用')
  })

  it('⑨ 只有标定窗口、没有 base：记录 gap，不得把窗口当输入', () => {
    const pkg = config()
    pkg.EnemyConfig.resistanceModifiers = [{ modifier: 'AbnormalResistDeltaModifier_201_Suit_Ability_50431300' }]
    pkg.EnemyConfig.anomalyCoverage = { ratio: 0.862 }
    const result = adaptRunReplay(pkg)
    expect(result.enemy).not.toHaveProperty('resistanceModifiers')
    expect(result.inputGaps.join('\n')).toContain('不是计算器输入')
    expect(result.enemy.anomalyResistances).toMatchObject({ fire: 0, wind: 0 })
  })
})

describe('runReplayAdapter catalog 与引擎集成', () => {
  it('③b PanelValues 由 CharacterConfig+catalog 推导，null+false 不走满潜能默认', async () => {
    const { catalog } = await setupHarness([])
    const pkg = config()
    const result = adaptRunReplay(pkg)
    if (!catalog.catalog) throw new Error('catalog 未加载')
    const panels = deriveRunReplayPanels(result.team, catalog.catalog)
    expect(panels).toHaveLength(1)
    expect(panels[0].outOfCombat.potentialLevel).toBe(1)
    expect(panels[0].outOfCombat.atk).toBeGreaterThan(0)
    expect(result.team[0].potentialLevel).toBeNull()
  })

  it('⑤ 导入 Battle16 配装后 teamTotalDamage 与 replay.summary.totalDamage 同数量级', async () => {
    const { config: store } = await setupHarness([])
    const pkg = config()
    pkg.EnemyConfig = {
      ...pkg.EnemyConfig,
      hp: 3347324928,
      defense: 2816,
      stunValue: 17582.7,
      stunTime: 12.4106,
      stunVuln: 1.8,
      battleTime: 212.1,
      bodySize: { value: 'large', source: 'observed' },
    }
    pkg.nullPolicy = { rejectOnModeled: ['bodySize'] }
    pkg.CharacterConfig = battle16Team
    const replayTotal = 108052361

    const adapted = adaptRunReplay(pkg)
    applyRunReplayToConfigStore(adapted, store)
    store.syncTeammateBuffsFromTeam()
    expect(store.team[0].potentialLevel).toBeNull()
    expect(store.team[0].potentialEnabled).toBe(false)
    expect(store.team[0].driveDisc.thirdTwoPieceSetId).toBeNull()

    const calc = useResourceCalc()
    const total = calc.teamTotalDamage.value
    expect(Number.isFinite(total)).toBe(true)
    expect(total).toBeGreaterThan(0)
    expect(Math.abs(Math.log10(total / replayTotal))).toBeLessThan(1)
  }, 30_000)
})