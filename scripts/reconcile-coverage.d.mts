/** scripts/reconcile-coverage.mjs 的便携测试类型；运行时导出变更时同步本文件。 */
export interface CoverageCatalogAgent {
  id: string
  name: { zhCN: string; en: string }
}

export interface CoverageReportInput { file: string; text: string }

export interface CoverageInventoryEntry {
  id: string
  gameVersion: string
  startingMembers: string[]
  build: {
    alignment: string
    rows: number
    restoredRows: number
    discsRows: number
    substatRows: number
    agents: { slot: number; agentId: string }[]
    unmatchedStartingMembers: string[]
  }
  clock: { usableForTime: boolean; mode?: string | null; invalid?: string | null }
}

export interface FormalCoverage {
  reportCount: number
  formalAgentIds: string[]
  formalReports: { file: string; agentIds: string[] }[]
  reportsByAgent: Map<string, string[]>
}

export interface CoverageAgentRow {
  agentId: string
  name: string
  formalReports: string[]
  logCount: number
  alignedCount: number
  unprovenCount: number
  bestSample: string
  singleHit: string
  blockedReason: string
}

export interface CoverageModel {
  inventoryCount: number
  catalogCount: number
  completeBattleCount: number
  alignedBattleCount: number
  unprovenBattleCount: number
  usableClockCount: number
  versions: { version: string; count: number }[]
  formalReportCount: number
  formalAgentIds: string[]
  formalReports: { file: string; agentIds: string[] }[]
  unformalCounts: { aligned: number; unproven: number; partial: number; none: number }
  agents: CoverageAgentRow[]
  priorityTeams: { priority: string; ids: string[]; first: string; note: string; names: string[]; count: number }[]
}

export declare function indexedReportFiles(indexText: string): string[]
export declare function extractFormalCoverage(reports: CoverageReportInput[], agents: CoverageCatalogAgent[]): FormalCoverage
export declare function buildCoverageModel(input: {
  inventory: CoverageInventoryEntry[]
  agents: CoverageCatalogAgent[]
  reports: CoverageReportInput[]
}): CoverageModel
export declare function renderCoverageMarkdown(model: CoverageModel): string
