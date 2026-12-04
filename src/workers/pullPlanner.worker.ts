/**
 * 抽卡规划器 Worker：真实 beam / 精确 DP / LNS / VCG 全部在此线程执行。
 *
 * 静态目录三件套由 Worker 自己 fetch；用户现场、Boss、beta 开关与行融合规则随请求传入。
 * 计算调用与主线程历史入口完全相同的 runPullPlanner，不存在 Worker 专用近似算法。
 */
import '@/mechanics' // 仅保留机制入口导入；实际注册由下方 ensureAllAgentMechanics 显式完成。
import { createPinia, setActivePinia } from 'pinia'
import { reactive } from 'vue'
import { createAnalysisScenario } from '@/composables/analysisScenario'
import { runPullPlanner } from '@/composables/pullPlannerEngine'
import { setActiveRowFusionRules } from '@/logicEditor/fusion'
import { useCatalogStore } from '@/stores/catalog'
import { createConfigModel, type EvalConfig } from '@/stores/config'
import type { PullPlannerWorkerMessage, PullPlannerWorkerPayload, PullPlannerWorkerRequest } from '@/workers/pullPlannerProtocol'
import { ensureAllAgentMechanics } from '@/mechanics/ensure'

// Worker 不继承主线程注册表；在挂 onmessage 前完成全量装配。
await ensureAllAgentMechanics()

const ctx = self as unknown as {
  postMessage(message: PullPlannerWorkerMessage): void
  onmessage: ((event: MessageEvent<PullPlannerWorkerRequest>) => void) | null
}

let latestRunId = 0
const isCurrent = (runId: number) => latestRunId === runId
const progress = (runId: number, pct: number, text: string) => {
  if (isCurrent(runId)) ctx.postMessage({ type: 'progress', runId, progress: { pct, text } })
}

async function run(runId: number, request: PullPlannerWorkerPayload): Promise<void> {
  progress(runId, 0, 'Worker：加载目录与队伍规则…')
  setActivePinia(createPinia())
  const catalog = useCatalogStore()
  catalog.setBetaEnabled(request.betaEnabled)
  await catalog.load()
  await catalog.loadTeammateBuffs()
  await catalog.loadBuildRecommendations()
  if (!catalog.teammateBuffsReady) throw new Error('Worker 队友 Buff 数据未就绪')
  setActiveRowFusionRules(request.fusionRules)

  // 用纯 configState 重建源模型，再由统一场景入口派生独立求值场景。
  const stateKeys = Object.keys(request.configState)
  const model = createConfigModel(catalog, request.configState) as unknown as Record<string, unknown>
  const $state = reactive(Object.fromEntries(stateKeys.map(key => [key, model[key]])))
  const source = reactive({ ...model, $state }) as unknown as EvalConfig
  const scenario = createAnalysisScenario(source, catalog)
  try {
    progress(runId, 0, 'Worker：场景就绪，开始规划…')
    const result = await runPullPlanner({
      ...request.options,
      scenario,
      allBosses: request.allBosses,
      onProgress: p => progress(runId, p.pct, p.text),
    })
    if (!isCurrent(runId)) return
    progress(runId, 1, '完成')
    ctx.postMessage({ type: 'result', runId, result })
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
