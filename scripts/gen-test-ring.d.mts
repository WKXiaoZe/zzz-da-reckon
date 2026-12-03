/** scripts/gen-test-ring.mjs 的类型声明（供 vitest 消费；先例：scripts/zc-where.d.mts）。 */

/** Vitest 绝对/相对 suite 路径 → 仓库相对 POSIX 测试路径。 */
export declare function normalizeReportTestPath(rawPath: string, repoRoot?: string): string

/** 交叉校验结果：entries 是路径 → 秒；crossCheckWarnings 是被 reporter 墙钟救回来的文件数。 */
export interface TestReportMeasurement {
  entries: Record<string, number>
  crossCheckWarnings: number
}

/**
 * 校验完整 Vitest JSON 报告并生成计时。
 * vitest 3 用 numTotalTestSuites === suites.length；vitest 4 该值含 describe，故改用 Σ assertionResults === numTotalTests。
 * logText = 默认 reporter 的输出（可选）：个别文件的 JSON span 是垃圾值（实测 0.009s vs 真值 203.7s），
 * 只有它能把真值救回来；差异 >2× 且 >1s 时点名并计入 crossCheckWarnings。
 */
export declare function measureTestReport(
  report: unknown,
  repoRoot?: string,
  options?: { logText?: string },
): TestReportMeasurement

/**
 * 被测源码版本的取法：GEN_TEST_RING_HEAD 优先（worktree 里跑的读数不等于主仓库 HEAD），
 * 未指定才回落 git rev-parse HEAD。envHead 会 trim，空白串等同未指定。
 */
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
