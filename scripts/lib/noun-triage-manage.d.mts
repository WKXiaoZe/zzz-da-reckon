export type NounState = 'modeled' | 'deferred' | 'outOfScope' | 'unhandled'

export interface NounOutOfScopeRule {
  min: number
  max: number
  scope: string
  reason: string
}

export interface NounTriageEntry {
  name?: string
  title?: string
  skill?: string
  state?: NounState | string
  anchor?: string
  evidence?: string
  registeredAt?: string
  since?: string
  scope?: string
  reason?: string
  [key: string]: unknown
}

export interface AnchorResolution {
  ok: boolean
  reason: string
}

export interface NounTriageAuditOptions {
  source?: Record<string, unknown>
  triage?: { entries?: Record<string, NounTriageEntry>; [key: string]: unknown }
  resolveAnchor?: (anchor: string | null | undefined) => AnchorResolution
  minKeys?: number
}

export interface NounTriageAudit {
  ok: boolean
  source: Record<string, unknown>
  triage: { entries?: Record<string, NounTriageEntry>; [key: string]: unknown }
  sourceKeys: string[]
  missing: string[]
  extra: string[]
  badState: string[]
  noEvidence: string[]
  brokenAnchor: string[]
  noRegister: string[]
  badOutOfScope: string[]
  deferred: string[]
  unhandled: string[]
  sourceShrunk: string[]
}

export declare const NOUN_STATES: NounState[]
export declare const NOUN_OUT_OF_SCOPE_SCOPES: string[]
export declare const NOUN_OUT_OF_SCOPE_RULES: NounOutOfScopeRule[]
export declare function nounOutOfScopeRule(key: string): NounOutOfScopeRule | null
export declare function auditNounTriage(options?: NounTriageAuditOptions): NounTriageAudit
export declare function remainingWorkload(result: NounTriageAudit): number
