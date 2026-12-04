/** scripts/gen-test-ring.mjs 的类型声明（供 vitest 消费）。 */

export interface GitTestManifest {
  paths: string[]
  gitlinks: string[]
}

/** 解析 NUL 分隔的 git ls-files 输出；排除 gitlink 与 .zc/worktrees。 */
export declare function parseGitTestManifest(output: string): GitTestManifest

/** 通过 Git 获取 tracked + 非忽略 untracked；execFile 仅供测试注入。 */
export declare function readGitTestManifest(root?: string, options?: {
  execFile?: (
    command: string,
    args: string[],
    options: { cwd: string; encoding: string; maxBuffer: number },
  ) => string
}): GitTestManifest

/** 规范化排序后的测试路径 manifest 的 SHA-256。 */
export declare function fingerprintManifest(paths: string[]): string

/** 生成器源文件的 SHA-256；缺省为当前 gen-test-ring.mjs。 */
export declare function computeGeneratorSha256(path?: string): string

/** source HEAD + 生成器 SHA-256 + manifest SHA-256 的版本指纹。 */
export declare function createVersionFingerprint(input: {
  sourceHead: string
  generatorSha256: string
  manifestSha256: string
}): string

/** Vitest 绝对/相对 suite 路径 → 仓库相对 POSIX 测试路径。 */
export declare function normalizeReportTestPath(rawPath: string, repoRoot?: string): string

/** 交叉校验结果：entries 是路径 → 秒；crossCheckWarnings 是被 reporter 墙钟救回来的文件数。 */
export interface TestReportMeasurement {
  entries: Record<string, number>
  crossCheckWarnings: number
}

/** 保留旧读数时逐路径记录的 stale 证据。 */
export interface StaleDurationEntry {
  seconds: number
  reason: 'missing-from-report'
  sourceHead: string | null
  versionFingerprint: string | null
}

export interface TestDurationsDocument {
  schemaVersion: 2
  measuredAt: string
  measuredHead: string
  sourceHead: string
  measuredBy: string
  generatorSha256: string
  manifestSha256: string
  versionFingerprint: string
  entriesFingerprint: string
  crossCheckWarnings: number
  entries: Record<string, number>
  staleEntries: Record<string, StaleDurationEntry>
  unmeasuredEntries: string[]
  [key: string]: unknown
}

/**
 * 校验完整 Vitest JSON 报告并生成计时。
 * vitest 3 用 numTotalTestSuites === suites.length；vitest 4 改用 Σ assertionResults === numTotalTests。
 * reporter 差异 >2× 且 >1s 时采用 reporter 并计入 crossCheckWarnings。
 */
export declare function measureTestReport(
  report: unknown,
  repoRoot?: string,
  options?: { logText?: string },
): TestReportMeasurement

/** 被测源码版本：GEN_TEST_RING_HEAD 优先，未指定才回落 git rev-parse HEAD。 */
export declare function resolveMeasuredHead(input: {
  envHead?: string
  gitHead?: string
}): string | undefined

/** 兼容视图：只要 entries。传 options 才有 reporter 交叉校验。 */
export declare function entriesFromReport(
  report: unknown,
  repoRoot?: string,
  options?: { logText?: string },
): Record<string, number>

/** 纯 reconciliation：新测量、保留 stale、从未测量三类互不重叠；缺测不填 0。 */
export declare function buildTestDurationsDocument(input: {
  report: unknown
  repoRoot?: string
  logText?: string
  manifestPaths: string[]
  sourceHead: string
  generatorSha256: string
  oldDocument?: {
    entries?: Record<string, number>
    staleEntries?: Record<string, StaleDurationEntry>
    sourceHead?: string
    measuredHead?: string
    versionFingerprint?: string
    [key: string]: unknown
  }
  measuredAt?: string
  measuredBy?: string
}): TestDurationsDocument
