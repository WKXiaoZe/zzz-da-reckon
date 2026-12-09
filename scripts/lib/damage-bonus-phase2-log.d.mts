// @zc-candidate damage-bonus-phase2-gate-2026-12-09
import type {
  DamageBonusPhase2DiagnosticEvent,
  DamageBonusPhase2DiagnosticQuery,
  DamageBonusPhase2DiagnosticSink,
  DamageBonusPhase2DiagnosticSummary,
} from '@/core/damageBonusPhase2Gate'

export interface DamageBonusPhase2JsonlSinkOptions {
  filePath: string
  /** 默认 100，必须为有限正整数；超限仅保留最新记录。 */
  limit?: number
}

export interface DamageBonusPhase2JsonlSink {
  readonly limit: number
  readonly sink: DamageBonusPhase2DiagnosticSink
  events(): DamageBonusPhase2DiagnosticEvent[]
  query(query?: DamageBonusPhase2DiagnosticQuery): DamageBonusPhase2DiagnosticEvent[]
  summary(): DamageBonusPhase2DiagnosticSummary
}

export declare function createDamageBonusPhase2JsonlSink(
  options: DamageBonusPhase2JsonlSinkOptions,
): DamageBonusPhase2JsonlSink
