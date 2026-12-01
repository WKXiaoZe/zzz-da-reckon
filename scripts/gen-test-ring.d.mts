/** scripts/gen-test-ring.mjs 的类型声明（供 vitest 消费；先例：scripts/zc-where.d.mts）。 */

/** Vitest 绝对/相对 suite 路径 → 仓库相对 POSIX 测试路径。 */
export declare function normalizeReportTestPath(rawPath: string, repoRoot?: string): string

/** 校验完整 Vitest JSON 报告，返回当前仓库相对路径 → 实测秒数。 */
export declare function entriesFromReport(report: unknown, repoRoot?: string): Record<string, number>
