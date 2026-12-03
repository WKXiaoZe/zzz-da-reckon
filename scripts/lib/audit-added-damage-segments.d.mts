/** scripts/lib/audit-added-damage-segments.mjs 的调用方类型。 */
export declare const FORMAT: 'added-damage-segments/1'
export declare const CLASSIFICATIONS: readonly ['no-added', 'added-but-comparable', 'state-split-incomparable', 'insufficient-evidence']
export type Classification = typeof CLASSIFICATIONS[number]
export interface HitState {
  crit: boolean
  stunned: boolean
  stunMultiplier: number | null
  effectiveDefense: number
  defMultiplier: number
  damageBonusMultiplier: number
  damageTakenMultiplier: number
  resistanceMultiplier: number
  finalMultiplier: number
  critMultiplier: number | null
}
export interface RawHit {
  damage_owner_id?: unknown
  attacker?: unknown
  skill_id?: unknown
  result_seq?: unknown
  time_s?: unknown
  damage?: unknown
  hit_split?: unknown
  added_damage?: unknown
  crit?: unknown
  crit_raw?: unknown
  during_stun?: unknown
  [key: string]: unknown
}
export interface SingleHitGroup {
  key: string
  agentId: string
  moveId: string
  state: HitState
  stateKey: string
  n: number
  damage: number
  rowCalls: number
  enginePerRowCall: number | null
  ratio: number | null
  status: string
  gap?: string | null
  [key: string]: unknown
}
export interface SingleHitReport {
  source: string
  groups: SingleHitGroup[]
  [key: string]: unknown
}
export interface RawLog {
  hits: RawHit[] | { columns: string[]; rows: unknown[][]; values?: Record<string, unknown[]> }
  build?: unknown
  teamOrder?: unknown
  [key: string]: unknown
}
export interface RawLocator {
  rawIndex: number | null
  resultSeq: number | null
  timeS: number | null
  crit: boolean | null
  stunned: boolean | null
  stateKey: string
  damage: number
  hitSplit: number
  addedDamage: number | null
  officialGroupPath: string | null
}
export interface WindowEvidence {
  window: number
  canonical: boolean
  splitSum: number
  ownSplit: number
  complementarySplit: number
  stateKeys: string[]
  ownRows: RawLocator[]
  complementaryRows: RawLocator[]
  addedTailRows: RawLocator[]
  crossStateAddedTail: boolean
  fullSingleGroupCoverage: boolean
}
export interface AuditedGroup {
  reportPath: string
  rawPath: string
  officialJsonPath: string
  key: string
  agentId: string
  moveId: string
  crit: boolean
  stunned: boolean
  stateKey: string
  classification: Classification
  reasons: string[]
  addedCandidate: boolean
  status: string
  gap: string | null
  n: number
  damage: number
  hitSplit: number
  realPerRowCall: number | null
  resultPerDamageRange: { min: number | null; max: number | null }
  reportedRatio: number | null
  frontRows: RawLocator[]
  ownAddedRows: RawLocator[]
  addedRows: RawLocator[]
  windows: WindowEvidence[]
  crossStateTailEvidence: {
    window: number
    ownSplit: number
    totalSplit: number
    addedTailRows: RawLocator[]
    complementaryRows: RawLocator[]
  }[]
  moveStateCount: number
}
export interface AuditReport {
  reportPath: string
  rawPath: string
  source: string
  agents: string[]
  groupCount: number
  addedCandidates: number
  classificationCounts: Record<Classification, number>
  evidenceErrors: string[]
  moveDiagnostics: unknown[]
  groups: AuditedGroup[]
}
export interface AuditResult {
  format: typeof FORMAT
  scope: {
    reportCount: number
    auditedReportCount: number
    loadErrors: { reportPath: string; error: string }[]
    agentsScanned: number
    groups: number
    addedCandidates: number
    incomparable: number
  }
  classificationCounts: Record<Classification, number>
  counterexampleDefinitions: Record<string, string>
  counterexamples: Record<string, number>
  agents: unknown[]
  addedCandidateMoves: unknown[]
  affectedMoves: unknown[]
  inputs: unknown[]
  reports: AuditReport[]
  check: ReturnType<typeof checkAddedDamageAudit>
}
export declare function buildCanonicalWindows(rows: RawHit[]): {
  signature: number[] | null
  signatureSupport: number
  windows: { window: number; canonical: boolean; splitSum: number; rows: RawHit[] }[]
}
export declare function auditSingleHitReport(input: {
  report: SingleHitReport
  raw: RawLog
  reportPath?: string
  rawPath?: string
}): AuditReport
export declare function runAddedDamageAudit(options?: { root?: string }): AuditResult
export declare function checkAddedDamageAudit(audit: AuditResult, zhaoEvidence: any): {
  ok: boolean
  marker: string
  expectedStateChannels: number
  coveredStateChannels: number
  expectedAbout1102: number
  coveredAbout1102: number
  about1102: unknown[]
  known: unknown[]
  failures: string[]
}
export declare function renderAddedDamageMarkdown(audit: AuditResult): string
