/**
 * 精确 DP 与生产分派判据：外层真值来自本文件独立编写的完整路径穷举（目标档位笛卡尔积），
 * 不读取 HTML 原型、不调用 DP 购买组合生成器、不做 memo；内层组队仍使用生产单源。
 */
import { describe, expect, it } from 'vitest'
import {
  PURCHASE_LADDER,
  computeCardValuesVcg,
  pickPeriodAssignment,
  planPullStrategy,
  tierCost,
  type PlannedPurchase,
  type PlannerBossRoom,
  type PlannerCard,
  type PlannerPeriod,
  type TeamOracle,
} from '@/composables/pullPlanner'
import {
  PlannerDpError,
  planPullStrategyDp,
  type PlannerDpOptions,
  type PlannerDpResult,
} from '@/composables/pullPlannerDp'
import { solvePullPlanner } from '@/composables/pullPlannerSolver'

const DAY = 86400000
const date = (offset: number): string => new Date(Date.UTC(2026, 0, 1) + offset * DAY).toISOString().slice(0, 10)

function period(offset: number, id = 'P' + offset): PlannerPeriod {
  return {
    id,
    label: id,
    date: date(offset),
    bosses: [{ bossId: id, phaseId: id + '-phase', bossName: 'Boss ' + id, hp: 100000 }],
  }
}

function card(id: string, start = 0, end: number | null = null, initialTier = 0): PlannerCard {
  return {
    agentId: id,
    windowStart: date(start),
    windowEnd: end === null ? null : date(end),
    ...(initialTier > 0 ? { initialTier } : {}),
  }
}

/** 单房单候选让总分可直接手算；候选本身仍走生产 pickPeriodAssignment。 */
function scalarOracle(score: (holdings: Record<string, number>, periodId: string) => number): TeamOracle {
  return {
    candidates(room: PlannerBossRoom, holdings: Record<string, number>) {
      return [{ team: ['F0', 'F1', 'F2'] as [string, string, string], score: score(holdings, room.bossId) }]
    },
  }
}

function options(over: Partial<PlannerDpOptions> = {}): PlannerDpOptions {
  return {
    cards: [],
    periods: [],
    startDate: date(0),
    initialBank: 0,
    filmPerVersion: 0,
    versionStartDates: [],
    beamWidth: 1,
    oracle: scalarOracle(() => 0),
    ...over,
  }
}

const signature = (purchases: readonly PlannedPurchase[]): string =>
  purchases.map(p => p.agentId + ':' + p.tier).join('|')

function rootOption(result: PlannerDpResult, key: string) {
  const found = result.rootOptions.find(option => signature(option.purchases) === key)
  expect(found, '缺少根动作 ' + key).toBeDefined()
  return found!
}

// ========== 独立完整穷举：不 memo、不复用候选动作生成器 ==========

interface BruteAction {
  tiers: number[]
  cost: number
  purchases: PlannedPurchase[]
  bankAfter: number
}

/** 每卡独立选目标档位，再取笛卡尔积；与候选的非递减下标递归是两种不同枚举。 */
function bruteActions(
  cards: readonly PlannerCard[],
  current: readonly number[],
  bankBefore: number,
  dateNow: string,
): BruteAction[] {
  let combos: BruteAction[] = [{ tiers: [], cost: 0, purchases: [], bankAfter: bankBefore }]
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i]
    const open = dateNow >= c.windowStart && (c.windowEnd === null || dateNow < c.windowEnd)
    const maxTarget = open ? PURCHASE_LADDER.length : current[i]
    const next: BruteAction[] = []
    for (const combo of combos) {
      for (let target = current[i]; target <= maxTarget; target++) {
        let cost = combo.cost
        const purchases = [...combo.purchases]
        for (let tier = current[i] + 1; tier <= target; tier++) {
          cost += tierCost(tier)
          purchases.push({ agentId: c.agentId, tier, cost: tierCost(tier) })
        }
        if (cost > bankBefore) continue
        next.push({
          tiers: [...combo.tiers, target],
          cost,
          purchases,
          bankAfter: bankBefore - cost,
        })
      }
    }
    combos = next
  }
  return combos
}

interface BruteValue {
  score: number
  spent: number
  finalBank: number
}

const better = (a: BruteValue, b: BruteValue | null): boolean =>
  b === null || a.score > b.score || (a.score === b.score && a.spent < b.spent)

function bruteSolve(opts: PlannerDpOptions) {
  const periods = opts.periods.filter(p => p.date >= opts.startDate)
  // 独立重写收入日历，避免对拍只是把候选的 versionFilmGrants 调用再验一遍。
  const grants: number[] = []
  let previous = opts.startDate
  for (const p of periods) {
    const crossed = opts.versionStartDates.filter(d => d > previous && d <= p.date).length
    grants.push(crossed * opts.filmPerVersion)
    if (p.date > previous) previous = p.date
  }
  const initial = opts.cards.map(c => c.initialTier ?? 0)
  const rootValues = new Map<string, BruteValue>()
  let best: BruteValue | null = null
  const stats = { nodes: 0, leaves: 0 }

  const walk = (
    index: number,
    tiers: number[],
    bank: number,
    score: number,
    spent: number,
    rootKey: string,
  ): void => {
    if (index === periods.length) {
      stats.leaves++
      const value = { score, spent, finalBank: bank }
      if (better(value, best)) best = value
      const oldRoot = rootValues.get(rootKey) ?? null
      if (better(value, oldRoot)) rootValues.set(rootKey, value)
      return
    }
    const bankBefore = bank + grants[index]
    for (const action of bruteActions(opts.cards, tiers, bankBefore, periods[index].date)) {
      stats.nodes++
      const holdings: Record<string, number> = {}
      opts.cards.forEach((c, i) => { if (action.tiers[i] > 0) holdings[c.agentId] = action.tiers[i] })
      const assignment = pickPeriodAssignment(opts.oracle, periods[index], holdings)
      walk(
        index + 1,
        action.tiers,
        action.bankAfter,
        score + assignment.totalScore,
        spent + action.cost,
        index === 0 ? signature(action.purchases) : rootKey,
      )
    }
  }
  walk(0, initial, opts.initialBank, 0, 0, '')
  return { best: best!, rootValues, stats }
}

// ========== 确定性小实例族：跨期、协同、初始持有与不同收入日历 ==========

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let value = Math.imul(a ^ (a >>> 15), a | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function benchmarkOptions(seed: number): PlannerDpOptions {
  const rand = mulberry32(0xd9000 + seed)
  const banks = [30000, 15000, 40000, 25000, 50000, 0, 20000, 35000, 45000]
  const cards = [
    card('A', 0, 14, seed === 6 ? 1 : 0),
    card('B', 0, 28),
    card('C', seed % 3 === 0 ? 0 : 7, 28),
  ]
  const values = Array.from({ length: 3 }, () => cards.map(() => {
    const one = 5 + Math.floor(rand() * 45)
    const two = one + Math.floor(rand() * 35)
    const three = two + 20 + Math.floor(rand() * 40)
    return [0, one, two, three]
  }))
  const pair = Array.from({ length: 3 }, () => Math.floor(rand() * 55) - 5)
  const triple = Array.from({ length: 3 }, () => Math.floor(rand() * 35))
  return options({
    cards,
    periods: [period(0, 'P0'), period(7, 'P1'), period(14, 'P2')],
    initialBank: banks[seed],
    filmPerVersion: seed % 4 === 0 ? 10000 : 15000,
    versionStartDates: seed % 2 === 0 ? [date(7), date(14)] : [date(7)],
    oracle: scalarOracle((h, periodId) => {
      const p = Number(periodId.slice(1))
      const tiers = [h.A ?? 0, h.B ?? 0, h.C ?? 0]
      let score = p * 3
      for (let i = 0; i < tiers.length; i++) score += values[p][i][tiers[i]]
      if (tiers[0] > 0 && tiers[1] > 0) score += pair[p]
      if (tiers.every(t => t > 0)) score += triple[p]
      return score
    }),
  })
}

function expectFeasible(result: PlannerDpResult, opts: PlannerDpOptions): void {
  expect(result.lowerBound).toBe(result.totalScore)
  expect(result.upperBound).toBe(result.totalScore)
  expect(result.gap).toBe(0)
  expect(result.status).toBe('optimal')
  expect(result.budgetExhausted).toBe(false)
  expect(result.searchInconsistent).toBe(false)
  expect(result.steps).toHaveLength(opts.periods.filter(p => p.date >= opts.startDate).length)
  let spent = 0
  for (const step of result.steps) {
    const cost = step.purchases.reduce((sum, p) => sum + p.cost, 0)
    spent += cost
    expect(step.bankBefore - cost).toBe(step.bankAfter)
    expect(step.bankAfter).toBeGreaterThanOrEqual(0)
    expect(step.assignment.totalScore).toBeGreaterThanOrEqual(0)
  }
  expect(spent).toBe(result.totalSpent)
  expect(result.stats.oracleCalls).toBe(result.dpStats.oracleCalls)
  expect(result.stats.beamStates).toBe(result.dpStats.states)
}

describe('pullPlannerDp · 独立 OPT 对拍', () => {
  it('默认 + 8 种子：DP=独立穷举 OPT，且每个根动作 Q/花费逐项一致', () => {
    const summary = {
      instances: 0,
      dpEqualsOpt: 0,
      rootActions: 0,
      states: 0,
      memoHits: 0,
      oracleCalls: 0,
      bruteNodes: 0,
      bruteLeaves: 0,
      minStates: Number.POSITIVE_INFINITY,
      maxStates: 0,
    }
    for (let seed = 0; seed <= 8; seed++) {
      const opts = benchmarkOptions(seed)
      const dp = planPullStrategyDp(opts)
      const opt = bruteSolve(opts)
      expectFeasible(dp, opts)
      expect(dp.totalScore, '种子 ' + seed + ' 总分').toBe(opt.best.score)
      expect(dp.totalSpent, '种子 ' + seed + ' 同分花费').toBe(opt.best.spent)
      expect(dp.finalBank, '种子 ' + seed + ' 终态银行').toBe(opt.best.finalBank)
      expect(dp.rootOptions, '种子 ' + seed + ' 根动作全集').toHaveLength(opt.rootValues.size)
      for (const action of dp.rootOptions) {
        const independent = opt.rootValues.get(signature(action.purchases))
        expect(independent, '种子 ' + seed + ' 根动作 ' + signature(action.purchases)).toBeDefined()
        expect(action.q).toBe(independent!.score)
        expect(action.spent).toBe(independent!.spent)
        expect(action.deltaBuyNow).toBe(action.q - dp.save.q)
        expect(action.valuePer10kFilm).toBe(
          action.cost > 0 ? action.deltaBuyNow / action.cost * 10000 : null,
        )
      }
      summary.instances++
      summary.dpEqualsOpt++
      summary.rootActions += dp.rootOptions.length
      summary.states += dp.dpStats.states
      summary.memoHits += dp.dpStats.memoHits
      summary.oracleCalls += dp.dpStats.oracleCalls
      summary.bruteNodes += opt.stats.nodes
      summary.bruteLeaves += opt.stats.leaves
      summary.minStates = Math.min(summary.minStates, dp.dpStats.states)
      summary.maxStates = Math.max(summary.maxStates, dp.dpStats.states)
      console.log(
        'DP_OPT seed=' + seed + ' score=' + dp.totalScore + ' spent=' + dp.totalSpent
        + ' root=' + dp.rootOptions.length + ' states=' + dp.dpStats.states
        + ' memo=' + dp.dpStats.memoHits + ' oracle=' + dp.dpStats.oracleCalls
        + ' bruteNodes=' + opt.stats.nodes + ' leaves=' + opt.stats.leaves,
      )
    }
    expect(summary.dpEqualsOpt).toBe(9)
    expect(summary.memoHits).toBeGreaterThan(0)
    console.log('DP_INDEPENDENT_SUMMARY ' + JSON.stringify(summary))
  }, 30000)
})

describe('pullPlannerDp · 根动作语义', () => {
  it('A+B 协同按组合计 Q，不拆成两个单卡行动值', () => {
    const opts = options({
      cards: [card('A'), card('B')],
      periods: [period(0, 'P0')],
      initialBank: 30000,
      oracle: scalarOracle(h => {
        const a = (h.A ?? 0) > 0
        const b = (h.B ?? 0) > 0
        return (a ? 10 : 0) + (b ? 12 : 0) + (a && b ? 78 : 0)
      }),
    })
    const result = planPullStrategyDp(opts)
    const a = rootOption(result, 'A:1')
    const b = rootOption(result, 'B:1')
    const ab = rootOption(result, 'A:1|B:1')
    expect(a.deltaBuyNow).toBe(10)
    expect(b.deltaBuyNow).toBe(12)
    expect(ab.q).toBe(100)
    expect(ab.deltaBuyNow).toBe(100)
    expect(ab.deltaBuyNow).not.toBe(a.deltaBuyNow + b.deltaBuyNow)
    expect(ab.valuePer10kFilm).toBeCloseTo(100 / 30000 * 10000, 12)
    expect(result.totalScore).toBe(100)
    expect(result.totalSpent).toBe(30000)
  })

  it('同卡连升且允许四笔组合：不继承 beam 深度 3 上限，排列不重复', () => {
    const result = planPullStrategyDp(options({
      cards: [card('A'), card('B')],
      periods: [period(0, 'P0')],
      initialBank: 50000,
      oracle: scalarOracle(h => (h.A ?? 0) * 20 + (h.B ?? 0) * 30),
    }))
    const best = rootOption(result, 'A:1|A:2|B:1|B:2')
    expect(best.purchases).toHaveLength(4)
    expect(best.cost).toBe(50000)
    expect(result.totalScore).toBe(100)
    expect(result.totalSpent).toBe(50000)
    expect(result.rootOptions).toHaveLength(9)
    expect(new Set(result.rootOptions.map(o => signature(o.purchases))).size).toBe(9)
    for (const option of result.rootOptions) {
      const indices = option.purchases.map(p => p.agentId === 'A' ? 0 : 1)
      expect(indices).toEqual([...indices].sort((a, b) => a - b))
    }
  })

  it('save 会在后续重优化：当前买 A 的 deltaBuyNow 可为负', () => {
    const result = planPullStrategyDp(options({
      cards: [card('A', 0, 7), card('B', 7, 14)],
      periods: [period(0, 'P0'), period(7, 'P1')],
      initialBank: 15000,
      oracle: scalarOracle((h, id) => id === 'P0' ? (h.A ? 60 : 0) : (h.B ? 100 : 0)),
    }))
    const buyA = rootOption(result, 'A:1')
    expect(result.save.q).toBe(100)
    expect(result.save.steps[0].purchases).toEqual([])
    expect(signature(result.save.steps[1].purchases)).toBe('B:1')
    expect(buyA.q).toBe(60)
    expect(buyA.deltaBuyNow).toBe(-40)
    expect(buyA.valuePer10kFilm).toBeCloseTo(-40 / 15000 * 10000, 12)
    expect(result.totalScore).toBe(100)
    expect(result.steps).toEqual(result.save.steps)
  })

  it('同分平台选实际花费最少的 save，并保持 LB=UB、gap=0', () => {
    const result = planPullStrategyDp(options({
      cards: [card('A'), card('B')],
      periods: [period(0, 'P0')],
      initialBank: 50000,
      oracle: scalarOracle(() => 7),
    }))
    expect(result.totalScore).toBe(7)
    expect(result.totalSpent).toBe(0)
    expect(result.finalBank).toBe(50000)
    expect(result.rootOptions[0]).toBe(result.save)
    expect(result.save.q).toBe(7)
    expect(result.save.deltaBuyNow).toBe(0)
    expect(result.save.valuePer10kFilm).toBeNull()
    expect(result.rootOptions.every(o => o.q === 7)).toBe(true)
    expectFeasible(result, options({ periods: [period(0, 'P0')] }))
  })
})

describe('pullPlannerDp · 窗口、收入与确定性', () => {
  it('关窗/未开窗/预算严格生效，版本收入只在边界发放', () => {
    const opts = options({
      cards: [card('A', 0, 14), card('B', 7, 14), card('C', -10, -5)],
      periods: [period(0, 'P0'), period(7, 'P1')],
      initialBank: 15000,
      filmPerVersion: 15000,
      versionStartDates: [date(7)],
      oracle: scalarOracle(h => (h.A ? 10 : 0) + (h.B ? 100 : 0)),
    })
    const result = planPullStrategyDp(opts)
    expect(result.rootOptions.map(o => signature(o.purchases))).toEqual(['A:1', ''])
    expect(result.steps[0].bankBefore).toBe(15000)
    expect(result.steps[1].bankBefore).toBe(15000)
    expect(signature(result.steps[0].purchases)).toBe('A:1')
    expect(signature(result.steps[1].purchases)).toBe('B:1')
    expect(result.totalScore).toBe(120)
    expect(result.totalSpent).toBe(30000)
    expect(result.finalBank).toBe(0)
    expect(result.holdings).toEqual({ A: 1, B: 1 })
    expect(result.steps.flatMap(s => s.purchases).some(p => p.agentId === 'C')).toBe(false)
  })

  it('同一输入重跑：计划、全部根 Q、状态/memo/oracle 统计完全一致', () => {
    const opts = benchmarkOptions(4)
    const first = planPullStrategyDp(opts)
    const second = planPullStrategyDp(opts)
    expect(second).toEqual(first)
    expect(second.dpStats).toEqual(first.dpStats)
    expect(second.rootOptions).toEqual(first.rootOptions)
  })

  it('零期输入仍有确定的空计划与 save', () => {
    const result = planPullStrategyDp(options({ initialBank: 12345 }))
    expect(result.steps).toEqual([])
    expect(result.rootOptions).toEqual([])
    expect(result.save.steps).toEqual([])
    expect(result.save.q).toBe(0)
    expect(result.finalBank).toBe(12345)
    expect(result.dpStats.states).toBe(1)
  })
})

describe('pullPlannerDp · 精确 LOO 闭环', () => {
  it('LB=UB 时未购卡得到点区间 [0,0]，不再误跑“搜索没找到”的反事实', () => {
    const opts = options({
      cards: [card('A'), card('B')], periods: [period(0)], initialBank: tierCost(1),
      oracle: scalarOracle(h => h.A ? 10000 : 0),
    })
    const dp = planPullStrategyDp(opts)
    expect(dp.bounds).toMatchObject({ lowerBound: 10000, upperBound: 10000, exact: true })
    let counterCalls = 0
    const values = computeCardValuesVcg(opts, dp, restricted => {
      counterCalls++
      return planPullStrategyDp(restricted)
    })
    expect(values.find(v => v.agentId === 'B')?.interval).toMatchObject({
      lowerBound: 0, upperBound: 0, rawGap: 0, exact: true, resolutionInsufficient: false,
    })
    expect(values.find(v => v.agentId === 'A')?.interval).toMatchObject({
      lowerBound: 10000, upperBound: 10000, rawGap: 10000, exact: true,
    })
    expect(counterCalls).toBe(1)
  })
})

describe('pullPlannerSolver · 生产求解器分派', () => {
  it('默认 beam 不变；显式 DP 复现独立 OPT，DP+LNS 在任何求值前拒绝', () => {
    const opts = benchmarkOptions(2)
    const independent = bruteSolve(opts)
    const implicit = solvePullPlanner(opts)
    const explicit = solvePullPlanner(opts, { solver: 'beam' })
    const legacyBeam = planPullStrategy(opts)
    expect(implicit.plan).toEqual(legacyBeam)
    expect(implicit.basePlan).toEqual(legacyBeam)
    expect(implicit.plan).toEqual(explicit.plan)
    expect(implicit.basePlan).toEqual(explicit.basePlan)

    const dp = solvePullPlanner(opts, { solver: 'dp', maxStates: 50000, maxNodes: 500000 })
    expect(dp.plan.totalScore).toBe(independent.best.score)
    expect(dp.plan.totalSpent).toBe(independent.best.spent)
    expect(dp.plan.bounds).toMatchObject({
      lowerBound: independent.best.score, upperBound: independent.best.score, exact: true,
    })
    expect(dp.basePlan).toBe(dp.plan)

    let oracleCalls = 0
    const guarded: TeamOracle = {
      candidates: (room, holdings) => { oracleCalls++; return opts.oracle.candidates(room, holdings) },
    }
    expect(() => solvePullPlanner(
      { ...opts, oracle: guarded },
      { solver: 'dp', withLns: true, maxStates: 50000, maxNodes: 500000 },
    )).toThrow(/solver=dp.*withLns|withLns.*solver=dp/)
    expect(oracleCalls).toBe(0)
  })

  it('base 与全部 LOO 反事实同走 DP，点区间覆盖独立穷举真值', () => {
    const opts = benchmarkOptions(2)
    const full = bruteSolve(opts)
    const result = solvePullPlanner(opts, {
      solver: 'dp', withVcg: true, maxStates: 50000, maxNodes: 500000,
    })
    expect(result.plan.totalScore).toBe(full.best.score)
    expect(result.plan.totalSpent).toBe(full.best.spent)
    expect(result.values).toHaveLength(opts.cards.length)
    for (const card of opts.cards) {
      const restricted: PlannerDpOptions = {
        ...opts,
        cards: opts.cards.map(c => c.agentId === card.agentId ? { ...c, windowStart: '9999-12-31' } : c),
      }
      const without = bruteSolve(restricted)
      const truth = full.best.score - without.best.score
      const value = result.values.find(v => v.agentId === card.agentId)
      expect(value, card.agentId).toBeDefined()
      expect(value!.rawGap, card.agentId + ' 同 solver 点读数').toBe(truth)
      expect(value!.interval, card.agentId + ' 覆盖独立真值').toMatchObject({
        lowerBound: truth, upperBound: truth, rawGap: truth, exact: true, searchInconsistent: false,
      })
    }
  })

  it.each([false, true])('beam/LNS(withLns=%s) 生产紧 UB 与 LOO 区间覆盖独立 OPT', withLns => {
    const opts = benchmarkOptions(2)
    const full = bruteSolve(opts)
    const result = solvePullPlanner(opts, {
      solver: 'beam', withLns, withVcg: true, upperBound: { maxOracleCalls: 192 },
    })
    expect(!!result.lns).toBe(withLns)
    expect(result.upperBound).toMatchObject({
      complete: true, certificate: 'all-holdings', oracleCalls: 192, requiredOracleCalls: 192,
    })
    const upperBound = result.upperBound!.upperBound
    expect(upperBound).toBeLessThan(3 * 60000)
    for (const plan of [result.basePlan, result.plan]) {
      expect(plan.bounds).toMatchObject({ lowerBound: plan.totalScore, upperBound })
      expect(plan.totalScore).toBeLessThanOrEqual(full.best.score)
      expect(full.best.score).toBeLessThanOrEqual(upperBound)
    }
    for (const card of opts.cards) {
      const restricted: PlannerDpOptions = {
        ...opts,
        cards: opts.cards.map(c => c.agentId === card.agentId ? { ...c, windowStart: '9999-12-31' } : c),
      }
      const truth = full.best.score - bruteSolve(restricted).best.score
      const interval = result.values.find(v => v.agentId === card.agentId)!.interval
      expect(interval.lowerBound, card.agentId + ' LOO 下界').toBeLessThanOrEqual(truth)
      expect(interval.upperBound, card.agentId + ' LOO 上界').toBeGreaterThanOrEqual(truth)
    }
  })

  it('生产 DP 的状态/节点预算耗尽原样显式失败，绝不退回 beam', () => {
    for (const budget of [{ maxStates: 0 }, { maxNodes: 0 }]) {
      let failure: unknown
      try {
        solvePullPlanner(benchmarkOptions(2), { solver: 'dp', ...budget })
      } catch (error) {
        failure = error
      }
      expect(failure).toBeInstanceOf(PlannerDpError)
      expect((failure as PlannerDpError).code).toBe('budgetExhausted')
      expect((failure as PlannerDpError).budgetExhausted).toBe(true)
      expect((failure as PlannerDpError).message).toContain(Object.keys(budget)[0])
    }
  })
})

describe('pullPlannerDp · 显式预算失败', () => {
  it('maxStates 少一个就抛 budgetExhausted；足额时逐位复现精确结果', () => {
    const opts = benchmarkOptions(2)
    const full = planPullStrategyDp(opts)
    const limit = full.dpStats.states - 1
    let failure: unknown
    try {
      planPullStrategyDp({ ...opts, maxStates: limit })
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(PlannerDpError)
    const error = failure as PlannerDpError
    expect(error.code).toBe('budgetExhausted')
    expect(error.budgetExhausted).toBe(true)
    expect(error.message).toContain('budgetExhausted')
    expect(error.stats.states).toBe(limit)
    expect(error.stats.nodes).toBeGreaterThan(0)

    const exact = planPullStrategyDp({ ...opts, maxStates: full.dpStats.states })
    expect(exact).toEqual(full)
  })

  it('maxNodes 在根组合生成阶段硬停，足额时结果逐位一致', () => {
    const opts = benchmarkOptions(2)
    const full = planPullStrategyDp(opts)
    let failure: unknown
    try {
      planPullStrategyDp({ ...opts, maxNodes: 1 })
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(PlannerDpError)
    const error = failure as PlannerDpError
    expect(error.message).toContain('maxNodes=1')
    expect(error.stats.nodes).toBe(1)
    expect(error.stats.oracleCalls).toBe(0) // 尚未开始求值就止住组合爆炸
    expect(planPullStrategyDp({ ...opts, maxNodes: full.dpStats.nodes })).toEqual(full)
  })

  it('非法状态预算直接报错，不退成无限制或近似搜索', () => {
    expect(() => planPullStrategyDp(options({ maxStates: -1 }))).toThrow(RangeError)
    expect(() => planPullStrategyDp(options({ maxStates: 1.5 }))).toThrow(RangeError)
    expect(() => planPullStrategyDp(options({ maxStates: 0 }))).toThrowError(/budgetExhausted/)
    expect(() => planPullStrategyDp(options({ maxNodes: -1 }))).toThrow(RangeError)
    expect(() => planPullStrategyDp(options({ maxNodes: 1.5 }))).toThrow(RangeError)
    expect(() => planPullStrategyDp({ ...benchmarkOptions(2), maxNodes: 0 })).toThrowError(/budgetExhausted/)
  })
})
