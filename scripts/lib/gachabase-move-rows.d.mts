export interface GachabaseFieldSpec {
  field: string
  step?: string
  rowId: string
  scaled?: boolean
  div: number
  anchor?: string
}
export interface CatalogMoveLike {
  id: string | number
  name?: { zhCN?: string; en?: string }
  actionTime?: number
  rows?: { id: string; values?: unknown[] }[]
}
export interface AuditIssue {
  agentId: string
  moveId: string
  type: string
  field?: string
  rawField?: string
  expected?: number
  actual?: number | null
  ratio?: number
  delta?: number
  reason?: string
}
export declare const FIELD_ROWS: GachabaseFieldSpec[]
export declare const NEW_ROW_META: Record<string, { kind: string; label: { zhCN: string; en: string } }>
export declare function round4(value: number): number
export declare const REPRESENTATION_ROUNDING_TOLERANCE: number
export declare function expectedRowValue(src: Record<string, unknown>, spec: GachabaseFieldSpec): number | undefined
export declare function catalogMoveMap(skills?: { categories?: { moves?: CatalogMoveLike[] }[] }): Map<string, CatalogMoveLike>
export declare function hasStrictIssues(issues: readonly { type: string }[]): boolean
export declare function auditGachabaseAgent(input: {
  agentId: string
  skills?: { categories?: { moves?: CatalogMoveLike[] }[] }
  gachabase?: { skill_data?: Record<string, unknown>[] }
}): { agentId: string; moveCount: number; compared: number; issues: AuditIssue[] }
