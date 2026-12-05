import { describe, expect, it } from 'vitest'
import type { DisorderApproximationOption } from '@/types/resource'
import { anomalyTickProfile } from '@/core/anomalyPool/helpers'
import { disorderRemainingTime } from '@/core/anomalyPool/eventWindows'
import {
  DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT,
  DISORDER_FULL_FIT_DATASET_HASH,
  DISORDER_FULL_FIT_VERSION,
  DISORDER_GLOBAL_MEAN_FULL_FIT,
  DISORDER_NESTED_MEAN_EXP_FULL_FIT,
  exponentialOverwriteExpectation,
  resolveDisorderApproximation,
} from '@/core/anomalyPool/disorderApproximation'

const ELEMENTS = [
  { element: 'fire', triggerCount: 10, totalBuildUp: 7000, applierSlot: 0 },
  { element: 'physical', triggerCount: 2, totalBuildUp: 3000, applierSlot: 1 },
]

function resolve(option?: DisorderApproximationOption, openingGap = 2, hasWindChar = false) {
  return resolveDisorderApproximation(ELEMENTS, 'fire', 10, openingGap, hasWindChar, option)
}

function exponentialOption(lambda: number): DisorderApproximationOption {
  return {
    algorithm: 'exponential-overwrite',
    model: { version: 'exp-test', datasetHash: 'test-dataset', lambda },
  }
}

function mixture(weights: number[]): DisorderApproximationOption {
  return {
    algorithm: 'weighted-mixture',
    model: {
      version: 'mixture-test',
      components: [
        { weight: weights[0], option: { algorithm: 'legacy-alpha' } },
        { weight: weights[1], option: { algorithm: 'continuous-tick' } },
      ],
    },
  }
}

describe('legacy-alpha 与 continuous-tick', () => {
  it('undefined 与显式 legacy 均逐位复用旧 T 和旧 floor', () => {
    const remainingTime = disorderRemainingTime(ELEMENTS, 'fire', 10, 2, false)
    const oldTick = anomalyTickProfile('fire', remainingTime)
    const implicit = resolve()
    const explicit = resolve({ algorithm: 'legacy-alpha' })

    expect(explicit).toEqual(implicit)
    expect(implicit).toEqual({
      remainingTime,
      expectedTicks: oldTick.tickCount,
      tickInterval: oldTick.tickInterval,
      tickMultiplier: oldTick.tickMultiplier,
      remainingTickMultiplier: oldTick.remainingTickMultiplier,
      algorithm: 'legacy-alpha',
      modelVersions: [],
    })
    expect(remainingTime).toBeCloseTo(2.94, 12)
    expect(implicit.expectedTicks).toBe(5)
  })

  it('continuous 使用同一个 T，但保留小数 tick 与小数倍率', () => {
    const legacy = resolve()
    const continuous = resolve({ algorithm: 'continuous-tick' })
    expect(continuous.remainingTime).toBe(legacy.remainingTime)
    expect(continuous.expectedTicks).toBe(legacy.remainingTime / legacy.tickInterval)
    expect(continuous.expectedTicks).toBeCloseTo(5.88, 12)
    expect(continuous.remainingTickMultiplier).toBeCloseTo(294, 12)
    expect(continuous.remainingTickMultiplier).toBeGreaterThan(legacy.remainingTickMultiplier)
  })
})

describe('full-fit presets', () => {
  it('global mean 锚定 1808/211、datasetHash 与 tick-equivalent 秒数', () => {
    expect(DISORDER_GLOBAL_MEAN_FULL_FIT.model.version).toBe(DISORDER_FULL_FIT_VERSION)
    expect(DISORDER_GLOBAL_MEAN_FULL_FIT.model.datasetHash).toBe(DISORDER_FULL_FIT_DATASET_HASH)
    expect(DISORDER_GLOBAL_MEAN_FULL_FIT.model.expectedTicks).toBe(1808 / 211)
    expect(DISORDER_GLOBAL_MEAN_FULL_FIT.model.expectedTicks).toBe(8.568720379146919)

    const profile = resolve(DISORDER_GLOBAL_MEAN_FULL_FIT)
    expect(profile.expectedTicks).toBe(1808 / 211)
    expect(profile.remainingTime).toBe((1808 / 211) * 0.5)
    expect(profile.remainingTickMultiplier).toBe((1808 / 211) * 50)
    expect(profile.modelVersions).toEqual([DISORDER_FULL_FIT_VERSION])
  })

  it('Exp 锚定全量拟合 lambda 与 datasetHash', () => {
    expect(DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT.model.version).toBe(DISORDER_FULL_FIT_VERSION)
    expect(DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT.model.datasetHash).toBe(DISORDER_FULL_FIT_DATASET_HASH)
    expect(DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT.model.lambda).toBe(0.07300744007825746)
  })

  it('nested mean/Exp 预设复用两个 atomic，并按 0.6/0.4 加权 resolver 结果', () => {
    expect(DISORDER_NESTED_MEAN_EXP_FULL_FIT.algorithm).toBe('weighted-mixture')
    expect(DISORDER_NESTED_MEAN_EXP_FULL_FIT.model.version).toBe('nested-mean-exp-full-fit-20261205')
    expect(DISORDER_NESTED_MEAN_EXP_FULL_FIT.model.components).toEqual([
      { weight: 0.6, option: DISORDER_GLOBAL_MEAN_FULL_FIT },
      { weight: 0.4, option: DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT },
    ])

    const mixed = resolve(DISORDER_NESTED_MEAN_EXP_FULL_FIT)
    const mean = resolve(DISORDER_GLOBAL_MEAN_FULL_FIT)
    const exponential = resolve(DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT)
    expect(mixed.modelVersions).toEqual(['nested-mean-exp-full-fit-20261205', DISORDER_FULL_FIT_VERSION])
    expect(mixed.remainingTime).toBeCloseTo(0.6 * mean.remainingTime + 0.4 * exponential.remainingTime, 12)
    expect(mixed.expectedTicks).toBeCloseTo(0.6 * mean.expectedTicks + 0.4 * exponential.expectedTicks, 12)
    expect(mixed.remainingTickMultiplier).toBeCloseTo(
      0.6 * mean.remainingTickMultiplier + 0.4 * exponential.remainingTickMultiplier,
      12,
    )
  })
})

describe('exponential-overwrite', () => {
  it('对照独立高精度数值：D=10, tau=1, lambda=0.1', () => {
    const result = exponentialOverwriteExpectation(10, 1, 0.1)
    // Decimal(60) 独立计算；unconditional sum = 3.3574673387128113271。
    expect(result.expectedTicks).toBeCloseTo(5.311435123918215, 12)
    expect(result.remainingTime).toBeCloseTo(5.819767068693264, 12)
  })

  it('小 lambda 收敛到 Uniform(0,D) 条件极限且保持有限', () => {
    const result = exponentialOverwriteExpectation(10, 1, 1e-12)
    expect(result.expectedTicks).toBeCloseTo(4.5, 10)
    expect(result.remainingTime).toBeCloseTo(5 + 10 * (10 * 1e-12) / 12, 13)
    expect(result.remainingTime).toBeCloseTo(5, 10)
    expect(Number.isFinite(result.expectedTicks)).toBe(true)
    expect(Number.isFinite(result.remainingTime)).toBe(true)
  })

  it('resolver 的 dEff 按同元素 triggerCount 摊 gap，风属性门控为不扣', () => {
    const noWind = resolve(exponentialOption(0.1))
    const expectedNoWind = exponentialOverwriteExpectation(9.8, 0.5, 0.1)
    expect(noWind.remainingTime).toBe(expectedNoWind.remainingTime)
    expect(noWind.expectedTicks).toBe(expectedNoWind.expectedTicks)

    const wind = resolve(exponentialOption(0.1), 2, true)
    const expectedWind = exponentialOverwriteExpectation(10, 0.5, 0.1)
    expect(wind.remainingTime).toBe(expectedWind.remainingTime)
    expect(wind.expectedTicks).toBe(expectedWind.expectedTicks)
  })

  it('零有效时长返回零，不制造 NaN', () => {
    expect(exponentialOverwriteExpectation(0, 1, 0.1)).toEqual({ remainingTime: 0, expectedTicks: 0 })
    const profile = resolve(exponentialOption(0.1), 999)
    expect(profile.remainingTime).toBe(0)
    expect(profile.expectedTicks).toBe(0)
    expect(profile.remainingTickMultiplier).toBe(0)
  })
})

describe('weighted-mixture', () => {
  it('权重内部归一化，分别混合秒数和 tick，不在混合后 floor', () => {
    const mixed = resolve(mixture([2, 1]))
    const scaled = resolve(mixture([20, 10]))
    const legacy = resolve({ algorithm: 'legacy-alpha' })
    const continuous = resolve({ algorithm: 'continuous-tick' })

    expect(mixed).toEqual(scaled)
    expect(mixed.remainingTime).toBeCloseTo((2 * legacy.remainingTime + continuous.remainingTime) / 3, 12)
    expect(mixed.expectedTicks).toBeCloseTo((2 * legacy.expectedTicks + continuous.expectedTicks) / 3, 12)
    expect(mixed.remainingTickMultiplier).toBe(mixed.expectedTicks * mixed.tickMultiplier)
    expect(mixed.expectedTicks).not.toBe(Math.floor(mixed.remainingTime / mixed.tickInterval))
    expect(mixed.modelVersions).toEqual(['mixture-test'])
  })

  it('汇总自身与组件模型版本并去重', () => {
    const profile = resolve({
      algorithm: 'weighted-mixture',
      model: {
        version: 'mixture-full-fit',
        components: [
          { weight: 1, option: DISORDER_GLOBAL_MEAN_FULL_FIT },
          { weight: 1, option: DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT },
        ],
      },
    })
    expect(profile.modelVersions).toEqual(['mixture-full-fit', DISORDER_FULL_FIT_VERSION])
  })

  it('空组件、负/非有限权重与零权重和均抛 RangeError', () => {
    for (const badWeight of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => resolve(mixture([badWeight, 1])), String(badWeight)).toThrow(RangeError)
    }
    expect(() => resolve(mixture([0, 0]))).toThrow(RangeError)
    expect(() => resolve({
      algorithm: 'weighted-mixture',
      model: { version: 'empty', components: [] },
    })).toThrow(RangeError)
    expect(() => resolve(mixture([Number.MAX_VALUE, Number.MAX_VALUE]))).toThrow(RangeError)
  })

  it('递归 mixture 即使绕过类型也抛 RangeError', () => {
    const recursive = {
      algorithm: 'weighted-mixture',
      model: {
        version: 'recursive',
        components: [{
          weight: 1,
          option: { algorithm: 'weighted-mixture', model: { version: 'inner', components: [] } },
        }],
      },
    } as unknown as DisorderApproximationOption
    expect(() => resolve(recursive)).toThrow(RangeError)
  })
})

describe('非法模型参数', () => {
  it('global mean 拒绝负数与非有限 expectedTicks', () => {
    for (const expectedTicks of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => resolve({
        algorithm: 'global-mean',
        model: { version: 'bad', datasetHash: 'bad', expectedTicks },
      }), String(expectedTicks)).toThrow(RangeError)
    }
  })

  it('Exp 拒绝零、负数与非有限 lambda', () => {
    for (const lambda of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => resolve(exponentialOption(lambda)), String(lambda)).toThrow(RangeError)
    }
  })

  it('模型标识不能为空，未知算法不得静默回落 legacy', () => {
    expect(() => resolve({
      algorithm: 'global-mean',
      model: { version: '', datasetHash: 'bad', expectedTicks: 1 },
    })).toThrow(RangeError)
    expect(() => resolve(exponentialOption(0.1))).not.toThrow()
    expect(() => resolve({ algorithm: 'not-an-algorithm' } as unknown as DisorderApproximationOption)).toThrow(RangeError)
    expect(() => resolve(null as unknown as DisorderApproximationOption)).toThrow(RangeError)
    expect(() => resolve({ algorithm: 'global-mean' } as unknown as DisorderApproximationOption)).toThrow(RangeError)
  })
})
