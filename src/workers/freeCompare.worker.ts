/** 自由对比真实 Worker：求值不占用页面主线程，也绝不同步回落。 */
import '@/mechanics'
import { runFreeCompareWorkerRequest } from '@/composables/freeCompare/runner'
import type { FreeCompareWorkerMessage, FreeCompareWorkerRequest } from '@/workers/freeCompareProtocol'
import { ensureAllAgentMechanics } from '@/mechanics/ensure'

console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'worker-module-enter', epochMs: Date.now(), href: self.location.href }))
// Worker 不继承主线程注册表；在挂 onmessage 前完成全量装配。
console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'worker-ensure-before', epochMs: Date.now() }))
await ensureAllAgentMechanics()
console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'worker-ensure-after', epochMs: Date.now() }))

const ctx = self as unknown as {
  postMessage(message: FreeCompareWorkerMessage): void
  onmessage: ((event: MessageEvent<FreeCompareWorkerRequest>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
}

ctx.onerror = event => {
  console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'worker-ctx-onerror', epochMs: Date.now(), message: event.message }))
}

let latestRunId = 0
const isCurrent = (runId: number) => latestRunId === runId

ctx.onmessage = async event => {
  if (event.data.type !== 'run') return
  const { runId, request } = event.data
  console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'worker-onmessage', epochMs: Date.now(), runId, payload: { requestKeys: Object.keys(request), optionKeys: Object.keys(request.options ?? {}) } }))
  latestRunId = runId
  try {
    console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'worker-calc-before', epochMs: Date.now(), runId }))
    const result = await runFreeCompareWorkerRequest(request, progress => {
      if (isCurrent(runId)) ctx.postMessage({ type: 'progress', runId, progress })
    })
    if (!isCurrent(runId)) return
    console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'worker-calc-after', epochMs: Date.now(), runId }))
    ctx.postMessage({ type: 'progress', runId, progress: { pct: 1, text: '完成' } })
    console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'worker-result-post', epochMs: Date.now(), runId }))
    ctx.postMessage({ type: 'result', runId, result })
  } catch (error) {
    if (isCurrent(runId)) {
      console.log('[DEBUG-FREECOMPARE] ' + JSON.stringify({ stage: 'worker-error-post', epochMs: Date.now(), runId, message: String((error as Error)?.message ?? error) }))
      ctx.postMessage({ type: 'error', runId, error: String((error as Error)?.stack ?? error) })
    }
  }
}
