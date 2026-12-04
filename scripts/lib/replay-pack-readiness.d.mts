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
export interface ReplayAdapterApi {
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
export interface ReplayPackReadinessRow {
  path: string
  teamIds: string[] | null
  team: Array<{ agentId: string | null; slot: number | null }> | null
  readErrors: string[]
  strictError: string | null
  strictStage: 'adapt' | 'assert' | 'complete' | 'not-run'
  strictRejectionPaths: string[]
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
