export interface FormulaApi {
  LEVEL_COEFF_60: number
  LEVEL_MULT_60: number
  defenseMultiplierDetail(
    enemyDefense: number,
    enemyDefReduction: number,
    enemyDefFlatReduction: number,
    penRatio: number,
    penFlat: number,
  ): { multiplier: number; effectiveDef: number }
  resistanceMultiplierDetail(
    baseResistance: number,
    resReduction: number,
    resIgnore?: number,
  ): { multiplier: number; effectiveRes: number }
}
export interface FieldCoverage {
  totalRows: number
  joinedRows: number
  unjoinedRows: number
  finite: number
  missing: number
  invalid: number
  excluded: number
}
export interface ResidualSample {
  run: string
  seq: number
  field: string
  observed: number
  predicted: number
  residual: number
  absoluteResidual: number
  relativeResidual: number
  target: string | null
  element: string | null
}
export interface ResidualStats {
  count: number
  exact: number
  nonExact: number
  floatingTolerance: number
  systematicNonZero: number
  medianAbs: number | null
  p95Abs: number | null
  p99Abs: number | null
  maxAbs: number | null
  medianSigned: number | null
  relativeP95: number | null
  absoluteBuckets: Array<{ bucket: string; count: number }>
  relativeBuckets: Array<{ bucket: string; count: number }>
}
export interface MetricResult {
  name: string
  status: 'evaluated' | 'notEvaluated'
  notEvaluatedReason: string | null
  formula: string
  anchor: string
  totalRows: number
  joinedRows: number
  unjoinedRows: number
  evaluatedRows: number
  excludedRows: number
  exclusionReasons: Record<string, number>
  fields: Record<string, FieldCoverage>
  residual: ResidualStats
  samples: ResidualSample[]
  attributionGroupCount: number
  attributionGroups: Array<Record<string, unknown>>
}
export interface JoinStats {
  totalHitRows: number
  totalDiagnosticRows: number
  joinedRows: number
  invalidHitIdentityRows: number
  invalidDiagnosticIdentityRows: number
  hitDuplicateKeys: number
  diagnosticDuplicateKeys: number
  hitRowsInDuplicateKeys: number
  diagnosticRowsInDuplicateKeys: number
  diagnosticRowsMissingHit: number
  hitRowsMissingDiagnostic: number
  ambiguousHitRows: number
  ambiguousDiagnosticRows: number
}
export interface PackAuditResult {
  run: string
  configDefense: unknown
  totalHitRows: number
  defRows: number
  resRows: number
  enemyDefMissingRows: number
  enemyDefInvalidRows: number
  joins: { defense: JoinStats; resistance: JoinStats }
  elementCounts: Record<string, number>
  unobservedElements: string[]
  finiteStunMultipliers: number
  metrics: Record<string, MetricResult>
}
export interface AuditResult {
  schema: 'upstream-351-hit-multipliers/1'
  status: 'done' | 'blocked'
  diagnosticOnly: true
  independentPerHitEvaluator: false
  root: string
  packCount: number
  auditedPackCount: number
  readErrors: Array<Record<string, unknown>>
  totals: {
    packCount: number
    hits: number
    defRows: number
    resRows: number
    configDefenseNullPacks: number
    configDefenseFinitePacks: number
    configDefenseInvalidPacks: number
    enemyDefMissingRows: number
    enemyDefInvalidRows: number
    enemyDefMissingRowsInConfigDefenseNullPacks: number
  }
  joins: { defense: JoinStats; resistance: JoinStats }
  tolerances: Record<string, unknown>
  metrics: Record<string, MetricResult>
  notEvaluated: Array<Record<string, unknown>>
  resistanceElements: Record<string, unknown>
  packs: Array<Record<string, unknown>>
}
export declare const DEFAULT_ROOT: string
export declare const USAGE: string
export declare const FP_ABS_TOLERANCE: number
export declare const FP_REL_TOLERANCE: number
export declare const BUCKET_EDGES: readonly number[]
export declare function verifyFormulaAnchors(root: string): Array<{ file: string; snippet: string }>
export declare function parseArgs(argv: string[]): { help: boolean; root: string; json: boolean }
export declare function auditPack(
  input: { run: string; config: unknown; replay: unknown },
  formulas: FormulaApi,
): PackAuditResult
export declare function auditDirectory(root: string, formulas: FormulaApi): AuditResult
export declare function discoverReplayPacks(root: string): Array<{ run: string; packDir: string; relativePackDir: string }>
export declare function formatText(result: AuditResult): string
