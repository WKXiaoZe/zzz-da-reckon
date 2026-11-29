/**
 * 人工记录板的结构化 scene 判据：记录点能在独立场景重放为各自存储的 DPS。
 */
import { describe, expect, it } from 'vitest'
import { MANUAL_BOARD_POINTS } from '@/data/manualBoardData'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { restoreStateDelta } from '@/composables/configDelta'
import { setupHarness } from '@/test/harness'
import { useConfigStore } from '@/stores/config'
import { normalizeBoardState, pointSceneOf } from '@/composables/manualBoard'

describe('人工记录板点 scene 重放', () => {
  it('规范化保留结构化 scene 与随点存档的预设轴', () => {
    const scene = { base: { team: [] }, delta: { enemy: { hp: 42 } } }
    const state = normalizeBoardState({
      points: [{
        id: 'preset-point', mainAgentId: '1371', scene,
        dps: 100,
        stunProfile: {
          poolDps: 100, coverage: 0.3, axisSource: 'preset',
          axisPreset: { id: 'saved-axis', name: '点上轴', team: ['1371', '1421', '1451'], axes: [{ id: 'saved' }] },
        },
      }],
    })
    const point = state.points[0]!
    expect(point.scene).toEqual(scene)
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

  it('每个点的重放伤害与存储 DPS 相差不超过 1e-6，且不改 UI 现场', async () => {
    await setupHarness([])
    const config = useConfigStore()
    config.setAnomalyOpeningGapSeconds(17)
    const uiBefore = JSON.stringify(config.$state)

    for (const point of MANUAL_BOARD_POINTS) {
      const scene = pointSceneOf(point)
      expect(scene, `${point.id} 缺少可重放现场`).toBeDefined()
      const damage = await withAnalysisScenario(scenario => {
        restoreStateDelta(scenario.config, scene!.base, scene!.delta)
        return scenario.calc.teamTotalDamage.value
      })
      const enemy = (scene!.delta.enemy ?? scene!.base.enemy) as { battleTime?: number }
      const battleTime = enemy.battleTime ?? 0
      expect(battleTime, `${point.id} 必须有有效战斗时间`).toBeGreaterThan(0)
      const replayDps = damage / battleTime
      expect(
        Math.abs(replayDps - point.dps),
        `${point.id}: 重放总伤 ${damage} / ${battleTime}s = ${replayDps} DPS，记录 ${point.dps}`,
      ).toBeLessThanOrEqual(1e-6)
    }

    expect(JSON.stringify(config.$state), '重放不能污染 UI store').toBe(uiBefore)
  }, 600_000)
})
