// @zc-candidate same-fixture-hit-eligibility-bridge
export declare const FORMAT: 'four-agent-hit-prediction/1'
export type EvidenceClass = 'observed' | 'derived' | 'approximate' | 'unresolved'
export interface HitEvidence {
  id: string
  path: string | null
  reason?: string
  value?: unknown
  source?: string | null
  affectedRows?: number | null
  assumption?: string | null
  [key: string]: unknown
}
export interface HitFailedGate {
  id: string
  category: 'observation' | 'environment' | 'implementation' | string
  path: string | null
  reason: string
}
export interface FourAgentEligibilityInput {
  targetAgentId: string | number
  battle?: string | null
  logSha256?: string | null
  raw: any
  config: any
  replay: any
  recovery: any
  readiness: any
  source?: any
  moves?: string[]
  top?: number
}
export interface FourAgentEligibility {
  format: typeof FORMAT
  targetAgentId: string
  battle: string | null
  logSha256: string | null
  eligible: boolean
  predictedDamage: null
  failedGates: HitFailedGate[]
  evidence: Record<EvidenceClass, HitEvidence[]>
  observedHitCount: number
  residualPolicy: string
}
export interface HitPredictionRow {
  index: number
  timeSeconds: number | null
  agentId: string
  moveId: string | null
  groupKey: string | null
  status: string
  gap: string | null
  observed: { final: number | null; finalBasis: 'damage_final' | 'damage' | null; unrounded: number | null }
  predicted: { final: number | null; unrounded: null; basis: string | null }
  predictedDamage: number | null
  residual: { final: number | null; unrounded: null }
  rounding: { observedDelta: number | null; predictedDelta: null }
}
export interface NumericDistribution {
  count: number
  min: number | null
  p25: number | null
  median: number | null
  p75: number | null
  max: number | null
  mean: number | null
}
export interface HitPredictionSummary {
  hitCount: number
  predictedHitCount: number
  residualFinal: { count: number; medianAbsolute: number | null; maxAbsolute: number | null }
  residualUnrounded: { count: null; medianAbsolute: null; maxAbsolute: null }
  observedRounding: NumericDistribution & { integerMatchCount: number; integerMismatchCount: number }
}
export interface FourAgentHitPredictionResult {
  format: typeof FORMAT
  eligible: boolean
  predictedDamage: null
  eligibility: FourAgentEligibility
  engine: null | { path: string | null; buildAlignment: string | null; labels: string[] }
  rejected?: any[]
  hits: HitPredictionRow[]
  moves: Array<HitPredictionSummary & { moveId: string }>
  rounding: HitPredictionSummary['observedRounding'] | null
}
export declare function evaluateFourAgentHitEligibility(input: FourAgentEligibilityInput): FourAgentEligibility
export declare function summarizeFourAgentHitPredictions(rows: HitPredictionRow[]): {
  moves: Array<HitPredictionSummary & { moveId: string }>
  overall: HitPredictionSummary
}
export declare function predictFourAgentHits(input: FourAgentEligibilityInput, dependencies?: {
  fusionIds?: Set<string>
  runEngineBridge?: (source: any, groups: any[], skillPlans: Record<string, any>) => any
}): FourAgentHitPredictionResult
