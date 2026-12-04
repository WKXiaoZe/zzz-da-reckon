export interface ReplayPackOptions { battle: string; save: string; out: string; upstream: string }
export interface DamageResistanceNormalizationSummary { identified: string[]; ambiguous: string[]; unavailable: string[] }
export declare const DEFAULT_UPSTREAM: string
export declare const USAGE: string
export declare const PYTHON_BOOTSTRAP: string
export declare function parseArgs(argv: string[]): ReplayPackOptions | { help: true }
export declare function attachCombatInteractions(options: ReplayPackOptions): import('./lib/combat-interactions.mjs').CombatInteractionMeasurement & { resistance: DamageResistanceNormalizationSummary }
export declare function normalizeObservedDamageResistanceBase(config: any, replay: any, rawLog: any): DamageResistanceNormalizationSummary
export declare function normalizeTrainingDummyEnemyBase(
  config: { EnemyConfig?: Record<string, unknown> },
  replay: { enemy?: { observed?: Record<string, unknown> } },
  rawLog: { enemyDaze?: { max_daze?: unknown; columns?: string[]; rows?: unknown[][] } },
): boolean
export declare function run(options: ReplayPackOptions, spawn?: unknown): string
