/*
 * @zc-candidate core-linear-bound-20261206
 * Simplex pivoting and the monomial LP construction are adapted from
 * Genshin Optimizer's GOSolver/BNBSplitWorker (solveLP.ts, solveLPBland.ts,
 * linearUB.ts), without importing any game expression nodes or game data.
 * https://github.com/frzyc/genshin-optimizer/tree/39eccbe92791c5ca4f43d52dbfc91c93378f6bd0/libs/gi/solver/src/GOSolver/BNBSplitWorker
 *
 * MIT License
 * Copyright (c) 2020-present, frzyc
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

export interface LinearConstraint {
  /** coefficients · x <= rhs */
  coefficients: readonly number[]
  rhs: number
}

export interface LinearProgram {
  /** Maximize objective · x. All variables implicitly have x >= 0. */
  objective: readonly number[]
  constraints: readonly LinearConstraint[]
}

export interface LinearSolverStats {
  pivots: number
  usedBlandRule: boolean
}

export interface LinearProgramSolution extends LinearSolverStats {
  point: number[]
  value: number
}

export type LinearProgramFailure = 'INFEASIBLE' | 'UNBOUNDED' | 'NUMERICAL_FAILURE'

/** Non-optimal and numerically unreliable results are never returned as solutions. */
export class LinearProgramError extends Error {
  constructor(readonly status: LinearProgramFailure) {
    super(status)
    this.name = 'LinearProgramError'
  }
}

export interface VariableBounds {
  lower: number
  upper: number
}

export type MonomialBoundDirection = 'upper' | 'lower'

export interface MonomialAffineBound extends LinearSolverStats {
  /** Evaluate with affineBoundValue; constant already includes outward rounding. */
  weights: number[]
  constant: number
  direction: MonomialBoundDirection
  /** LP minimax approximation error in original units, before outward rounding. */
  error: number
}

/*
 * This is a pivot/optimality comparison guard, not a relaxation added to any RHS.
 * The GO solver uses the same magnitude for its normalized, O(1)-scale monomial LPs.
 * Negative incoming RHS entries are always handled by phase 1, regardless of size.
 */
const ZERO = 1e-8
const MAX_DEGENERATE_PIVOTS = 16
const MAX_PIVOTS = 100_000

type Pivot = { row: number, column: number }

interface InternalSolution extends LinearSolverStats {
  point: number[]
}

function dot(left: readonly number[], right: readonly number[]): number {
  let value = 0
  for (let i = 0; i < left.length; i++) value += left[i]! * right[i]!
  return value
}

function pivotInPlace(tableau: number[][], { row, column }: Pivot): void {
  const pivot = tableau[row]![column]!
  if (!Number.isFinite(pivot) || Math.abs(pivot) <= ZERO) {
    throw new LinearProgramError('NUMERICAL_FAILURE')
  }
  for (let i = 0; i < tableau.length; i++) {
    if (i === row) continue
    for (let j = 0; j < tableau[0]!.length; j++) {
      if (j === column) continue
      tableau[i]![j] = tableau[i]![j]! - tableau[row]![j]! * tableau[i]![column]! / pivot
    }
  }
  for (let i = 0; i < tableau.length; i++) {
    if (i !== row) tableau[i]![column] = -tableau[i]![column]! / pivot
  }
  for (let j = 0; j < tableau[0]!.length; j++) {
    if (j !== column) tableau[row]![j] = tableau[row]![j]! / pivot
  }
  tableau[row]![column] = 1 / pivot
}

function tableauFor(objective: readonly number[], constraints: readonly (readonly number[])[]): number[][] {
  const tableau = Array.from(
    { length: constraints.length + 1 },
    () => Array<number>(objective.length + 1).fill(0),
  )
  constraints.forEach((row, i) => row.forEach((value, j) => { tableau[i]![j] = value }))
  objective.forEach((value, j) => { tableau[constraints.length]![j] = value })
  return tableau
}

function assertPivotBudget(pivots: number): void {
  if (pivots > MAX_PIVOTS) throw new LinearProgramError('NUMERICAL_FAILURE')
}

/** Ferguson case-2 pivots: restore feasibility when one or more RHS entries are negative. */
function findPhaseOnePivot(tableau: number[][]): Pivot {
  const rowCount = tableau.length - 1
  const rhs = tableau[0]!.length - 1
  for (let row = 0; row < rowCount; row++) {
    if (tableau[row]![rhs]! >= 0) continue
    let best: Pivot | undefined
    let ratio = Number.POSITIVE_INFINITY
    for (let column = 0; column < rhs; column++) {
      if (tableau[row]![column]! >= -ZERO) continue
      const candidate = tableau[row]![rhs]! / tableau[row]![column]!
      if (candidate < ratio) {
        ratio = candidate
        best = { row, column }
      }
    }
    if (!best) throw new LinearProgramError('INFEASIBLE')
    return best
  }
  throw new LinearProgramError('NUMERICAL_FAILURE')
}

/** Ferguson case-1 ratio rule; repeated degenerate pivots trigger the Bland fallback. */
function findRatioPivot(tableau: number[][]): Pivot {
  const objectiveRow = tableau.length - 1
  const rhs = tableau[0]!.length - 1
  let best: Pivot | undefined
  let ratio = Number.POSITIVE_INFINITY
  for (let column = 0; column < rhs; column++) {
    if (tableau[objectiveRow]![column]! >= -ZERO) continue
    for (let row = 0; row < objectiveRow; row++) {
      if (tableau[row]![column]! <= ZERO) continue
      const candidate = tableau[row]![rhs]! / tableau[row]![column]!
      if (candidate < ratio) {
        ratio = candidate
        best = { row, column }
      }
    }
    if (!best) throw new LinearProgramError('UNBOUNDED')
  }
  if (!best) throw new LinearProgramError('NUMERICAL_FAILURE')
  return best
}

function backtrack(tableau: readonly (readonly number[])[], history: readonly Pivot[], target: number): number {
  let variable = target
  let onLeft = false
  for (const { row, column } of history) {
    if (!onLeft && column === variable) {
      variable = row
      onLeft = true
    } else if (onLeft && row === variable) {
      variable = column
      onLeft = false
    }
  }
  return onLeft ? tableau[variable]![tableau[0]!.length - 1]! : 0
}

function solveMinimizingBland(objective: readonly number[], constraints: readonly (readonly number[])[]): InternalSolution {
  const variableCount = objective.length
  const constraintCount = constraints.length
  const tableau = tableauFor(objective, constraints)
  const columnVariable = Array.from({ length: variableCount }, (_, i) => i)
  const rowVariable = Array.from({ length: constraintCount }, (_, i) => variableCount + i)
  const rhs = variableCount
  let pivots = 0

  const pivot = (row: number, column: number): void => {
    pivotInPlace(tableau, { row, column })
    const swap = rowVariable[row]!
    rowVariable[row] = columnVariable[column]!
    columnVariable[column] = swap
    assertPivotBudget(++pivots)
  }

  // Phase 1. Bland's smallest-subscript entering rule also applies while recovering feasibility.
  for (;;) {
    let row = -1
    for (let i = 0; i < constraintCount; i++) {
      if (tableau[i]![rhs]! < 0) { row = i; break }
    }
    if (row < 0) break
    let entering = -1
    for (let column = 0; column < variableCount; column++) {
      if (tableau[row]![column]! < -ZERO
        && (entering < 0 || columnVariable[column]! < columnVariable[entering]!)) entering = column
    }
    if (entering < 0) throw new LinearProgramError('INFEASIBLE')
    pivot(row, entering)
  }

  // Phase 2. Both entering and ratio-tie leaving choices use the smallest variable subscript.
  for (;;) {
    let entering = -1
    for (let column = 0; column < variableCount; column++) {
      if (tableau[constraintCount]![column]! < -ZERO
        && (entering < 0 || columnVariable[column]! < columnVariable[entering]!)) entering = column
    }
    if (entering < 0) break
    let leaving = -1
    let ratio = Number.POSITIVE_INFINITY
    for (let row = 0; row < constraintCount; row++) {
      if (tableau[row]![entering]! <= ZERO) continue
      const candidate = tableau[row]![rhs]! / tableau[row]![entering]!
      if (candidate < ratio - ZERO) {
        ratio = candidate
        leaving = row
      } else if (candidate < ratio + ZERO && leaving >= 0
        && rowVariable[row]! < rowVariable[leaving]!) leaving = row
    }
    if (leaving < 0) throw new LinearProgramError('UNBOUNDED')
    pivot(leaving, entering)
  }

  const point = Array<number>(variableCount).fill(0)
  rowVariable.forEach((variable, row) => {
    if (variable < variableCount) point[variable] = tableau[row]![rhs]!
  })
  return { point, pivots, usedBlandRule: true }
}

function solveMinimizing(objective: readonly number[], constraints: readonly (readonly number[])[]): InternalSolution {
  const tableau = tableauFor(objective, constraints)
  const history: Pivot[] = []
  const rhs = objective.length
  const objectiveRow = constraints.length
  let degenerate = 0

  const pivot = (selected: Pivot): void => {
    pivotInPlace(tableau, selected)
    history.push(selected)
    assertPivotBudget(history.length)
  }

  while (tableau.some((row, i) => i < objectiveRow && row[rhs]! < 0)) {
    pivot(findPhaseOnePivot(tableau))
  }
  while (tableau[objectiveRow]!.some((value, j) => j < rhs && value < -ZERO)) {
    const selected = findRatioPivot(tableau)
    if (Math.abs(tableau[selected.row]![rhs]!) <= ZERO) {
      if (++degenerate > MAX_DEGENERATE_PIVOTS) {
        const fallback = solveMinimizingBland(objective, constraints)
        return { ...fallback, pivots: history.length + fallback.pivots }
      }
    } else degenerate = 0
    pivot(selected)
  }
  return {
    point: objective.map((_, i) => backtrack(tableau, history, i)),
    pivots: history.length,
    usedBlandRule: false,
  }
}

function assertLinearProgram(problem: LinearProgram): void {
  if (problem.objective.length === 0 || problem.objective.some(value => !Number.isFinite(value))) {
    throw new RangeError('objective 必须是非空有限数组')
  }
  for (const constraint of problem.constraints) {
    if (constraint.coefficients.length !== problem.objective.length
      || constraint.coefficients.some(value => !Number.isFinite(value))
      || !Number.isFinite(constraint.rhs)) {
      throw new RangeError('每条 constraint 必须与 objective 等长且全部为有限数')
    }
  }
}

function normalizationDivisor(coefficients: readonly number[]): number {
  const maxAbs = coefficients.reduce((maximum, value) => Math.max(maximum, Math.abs(value)), 0)
  // Divide a small row/objective by its own positive coefficient scale. The RHS is divided
  // by precisely the same value; no epsilon is added and zero-coefficient rows stay untouched.
  return maxAbs > 0 && maxAbs < ZERO ? maxAbs : 1
}

/** Solve max c·x subject to A·x <= b and x >= 0 by two-phase simplex. */
export function solveLinearProgram(problem: LinearProgram): LinearProgramSolution {
  assertLinearProgram(problem)
  const rowNormalized = problem.constraints.map(({ coefficients, rhs }) => {
    const divisor = normalizationDivisor(coefficients)
    return [...coefficients.map(value => value / divisor), rhs / divisor]
  })
  // Row scaling alone misses x + 1e-12*y <= 1: the small y column is still treated as zero.
  // Use x_j = z_j / divisor_j for small columns, hence A'_ij = A_ij / divisor_j and
  // c'_j = c_j / divisor_j. Every divisor is positive, so the feasible set and maximizer
  // are preserved; recover x_j = z_j / divisor_j after solving. Normal-scale LPs are unchanged.
  const variableDivisors = problem.objective.map((_, column) => {
    const maxAbs = rowNormalized.reduce((maximum, row) => Math.max(maximum, Math.abs(row[column]!)), 0)
    return maxAbs > 0 && maxAbs < ZERO ? maxAbs : 1
  })
  const constraints = rowNormalized.map(row => [
    ...row.slice(0, -1).map((value, column) => value / variableDivisors[column]!),
    row[row.length - 1]!,
  ])
  const scaledObjective = problem.objective.map((value, column) => value / variableDivisors[column]!)
  const objectiveDivisor = normalizationDivisor(scaledObjective)
  const objective = scaledObjective.map(value => value / objectiveDivisor)
  if (objective.some(value => !Number.isFinite(value))
    || constraints.some(row => row.some(value => !Number.isFinite(value)))) {
    throw new LinearProgramError('NUMERICAL_FAILURE')
  }
  // The adapted Ferguson tableau minimizes; negating c exposes a maximization-only interface.
  const solved = solveMinimizing(objective.map(value => -value), constraints)
  const point = solved.point.map((value, column) => value / variableDivisors[column]!)
  const value = dot(problem.objective, point)
  if (point.some(value => !Number.isFinite(value)) || !Number.isFinite(value)) {
    throw new LinearProgramError('NUMERICAL_FAILURE')
  }

  // This is an a-posteriori arithmetic check only; no input constraint is widened during solving.
  point.forEach(value => {
    const scale = Math.max(1, Math.abs(value))
    if (value < -ZERO * scale) throw new LinearProgramError('NUMERICAL_FAILURE')
  })
  problem.constraints.forEach(({ coefficients, rhs }) => {
    const activity = dot(coefficients, point)
    const scale = Math.max(1, Math.abs(rhs), Math.abs(activity))
    if (activity > rhs + ZERO * scale) throw new LinearProgramError('NUMERICAL_FAILURE')
  })
  return { ...solved, point, value }
}

function corners(bounds: readonly VariableBounds[]): number[][] {
  let rows: number[][] = [[]]
  for (const bound of bounds) {
    rows = rows.flatMap(prefix => [
      [...prefix, bound.lower],
      [...prefix, bound.upper],
    ])
  }
  return rows
}

function product(point: readonly number[]): number {
  return point.reduce((value, factor) => value * factor, 1)
}

/** Evaluate an affine bound without adding error again. */
export function affineBoundValue(bound: Pick<MonomialAffineBound, 'weights' | 'constant'>, point: readonly number[]): number {
  if (point.length !== bound.weights.length) throw new RangeError('point 与 weights 必须等长')
  return dot(bound.weights, point) + bound.constant
}

function outwardConstant(value: number, direction: MonomialBoundDirection): number {
  // One explicit ULP outward after the scale-based roundoff allowance.
  if (!Number.isFinite(value) || value === 0) return value
  const buffer = new ArrayBuffer(8)
  const view = new DataView(buffer)
  view.setFloat64(0, value)
  let bits = view.getBigUint64(0)
  if ((value > 0) === (direction === 'upper')) bits++
  else bits--
  view.setBigUint64(0, bits)
  return view.getFloat64(0)
}

/**
 * Bound x₀·x₁·… on a closed variable box by one affine function.
 *
 * Constraints are imposed at every box vertex: since monomial minus affine is
 * multiaffine, its extrema over the box occur at vertices. The LP minimizes the
 * largest vertex approximation error in normalized coordinates. A final corner
 * audit moves only the intercept outward for floating-point roundoff; it never
 * widens an LP constraint to make an infeasible result feasible. Construction
 * enumerates 2^n vertices and is intended for small monomials.
 */
export function monomialAffineBound(
  bounds: readonly VariableBounds[],
  direction: MonomialBoundDirection,
): MonomialAffineBound {
  if (direction !== 'upper' && direction !== 'lower') throw new RangeError('未知单项式界方向')
  if (bounds.some(({ lower, upper }) => !Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper)) {
    throw new RangeError('单项式 box 必须有限且 lower <= upper')
  }
  const emptyStats = { pivots: 0, usedBlandRule: false }
  if (bounds.length === 0) {
    return { weights: [], constant: 1, direction, error: 0, ...emptyStats }
  }

  const scales = bounds.map(({ lower, upper }) => Math.max(Math.abs(lower), Math.abs(upper)))
  if (scales.some(scale => scale === 0)) {
    return { weights: bounds.map(() => 0), constant: 0, direction, error: 0, ...emptyStats }
  }
  const scaleProduct = scales.reduce((value, scale) => value * scale, 1)
  if (!Number.isFinite(scaleProduct) || scaleProduct === 0) {
    throw new RangeError('单项式 box 缩放乘积超出有限非零范围')
  }
  const normalized = bounds.map(({ lower, upper }, i) => ({
    lower: lower / scales[i]!,
    upper: upper / scales[i]!,
  }))
  const n = bounds.length
  const constraints: LinearConstraint[] = corners(normalized).flatMap(coords => {
    const prod = product(coords)
    const sum = coords.reduce((a, b) => a + b, 0)
    const rows = direction === 'upper'
      ? [
          [...coords, -1, 0, sum - prod - n],
          [...coords.map(value => -value), 1, -1, n + prod - sum],
        ]
      : [
          [...coords.map(value => -value), -1, 0, prod - sum - n],
          [...coords, 1, -1, n + sum - prod],
        ]
    return rows.map(row => ({ coefficients: row.slice(0, -1), rhs: row[row.length - 1]! }))
  })
  const solved = solveLinearProgram({
    objective: [...bounds.map(() => 0), 0, -1],
    constraints,
  })
  const weights = solved.point.slice(0, n).map((weight, i) =>
    (1 - weight) * scaleProduct / scales[i]!)
  let constant = scaleProduct * (direction === 'upper'
    ? solved.point[n]! - n
    : n - solved.point[n]!)
  const error = Math.max(0, scaleProduct * solved.point[n + 1]!)
  const bound = { weights, constant, direction }
  if (weights.some(value => !Number.isFinite(value)) || !Number.isFinite(constant) || !Number.isFinite(error)) {
    throw new LinearProgramError('NUMERICAL_FAILURE')
  }

  // Compute the largest signed corner violation and a conservative IEEE-754 arithmetic allowance.
  let violation = Number.NEGATIVE_INFINITY
  let rounding = 0
  for (const corner of corners(bounds)) {
    const actual = product(corner)
    const affine = affineBoundValue(bound, corner)
    violation = Math.max(violation, direction === 'upper' ? actual - affine : affine - actual)
    const magnitude = 1 + Math.abs(actual) + Math.abs(affine)
      + weights.reduce((sum, weight, i) => sum + Math.abs(weight * corner[i]!), 0)
    rounding = Math.max(rounding, 32 * Number.EPSILON * magnitude)
  }
  const adjustment = Math.max(0, violation) + rounding
  constant = outwardConstant(constant + (direction === 'upper' ? adjustment : -adjustment), direction)
  return { weights, constant, direction, error, pivots: solved.pivots, usedBlandRule: solved.usedBlandRule }
}
