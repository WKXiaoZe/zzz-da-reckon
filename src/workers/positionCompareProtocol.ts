/**
 * 位置对比主线程 ↔ Worker 的纯数据协议。
 *
 * 每次运行独占 Worker；runId 同时出现在请求与响应中，主线程据此拒绝旧运行的迟到消息。
 * 载荷只含可结构化克隆的数据，不传 Vue ref、Pinia store、函数或 DOM 对象。
 */
import type { ComparePosition, PositionCompareProgress, PositionCompareRow } from '@/composables/positionCompare'
import type { BossPreset, BossPresetPhase } from '@/types/bossPreset'
import type { TeamPreset } from '@/types/teamPreset'

export interface PositionCompareWorkerPayload {
  /** UI config store 的深拷贝；Worker 用它重建独立求值场景。 */
  configState: Record<string, unknown>
  /** 必须在 Worker 加载 catalog 前继承主线程的 beta 开关。 */
  betaEnabled: boolean
  presets: TeamPreset[]
  boss: BossPreset
  phase: BossPresetPhase
  position: ComparePosition
}

export type PositionCompareWorkerRequest = {
  type: 'run'
  runId: number
  request: PositionCompareWorkerPayload
}

type PositionCompareWorkerErrorMessage = { type: 'error'; runId: number; error: string }

export type PositionCompareWorkerMessage =
  | { type: 'progress'; runId: number; progress: PositionCompareProgress }
  | { type: 'result'; runId: number; result: PositionCompareRow[] }
  | PositionCompareWorkerErrorMessage
