/**
 * 独占 Worker 运行的共享控制消息。
 *
 * runId 关联同一次运行；progress 使用 BatchProgress，error 携带可结构化克隆的序列化异常。
 * result 的载荷因业务而异，仍由各 worker 协议自行声明。
 */
import type { BatchProgress } from '@/composables/batchTask'

export type WorkerProgressMessage = {
  type: 'progress'
  runId: number
  progress: BatchProgress
}

export type WorkerErrorMessage = {
  type: 'error'
  runId: number
  error: string
}
