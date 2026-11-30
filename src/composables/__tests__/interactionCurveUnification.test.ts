import { afterEach, describe, expect, it, vi } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import {
  applyTimeWeightAllocation,
  DEEP_TIME_WEIGHT_STRATEGY_ID,
  INTERACTION_OPTIMUM_STRATEGY_ID,
  TIME_WEIGHT_STRATEGIES,
  type TimeWeightAllocationContext,
  type TimeWeightAllocationResult,
} from '@/composables/timeWeightAllocation'
import { INTERACTION_OPTIMUM_STRATEGY_ID as OPTIMUM_ID } from '@/composables/interactionOptimum'
import { applyInteractionKnob, climbDifficultyLadder, type LadderCtx, type LadderSnapshot } from '@/composables/difficultyLadder'
import { INTERACTION_COUNT_KEYS } from '@/composables/interactionControls'
import { COMBO_ALIGN_ABSORB_RATIO_SETTING, DEFAULT_COMBO_ALIGN_ABSORB_RATIO } from '@/data/resourceDefaults'
import { captureWeightedStunCoverage } from '@/composables/difficultyCurve'

const TEAM = ['1611', '1141', '1211'] as [string, string, string]

async function makeCtx(team = TEAM): Promise<LadderCtx> {
  const { config } = await setupHarness(team.map(agentId => ({ agentId })), {
    recommendedBuild: true,
    productionBasicWeights: true,
  })
  return { config, calc: useResourceCalc(), absorbCap: 0.31 }
}

function strategyOf(id: string) {
  const strategy = TIME_WEIGHT_STRATEGIES.find(s => s.id === id)
  if (!strategy) throw new Error(`missing strategy: ${id}`)
  return strategy
}

function fakeResult(ctx: TimeWeightAllocationContext): TimeWeightAllocationResult {
  return {
    strategyId: OPTIMUM_ID,
    weights: ctx.configStore.team.map(c => c.basicAttackTimeWeight),
    damage: 0,
    applied: false,
  }
}

function interactionTotal(config: LadderCtx['config']): number {
  return config.team.reduce((sum, row) => sum + INTERACTION_COUNT_KEYS
    .reduce((n, field) => n + Math.max(0, Number(row[field] ?? 0)), 0), 0)
}

afterEach(() => vi.restoreAllMocks())

describe('难度曲线统一交互策略契约', () => {
  it('②③的 joint 档与直接调用统一策略收到相同输入，且不触达旧策略', async () => {
    const ctx = await makeCtx()
    const optimum = vi.spyOn(strategyOf(OPTIMUM_ID), 'allocate')
    const oldJoint = vi.spyOn(strategyOf(DEEP_TIME_WEIGHT_STRATEGY_ID), 'allocate')
    const seen: Array<{ state: string; options: TimeWeightAllocationContext['interactionOptions'] }> = []
    optimum.mockImplementation(call => {
      seen.push({
        state: JSON.stringify({
          team: call.configStore.team,
          axis: call.configStore.getAxisState(),
          align: call.configStore.getComboAlignState(),
          settings: call.configStore.mechanicSettings,
        }),
        options: call.interactionOptions,
      })
      return fakeResult(call)
    })

    applyInteractionKnob(ctx, 'joint')
    const directOptions = { maximizeNetGains: false, exhaustiveSearch: true, absorbCap: 0.31 }
    applyTimeWeightAllocation({ calc: ctx.calc, configStore: ctx.config, interactionOptions: directOptions }, INTERACTION_OPTIMUM_STRATEGY_ID)

    expect(oldJoint).not.toHaveBeenCalled()
    expect(seen).toHaveLength(2)
    expect(seen[0]).toEqual({ state: seen[1]!.state, options: directOptions })
  })

  it.each(['optimum', 'slotLadder'] as const)('④ %s 仍拉满净收益并保留完整远邻扫描', async knob => {
    const ctx = await makeCtx()
    const optimum = vi.spyOn(strategyOf(OPTIMUM_ID), 'allocate').mockImplementation(fakeResult)

    applyInteractionKnob(ctx, knob)

    expect(optimum).toHaveBeenCalledOnce()
    expect(optimum.mock.calls[0]![0].interactionOptions).toEqual({
      maximizeNetGains: true,
      exhaustiveSearch: true,
      absorbCap: 0.31,
    })
  })

  it('① zero 只清既有交互字段，不调用搜索也不污染轴/合轴/权重', async () => {
    const ctx = await makeCtx()
    const { config } = ctx
    const optimum = vi.spyOn(strategyOf(OPTIMUM_ID), 'allocate')
    for (let slot = 0; slot < 3; slot++) {
      for (const field of INTERACTION_COUNT_KEYS) config.setActionCount(slot, field, 2)
    }
    config.setComboAlignOverride(0, 'basic_attack', 0.37)
    config.setMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, 0.23)
    const unrelatedBefore = JSON.stringify({
      weights: config.team.map(c => c.basicAttackTimeWeight),
      axis: config.getAxisState(),
      align: config.getComboAlignState(),
      absorb: config.getMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, DEFAULT_COMBO_ALIGN_ABSORB_RATIO),
    })

    const result = applyInteractionKnob(ctx, 'zero')

    expect(result).toBeNull()
    expect(optimum).not.toHaveBeenCalled()
    expect(interactionTotal(config)).toBe(0)
    expect(JSON.stringify({
      weights: config.team.map(c => c.basicAttackTimeWeight),
      axis: config.getAxisState(),
      align: config.getComboAlignState(),
      absorb: config.getMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, DEFAULT_COMBO_ALIGN_ABSORB_RATIO),
    })).toBe(unrelatedBefore)
  })

  it('策略异常后恢复交互、权重、轴、合轴与吸收率，并继续抛出原错误', async () => {
    const ctx = await makeCtx()
    const { config } = ctx
    config.setComboAlignOverride(0, 'basic_attack', 0.37)
    config.setMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, 0.23)
    const before = JSON.stringify({
      interactions: config.team.map(row => INTERACTION_COUNT_KEYS.map(field => row[field])),
      weights: config.team.map(c => c.basicAttackTimeWeight),
      axis: config.getAxisState(),
      align: config.getComboAlignState(),
      absorb: config.getMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, DEFAULT_COMBO_ALIGN_ABSORB_RATIO),
    })
    vi.spyOn(strategyOf(OPTIMUM_ID), 'allocate').mockImplementation(call => {
      call.configStore.setActionCount(0, 'parryCount', 9)
      call.configStore.setActionCount(0, 'basicAttackTimeWeight', 8)
      call.configStore.setComboAlignOverride(0, 'basic_attack', 0.91)
      call.configStore.setMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, 0.87)
      call.configStore.setAxisState({ stunAxes: [], stunAxisPlans: [], useStunAxis: !config.useStunAxis })
      throw new Error('curve-search-boom')
    })

    expect(() => applyInteractionKnob(ctx, 'joint')).toThrow('curve-search-boom')
    expect(JSON.stringify({
      interactions: config.team.map(row => INTERACTION_COUNT_KEYS.map(field => row[field])),
      weights: config.team.map(c => c.basicAttackTimeWeight),
      axis: config.getAxisState(),
      align: config.getComboAlignState(),
      absorb: config.getMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, DEFAULT_COMBO_ALIGN_ABSORB_RATIO),
    })).toBe(before)
  })
})

describe('难度曲线统一策略代表队聚焦读数', () => {
  it.each([
    ['1611', '1141', '1211'],
    ['1461', '1521', '1491'],
  ] as [string, string, string][])('%s-%s-%s 四档共用策略且保留读数', async (...team) => {
    const ctx = await makeCtx(team)
    const { config, calc } = ctx
    const optimum = vi.spyOn(strategyOf(OPTIMUM_ID), 'allocate')
    const capture = (): LadderSnapshot => {
      const interactions = interactionTotal(config)
      return {
        counts: { 失衡: calc.stunPoolResult.value?.stunCount ?? 0 },
        dmgBySource: {},
        weightedStunCoverage: captureWeightedStunCoverage(calc),
        overflow: calc.resourceResult.value?.convergence.timeTruncatedSeconds ?? 0,
        interactionsFilled: interactions,
        interactionsPlayed: interactions,
      }
    }

    const ladder = climbDifficultyLadder(ctx, team, { capture, axisScanSteps: 4 })
    const calls = optimum.mock.calls.map(call => call[0].interactionOptions)
    const readings = optimum.mock.results.map((result, index) => {
      if (result.type !== 'return') throw result.value
      return {
        maximizeNetGains: calls[index]?.maximizeNetGains,
        evaluations: result.value.evaluations,
        elapsedMs: result.value.elapsedMs,
      }
    })
    const points = ladder.points.map(point => ({
      point: point.point,
      damageM: +(point.dmg / 1e6).toFixed(3),
      interactions: point.interactionsFilled,
      absorb: point.knobs.absorb,
      axis: point.axis.kind,
    }))
    console.log('CURVE_UNIFICATION', JSON.stringify({ team, points, readings }))

    expect(calls.length).toBeGreaterThanOrEqual(2)
    expect(calls.every(options => options?.exhaustiveSearch === true)).toBe(true)
    expect(calls[0]?.maximizeNetGains).toBe(false)
    const firstMax = calls.findIndex(options => options?.maximizeNetGains === true)
    expect(firstMax).toBeGreaterThanOrEqual(1)
    expect(calls.slice(0, firstMax).every(options => options?.maximizeNetGains === false)).toBe(true)
    expect(calls.slice(firstMax).every(options => options?.maximizeNetGains === true)).toBe(true)
    expect(readings.every(reading => typeof reading.evaluations === 'number' && typeof reading.elapsedMs === 'number')).toBe(true)
    expect(points[0]).toMatchObject({ point: 'baseline', interactions: 0 })
    expect(points.at(-1)?.point).toBe('max')
  }, 900000)
})
