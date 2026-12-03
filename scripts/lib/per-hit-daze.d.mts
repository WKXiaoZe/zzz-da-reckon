export interface PerHitRow { [key: string]: string }
export interface DazeBucket { rows: number; hitSplit: number; freeHitSplit: number; inAxisHitSplit: number; actual: number; requested: number }
export declare function parsePerHitCsv(text: string): PerHitRow[]
export declare function stunFactorOf(row: PerHitRow): number
export declare function summarizePerHitDaze(rows: PerHitRow[]): DazeBucket & { insideActual: number; blankSkillActual: number; zeroDamageActual: number; zeroHitSplitActual: number; owners: Array<DazeBucket & { ownerKind: string; ownerId: string }>; events: Array<DazeBucket & { ownerKind: string; ownerId: string; skillId: string; attackTags: string }> }
