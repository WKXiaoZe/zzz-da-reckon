/** scripts/test-ring.mjs 的类型声明（供 vitest 消费；先例：scripts/zc-where.d.mts）。
 *
 * ⚠ 判据 14-C 会拿本文件与 .mjs 的运行时导出逐符号对账（多声明/漏声明都红）——
 * 改 test-ring.mjs 的 export 时**必须同步改这里**。
 *
 * 路径身份与 unknown 口径（实现锚：scripts/lib/test-duration-keys.mjs）：
 * - 路径身份是唯一身份：新 path 键精确命中；旧 basename 键只在仓库中唯一对应一个路径时可用，重名一律 unknown。
 * - unknown 在 core/fast 一律排除（fail-closed），full 保留。刷新 test-durations.json 前，
 *   full 的 unknown-kept 就是真实读数，不要去把它压到 0。
 * - 新增、删除或改名 export 都必须同步对应 .d.mts；判据 14-C 逐符号对账，多声明/漏声明都红。
 */

export interface RingOptions {
  allPaths?: string[]
  durations?: Record<string, number>
  curvePaths?: string[]
  optInPaths?: string[]
  invariantPaths?: string[]
  coreMaxSeconds?: number
  fastMaxSeconds?: number
  forceHeavyPaths?: string[]
}

export declare const ROOT: string

export declare const TEST_FILE_PATHS: string[]
export declare function createDurationLookup(allPaths: string[], entries: Record<string, number>): (filePath: string) => number | undefined
export declare function computeExclusionPaths(ring: string, options: RingOptions): string[]

/** 逐文件实测秒数（文件名 → 秒）。输入 = scripts/lib/test-durations.json（全量 json 产物派生） */
export declare const MEASURED_SECONDS: Record<string, number>

/** 实测日期与提交（读数出处；换尺时它会变） */
export declare const MEASURED_AT: string
export declare const MEASURED_HEAD: string

/** 每对话那圈必须保留的跨切面不变量（哪怕 > CORE_MAX_SECONDS） */
export declare const CORE_INVARIANTS: { file: string; why: string }[]

/** core 环的时长门槛：单文件实测 ≥ 它且不在 CORE_INVARIANTS 里 ⇒ 出 core（**由派生清单执行**） */
export declare const CORE_MAX_SECONDS: number

/** fast 环的时长门槛：≥ 它的才在 core 之上继续砍 */
export declare const FAST_MAX_SECONDS: number

/** core 环排除集（**由 MEASURED_SECONDS 派生**，不是手写；每条带实测秒数） */
export declare const CORE_EXCLUDES: { file: string; seconds: number | null; why: string }[]

/** 难度曲线族（curve 环只跑这些） */
export declare const CURVE_FILES: string[]
export declare const CURVE_PATHS: string[]

/** curve 内部分档：>1000s 为 heavy；无可靠计时 fail-closed 归 heavy，其余为 light */
export declare const CURVE_HEAVY_MIN_SECONDS: number
export declare const CURVE_HEAVY_FILES: string[]
export declare const CURVE_LIGHT_FILES: string[]
export declare const CURVE_HEAVY_PATHS: string[]
export declare const CURVE_LIGHT_PATHS: string[]

/** opt-in 环（2026-11-20 用户裁决方案 B）：timeGolden 与 timeFillRatchet 只从该入口运行 */
export declare const OPT_IN_FILES: string[]
export declare const OPT_IN_PATHS: string[]
export declare const RING_ADVICE: { ring: 'fast' | 'full' | 'curve'; match: RegExp; why: string }[]

/** 环 → 该环排除的仓库相对路径清单 */
export declare function exclusionPathsFor(ring: string, options?: RingOptions): string[]

/** 环 → 该环排除的文件名清单 */
export declare function excludesFor(ring: string, options?: RingOptions): string[]

/** 环 → vitest 的 --exclude 参数 */
export declare function vitestArgsFor(ring: string, options?: RingOptions): string[]

/** 执行入口映射：curve 缺省恒为全量；light/heavy 只能由显式命令或 flag 选择 */
export declare function executionRingFor(command: string, flag?: string): string

export interface RingMeasurement {
  seconds: number
  files: number
  longest: { file: string; seconds: number }
  unknown: number
  unknownKept: number
  stale: number
  unmeasured: number
  noRecord: number
}

/** 环 → 保住多少文件 / CPU 秒 / 最长文件与未知计时数（派生值） */
export declare function measureRing(ring: string): RingMeasurement

/** 四环与 curve 分档实测（派生自 MEASURED_SECONDS；改清单时自动更新） */
export declare const RING_MEASURED: Record<string, RingMeasurement>

export interface DurationFreshness {
  stale: boolean
  reasons: string[]
  effectiveSourceHead: string
  currentVersionFingerprint: string
}

/** 纯版本对拍；sourceChanged=false 允许只提交实测表/文档而不产生伪 stale。 */
export declare function resolveDurationFreshness(document: {
  schemaVersion?: number
  measuredHead?: string
  sourceHead?: string
  generatorSha256?: string
  manifestSha256?: string
  versionFingerprint?: string
}, current: {
  currentHead: string
  sourceChanged?: boolean
  generatorSha256: string
  manifestSha256: string
}): DurationFreshness

export interface CurveTestSelection {
  ring: 'none' | 'scope' | 'curve-light' | 'curve-heavy'
  files: { path: string; tier: 'scope' | 'light' | 'heavy'; env: Record<string, string>; reasons: string[] }[]
  allCurve: boolean
  command: string
}

/** diff → 精确曲线文件与档级；agent 使用 manifest 覆盖和燃烧分片，core fail-closed 到全 curve。 */
export declare function selectCurveTests(changedPaths: string[]): CurveTestSelection

/** 按改动路径给出「这次该跑到哪一环」（只提示，不阻断） */
export declare function adviseFor(changedPaths: string[]): {
  ring: 'core' | 'fast' | 'full' | 'curve'
  hits: { path: string; ring: 'fast' | 'full' | 'curve'; why: string }[]
  curve: CurveTestSelection
}
