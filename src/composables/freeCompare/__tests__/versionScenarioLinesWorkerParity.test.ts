import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VersionNode } from '@/data/versionTimeline'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { captureState } from '@/composables/configDelta'
import type { WorkbenchScenario } from '@/composables/freeCompare/axes'
import { clearWorkbenchCellCache, computeWorkbenchFreeCompare } from '@/composables/freeCompare/engine'
import { runWorkbenchWorkerRequest } from '@/composables/freeCompare/runner'
import { evaluateWorkbenchPoint } from '@/composables/pointRecompute'
import { adaptVersionScenarioLines } from '@/composables/versionScenarioLines'
import type { VersionScenarioLineConfig } from '@/composables/versionScenarioLineConfig'
import { currentRowFusionRules } from '@/logicEditor/fusion'
import { setupHarness } from '@/test/harness'
import type { WorkbenchWorkerPayload } from '@/workers/freeCompareProtocol'

const nodes: VersionNode[] = [
  { id: '1.0-1', version: '1.0', phaseLabel: '上半', label: '1.0 上半', date: '2024-07-04' },
  { id: '1.1-1', version: '1.1', phaseLabel: '上半', label: '1.1 上半', date: '2024-08-14' },
]

async function fixture(team: readonly string[]) {
  const value = await setupHarness(team.map(agentId => ({ agentId })))
  await value.catalog.loadBuildRecommendations()
  const file = await value.catalog.loadBossPresets()
  return { ...value, file, base: captureState(value.config) }
}

function scenario(base: Record<string, unknown>, hp: number, archiveId: string): WorkbenchScenario {
  return {
    scene: { base, delta: { enemy: { ...(base.enemy as Record<string, unknown>), hp } } },
    slotCodes: {
      0: { cinema: 0, wengine: 1 },
      1: { cinema: 0, wengine: 1 },
      2: { cinema: 0, wengine: 1 },
    },
    sceneSource: 'archive',
    origin: { archiveId },
  }
}

function line(id: string, label: string, anchorAgentId: string, value: WorkbenchScenario): VersionScenarioLineConfig {
  return {
    id,
    label,
    niche: 'Worker对拍',
    anchorAgentId,
    baseVersionId: '1.0',
    base: { scenario: value, sourcePointId: 'worker-point-' + id, sourceLabel: label },
    overrides: { '1.1': { kind: 'missing', reason: 'Worker 稀疏格保持 null' } },
  }
}

beforeEach(() => clearWorkbenchCellCache())
afterEach(() => {
  clearWorkbenchCellCache()
  vi.unstubAllGlobals()
})

describe('P5 有序版本持续线真实Worker对拍', () => {
  it('直伤/异常/跨角色分别仅duration可不同，协议无函数且真实求值', async () => {
    let directWorkerAssertions = 0
    const check = (actual: unknown) => {
      directWorkerAssertions += 1
      return expect(actual)
    }
    // resolve.mjs 证据见 docs-local/version-scenario-lines-tests-report.md；三队均走生产引擎，无替身伤害公式。
    const direct = await fixture(['1191', '1031', '1131'])
    const anomaly = await fixture(['1091', '1211', '1221'])
    const cross = await fixture(['1371', '1391', '1451'])
    const directLine = line('direct', '直伤·艾莲(1191)队', '1191', scenario(direct.base, 160_000_000, 'worker-direct'))
    const anomalyLine = line('anomaly', '异常·星见雅(1091)/月城柳(1221)队', '1091', scenario(anomaly.base, 180_000_000, 'worker-anomaly'))
    const crossLine = line('cross', '跨角色·仪玄(1371)/橘福福(1391)/卢西娅·艾洛温(1451)队', '1371', scenario(cross.base, 200_000_000, 'worker-cross'))
    const anchors = new Set(['1191', '1091', '1371'])
    const schedule = adaptVersionScenarioLines([directLine, anomalyLine, crossLine], {
      nodes,
      releaseNodeOf: (agentId: string) => anchors.has(agentId) ? '1.0-1' : null,
    })
    const common = {
      metricId: 'teamTotalDamage',
      engineInstanceId: 'p5-version-lines-worker-parity',
      catalogGeneratedAt: direct.file.generatedAt,
      protocolVersion: 'manual-board-workbench/v1',
    }
    const request: WorkbenchWorkerPayload = {
      configState: direct.base,
      fusionRules: currentRowFusionRules(),
      betaEnabled: cross.catalog.betaEnabled,
      catalogGeneratedAt: direct.file.generatedAt,
      options: { ...common, scenes: schedule.scenes, variable: schedule.variable },
    }

    check(() => structuredClone(request)).not.toThrow()
    check(request.options).not.toHaveProperty('evaluate')
    check(request.options).not.toHaveProperty('analysis')
    check(request).not.toHaveProperty('evaluate')
    check(request).not.toHaveProperty('analysis')

    clearWorkbenchCellCache()
    const directResult = await withAnalysisScenario(
      analysis => computeWorkbenchFreeCompare(schedule.scenes, schedule.variable, {
        ...common,
        evaluate: input => evaluateWorkbenchPoint({ ...input, analysis }),
      }),
      direct.config,
    )
    check(directResult.evaluations).toBe(3)
    check(directResult.skipped).toBe(3)

    clearWorkbenchCellCache()
    const workerResult = await runWorkbenchWorkerRequest(structuredClone(request))
    check(workerResult.evaluations).toBe(3)
    check(workerResult.skipped).toBe(3)
    const { durationMs: directDuration, ...directContent } = directResult
    const { durationMs: workerDuration, ...workerContent } = structuredClone(workerResult)
    check(workerContent).toEqual(directContent)
    check(directDuration).toBeGreaterThanOrEqual(0)
    check(workerDuration).toBeGreaterThanOrEqual(0)

    for (const id of ['direct', 'anomaly', 'cross']) {
      check(workerResult.series.find(row => row.id === id)).toEqual(directResult.series.find(row => row.id === id))
      check(workerResult.workbenchCells?.[id]).toEqual(directResult.workbenchCells?.[id])
      check(workerResult.workbenchEvaluations?.[id]).toEqual(directResult.workbenchEvaluations?.[id])
      check(workerResult.workbenchErrors?.[id]).toEqual([null, null])
      check(workerResult.workbenchCells?.[id]?.[0]?.scene.base).toEqual(
        id === 'direct' ? direct.base : id === 'anomaly' ? anomaly.base : cross.base,
      )
      check(workerResult.workbenchCells?.[id]?.[0]?.provenance.sceneSource).toBe('archive')
    }
    check(workerResult.workbenchCells?.direct?.[0]?.evaluation.metrics['dmgBySlot:1191']).toBeGreaterThan(0)
    check(workerResult.workbenchCells?.anomaly?.[0]?.evaluation.metrics.dmgAnomaly).toBeGreaterThan(0)
    check(workerResult.workbenchCells?.anomaly?.[0]?.evaluation.metrics.anomalyTriggers).toBeGreaterThan(0)
    check(workerResult.workbenchCells?.cross?.[0]?.evaluation.metrics['dmgBySlot:1371']).toBeGreaterThan(0)
    check(workerResult.workbenchCells?.cross?.[0]?.evaluation.metrics['stunPerSlot:1391']).toBeGreaterThan(0)

    console.log('P5_WORKER_PARITY ' + JSON.stringify({
      direct: { evaluations: directResult.evaluations, skipped: directResult.skipped },
      worker: { evaluations: workerResult.evaluations, skipped: workerResult.skipped },
      directWorkerAssertions,
      perSeries: Object.fromEntries(['direct', 'anomaly', 'cross'].map(id => [id, {
        evaluations: workerResult.workbenchCells?.[id]?.filter(Boolean).length ?? 0,
        skipped: workerResult.series.find(row => row.id === id)?.skipped ?? -1,
      }])),
    }))
  }, 240_000)
})
