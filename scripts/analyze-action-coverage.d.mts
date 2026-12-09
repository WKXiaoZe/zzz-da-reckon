// @zc-candidate action-coverage-unknown-triage-2026-12-09
/**
 * scripts/analyze-action-coverage.mjs 的类型声明（供 vitest 消费）。
 * 与运行时导出逐符号对账；只声明测试实际消费的四个函数。
 */
export type ActionCoverageParserClass = 'baseline' | 'local-literals' | 'imports-and-config'
export type ActionCoverageExpression = string

export interface ActionCoverageProducerReference {
  file: string
  symbol: string
}

export interface ActionCoverageLocalMoveEvidence {
  found: boolean
  moveIds: string[]
  unresolvedExpressions: string[]
  directMoveProperties: number
}

export interface ActionCoverageEntry extends ActionCoverageLocalMoveEvidence {
  agentId: string
  name: string
  verification: string
  producer: string
  sourcePath: string
  symbol: string
  resolution: 'resolved-static-rows' | 'unresolved'
  parserClass: ActionCoverageParserClass
}

export interface ActionCoverageAnalysis {
  parserLevel: number
  parserClass: ActionCoverageParserClass
  sourceMatrixSha256: string
  baselineUnknown: number
  unknown: number
  resolved: number
  entries: ActionCoverageEntry[]
}

export interface ActionCoverageExtractOptions {
  followLocalHelpers?: boolean
  resolveExternal?: (expression: ActionCoverageExpression) => string[]
}

export interface ActionCoverageCliOptions {
  parserLevel: number
  jsonPath: string | null
}

export declare function parseProducerReference(reference: string): ActionCoverageProducerReference
export declare function extractLocalMoveEvidence(
  source: string,
  symbol: string,
  options?: ActionCoverageExtractOptions,
): ActionCoverageLocalMoveEvidence
export declare function analyzeActionCoverage(options?: {
  root: string
  parserLevel?: number
}): ActionCoverageAnalysis
export declare function parseArgs(argv: string[]): ActionCoverageCliOptions
