/**
 * 抽卡规划器 Worker 主线程客户端。
 *
 * - 每次新运行先 terminate 旧 Worker，并以 AbortError 结束旧 Promise；
 * - AbortSignal / dispose 同样即时终止，不发布部分结果；
 * - runId + 当前运行双重过滤，旧结果不能覆盖新结果；
 * - Worker 不可用或异常时如实报错，**不同步回落主线程**（那正是本次要消除的冻结）。
 */
import { toRaw } from 'vue'
import type { BatchTaskOptions } from '@/composables/batchTask'
import { cloneConfigState } from '@/composables/analysisScenario'
import { currentRowFusionRules } from '@/logicEditor/fusion'
import type { EvalConfig } from '@/stores/config'
import type { useCatalogStore } from '@/stores/catalog'
import type { BossPreset } from '@/types/bossPreset'
import type { PlannerRunResult } from '@/composables/pullPlannerEngine'
import type {
  PullPlannerWorkerMessage,
  PullPlannerWorkerOptions,
  PullPlannerWorkerPayload,
  PullPlannerWorkerRequest,
} from '@/workers/pullPlannerProtocol'

/** 测试可注入的最小 Worker 接口；生产由 Vite 标准 new URL 入口创建。 */
export interface PullPlannerWorkerLike {
  postMessage(message: PullPlannerWorkerRequest): void
  terminate(): void
  onmessage: ((event: MessageEvent<PullPlannerWorkerMessage>) => void) | null
  onerror: ((event: unknown) => void) | null
  onmessageerror: ((event: unknown) => void) | null
}

export function createPullPlannerWorker(): PullPlannerWorkerLike | null {
  try {
    return new Worker(new URL('./pullPlanner.worker.ts', import.meta.url), { type: 'module' }) as unknown as PullPlannerWorkerLike
  } catch {
    return null
  }
}

/** postMessage 前递归剥 Vue 代理；非普通对象交平台结构化克隆。 */
export function pullPlannerToCloneable<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  const raw = toRaw(value)
  if (Array.isArray(raw)) return raw.map(item => pullPlannerToCloneable(item)) as unknown as T
  const proto = Object.getPrototypeOf(raw)
  if (proto !== Object.prototype && proto !== null) return raw
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(raw)) out[key] = pullPlannerToCloneable((raw as Record<string, unknown>)[key])
  return out as T
}

/** 在主线程一次性捕获完整现场；Worker 不读取页面 store。 */
export function capturePullPlannerWorkerRequest(
  source: EvalConfig,
  catalog: ReturnType<typeof useCatalogStore>,
  allBosses: BossPreset[],
  options: PullPlannerWorkerOptions,
): PullPlannerWorkerPayload {
  return pullPlannerToCloneable({
    configState: cloneConfigState(source.$state) as unknown as Record<string, unknown>,
    fusionRules: currentRowFusionRules(),
    betaEnabled: catalog.betaEnabled,
    allBosses,
    options,
  })
}

export interface PullPlannerWorkerHooks extends Pick<BatchTaskOptions, 'onProgress'> {
  signal?: AbortSignal
}

function abortError(): DOMException {
  return new DOMException('规划已取消', 'AbortError')
}

function workerError(event: unknown): Error {
  if (event instanceof Error) return event
  const message = (event as Record<string, unknown> | null)?.message
  return new Error(typeof message === 'string' ? message : String(event))
}

export function createPullPlannerWorkerClient(
  factory: () => PullPlannerWorkerLike | null = createPullPlannerWorker,
) {
  let nextRunId = 0
  let disposed = false
  let active: { runId: number; reject: (error: DOMException) => void } | null = null

  const stopActive = () => {
    const previous = active
    active = null
    previous?.reject(abortError())
  }

  function run(payload: PullPlannerWorkerPayload, hooks: PullPlannerWorkerHooks = {}): Promise<PlannerRunResult> {
    if (disposed) return Promise.reject(abortError())
    stopActive()
    const worker = factory()
    if (!worker) return Promise.reject(new Error('当前环境无法创建抽卡规划 Worker'))
    const runId = ++nextRunId

    return new Promise<PlannerRunResult>((resolve, reject) => {
      let settled = false
      let lastPct = 0
      const entry = { runId, reject: (error: DOMException) => fail(error) }
      active = entry

      const cleanup = () => {
        hooks.signal?.removeEventListener('abort', onAbort)
        worker.onmessage = null
        worker.onerror = null
        worker.onmessageerror = null
        if (active === entry) active = null
        try { worker.terminate() } catch { /* 已退出 */ }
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
        if (message.type === 'error') {
          fail(new Error(message.error))
          return
        }
        settled = true
        cleanup()
        resolve(message.result)
      }
      worker.onerror = event => fail(workerError(event))
      worker.onmessageerror = event => fail(workerError(event))

      if (hooks.signal?.aborted) { onAbort(); return }
      hooks.signal?.addEventListener('abort', onAbort, { once: true })
      try {
        worker.postMessage({ type: 'run', runId, request: pullPlannerToCloneable(payload) })
      } catch (error) {
        fail(error)
      }
    })
  }

  return {
    run,
    cancel: stopActive,
    dispose() {
      disposed = true
      stopActive()
    },
  }
}
