/** scripts/mutation-smoke.mjs 的类型声明。 */
export type MutationKind = 'boundary-flip' | 'constant-change' | 'predicate-negation' | 'early-return' | 'side-effect-deletion'
export type KillReason = 'assertion' | 'compile-error' | 'timeout' | 'baseline-red' | 'survived' | 'infrastructure-error'
export type MutationStatus = 'killed' | 'surviving' | 'invalid' | 'blocked'

export interface MutationTarget {
  id: string
  file: string
  kind: MutationKind
  oldString: string
  newString: string
  tests: string[]
  faultSemantics: string
  timeoutMs?: number
}
export interface ProcessRun {
  exitCode: number | null
  output: string
  timedOut?: boolean
}
export interface RunEvidence {
  exitCode: number | null
  signal?: string | null
  timedOut?: boolean
  durationMs: number
  outputTail: string
}
export interface BaselineEvidence extends RunEvidence {
  status: 'PASS' | 'FAIL' | 'NOT_RUN'
}
export interface MutationResult {
  id: string
  file: string
  kind: MutationKind
  faultSemantics: string
  mutation: { oldString: string; newString: string }
  tests: string[]
  head: string
  status: MutationStatus
  killed: boolean
  killReason: KillReason
  baseline: BaselineEvidence
  mutant: RunEvidence | null
  failureTail: string
  durationMs: number
  worktree: string
  tempRoot: string
  cleanupRemoved: boolean
  cleanupError: string | null
  reproduceCommand: string
}
export interface MutationKindCount {
  total: number
  killed: number
  surviving: number
  invalid: number
  blocked: number
}
export interface UnkilledResult {
  id: string
  file: string
  kind: MutationKind
  mutation: { oldString: string; newString: string }
  reason: KillReason
  reproduceCommand: string
}
export interface MutationSummary {
  total: number
  cleanBaseline: number
  killed: number
  surviving: number
  invalid: number
  blocked: number
  byKind: Record<string, MutationKindCount>
  missingKinds: MutationKind[]
  unkilled: UnkilledResult[]
  exitCode: 0 | 2 | 3
}
export interface MutationRunSummary extends MutationSummary {
  head: string
  results: MutationResult[]
}
export interface RunOptions {
  root?: string
  targets: MutationTarget[]
  only?: string
  nodeModules?: string
  timeoutMs?: number
  requireAllKinds?: boolean
  createdRoots?: Set<string>
}

export declare const MUTATION_KINDS: readonly MutationKind[]
export declare const KILL_REASONS: readonly KillReason[]
export declare function replaceOnce(text: string, oldString: string, newString: string): string
export declare function outputTail(text: string, maxLines?: number): string
export declare function classifyMutantRun(run: ProcessRun): { status: MutationStatus; killed: boolean; killReason: KillReason }
export declare function canCleanupWorktree(tempRoot: string, worktree: string, createdRoots: Set<string>, tempBase?: string): boolean
export declare function validateTargets(targets: MutationTarget[], options?: { requireAllKinds?: boolean }): MutationKind[]
export declare function runMutationTarget(target: MutationTarget, options?: Omit<RunOptions, 'targets' | 'only' | 'requireAllKinds'> & { head: string }): Promise<MutationResult>
export declare function summarizeResults(results: MutationResult[], options?: { requireAllKinds?: boolean }): MutationSummary
export declare function runMutationSmoke(options: RunOptions): Promise<MutationRunSummary>
