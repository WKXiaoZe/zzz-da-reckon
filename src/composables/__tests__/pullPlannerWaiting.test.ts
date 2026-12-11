/** 两期真实引擎反例：对照独立枚举购买轨迹及不重叠组队，不用生产求解器造预期。 */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { buildPlannerCards, buildPlannerPeriods, createEngineOracle, runPullPlanner } from '@/composables/pullPlannerEngine'
import { PURCHASE_LADDER, type PlannerPeriod, type PlannerResult, type PlannedPurchase, type TeamOracle } from '@/composables/pullPlanner'
import type { PlannerDpResult } from '@/composables/pullPlannerDp'
import { CINEMA_GOLD_FILM, WEAPON_GOLD_FILM } from '@/data/filmEconomy'
import { setupHarness } from '@/test/harness'
import type { BossPresetFile } from '@/types/bossPreset'

const periodsSpec = [['69023', '2025-10-31'], ['69024', '2025-11-14']]
//受控反例：保留真实房间与伤害管线，只提高首期 HP，使本期小幅收益不压倒后期机会成本。
const rootHpScale = 100
const windows = [
  { agentId: '1451', windowStart: '2025-10-15', windowEnd: '2025-11-05' },
  { agentId: '1051', windowStart: '2025-11-05', windowEnd: '2025-11-26' },
]
// runPullPlanner只接纳 windowStart >= startDate 的未持有卡，故起点必须在第一张首 UP 日。
const origin = windows[0]!.windowStart
const free = ['1021', '1031', '1141']
const cardIds = windows.map(w => w.agentId)
const bank = CINEMA_GOLD_FILM
const totalCost = [0, ...PURCHASE_LADDER.map(r => (1 + r.cinema) * CINEMA_GOLD_FILM + r.refine * WEAPON_GOLD_FILM)]

type Step = { purchases: PlannedPurchase[]; before: number; after: number; score: number }
const spentOf = (p: readonly PlannedPurchase[]) => p.reduce((n, x) => n + x.cost, 0)
const key = (p: readonly PlannedPurchase[]) => p.map(x => x.agentId + ':' + x.tier).join('+') || 'save'
const traceOf = (steps: PlannerResult['steps']): Step[] => steps.map(step => ({
  purchases: step.purchases, before: step.bankBefore, after: step.bankAfter, score: step.assignment.totalScore,
}))

/** 穷举生产 oracle 的候选快照：逐房选空或一队，唯一约束是三人不可跨房重复。 */
function roomScore(oracle: TeamOracle, period: PlannerPeriod, holdings: Record<string, number>): number {
  const rooms = period.bosses.map(room => oracle.candidates(room, holdings))
  function choose(index: number, used: readonly string[], score: number): number {
    if (index === rooms.length) return score
    let best = choose(index + 1, used, score)
    for (const row of rooms[index]!) {
      if (!row.team.some(id => used.includes(id))) {
        best = Math.max(best, choose(index + 1, [...used, ...row.team], score + row.score))
      }
    }
    return best
  }
  return choose(0, [], 0)
}

/**逐期枚举两张卡的目标档位笛卡尔积，按窗口和银行淘汰非法组合；不做缓存/剪枝。 */
function enumerate(oracle: TeamOracle, periods: PlannerPeriod[]) {
  const leaves: { steps: Step[]; q: number; spent: number }[] = []
  function walk(periodIndex: number, a: number, b: number, balance: number, steps: Step[]) {
    const period = periods[periodIndex]
    if (!period) {
      leaves.push({ steps, q: steps.reduce((n, s) => n + s.score, 0), spent: bank - balance })
      return
    }
    const tiers = [a, b]
    const max = (i: number) => {
      const { windowStart, windowEnd } = windows[i]!
      return period.date >= windowStart && period.date < windowEnd ? totalCost.length - 1 : tiers[i]!
    }
    for (let x = a; x <= max(0); x++) for (let y = b; y <= max(1); y++) {
      const cost = totalCost[x]! - totalCost[a]! + totalCost[y]! - totalCost[b]!
      if (cost > balance) continue
      const purchases = [x, y].flatMap((target, i) => Array.from({ length: target - tiers[i]! }, (_, k) => {
        const tier = tiers[i]! + k + 1
        return { agentId: cardIds[i]!, tier, cost: totalCost[tier]! - totalCost[tier - 1]! }
      }))
      const holdings = Object.fromEntries([[cardIds[0]!, x], [cardIds[1]!, y]].filter(([, t]) => t !== 0))
      const score = roomScore(oracle, period, holdings)
      walk(periodIndex + 1, x, y, balance - cost, [...steps, { purchases, before: balance, after: balance - cost, score }])
    }
  }
  walk(0, 0, 0, bank, [])
  return leaves.sort((x, y) => y.q - x.q || x.spent - y.spent)
}

it('runPullPlanner：同一真实引擎输入下，留到下一期严格胜过现在买', async () => {
  const { config } = await setupHarness(['', '', ''], { productionBasicWeights: true })
  const { bosses } = JSON.parse(readFileSync(new URL('../../../public/static/boss-presets.json', import.meta.url), 'utf8')) as BossPresetFile
  const periodIds = periodsSpec.map(([id]) => id)
  const allBosses = bosses.map(b => ({
    ...b,
    phases: b.phases.filter(p => periodIds.includes(p.phaseId)).map(p =>
      p.phaseId === '69023' ? { ...p, hp: p.hp * rootHpScale } : p),
  })).filter(b => b.phases.length)
  const opts = {
    allBosses, boss: allBosses[0]!, allAgentIds: free, onlyAgents: cardIds, preset: 'fresh',
    startDate: origin, maxPeriods: 2, initialBank: bank, filmPerVersion: 0,
  } as const
  const periods = buildPlannerPeriods(allBosses)
  expect(periods.map(p => [p.id, p.date])).toEqual(periodsSpec)
  expect(periods.map(p => p.bosses.length)).toEqual([3, 3])
  expect(buildPlannerCards('fresh', origin).filter(c => cardIds.includes(c.agentId)).map(c => ({
    agentId: c.agentId, windowStart: c.windowStart, windowEnd: c.windowEnd,
  }))).toEqual([...windows].sort((a, b) => Number(a.agentId) - Number(b.agentId)))

  const beam = await withAnalysisScenario(scenario => runPullPlanner({ ...opts, scenario }), config)
  const exact = await withAnalysisScenario(scenario => runPullPlanner({ ...opts, scenario, solver: 'dp' }), config)
  const brute = await withAnalysisScenario(scenario => {
    const engine = createEngineOracle({ scenario, bosses: allBosses, candidatePool: [...free, ...cardIds] })
    return { paths: enumerate(engine.oracle, periods), stats: engine.stats() }
  }, config)
  const roots = new Map<string, (typeof brute.paths)[number]>()
  for (const path of brute.paths) {
    const root = key(path.steps[0]!.purchases)
    if (!roots.has(root)) roots.set(root, path)
  }
  const dp = exact.plan as PlannerDpResult
  if (process.env.PLANNER_WAITING_PROBE === '1') {
    const summarize = (plan: PlannerResult) => ({
      steps: traceOf(plan.steps), q: plan.totalScore, spent: plan.totalSpent, bank: plan.finalBank, bounds: plan.bounds,
    })
    console.log('PLANNER_WAITING ' + JSON.stringify({
      bank, totalCost, rootHpScale, periods, beam: summarize(beam.plan), dp: summarize(dp),
      dpRoots: dp.rootOptions?.map(r => ({ root: key(r.purchases), q: r.q, spent: r.spent, cost: r.cost, steps: traceOf(r.steps) })),
      engineEvaluations: [beam.stats.evaluations, exact.stats.evaluations, brute.stats.evaluations], brute: brute.paths,
    }))
  }

  expect(brute.paths.map(p => p.steps.map(s => key(s.purchases)).join('/')).sort()).toEqual([
    '1451:1/save', 'save/1051:1', 'save/save',
  ])
  expect(roots.get('1451:1')!.steps[0]!.score).toBeGreaterThan(roots.get('save')!.steps[0]!.score)
  expect(roots.get('save')!.q).toBeGreaterThan(roots.get('1451:1')!.q)
  expect(beam.plan).not.toHaveProperty('dpStats')
  expect(dp.status).toBe('optimal')
  expect(dp.bounds).toMatchObject({ exact: true })
  expect(dp.rootOptions).toHaveLength(roots.size)
  expect(new Set(dp.rootOptions.map(r => key(r.purchases)))).toEqual(new Set(roots.keys()))
  for (const root of dp.rootOptions) {
    const truth = roots.get(key(root.purchases))!
    expect(root.q).toBeCloseTo(truth.q, 8)
    expect(root.spent).toBe(truth.spent)
    expect(root.cost).toBe(spentOf(truth.steps[0]!.purchases))
    expect(traceOf(root.steps)).toEqual(truth.steps)
    expect(root.deltaBuyNow).toBeCloseTo(truth.q - roots.get('save')!.q, 8)
  }
  for (const plan of [beam.plan, dp]) {
    const path = brute.paths.find(p => p.steps.every((s, i) => key(s.purchases) === key(plan.steps[i]?.purchases ?? [])))!
    expect(path).toBeDefined()
    expect(traceOf(plan.steps)).toEqual(path.steps)
    expect(plan.totalScore).toBeCloseTo(path.q, 8)
    expect(plan.totalSpent).toBe(path.spent)
    expect(plan.finalBank).toBe(bank - path.spent)
  }
  expect(dp.totalScore).toBeCloseTo(brute.paths[0]!.q, 8)
  expect(traceOf(dp.steps)).toEqual(brute.paths[0]!.steps)
  expect([beam.stats, exact.stats, brute.stats].every(stats => stats.evaluations > 0)).toBe(true)
}, 180_000)
