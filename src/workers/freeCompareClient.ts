/**
 * 自由对比 Worker 主线程客户端。
 * 成功响应后保留 Worker 复用装配与缓存；新运行 / abort / dispose 立即 terminate，失败不同步回落主线程。
 */
import { toRaw } from 'vue'
import type { BatchProgress } from '@/composables/batchTask'
import { cloneConfigState, createAnalysisScenario } from '@/composables/analysisScenario'
import { computeWorkbenchFreeCompare, projectWorkbenchResult, type FreeCompareResult } from '@/composables/freeCompare/engine'
import { evaluateWorkbenchPoint } from '@/composables/pointRecompute'
import { captureState } from '@/composables/configDelta'
import { workbenchCompareCacheKey } from '@/composables/freeCompare/runner'
import { useCatalogStore } from '@/stores/catalog'
import { useConfigStore } from '@/stores/config'
import { currentRowFusionRules } from '@/logicEditor/fusion'
import type { EvalConfig } from '@/stores/config'
import type {
  FreeCompareWorkerMessage,
  FreeCompareWorkerOptions,
  FreeCompareWorkerPayload,
  FreeCompareWorkerRequest,
  WorkbenchWorkerOptions,
  WorkbenchWorkerPayload,
} from '@/workers/freeCompareProtocol'

export interface FreeCompareWorkerLike {
  postMessage(message: FreeCompareWorkerRequest): void
  terminate(): void
  onmessage: ((event: MessageEvent<FreeCompareWorkerMessage>) => void) | null
  onerror: ((event: unknown) => void) | null
  onmessageerror: ((event: unknown) => void) | null
}

export function createFreeCompareWorker(): FreeCompareWorkerLike | null {
  try {
    return new Worker(new URL('./freeCompare.worker.ts', import.meta.url), { type: 'module' }) as unknown as FreeCompareWorkerLike
  } catch {
    return null
  }
}

/** 递归剥 Vue proxy；普通对象与数组只保留可结构化克隆的数据。 */
export function freeCompareToCloneable<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  const raw = toRaw(value)
  if (Array.isArray(raw)) return raw.map(item => freeCompareToCloneable(item)) as unknown as T
  const proto = Object.getPrototypeOf(raw)
  if (proto !== Object.prototype && proto !== null) return raw
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(raw)) out[key] = freeCompareToCloneable((raw as Record<string, unknown>)[key])
  return out as T
}

export function captureFreeCompareWorkerRequest(
  source: EvalConfig,
  catalog: ReturnType<typeof useCatalogStore>,
  options: FreeCompareWorkerOptions,
): FreeCompareWorkerPayload {
  return freeCompareToCloneable({
    configState: cloneConfigState(source.$state) as unknown as Record<string, unknown>,
    fusionRules: currentRowFusionRules(),
    betaEnabled: catalog.betaEnabled,
    options,
  })
}

export interface FreeCompareWorkerHooks {
  signal?: AbortSignal
  onProgress?: (progress: BatchProgress) => void
}

const abortError = () => new DOMException('对比已取消', 'AbortError')
function workerError(event: unknown): Error {
  if (event instanceof Error) return event
  const message = (event as Record<string, unknown> | null)?.message
  return new Error(typeof message === 'string' ? message : String(event))
}

export function createFreeCompareWorkerClient(
  factory: () => FreeCompareWorkerLike | null = createFreeCompareWorker,
) {
  let nextRunId = 0
  let disposed = false
  let active: { runId: number; reject: (error: DOMException) => void } | null = null
  let idleWorker: FreeCompareWorkerLike | null = null

  const stopActive = () => {
    const previous = active
    active = null
    previous?.reject(abortError())
  }

  function start(type: 'run' | 'runWorkbench', payload: FreeCompareWorkerPayload | WorkbenchWorkerPayload, hooks: FreeCompareWorkerHooks = {}): Promise<FreeCompareResult> {
    if (disposed) return Promise.reject(abortError())
    stopActive()
    const worker = idleWorker ?? factory()
    idleWorker = null
    if (!worker) return Promise.reject(new Error('当前环境无法创建自由对比 Worker'))
    const runId = ++nextRunId

    return new Promise<FreeCompareResult>((resolve, reject) => {
      let settled = false
      let lastPct = 0
      const entry = { runId, reject: (error: DOMException) => fail(error) }
      active = entry
      const cleanup = (preserve = false) => {
        hooks.signal?.removeEventListener('abort', onAbort)
        worker.onmessage = null
        worker.onerror = null
        worker.onmessageerror = null
        if (active === entry) active = null
        if (preserve && !disposed) idleWorker = worker
        else try { worker.terminate() } catch { /* 已退出 */ }
      }
      const fail = (error: unknown) => {
        if (settled) return
        settled = true
        cleanup()
        reject(error)
      }
      const onAbort = () => fail(abortError())

      worker.onmessage = event => {
        if (settled || active !== entry) return
        const message = event.data
        if (message.runId !== runId) return
        if (message.type === 'progress') {
          const rawPct = message.progress.pct
          const pct = Number.isFinite(rawPct) ? Math.max(lastPct, Math.min(1, Math.max(0, rawPct))) : lastPct
          lastPct = pct
          hooks.onProgress?.({ pct, text: message.progress.text })
          return
        }
        if (message.type === 'error') { fail(new Error(message.error)); return }
        settled = true
        cleanup(true)
        resolve(message.result)
      }
      worker.onerror = event => fail(workerError(event))
      worker.onmessageerror = event => fail(workerError(event))
      if (hooks.signal?.aborted) { onAbort(); return }
      hooks.signal?.addEventListener('abort', onAbort, { once: true })
      try { worker.postMessage({ type, runId, request: freeCompareToCloneable(payload) } as FreeCompareWorkerRequest) }
      catch (error) { fail(error) }
    })
  }

  const run = (payload: FreeCompareWorkerPayload, hooks: FreeCompareWorkerHooks = {}) => start('run', payload, hooks)
  const runWorkbench = (payload: WorkbenchWorkerPayload, hooks: FreeCompareWorkerHooks = {}) => start('runWorkbench', payload, hooks)

  return {
    run,
    runWorkbench,
    cancel: stopActive,
    dispose() {
      disposed = true
      stopActive()
      idleWorker?.terminate()
      idleWorker = null
    },
  }
}

export interface RunWorkbenchComparisonInput extends WorkbenchWorkerOptions {
  signal?: AbortSignal
  onProgress?: (progress: BatchProgress) => void
  preferWorker?: boolean
  useCache?: boolean
}

const workbenchResultCache = new Map<string, FreeCompareResult>()
let workbenchWorkerClient: ReturnType<typeof createFreeCompareWorkerClient> | null = null

/** 操作台唯一运行入口：主线程/worker只换执行场所，不换装配与求值算法。 */
export async function runWorkbenchComparison(input: RunWorkbenchComparisonInput): Promise<FreeCompareResult> {
  const config = useConfigStore()
  const catalog = useCatalogStore()
  const { signal, onProgress, preferWorker = true, useCache = true, ...rawOptions } = input
  // @fact ui:操作台/mainWorker目录契约 口径: 两种执行场所求值前都加载目录、队友Buff与配装推荐；缺任一同源数据不得用主线程较低数值冒充同场景结果 | 据 P5实机B32/B35对拍@2026-12-06·复核@2026-12-08 | 验 versionScenarioLinesWorkerParity | 锚 src/workers/freeCompareClient.ts#runWorkbenchComparison | 信 确认
  // ⟳复核: main/Worker目录加载、队友Buff/配装推荐就绪门或主线程回退路径变化时，重跑P5 direct/Worker逐格对拍，并核对加载失败响亮拒绝而非降级出值 | 到期 2027-03-31
  await catalog.load()
  await catalog.loadBossPresets()
  await catalog.loadTeammateBuffs()
  await catalog.loadBuildRecommendations()
  if (!catalog.teammateBuffsReady) throw new Error('主线程队友 Buff 数据未就绪')
  // main 也必须先注册请求队伍：推荐配装的 panelHooks.settings 读全局注册表，
  // 只注册 UI 旧队会让同场景在 main/Worker 得到不同百暴基线。Worker 入口已有同口径 ensure。
  const agentIds = new Set<string>()
  for (const member of config.team) if (member.agentId) agentIds.add(member.agentId)
  for (const scene of rawOptions.scenes) for (const id of scene.members ?? []) if (id) agentIds.add(id)
  const { ensureAgentMechanics } = await import('@/mechanics/ensure')
  await ensureAgentMechanics(agentIds)
  const catalogGeneratedAt = catalog.bossPresetFile?.generatedAt || 'catalog.json'
  const options: WorkbenchWorkerOptions = {
    ...rawOptions,
    catalogGeneratedAt,
    protocolVersion: 'manual-board-workbench/v1',
    engineInstanceId: rawOptions.engineInstanceId ?? (preferWorker ? 'freeCompare.worker.ts' : 'main-thread'),
  }
  const payload: WorkbenchWorkerPayload = {
    configState: captureState(config),
    fusionRules: currentRowFusionRules(),
    betaEnabled: catalog.betaEnabled,
    catalogGeneratedAt,
    options,
  }
  const cacheKey = workbenchCompareCacheKey(payload)
  const cached = workbenchResultCache.get(cacheKey)
  if (useCache && cached) {
    workbenchResultCache.delete(cacheKey)
    workbenchResultCache.set(cacheKey, cached)
    return projectWorkbenchResult(cached, input.scenes, input.variable, input.metricId, input.slots)
  }
  let result: FreeCompareResult
  if (preferWorker) {
    workbenchWorkerClient ??= createFreeCompareWorkerClient()
    result = await workbenchWorkerClient.runWorkbench(payload, {
      ...(signal ? { signal } : {}),
      ...(onProgress ? { onProgress } : {}),
    })
  } else {
    const scenario = createAnalysisScenario(config, catalog)
    try {
      onProgress?.({ pct: 0, text: '主线程独立场景：开始操作台求值…' })
      const { scenes, variable, ...evaluateOptions } = options
      result = await computeWorkbenchFreeCompare(scenes, variable, {
        ...evaluateOptions,
        evaluate: point => evaluateWorkbenchPoint({ ...point, analysis: scenario }),
      })
      onProgress?.({ pct: 1, text: '完成' })
    } finally {
      scenario.dispose()
    }
  }
  if (useCache) {
    workbenchResultCache.set(cacheKey, result)
    while (workbenchResultCache.size > 256) {
      const oldest = workbenchResultCache.keys().next().value
      if (typeof oldest === 'string') workbenchResultCache.delete(oldest)
    }
  }
  return result
}
