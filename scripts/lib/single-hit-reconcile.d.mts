export declare const FORMAT: 'single-hit-reconcile/1'
export declare const CHECK_EXPECTED: number
export declare const CHECK_TOLERANCE: number
export declare const USAGE: string
export declare function decodeTable(table: any): any[]
export declare function boolState(value: unknown): boolean | null
export declare function parseBuildSkills(value: unknown, gameOrder?: string[]): Record<string, number>
export declare function buildSkillLevelPlan(raw: any, agentIds: Array<string | number>, cinemaByAgent?: Record<string, number>): Record<string, any>
export declare function loadFusionCandidateIds(root?: string): Set<string>
export declare function collectRealityGroups(raw: any, options?: any): { groups: any[]; selectedMoves: string[]; rejected: any[]; scanned: number }
export declare function loadSource(options: any): any
export declare function runEngineBridge(source: any, groups: any[], skillPlans: Record<string, any>): any
export declare function mergeEngineGroups(groups: any[], engine: any): any[]
export declare function checkRegression(report: any, expected?: number, tolerance?: number): { ok: boolean; expected: number; tolerance: number; checked: any[]; failures: string[] }
export declare function renderMarkdown(report: any): string
export declare function reconcile(options: any): any
export declare function parseArgs(argv: string[]): any
export declare function main(argv?: string[]): number
