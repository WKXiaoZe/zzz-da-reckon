import type {
  DisorderApproximationAtomicOption,
  DisorderApproximationOption,
} from '@/types/resource'
import { getBaseElement } from '@/data/anomalyElement'
import { disorderRemainingTime } from './eventWindows'
import type { DisorderElementInput } from './helpers'
import { ANOMALY_TICK } from './scenarioRows'

export const DISORDER_FULL_FIT_VERSION = 'full-fit-20261205'
export const DISORDER_FULL_FIT_DATASET_HASH = '94da24a5d66f0c7532249cd7afd18a61a8256ab8130cc38a0f0dc043d264b837'

/** 全量拟合预设仅用于显式选择；不是独立精度证据，也不是生产默认值。 */
export const DISORDER_GLOBAL_MEAN_FULL_FIT = {
  algorithm: 'global-mean',
  model: {
    version: DISORDER_FULL_FIT_VERSION,
    datasetHash: DISORDER_FULL_FIT_DATASET_HASH,
    expectedTicks: 1808 / 211,
  },
} satisfies Extract<DisorderApproximationAtomicOption, { algorithm: 'global-mean' }>

export const DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT = {
  algorithm: 'exponential-overwrite',
  model: {
    version: DISORDER_FULL_FIT_VERSION,
    datasetHash: DISORDER_FULL_FIT_DATASET_HASH,
    lambda: 0.07300744007825746,
  },
} satisfies Extract<DisorderApproximationAtomicOption, { algorithm: 'exponential-overwrite' }>

/**
 * nested 选择的 mean/Exp=0.60/0.40 最终配置；仅显式可选，不是默认、不启用 auto。
 * 全量 refit 不是独立精度证据（研究报告 §6：independentEvidence=false）。
 */
export const DISORDER_NESTED_MEAN_EXP_FULL_FIT = {
  algorithm: 'weighted-mixture',
  model: {
    version: 'nested-mean-exp-full-fit-20261205',
    components: [
      { weight: 0.6, option: DISORDER_GLOBAL_MEAN_FULL_FIT },
      { weight: 0.4, option: DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT },
    ],
  },
} satisfies Extract<DisorderApproximationOption, { algorithm: 'weighted-mixture' }>

export interface DisorderApproximationProfile {
  remainingTime: number
  expectedTicks: number
  tickInterval: number
  tickMultiplier: number
  remainingTickMultiplier: number
  algorithm: DisorderApproximationOption['algorithm']
  modelVersions: string[]
}

export interface ExponentialOverwriteExpectation {
  remainingTime: number
  expectedTicks: number
}

function exponentialCdf(seconds: number, lambda: number): number {
  return seconds <= 0 ? 0 : -Math.expm1(-lambda * seconds)
}

/**
 * Exp overwrite 的条件期望：E[N|D] = sum F(D-k*tau)/F(D)。
 * CDF 用 expm1；remainingTime 在 lambda*D 很小时用级数避免两个大数相减。
 */
export function exponentialOverwriteExpectation(
  dEff: number,
  tickInterval: number,
  lambda: number,
): ExponentialOverwriteExpectation {
  if (!Number.isFinite(dEff) || dEff < 0) throw new RangeError('dEff must be finite and non-negative')
  if (!Number.isFinite(tickInterval) || tickInterval <= 0) throw new RangeError('tickInterval must be finite and positive')
  if (!Number.isFinite(lambda) || lambda <= 0) throw new RangeError('lambda must be finite and positive')
  if (dEff === 0) return { remainingTime: 0, expectedTicks: 0 }

  const x = lambda * dEff
  const m = Math.max(0, Math.floor(dEff / tickInterval))
  const uniformLimitTicks = m - tickInterval * m * (m + 1) / (2 * dEff)
  const pD = exponentialCdf(dEff, lambda)
  let expectedTicks = 0
  if (pD > 0) {
    for (let k = 1; k <= m; k++) {
      expectedTicks += exponentialCdf(dEff - k * tickInterval, lambda) / pD
    }
  } else {
    // 极端下溢时直接取 X|X<D 的 Uniform(0,D) 极限。
    expectedTicks = uniformLimitTicks
  }

  let remainingTime: number
  if (x < 1e-4) {
    // x/(1-exp(-x))-1 = x/2 + x^2/12 - x^4/720 + x^6/30240 + O(x^8)
    remainingTime = dEff * (0.5 + x / 12 - x ** 3 / 720 + x ** 5 / 30240)
  } else {
    remainingTime = dEff / pD - 1 / lambda
  }
  return { remainingTime, expectedTicks }
}

function assertModelText(value: string, field: string): void {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(field + ' must be a non-empty string')
}

function assertAtomicOption(option: DisorderApproximationOption): asserts option is DisorderApproximationAtomicOption {
  if (option?.algorithm === 'weighted-mixture') throw new RangeError('recursive weighted-mixture is forbidden')
}

function effectiveDurationWithoutAlpha(
  elements: DisorderElementInput[],
  element: string,
  fullDuration: number,
  openingGap: number,
  hasWindChar: boolean,
): number {
  const gap = hasWindChar ? 0 : Math.max(0, Number(openingGap) || 0)
  const instances = elements
    .filter((entry) => entry.element === element)
    .reduce((total, entry) => total + Math.max(0, Number(entry.triggerCount) || 0), 0)
  return Math.max(0, fullDuration - gap / Math.max(1, instances))
}

function makeProfile(
  element: string,
  remainingTime: number,
  expectedTicks: number,
  algorithm: DisorderApproximationOption['algorithm'],
  modelVersions: string[],
): DisorderApproximationProfile {
  const tick = ANOMALY_TICK[getBaseElement(element)] ?? ANOMALY_TICK.ice
  return {
    remainingTime,
    expectedTicks,
    tickInterval: tick.tickInterval,
    tickMultiplier: tick.tickMultiplier,
    remainingTickMultiplier: expectedTicks * tick.tickMultiplier,
    algorithm,
    modelVersions,
  }
}

function resolveAtomic(
  elements: DisorderElementInput[],
  element: string,
  fullDuration: number,
  openingGap: number,
  hasWindChar: boolean,
  option: DisorderApproximationAtomicOption,
): DisorderApproximationProfile {
  if (!option || typeof option !== 'object') throw new RangeError('atomic option must be an object')
  switch (option.algorithm) {
    case 'legacy-alpha': {
      const remainingTime = disorderRemainingTime(elements, element, fullDuration, openingGap, hasWindChar)
      const tick = ANOMALY_TICK[getBaseElement(element)] ?? ANOMALY_TICK.ice
      return makeProfile(element, remainingTime, Math.floor(remainingTime / tick.tickInterval), option.algorithm, [])
    }
    case 'continuous-tick': {
      const remainingTime = disorderRemainingTime(elements, element, fullDuration, openingGap, hasWindChar)
      const tick = ANOMALY_TICK[getBaseElement(element)] ?? ANOMALY_TICK.ice
      return makeProfile(element, remainingTime, remainingTime / tick.tickInterval, option.algorithm, [])
    }
    case 'global-mean': {
      if (!option.model || typeof option.model !== 'object') throw new RangeError('model must be an object')
      assertModelText(option.model.version, 'model.version')
      assertModelText(option.model.datasetHash, 'model.datasetHash')
      const expectedTicks = option.model.expectedTicks
      if (!Number.isFinite(expectedTicks) || expectedTicks < 0) {
        throw new RangeError('model.expectedTicks must be finite and non-negative')
      }
      const tick = ANOMALY_TICK[getBaseElement(element)] ?? ANOMALY_TICK.ice
      // 这里只是 tick-equivalent 的预算，不宣称它是物理生命周期秒数。
      return makeProfile(element, expectedTicks * tick.tickInterval, expectedTicks, option.algorithm, [option.model.version])
    }
    case 'exponential-overwrite': {
      if (!option.model || typeof option.model !== 'object') throw new RangeError('model must be an object')
      assertModelText(option.model.version, 'model.version')
      assertModelText(option.model.datasetHash, 'model.datasetHash')
      const dEff = effectiveDurationWithoutAlpha(elements, element, fullDuration, openingGap, hasWindChar)
      const tick = ANOMALY_TICK[getBaseElement(element)] ?? ANOMALY_TICK.ice
      const expectation = exponentialOverwriteExpectation(dEff, tick.tickInterval, option.model.lambda)
      return makeProfile(
        element,
        expectation.remainingTime,
        expectation.expectedTicks,
        option.algorithm,
        [option.model.version],
      )
    }
    default:
      throw new RangeError('unknown disorder approximation algorithm')
  }
}

/** 缺省 undefined 逐位走 legacy；显式 apply/overwrite 生命周期应在调用方优先，不经过本 resolver。 */
export function resolveDisorderApproximation(
  elements: DisorderElementInput[],
  element: string,
  fullDuration: number,
  openingGap: number,
  hasWindChar: boolean,
  option?: DisorderApproximationOption,
): DisorderApproximationProfile {
  if (option !== undefined && (!option || typeof option !== 'object')) {
    throw new RangeError('option must be an object')
  }
  if (option === undefined || option.algorithm !== 'weighted-mixture') {
    return resolveAtomic(elements, element, fullDuration, openingGap, hasWindChar, option ?? { algorithm: 'legacy-alpha' })
  }

  if (!option.model || typeof option.model !== 'object') throw new RangeError('model must be an object')
  assertModelText(option.model.version, 'model.version')
  const components = option.model.components
  if (!Array.isArray(components) || components.length === 0) {
    throw new RangeError('mixture components must be a non-empty array')
  }
  let totalWeight = 0
  for (const component of components) {
    if (!component || typeof component !== 'object') throw new RangeError('mixture component must be an object')
    if (!Number.isFinite(component.weight) || component.weight < 0) {
      throw new RangeError('mixture weights must be finite and non-negative')
    }
    totalWeight += component.weight
  }
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    throw new RangeError('mixture weights must have a finite positive sum')
  }

  const profiles = components.map((component) => {
    assertAtomicOption(component.option)
    return resolveAtomic(elements, element, fullDuration, openingGap, hasWindChar, component.option)
  })
  const weighted = (select: (profile: DisorderApproximationProfile) => number) =>
    components.reduce((total, component, index) => total + component.weight / totalWeight * select(profiles[index]), 0)
  // 秒数与 tick 分开加权；绝不能先混 remainingTime 再做一次非线性 floor。
  const remainingTime = weighted((profile) => profile.remainingTime)
  const expectedTicks = weighted((profile) => profile.expectedTicks)
  const modelVersions = [...new Set([
    option.model.version,
    ...profiles.flatMap((profile) => profile.modelVersions),
  ])]
  return makeProfile(element, remainingTime, expectedTicks, option.algorithm, modelVersions)
}
