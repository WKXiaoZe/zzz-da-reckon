import type { Recording } from './lib/recording.d.mts'

/**
 * scripts/export-falsifiers.mjs 的类型声明（供 vitest 消费；先例：scripts/reconcile-reality.d.mts）。
 *
 * ⚠ 判据（check-guards 的 dts 漂移）会拿本文件与 .mjs 的运行时导出逐符号对账——
 * 改 export-falsifiers.mjs 的 export 时必须同步改这里。
 */

/** 假设落在哪类证据上（`manual` = 现有启发式不认识，交由回执判断） */
export type FalsifierCheckable = 'count' | 'window' | 'panel' | 'rotation' | 'manual'

export interface EvidenceHint {
  id: FalsifierCheckable
  pattern: RegExp
  column: string
  note: string
}

export declare const EVIDENCE_HINTS: EvidenceHint[]

/** 一条假设行（一行 = 一条 assumption，不是一条机制） */
export interface FalsifierRow {
  agentId: string
  mechanicId: string
  assumptionIndex: number
  dimension: string
  certainty: string
  premise: string
  falsifier: string
  /** 启发式分类：说明措辞落在哪类量上，**不是**判据说它读得到 */
  checkable: FalsifierCheckable
  suggestedColumn: string
  /** 回执槽位：observed / derived / absent / unavailable / pending */
  state: string
  reading: string
  counterexample: string
}

/** 回执四态（兼容两套拼写：`derived` 与本仓 v4 卡一致，`observable` 与逆向侧回执一致） */
export declare const RECEIPT_STATES: readonly ('observed' | 'derived' | 'observable' | 'absent' | 'unavailable' | 'pending')[]

/** 未知词原样标 `unknown`（不静默归一类）；空 ⇒ `pending` */
export declare function normalizeState(raw: unknown): string

/** 回执 TSV：首行列名、制表符分隔。返回「列名 → 单元格」的行对象数组 */
export declare function parseTsv(text: string): Record<string, string>[]

export interface MergedReceipt<Row> {
  rows: Row[]
  /** 回执里连不上的行（键 = agentId|mechanicId|assumptionIndex），调用方负责点名 */
  unmatched: Record<string, string>[]
}

/** 精确连接（不做模糊匹配）：对不上就进 `unmatched` */
export declare function mergeReceipt<Row extends { agentId: string; mechanicId: string; assumptionIndex: number }>(
  rows: Row[],
  receiptRows: Record<string, string>[],
): MergedReceipt<Row & { stateRaw?: string; judgeBattle?: string; judgeColumns?: string; howToGet?: string }>

export declare function classifyAssumption(falsifier: string): EvidenceHint | null
export declare function buildFalsifierRows(recordings: { agentId: string; doc: Partial<Recording> }[]): FalsifierRow[]
export declare function toTsv(rows: FalsifierRow[]): string
export declare function loadRecordings(baseDir?: string): { agentId: string; doc: Partial<Recording> }[]
