// @zc-candidate missing-log-targets
export declare const FORMAT: 'missing-log-targets/1'
export declare const ROLE_IDS: readonly string[]
export declare const ROLE_MOVE_CANDIDATES: Readonly<Record<string, readonly string[]>>
export declare const JSON_PATH: string
export declare const MARKDOWN_PATH: string
export declare const USAGE: string
export interface StandardAssumption { status: 'assumed/standard'; observed: false; [key: string]: unknown }
export declare const STANDARD_PROFILE: StandardAssumption
export interface MissingLogRoleRequest { agentId: string; moveIds: string[] }
export interface MissingLogEngineResult {
  agentId: string
  moveId: string
  status: 'ok' | 'blocked'
  expectedDamage?: number
  engineRowId?: string
  engineRowName?: string
  engineFormula?: string
  gap?: string
}
export interface MissingLogEngineOutput {
  enginePath: string
  fixtures?: Array<Record<string, unknown>>
  results: MissingLogEngineResult[]
}
export interface MissingLogTarget {
  moveId: string
  expectedDamage: number
  expectedDamageSource: 'engine:damagePoolRows[].perDamage'
  engineRowId: string
  engineRowName: string
  engineFormula: string
  actual: null
  reconcileStatus: 'missing-real-log'
  evidenceStatus: 'assumed/standard'
  observed: false
}
export interface MissingLogRole {
  agentId: string
  status: 'ready' | 'blocked'
  reconcileStatus: 'missing-real-log'
  actual: null
  evidenceStatus: 'assumed/standard'
  observed: false
  candidateMoveIds: string[]
  expectedTargets: MissingLogTarget[]
  candidateRejections: Array<{ moveId: string; reason: string }>
  blockedReason: string | null
  [key: string]: unknown
}
export interface MissingLogManifest {
  format: typeof FORMAT
  generatedAt: string
  summary: { roles: number; engineSucceeded: number; blocked: number; expectedTargets: number }
  roles: MissingLogRole[]
  [key: string]: unknown
}
export declare function roleRequests(): MissingLogRoleRequest[]
export declare function runEngineBridge(roles?: MissingLogRoleRequest[]): MissingLogEngineOutput
export declare function createManifest(engine: MissingLogEngineOutput, generatedAt?: string): MissingLogManifest
export declare function validateManifest(manifest: MissingLogManifest): string[]
export declare function renderMarkdown(manifest: MissingLogManifest): string
export declare function parseArgs(argv: string[]): { help: boolean; write?: boolean; check?: boolean }
export declare function mainPrepareMissingLogTargets(argv: string[], options?: {
  write?: (value: string) => void
  engineRunner?: () => MissingLogEngineOutput
}): number
