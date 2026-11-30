export declare function changedPaths(root?: string): string[]
export declare function moduleAgentIds(root?: string): { map: Record<string, string>; unresolved: string[] }
export declare function resolveTouchedAgentIds(paths: readonly string[], modules: { map: Record<string, string>; unresolved: string[] }, root?: string): string[]
export declare function teammateBuffAgentIds(before: readonly unknown[], after: readonly unknown[]): string[]
export declare function catalogAgentIds(root?: string): Set<string> | null
export declare function changedAgentIds(root?: string): string[]
export declare function main(argv?: string[]): number
