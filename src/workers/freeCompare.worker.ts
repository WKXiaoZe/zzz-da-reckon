/** 自由对比真实 Worker：求值不占用页面主线程，也绝不同步回落。 */
import '@/mechanics'
import { runFreeCompareWorkerRequest, runWorkbenchWorkerRequest } from '@/composables/freeCompare/runner'
import type { FreeCompareWorkerMessage, FreeCompareWorkerRequest } from '@/workers/freeCompareProtocol'
import { ensureAllAgentMechanics } from '@/mechanics/ensure'

// Worker 不继承主线程注册表；在挂 onmessage 前完成全量装配。
await ensureAllAgentMechanics()

const ctx = self as unknown as {
  postMessage(message: FreeCompareWorkerMessage): void
  onmessage: ((event: MessageEvent<FreeCompareWorkerRequest>) => void) | null
}

let latestRunId = 0
const isCurrent = (runId: number) => latestRunId === runId

ctx.onmessage = async event => {
  if (event.data.type !== 'run' && event.data.type !== 'runWorkbench') return
  const { runId } = event.data
  latestRunId = runId
  try {
    const progress = (value: { pct: number; text: string }) => {
      if (isCurrent(runId)) ctx.postMessage({ type: 'progress', runId, progress: value })
    }
    const result = event.data.type === 'runWorkbench'
      ? await runWorkbenchWorkerRequest(event.data.request, progress)
      : await runFreeCompareWorkerRequest(event.data.request, progress)
    if (!isCurrent(runId)) return
    ctx.postMessage({ type: 'progress', runId, progress: { pct: 1, text: '完成' } })
    ctx.postMessage({ type: 'result', runId, result })
  } catch (error) {
    if (isCurrent(runId)) {
      ctx.postMessage({ type: 'error', runId, error: String((error as Error)?.stack ?? error) })
    }
  }
}
