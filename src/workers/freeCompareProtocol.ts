/**
 * 自由对比主线程 ↔ Worker 的纯数据协议。
 * 每次运行独占 Worker；runId 出现在所有消息中，迟到的进度/结果不能覆盖新运行。
 */
import type { BatchProgress } from '@/composables/batchTask'
import type { FreeCompareOptions, FreeCompareResult } from '@/composables/freeCompare/engine'
import type { RowFusionRule } from '@/logicEditor/types'

/** 场景、控制句柄与进度函数由 Worker 入口接线，其余求值参数完整保留。 */
export type FreeCompareWorkerOptions = Omit<FreeCompareOptions, 'control' | 'onProgress'>

export interface FreeCompareWorkerPayload {
  /** cloneConfigState(source.$state) 的产物；Worker 用它重建源模型与独立场景。 */
  configState: Record<string, unknown>
  fusionRules: RowFusionRule[]
  /** 必须在 Worker 加载目录之前应用。 */
  betaEnabled: boolean
  options: FreeCompareWorkerOptions
}

export interface FreeCompareWorkerRequest {
  type: 'run'
  runId: number
  request: FreeCompareWorkerPayload
}

export type FreeCompareWorkerMessage =
  | { type: 'progress'; runId: number; progress: BatchProgress }
  | { type: 'result'; runId: number; result: FreeCompareResult }
  | { type: 'error'; runId: number; error: string }
