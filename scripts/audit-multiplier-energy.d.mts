/** scripts/audit-multiplier-energy.mjs 的调用方类型声明。 */
export type EnergyCategory = 'A' | 'B' | 'C' | 'D'
export interface ParsedRawValue { value: number | null; issue: string | null }
export interface CatalogCostPart { key: string; raw: unknown; numericPrefix: number | null }
export interface CatalogEnergyInfo {
  present: boolean
  canonicalValue: number | null
  anyPositive: boolean
  issue: string | null
  costs: CatalogCostPart[]
}
export interface EnergyRow {
  agentId: string
  moveId: string
  name: string
  gachabaseValue: number | null
  catalogValue: unknown
  catalogCanonicalValue: number | null
  catalogEnergyCost: unknown
  categoryId: string | null
  rawFile?: string | null
  agentName?: string
  comparison?: string
  reason?: string
  side?: 'raw' | 'catalog' | 'both'
}
export interface UnitSample {
  agentId: string
  moveId: string
  name: string
  gachabaseValue: number | null
  catalogValue: number | null
}
export interface UnitEvidence {
  sameUnitProven: boolean
  positivePairCount: number
  scaleApplied: 1
  rawTypeCounts: Record<string, number>
  rawPositiveCount: number
  rawPositiveValues: number[]
  standardSamples: Record<string, UnitSample[]>
  conclusion: string
}
export interface AuditResult {
  status: 'done' | 'blocked'
  dryRun: true
  scaleApplied: 1
  categories: Record<EnergyCategory, EnergyRow[]>
  counts: {
    A: number; B: number; C: number; D: number; D_zero: number; D_positive: number
    unmatched: number; unmatchedRaw: number; unmatchedCatalog: number
  }
  accounting: {
    rawSkills: number; classifiedRaw: number; unmatchedRaw: number; rawAccounted: number; rawComplete: boolean
    catalogMoves: number; matchedCatalogMoves: number; unmatchedCatalog: number
    catalogAccounted: number; catalogComplete: boolean
  }
  unmatched: EnergyRow[]
  unitEvidence: UnitEvidence
  sources?: {
    rawDirectory: string; catalog: string; rawFiles: number; rawFilesRead: number
    readErrors: { file: string; error: string }[]
  }
}
export interface RawAgentInput {
  agentId: string | number
  file?: string
  skills: { id?: string | number; sp_consume?: unknown }[]
}
export interface CatalogAgentInput {
  agentId?: string | number
  id?: string | number
  name?: unknown
  categories?: {
    id?: string
    moves?: { id: string | number; name?: unknown; energyCost?: unknown }[]
  }[]
}
export declare const ENERGY_COST_KEY: 'Energy Cost'
export declare const STANDARD_ENERGY_VALUES: readonly number[]
export declare function parseSpConsume(value: unknown): ParsedRawValue
export declare function readCatalogEnergyCost(value: unknown): CatalogEnergyInfo
export declare function classifyEnergyValues(value: number, info: CatalogEnergyInfo): {
  category: EnergyCategory | null; reason: string; comparison: string
}
export declare function auditMultiplierEnergy(input: {
  rawAgents: RawAgentInput[]; agentSkills: CatalogAgentInput[]
}): AuditResult
export declare function buildUnitEvidence(
  rows: Pick<EnergyRow, 'agentId' | 'moveId' | 'name' | 'gachabaseValue' | 'catalogCanonicalValue'>[],
  rawTypeCounts?: Record<string, number>,
  rawPositiveValues?: number[],
): UnitEvidence
export declare function runAudit(options?: { root?: string }): AuditResult
export declare function formatMarkdown(result: AuditResult): string
export declare function parseArgs(argv: string[]): {
  root: string; jsonPath: string | null; mdPath: string | null; help: boolean
}
export declare function main(argv?: string[]): number
