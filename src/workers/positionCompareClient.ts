/**
 * 位置对比 Worker 主线程客户端。
 *
 * 取消采用严格 terminate：页面历史上从不发布取消运行的部分结果，因此取消立即终止并以
 * AbortError 结束，不再让 Worker 算到下一队边界。每次新运行也会终止旧 Worker。
 * runId + 当前运行双重过滤，旧进度/结果/finally 均不能覆盖新运行；异常不回退主线程。
 */
import { cloneConfigState } from '@/composables/analysisScenario'
import type { ComparePosition, PositionCompareProgress, PositionCompareRow } from '@/composables/positionCompare'
import type { useCatalogStore } from '@/stores/catalog'
import type { EvalConfig } from '@/stores/config'
import type { BossPreset, BossPresetPhase } from '@/types/bossPreset'
import type { TeamPreset } from '@/types/teamPreset'
import type {
  PositionCompareWorkerMessage,
  PositionCompareWorkerPayload,
  PositionCompareWorkerRequest,
} from '@/workers/positionCompareProtocol'

/** 测试可注入的最小 Worker 接口；生产由 Vite 标准 new URL 入口创建。 */
export interface PositionCompareWorkerLike {
  postMessage(message: PositionCompareWorkerRequest): void
  terminate(): void
  onmessage: ((event: MessageEvent<PositionCompareWorkerMessage>) => void) | null
  onerror: ((event: unknown) => void) | null
  onmessageerror: ((event: unknown) => void) | null
}

export function createPositionCompareWorker(): PositionCompareWorkerLike | null {
  try {
    return new Worker(new URL('./positionCompare.worker.ts', import.meta.url), { type: 'module' }) as unknown as PositionCompareWorkerLike
  } catch {
    return null
  }
}

/** 在主线程一次性捕获完整现场；Worker 不读取页面 store。 */
export function capturePositionCompareWorkerRequest(
  source: EvalConfig,
  catalog: ReturnType<typeof useCatalogStore>,
  presets: TeamPreset[],
  boss: BossPreset,
  phase: BossPresetPhase,
  position: ComparePosition,
): PositionCompareWorkerPayload {
  return cloneConfigState({
    configState: source.$state as unknown as Record<string, unknown>,
    betaEnabled: catalog.betaEnabled,
    presets,
    boss,
    phase,
    position,
  })
}

export interface PositionCompareWorkerHooks {
  signal?: AbortSignal
  onProgress?: (progress: PositionCompareProgress) => void
}

function abortError(): DOMException {
  return new DOMException('位置对比已取消', 'AbortError')
}

function workerError(event: unknown): Error {
  if (event instanceof Error) return event
  const message = (event as Record<string, unknown> | null)?.message
  return new Error(typeof message === 'string' ? message : String(event))
}

export function createPositionCompareWorkerClient(
  factory: () => PositionCompareWorkerLike | null = createPositionCompareWorker,
) {
  let nextRunId = 0
  let disposed = false
  let active: { runId: number; reject: (error: DOMException) => void } | null = null

  const stopActive = () => {
    const previous = active
    active = null
    previous?.reject(abortError())
  }

  function run(payload: PositionCompareWorkerPayload, hooks: PositionCompareWorkerHooks = {}): Promise<PositionCompareRow[]> {
    if (disposed) return Promise.reject(abortError())
    stopActive()
    const worker = factory()
    if (!worker) return Promise.reject(new Error('当前环境无法创建位置对比 Worker'))
    const runId = ++nextRunId

    return new Promise<PositionCompareRow[]>((resolve, reject) => {
      let settled = false
      let lastCompleted = 0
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
          const raw = message.progress.completed
          const completed = Number.isFinite(raw) ? Math.max(lastCompleted, Math.max(0, Math.min(message.progress.total, raw))) : lastCompleted
          lastCompleted = completed
          hooks.onProgress?.({ completed, total: message.progress.total, stage: message.progress.stage })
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
        worker.postMessage({ type: 'run', runId, request: cloneConfigState(payload) })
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
