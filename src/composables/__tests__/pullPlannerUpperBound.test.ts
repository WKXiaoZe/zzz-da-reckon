import { describe, expect, it } from 'vitest'
import { DEADLY_ASSAULT_SCORE_CAP } from '@/data/deadlyAssaultScore'
import {
  nextPurchase, pickPeriodAssignment, planPullStrategy, tierCost, versionFilmGrants,
  type PlannedPurchase, type PlannerCard, type PlannerOptions, type TeamOracle,
} from '@/composables/pullPlanner'
import { enumeratePlannerUpperBound, plannerScoreCapUpperBound } from '@/composables/pullPlannerUpperBound'
import { solvePullPlanner } from '@/composables/pullPlannerSolver'

const room = { bossId: 'b', phaseId: 'p', bossName: 'Boss', hp: 1 }
const period = { id: 'p', label: 'P', date: '2026-01-01', bosses: [room] }
const card = { agentId: 'A', windowStart: '2026-01-01', windowEnd: null }

function options(oracle: TeamOracle, over: Partial<PlannerOptions> = {}): PlannerOptions {
  return {
    cards: [card], periods: [period], startDate: '2026-01-01', initialBank: tierCost(1),
    filmPerVersion: 0, versionStartDates: [], beamWidth: 8, oracle, ...over,
  }
}

describe('pullPlannerUpperBound · 全持有档可证上界', () => {
  it('非单调 oracle：只测满档会低于 OPT，全档枚举仍覆盖且收紧 cap', () => {
    const scoreByTier = [0, 50000, 20000, 10000]
    const oracle: TeamOracle = {
      candidates: (_room, holdings) => [{
        team: ['A', 'f1', 'f2'], score: scoreByTier[holdings.A ?? 0],
      }],
    }
    const opts = options(oracle)
    const opt = planPullStrategy(opts)
    expect(opt.totalScore).toBe(50000)
    const naiveFullTier = Math.max(...oracle.candidates(room, { A: 3 }).map(c => c.score))
    expect(naiveFullTier).toBe(10000)
    expect(naiveFullTier).toBeLessThan(opt.totalScore) // 否决“满档一定覆盖”的反例
    const ub = enumeratePlannerUpperBound(opts, { maxOracleCalls: 4 })
    expect(ub).toMatchObject({
      upperBound: 50000, complete: true, certificate: 'all-holdings',
      states: 4, oracleCalls: 4, requiredOracleCalls: 4,
    })
    expect(ub.upperBound).toBeGreaterThanOrEqual(opt.totalScore)
    expect(ub.upperBound).toBeLessThan(plannerScoreCapUpperBound(opts))
  })

  it('预算不足在求值前退回 cap，不把 max-seen 当上界', () => {
    const oracle: TeamOracle = { candidates: () => [{ team: ['A', 'f1', 'f2'], score: 12345 }] }
    const opts = options(oracle, { cards: [card, { ...card, agentId: 'B' }] })
    let calls = 0
    const counting: TeamOracle = { candidates: (r, h) => { calls++; return oracle.candidates(r, h) } }
    const ub = enumeratePlannerUpperBound({ ...opts, oracle: counting }, { maxOracleCalls: 15 })
    expect(calls).toBe(0)
    expect(ub).toMatchObject({
      upperBound: DEADLY_ASSAULT_SCORE_CAP, complete: false, certificate: 'score-cap',
      states: 0, oracleCalls: 0, requiredOracleCalls: 16,
    })
  })

  it('初始持有以下的向量不枚举；多期多房忽略冲突形成合法松弛且结果确定', () => {
    const oracle: TeamOracle = {
      candidates: (r, h) => [{ team: ['A', 'f1', 'f2'], score: (h.A ?? 0) * 100 + r.bossId.length }],
    }
    const secondRoom = { ...room, bossId: 'bb' }
    const later = { ...period, id: 'p2', date: '2026-01-02', bosses: [room, secondRoom] }
    const opts = options(oracle, {
      cards: [{ ...card, initialTier: 2 }], periods: [period, later], initialBank: 0,
    })
    const a = enumeratePlannerUpperBound(opts, { maxOracleCalls: 6 })
    const b = enumeratePlannerUpperBound(opts, { maxOracleCalls: 6 })
    expect(a).toEqual(b)
    expect(a).toMatchObject({ complete: true, states: 4, oracleCalls: 6, requiredOracleCalls: 6 })
    expect(a.upperBound).toBe(301 + 301 + 302)
    expect(plannerScoreCapUpperBound(opts)).toBe(3 * DEADLY_ASSAULT_SCORE_CAP)
  })

  it('越界初始档与 beam 同口径：4 档 OPT=400 时 UB 不得钳成 300', () => {
    const opts = options({ candidates: (_r, h) => [{ team: ['A', 'f1', 'f2'], score: (h.A ?? 0) * 100 }] }, {
      cards: [{ ...card, initialTier: 4 }], initialBank: 0,
    })
    expect(planPullStrategy(opts).totalScore).toBe(400)
    const ub = enumeratePlannerUpperBound(opts, { maxOracleCalls: 1 })
    expect(ub).toMatchObject({
      upperBound: 400, complete: true, certificate: 'all-holdings',
      states: 1, oracleCalls: 1, requiredOracleCalls: 1,
    })
    const solved = solvePullPlanner(opts, { upperBound: { maxOracleCalls: 1 } })
    expect(solved.plan.bounds).toMatchObject({ lowerBound: 400, upperBound: 400 })
  })

  it('NaN 求值预算显式拒绝，不能绕过求值前预算门', () => {
    let calls = 0
    const opts = options({ candidates: () => { calls++; return [] } })
    expect(() => enumeratePlannerUpperBound(opts, { maxOracleCalls: NaN })).toThrow(RangeError)
    expect(calls).toBe(0)
  })

  it('起点过滤与空期：无活跃房间时 UB=0 且完整', () => {
    const opts = options({ candidates: () => [] }, { startDate: '2026-02-01' })
    expect(enumeratePlannerUpperBound(opts, { maxOracleCalls: 0 })).toMatchObject({
      upperBound: 0, complete: true, states: 0, oracleCalls: 0, requiredOracleCalls: 0,
    })
  })
})

describe('pullPlannerUpperBound · 独立购买树小实例对拍', () => {
  function bruteOpt(opts: PlannerOptions): { score: number; spent: number } {
    const periods = opts.periods.filter(p => p.date >= opts.startDate)
    const grants = versionFilmGrants(periods, opts.versionStartDates, opts.filmPerVersion, opts.startDate)
    const initial: Record<string, number> = {}
    for (const c of opts.cards) if ((c.initialTier ?? 0) > 0) initial[c.agentId] = c.initialTier!
    let best = { score: -Infinity, spent: Infinity }
    const actions = (date: string, holdings: Record<string, number>, bank: number) => {
      const out: Array<{ holdings: Record<string, number>; bank: number; purchases: PlannedPurchase[] }> = []
      const rec = (start: number, h: Record<string, number>, b: number, purchases: PlannedPurchase[]) => {
        out.push({ holdings: h, bank: b, purchases })
        for (let i = start; i < opts.cards.length; i++) {
          const np = nextPurchase(opts.cards[i], h[opts.cards[i].agentId] ?? 0, date)
          if (!np || np.cost > b) continue
          rec(i, { ...h, [opts.cards[i].agentId]: np.tier }, b - np.cost,
            [...purchases, { agentId: opts.cards[i].agentId, tier: np.tier, cost: np.cost }])
        }
      }
      rec(0, holdings, bank, [])
      return out
    }
    const walk = (index: number, holdings: Record<string, number>, bank: number, score: number, spent: number) => {
      if (index === periods.length) {
        if (score > best.score || (score === best.score && spent < best.spent)) best = { score, spent }
        return
      }
      const period = periods[index]
      opts.onPeriod?.(period)
      for (const a of actions(period.date, holdings, bank + grants[index])) {
        const assignment = pickPeriodAssignment(opts.oracle, period, a.holdings)
        const cost = a.purchases.reduce((sum, p) => sum + p.cost, 0)
        walk(index + 1, a.holdings, a.bank, score + assignment.totalScore, spent + cost)
      }
    }
    walk(0, initial, opts.initialBank, 0, 0)
    return best
  }

  function hash(text: string): number {
    let h = 2166136261
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
    return h >>> 0
  }

  it('12 个非单调种子：全档 UB 全部覆盖独立 OPT，且都紧于 cap', () => {
    const cards: PlannerCard[] = [card, { ...card, agentId: 'B' }]
    const rooms = [room, { ...room, bossId: 'other' }]
    const periods = [
      { ...period, bosses: rooms },
      { ...period, id: 'p2', date: '2026-01-02', bosses: rooms },
    ]
    let checked = 0
    let maxSlack = 0
    for (let seed = 1; seed <= 12; seed++) {
      const oracle: TeamOracle = {
        candidates: (r, h) => {
          const held = cards.map(c => c.agentId).filter(id => (h[id] ?? 0) > 0)
          const free = ['f0', 'f1', 'f2'].filter(id => !held.includes(id))
          const team = [...held, ...free].slice(0, 3) as [string, string, string]
          const tiers = cards.map(c => h[c.agentId] ?? 0).join(',')
          return [{ team, score: hash(seed + '|' + r.bossId + '|' + tiers) % 59000 }]
        },
      }
      const opts = options(oracle, { cards, periods, initialBank: 25000 })
      const opt = bruteOpt(opts)
      const ub = enumeratePlannerUpperBound(opts, { maxOracleCalls: 64 })
      expect(ub.complete).toBe(true)
      expect(ub.oracleCalls).toBe(64)
      expect(ub.upperBound).toBeGreaterThanOrEqual(opt.score)
      expect(ub.upperBound).toBeLessThan(plannerScoreCapUpperBound(opts))
      checked++
      maxSlack = Math.max(maxSlack, ub.upperBound - opt.score)
    }
    console.info('[pullPlannerUpperBound] seeds=' + checked + ' oracleCalls/seed=64 max(UB-OPT)=' + maxSlack)
    expect(checked).toBe(12)
  })
})
