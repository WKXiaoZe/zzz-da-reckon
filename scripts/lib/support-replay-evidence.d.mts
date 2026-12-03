export interface SaveCandidate { path: string; sha256: string; mtimeMs: number }
export interface SaveView { path: string; sha256: string; observedAt: string; matchesBuild: boolean }
export interface BuildEvidence {
  restoredMembers: number
  discRows: number
  discSubRows: number
  contentState: 'restored' | 'partial'
  sourceSha256: string | null
  alignment: { status: 'bracketed-identical' | 'after_only' | 'before_only' | 'unproven'; consistentWithBattle: boolean; before: SaveView | null; after: SaveView | null; reason: string }
}
export interface QingyiReplayEvidence {
  cinemaLevel: number | null
  c4Eligible: boolean | null
  spiritSpendCount: number
  spiritSpendTimes: number[]
  spiritSpanCount: number
  shieldEventCount: number
  shieldEventTimes: number[]
  c4EnergyEventCount: number
  c4EnergyTotal: number
  c4ShieldMatchedCount: number
  c4UnmatchedEnergyTimes: number[]
}
export interface TriggerCastGroup { time_s: number; castCount: number; castTimes: number[]; fusedCastCount: number }
export interface TriggerReplayEvidence {
  cinemaLevel: number | null
  c6Eligible: boolean | null
  spiritSpent: number
  c6ShotCount: number
  paidNormalCount: number
  normalCastInvolvements: number
  expectedNormalShotCasts: number
  missingNormalShotCasts: number
  unmatchedPaidNormalTimes: number[]
  unassignedNormalCastTimes: number[]
  paidHellCount: number
  hellCastInvolvements: number
  missingHellCasts: number
  hellTimingAssociation: 'unresolved_variable_delay'
  ownExCount: number
  ownUltimateCount: number
  freeGranted: number
  freeCastInvolvements: number
  expectedFreeShotCasts: number
  missingFreeShotCasts: number
  normalGroups: TriggerCastGroup[]
  castAccounting: string
}
export interface YaojiayinReplayEvidence {
  cinemaLevel: number | null
  c6Eligible: boolean | null
  paidEventCount: number
  selectedEventCount: number
  capriccioHitCount: number
  matchedEventCount: number
  unmatchedHitTimes: number[]
  selectedEvents: Array<{ paidTime: number; hitTime: number | null; hitDelay: number | null }>
  cooldownSeconds: number
  initialWaitSeconds: number
}
export interface SupportReplayEvidence {
  format: 'support-replay-evidence/1'
  build: BuildEvidence
  qingyi: QingyiReplayEvidence
  trigger: TriggerReplayEvidence
  yaojiayin: YaojiayinReplayEvidence
}
export declare function decodeSupportTable(table: unknown): Array<Record<string, any>>
export declare function deriveBuildEvidence(log: any, saveCandidates?: SaveCandidate[]): BuildEvidence
export declare function deriveQingyiReplayEvidence(log: any): QingyiReplayEvidence
export declare function deriveTriggerReplayEvidence(log: any): TriggerReplayEvidence
export declare function deriveYaojiayinReplayEvidence(log: any): YaojiayinReplayEvidence
export declare function deriveSupportReplayEvidence(log: any, saveCandidates?: SaveCandidate[]): SupportReplayEvidence
