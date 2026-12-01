/**
 * 抽卡规划器主线程 ↔ Worker 的纯数据协议。
 *
 * 每次运行独占一个 Worker；runId 同时出现在请求与每一种响应里，主线程据此拒绝旧运行的迟到消息。
 * 此模块只声明可结构化克隆的数据，不放 Vue ref、Pinia store、函数或 DOM 对象。
 */
import type { BatchProgress } from '@/composables/batchTask'
import type { PlannerRunOptions, PlannerRunResult } from '@/composables/pullPlannerEngine'
import type { RowFusionRule } from '@/logicEditor/types'
import type { BossPreset } from '@/types/bossPreset'

/** Worker 内的场景、取消与进度由入口另行接线，其余选项原样复用同一规划入口。 */
export type PullPlannerWorkerOptions = Omit<
  PlannerRunOptions,
  'scenario' | 'allBosses' | 'control' | 'onProgress'
>

export interface PullPlannerWorkerPayload {
  /** UI config store 的深拷贝；Worker 用它重建独立场景。 */
  configState: Record<string, unknown>
  /** 主线程已激活的行融合规则；Worker 没有启动入口，必须显式携带。 */
  fusionRules: RowFusionRule[]
  /** 主线程目录的 beta 开关，须在 Worker 加载 catalog 前设置。 */
  betaEnabled: boolean
  /** 完整 Boss 预设用于构造期轴；快照在发送前剥掉响应式代理。 */
  allBosses: BossPreset[]
  options: PullPlannerWorkerOptions
}

export type PullPlannerWorkerRequest = {
  type: 'run'
  runId: number
  request: PullPlannerWorkerPayload
}

type PullPlannerWorkerErrorMessage = { type: 'error'; runId: number; error: string }

export type PullPlannerWorkerMessage =
  | { type: 'progress'; runId: number; progress: BatchProgress }
  | { type: 'result'; runId: number; result: PlannerRunResult }
  | PullPlannerWorkerErrorMessage
