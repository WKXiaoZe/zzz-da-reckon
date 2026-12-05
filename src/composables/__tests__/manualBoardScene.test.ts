/**
 * 人工记录板的结构化 scene 判据：记录点能在独立场景重放为各自存储的 DPS。
 */
import { describe, expect, it } from 'vitest'
import { MANUAL_BOARD_POINTS } from '@/data/manualBoardData'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { restoreStateDelta } from '@/composables/configDelta'
import { setupHarness } from '@/test/harness'
import { useConfigStore } from '@/stores/config'
import { stunBurstAggregateOf } from '@/core/stunVulnRow'
import { axisBlockReplayRows, normalizeBoardState, pointAxisSceneOf, pointPoolSceneOf, pointSceneOf } from '@/composables/manualBoard'

describe('人工记录板点 scene 重放', () => {
  it('规范化保留结构化 scene 与随点存档的预设轴', () => {
    const scene = { base: { team: [] }, delta: { enemy: { hp: 42 } } }
    const poolScene = { base: { team: [] }, delta: { enemy: { hp: 84 }, useStunAxis: true } }
    const state = normalizeBoardState({
      points: [{
        id: 'preset-point', mainAgentId: '1371', scene, poolScene,
        dps: 100,
        stunProfile: {
          poolDps: 100, coverage: 0.3, axisSource: 'preset',
          axisPreset: { id: 'saved-axis', name: '点上轴', team: ['1371', '1421', '1451'], axes: [{ id: 'saved' }] },
        },
      }],
    })
    const point = state.points[0]!
    expect(point.scene).toEqual(scene)
    expect(point.poolScene).toEqual(poolScene)
    expect(pointPoolSceneOf(point)?.delta).toMatchObject({ enemy: { hp: 84 }, stunAxes: [], stunAxisPlans: [], useStunAxis: false })
    expect(pointSceneOf(point)?.delta).toMatchObject({
      enemy: { hp: 42 }, stunAxes: [{ id: 'saved' }], stunAxisPlans: [], useStunAxis: true,
    })
    expect(normalizeBoardState(JSON.parse(JSON.stringify(state)))).toEqual(state)
  })

  it('过滤无效 scene 与不完整预设轴，不用当前配置补值', () => {
    const state = normalizeBoardState({
      points: [{
        id: 'invalid-point', mainAgentId: '1371', scene: { base: [], delta: {} }, dps: 100,
        stunProfile: {
          poolDps: 100, coverage: 0.3, axisSource: 'preset',
          axisPreset: { id: 'missing-axis', name: '无轴', team: ['1371'], axes: [] },
        },
      }],
    })
    expect(state.points[0]?.scene).toBeUndefined()
    expect(state.points[0]?.stunProfile?.axisSource).toBe('preset')
    expect(state.points[0]?.stunProfile?.axisPreset).toBeUndefined()
    expect(pointSceneOf(state.points[0]!)).toBeUndefined()
  })

  it('正式记录点都携带结构化现场', () => {
    expect(MANUAL_BOARD_POINTS.length).toBeGreaterThan(0)
    for (const point of MANUAL_BOARD_POINTS) {
      expect(point.scene, `${point.id} 必须带 PointScene`).toBeDefined()
      expect(point.scene?.base).toBeTruthy()
      expect(point.scene?.delta).toBeTruthy()
    }
  })

  it('Battle 43 的 48 簇随点 import 不丢失，池/轴 scene 不混用', () => {
    const point = MANUAL_BOARD_POINTS.find(p => p.id === 'feiweidan-b43')!
    const preset = point.stunProfile!.axisPreset!
    expect(preset.note).toContain('2026-11-28/Battle 43')
    expect(preset.note).toContain('1.5s')
    expect(preset.axes!.map(axis => axis.actions.length)).toEqual([18, 17, 13])
    expect(preset.axes!.flatMap(axis => axis.actions)).toHaveLength(48)
    expect(preset.axes!.flatMap(axis => axis.actions).filter(action => action.count === 0)).toHaveLength(5)

    const restored = normalizeBoardState(JSON.parse(JSON.stringify({ points: [point] }))).points[0]!
    expect(restored.stunProfile!.axisPreset).toEqual(preset)
    expect(pointPoolSceneOf(restored)?.delta).toMatchObject({ stunAxes: [], stunAxisPlans: [], useStunAxis: false })
    expect(pointAxisSceneOf(restored)?.delta).toMatchObject({ stunAxes: preset.axes, stunAxisPlans: [], useStunAxis: true })
    expect(pointAxisSceneOf(restored)?.base).toBe(pointPoolSceneOf(restored)?.base)
    expect(pointSceneOf(restored)).toEqual(pointPoolSceneOf(restored))
    expect(Math.abs(restored.dps - point.dps)).toBeLessThanOrEqual(1e-6)
    expect(Math.abs(restored.dpsDeviation - (restored.stunProfile!.axisDps - restored.dps))).toBeLessThanOrEqual(1e-6)
  })

  it('每个点的重放伤害与存储 DPS 相差不超过 1e-6，且不改 UI 现场', async () => {
    await setupHarness([])
    const config = useConfigStore()
    config.setAnomalyOpeningGapSeconds(17)
    const uiBefore = JSON.stringify(config.$state)

    for (const point of MANUAL_BOARD_POINTS) {
      const scene = pointSceneOf(point)
      expect(scene, `${point.id} 缺少可重放现场`).toBeDefined()
      const replay = await withAnalysisScenario(scenario => {
        restoreStateDelta(scenario.config, scene!.base, scene!.delta)
        return {
          damage: scenario.calc.teamTotalDamage.value,
          coverage: stunBurstAggregateOf(scenario.calc.damagePoolRows.value).baseWeightedCoverage,
        }
      })
      const damage = replay.damage
      const enemy = (scene!.delta.enemy ?? scene!.base.enemy) as { battleTime?: number }
      const battleTime = enemy.battleTime ?? 0
      expect(battleTime, `${point.id} 必须有有效战斗时间`).toBeGreaterThan(0)
      const replayDps = damage / battleTime
      expect(
        Math.abs(replayDps - point.dps),
        `${point.id}: 重放总伤 ${damage} / ${battleTime}s = ${replayDps} DPS，记录 ${point.dps}`,
      ).toBeLessThanOrEqual(1e-6)
      if (point.stunProfile) {
        expect(Math.abs(replay.coverage - point.stunProfile.coverage),
          `池覆盖率实际 ${replay.coverage} / 存档 ${point.stunProfile.coverage}`,
        ).toBeLessThanOrEqual(1e-12)
      }
    }

    expect(JSON.stringify(config.$state), '重放不能污染 UI store').toBe(uiBefore)
  }, 600_000)

  it('菲欧妮 Battle 43 的 48 簇轴独立重放，误差 ≤1e-6 且 UI store 不变', async () => {
    await setupHarness([])
    const config = useConfigStore()
    config.setAnomalyOpeningGapSeconds(17)
    const uiBefore = JSON.stringify(config.$state)
    const point = MANUAL_BOARD_POINTS.find(p => p.id === 'feiweidan-b43')!
    const scene = pointAxisSceneOf(point)
    expect(scene).toBeDefined()
    const replay = await withAnalysisScenario(scenario => {
      restoreStateDelta(scenario.config, scene!.base, scene!.delta)
      const damage = scenario.calc.teamTotalDamage.value
      return {
        damage,
        coverage: stunBurstAggregateOf(scenario.calc.damagePoolRows.value).baseWeightedCoverage,
        axisDetails: scenario.calc.stunAxisResult.value?.axisDetails,
        traversal: scenario.calc.stackTraversalResult.value,
      }
    })
    const blocks = axisBlockReplayRows(point.stunProfile!.axisPreset, replay.traversal)
    expect(blocks).toHaveLength(48)
    expect(blocks.filter(row => row.status === 'zero')).toHaveLength(5)
    expect(blocks.filter(row => row.status === 'skipped')).toEqual([
      expect.objectContaining({ window: 3, slot: 2, moveId: '1581016', skippedReasons: expect.arrayContaining(['decibel']) }),
    ])
    expect(blocks.filter(row => row.status === 'executed').length).toBeGreaterThan(0)
    const battleTime = 180
    const replayDps = replay.damage / battleTime
    expect(Math.abs(replayDps - point.stunProfile!.axisDps),
      '48 簇轴总伤 ' + replay.damage + ' / 180s，存档 ' + point.stunProfile!.axisDps,
    ).toBeLessThanOrEqual(1e-6)
    expect(replay.damage).not.toBe(point.dps * 180)
    expect(Math.abs(replay.coverage - point.stunProfile!.axisBaseCoverage!),
      `轴覆盖率实际 ${replay.coverage} / 存档 ${point.stunProfile!.axisBaseCoverage!}`,
    ).toBeLessThanOrEqual(1e-12)
    expect(replay.axisDetails).toHaveLength(3)
    expect(replay.traversal?.windowTrace).toHaveLength(3)
    expect(replay.traversal?.skipped).toEqual(expect.arrayContaining([
      expect.objectContaining({ slot: 2, moveId: '1581016', reason: 'decibel', window: 2 }),
    ]))
    expect(JSON.stringify(config.$state)).toBe(uiBefore)
  }, 600_000)
})
