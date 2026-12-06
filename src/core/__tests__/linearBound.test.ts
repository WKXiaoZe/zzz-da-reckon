import { describe, expect, it } from 'vitest'
import {
  LinearProgramError,
  affineBoundValue,
  monomialAffineBound,
  solveLinearProgram,
} from '@/core/linearBound'
import type {
  LinearProgram,
  MonomialBoundDirection,
  VariableBounds,
} from '@/core/linearBound'

const VALUE_TOLERANCE = 5e-7

function combinations(values: readonly number[], count: number, start = 0, prefix: number[] = []): number[][] {
  if (prefix.length === count) return [prefix]
  const out: number[][] = []
  for (let i = start; i <= values.length - (count - prefix.length); i++) {
    out.push(...combinations(values, count, i + 1, [...prefix, values[i]!]))
  }
  return out
}

function dot(left: readonly number[], right: readonly number[]): number {
  return left.reduce((sum, value, i) => sum + value * right[i]!, 0)
}

function feasible(problem: LinearProgram, point: readonly number[]): boolean {
  return point.every(value => value >= -VALUE_TOLERANCE)
    && problem.constraints.every(({ coefficients, rhs }) => {
      const activity = dot(coefficients, point)
      return activity <= rhs + VALUE_TOLERANCE * Math.max(1, Math.abs(rhs), Math.abs(activity))
    })
}

/** Independent tiny-LP oracle: enumerate every choice of n tight constraints. */
function bruteForceMaximum(problem: LinearProgram): number {
  const n = problem.objective.length
  const rows = problem.constraints.map(({ coefficients, rhs }) => [...coefficients, rhs])
  for (let variable = 0; variable < n; variable++) {
    rows.push([...Array.from({ length: n }, (_, i) => i === variable ? -1 : 0), 0])
  }
  let best = Number.NEGATIVE_INFINITY
  for (const tight of combinations(rows.map((_, i) => i), n)) {
    const matrix = tight.map(i => [...rows[i]!])
    let invertible = true
    for (let column = 0; column < n && invertible; column++) {
      let pivot = -1
      for (let row = column; row < n; row++) {
        if (Math.abs(matrix[row]![column]!) > 1e-10) { pivot = row; break }
      }
      if (pivot < 0) { invertible = false; break }
      ;[matrix[column], matrix[pivot]] = [matrix[pivot]!, matrix[column]!]
      for (let row = 0; row < n; row++) {
        if (row === column) continue
        const factor = matrix[row]![column]! / matrix[column]![column]!
        for (let j = column; j <= n; j++) matrix[row]![j] = matrix[row]![j]! - factor * matrix[column]![j]!
      }
    }
    if (!invertible) continue
    const point = matrix.map((row, i) => row[n]! / row[i]!)
    if (feasible(problem, point)) best = Math.max(best, dot(problem.objective, point))
  }
  return best
}

function expectFailure(problem: LinearProgram, status: 'INFEASIBLE' | 'UNBOUNDED'): void {
  let thrown: unknown
  try { solveLinearProgram(problem) } catch (error) { thrown = error }
  expect(thrown).toBeInstanceOf(LinearProgramError)
  expect((thrown as LinearProgramError).status).toBe(status)
}

describe('solveLinearProgram', () => {
  it('最大化并处理负 RHS phase-1、退化顶点与紧密对向约束', () => {
    const cases: { problem: LinearProgram, value: number }[] = [
      {
        problem: {
          objective: [1, 1],
          constraints: [
            { coefficients: [1, 2], rhs: 4 },
            { coefficients: [4, 2], rhs: 12 },
            { coefficients: [-1, 1], rhs: 1 },
          ],
        },
        value: 10 / 3,
      },
      {
        problem: {
          objective: [-1, -1],
          constraints: [
            { coefficients: [-1, -1], rhs: -3 },
            { coefficients: [1, 0], rhs: 5 },
            { coefficients: [0, 1], rhs: 5 },
          ],
        },
        value: -3,
      },
      {
        problem: {
          objective: [1, 1],
          constraints: [
            { coefficients: [1, 1], rhs: 2 },
            { coefficients: [1, 0], rhs: 1 },
            { coefficients: [0, 1], rhs: 1 },
            { coefficients: [2, 1], rhs: 3 },
          ],
        },
        value: 2,
      },
      {
        problem: {
          objective: [2, 3],
          constraints: [
            { coefficients: [1, 1], rhs: 4 },
            { coefficients: [-1, -1], rhs: -4 },
            { coefficients: [1, 0], rhs: 3 },
          ],
        },
        value: 12,
      },
    ]
    for (const { problem, value } of cases) {
      const solved = solveLinearProgram(problem)
      expect(feasible(problem, solved.point)).toBe(true)
      expect(solved.value).toBeCloseTo(value, 8)
      expect(solved.value).toBeCloseTo(bruteForceMaximum(problem), 8)
    }
  })

  it.each([
    {
      name: '负 RHS 小系数',
      problem: {
        objective: [1],
        constraints: [
          { coefficients: [-1e-12], rhs: -1e-12 },
          { coefficients: [1], rhs: 2 },
        ],
      },
      point: [2],
      value: 2,
    },
    {
      name: '小目标系数',
      problem: { objective: [1e-12], constraints: [{ coefficients: [1], rhs: 1 }] },
      point: [1],
      value: 1e-12,
    },
    {
      name: '小正系数与大 RHS',
      problem: { objective: [1], constraints: [{ coefficients: [1e-12], rhs: 1 }] },
      point: [1e12],
      value: 1e12,
    },
    {
      name: 'mixed-row 小列',
      problem: { objective: [0, 1], constraints: [{ coefficients: [1, 1e-12], rhs: 1 }] },
      point: [0, 1e12],
      value: 1e12,
    },
  ] as const)('正比例归一化 $name，不误报状态或提前停优', ({ problem, point, value }) => {
    const solved = solveLinearProgram(problem)
    expect(solved.point).toEqual(point)
    expect(solved.value).toBe(value)
    expect(feasible(problem, solved.point)).toBe(true)
  })

  it('零系数约束 0*x<=-1e-12 仍严格 INFEASIBLE', () => {
    expectFailure({
      objective: [1], constraints: [{ coefficients: [0], rhs: -1e-12 }],
    }, 'INFEASIBLE')
  })

  it('INFEASIBLE 与 UNBOUNDED 大声失败，不把微小负 RHS 当成可行', () => {
    expectFailure({
      objective: [1, 1], constraints: [{ coefficients: [1, 0], rhs: -1 }],
    }, 'INFEASIBLE')
    expectFailure({
      objective: [1, 1], constraints: [{ coefficients: [1, 0], rhs: -1e-12 }],
    }, 'INFEASIBLE')
    expectFailure({
      objective: [1, 0], constraints: [{ coefficients: [-1, 0], rhs: 0 }],
    }, 'UNBOUNDED')
  })

  it('200 个固定种子小型 LP 与顶点穷举对账', () => {
    let seed = 20240607
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    const integer = (lower: number, upper: number): number =>
      lower + Math.floor(random() * (upper - lower + 1))
    let solvedCount = 0
    let maximumError = 0
    for (let trial = 0; trial < 200; trial++) {
      const variableCount = integer(2, 3)
      const constraintCount = integer(3, 5)
      const problem: LinearProgram = {
        objective: Array.from({ length: variableCount }, () => integer(-10, 10)),
        constraints: [
          ...Array.from({ length: constraintCount }, () => ({
            coefficients: Array.from({ length: variableCount }, () => integer(-10, 10)),
            rhs: integer(0, 10),
          })),
          // x=0 始终可行，显式有限上界保证有界；任何异常都不能再被当作“跳过”。
          ...Array.from({ length: variableCount }, (_, column) => ({
            coefficients: Array.from({ length: variableCount }, (_, i) => i === column ? 1 : 0),
            rhs: 20,
          })),
        ],
      }
      const solved = solveLinearProgram(problem)
      solvedCount++
      expect(feasible(problem, solved.point)).toBe(true)
      const oracle = bruteForceMaximum(problem)
      const error = Math.abs(solved.value - oracle)
      maximumError = Math.max(maximumError, error)
      expect(error).toBeLessThanOrEqual(VALUE_TOLERANCE * Math.max(1, Math.abs(oracle)))
    }
    // 每个实例都显式有界可行，200/200 必须由独立顶点穷举验证，不能由 solver 自己分类后跳过。
    expect(solvedCount).toBe(200)
    console.info(`[linearBound] random LP: 200 total, ${solvedCount} bounded-feasible, max |value-oracle|=${maximumError}`)
  })
})

// error 沿用 GO fixture 的归一化 LP 单位；断言时乘 scaleProduct 转为原变量单位。
const shapes: { name: string, bounds: VariableBounds[], error: number }[] = [
  { name: 'single variable', bounds: [{ lower: 2, upper: 5 }], error: 0 },
  { name: 'positive box', bounds: [{ lower: 1, upper: 2 }, { lower: 3, upper: 4 }], error: 0.0625 },
  { name: 'zero width', bounds: [{ lower: 2, upper: 2 }, { lower: 0, upper: 3 }], error: 0 },
  { name: 'zero crossing', bounds: [{ lower: -1, upper: 2 }, { lower: -3, upper: 1 }], error: 1 },
  { name: 'all negative', bounds: [{ lower: -5, upper: -2 }, { lower: -4, upper: -1 }], error: 0.225 },
  {
    name: 'five mixed signs',
    bounds: [
      { lower: 0, upper: 1 }, { lower: 0, upper: 2 }, { lower: -1, upper: 1 },
      { lower: 1, upper: 1.5 }, { lower: 0, upper: 10 },
    ],
    error: 1,
  },
]

function boxCorners(bounds: readonly VariableBounds[]): number[][] {
  let rows: number[][] = [[]]
  for (const { lower, upper } of bounds) {
    rows = rows.flatMap(prefix => [[...prefix, lower], [...prefix, upper]])
  }
  return rows
}

function actualMonomial(point: readonly number[]): number {
  return point.reduce((value, factor) => value * factor, 1)
}

function expectSafeAtPoints(bounds: readonly VariableBounds[], direction: MonomialBoundDirection): void {
  const bound = monomialAffineBound(bounds, direction)
  const normalizedError = shapes.find(shape => shape.bounds === bounds)?.error ?? Number.NaN
  const scaleProduct = bounds.reduce((product, { lower, upper }) =>
    product * Math.max(Math.abs(lower), Math.abs(upper)), 1)
  expect(bound.error).toBeCloseTo(normalizedError * scaleProduct, 8)
  let seed = 0x51f15e
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 0x100000000
  }
  const randomPoints = Array.from({ length: 32 }, () =>
    bounds.map(({ lower, upper }) => lower + random() * (upper - lower)))
  for (const point of [...boxCorners(bounds), ...randomPoints]) {
    const actual = actualMonomial(point)
    const affine = affineBoundValue(bound, point)
    if (direction === 'upper') expect(affine).toBeGreaterThanOrEqual(actual)
    else expect(affine).toBeLessThanOrEqual(actual)
  }
}

describe('monomialAffineBound', () => {
  it.each(shapes.flatMap(shape => (['upper', 'lower'] as const).map(direction => ({ ...shape, direction }))))(
    '$name / $direction 在顶点与随机点保持安全方向且误差符合 LP',
    ({ bounds, direction }) => expectSafeAtPoints(bounds, direction),
  )

  // GO solveLP.test.ts 的历史循环输入；0.6214999999999999 这个 double 不可改写成 0.6215。
  const reported: VariableBounds[] = [
    { lower: 1.932, upper: 2.4917 },
    { lower: 2.016924, upper: 2.685224 },
    { lower: -689, upper: -537.27 },
    { lower: 0.4582, upper: 0.6214999999999999 },
    { lower: 0, upper: 3 },
  ]

  it.each(['upper', 'lower'] as const)('历史五维退化 box 的 %s 界可行，upper 实测 Bland 兜底', direction => {
    const bound = monomialAffineBound(reported, direction)
    expect(bound.usedBlandRule).toBe(direction === 'upper')
    expect(bound.pivots).toBeGreaterThan(16)
    const scaleProduct = reported.reduce((product, { lower, upper }) =>
      product * Math.max(Math.abs(lower), Math.abs(upper)), 1)
    expect(bound.error).toBeCloseTo(scaleProduct * 0.332591421396, 7)
    for (const point of boxCorners(reported)) {
      const actual = actualMonomial(point)
      const affine = affineBoundValue(bound, point)
      if (direction === 'upper') expect(affine).toBeGreaterThanOrEqual(actual)
      else expect(affine).toBeLessThanOrEqual(actual)
    }
    console.info(`[linearBound] reported ${direction}: Bland=${bound.usedBlandRule}, pivots=${bound.pivots}, error=${bound.error}`)
  })

  it('空积与全零 box 直接返回精确常数界', () => {
    for (const direction of ['upper', 'lower'] as const) {
      expect(affineBoundValue(monomialAffineBound([], direction), [])).toBe(1)
      expect(affineBoundValue(monomialAffineBound([
        { lower: 0, upper: 0 }, { lower: -2, upper: 3 },
      ], direction), [0, 1])).toBe(0)
    }
  })
})
