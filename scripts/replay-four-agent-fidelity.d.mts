// @zc-candidate holdout-move-residual-evidence
import type { BuildEvidence, SaveCandidate } from './lib/support-replay-evidence.mjs'

export type FourAgentId = '1251' | '1311' | '1361' | '1671'
export type EvidenceTable = 'build' | 'casts' | 'resourceEvents' | 'hits' | 'buffSpans'
export interface SourceEvidence { count: number; identifiers: string[] }
export interface AgentPresence {
  name: string
  present: boolean
  buildListed: boolean
  eventPresence: boolean
  evidenceOnly: boolean
  sources: Record<EvidenceTable, SourceEvidence>
}
export interface DiscoveryReport {
  format: 'four-agent-discovery/1'
  identityPolicy: string
  agents: Record<FourAgentId, AgentPresence>
  buildIntegrity: {
    scope: 'four-target-agents'
    status: 'partial-event-roster' | 'event-roster-covered' | 'unknown'
    missingFromBuild: FourAgentId[]
    note: string
  }
}
export interface MoveDistributionRow {
  skillId: string | null
  castCount: number | null
  fusedCastInvolvementCount: number | null
  castInvolvementCount: number | null
  hitCount: number | null
  observedDamage: number | null
  damageObservationCount: number | null
  missingDamageHitCount: number | null
  observedDamageBasis: string[]
}
export interface MoveDistribution {
  status: 'observed' | 'unavailable'
  castsAvailable: boolean
  hitsAvailable: boolean
  castRows: number | null
  hitRows: number | null
  observedDamage: number | null
  observedDamageBasis?: string[]
  damageSemantics?: string
  moves: MoveDistributionRow[] | null
}
/** analyze 消费的逐击预测结构；完整预测器类型属于 four-agent-hit-prediction.d.mts。 */
export interface FourAgentHitPredictionRow {
  moveId?: string | null
  predictedDamage?: number | null
  predicted?: {
    final?: number | null
    unrounded?: null
    basis?: string | null
  }
  observed?: {
    final?: number | null
    finalBasis?: 'damage_final' | 'damage' | null
    unrounded?: number | null
  }
}
export interface FourAgentHitPrediction {
  eligible: boolean
  hits?: readonly FourAgentHitPredictionRow[]
  eligibility?: {
    failedGates?: ReadonlyArray<{ id: string }>
  }
  predictedDamage?: number | null
}
export interface FourAgentHitPredictionGate {
  eligible: boolean
  accepted: boolean
  observedHitCount: number | null
  observedFinalHitCount: number | null
  predictedHitCount: number | null
  predictedDamage: number | null
  failedGates: string[]
  reason: string
}

export interface FidelityMechanism {
  id: string
  kind: 'exact' | 'derived' | 'approximate' | 'unresolved'
  observed: unknown
  predicted: unknown
  residual: number | null
  classification: string
  predictionFormula: string
  errorSource: string
  falsificationCondition: string
  predictedDamage?: number | null
  candidateClassifications?: string[]
  [key: string]: unknown
}
export interface AgentFidelity extends AgentPresence {
  moveDistribution: MoveDistribution
  hitPrediction: FourAgentHitPrediction | null
  hitPredictionGate: FourAgentHitPredictionGate
  mechanisms: FidelityMechanism[]
}
export interface FourAgentFidelityReport {
  format: 'four-agent-fidelity/1'
  source: string | null
  predictionFreeze: string
  residualConvention: string
  build: BuildEvidence
  discovery: DiscoveryReport
  damageAcceptance: {
    allowed: boolean
    predictedDamage: null
    perAgent: Partial<Record<FourAgentId, FourAgentHitPredictionGate>>
    reason: string
  }
  agents: Record<FourAgentId, AgentFidelity>
}
export function discover(log: unknown): DiscoveryReport
export function collectMoveDistribution(log: unknown, agentId: FourAgentId, presence?: AgentPresence): MoveDistribution
export function predictAstraC6PaidTimes(times: readonly unknown[], cinemaLevel: unknown): number[]
export interface AnalyzeFourAgentFidelityOptions {
  saveCandidates?: SaveCandidate[]
  source?: string
  hitPredictions?: Partial<Record<FourAgentId, FourAgentHitPrediction>>
}
export function analyzeFourAgentFidelity(log: unknown, options?: AnalyzeFourAgentFidelityOptions): FourAgentFidelityReport
