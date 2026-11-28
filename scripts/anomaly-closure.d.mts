/**
 * scripts/anomaly-closure.mjs 的类型声明（供 vitest 消费；先例：scripts/reconcile-reality.d.mts）。
 *
 * ⚠ 判据（check-guards 的 dts 漂移）会拿本文件与 .mjs 的运行时导出逐符号对账——
 * 改 anomaly-closure.mjs 的 export 时必须同步改这里。
 */

export interface AnomalyFamilyMatcher {
  id: 'abloom' | 'luminize' | 'vortex' | 'wind'
  label: string
  match: (ability: string) => boolean
}

export declare const ANOMALY_FAMILIES: AnomalyFamilyMatcher[]
export declare const CLOSURE_FACTORS: string[]

/** 单行闭式结果；`null` = 该行不可算（缺 base_damage 或零伤），**不是**失败 */
export interface ClosureRowResult {
  ratio: number
  /** 这一击是否吃到了异化系数（吃到 ⇒ ratio ≈ rc；没吃到 ⇒ ratio ≈ 1） */
  consumesRc: boolean
  /** 相对误差（%，对齐到该行应属的那一档） */
  errorPct: number
}

export declare function closureOfRow(row: Record<string, unknown>, rc?: number): ClosureRowResult | null

export interface ClosureFamilyReport {
  label: string
  rows: number
  closed: number
  withRc: number
  withoutRc: number
  skipped: number
  damage: number
  ratioMin: number | null
  ratioMax: number | null
  missingColumns: string[]
}

export interface ClosureReport {
  battle: string
  gameVersion: string
  /** 闭式只在 `CNBetaWin3.4.5` 上验过；false ⇒ 结果只作参考，`ok` 恒 false */
  inScope: boolean
  /** 不在作用域时的原因（非空 ⇒ 不得把本场结果当判据） */
  warnings: string[]
  rc: number
  families: Record<string, ClosureFamilyReport>
  totalRows: number
  totalClosed: number
  maxErrorPct: number
  ok: boolean
}

export declare function analyzeClosure(dir: string, options?: { rc?: number }): ClosureReport
