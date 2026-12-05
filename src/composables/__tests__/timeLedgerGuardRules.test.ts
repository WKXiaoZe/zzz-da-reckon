import { describe, expect, it } from 'vitest'
import {
  TIME_OVER_LIMIT_SECONDS,
  TIME_SLACK_LIMIT_SECONDS,
  timeTeamInvariantViolations,
  type TimeTeamInvariantCode,
  type TimeTeamInvariantInput,
} from '@/test/timeLedgerGuards'

const valid: TimeTeamInvariantInput = {
  label: 'fixture',
  damage: 1_000_000,
  stunCount: 3,
  windowDuration: 16,
  outerExit: 'stable',
  slack: 2,
  ledgerInflation: 1.5,
  basicUnspent: 0.25,
  poolResidual: 0.2,
  comboAlignDeduction: 0.05,
}

const codes = (input: TimeTeamInvariantInput): TimeTeamInvariantCode[] =>
  timeTeamInvariantViolations(input).map(v => v.code)

describe('时间结果基线无关判据 · 故障注入', () => {
  it('健康样本与边界值均通过，不依赖任何历史读数', () => {
    expect(codes(valid)).toEqual([])
    expect(codes({
      ...valid,
      slack: TIME_SLACK_LIMIT_SECONDS,
      ledgerInflation: TIME_SLACK_LIMIT_SECONDS - 0.5,
      basicUnspent: 0.25,
      poolResidual: 0.2,
      comboAlignDeduction: 0.05,
    })).toEqual([])
    expect(codes({
      ...valid,
      slack: -TIME_OVER_LIMIT_SECONDS,
      ledgerInflation: -TIME_OVER_LIMIT_SECONDS - 0.5,
    })).toEqual([])
  })

  it('无关数值线在语义范围内变化不会让本层变红', () => {
    expect(codes({
      ...valid,
      damage: valid.damage * 1.73,
      slack: 29,
      ledgerInflation: 28.5,
    })).toEqual([])
  })

  it.each([
    ['伤害非有限', { damage: Number.NaN }, 'non-finite'],
    ['伤害归零', { damage: 0 }, 'damage-floor'],
    ['失衡吸引盆', { stunCount: 0 }, 'stun-floor'],
    ['失衡窗口归零', { windowDuration: 0 }, 'window-floor'],
    ['外层迭代耗尽', { outerExit: 'maxIter' }, 'outer-max-iter'],
    ['留白越界且分解仍闭合', { slack: 31, ledgerInflation: 30.5 }, 'slack-limit'],
    ['超预算越界且分解仍闭合', { slack: -17, ledgerInflation: -17.5 }, 'over-limit'],
    ['留白分解失真', { ledgerInflation: 1.51 }, 'decomposition-residual'],
    ['分解项 NaN 不得被 Math.abs 静默吞掉', { poolResidual: Number.NaN }, 'non-finite'],
  ] as const)('%s ⇒ 必须判红', (_name, patch, expected) => {
    expect(codes({ ...valid, ...patch })).toContain(expected)
  })
})
