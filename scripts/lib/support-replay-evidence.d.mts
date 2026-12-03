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
export type ReplayClassification = 'exact' | 'derived' | 'approximate' | 'unresolved'
export type ReplayStatus = 'observed' | 'observed_empty' | 'derived' | 'ineligible' | 'unresolved'
export interface ReplayMechanismMeta {
  classification: ReplayClassification
  limits: string[]
  falsification: string[]
}
export interface ReplayEvidenceMeta extends ReplayMechanismMeta {
  mechanisms: Record<string, ReplayMechanismMeta>
}
export interface QingyiReplayEvidence extends ReplayEvidenceMeta {
  cinemaLevel: number | null
  c4Eligible: boolean | null
  spiritSpendCount: number | null
  spiritSpendTimes: number[] | null
  spiritSpanCount: number | null
  shieldEventCount: number | null
  shieldEventTimes: number[] | null
  c4EnergyEventCount: number | null
  c4EnergyTotal: number | null
  c4ShieldMatchedCount: number | null
  c4UnmatchedEnergyTimes: number[] | null
  c4Ledger: {
    status: ReplayStatus
    observed: {
      energyPlus5Count: number | null
      energyPlus5Total: number | null
      shieldMatchedCount: number | null
      shieldMatchedTimes: number[] | null
    }
    derived: {
      durationSeconds: number | null
      opportunityCap: number | null
      cooldownSelectedCount: number | null
      cooldownSelectedTimes: number[] | null
      cooldownSuppressedTimes: number[] | null
      unresolvedTimeCount: number | null
      observedMinusOpportunity: number | null
    }
  }
}
export interface TriggerCastGroup { time_s: number; castCount: number; castTimes: number[]; fusedCastCount: number }
export interface TriggerCastLedger {
  status: ReplayStatus
  predictedCastInvolvements: number | null
  observedCastInvolvements: number | null
  signedResidual: number | null
  granted?: number | null
  timingAssociation?: 'unresolved_variable_delay'
}
export interface TriggerReplayEvidence extends ReplayEvidenceMeta {
  cinemaLevel: number | null
  c6Eligible: boolean | null
  spiritSpent: number | null
  c6ShotCount: number | null
  paidNormalCount: number | null
  normalCastInvolvements: number | null
  expectedNormalShotCasts: number | null
  missingNormalShotCasts: number | null
  unmatchedPaidNormalTimes: number[] | null
  unassignedNormalCastTimes: number[] | null
  paidHellCount: number | null
  hellCastInvolvements: number | null
  missingHellCasts: number | null
  hellTimingAssociation: 'unresolved_variable_delay'
  ownExCount: number | null
  ownUltimateCount: number | null
  freeGranted: number | null
  freeCastInvolvements: number | null
  expectedFreeShotCasts: number | null
  missingFreeShotCasts: number | null
  normalGroups: TriggerCastGroup[] | null
  castAccounting: string
  castTableStatus: 'observed' | 'unresolved'
  resourceTableStatus: 'observed' | 'unresolved'
  castLedgers: { normal: TriggerCastLedger; hell: TriggerCastLedger; free: TriggerCastLedger }
}
export interface YaojiayinReplayEvidence extends ReplayEvidenceMeta {
  cinemaLevel: number | null
  c3Eligible: boolean | null
  c6Eligible: boolean | null
  paidEventCount: number | null
  selectedEventCount: number | null
  capriccioHitCount: number | null
  matchedEventCount: number | null
  unmatchedHitTimes: number[] | null
  selectedEvents: Array<{ paidTime: number; hitTime: number | null; hitDelay: number | null }> | null
  cooldownSeconds: number
  initialWaitSeconds: number
  c6ReplayStatus: ReplayStatus
  c6Ledger: {
    status: ReplayStatus
    observed: { rawPaidEventCount: number | null; raw1311004HitCount: number | null; c6AttributedHitCount: number | null }
    derived: {
      selectedEventCount: number | null
      selectedTimes: number[] | null
      matchedEventCount: number | null
      suppressedPaidTimes: number[] | null
    }
  }
}
export interface SeciliaReplayIdentity extends ReplayMechanismMeta {
  agentId: '1671'
  status: 'observed' | 'unresolved'
  member: string | null
  buildObserved: boolean
  eventMembers: string[]
  sources: string[]
  hitEventCount: number | null
  resourceEventCount: number | null
  buffSpanCount: number | null
  castEventCount: number | null
}
export interface SeciliaBalanceReplay {
  status: ReplayStatus
  observed: {
    eventCount: number | null
    gain: number | null
    spend: number | null
    finalBalance: number | null
    maxBalance: number | null
  }
  derived: {
    openingBalance: number | null
    expectedFinalBalance: number | null
    balanceMismatchCount: number | null
    signedObservedMinusReplay: number | null
  }
}
export interface SeciliaReplayEvidence extends ReplayEvidenceMeta {
  identity: SeciliaReplayIdentity
  opportunityPool: {
    status: 'observed' | 'unresolved'
    castObservation: 'observed' | 'missing_for_present_agent' | 'table_missing' | 'unresolved'
    observed: {
      exCastCount: number | null
      ex2CastCount: number | null
      followCastCount: number | null
      coopSegmentCastCount: number | null
      coopByMoveId: Record<string, number | null>
    }
    derived: { chancePoolGranted: number | null; chancePoolConsumed: number | null; signedResidual: number | null }
  }
  resourceState: {
    status: 'observed' | 'unresolved'
    note: SeciliaBalanceReplay
    backUpNote: SeciliaBalanceReplay
    derived: {
      stagedToHeldRestoreCount: number | null
      stagedToHeldRestoreAmount: number | null
      heldCapCandidate: number | null
      hardCap: null
    }
  }
  preludeTiming: ReplayMechanismMeta & { fiveSecondSource: null; eightSecondSource: null }
}
export interface SupportReplayEvidence {
  format: 'support-replay-evidence/1'
  build: BuildEvidence
  qingyi: QingyiReplayEvidence
  trigger: TriggerReplayEvidence
  yaojiayin: YaojiayinReplayEvidence
  secilia: SeciliaReplayEvidence
}
export declare function decodeSupportTable(table: unknown): Array<Record<string, any>>
export declare function deriveBuildEvidence(log: any, saveCandidates?: SaveCandidate[]): BuildEvidence
export declare function deriveQingyiReplayEvidence(log: any): QingyiReplayEvidence
export declare function deriveTriggerReplayEvidence(log: any): TriggerReplayEvidence
export declare function deriveYaojiayinReplayEvidence(log: any): YaojiayinReplayEvidence
export declare function deriveSeciliaReplayIdentity(log: any): SeciliaReplayIdentity
export declare function deriveSeciliaReplayEvidence(log: any): SeciliaReplayEvidence
export declare function deriveSupportReplayEvidence(log: any, saveCandidates?: SaveCandidate[]): SupportReplayEvidence
