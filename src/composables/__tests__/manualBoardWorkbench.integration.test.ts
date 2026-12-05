/**
 * P2 人工对账操作台集成判据：旧点只读、clone 独立、通用双图投影与有效求值保存门。
 * 引擎本身由核心测试覆盖；这里用完整 BoardEvaluation 轻 mock 验证 UI 提升边界，不另造算法。
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { setupHarness } from '@/test/harness'
import { captureState } from '@/composables/configDelta'
import { cloneConfigState } from '@/composables/analysisScenario'
import { normalizeBoardState, type BoardEvaluation, type BoardPoint, type ScenarioProvenance } from '@/composables/manualBoard'
import { manualBoardDeltaPanels, manualBoardResultFromPoints, manualBoardVariable } from '@/composables/manualBoardDataset'
import { METRICS, TOTAL_KEY, type MetricVector } from '@/composables/freeCompare/metrics'
import type { FreeCompareResult } from '@/composables/freeCompare/engine'
import type { PointScene } from '@/types/configDelta'
import type { EvaluateWorkbenchPointResult } from '@/composables/pointRecompute'
import {
  cloneManualBoardScenario,
  saveManualBoardDerivedCell,
  withManualBoardRoom,
  withUniformManualBoardCodes,
  workbenchCellForSave,
} from '@/components/manualBoard/WorkbenchParams.vue'
import { formatSetupCode } from '@/utils/setupCode'
import type { SaveDerivedPointInput } from '@/stores/manualBoard'

let scene: PointScene
beforeAll(async () => {
  const { config } = await setupHarness([{ agentId: '1011' }, '', ''])
  scene = { base: captureState(config), delta: {} }
})

function provenance(): ScenarioProvenance {
  return {
    sceneSource: 'archive',
    slotCodes: { 0: { cinema: 0, wengine: 1 }, 1: { cinema: 0, wengine: 1 }, 2: { cinema: 0, wengine: 1 } },
    room: { boss: null, layerSource: null, layerBoss: null, periodCardIndex: null },
    catalogGeneratedAt: 'test-catalog',
    engineInstanceId: 'test-engine',
    environmentSummary: '训练木桩',
    declaredOnly: [],
    overrides: [],
  }
}
function evaluation(): BoardEvaluation {
  return {
    metrics: { ...Object.fromEntries(METRICS.map((metric, index) => [metric.id, 100 + index])), [TOTAL_KEY]: 100 } as MetricVector,
    catalogGeneratedAt: 'test-catalog',
    engineInstanceId: 'test-engine',
    environmentSummary: '训练木桩',
    declaredOnly: [],
    checks: [],
    coverageViolations: [],
  }
}
function point(overrides: Partial<BoardPoint> = {}): BoardPoint {
  return normalizeBoardState({
    points: [{
      id: 'old-point',
      mainAgentId: '1011',
      teammates: [],
      versionNodeId: '1.0',
      label: '旧场景',
      dps: 1234,
      scene: cloneConfigState(scene),
      poolScene: cloneConfigState(scene),
      provenance: provenance(),
      ...overrides,
    }],
  }).points[0]!
}
function resultWithCell(owner: BoardPoint, seriesId: string, cell: EvaluateWorkbenchPointResult): FreeCompareResult {
  const result = manualBoardResultFromPoints([owner], 'teamTotalDamage')
  return {
    ...result,
    workbenchCells: { [seriesId]: [cell] },
    workbenchErrors: { [seriesId]: [null] },
  }
}
function cellFor(owner: BoardPoint): EvaluateWorkbenchPointResult {
  return {
    scene: cloneConfigState(owner.poolScene ?? owner.scene)!,
    evaluation: evaluation(),
    provenance: provenance(),
  }
}

describe('manualBoardWorkbench P2 integration', () => {
  it('clone 深等旧现场，01→21 只改新场景且旧点逐位不变', () => {
    const old = point()
    const before = cloneConfigState(old)
    const draft = cloneManualBoardScenario(old)!
    expect(draft.scene).toEqual(old.poolScene)
    expect(draft.scene).not.toBe(old.poolScene)
    expect(draft.scene.base).not.toBe(old.poolScene!.base)
    expect([0, 1, 2].map(slot => formatSetupCode(draft.slotCodes![slot]!))).toEqual(['01', '01', '01'])

    const changed = withUniformManualBoardCodes(draft, '21')
    expect([0, 1, 2].map(slot => formatSetupCode(changed.slotCodes![slot]!))).toEqual(['21', '21', '21'])
    expect([0, 1, 2].map(slot => formatSetupCode(draft.slotCodes![slot]!))).toEqual(['01', '01', '01'])
    expect(changed.scene).toEqual(old.poolScene)
    expect(changed.overrides).toEqual(old.provenance!.overrides)
    expect(old).toEqual(before)
    const withoutRoom = point({ provenance: undefined })
    expect(cloneManualBoardScenario(withoutRoom)!.room).toBeUndefined()
    const inheritedRoom = point({ provenance: { ...provenance(), roomApplied: false } })
    expect(cloneManualBoardScenario(inheritedRoom)!.room).toBeUndefined()
  })

  it('Boss / phase / layer / period 只替换新场景房间，旧场景与旧来源链隔离', () => {
    const old = point()
    const before = cloneConfigState(old)
    const draft = cloneManualBoardScenario(old)!
    const room = {
      boss: { presetId: 'boss-a', phaseId: 'phase-a', zoneKey: 'zone-a' },
      layerSource: 'other' as const,
      layerBoss: { presetId: 'boss-b', phaseId: 'phase-b', zoneKey: 'zone-b' },
      periodCardIndex: 2,
    }
    const changed = withManualBoardRoom(draft, room)
    expect(changed.room).toEqual(room)
    expect(changed.room).not.toBe(room)
    expect(changed.scene).toEqual(draft.scene)
    expect(draft.room).toEqual(provenance().room)
    expect(old).toEqual(before)
    room.boss.presetId = 'mutated-after-emit'
    expect(changed.room!.boss!.presetId).toBe('boss-a')
  })

  it('双图同值保留 0% 与可辨认 metadata，缺失 x 保持 null', () => {
    const old = point({ evaluation: evaluation() })
    const next = point({ id: 'new-point', scenarioId: 'new-scenario', label: '新场景', evaluation: evaluation() })
    const result = manualBoardResultFromPoints([old, next], 'teamTotalDamage')
    result.levels.push({ label: '缺档', x: 1, override: {} })
    for (const series of result.series) {
      series.values.push(null)
      result.workbenchEvaluations![series.id]!.push(null)
    }
    expect(result.series.map(series => series.values)).toEqual([[100, null], [100, null]])
    expect(result.series.map(series => [series.lineStyle, series.pointShape])).toEqual([
      ['solid', 'circle'], ['dashed', 'diamond'],
    ])
    const delta = manualBoardDeltaPanels(result)[0]!.series
    expect(delta.map(series => series.values)).toEqual([[0, null], [0, null]])
    expect(delta[0]!.values[1]).toBeNull()
    expect(delta[1]!.values[0]).toBe(0)
  })

  it('legacy 只读人工总伤；未求值的其余 20Y 与未知 x 不补 0', () => {
    const legacy = point({ scene: undefined, poolScene: undefined, provenance: undefined, evaluation: undefined })
    expect(manualBoardVariable([legacy]).options).toHaveLength(1)
    expect(manualBoardResultFromPoints([legacy], 'teamTotalDamage').series[0]!.values).toEqual([1234])
    expect(manualBoardResultFromPoints([legacy], 'stunCount').series[0]!.values).toEqual([null])

    const sceneWithoutEvaluation = point({ evaluation: undefined })
    expect(manualBoardResultFromPoints([sceneWithoutEvaluation], 'teamTotalDamage').series[0]!.values).toEqual([1234])
    expect(manualBoardResultFromPoints([sceneWithoutEvaluation], 'stunCount').series[0]!.values).toEqual([null])
  })

  it('完整有效求值前 saver 零调用；有效单元只 saveDerived 且不改旧点', () => {
    const old = point()
    const before = cloneConfigState(old)
    const cell = cellFor(old)
    const result = resultWithCell(old, 'draft-series', cell)
    const saver = { saveDerived: vi.fn((_sourceId: string, _input: SaveDerivedPointInput) => ({ id: 'new-copy' })) }
    const save = (candidate: FreeCompareResult | null, stale = false) => saveManualBoardDerivedCell(
      saver, old.id, candidate, 'draft-series', 0, 'draft-series', stale, '新场景',
    )

    expect(save(null)).toBeNull()
    expect(save(result, true)).toBeNull()
    expect(save(resultWithCell(old, 'other-series', cell))).toBeNull()
    const incomplete = resultWithCell(old, 'draft-series', {
      ...cell,
      evaluation: { ...cell.evaluation, metrics: { ...cell.evaluation.metrics, stunCount: Number.NaN } },
    })
    expect(save(incomplete)).toBeNull()
    const violation = resultWithCell(old, 'draft-series', {
      ...cell,
      evaluation: { ...cell.evaluation, coverageViolations: [{ id: 'coverage', message: '未完整应用' }] },
    })
    expect(save(violation)).toBeNull()
    expect(saver.saveDerived).not.toHaveBeenCalled()

    expect(workbenchCellForSave(result, 'draft-series', 0, 'draft-series', false)).toBe(cell)
    expect(save(result)).toEqual({ id: 'new-copy' })
    expect(saver.saveDerived).toHaveBeenCalledTimes(1)
    expect(saver.saveDerived).toHaveBeenCalledWith(old.id, expect.objectContaining({
      scene: cell.scene,
      evaluation: cell.evaluation,
      provenance: cell.provenance,
      label: '新场景',
    }))
    const input = saver.saveDerived.mock.calls[0]![1]
    expect(input.scene).not.toBe(cell.scene)
    expect(old).toEqual(before)
  })
})
