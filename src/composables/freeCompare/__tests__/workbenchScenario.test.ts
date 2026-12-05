/** 人工操作台单元缓存、21Y 纯投影与逐格失败隔离判据；合成单元不重跑真实引擎。 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SeriesSpec, WorkBenchVariable, WorkbenchScenario } from '@/composables/freeCompare/axes'
import {
  clearWorkbenchCellCache,
  computeWorkbenchFreeCompare,
  projectWorkbenchResult,
  workbenchCellAt,
  workbenchCellCacheSize,
  type WorkbenchCompareOptions,
} from '@/composables/freeCompare/engine'
import { METRICS } from '@/composables/freeCompare/metrics'
import type { EvaluateWorkbenchPointInput, EvaluateWorkbenchPointResult } from '@/composables/pointRecompute'

function syntheticScenario(id: string, value: number, revision = 0): WorkbenchScenario {
  return {
    scene: {
      base: {
        cellId: id,
        value,
        revision,
        team: [{ agentId: '1171' }, { agentId: '1391' }, { agentId: '1451' }],
        enemy: { hp: 1000000 },
      },
      delta: {},
    },
    sceneSource: 'archive',
    origin: { archiveId: id },
  }
}

function seriesOf(
  id: string,
  scenario: WorkbenchScenario | Record<string, WorkbenchScenario>,
): SeriesSpec {
  return {
    id,
    label: id,
    kind: 'team',
    members: ['1171', '1391', '1451'],
    code: { cinema: 0, wengine: 1 },
    scenario,
  }
}

function variableOf(ids: string[]): WorkBenchVariable {
  return {
    id: 'scenario',
    label: '场景',
    kind: 'scenario',
    options: ids.map(id => ({ id, label: id })),
  }
}

function syntheticCell(input: EvaluateWorkbenchPointInput): EvaluateWorkbenchPointResult {
  const value = Number(input.scene.base.value)
  const engineInstanceId = input.engineInstanceId ?? 'main-thread'
  const environmentSummary = 'synthetic:' + String(input.scene.base.cellId)
  const metrics = Object.fromEntries(METRICS.map((def, index) => [def.id, value + index]))
  return {
    scene: structuredClone(input.scene),
    evaluation: {
      metrics,
      catalogGeneratedAt: 'synthetic-catalog',
      engineInstanceId,
      environmentSummary,
      declaredOnly: [],
      checks: [],
      coverageViolations: [],
    },
    provenance: {
      sceneSource: input.sceneSource ?? 'current',
      slotCodes: {},
      room: { boss: null, layerSource: null, layerBoss: null, periodCardIndex: null },
      catalogGeneratedAt: 'synthetic-catalog',
      engineInstanceId,
      environmentSummary,
      declaredOnly: [],
      overrides: structuredClone([...(input.overrides ?? [])]),
      ...(input.origin ? { origin: structuredClone(input.origin) } : {}),
    },
  }
}

function compareOptions(evaluate: WorkbenchCompareOptions['evaluate']): WorkbenchCompareOptions {
  return {
    metricId: 'teamTotalDamage',
    engineInstanceId: 'synthetic-engine',
    catalogGeneratedAt: 'synthetic-catalog',
    protocolVersion: 'manual-board-workbench/v1',
    evaluate,
  }
}

beforeEach(() => clearWorkbenchCellCache())

describe('人工操作台求值单元缓存', () => {
  it('每格恰求值一次；切完全部 21Y 与再次 compute 都零新增求值', async () => {
    const evaluate = vi.fn(async (input: EvaluateWorkbenchPointInput) => syntheticCell(input))
    const scenes = [seriesOf('team', {
      c01: syntheticScenario('c01', 100),
      c21: syntheticScenario('c21', 200),
    })]
    const variable = variableOf(['c01', 'c21'])
    const options = compareOptions(evaluate)

    const first = await computeWorkbenchFreeCompare(scenes, variable, options)
    expect(first.evaluations).toBe(2)
    expect(evaluate).toHaveBeenCalledTimes(2)
    expect(evaluate.mock.calls.map(call => call[0].scene.base.cellId)).toEqual(['c01', 'c21'])

    for (const def of METRICS) {
      const projected = projectWorkbenchResult(first, scenes, variable, def.id)
      expect(projected.metricId).toBe(def.id)
      expect(projected.evaluations).toBe(0)
      expect(projected.series[0]?.values.every(value => value !== null)).toBe(true)
      expect(evaluate).toHaveBeenCalledTimes(2)
    }
    expect(METRICS).toHaveLength(21)

    const again = await computeWorkbenchFreeCompare(scenes, variable, options)
    expect(again.evaluations).toBe(0)
    expect(again.series[0]?.values).toEqual(first.series[0]?.values)
    expect(evaluate).toHaveBeenCalledTimes(2)
  })

  it('两队只编辑一队时仅该格 miss，另一队保留同一缓存单元', async () => {
    const evaluate = vi.fn(async (input: EvaluateWorkbenchPointInput) => syntheticCell(input))
    const variable = variableOf(['only'])
    const originalA = syntheticScenario('team-a', 10)
    const teamB = syntheticScenario('team-b', 20)
    const options = compareOptions(evaluate)
    const first = await computeWorkbenchFreeCompare([
      seriesOf('a', originalA),
      seriesOf('b', teamB),
    ], variable, options)
    expect(evaluate).toHaveBeenCalledTimes(2)

    const editedA = syntheticScenario('team-a', 10, 1)
    const second = await computeWorkbenchFreeCompare([
      seriesOf('a', editedA),
      seriesOf('b', teamB),
    ], variable, options)
    expect(second.evaluations).toBe(1)
    expect(evaluate).toHaveBeenCalledTimes(3)
    expect(evaluate.mock.calls.at(-1)?.[0].scene.base).toMatchObject({ cellId: 'team-a', revision: 1 })
    expect(workbenchCellAt(second, 'b', 0)).toBe(workbenchCellAt(first, 'b', 0))
  })

  it('第 257 格挤出最旧单元；最新格命中而最旧格重新求值', async () => {
    const evaluate = vi.fn(async (input: EvaluateWorkbenchPointInput) => syntheticCell(input))
    const ids = Array.from({ length: 257 }, (_, index) => 'cell-' + index)
    const scenarios = Object.fromEntries(ids.map((id, index) => [id, syntheticScenario(id, index)] as const))
    const scenes = [seriesOf('team', scenarios)]
    const options = compareOptions(evaluate)

    const cold = await computeWorkbenchFreeCompare(scenes, variableOf(ids), options)
    expect(cold.evaluations).toBe(257)
    expect(evaluate).toHaveBeenCalledTimes(257)
    expect(workbenchCellCacheSize()).toBe(256)

    const newest = await computeWorkbenchFreeCompare(scenes, variableOf(['cell-256']), options)
    expect(newest.evaluations).toBe(0)
    expect(evaluate).toHaveBeenCalledTimes(257)

    const oldest = await computeWorkbenchFreeCompare(scenes, variableOf(['cell-0']), options)
    expect(oldest.evaluations).toBe(1)
    expect(evaluate).toHaveBeenCalledTimes(258)
    expect(workbenchCellCacheSize()).toBe(256)
  })

  it('单格失败写 null 与 workbenchErrors，其他格及完整 scene/evaluation/provenance 不受影响', async () => {
    const evaluate = vi.fn(async (input: EvaluateWorkbenchPointInput) => {
      if (input.scene.base.cellId === 'bad') throw new Error('synthetic boom')
      return syntheticCell(input)
    })
    const good = syntheticScenario('good', 10)
    const scenes = [
      seriesOf('a', { good, bad: syntheticScenario('bad', 20) }),
      seriesOf('b', { good: syntheticScenario('other', 30) }),
    ]
    const result = await computeWorkbenchFreeCompare(scenes, variableOf(['good', 'bad']), compareOptions(evaluate))

    expect(result.series[0]?.values).toEqual([10, null])
    expect(result.series[1]?.values).toEqual([30, null])
    expect(result.workbenchErrors?.a).toEqual([null, 'synthetic boom'])
    expect(result.workbenchErrors?.b).toEqual([null, null])
    expect(workbenchCellAt(result, 'a', 1)).toBeNull()
    expect(workbenchCellAt(result, 'b', 0)?.evaluation.metrics.teamTotalDamage).toBe(30)

    const cell = workbenchCellAt(result, 'a', 0)
    expect(cell).not.toBeNull()
    expect(cell?.scene).toEqual(good.scene)
    expect(cell?.evaluation).toMatchObject({
      catalogGeneratedAt: 'synthetic-catalog',
      engineInstanceId: 'synthetic-engine',
      environmentSummary: 'synthetic:good',
    })
    expect(cell?.provenance).toMatchObject({
      sceneSource: 'archive',
      origin: { archiveId: 'good' },
      catalogGeneratedAt: 'synthetic-catalog',
      engineInstanceId: 'synthetic-engine',
      environmentSummary: 'synthetic:good',
    })
  })
})
