/** 自由对比真实 Worker：求值不占用页面主线程；只装配请求队伍，绝不同步回落。 */
import type { FreeCompareWorkerMessage, FreeCompareWorkerRequest } from '@/workers/freeCompareProtocol'

function requestAgentIds(request: FreeCompareWorkerRequest['request']): string[] {
  const ids: string[] = []
  const team = (request.configState as { team?: unknown }).team
  if (Array.isArray(team)) {
    for (const member of team) {
      const id = (member as { agentId?: unknown } | null)?.agentId
      if (typeof id === 'string' && id) ids.push(id)
    }
  }
  const options = request.options as { series?: unknown, scenes?: unknown }
  for (const list of [options.series, options.scenes]) {
    if (!Array.isArray(list)) continue
    for (const series of list) {
      const members = (series as { members?: unknown }).members
      if (!Array.isArray(members)) continue
      for (const id of members) if (typeof id === 'string' && id) ids.push(id)
    }
  }
  return [...new Set(ids)]
}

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
    progress({ pct: 0, text: 'Worker：加载求值模块…' })
    const [{ runFreeCompareWorkerRequest, runWorkbenchWorkerRequest }, { ensureAgentMechanics }] = await Promise.all([
      import('@/composables/freeCompare/runner'),
      import('@/mechanics/ensure'),
    ])
    progress({ pct: 0, text: 'Worker：按需装配请求队伍…' })
    await ensureAgentMechanics(requestAgentIds(event.data.request))
    if (!isCurrent(runId)) return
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
