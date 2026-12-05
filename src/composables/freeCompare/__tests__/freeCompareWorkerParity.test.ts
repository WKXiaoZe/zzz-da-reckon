import { describe, expect, it } from 'vitest'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { computeFreeCompare } from '@/composables/freeCompare/engine'
import { runFreeCompareWorkerRequest } from '@/composables/freeCompare/runner'
import { mockStaticFetch, setupHarness } from '@/test/harness'
import { useCatalogStore } from '@/stores/catalog'
import { captureFreeCompareWorkerRequest } from '@/workers/freeCompareClient'

/** 同一纯数据请求分别走 Worker 入口与既有直接入口；只排除真实耗时，不排除任何业务字段。 */
describe('自由对比 Worker 入口内容对拍', () => {
  it('目录/现场/切片/系列/环境完整一致', async () => {
    mockStaticFetch()
    const { config } = await setupHarness([
      { agentId: '1171' }, { agentId: '1641' }, { agentId: '1561' },
    ])
    const catalog = useCatalogStore()
    // 生产启动与 Worker 都已加载配装推荐；setAgent 是否应用推荐取决于此就绪态。
    await catalog.loadBuildRecommendations()
    const boss = (await (await fetch('/static/boss-presets.json')).json()).bosses[0]
    const request = captureFreeCompareWorkerRequest(config, catalog, {
      series: [{ id: 'team', kind: 'team', members: ['1171', '1641', '1561'], variedSlot: 0, code: { cinema: 0, wengine: 1 } }],
      axisId: 'cinema',
      axisOptions: { cinemaMax: 1 },
      metricId: 'teamTotalDamage',
      constraints: { boss, autoBuild: false, stunLock: false },
      slice: null,
    })
    expect(request.configState).toEqual(JSON.parse(JSON.stringify(config.$state)))
    expect(request.betaEnabled).toBe(catalog.betaEnabled)
    expect(Array.isArray(request.fusionRules)).toBe(true)
    expect(() => structuredClone(request)).not.toThrow()

    const direct = await withAnalysisScenario(
      scenario => computeFreeCompare(scenario, request.options),
      config,
    )
    const worker = await runFreeCompareWorkerRequest(structuredClone(request))
    const { durationMs: directDuration, ...directContent } = direct
    const { durationMs: workerDuration, ...workerContent } = structuredClone(worker)
    expect(workerContent).toEqual(directContent)
    expect(directDuration).toBeGreaterThanOrEqual(0)
    expect(workerDuration).toBeGreaterThanOrEqual(0)
    expect(worker.series[0]?.values).toHaveLength(2)
    expect(worker.slices).toHaveLength(1)
    expect(worker.environmentSummary).toBe(direct.environmentSummary)
  })
})

async function workbenchParityFixture() {
  const [engine, runner, point, configDelta, fusion] = await Promise.all([
    import('@/composables/freeCompare/engine'),
    import('@/composables/freeCompare/runner'),
    import('@/composables/pointRecompute'),
    import('@/composables/configDelta'),
    import('@/logicEditor/fusion'),
  ])
  const { config, catalog } = await setupHarness([
    { agentId: '1371' }, { agentId: '1391' }, { agentId: '1451' },
  ])
  await catalog.loadBuildRecommendations()
  const file = await catalog.loadBossPresets()
  const base = configDelta.captureState(config)
  const scenes = [{
    id: 'team',
    label: '真实队伍',
    kind: 'team' as const,
    members: ['1371', '1391', '1451'],
    code: { cinema: 0, wengine: 1 },
    scenario: {
      c01: { scene: { base, delta: {} }, slotCodes: { 0: { cinema: 0, wengine: 1 } } },
      c21: { scene: { base, delta: {} }, slotCodes: { 0: { cinema: 2, wengine: 1 } } },
    },
  }]
  const variable = {
    id: 'scenario',
    label: '场景',
    kind: 'scenario' as const,
    options: [{ id: 'c01', label: '01' }, { id: 'c21', label: '21' }],
  }
  const common = {
    metricId: 'teamTotalDamage',
    engineInstanceId: 'workbench-parity-test',
    catalogGeneratedAt: file.generatedAt,
    protocolVersion: 'manual-board-workbench/v1',
  }
  const request = {
    configState: base,
    fusionRules: fusion.currentRowFusionRules(),
    betaEnabled: catalog.betaEnabled,
    catalogGeneratedAt: file.generatedAt,
    options: { ...common, scenes, variable },
  }
  return { config, scenes, variable, common, request, engine, runner, point }
}

describe('人工操作台 Worker 入口内容对拍', () => {
  it('真实 setupHarness 两场景直接/Worker 仅 duration 可不同，协议可结构化克隆且无求值函数', async () => {
    const f = await workbenchParityFixture()
    expect(() => structuredClone(f.request)).not.toThrow()
    expect(f.request.options).not.toHaveProperty('evaluate')
    expect(f.request.options).not.toHaveProperty('analysis')

    f.engine.clearWorkbenchCellCache()
    const direct = await withAnalysisScenario(
      analysis => f.engine.computeWorkbenchFreeCompare(f.scenes, f.variable, {
        ...f.common,
        evaluate: input => f.point.evaluateWorkbenchPoint({ ...input, analysis }),
      }),
      f.config,
    )
    f.engine.clearWorkbenchCellCache()
    const worker = await f.runner.runWorkbenchWorkerRequest(structuredClone(f.request))
    const { durationMs: directDuration, ...directContent } = direct
    const { durationMs: workerDuration, ...workerContent } = worker
    expect(workerContent).toEqual(directContent)
    expect(directDuration).toBeGreaterThanOrEqual(0)
    expect(workerDuration).toBeGreaterThanOrEqual(0)
    expect(worker.series[0]?.values).toHaveLength(2)
    expect(worker.workbenchCells?.team).toHaveLength(2)
  }, 120_000)

  it('catalogGeneratedAt 错配必须 reject', async () => {
    const f = await workbenchParityFixture()
    f.engine.clearWorkbenchCellCache()
    const stale = {
      ...f.request,
      catalogGeneratedAt: 'stale-catalog',
    }
    await expect(f.runner.runWorkbenchWorkerRequest(structuredClone(stale))).rejects.toThrow('Worker 目录指纹不一致')
  }, 120_000)
})
