// @zc-candidate damage-bonus-phase2-gate-2026-12-09
import type { DamageBreakdownItem } from '@/types/catalog'
import { DamageConditionAttributeError } from '@/core/damageBonusConditions'

export type DamageBonusCalculation = {
  damage: number
  breakdown: DamageBreakdownItem[]
}

export type DamageBonusPhase2Mode = 'legacy' | 'conditional' | 'comparison'
export type DamageBonusPhase2SingleMode = Exclude<DamageBonusPhase2Mode, 'comparison'>

export type DamageBonusPhase2CalculateRequest<TInput> = Readonly<{
  mode: DamageBonusPhase2Mode
  input: TInput
  callId: string
  snapshotId: string
  sourceBuffId: string
}>

export type DamageBonusPhase2ModeResult<T extends DamageBonusCalculation> = Readonly<{
  mode: DamageBonusPhase2SingleMode
  callId: string
  snapshotId: string
  result: T
}>

export type DamageBonusPhase2Calculation<T extends DamageBonusCalculation> = Readonly<
  | { kind: 'single'; selected: DamageBonusPhase2ModeResult<T> }
  | {
      kind: 'comparison'
      legacy: DamageBonusPhase2ModeResult<T>
      conditional: DamageBonusPhase2ModeResult<T>
    }
>

/** comparison 在一次 calculate 内返回两份完整结果；禁止由 gate 分两次调用取得。 */
export type DamageBonusPhase2Calculate<TInput, T extends DamageBonusCalculation> = (
  request: DamageBonusPhase2CalculateRequest<TInput>,
) => DamageBonusPhase2Calculation<T>

export type DamageBonusPhase2Difference = Readonly<{
  path: string
  reason: 'object-is' | 'presence' | 'length' | 'type'
  legacy: unknown
  conditional: unknown
  expected?: unknown
}>

export class DamageBonusPhase2ComparisonError extends Error {
  override readonly name = 'DamageBonusPhase2ComparisonError'

  constructor(
    readonly differences: readonly DamageBonusPhase2Difference[],
    readonly fallbackResult: DamageBonusCalculation,
    readonly callId: string,
    readonly snapshotId: string,
    readonly sourceBuffId: string,
  ) {
    super(`Damage bonus Phase2 gate failed: ${differences.map(difference => difference.path).join(', ')}`)
  }

  /** 可直接 JSON 落账；差异项自身带 path 与 legacy/conditional 旧新值。 */
  toJSON() {
    return {
      name: this.name,
      message: this.message,
      callId: this.callId,
      snapshotId: this.snapshotId,
      sourceBuffId: this.sourceBuffId,
      differences: this.differences,
      fallbackResult: this.fallbackResult,
    }
  }
}

export class DamageBonusPhase2HitAttributeError extends Error {
  override readonly name = 'DamageBonusPhase2HitAttributeError'
  readonly cause: unknown

  constructor(
    readonly field: 'element' | 'skillDamageTarget' | 'moveId',
    readonly sourceBuffId: string,
    cause: unknown,
  ) {
    super(`Missing hit.${field} for conditional damage bonus; sourceBuffId=${sourceBuffId}`)
    this.cause = cause
  }
}

export type DamageBonusPhase2RunOptions<TInput, T extends DamageBonusCalculation> = Readonly<{
  /** 缺省 legacy；comparison 也只返回 legacy，差异非空则抛错并携带 fallbackResult。 */
  mode?: DamageBonusPhase2Mode
  snapshotId: string
  sourceBuffId: string
  input: TInput
  calculate: DamageBonusPhase2Calculate<TInput, T>
  /** 调用链可传自己的追踪 id；缺省由本模块生成。 */
  callId?: string
}>

export type DamageBonusPhase2RunResult<T extends DamageBonusCalculation> = Readonly<{
  mode: DamageBonusPhase2Mode
  callId: string
  snapshotId: string
  sourceBuffId: string
  result: T
  differences: readonly DamageBonusPhase2Difference[]
}>

let generatedCallId = 0

function difference(
  path: string,
  legacy: unknown,
  conditional: unknown,
  reason: DamageBonusPhase2Difference['reason'] = 'object-is',
  expected?: unknown,
): DamageBonusPhase2Difference {
  return expected === undefined
    ? { path, reason, legacy, conditional }
    : { path, reason, legacy, conditional, expected }
}

function collectObjectIsDifferences(
  path: string,
  legacy: unknown,
  conditional: unknown,
  differences: DamageBonusPhase2Difference[],
): void {
  if (Object.is(legacy, conditional)) return
  if (typeof legacy !== 'object' || legacy === null || typeof conditional !== 'object' || conditional === null) {
    differences.push(difference(path, legacy, conditional))
    return
  }
  if (Array.isArray(legacy) || Array.isArray(conditional)) {
    if (!Array.isArray(legacy) || !Array.isArray(conditional)) {
      differences.push(difference(path, legacy, conditional, 'type'))
      return
    }
    if (!Object.is(legacy.length, conditional.length)) {
      differences.push(difference(`${path}.length`, legacy.length, conditional.length, 'length'))
    }
  }

  const legacyObject = legacy as Record<string, unknown>
  const conditionalObject = conditional as Record<string, unknown>
  const keys = Array.from(new Set([...Object.keys(legacyObject), ...Object.keys(conditionalObject)])).sort()
  for (const key of keys) {
    const childPath = `${path}[${JSON.stringify(key)}]`
    const legacyHas = Object.prototype.hasOwnProperty.call(legacyObject, key)
    const conditionalHas = Object.prototype.hasOwnProperty.call(conditionalObject, key)
    if (legacyHas !== conditionalHas) {
      differences.push(difference(
        childPath,
        legacyHas ? legacyObject[key] : undefined,
        conditionalHas ? conditionalObject[key] : undefined,
        'presence',
      ))
      continue
    }
    collectObjectIsDifferences(childPath, legacyObject[key], conditionalObject[key], differences)
  }
}

/** breakdown 对象键路径转换为常见下标点记法，如 breakdown[1].label。 */
function compareResults(
  legacy: DamageBonusCalculation,
  conditional: DamageBonusCalculation,
): DamageBonusPhase2Difference[] {
  const raw: DamageBonusPhase2Difference[] = []
  collectObjectIsDifferences('damage', legacy.damage, conditional.damage, raw)
  collectObjectIsDifferences('breakdown', legacy.breakdown, conditional.breakdown, raw)
  return raw.map(item => ({
    ...item,
    path: item.path.replace(/\["(\d+)"\]/g, '[$1]').replace(/\["([^"]+)"\]/g, '.$1'),
  }))
}

function provenanceDifferences<T extends DamageBonusCalculation>(
  modeResult: DamageBonusPhase2ModeResult<T>,
  expectedMode: DamageBonusPhase2SingleMode,
  callId: string,
  snapshotId: string,
  path: 'legacy' | 'conditional' | 'selected',
): DamageBonusPhase2Difference[] {
  const differences: DamageBonusPhase2Difference[] = []
  if (!Object.is(modeResult.mode, expectedMode)) {
    differences.push(difference(`${path}.mode`, modeResult.mode, expectedMode, 'object-is', expectedMode))
  }
  if (!Object.is(modeResult.callId, callId)) {
    differences.push(difference(`${path}.callId`, modeResult.callId, callId, 'object-is', callId))
  }
  if (!Object.is(modeResult.snapshotId, snapshotId)) {
    differences.push(difference(`${path}.snapshotId`, modeResult.snapshotId, snapshotId, 'object-is', snapshotId))
  }
  return differences
}

function requireNonEmpty(value: string, field: string): void {
  if (value.trim().length === 0) throw new TypeError(`DamageBonusPhase2 ${field} must be non-empty`)
}

export function runDamageBonusPhase2<TInput, T extends DamageBonusCalculation>(
  options: DamageBonusPhase2RunOptions<TInput, T>,
): DamageBonusPhase2RunResult<T> {
  requireNonEmpty(options.snapshotId, 'snapshotId')
  requireNonEmpty(options.sourceBuffId, 'sourceBuffId')
  const mode = options.mode ?? 'legacy'
  const callId = options.callId ?? `damage-bonus-phase2-${++generatedCallId}`
  requireNonEmpty(callId, 'callId')
  const request: DamageBonusPhase2CalculateRequest<TInput> = {
    mode,
    input: options.input,
    callId,
    snapshotId: options.snapshotId,
    sourceBuffId: options.sourceBuffId,
  }

  let calculation: DamageBonusPhase2Calculation<T>
  try {
    calculation = options.calculate(request)
  } catch (error) {
    if (error instanceof DamageConditionAttributeError) {
      throw new DamageBonusPhase2HitAttributeError(error.dimension, options.sourceBuffId, error)
    }
    throw error
  }

  if (mode === 'comparison') {
    if (calculation.kind !== 'comparison') {
      throw new TypeError(`DamageBonusPhase2 comparison requires a comparison calculation frame, got ${calculation.kind}`)
    }
    const differences = [
      ...provenanceDifferences(calculation.legacy, 'legacy', callId, options.snapshotId, 'legacy'),
      ...provenanceDifferences(calculation.conditional, 'conditional', callId, options.snapshotId, 'conditional'),
    ]
    if (differences.length > 0) throw new DamageBonusPhase2ComparisonError(differences, calculation.legacy.result, callId, options.snapshotId, options.sourceBuffId)
    const resultDifferences = compareResults(calculation.legacy.result, calculation.conditional.result)
    if (resultDifferences.length > 0) {
      throw new DamageBonusPhase2ComparisonError(resultDifferences, calculation.legacy.result, callId, options.snapshotId, options.sourceBuffId)
    }
    return {
      mode, callId, snapshotId: options.snapshotId, sourceBuffId: options.sourceBuffId,
      result: calculation.legacy.result, differences: [],
    }
  }

  if (calculation.kind !== 'single') {
    throw new TypeError(`DamageBonusPhase2 ${mode} requires a single calculation frame, got comparison`)
  }
  const differences = provenanceDifferences(calculation.selected, mode, callId, options.snapshotId, 'selected')
  if (differences.length > 0) throw new DamageBonusPhase2ComparisonError(differences, calculation.selected.result, callId, options.snapshotId, options.sourceBuffId)
  return {
    mode, callId, snapshotId: options.snapshotId, sourceBuffId: options.sourceBuffId,
    result: calculation.selected.result, differences: [],
  }
}
