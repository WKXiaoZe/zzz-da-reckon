import type { InnerExit } from '@/types/resource'

/** 内层收敛出口的纯展示映射：整数环不是已收敛，只有 maxIter 才归因于迭代上限。 */
export function innerConvergenceText(converged: boolean, innerExit: InnerExit | undefined): string {
  if (converged) return '已收敛'
  if (innerExit === 'integerCycle') return '整数环（已选不透支停点）'
  if (innerExit === 'maxIter') return '未收敛（已达最大迭代次数）'
  return '未收敛'
}
