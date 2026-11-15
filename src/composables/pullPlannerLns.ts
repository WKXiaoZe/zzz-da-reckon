/**
 * Dependency-Curated Large Neighbourhood Search（DC-LNS）——抽卡规划器的**外层决策精修层**。
 *
 * 论文：F. Knutar Lewander, P. Flener, J. Pearson,「Dependency-Curated Large Neighbourhood Search」,
 * CP 2025, LIPIcs vol. 340, 20:1–20:17, doi 10.4230/LIPIcs.CP.2025.20。方案：用约束关系算出一个**低基数变量集 D**，
 * 任何选择启发式的 freeze set 都必须是 D 的子集，只重解 D 之外的部分（repair），逐轮改善 incumbent。
 *
 * 为什么本仓需要它：`planPullStrategy` 的外层是 beam search（默认宽度 2），**近似只发生在外层**——
 * 内层 3-Boss 不重叠组队已是精确解（`pickPeriodAssignment` 分支定界）。窄 beam 会把「本期先买谁」这类
 * 跨期决策整枝剪掉：陷阱夹具（两期、预算只够一张）beam(1) 得 10000、beam(8) 得 50000，差额全来自宽度。
 * DC-LNS 正补这一段：beam 的解当 incumbent 做局部精确重解，**结果不许更差**（测试钉住单调性）。
 *
 * ============ 本仓的「变量」与「约束」 ============
 * 变量 = 每个 (期 t, 卡 c) 的「升到下一档」决策。约束三条，全部来自既有实现、不另造语义：
 * 1. **银行链** bank_t = bank_{t-1} + grant_t − spend_t ≥ 0 ⇒ 破坏窗口必须**按时间连续**（切开银行链账就不守恒）。
 * 2. **同一张卡的阶梯**（`nextPurchase`：逐档升、首 UP 窗口内可购）⇒ 同卡在不同期的购买互相依赖。
 * 3. **可用性窗口** [windowStart, windowEnd) ⇒ 决定该卡在哪几期可选。
 * ⇒ 依赖簇 = 「同一张卡的购买期集合」（`buildCardClusters`）。这是论文意义下的 dependency，不是人为分组。
 *
 * ============ freeze set ⊆ D 在本仓的落实 ============
 * 破坏窗口与某卡的购买期集合**部分相交** ⇒ 这张卡**不可被冻结**，必须把它全部购买期一起拉进修复集
 * （`curateNeighbourhood#pulledCards`）：只放开本体、冻结后续升档，会修复出「买了升级却没买本体」的非法轨迹。
 * 反之，购买期全在窗口外的卡 = 可冻结（`frozenCards`），其购买在修复中逐位不动。
 *
 * ============ 修复（repair） ============
 * `repairNeighbourhood` 沿时间轴顺序展开：非修复期强制走 incumbent 的购买表（冻结），修复期穷举候选
 * （空 / incumbent 那一手 / 至多 `maxDepth` 笔单卡或同卡连续升档）。节点上立刻用精确解 `pickPeriodAssignment`
 * 结算分数并**增量累计**，全程不重放整条计划。支配剪枝按「同 (期, 持有集, 银行) 只留字典序更优的那条」——
 * 该状态之后的未来只取决于它自身，故剪枝不牺牲最优性。采纳口径 = **字典序双目标**：总分降序优先，
 * 同分时累计花费升序（次要目标，见 `repairNeighbourhood` 的注释）⇒ 结果单调不劣，且同分区域内还能往「更省菲林」漂。
 *
 * 关键：**修复期只需决定「买什么」，其后各期的组队会被重新结算**（持有集变了，`pickPeriodAssignment` 自然换队）
 * —— 所以单期窗口就足以改写后续所有期的分数，不必把后面也当变量。
 *
 * ============ 实测口径（真实引擎） ============
 * 成型号起点 2026-06-17 / 4 期 / 起始银行 30000 / 成型号免费池（口径两次一致，**绝对分随 catalog 数据变动，比值才是结论**）：
 *
 * | 轮次 | beam(1) | beam(2) | +LNS | 增益 | 求值 | 墙钟 |
 * |---|---|---|---|---|---|---|
 * | 2026-11-12 | 62561.74 | 62561.74 | 65908.85 | +5.35% | 2505→4422 | 137s→260s |
 * | 2026-11-16（字典序口径复测） | 47082.41 | 47082.41 | 50445.68 | **+7.14%** | 2505→4422 | 148s→272s |
 *
 * ⇒ 两条结论两次都成立：**加宽 beam 一分不涨**（近似只在外层候选生成）、**LNS 稳定有增益**。
 * 增益来源是「beam 的候选生成压根不会把最优卡排进前列，只能靠局部精确重解」，不是 beam 宽度。
 * ⇒ 绝对分从 62561 掉到 47082 是 catalog 数据变动（期数/Boss/血量），不是本层退化——判据看比值，不看绝对分。
 * ⇒ 2026-11-16 复测里 spent 三点相同（50000）：该配置没有「同分冗余购买」，次目标无事可做；
 *    它只在存在同分多花钱的平台区生效（纯逻辑判据 `pullPlannerLns.test.ts`「次要目标」组钉住该行为）。
 * 单期（无可腾挪空间）增益恒 0 —— 勾了没涨先看期数够不够，不是实现错。
 *
 * @fact engine:抽卡规划/dc-lns 口径: 精修层采纳口径 = 字典序双目标（总分降序优先，同分时累计花费升序；结果总分单调不劣于 beam 的 incumbent）；破坏窗口 = 连续期（银行链决定），依赖簇 = 同一张卡的购买期集合，窗口与之部分相交即不可冻结（freeze set ⊆ D）；修复用同序支配剪枝（同 期×持有集×银行 只留字典序更优者）；预算与窗口长度是模块常量而非入口旋钮 | 据 文献 Knutar Lewander–Flener–Pearson@2025（CP 2025 doi 10.4230/LIPIcs.CP.2025.20）+ 实测@2026-11-12（beam(2) 零增益 / LNS +5.35%）+ 实测@2026-11-16 复测（beam(1)=beam(2)=47082.41 / +LNS=50445.68 即 +7.14%；绝对分随 catalog 变、比值不变）+ 用户@2026-11-12（「参考这文献试试搭建这个系统」+ 转述的「同分时最小化菲林冗余消耗」次要目标） | 验 src/composables/__tests__/pullPlannerLns.test.ts | 锚 src/composables/pullPlannerLns.ts#improveWithLns + src/composables/pullPlannerLns.ts#curateNeighbourhood | 信 高
 * ⟳复核: CP-LNS 实现换代数（新增算子 / 改依赖簇定义）、或 beam 候选生成改成「不做 lead×mates 截断」时，重跑本节的真实引擎对拍（beam(1)/(2)/+LNS 三点），确认「加宽 beam 零增益、LNS 有增益」这条结论是否仍成立 | 到期 2027-05-12
 *
 * ============ 与 VCG 的关系 ============
 * VCG 的反事实（禁购重规划）必须走同一个精修器（`computeCardValuesVcg` 的 `refine` 参数），否则两边搜索强度
 * 不同，差值会把搜索差异当成卡的价值——正是 `CardValueVcg.searchInconsistent` 想抓的那类污染。
 */
import {
  nextPurchase,
  pickPeriodAssignment,
  planPullStrategy,
  versionFilmGrants,
  type PlannedPurchase,
  type PlannerCard,
  type PlannerOptions,
  type PlannerPeriod,
  type PlannerResult,
  type PlannerStep,
} from '@/composables/pullPlanner'
import { batchReporter, isBatchAborted, type BatchTaskOptions } from '@/composables/batchTask'

// ========== 轨迹重放（给定轨迹求值的唯一实现） ==========

/** 一期的购买列表；下标与 `plan.steps` / activePeriods 对齐 */
export type PurchaseSchedule = ReadonlyArray<ReadonlyArray<PlannedPurchase>>

export interface ReplayedPlan {
  /** false = 轨迹违反某条约束（银行 / 阶梯 / 窗口），或调用被中止 */
  feasible: boolean
  score: number
  steps: PlannerStep[]
  holdings: Record<string, number>
  finalBank: number
  totalSpent: number
}

/** 期轴过滤口径与 `planPullStrategy` 逐字相同（早于起点的期不计分） */
function activePeriodsOf(opts: PlannerOptions): PlannerPeriod[] {
  return opts.periods.filter(p => p.date >= opts.startDate)
}

function cardMapOf(cards: readonly PlannerCard[]): Map<string, PlannerCard> {
  return new Map(cards.map(c => [c.agentId, c]))
}

function initialHoldingsOf(cards: readonly PlannerCard[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const c of cards) {
    const tier = c.initialTier ?? 0
    if (tier > 0) out[c.agentId] = tier
  }
  return out
}

interface AppliedPurchases {
  holdings: Record<string, number>
  bank: number
  spent: number
  applied: PlannedPurchase[]
}

/**
 * 在一个期节点执行购买表：逐笔校验阶梯（`nextPurchase` 的下一档必须与声明档位一致）、窗口与预算；
 * 任一不成立 ⇒ null（整条轨迹不可行）。
 *
 * 成本一律**重算**（取 `np.cost`），不采信轨迹里的 cost：轨迹只声明「买什么」，价格的事实源是 `tierCost`。
 */
function applyPurchases(
  cardById: ReadonlyMap<string, PlannerCard>,
  holdings: Record<string, number>,
  bank: number,
  spent: number,
  date: string,
  wanted: ReadonlyArray<PlannedPurchase>,
): AppliedPurchases | null {
  const next: Record<string, number> = { ...holdings }
  const applied: PlannedPurchase[] = []
  let bankLeft = bank
  let spentTotal = spent
  for (const p of wanted) {
    const card = cardById.get(p.agentId)
    if (!card) return null
    const np = nextPurchase(card, next[p.agentId] ?? 0, date)
    if (!np || np.tier !== p.tier) return null
    if (bankLeft < np.cost) return null
    bankLeft -= np.cost
    spentTotal += np.cost
    next[p.agentId] = np.tier
    applied.push({ agentId: p.agentId, tier: np.tier, cost: np.cost })
  }
  return { holdings: next, bank: bankLeft, spent: spentTotal, applied }
}

function infeasibleReplay(
  score: number,
  steps: PlannerStep[],
  holdings: Record<string, number>,
  bank: number,
  spent: number,
): ReplayedPlan {
  return { feasible: false, score, steps, holdings, finalBank: bank, totalSpent: spent }
}

/**
 * 按购买轨迹重放整条规划。incumbent 的轨迹回放后必须与 beam 结果逐位相同
 * （`pullPlannerLns.test` 的不变量）。`onPeriod` 每期必调——引擎 oracle 靠它切 Boss / 期相位。
 */
export function replayPlan(opts: PlannerOptions, schedule: PurchaseSchedule): ReplayedPlan {
  const periods = activePeriodsOf(opts)
  const grants = versionFilmGrants(periods, opts.versionStartDates, opts.filmPerVersion, opts.startDate)
  const cardById = cardMapOf(opts.cards)
  let holdings = initialHoldingsOf(opts.cards)
  let bank = opts.initialBank
  let spent = 0
  let score = 0
  const steps: PlannerStep[] = []
  for (let i = 0; i < periods.length; i++) {
    if (isBatchAborted(opts.control)) return infeasibleReplay(score, steps, holdings, bank, spent)
    const period = periods[i]
    opts.onPeriod?.(period)
    const bankBefore = bank + grants[i]
    const wanted = i < schedule.length ? schedule[i] : []
    const applied = applyPurchases(cardById, holdings, bankBefore, spent, period.date, wanted)
    if (!applied) return infeasibleReplay(score, steps, holdings, bankBefore, spent)
    holdings = applied.holdings
    bank = applied.bank
    spent = applied.spent
    const assignment = pickPeriodAssignment(opts.oracle, period, holdings)
    score += assignment.totalScore
    steps.push({
      periodId: period.id,
      periodLabel: period.label,
      date: period.date,
      purchases: applied.applied,
      bankBefore,
      bankAfter: bank,
      assignment,
    })
  }
  return { feasible: true, score, steps, holdings, finalBank: bank, totalSpent: spent }
}

/** 计划 → 购买轨迹（下标与 `plan.steps` 对齐） */
export function scheduleOf(plan: PlannerResult): PlannedPurchase[][] {
  return plan.steps.map(step => step.purchases.map(p => ({ agentId: p.agentId, tier: p.tier, cost: p.cost })))
}

// ========== 依赖簇与 freeze set 的筛选 ==========

/** 一张卡在 incumbent 里被购买的期下标（升序）；同卡跨期 = 强依赖 */
export interface CardCluster {
  agentId: string
  periods: number[]
}

export function buildCardClusters(plan: PlannerResult): CardCluster[] {
  const byCard = new Map<string, number[]>()
  plan.steps.forEach((step, i) => {
    for (const p of step.purchases) {
      const arr = byCard.get(p.agentId)
      if (arr) arr.push(i)
      else byCard.set(p.agentId, [i])
    }
  })
  return [...byCard.entries()].map(([agentId, periods]) => ({ agentId, periods }))
}

export interface CuratedNeighbourhood {
  /** 选择启发式给的原始破坏窗口（期下标，已裁到合法范围） */
  window: number[]
  /** 闭包后的修复期（升序）：依赖跨界的卡把它的其他购买期也拉进来 */
  repairPeriods: number[]
  /** 可冻结的卡：它的全部购买期都在修复期之外 */
  frozenCards: string[]
  /** 因依赖跨出窗口而被拉进修复集的卡（论文意义下的「不可只冻一半」） */
  pulledCards: string[]
}

/**
 * 依赖闭包：破坏窗口 → 可安全修复的期集合。
 *
 * 规则：窗口与某卡的购买期集合**部分相交**（既非全内也非全外）⇒ 把该卡的全部购买期并入修复集；
 * 反复到不动点（一张卡拉进新期，可能再带出别的卡）。
 *
 * 从未被购买的卡不在任何簇里 ⇒ 既不冻结也不阻止：修复期里可以首次购入——这正是窄 beam 漏掉的分支。
 * 冻结只看「购买事件」不看「持有」：窗口前就买到、窗口内无购买事件的卡属于可冻结。
 */
export function curateNeighbourhood(plan: PlannerResult, window: readonly number[]): CuratedNeighbourhood {
  const clusters = buildCardClusters(plan)
  const inRange = window.filter(i => i >= 0 && i < plan.steps.length)
  const repair = new Set(inRange)
  const pulled = new Set<string>()
  let changed = true
  while (changed) {
    changed = false
    for (const c of clusters) {
      const inside = c.periods.filter(p => repair.has(p)).length
      if (inside === 0 || inside === c.periods.length) continue
      for (const p of c.periods) repair.add(p)
      pulled.add(c.agentId)
      changed = true
    }
  }
  const frozenCards = clusters.filter(c => c.periods.every(p => !repair.has(p))).map(c => c.agentId)
  return {
    window: inRange,
    repairPeriods: [...repair].sort((a, b) => a - b),
    frozenCards,
    pulledCards: [...pulled],
  }
}

// ========== 修复（repair） ==========

export interface RepairStats {
  /** 展开过的期节点数 */
  nodes: number
  /** 做过精确结算（oracle 调用）的节点数 */
  evaluations: number
  /** 被支配剪枝掉的节点数 */
  pruned: number
}

export interface RepairOutcome {
  /** null = 本邻域没有找到严格更优的可行解 */
  plan: PlannerResult | null
  stats: RepairStats
}

export interface RepairLimits {
  /** 每期最多几笔购买（同 beam 的 depth 上限 3） */
  maxDepth: number
  /** 每期候选表上限（防 N 张卡 × 深度 3 爆表） */
  maxOptionsPerPeriod: number
  /** 全局节点预算 */
  maxEvaluations: number
}

export const DEFAULT_REPAIR_LIMITS: RepairLimits = {
  maxDepth: 3,
  maxOptionsPerPeriod: 24,
  maxEvaluations: 2000,
}

/**
 * 该期值得考虑的卡：已持有（升档）+ 本期或上期才开窗的（新卡首发）。
 * 窗口早就开着却一直没买的卡不入选——它们已被 beam 在每个节点评估过，放进分支只会烧预算。
 */
function candidateCards(
  cards: readonly PlannerCard[],
  holdings: Record<string, number>,
  periods: readonly PlannerPeriod[],
  index: number,
): PlannerCard[] {
  const date = periods[index].date
  const prevDate = index > 0 ? periods[index - 1].date : ''
  return cards.filter(c => {
    if ((holdings[c.agentId] ?? 0) > 0) return true
    if (date < c.windowStart) return false
    if (c.windowEnd !== null && date >= c.windowEnd) return false
    return prevDate === '' || c.windowStart > prevDate
  })
}

/**
 * 一期的候选购买表：空 → incumbent 那一手 → 上述卡片的组合（深度 ≤ maxDepth，含同卡连续升档）。
 * 生成顺序 = 探索顺序：incumbent 那一手排最前，保证「什么都不改」先被尝试。
 */
function periodOptions(
  cards: readonly PlannerCard[],
  holdings: Record<string, number>,
  bank: number,
  date: string,
  incumbentPurchases: ReadonlyArray<PlannedPurchase>,
  limits: RepairLimits,
): PlannedPurchase[][] {
  const out: PlannedPurchase[][] = []
  const seen = new Set<string>()
  const push = (option: PlannedPurchase[]): boolean => {
    if (out.length >= limits.maxOptionsPerPeriod) return false
    const key = option.map(p => p.agentId + ':' + p.tier).join('|')
    if (seen.has(key)) return false
    seen.add(key)
    out.push(option)
    return true
  }
  push([])
  push(incumbentPurchases.map(p => ({ agentId: p.agentId, tier: p.tier, cost: p.cost })))
  const rec = (
    depth: number,
    holdingsNow: Record<string, number>,
    bankNow: number,
    acc: PlannedPurchase[],
  ): void => {
    if (depth >= limits.maxDepth || out.length >= limits.maxOptionsPerPeriod) return
    for (const card of cards) {
      if (out.length >= limits.maxOptionsPerPeriod) return
      const np = nextPurchase(card, holdingsNow[card.agentId] ?? 0, date)
      if (!np || bankNow < np.cost) continue
      const purchase: PlannedPurchase = { agentId: card.agentId, tier: np.tier, cost: np.cost }
      const nextAcc = [...acc, purchase]
      if (!push(nextAcc)) continue
      rec(depth + 1, { ...holdingsNow, [card.agentId]: np.tier }, bankNow - np.cost, nextAcc)
    }
  }
  rec(0, holdings, bank, [])
  return out
}

function holdingsKey(h: Record<string, number>): string {
  return Object.keys(h)
    .filter(k => h[k] > 0)
    .sort()
    .map(k => k + ':' + h[k])
    .join('|')
}

function holdingsOfSteps(steps: readonly PlannerStep[], cards: readonly PlannerCard[]): Record<string, number> {
  const out = initialHoldingsOf(cards)
  for (const st of steps) for (const p of st.purchases) out[p.agentId] = p.tier
  return out
}

/**
 * 采纳口径 = **字典序双目标**（次要目标来自用户 2026-11-12 转述的提议）：
 *   ① 主目标：总分**降序**（先比分数，高者胜）；
 *   ② 次目标：累计花费**升序**（同分时少花菲林者胜）。
 *
 * 为什么需要次目标：目标是阶跃的（不抽到角色分数不动），同分区域很大。只认严格改进时，
 * 搜索一旦撞上「分数已最优但明显多花钱」的解就再也动不了——弱梯度把「省下的菲林」变成可比较的量，
 * 让搜索在平台上仍能朝更省资源的方向漂移。这是**近似的引导**，不是新目标：
 * 它绝不会用分数换省钱（先比分数），只是在同分集合内选更省的。
 *
 * 支配剪枝必须跟着改成同一序：同 (期, 持有集, 银行) 只留 (分数更高, 或同分且花费更少) 的那条；
 * 否则会剪掉「同分更省」的分支，次目标就形同虚设。
 */
export function repairNeighbourhood(
  opts: PlannerOptions,
  incumbent: PlannerResult,
  repairPeriods: readonly number[],
  limits: Partial<RepairLimits> = {},
): RepairOutcome {
  const cfg: RepairLimits = { ...DEFAULT_REPAIR_LIMITS, ...limits }
  const periods = activePeriodsOf(opts)
  const grants = versionFilmGrants(periods, opts.versionStartDates, opts.filmPerVersion, opts.startDate)
  const baseSchedule = scheduleOf(incumbent)
  const cardById = cardMapOf(opts.cards)
  const repairSet = new Set(repairPeriods.filter(i => i >= 0 && i < periods.length))
  const stats: RepairStats = { nodes: 0, evaluations: 0, pruned: 0 }
  const outcome: RepairOutcome = { plan: null, stats }
  if (repairSet.size === 0) return outcome

  const steps: PlannerStep[] = []
  /** 状态键 → 该状态上已知最优的 (入账分, 已花菲林)；支配比较用同一字典序 */
  const memo = new Map<string, { score: number; spent: number }>()
  /**
   * 当前邻域内最好的解。`improved` 显式标记「字典序优于 incumbent」——不要用 `steps.length` 反推
   * （零期计划下该代理指标失效），也不要从 `score > best.score` 推断（次目标下同分也会改良）。
   */
  const best: { score: number; spent: number; steps: PlannerStep[]; improved: boolean } = {
    score: incumbent.totalScore,
    spent: incumbent.totalSpent,
    steps: [],
    improved: false,
  }
  /** 字典序：分数降序优先，同分比花费升序 */
  const better = (score: number, spent: number, thanScore: number, thanSpent: number): boolean =>
    score > thanScore || (score === thanScore && spent < thanSpent)

  const walk = (
    i: number,
    holdings: Record<string, number>,
    bank: number,
    spent: number,
    score: number,
  ): void => {
    if (stats.nodes >= cfg.maxEvaluations || isBatchAborted(opts.control)) return
    if (i === periods.length) {
      if (better(score, spent, best.score, best.spent)) {
        best.score = score
        best.spent = spent
        best.steps = steps.map(s => ({ ...s, purchases: [...s.purchases] }))
        best.improved = true
      }
      return
    }
    const period = periods[i]
    opts.onPeriod?.(period)
    const bankBefore = bank + grants[i]
    const basePurchases = i < baseSchedule.length ? baseSchedule[i] : []
    const options = repairSet.has(i)
      ? periodOptions(
          candidateCards(opts.cards, holdings, periods, i),
          holdings,
          bankBefore,
          period.date,
          basePurchases,
          cfg,
        )
      : [basePurchases]
    for (const wanted of options) {
      if (stats.nodes >= cfg.maxEvaluations || isBatchAborted(opts.control)) return
      const applied = applyPurchases(cardById, holdings, bankBefore, spent, period.date, wanted)
      if (!applied) continue
      stats.nodes++
      const stateKey = i + '#' + holdingsKey(applied.holdings) + '#' + applied.bank
      const prev = memo.get(stateKey)
      // 同一状态上「分数不更高、且花费不更少」⇒ 不可能更优（未来只取决于状态本身）⇒ 剪掉
      if (prev !== undefined && !better(score, applied.spent, prev.score, prev.spent)) {
        stats.pruned++
        continue
      }
      memo.set(stateKey, { score, spent: applied.spent })
      const assignment = pickPeriodAssignment(opts.oracle, period, applied.holdings)
      stats.evaluations++
      const nextScore = score + assignment.totalScore
      steps.push({
        periodId: period.id,
        periodLabel: period.label,
        date: period.date,
        purchases: applied.applied,
        bankBefore,
        bankAfter: applied.bank,
        assignment,
      })
      walk(i + 1, applied.holdings, applied.bank, applied.spent, nextScore)
      steps.pop()
    }
  }

  walk(0, initialHoldingsOf(opts.cards), opts.initialBank, 0, 0)
  // 分数不更高、同分也不更省 ⇒ 返回 null（调用方保留 incumbent）
  if (!best.improved) return outcome
  outcome.plan = {
    steps: best.steps,
    totalScore: best.score,
    holdings: holdingsOfSteps(best.steps, opts.cards),
    finalBank: periods.length === 0 ? opts.initialBank : best.steps[periods.length - 1].bankAfter,
    // 直接用 walk 里累计的 best.spent：它已在字典序比较中被当作事实源，再逐笔重算会给出第二个口径
    totalSpent: best.spent,
    // LNS 修复出的计划不走 beam：beamStates / oracleCalls 属搜索过程，统计由 LnsStats 承接
    stats: { beamStates: 0, oracleCalls: 0 },
  }
  return outcome
}

// ========== 迭代主循环 ==========

export interface LnsRunOptions extends BatchTaskOptions {
  /** 邻域轮数上限（缺省 24） */
  iterations?: number
  /** 窗口顺序洗牌种子（缺省固定值 ⇒ 结果可复现） */
  seed?: number
}

export interface LnsStats {
  /** 实际跑过的轮数（被取消时 < iterations） */
  iterations: number
  repairs: number
  /** 被采纳（字典序改进：总分更高，或同分但花费更少）的轮数 */
  accepted: number
  nodes: number
  evaluations: number
  pruned: number
}

export interface LnsResult {
  plan: PlannerResult
  stats: LnsStats
  /** 每次采纳时的修复期集合（诊断：这次改良动了哪几期） */
  acceptedWindows: number[][]
}

const LNS_DEFAULT_ITERATIONS = 24
const LNS_DEFAULT_WINDOW_LENGTHS: readonly number[] = [1, 2, 3]
const LNS_DEFAULT_SEED = 0x5eed

/** 确定性 PRNG（mulberry32）——探路结论必须可复现，不用 Math.random */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 所有长度 ∈ lengths 的连续期窗口 */
export function allWindows(periodCount: number, lengths: readonly number[]): number[][] {
  const out: number[][] = []
  for (const len of lengths) {
    if (len <= 0) continue
    for (let start = 0; start + len <= periodCount; start++) {
      const w: number[] = []
      for (let k = 0; k < len; k++) w.push(start + k)
      out.push(w)
    }
  }
  return out
}

/** 只保留「含 incumbent 购买事件」的窗口；一条购买都没有的计划退回全部窗口 */
function interestingWindows(plan: PlannerResult, lengths: readonly number[]): number[][] {
  const all = allWindows(plan.steps.length, lengths)
  const withPurchase = all.filter(w => w.some(i => plan.steps[i].purchases.length > 0))
  return withPurchase.length > 0 ? withPurchase : all
}

function shuffled<T>(arr: readonly T[], rand: () => number): T[] {
  const out = [...arr]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const tmp = out[i]
    out[i] = out[j]
    out[j] = tmp
  }
  return out
}

/**
 * DC-LNS 主循环：incumbent 上的局部精确重解，**只接受字典序改进**（总分降序、同分花费升序）。
 *
 * 窗口表 = 含购买事件的窗口洗牌（种子化），第 k 轮取表[k % 表长] ⇒ 轮数 ≥ 窗口数时每个窗口都被试过，
 * 漏解补救不依赖运气。每轮都重做依赖闭包（采纳后 incumbent 变了，簇也随之变）。
 */
export function improveWithLns(
  opts: PlannerOptions,
  incumbent: PlannerResult,
  lns: LnsRunOptions = {},
): LnsResult {
  const report = batchReporter(lns)
  const iterations = lns.iterations ?? LNS_DEFAULT_ITERATIONS
  // 预算与窗口长度刻意不做成旋钮：没有调用方会按队伍去调它们（死选项 = 契约谎报），
  // 真要调就改这两个常量并重跑判据（`DEFAULT_REPAIR_LIMITS` / `LNS_DEFAULT_WINDOW_LENGTHS`）
  const maxEvaluations = DEFAULT_REPAIR_LIMITS.maxEvaluations
  const lengths = [...LNS_DEFAULT_WINDOW_LENGTHS]
  const rand = mulberry32(lns.seed ?? LNS_DEFAULT_SEED)
  const stats: LnsStats = { iterations: 0, repairs: 0, accepted: 0, nodes: 0, evaluations: 0, pruned: 0 }
  const acceptedWindows: number[][] = []
  let plan = incumbent
  const windows = shuffled(interestingWindows(plan, lengths), rand)
  if (windows.length === 0) return { plan, stats, acceptedWindows }
  for (let it = 0; it < iterations; it++) {
    if (isBatchAborted(lns.control)) break
    stats.iterations++
    const neighbourhood = curateNeighbourhood(plan, windows[it % windows.length])
    const outcome = repairNeighbourhood(opts, plan, neighbourhood.repairPeriods, { maxEvaluations })
    stats.repairs++
    stats.nodes += outcome.stats.nodes
    stats.evaluations += outcome.stats.evaluations
    stats.pruned += outcome.stats.pruned
    if (outcome.plan) {
      plan = outcome.plan
      stats.accepted++
      acceptedWindows.push(neighbourhood.repairPeriods)
    }
    const moved = neighbourhood.repairPeriods.map(i => i + 1).join('/')
    report(
      (it + 1) / iterations,
      'DC-LNS 第 ' + (it + 1) + ' 轮（修复第 ' + moved + ' 期）：' + Math.round(plan.totalScore)
        + ' 分 · 采纳 ' + stats.accepted + ' 次',
    )
  }
  return { plan, stats, acceptedWindows }
}

/** 便捷入口：beam 出初始解 → DC-LNS 精修 */
export function planWithLns(
  opts: PlannerOptions,
  lns: LnsRunOptions = {},
): { plan: PlannerResult; base: PlannerResult; stats: LnsStats } {
  const base = planPullStrategy(opts)
  const refined = improveWithLns(opts, base, lns)
  return { plan: refined.plan, base, stats: refined.stats }
}
