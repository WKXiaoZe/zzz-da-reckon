/** scripts/lib/free-compare-cpu-probe.mjs 的精确声明；运行时导出一一对应。 */
export declare const PERFORMANCE_METRIC_NAMES: readonly ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration']
export declare const DEFAULT_STARTUP_JITTER_POINTS: 2

export interface ProcStat {
  pid: number
  comm: string
  state: string
  ppid: number
  utime: number
  stime: number
  startTimeTicks: number
}
export interface ProcessRow extends ProcStat { cmdline?: string }
export interface RawProcSample {
  epochMs: number
  utime: number
  stime: number
  startTimeTicks?: number
}
export interface RendererSample {
  sampleIndex: number
  epoch_ms: number
  offset_ms: number | null
  dt_ms: number | null
  pid: number | null
  previousCpuPct: number | null
  cpuPct: number | null
  status: '已测' | '未测'
  reason: string | null
  startupJitter: boolean
  includeInJudgement: boolean
  previousRaw: RawProcSample | null
  currentRaw: RawProcSample | null
}
export interface RendererSummary {
  pid: number
  stableCount: number
  medianCpuPct: number | null
  minCpuPct: number
  maxCpuPct: number
}
export type CpuMetricValues = Record<'TaskDuration' | 'ScriptDuration' | 'LayoutDuration' | 'RecalcStyleDuration', number | null>

export declare function parseProcStat(text: string): ProcStat
export declare function cpuPercent(previous: RawProcSample | null, current: RawProcSample | null, dtMs: number, clockTicks: number): number | null
export declare function median(values: number[]): number | null
export declare function freeCompareDebugText(args?: Array<{ value?: unknown; description?: string; unserializableValue?: string } | null | undefined> | null): string | null
export interface WorkerTargetInfo {
  targetId?: string
  type?: string
  url?: string
  attached?: boolean
  [key: string]: unknown
}
export declare function workerTargets(targetInfos?: Array<WorkerTargetInfo | null | undefined> | null): WorkerTargetInfo[]
export declare function descendantRendererPids(rootPid: number, processes: ProcessRow[]): number[]
export declare function buildRendererSample(input: {
  sampleIndex: number
  epochMs: number
  clickEpochMs?: number | null
  pid?: number | null
  previousRaw?: RawProcSample | null
  currentRaw?: RawProcSample | null
  previousCpuPct?: number | null
  clockTicks: number
  startupJitter?: boolean
  error?: string | null
}): RendererSample
export declare function summarizeCpuSamples(samples: RendererSample[], hasResult: boolean, startupJitterPoints?: number): {
  verdict: '性能' | '并发' | '未定论'
  stableSampleCount: number
  excludedStartupCount: number
  unmeasuredCount: number
  rendererSummaries: RendererSummary[]
}
export declare function performanceMetricValues(metrics?: Array<{ name: string; value: number }> | null): CpuMetricValues
export declare function diffPerformanceMetrics(previous?: Partial<CpuMetricValues> | null, current?: Partial<CpuMetricValues> | null): CpuMetricValues
