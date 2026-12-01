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
