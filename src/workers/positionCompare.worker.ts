/**
 * 位置对比 Worker：逐队完整引擎求值均在此线程执行。
 *
 * 静态目录由 Worker 自己 fetch；用户现场、Boss 与 beta 开关随请求传入。
 * 求值仍调用主线程历史入口的同一份 computePositionCompare，不存在 Worker 专用近似算法。
 */
import '@/mechanics'
import { createPinia, setActivePinia } from 'pinia'
import { reactive } from 'vue'
import { createAnalysisScenario } from '@/composables/analysisScenario'
import { computePositionCompare } from '@/composables/positionCompare'
import { useCatalogStore } from '@/stores/catalog'
import { createConfigModel, type EvalConfig } from '@/stores/config'
import type {
  PositionCompareWorkerMessage,
  PositionCompareWorkerPayload,
  PositionCompareWorkerRequest,
} from '@/workers/positionCompareProtocol'
import { ensureAllAgentMechanics } from '@/mechanics/ensure'

// Worker 不继承主线程注册表；在挂 onmessage 前完成全量装配。
await ensureAllAgentMechanics()

const ctx = self as unknown as {
  postMessage(message: PositionCompareWorkerMessage): void
  onmessage: ((event: MessageEvent<PositionCompareWorkerRequest>) => void) | null
}

let latestRunId = 0
const isCurrent = (runId: number) => latestRunId === runId

async function run(runId: number, request: PositionCompareWorkerPayload): Promise<void> {
  if (isCurrent(runId)) ctx.postMessage({
    type: 'progress', runId,
    progress: { completed: 0, total: request.presets.length, stage: 'Worker：加载目录与队伍规则' },
  })
  setActivePinia(createPinia())
  const catalog = useCatalogStore()
  catalog.setBetaEnabled(request.betaEnabled)
  await catalog.load()
  await catalog.loadTeammateBuffs()
  if (!catalog.teammateBuffsReady) throw new Error('Worker 队友 Buff 数据未就绪')

  const stateKeys = Object.keys(request.configState)
  const model = createConfigModel(catalog, request.configState) as unknown as Record<string, unknown>
  const $state = reactive(Object.fromEntries(stateKeys.map(key => [key, model[key]])))
  const source = reactive({ ...model, $state }) as unknown as EvalConfig
  const scenario = createAnalysisScenario(source, catalog)
  try {
    const result = await computePositionCompare(scenario, request.presets, request.boss, request.phase, {
      position: request.position,
      onProgress: progress => {
        if (isCurrent(runId)) ctx.postMessage({ type: 'progress', runId, progress })
      },
    })
    if (isCurrent(runId)) ctx.postMessage({ type: 'result', runId, result })
  } finally {
    scenario.dispose()
  }
}

ctx.onmessage = async event => {
  if (event.data.type !== 'run') return
  const { runId, request } = event.data
  latestRunId = runId
  try {
    await run(runId, request)
  } catch (error) {
    if (isCurrent(runId)) {
      ctx.postMessage({ type: 'error', runId, error: String((error as Error)?.stack ?? error) })
    }
  }
}
