import { describe, expect, it } from 'vitest'
import { MANUAL_BOARD_POINTS } from '@/data/manualBoardData'
import { normalizeBoardState } from '@/composables/manualBoard'
import { datasetFromFreeCompare } from '@/composables/analysis/dataset'
import type { PointScene } from '@/types/configDelta'
import type { PointOverride } from '@/types/pointOverride'
import { deltaPanelsOf } from '@/composables/freeCompare/views'
import type { WorkbenchScenario } from '@/composables/freeCompare/axes'
import type { BoardEvaluation, BoardPoint, ScenarioProvenance } from '@/composables/manualBoard'
import {
  manualBoardDataset,
  manualBoardDeltaPanels,
  manualBoardResultFromPoints,
  manualBoardSeriesSpec,
  manualBoardVariable,
} from '@/composables/manualBoardDataset'

const scene = { base: { source: 'scene' }, delta: { enemy: { hp: 100 } } } as unknown as PointScene
const poolScene = { base: { source: 'pool' }, delta: { enemy: { hp: 200 } } } as unknown as PointScene
const override: PointOverride = {
  id: 'o1', path: 'enemy.hp', value: 200, scope: 'enemy', label: '血量', source: 'user',
}
const provenance: ScenarioProvenance = {
  sceneSource: 'archive',
  slotCodes: { 0: { cinema: 2, wengine: 1 }, 2: { cinema: 0, wengine: 0 } },
  room: {
    boss: { presetId: 'boss', phaseId: 'phase', zoneKey: 'zone' },
    layerSource: 'other',
    layerBoss: { presetId: 'layer', phaseId: 'layer-phase', zoneKey: 'layer-zone' },
    periodCardIndex: 1,
  },
  catalogGeneratedAt: 'catalog-1',
  engineInstanceId: 'worker-1',
  environmentSummary: 'Boss / 第一期',
  declaredOnly: ['declared-only'],
  overrides: [override],
  origin: { presetId: 'boss', phaseId: 'phase', cardIndex: 1, archiveId: 'archive-1' },
}

function evaluation(total: number): BoardEvaluation {
  return {
    metrics: { teamTotalDamage: total, dmgPerSecond: total / 180, stunCount: 2 },
    catalogGeneratedAt: 'catalog-1',
    engineInstanceId: 'worker-1',
    environmentSummary: 'Boss / 第一期',
    declaredOnly: [],
    checks: [],
    coverageViolations: [],
  }
}

function point(id: string, patch: Partial<BoardPoint> = {}): BoardPoint {
  return {
    id,
    mainAgentId: 'main',
    teammates: ['ally-a', 'ally-b'],
    versionNodeId: 'v1',
    label: `队伍 ${id}`,
    dps: 12345,
    dpsDeviation: 0,
    scene,
    evaluation: evaluation(1000),
    provenance,
    params: [],
    adjustments: [],
    derivedFrom: null,
    note: '',
    createdAt: '2026-12-05T00:00:00Z',
    dpsSource: 'engine',
    ...patch,
  }
}

describe('人工记录板 scenario adapter', () => {
  it('版本档去重并保留 unknown；同版本同主 C 的点仍有独立身份', () => {
    const a = point('a')
    const b = point('b', { scenarioId: 'scenario-b' })
    const legacy = point('legacy', { versionNodeId: '', scene: undefined, evaluation: undefined, provenance: undefined })
    expect(manualBoardVariable([a, b, legacy])).toEqual({
      id: 'manualBoardVersion',
      label: '版本',
      kind: 'scenario',
      options: [{ id: 'v1', label: 'v1' }, { id: 'unknown', label: '版本未知' }],
    })
    const sa = manualBoardSeriesSpec(a)
    const sb = manualBoardSeriesSpec(b)
    expect(sa.id).toBe('a')
    expect(sb.id).toBe('scenario-b')
    expect(sa.scenarioId).toBe('a')
    expect(sb.scenarioId).toBe('scenario-b')
    expect(sa.sourcePointId).toBe('a')
    expect(sb.sourcePointId).toBe('b')
    expect(sa.members).toEqual(['main', 'ally-a', 'ally-b'])
  })

  it('优先 poolScene，并完整透传房间、配置码、覆盖与 provenance 来源', () => {
    const spec = manualBoardSeriesSpec(point('p', { poolScene }))
    expect(spec.scenario).toEqual({
      v1: {
        scene: poolScene,
        room: provenance.room,
        slotCodes: provenance.slotCodes,
        overrides: provenance.overrides,
        sceneSource: 'archive',
        origin: provenance.origin,
      },
    })
    expect(Object.values(spec.scenario as Record<string, { scene: PointScene }>)[0]?.scene).toBe(poolScene)
    const legacy = manualBoardSeriesSpec(point('legacy', {
      scene: undefined, poolScene: undefined, evaluation: undefined, provenance: undefined,
    }))
    expect(legacy.scenario).toBeUndefined()
  })
})

describe('人工记录板结果投影', () => {
  it('同版本同主 C 不合并，跨版本缺组合补 null，evaluation 与摘要保持逐点独立', () => {
    const a = point('a', { evaluation: { ...evaluation(1000), environmentSummary: '环境 A' } })
    const b = point('b', { evaluation: { ...evaluation(1200), environmentSummary: '环境 B' } })
    const c = point('c', { mainAgentId: 'other', versionNodeId: 'v2', evaluation: evaluation(900) })
    const result = manualBoardResultFromPoints([a, b, c], 'teamTotalDamage')
    expect(result.levels.map(level => ({ x: level.x, label: level.label }))).toEqual([
      { x: 0, label: 'v1' }, { x: 1, label: 'v2' },
    ])
    expect(result.series.map(row => [row.id, row.sourcePointId, row.values])).toEqual([
      ['a', 'a', [1000, null]],
      ['b', 'b', [1200, null]],
      ['c', 'c', [null, 900]],
    ])
    expect(result.series.map(row => row.environmentSummary)).toEqual(['环境 A', '环境 B', 'Boss / 第一期'])
    expect(result.workbenchEvaluations?.a.map(row => row?.metrics.teamTotalDamage ?? null)).toEqual([1000, null])
    expect(result.evaluations).toBe(0)
    expect(result.skipped).toBe(3)
  })

  it('legacy 无 evaluation 仅 teamTotalDamage 可读人工 dps；其他 Y 与 evaluation 不伪造', () => {
    const legacy = point('legacy', {
      versionNodeId: '', scene: undefined, poolScene: undefined, evaluation: undefined, provenance: undefined,
    })
    const total = manualBoardResultFromPoints([legacy], 'teamTotalDamage')
    expect(total.levels[0]).toMatchObject({ label: '版本未知', x: 0 })
    expect(total.series[0].values).toEqual([12345])
    expect(total.workbenchEvaluations?.legacy).toEqual([null])
    const stun = manualBoardResultFromPoints([legacy], 'stunCount')
    expect(stun.series[0].values).toEqual([null])
    expect(stun.series[0].skipped).toBe(1)
    const withSceneNoEvaluation = point('fresh', { evaluation: undefined })
    expect(manualBoardResultFromPoints([withSceneNoEvaluation], 'teamTotalDamage').series[0].values).toEqual([12345])
    expect(manualBoardResultFromPoints([withSceneNoEvaluation], 'stunCount').series[0].values).toEqual([null])
    const incompleteEvaluation = point('incomplete', {
      evaluation: { ...evaluation(999), metrics: { stunCount: 2 } },
    })
    expect(manualBoardResultFromPoints([incompleteEvaluation], 'teamTotalDamage').series[0].values).toEqual([null])
    expect(manualBoardResultFromPoints([incompleteEvaluation], 'stunCount').series[0].values).toEqual([2])
  })

  it('长表与 delta 直接复用通用单源，零基仍给 null', () => {
    const a = point('a', { evaluation: evaluation(0) })
    const b = point('b', { evaluation: evaluation(1200) })
    const result = manualBoardResultFromPoints([a, b], 'teamTotalDamage')
    expect(manualBoardDataset(result)).toEqual(datasetFromFreeCompare(result))
    expect(manualBoardDataset(result).rows.map(row => row.value)).toEqual([0, 1200])
    expect(manualBoardDeltaPanels(result)).toEqual(deltaPanelsOf(result, 'a'))
    expect(manualBoardDeltaPanels(result)[0].series.map(row => row.values)).toEqual([[null], [null]])
  })

  it('roomApplied=false 沿用原房间，显式房间仍完整透传', () => {
    const preserved = point('preserved', { provenance: { ...provenance, roomApplied: false } })
    const preservedSpec = manualBoardSeriesSpec(preserved).scenario as Record<string, WorkbenchScenario>
    expect(preservedSpec.v1?.room).toBeUndefined()
    const applied = point('applied', { provenance: { ...provenance, roomApplied: true } })
    const appliedSpec = manualBoardSeriesSpec(applied).scenario as Record<string, WorkbenchScenario>
    expect(appliedSpec.v1?.room).toEqual(provenance.room)
  })

  it('全量正式 seed 可规范化、可克隆装配且不丢系列或 legacy DPS', () => {
    const points = normalizeBoardState({ points: MANUAL_BOARD_POINTS }).points
    expect(points).toHaveLength(MANUAL_BOARD_POINTS.length)
    for (const point of points) {
      const spec = manualBoardSeriesSpec(point)
      expect(() => structuredClone(spec)).not.toThrow()
      expect(spec.sourcePointId).toBe(point.id)
      if (point.scene ?? point.poolScene) {
        const scenarios = Object.values(spec.scenario ?? {}) as WorkbenchScenario[]
        expect(scenarios).toHaveLength(1)
        expect(scenarios[0]?.scene.base).toBeTypeOf('object')
        expect(scenarios[0]?.scene.delta).toBeTypeOf('object')
      }
    }
    const result = manualBoardResultFromPoints(points, 'teamTotalDamage')
    expect(result.series).toHaveLength(points.length)
    for (const [index, series] of result.series.entries()) {
      const ownX = result.levels.findIndex(level => level.label === (points[index]?.versionNodeId || '版本未知'))
      expect(ownX).toBeGreaterThanOrEqual(0)
      expect(series.values[ownX], points[index]?.id).not.toBeNull()
    }
  })

  it('未知指标拒绝静默投影', () => {
    expect(() => manualBoardResultFromPoints([point('a')], 'not-a-metric')).toThrow('未知人工记录板指标')
  })
})
