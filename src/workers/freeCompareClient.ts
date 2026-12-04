/**
 * 自由对比 Worker 主线程客户端。
 * 新运行 / abort / dispose 立即 terminate；取消不发布部分结果，失败不同步回落主线程。
 */
import { toRaw } from 'vue'
import type { BatchProgress } from '@/composables/batchTask'
import { cloneConfigState } from '@/composables/analysisScenario'
import type { FreeCompareResult } from '@/composables/freeCompare/engine'
import { currentRowFusionRules } from '@/logicEditor/fusion'
import type { useCatalogStore } from '@/stores/catalog'
import type { EvalConfig } from '@/stores/config'
import type {
  FreeCompareWorkerMessage,
  FreeCompareWorkerOptions,
  FreeCompareWorkerPayload,
  FreeCompareWorkerRequest,
} from '@/workers/freeCompareProtocol'

export interface FreeCompareWorkerLike {
  postMessage(message: FreeCompareWorkerRequest): void
  terminate(): void
  onmessage: ((event: MessageEvent<FreeCompareWorkerMessage>) => void) | null
  onerror: ((event: unknown) => void) | null
  onmessageerror: ((event: unknown) => void) | null
}

export function createFreeCompareWorker(): FreeCompareWorkerLike | null {
  console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-factory-enter', epochMs: Date.now() }))
  try {
    const worker = new Worker(new URL('./freeCompare.worker.ts', import.meta.url), { type: 'module' }) as unknown as FreeCompareWorkerLike
    console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-worker-created', epochMs: Date.now() }))
    return worker
  } catch (error) {
    console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-worker-create-error', epochMs: Date.now(), message: String((error as Error)?.message ?? error) }))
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

  const stopActive = () => {
    const previous = active
    active = null
    previous?.reject(abortError())
  }

  function run(payload: FreeCompareWorkerPayload, hooks: FreeCompareWorkerHooks = {}): Promise<FreeCompareResult> {
    console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-run-enter', epochMs: Date.now() }))
    if (disposed) return Promise.reject(abortError())
    stopActive()
    const worker = factory()
    console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-factory-return', epochMs: Date.now(), created: worker !== null }))
    if (!worker) return Promise.reject(new Error('当前环境无法创建自由对比 Worker'))
    const runId = ++nextRunId
    console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-run-id', epochMs: Date.now(), runId }))

    return new Promise<FreeCompareResult>((resolve, reject) => {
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
        console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-reject', epochMs: Date.now(), runId, message: error instanceof Error ? error.message : String(error) }))
        settled = true
        cleanup()
        reject(error)
      }
      const onAbort = () => fail(abortError())

      worker.onmessage = event => {
        console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-onmessage', epochMs: Date.now(), runId, type: event.data?.type ?? null, messageRunId: event.data?.runId ?? null }))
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
        console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-resolve', epochMs: Date.now(), runId }))
        cleanup()
        resolve(message.result)
      }
      worker.onerror = event => {
        console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-onerror', epochMs: Date.now(), runId, message: workerError(event).message }))
        fail(workerError(event))
      }
      worker.onmessageerror = event => {
        console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-onmessageerror', epochMs: Date.now(), runId }))
        fail(workerError(event))
      }
      if (hooks.signal?.aborted) { onAbort(); return }
      hooks.signal?.addEventListener('abort', onAbort, { once: true })
      console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'client-post-before', epochMs: Date.now(), runId, payload: { requestKeys: Object.keys(payload), optionKeys: Object.keys(payload.options ?? {}) } }))
      try { worker.postMessage({ type: 'run', runId, request: freeCompareToCloneable(payload) }) }
      catch (error) { fail(error) }
    })
  }

  return {
    run,
    cancel: stopActive,
    dispose() { disposed = true; stopActive() },
  }
}
