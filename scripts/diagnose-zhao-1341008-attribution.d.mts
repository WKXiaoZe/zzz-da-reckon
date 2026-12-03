export interface Zhao1341008CastWindow {
  window: number
  complete: boolean
  canonicalSixSegment: boolean
  splitSum: number
  rawIndices: number[]
  rowLocators: Array<{ rawIndex: number; result_seq: number | null; time_s: number | null }>
  rows: Array<Record<string, unknown>>
}
export declare function ratioCluster(ratio: number): 'about-11.02' | 'other-finite'
export declare function buildCastWindows(hits: Array<Record<string, unknown>>): Zhao1341008CastWindow[]
export declare function recomputeRatio(enginePerRowCall: number, damage: number, rowCalls: number): number
export declare function main(): void
