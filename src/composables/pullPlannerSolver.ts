/**
 * 抽卡规划的生产求解编排：同一个配置贯穿 base、可选 LNS 与后续反事实。
 *
 * 默认 beam；显式 solver=dp 才运行精确外层 DP。DP 与 LNS 互斥，配置错误在 oracle 求值前抛出。
 * DP 只服务受控小实例：生产默认状态/节点预算有限，耗尽由 PlannerDpError 显式失败，绝不回退 beam。
 */
import type { BatchProgress } from '@/composables/batchTask'
import {
  computeCardValuesVcg,
  planPullStrategy,
  type CardValueVcg,
  type PlannerOptions,
  type PlannerResult,
} from '@/composables/pullPlanner'
import { planPullStrategyDp } from '@/composables/pullPlannerDp'
import { improveWithLns, type LnsStats } from '@/composables/pullPlannerLns'
import { makePlannerBounds } from '@/composables/pullPlannerBounds'
import {
  enumeratePlannerUpperBound,
  type PlannerUpperBound,
} from '@/composables/pullPlannerUpperBound'

export type PlannerSolverKind = 'beam' | 'dp'

export interface PlannerSolverOptions {
  /** 缺省 beam，保持既有页面与 Worker 行为。 */
  solver?: PlannerSolverKind
  /** 仅 beam 可做 DC-LNS 精修；solver=dp + withLns 明确拒绝。 */
  withLns?: boolean
  /** 禁购留一反事实；base 与每次重规划递归复用本接口的同一 solver/预算。 */
  withVcg?: boolean
  /** beam/LNS 请求全持有档紧 UB；预算不足仍返回带 score-cap 证书的合法宽 UB。DP 自身已是点区间。 */
  upperBound?: { maxOracleCalls: number }
  /** 精确 DP 的唯一状态硬上限；缺省 20000，耗尽显式报错。 */
  maxStates?: number
  /** 精确 DP 的购买动作展开硬上限；缺省 250000，耗尽显式报错。 */
  maxNodes?: number
}

export const PLANNER_DP_DEFAULT_MAX_STATES = 20_000
export const PLANNER_DP_DEFAULT_MAX_NODES = 250_000

export interface PlannerSolveResult {
  plan: PlannerResult
  basePlan: PlannerResult
  values: CardValueVcg[]
  lns?: LnsStats
  /** base 求解的松弛证书；每个 LOO 反事实也用同一配置重算并挂到其 bounds。 */
  upperBound?: PlannerUpperBound
}

export interface PlannerSolveProgress {
  base?: (progress: BatchProgress) => void
  lns?: (progress: BatchProgress) => void
  vcg?: () => void
}

export function assertPlannerSolverOptions(options: PlannerSolverOptions): void {
  const solver = options.solver ?? 'beam'
  if (solver !== 'beam' && solver !== 'dp') {
    throw new RangeError('未知抽卡规划 solver：' + String(solver))
  }
  if (solver === 'dp' && options.withLns) {
    throw new RangeError('solver=dp 与 withLns 互斥：精确 DP 不与 LNS 组合，也不静默降级')
  }
  if (solver === 'beam' && (options.maxStates !== undefined || options.maxNodes !== undefined)) {
    throw new RangeError('maxStates/maxNodes 仅用于 solver=dp；beam 不读取这两个预算')
  }
}

export function solvePullPlanner(
  opts: PlannerOptions,
  options: PlannerSolverOptions = {},
  progress: PlannerSolveProgress = {},
): PlannerSolveResult {
  assertPlannerSolverOptions(options)
  const solver = options.solver ?? 'beam'
  const baseOpts: PlannerOptions = { ...opts, onProgress: progress.base ?? opts.onProgress }
  let basePlan: PlannerResult
  if (solver === 'dp') {
    basePlan = planPullStrategyDp({
      ...baseOpts,
      maxStates: options.maxStates ?? PLANNER_DP_DEFAULT_MAX_STATES,
      maxNodes: options.maxNodes ?? PLANNER_DP_DEFAULT_MAX_NODES,
    })
  } else {
    basePlan = planPullStrategy(baseOpts)
  }

  let plan = basePlan
  let lns: LnsStats | undefined
  if (solver === 'beam' && options.withLns) {
    const refined = improveWithLns(baseOpts, basePlan, {
      control: opts.control,
      onProgress: progress.lns,
    })
    plan = refined.plan
    lns = refined.stats
  }
  let upperBound: PlannerUpperBound | undefined
  if (solver === 'beam' && options.upperBound) {
    upperBound = enumeratePlannerUpperBound(baseOpts, options.upperBound)
    const incumbent = basePlan
    basePlan = { ...basePlan, bounds: makePlannerBounds(basePlan.totalScore, upperBound.upperBound) }
    plan = plan === incumbent
      ? basePlan
      : { ...plan, bounds: makePlannerBounds(plan.totalScore, upperBound.upperBound) }
  }

  if (options.withVcg) progress.vcg?.()
  const values = options.withVcg
    ? computeCardValuesVcg(opts, plan, restricted => solvePullPlanner(
        restricted,
        { ...options, withVcg: false },
      ).plan)
    : []
  return {
    plan, basePlan, values,
    // 保留旧 runPullPlanner 的 lns:undefined 结果形状；新增 upperBound 仅在显式请求时出现。
    lns,
    ...(upperBound ? { upperBound } : {}),
  }
}
