/** scripts/report-ring-coverage.mjs 的类型声明；运行时导出变更时同步本文件。 */

export interface RingCoverageInput {
  allPaths: string[]
  measured: Record<'core' | 'fast' | 'full' | 'curve' | 'optIn', { files: number }>
  exclusions: Record<string, string[]>
}

export interface RingCoverage {
  total: number
  core: number
  fast: number
  full: number
  fullOnly: number
  curve: number
  optIn: number
  corePercent: number
}

export interface FullVerificationEntry {
  at?: unknown
  verifier?: unknown
  head?: unknown
  commit?: unknown
  sha?: unknown
  [key: string]: unknown
}

export type FullCommitDistance =
  | { kind: 'missing' }
  | { kind: 'unknown'; entry: FullVerificationEntry }
  | { kind: 'ok'; entry: FullVerificationEntry; base: string; count: number }

export declare function isFullVerification(verifier: unknown): boolean
export declare function latestFullVerification<T extends FullVerificationEntry>(entries: readonly T[]): T | undefined
export declare function buildRingCoverage(input: RingCoverageInput): RingCoverage
export declare function formatRingCoverage(coverage: RingCoverage): string
export declare function fullCommitDistance(
  entry: FullVerificationEntry | undefined,
  runGit: (args: string[]) => string,
): FullCommitDistance
export declare function formatFullCommitDistance(distance: FullCommitDistance): string
