export interface ImplementationRef { path: string; symbol?: string }
export interface SpecImplementationItem {
  specFile: string
  agentId: string
  jsonPath: string
  excerpt: string
  reference?: string
  status: 'weak' | 'resolved-file' | 'resolved-symbol' | 'missing-file' | 'missing-symbol'
  reason: string
}
export interface SpecImplementationSummary {
  specFiles: number
  notes: number
  references: number
  resolved: number
  resolvedFiles: number
  resolvedSymbols: number
  weak: number
  missingFile: number
  missingSymbol: number
}
export declare function implementationRefs(text: string): ImplementationRef[]
export declare function hasDeclaration(source: string, symbol: string, filePath?: string): boolean
export declare function hasSpecImplementationFailures(items: readonly { status: string }[]): boolean
export declare function auditSpecImplementationNotes(root: string): { summary: SpecImplementationSummary; items: SpecImplementationItem[] }
