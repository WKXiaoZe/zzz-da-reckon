/**
 * 自由对比 Worker 内的唯一求值入口。
 * 目录三件套、beta、行融合规则、源模型与独立场景都在这里重建；算法仍只有 computeFreeCompare。
 * 直接求值对拍也调用本入口，避免测试另写一套 Worker 装配。
 */
import { createPinia, setActivePinia } from 'pinia'
import { reactive } from 'vue'
import { createAnalysisScenario } from '@/composables/analysisScenario'
import { computeFreeCompare, computeWorkbenchFreeCompare, type FreeCompareResult } from '@/composables/freeCompare/engine'
import { evaluateWorkbenchPoint } from '@/composables/pointRecompute'
import { setActiveRowFusionRules } from '@/logicEditor/fusion'
import { useCatalogStore } from '@/stores/catalog'
import { createConfigModel, type EvalConfig } from '@/stores/config'
import type { BatchProgress } from '@/composables/batchTask'
import type { FreeCompareWorkerPayload, WorkbenchWorkerPayload } from '@/workers/freeCompareProtocol'

interface WorkerBootstrapRequest {
  configState: Record<string, unknown>
  fusionRules: FreeCompareWorkerPayload['fusionRules']
  betaEnabled: boolean
}

async function withWorkerScenario<T>(
  request: WorkerBootstrapRequest,
  onProgress: (progress: BatchProgress) => void,
  run: (scenario: ReturnType<typeof createAnalysisScenario>, catalog: ReturnType<typeof useCatalogStore>) => Promise<T>,
): Promise<T> {
  onProgress({ pct: 0, text: 'Worker：加载目录与队伍规则…' })
  setActivePinia(createPinia())
  const catalog = useCatalogStore()
  catalog.setBetaEnabled(request.betaEnabled)
  await catalog.load()
  await catalog.loadBossPresets()
  await catalog.loadTeammateBuffs()
  await catalog.loadBuildRecommendations()
  if (!catalog.teammateBuffsReady) throw new Error('Worker 队友 Buff 数据未就绪')
  setActiveRowFusionRules(request.fusionRules)
  const stateKeys = Object.keys(request.configState)
  const model = createConfigModel(catalog, request.configState) as unknown as Record<string, unknown>
  const $state = reactive(Object.fromEntries(stateKeys.map(key => [key, model[key]])))
  const source = reactive({ ...model, $state }) as unknown as EvalConfig
  const scenario = createAnalysisScenario(source, catalog)
  try {
    onProgress({ pct: 0, text: 'Worker：场景就绪，开始对比…' })
    return await run(scenario, catalog)
  } finally {
    scenario.dispose()
  }
}

export async function runFreeCompareWorkerRequest(
  request: FreeCompareWorkerPayload,
  onProgress: (progress: BatchProgress) => void = () => {},
): Promise<FreeCompareResult> {
  return withWorkerScenario(request, onProgress, scenario => computeFreeCompare(scenario, { ...request.options, onProgress }))
}

export async function runWorkbenchWorkerRequest(
  request: WorkbenchWorkerPayload,
  onProgress: (progress: BatchProgress) => void = () => {},
): Promise<FreeCompareResult> {
  return withWorkerScenario(request, onProgress, (scenario, catalog) => {
    const catalogGeneratedAt = catalog.bossPresetFile?.generatedAt || 'catalog.json'
    if (request.catalogGeneratedAt !== catalogGeneratedAt) {
      throw new Error(`Worker 目录指纹不一致：${request.catalogGeneratedAt} → ${catalogGeneratedAt}`)
    }
    const { scenes, variable, ...options } = request.options
    return computeWorkbenchFreeCompare(scenes, variable, {
      ...options,
      evaluate: input => evaluateWorkbenchPoint({ ...input, analysis: scenario }),
    })
  })
}

function stableKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableKey).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>).sort().map(key => `${JSON.stringify(key)}:${stableKey((value as Record<string, unknown>)[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

export function workbenchCompareCacheKey(request: WorkbenchWorkerPayload): string {
  const { metricId: _metricId, slots: _slots, ...evaluatedOptions } = request.options
  return stableKey({ ...request, options: evaluatedOptions })
}
