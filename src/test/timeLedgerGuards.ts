/**
 * 时间结果的基线无关判据。
 *
 * 这里只表达「现在是否自洽/可用」，不表达「是否等于过去某一刻」。
 * 纯伤害从 100 降到 80 而其余字段不变，不属于本层能识别的故障；
 * 那类回归由目标叶的定向判据或显式数值快照负责。
 */

export const TIME_SLACK_LIMIT_SECONDS = 30
export const TIME_OVER_LIMIT_SECONDS = 16
export const TIME_DECOMPOSITION_TOLERANCE_SECONDS = 1e-6

export interface TimeTeamInvariantInput {
  label: string
  damage: number
  stunCount: number
  windowDuration: number
  outerExit: string
  /** 带符号：正 = 留白，负 = 超预算。 */
  slack: number
  ledgerInflation: number
  basicUnspent: number
  poolResidual: number
  comboAlignDeduction: number
}

export type TimeTeamInvariantCode =
  | 'non-finite'
  | 'damage-floor'
  | 'stun-floor'
  | 'window-floor'
  | 'outer-max-iter'
  | 'slack-limit'
  | 'over-limit'
  | 'decomposition-residual'

export interface TimeTeamInvariantViolation {
  code: TimeTeamInvariantCode
  message: string
}

/** 单次真实计算的可观察面 → 全部与历史快照无关的违反项。 */
export function timeTeamInvariantViolations(input: TimeTeamInvariantInput): TimeTeamInvariantViolation[] {
  const bad: TimeTeamInvariantViolation[] = []
  const add = (code: TimeTeamInvariantCode, message: string) => bad.push({ code, message: input.label + ' ' + message })
  const finiteFields = {
    damage: input.damage,
    stunCount: input.stunCount,
    windowDuration: input.windowDuration,
    slack: input.slack,
    ledgerInflation: input.ledgerInflation,
    basicUnspent: input.basicUnspent,
    poolResidual: input.poolResidual,
    comboAlignDeduction: input.comboAlignDeduction,
  }
  for (const [field, value] of Object.entries(finiteFields)) {
    if (!Number.isFinite(value)) add('non-finite', field + ' 非有限：' + value)
  }

  if (input.damage <= 0) add('damage-floor', '全队伤害必须为正，实际 ' + input.damage)
  if (input.stunCount <= 0) add('stun-floor', 'stunCount=' + input.stunCount + '（掉进 0 失衡吸引盆）')
  if (input.windowDuration <= 0) add('window-floor', '失衡窗口必须为正，实际 ' + input.windowDuration + 's')
  if (input.outerExit === 'maxIter') add('outer-max-iter', 'outerExit=maxIter（外层不动点耗尽上限）')

  const slack = Math.max(0, input.slack)
  const over = Math.max(0, -input.slack)
  if (slack > TIME_SLACK_LIMIT_SECONDS) {
    add('slack-limit', '留白 ' + slack + 's > 上限 ' + TIME_SLACK_LIMIT_SECONDS + 's')
  }
  if (over > TIME_OVER_LIMIT_SECONDS) {
    add('over-limit', '超预算 ' + over + 's > 上限 ' + TIME_OVER_LIMIT_SECONDS + 's')
  }

  const parts = [input.ledgerInflation, input.basicUnspent, input.poolResidual, input.comboAlignDeduction]
  if (Number.isFinite(input.slack) && parts.every(Number.isFinite)) {
    const decomposition = input.ledgerInflation + input.basicUnspent + input.poolResidual + input.comboAlignDeduction
    const residual = Math.abs(input.slack - decomposition)
    if (residual > TIME_DECOMPOSITION_TOLERANCE_SECONDS) {
      add('decomposition-residual', '留白四项分解不闭合，残差 ' + residual + 's')
    }
  }
  return bad
}
