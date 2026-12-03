export interface PullValueAlgoOptions {
  mode: 'prototype' | 'scope' | 'all'
  report: string
  next: string
  tests: string[]
  customTests: boolean
}

export interface PullValueAlgoJob {
  id: string
  command: string
  displayExecutable: string
  args: string[]
  displayCommand: string
}

export interface PullValueAlgoCommandResult {
  exitCode: number
  signal: string | null
  output: string
}

export interface PullValueAlgoResult extends PullValueAlgoJob {
  exitCode: number
  signal: string | null
  durationMs: number
  headBefore: string
  headAfter: string
  outputTail: string
}

export interface PullValueAlgoDependencies {
  cwd?: string
  readHead?: (cwd: string) => string
  now?: () => number
  runCommand?: (job: PullValueAlgoJob, cwd: string) => Promise<PullValueAlgoCommandResult>
}

export const ROOT: string
export const PROTOTYPE_TEST: string
export const DEFAULT_SCOPE_TESTS: readonly string[]
export const DEFAULT_REPORT: string
export const OUTPUT_TAIL_LINES: number
export const OUTPUT_TAIL_CHARS: number

export function parseArgs(args: string[]): PullValueAlgoOptions
export function buildJobs(options: PullValueAlgoOptions): PullValueAlgoJob[]
export function outputTail(output: unknown): string
export function executeJobs(jobs: PullValueAlgoJob[], dependencies?: PullValueAlgoDependencies): Promise<PullValueAlgoResult[]>
export function main(args: string[], dependencies?: PullValueAlgoDependencies): Promise<number>
