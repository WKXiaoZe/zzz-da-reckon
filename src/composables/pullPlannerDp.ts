/**
 * 抽卡规划器的精确外层 DP 候选：完整枚举购买组合，按精确 (period, holdings, bank) memo。
 *
 * 内层三房分配、购买阶梯、首 UP 窗口与版本收入全部复用 pullPlanner 单源；本模块不复制引擎口径。
 * 主目标 = 累计总分降序，次目标 = 同分累计实际花费升序。任何 maxStates/maxNodes 耗尽都显式报错，
 * 不退回 beam、量化银行或截断购买深度，因此成功结果的 lowerBound / upperBound 都是精确 OPT。
 * 精确性相对注入 oracle 实际返回的候选域；MATE_TOP 等候选截断前的全角色组合不在此证书内。
 *
 * @zc-candidate algo-exact-dp-2026-12-03
 */
import { isBatchAborted } from '@/composables/batchTask'
import { makePlannerBounds } from '@/composables/pullPlannerBounds'
import {
  nextPurchase,
  pickPeriodAssignment,
  versionFilmGrants,
  type PlannedPurchase,
  type PlannerCard,
  type PlannerOptions,
  type PlannerResult,
  type PlannerStep,
  type TeamOracle,
} from '@/composables/pullPlanner'

export interface PlannerDpOptions extends PlannerOptions {
  /** 可容纳的唯一 (period, holdings, bank) 状态上限（含终态）；缺省不设上限。 */
  maxStates?: number
  /** 全部状态累计可生成的购买动作上限；在组合展开时同步计费，防根期先爆内存。 */
  maxNodes?: number
}

export interface PlannerDpStats {
  /** 开始求解的唯一状态数（含终态；成功时等于 memo 条目数）。 */
  states: number
  /** 已求解 memo 的复用次数。 */
  memoHits: number
  /** 实际展开的购买动作数（每个唯一状态的每个可行组合计一次）。 */
  nodes: number
  /** 注入 oracle.candidates 的实际调用次数。 */
  oracleCalls: number
  /** pickPeriodAssignment 的实际求值次数。 */
  assignmentEvaluations: number
  /** 同 (period, holdings) 奖励缓存命中次数；银行不影响单期奖励。 */
  assignmentCacheHits: number
}

export type PlannerDpErrorCode = 'budgetExhausted' | 'aborted'

/** 精确求解未完成的显式失败；调用方不得把部分搜索当成近似最优解。 */
export class PlannerDpError extends Error {
  readonly code: PlannerDpErrorCode
  readonly budgetExhausted: boolean
  readonly stats: PlannerDpStats

  constructor(code: PlannerDpErrorCode, message: string, stats: PlannerDpStats) {
    super(message)
    this.name = 'PlannerDpError'
    this.code = code
    this.budgetExhausted = code === 'budgetExhausted'
    this.stats = { ...stats }
  }
}

export interface PlannerDpRootOption {
  /** 根期执行的组合；同卡连续升档按档位升序，卡下标非递减。 */
  purchases: PlannedPurchase[]
  /** 根期组合本身的实际成本。 */
  cost: number
  /** Q(root, action)：根期奖励 + 后续精确最优值。 */
  q: number
  /** 该根动作及其最优后续轨迹的累计实际花费。 */
  spent: number
  /** Q(action) − Q(save)，save 也在后续重新优化。 */
  deltaBuyNow: number
  /** deltaBuyNow / cost × 10000；save 的零分母为 null。 */
  valuePer10kFilm: number | null
  /** 执行该根动作后沿精确最优后续得到的完整可行计划。 */
  steps: PlannerStep[]
}

export interface PlannerDpResult extends PlannerResult {
  status: 'optimal'
  lowerBound: number
  upperBound: number
  gap: 0
  budgetExhausted: false
  searchInconsistent: false
  /** 根期所有可行购买组合（含 save），按 Q 降序、同 Q 总花费升序。 */
  rootOptions: PlannerDpRootOption[]
  /** 根期不买、后续仍精确重优化的动作；零期计划时是合成的空轨迹。 */
  save: PlannerDpRootOption
  dpStats: PlannerDpStats
}

interface PurchaseAction {
  tiers: number[]
  bankAfter: number
  cost: number
  purchases: PlannedPurchase[]
}

interface StateValue {
  score: number
  spent: number
  steps: PlannerStep[]
}

interface EvaluatedAction extends StateValue {
  action: PurchaseAction
}

interface SolvedState extends StateValue {
  /** 仅根状态保留，避免在每个 memo 条目里存整棵动作表。 */
  evaluatedActions?: EvaluatedAction[]
}

function tiersKey(tiers: readonly number[]): string {
  return tiers.join(',')
}

function holdingsOf(cards: readonly PlannerCard[], tiers: readonly number[]): Record<string, number> {
  const holdings: Record<string, number> = {}
  for (let i = 0; i < cards.length; i++) {
    if (tiers[i] > 0) holdings[cards[i].agentId] = tiers[i]
  }
  return holdings
}

function better(a: StateValue, b: StateValue | null): boolean {
  return b === null || a.score > b.score || (a.score === b.score && a.spent < b.spent)
}

function purchaseSignature(purchases: readonly PlannedPurchase[]): string {
  return purchases.map(p => p.agentId + ':' + p.tier).join('|')
}

/**
 * 枚举一期全部可行购买组合。rec(i, …) 的下一层仍从 i 开始，所以同卡可连升；
 * 卡下标永不回退，因此 A→B 与 B→A 不会作为两种排列重复出现。没有 beam 的深度 3 上限。
 */
function purchaseActions(
  cards: readonly PlannerCard[],
  initialTiers: readonly number[],
  bankBefore: number,
  date: string,
  onGenerated: () => void,
): PurchaseAction[] {
  const out: PurchaseAction[] = []
  const rec = (
    start: number,
    tiers: number[],
    bank: number,
    cost: number,
    purchases: PlannedPurchase[],
  ): void => {
    onGenerated()
    out.push({ tiers, bankAfter: bank, cost, purchases })
    for (let i = start; i < cards.length; i++) {
      const np = nextPurchase(cards[i], tiers[i], date)
      if (!np || np.cost > bank) continue
      const nextTiers = [...tiers]
      nextTiers[i] = np.tier
      rec(i, nextTiers, bank - np.cost, cost + np.cost, [
        ...purchases,
        { agentId: cards[i].agentId, tier: np.tier, cost: np.cost },
      ])
    }
  }
  rec(0, [...initialTiers], bankBefore, 0, [])
  return out
}

/**
 * 精确求解 PlannerOptions。beamWidth 不参与搜索；maxStates 只负责显式失败，绝不改变答案。
 * 返回类型是 PlannerResult 超集，可直接作为需要同强度精确反事实的 refine 候选。
 */
export function planPullStrategyDp(opts: PlannerDpOptions): PlannerDpResult {
  const maxStates = opts.maxStates ?? Number.POSITIVE_INFINITY
  const maxNodes = opts.maxNodes ?? Number.POSITIVE_INFINITY
  if (maxStates !== Number.POSITIVE_INFINITY && (!Number.isSafeInteger(maxStates) || maxStates < 0)) {
    throw new RangeError('planPullStrategyDp: maxStates 必须是非负安全整数或 Infinity')
  }
  if (maxNodes !== Number.POSITIVE_INFINITY && (!Number.isSafeInteger(maxNodes) || maxNodes < 0)) {
    throw new RangeError('planPullStrategyDp: maxNodes 必须是非负安全整数或 Infinity')
  }

  const periods = opts.periods.filter(p => p.date >= opts.startDate)
  const grants = versionFilmGrants(periods, opts.versionStartDates, opts.filmPerVersion, opts.startDate)
  const initialTiers = opts.cards.map(c => c.initialTier ?? 0)
  const memo = new Map<string, SolvedState>()
  const assignmentCache = new Map<string, ReturnType<typeof pickPeriodAssignment>>()
  const stats: PlannerDpStats = {
    states: 0,
    memoHits: 0,
    nodes: 0,
    oracleCalls: 0,
    assignmentEvaluations: 0,
    assignmentCacheHits: 0,
  }
  const oracle: TeamOracle = {
    candidates: (bossRoom, holdings) => {
      stats.oracleCalls++
      return opts.oracle.candidates(bossRoom, holdings)
    },
  }

  const failIfAborted = (): void => {
    if (isBatchAborted(opts.control)) {
      throw new PlannerDpError('aborted', 'planPullStrategyDp: aborted', stats)
    }
  }

  const assignmentFor = (periodIndex: number, tiers: readonly number[]) => {
    const key = periodIndex + '|' + tiersKey(tiers)
    const cached = assignmentCache.get(key)
    if (cached) {
      stats.assignmentCacheHits++
      return cached
    }
    const period = periods[periodIndex]
    // 每次实算前恢复当前期上下文：子期递归返回后，不能沿用子期的 oracle 上下文。
    opts.onPeriod?.(period)
    const assignment = pickPeriodAssignment(oracle, period, holdingsOf(opts.cards, tiers))
    stats.assignmentEvaluations++
    assignmentCache.set(key, assignment)
    return assignment
  }

  const solve = (periodIndex: number, tiers: number[], bank: number, keepActions = false): SolvedState => {
    failIfAborted()
    const key = periodIndex + '|' + tiersKey(tiers) + '|' + bank
    const cached = memo.get(key)
    if (cached) {
      stats.memoHits++
      return cached
    }
    if (stats.states >= maxStates) {
      throw new PlannerDpError(
        'budgetExhausted',
        'planPullStrategyDp: budgetExhausted (maxStates=' + maxStates + ')',
        stats,
      )
    }
    stats.states++

    if (periodIndex === periods.length) {
      const terminal: SolvedState = { score: 0, spent: 0, steps: [] }
      memo.set(key, terminal)
      return terminal
    }

    const period = periods[periodIndex]
    const bankBefore = bank + grants[periodIndex]
    const actions = purchaseActions(opts.cards, tiers, bankBefore, period.date, () => {
      failIfAborted()
      if (stats.nodes >= maxNodes) {
        throw new PlannerDpError(
          'budgetExhausted',
          'planPullStrategyDp: budgetExhausted (maxNodes=' + maxNodes + ')',
          stats,
        )
      }
      stats.nodes++
    })
    const evaluatedActions: EvaluatedAction[] | undefined = keepActions ? [] : undefined
    let best: SolvedState | null = null

    for (let actionIndex = 0; actionIndex < actions.length; actionIndex++) {
      failIfAborted()
      const action = actions[actionIndex]
      const assignment = assignmentFor(periodIndex, action.tiers)
      const child = solve(periodIndex + 1, action.tiers, action.bankAfter)
      const step: PlannerStep = {
        periodId: period.id,
        periodLabel: period.label,
        date: period.date,
        purchases: action.purchases,
        bankBefore,
        bankAfter: action.bankAfter,
        assignment,
      }
      const value: EvaluatedAction = {
        action,
        score: assignment.totalScore + child.score,
        spent: action.cost + child.spent,
        steps: [step, ...child.steps],
      }
      evaluatedActions?.push(value)
      if (better(value, best)) best = value
      if (periodIndex === 0) {
        opts.onProgress?.({
          pct: (actionIndex + 1) / actions.length,
          text: '精确 DP 根动作 ' + (actionIndex + 1) + '/' + actions.length,
        })
      }
    }

    // purchaseActions 必含 save，因此非终态一定有可行值。
    const solved: SolvedState = {
      score: best!.score,
      spent: best!.spent,
      steps: best!.steps,
      ...(evaluatedActions ? { evaluatedActions } : {}),
    }
    memo.set(key, solved)
    return solved
  }

  const root = solve(0, initialTiers, opts.initialBank, true)
  const rawActions = root.evaluatedActions ?? []
  const rawSave = rawActions.find(value => value.action.purchases.length === 0)
  const saveQ = rawSave?.score ?? 0
  const rootOptions: PlannerDpRootOption[] = rawActions.map(value => ({
    purchases: value.action.purchases,
    cost: value.action.cost,
    q: value.score,
    spent: value.spent,
    deltaBuyNow: value.score - saveQ,
    valuePer10kFilm: value.action.cost > 0 ? (value.score - saveQ) / value.action.cost * 10000 : null,
    steps: value.steps,
  }))
  rootOptions.sort((a, b) =>
    b.q - a.q
    || a.spent - b.spent
    || purchaseSignature(a.purchases).localeCompare(purchaseSignature(b.purchases)),
  )

  const save: PlannerDpRootOption = rootOptions.find(option => option.purchases.length === 0) ?? {
    purchases: [],
    cost: 0,
    q: 0,
    spent: 0,
    deltaBuyNow: 0,
    valuePer10kFilm: null,
    steps: [],
  }
  const finalHoldings = holdingsOf(opts.cards, initialTiers)
  for (const step of root.steps) {
    for (const purchase of step.purchases) finalHoldings[purchase.agentId] = purchase.tier
  }
  if (periods.length === 0) opts.onProgress?.({ pct: 1, text: '精确 DP：0 期' })

  return {
    status: 'optimal',
    steps: root.steps,
    totalScore: root.score,
    holdings: finalHoldings,
    finalBank: root.steps[root.steps.length - 1]?.bankAfter ?? opts.initialBank,
    totalSpent: root.spent,
    stats: { beamStates: stats.states, oracleCalls: stats.oracleCalls },
    bounds: makePlannerBounds(root.score, root.score),
    lowerBound: root.score,
    upperBound: root.score,
    gap: 0,
    budgetExhausted: false,
    searchInconsistent: false,
    rootOptions,
    save,
    dpStats: { ...stats },
  }
}
