export declare const FORMAT: 'single-hit-reconcile/1'
export declare const CHECK_EXPECTED: number
export declare const CHECK_TOLERANCE: number
export declare const USAGE: string
export declare function decodeTable(table: any): any[]
export declare function boolState(value: unknown): boolean | null
export declare function parseBuildSkills(value: unknown, gameOrder?: string[]): Record<string, number>
export declare function buildSkillLevelPlan(raw: any, agentIds: Array<string | number>, cinemaByAgent?: Record<string, number>): Record<string, any>
export declare function loadFusionCandidateIds(root?: string): Set<string>
export declare function buildAttackerIdentityResolver(raw: any): (attacker: unknown) => { agentId: string | null; identityBasis?: string; error: string | null }
export declare function collectRealityGroups(raw: any, options?: any): {
  groups: any[]
  selectedMoves: string[]
  rejected: any[]
  scanned: number
  /** 身份门：raw attacker → build/teamOrder member 的精确唯一映射统计；不含则视为无门。 */
  identityGate: { candidates: number; legacyOwnerNull: number; attackerMemberResolved: number; rejected: any[] }
}
export declare function noAuditableGroupsMessage(reality: any): string
export declare function loadSource(options: any): any
export declare function runEngineBridge(source: any, groups: any[], skillPlans: Record<string, any>): any
export declare function applySegmentComparability(report: any, source: any, suppliedEvidence?: any): any
export declare function checkOpenEvidence(report: any): { ok: boolean; checked: number; kindCounts: Record<string, number>; failures: string[] }
export declare function mergeEngineGroups(groups: any[], engine: any): any[]
export declare function checkRegression(report: any, expected?: number, tolerance?: number): { ok: boolean; expected: number; tolerance: number; checked: any[]; failures: string[] }
export declare function renderMarkdown(report: any): string
export declare function reconcile(options: any): any
export declare function parseArgs(argv: string[]): any
export declare function main(argv?: string[]): number
