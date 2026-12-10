// @zc-candidate replay-pack-readiness
export declare const FORMAT: 'replay-pack-readiness/1'
export declare const UNAVAILABLE: 'unavailable'
export declare const USAGE: string

export interface ReplayActionAssociations {
  total: number
  resolved: number
  unresolved: number
  countUnitExplicit: number
  castMoveIdPresent: number
  fullActionBounds: number
  timeBasisExplicit: number
}
export interface ReplayAdapterResult {
  inputGaps: string[]
  provenance: Array<{ path: string; source: string; affectedRows: number | null; assumption: string | null }>
  observedOwnerRows: Array<{ owner: string; hits: number | null; damage: number | null }>
  observedOwnerSummary: { status: string; totalDamage: number | null; hits: number | null; damage: number | null }
}
export interface ReplayEnemyPresetBinding {
  status: 'bound' | 'unmatched'
  presetId: string | null
  valueSource: 'internal-preset' | null
  presetAnchor: string | null
  fingerprint: { initialHp: number | null; stunValue: number | null }
  filledPaths: string[]
  resolvedBlocks: string[]
  reason: string | null
}
export interface ReplayAdapterApi {
  bindRunReplayEnemyPreset(config: any, replay?: any): { config: any; binding: ReplayEnemyPresetBinding }
  adaptRunReplay(config: any, replay?: any): ReplayAdapterResult
  assertRunReplayCalculatorReady(result: ReplayAdapterResult): void
  summarizeReplayActionAssociations(replay?: any): ReplayActionAssociations
}
export interface ReplayProvenanceEntry {
  path: string
  affectedRows: number | null
  assumption: string | null
}
export interface ReplayOwnerEvidence {
  status: 'observed' | 'unavailable'
  totalDamage: number | null
  hits: number | null
  damage: number | null
  owners: Array<{ owner: string; hits: number | null; damage: number | null }> | null
}
export interface ReplayBodySizeEvidence {
  value: unknown
  source: 'derived' | 'modeled' | 'observed' | 'conflict' | 'unavailable'
  affectedRows: number | null
  openGaps: Array<Record<string, unknown>>
}
export interface ReplayCountEvidence {
  hits: number | null
  totalDamage: number | null
  actions: number | null
  casts: number | null
  openGaps: number | null
}
export interface ReplayPackSlotAlignment {
  status: 'observed' | 'unavailable'
  checked: number | null
  mismatches: string[] | null
  proxies: Array<{ instanceId: string; agentId: string; slot: number | null }> | null
}
export interface ReplayLinkFieldEvidence {
  rows: number | null
  absent: number | null
  null: number | null
  nonNull: number | null
}
export interface ReplayX72SaveHeadEvidence {
  status: string
  consistentWithBattle: boolean | null
  beforePresent: boolean
  afterPresent: boolean
  beforeSha256Present: boolean
  afterSha256Present: boolean
  pathsDistinct: boolean | null
  mtimeOrderValid: boolean | null
}
export interface ReplayX72ProxyEvidence {
  instanceId: string
  present: boolean
  countUnit: string | null
  start_s: number | null
  resourceSpend_s: number | null
  startBasis: string | null
  castMoveId: unknown
  castMoveIdBasis: string | null
  castStart_s: unknown
  castEnd_s: unknown
  fullActionBounds: boolean | null
  moveId: string | null
  moveIdBasis: string | null
  moveIdRole: string | null
  agentId: string | null
  slot: number | null
  hitSeqs: Array<string | number> | null
  linkedHits: number | null
  missingHitSeqs: Array<string | number> | null
  parentHitSeq: ReplayLinkFieldEvidence
  castInstanceId: ReplayLinkFieldEvidence
  linkedMoveIds: string[] | null
  linkedSkillIds: string[] | null
  linkedOwnerIds: string[] | null
}
export interface ReplayX72Evidence {
  battle: string | null
  saveHeads: ReplayX72SaveHeadEvidence | null
  proxies: Record<string, ReplayX72ProxyEvidence>
}
export interface ReplayPackReadinessRow {
  path: string
  teamIds: string[] | null
  team: Array<{ agentId: string | null; slot: number | null }> | null
  readErrors: string[]
  strictError: string | null
  strictStage: 'adapt' | 'assert' | 'complete' | 'not-run'
  strictRejectionPaths: string[]
  enemyPresetBinding: ReplayEnemyPresetBinding | null
  diagnostic: {
    attempted: boolean
    adjustment: string | null
    error: string | null
    stage: 'adapt' | 'assert' | 'complete' | 'not-run'
  }
  inputGaps: string[] | null
  actionAssociations: ReplayActionAssociations | null
  replayCounts: ReplayCountEvidence
  packSlotAlignment: ReplayPackSlotAlignment
  saveEvidence: Record<string, unknown> | null
  owner: ReplayOwnerEvidence
  provenance: {
    derived: ReplayProvenanceEntry[] | null
    modeled: ReplayProvenanceEntry[] | null
    observed: ReplayProvenanceEntry[] | null
  }
  bodySize: ReplayBodySizeEvidence
  x72: ReplayX72Evidence | null
}
export interface ReplayPackStopGate {
  key: string
  path: string | null
  state: 'passed' | 'blocked'
  reason: string
}
export interface ReplayPackReadinessReport {
  format: typeof FORMAT
  root: string
  packCount: number
  packs: ReplayPackReadinessRow[]
  check: null | {
    ok: boolean
    checked: number
    passed: number
    failed: number
    gates: ReplayPackStopGate[]
    scope: string
  }
}
export interface ReplayPackReadinessMainOptions {
  cwd?: string
  adapterApi: ReplayAdapterApi
  write?: (value: string) => void
}
export declare function discoverReplayPacks(root: string): string[]
export declare function inspectReplayPack(configPath: string, options: {
  baseDir: string
  adapterApi: ReplayAdapterApi
}): ReplayPackReadinessRow
export declare function evaluateKnownStopGates(
  rows: ReplayPackReadinessRow[],
  options?: { requireAll?: boolean },
): ReplayPackStopGate[]
export declare function createReplayPackReadinessReport(options: {
  root: string
  baseDir?: string
  adapterApi: ReplayAdapterApi
  check?: boolean
  requireAllKnownGates?: boolean
}): ReplayPackReadinessReport
export declare function formatReplayPackReadinessMarkdown(report: ReplayPackReadinessReport): string
export declare function parseReplayPackReadinessArgs(argv: string[]): { root: string; check: boolean; json: boolean }
export declare function mainReplayPackReadiness(argv: string[], options: ReplayPackReadinessMainOptions): number
