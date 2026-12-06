import { describe, expect, it } from 'vitest'
import { searchIntegerRegions } from '@/core/discreteRegionSearch'
import { monomialAffineBound } from '@/core/linearBound'

function oneStepHillClimb(seed: readonly number[], evaluate: (point: readonly number[]) => number) {
  let best = [...seed]
  let bestValue = evaluate(best)
  for (let from = 0; from < best.length; from++) {
    for (let to = 0; to < best.length; to++) {
      if (from === to || best[from]! < 1) continue
      const candidate = [...best]
      candidate[from]!--
      candidate[to]!++
      const value = evaluate(candidate)
      if (value > bestValue) {
        best = candidate
        bestValue = value
      }
    }
  }
  return { best, bestValue }
}

describe('searchIntegerRegions', () => {
  it('越过一步爬山的局部最优，找到远处全局峰值，且不重复调用目标函数', () => {
    const multimodal = (point: readonly number[]): number => {
      const x = point[0]!
      if (x === 20) return 100
      if (x <= 2) return 1000 - Math.abs(x - 1)
      return -Math.abs(x - 20)
    }
    const baseline = oneStepHillClimb([20, 0], multimodal)
    expect(baseline.best).toEqual([20, 0])
    expect(baseline.bestValue).toBe(100)

    const seen = new Set<string>()
    const result = searchIntegerRegions({
      lower: [0, 0], upper: [20, 20], total: 20, seed: [20, 0],
      evaluate: point => {
        const key = point.join(',')
        expect(seen.has(key), '同一合法点不得重复求值').toBe(false)
        seen.add(key)
        return multimodal(point)
      },
      maxEvaluations: 60,
    })
    expect(result.bestValue).toBe(1000)
    expect(result.bestPoint).toEqual([1, 19])
    expect(result.evaluations).toBe(seen.size)
    expect(result.evaluations).toBeLessThanOrEqual(60)
    expect(result.cacheHits).toBeGreaterThan(0)
  })

  it('始终保留合法 seed，并遵守额外 TOP2 约束', () => {
    const topTwo = (point: readonly number[]): boolean => {
      const sorted = [...point].sort((a, b) => b - a)
      return sorted[0]! + sorted[1]! <= 35
    }
    const result = searchIntegerRegions({
      lower: [0, 0, 0, 0], upper: [20, 20, 20, 20], total: 39,
      seed: [10, 10, 10, 9],
      isValidPoint: topTwo,
      evaluate: point => -point.reduce((acc, v, i) => acc + Math.abs(v - [20, 15, 4, 0][i]!), 0),
      maxEvaluations: 50,
    })
    expect(topTwo(result.bestPoint)).toBe(true)
    expect(result.bestPoint.reduce((a, b) => a + b, 0)).toBe(39)
    expect(result.bestValue).toBeGreaterThanOrEqual(-16)
    expect(result.evaluations).toBeLessThanOrEqual(50)
  })

  it('小空间可穷举完，缓存命中不消耗预算', () => {
    const result = searchIntegerRegions({
      lower: [0, 0], upper: [1, 1], total: 1, seed: [1, 0],
      evaluate: point => point[0]!,
      maxEvaluations: 80,
    })
    expect(result.bestPoint).toEqual([1, 0])
    expect(result.bestValue).toBe(1)
    expect(result.evaluations).toBe(2)
    expect(result.completion).toBe('exhausted')
    expect(result.cacheHits).toBeGreaterThan(0)
  })

  it('预算 1 只算 seed；无改进窗口独立可审计', () => {
    let calls = 0
    const capped = searchIntegerRegions({
      lower: [0, 0], upper: [10, 10], total: 10, seed: [5, 5],
      evaluate: () => { calls++; return 7 }, maxEvaluations: 1,
    })
    expect(capped.bestPoint).toEqual([5, 5])
    expect(capped.bestValue).toBe(7)
    expect(capped.evaluations).toBe(1)
    expect(capped.completion).toBe('evaluation-budget')
    expect(calls).toBe(1)

    const stalled = searchIntegerRegions({
      lower: [0, 0], upper: [20, 20], total: 20, seed: [20, 0],
      evaluate: () => 0, maxEvaluations: 50, noImprovementWindow: 3,
    })
    // seed 第 1 次已建立最佳值；随后第 2/3/4 次是连续 3 次无改进，故第 4 次后停止。
    expect(stalled.evaluations).toBe(4)
    expect(stalled.completion).toBe('no-improvement')
  })

  it('相同输入的搜索结果与求值轨迹确定', () => {
    const traceA: string[] = []
    const traceB: string[] = []
    const run = (trace: string[]) => searchIntegerRegions({
      lower: [0, 0, 0], upper: [8, 8, 8], total: 12, seed: [4, 4, 4],
      evaluate: point => {
        trace.push(point.join(','))
        return point[0]! * point[0]! - point[1]! * 3 + point[2]! * 2
      },
      maxEvaluations: 30,
    })
    const a = run(traceA)
    const b = run(traceB)
    expect(b).toEqual(a)
    expect(traceB).toEqual(traceA)
  })

  it('非法 seed 与非有限目标值大声失败', () => {
    expect(() => searchIntegerRegions({
      lower: [0, 0], upper: [10, 10], total: 10, seed: [1, 1], evaluate: () => 0,
    })).toThrow('总步数')
    expect(() => searchIntegerRegions({
      lower: [0, 0], upper: [10, 10], total: 10, seed: [5, 5], evaluate: () => Number.NaN,
    })).toThrow('有限数')
  })

  it('多项式小空间：LP 安全上界与全枚举同最优点，并减少真实求值', () => {
    const evaluate = (point: readonly number[]): number =>
      point[0]! * point[1]! + 2 * point[0]! - 0.5 * point[2]!
    const regionUpperBound = (lower: readonly number[], upper: readonly number[]): number => {
      const product = monomialAffineBound([
        { lower: lower[0]!, upper: upper[0]! },
        { lower: lower[1]!, upper: upper[1]! },
      ], 'upper')
      const weights = [product.weights[0]! + 2, product.weights[1]!, -0.5]
      return product.constant + weights.reduce((maximum, weight, i) =>
        maximum + weight * (weight >= 0 ? upper[i]! : lower[i]!), 0)
    }
    let oracleValue = Number.NEGATIVE_INFINITY
    let oraclePoint: number[] = []
    for (let x = 0; x <= 4; x++) for (let y = 0; y <= 4; y++) {
      const z = 6 - x - y
      if (z < 0 || z > 4) continue
      const point = [x, y, z]
      const value = evaluate(point)
      if (value > oracleValue) { oracleValue = value; oraclePoint = point }
    }

    const common = {
      lower: [0, 0, 0], upper: [4, 4, 4], total: 6, seed: [2, 2, 2], maxEvaluations: 100,
    } as const
    let baselineCalls = 0
    const baseline = searchIntegerRegions({
      ...common, evaluate: point => { baselineCalls++; return evaluate(point) },
    })
    let boundedCalls = 0
    const bounded = searchIntegerRegions({
      ...common,
      evaluate: point => { boundedCalls++; return evaluate(point) },
      regionUpperBound,
    })

    expect(oraclePoint).toEqual([4, 2, 0])
    expect(oracleValue).toBe(16)
    expect(baseline.bestPoint).toEqual(oraclePoint)
    expect(bounded.bestPoint).toEqual(oraclePoint)
    expect(bounded.bestValue).toBe(oracleValue)
    expect(baseline.completion).toBe('exhausted')
    expect(bounded.completion).toBe('exhausted')
    expect(boundedCalls).toBe(bounded.evaluations)
    expect(boundedCalls).toBeLessThanOrEqual(baselineCalls)
    expect(bounded.regionsPruned).toBeGreaterThan(0)
    console.info(`[regionUpperBound] oracle=${oracleValue}@${oraclePoint.join(',')}; baseline eval=${baselineCalls}, pruned=${baseline.regionsPruned}; bounded eval=${boundedCalls}, pruned=${bounded.regionsPruned}`)
  })

  it('非有限安全上界大声失败', () => {
    expect(() => searchIntegerRegions({
      lower: [0, 0], upper: [1, 1], total: 1, seed: [1, 0], evaluate: () => 0,
      regionUpperBound: () => Number.NaN,
    })).toThrow('regionUpperBound 必须返回有限数')
  })
})
