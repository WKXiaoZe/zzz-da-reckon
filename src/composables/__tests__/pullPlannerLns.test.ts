/**
 * DC-LNS（`pullPlannerLns`）判据：纯逻辑、假 oracle 注入，不碰引擎。
 *
 * 钉住四件事：
 * 1. **重放与 beam 同账**：incumbent 轨迹回放后总分/银行/持有集与 `planPullStrategy` 逐位相同——
 *    这是「LNS 的分数与 beam 可比」的全部前提。
 * 2. **单调不劣**：任何邻域都不许把 incumbent 改差（穷举多组窗口 × 多种子）。
 * 3. **真能补窄 beam 的漏**：两期陷阱夹具上 beam(1) 得 10000，DC-LNS 从同一个 incumbent 出发补到 50000。
 * 4. **依赖闭包**：窗口与某卡购买期部分相交 ⇒ 该卡全部购买期被拉进修复集（freeze set ⊆ D）；
 *    全在窗口外的卡才是可冻结的。
 */
import { describe, expect, it } from 'vitest'
import {
  computeCardValuesVcg,
  planPullStrategy,
  tierCost,
  type PlannerBossRoom,
  type PlannerCard,
  type PlannerOptions,
  type PlannerPeriod,
  type TeamOracle,
} from '@/composables/pullPlanner'
import {
  allWindows,
  buildCardClusters,
  curateNeighbourhood,
  improveWithLns,
  replayPlan,
  scheduleOf,
} from '@/composables/pullPlannerLns'

const DAY = 86400000
function date(offsetDays: number): string {
  return new Date(Date.UTC(2026, 0, 1) + offsetDays * DAY).toISOString().slice(0, 10)
}

function bossRoom(hp: number, id = 'B1'): PlannerBossRoom {
  return { bossId: id, phaseId: id + '-p', bossName: 'Boss' + id, hp }
}

function period(dayOffset: number, hps: number[], id = 'P' + dayOffset): PlannerPeriod {
  return {
    id,
    label: id,
    date: date(dayOffset),
    bosses: hps.map((hp, i) => bossRoom(hp, id + '-' + (i + 1))),
  }
}

function card(no: number, windowDay: number, initialTier = 0, windowEndDay: number | null = null): PlannerCard {
  return {
    agentId: 'A' + no,
    windowStart: date(windowDay),
    windowEnd: windowEndDay === null ? null : date(windowEndDay),
    ...(initialTier ? { initialTier: initialTier as never } : {}),
  }
}

/** 分数只由「持有集 + 房号」决定，便于手算期望值 */
function simpleOracle(score: (held: Record<string, number>, room: string) => number): TeamOracle {
  return {
    candidates(room: PlannerBossRoom, holdings: Record<string, number>) {
      const out: Array<{ team: [string, string, string]; score: number }> = []
      const held = Object.keys(holdings).filter(k => holdings[k] > 0).sort()
      for (let i = 0; i < held.length; i++) {
        for (let j = i + 1; j < held.length; j++) {
          for (let k = j + 1; k < held.length; k++) {
            const team: [string, string, string] = [held[i], held[j], held[k]]
            out.push({ team, score: score(holdings, room.bossId) })
          }
        }
      }
      return out.sort((a, b) => b.score - a.score)
    },
  }
}

function opts(over: Partial<PlannerOptions> = {}): PlannerOptions {
  return {
    cards: [],
    periods: [],
    startDate: date(0),
    initialBank: 0,
    filmPerVersion: 25000,
    versionStartDates: Array.from({ length: 12 }, (_, i) => date(i * 14)),
    beamWidth: 8,
    oracle: simpleOracle(() => 0),
    ...over,
  }
}

/**
 * 陷阱夹具（与 `pullPlanner.test` 的零价值三态同构）：两期、预算只够一张。
 * A1 在 P0 值 10000、A2 在 P1 值 50000 ⇒ 最优是「P0 先买 A2」得 50000；
 * 窄 beam(1) 只会先试 A1（P0 当期分更高）⇒ 卡在 10000。
 */
function trapOptions(beamWidth: number): PlannerOptions {
  return opts({
    cards: [card(1, 0), card(2, 0)],
    periods: [period(0, [80000], 'P0'), period(14, [80000], 'P1')],
    initialBank: 15000,
    filmPerVersion: 0,
    beamWidth,
    oracle: {
      candidates: (b, h) => {
        const out: Array<{ team: [string, string, string]; score: number }> = [
          { team: ['f0', 'f1', 'f2'], score: 0 },
        ]
        if (h.A1) out.push({ team: ['A1', 'f1', 'f2'], score: b.bossId.startsWith('P0') ? 10000 : 0 })
        if (h.A2) out.push({ team: ['A2', 'f1', 'f2'], score: b.bossId.startsWith('P0') ? 0 : 50000 })
        return out.sort((x, y) => y.score - x.score)
      },
    },
  })
}

describe('replayPlan · 与 beam 同账（全部前提）', () => {
  it('incumbent 轨迹回放：总分 / 终态银行 / 持有集 / 花费与 beam 逐位相同', () => {
    const o = opts({
      cards: [card(1, 0), card(2, 10), card(3, 20)],
      periods: [period(0, [80000, 80000]), period(14, [80000, 80000]), period(28, [80000, 80000])],
      initialBank: 40000,
      oracle: simpleOracle((h, room) => {
        const sum = Object.values(h).reduce((a, b) => a + b, 0)
        return Math.min(20000, sum * 1000) + (room.endsWith('1') ? 0 : 100)
      }),
    })
    const base = planPullStrategy(o)
    const replayed = replayPlan(o, scheduleOf(base))
    expect(replayed.feasible).toBe(true)
    expect(replayed.score).toBe(base.totalScore)
    expect(replayed.finalBank).toBe(base.finalBank)
    expect(replayed.totalSpent).toBe(base.totalSpent)
    expect(replayed.holdings).toEqual(base.holdings)
    expect(replayed.steps.map(s => s.purchases)).toEqual(base.steps.map(s => s.purchases))
  })

  it('非法轨迹判不可行：跳过阶梯 / 超预算 / 窗口外购买', () => {
    const base = opts({
      cards: [card(1, 0)],
      periods: [period(0, [80000]), period(14, [80000])],
      initialBank: 20000,
    })
    const o = opts({
      cards: [card(1, 0)],
      periods: [period(0, [80000]), period(14, [80000])],
      initialBank: 20000,
    })
    void base
    // 直接跳到满配档 = 非法（必须逐档）
    const skipLadder = replayPlan(o, [[{ agentId: 'A1', tier: 3, cost: 0 }], []])
    expect(skipLadder.feasible).toBe(false)
    // 买不起
    const poor = replayPlan(opts({ ...o, initialBank: 1 }), [[{ agentId: 'A1', tier: 1, cost: 0 }], []])
    expect(poor.feasible).toBe(false)
    // 窗口之外（第 14 天窗口已关）
    const closed = replayPlan(
      opts({ ...o, cards: [card(1, 0, 0, 1)] }),
      [[], [{ agentId: 'A1', tier: 1, cost: 0 }]],
    )
    expect(closed.feasible).toBe(false)
  })
})

describe('依赖闭包（freeze set ⊆ D）', () => {
  it('同卡跨期：窗口碰到它的任一期 ⇒ 全部购买期都进修复集，且列为 pulled', () => {
    const plan = {
      steps: [
        { purchases: [{ agentId: 'A1', tier: 1, cost: tierCost(1) }] },
        { purchases: [{ agentId: 'A2', tier: 1, cost: tierCost(1) }] },
        { purchases: [{ agentId: 'A1', tier: 2, cost: tierCost(2) }] },
      ],
    } as never
    const clusters = buildCardClusters(plan)
    expect(clusters.find(c => c.agentId === 'A1')!.periods).toEqual([0, 2])
    const hood = curateNeighbourhood(plan, [0])
    expect(hood.repairPeriods).toEqual([0, 2])
    expect(hood.pulledCards).toEqual(['A1'])
    expect(hood.frozenCards).toEqual(['A2'])
  })

  it('窗口整段包含某卡的全部购买期 ⇒ 该卡不是 pulled（无需外扩）', () => {
    const plan = {
      steps: [
        { purchases: [{ agentId: 'A1', tier: 1, cost: 0 }] },
        { purchases: [{ agentId: 'A1', tier: 2, cost: 0 }] },
        { purchases: [] },
      ],
    } as never
    const hood = curateNeighbourhood(plan, [0, 1])
    expect(hood.repairPeriods).toEqual([0, 1])
    expect(hood.pulledCards).toEqual([])
  })

  it('窗口下标越界被裁掉；空窗口 ⇒ 无可修复期', () => {
    const plan = { steps: [{ purchases: [] }, { purchases: [] }] } as never
    expect(curateNeighbourhood(plan, [5]).repairPeriods).toEqual([])
    expect(curateNeighbourhood(plan, [-1, 0]).repairPeriods).toEqual([0])
  })

  it('allWindows：长度 1/2 在 3 期上分别 3 / 2 个窗口', () => {
    expect(allWindows(3, [1])).toEqual([[0], [1], [2]])
    expect(allWindows(3, [2])).toEqual([[0, 1], [1, 2]])
    expect(allWindows(0, [1, 2])).toEqual([])
  })
})

describe('DC-LNS · 单调性与真增益', () => {
  it('★ 补窄 beam 的漏：beam(1)=10000 → DC-LNS 补到 50000（且不重复计分）', () => {
    const o = trapOptions(1)
    const base = planPullStrategy(o)
    expect(base.totalScore).toBe(10000) // 前提：窄 beam 真的卡住
    const refined = improveWithLns(o, base, { iterations: 12 })
    expect(refined.plan.totalScore).toBe(50000)
    expect(refined.plan.totalScore).toBeGreaterThan(base.totalScore)
    expect(refined.plan.totalSpent).toBe(tierCost(1)) // 只买了一张
    expect(refined.stats.accepted).toBeGreaterThan(0)
    // 已经最优的 incumbent 不该再被改动
    const wide = planPullStrategy(trapOptions(8))
    expect(wide.totalScore).toBe(50000)
    const noop = improveWithLns(trapOptions(8), wide, { iterations: 12 })
    expect(noop.plan.totalScore).toBe(50000)
  })

  it('单调不劣（穷举窗口 × 种子）：任何邻域都不会把 incumbent 改差', () => {
    const o = opts({
      cards: [card(1, 0), card(2, 0), card(3, 7), card(4, 7)],
      periods: [
        period(0, [50000, 50000]),
        period(14, [60000, 60000]),
        period(28, [70000, 70000]),
      ],
      initialBank: 55000,
      oracle: simpleOracle((h, room) => {
        const held = Object.keys(h).filter(k => h[k] > 0).length
        const tierSum = Object.values(h).reduce((a, b) => a + b, 0)
        return held * 400 + tierSum * 1500 + (room.endsWith('1') ? 0 : 50)
      }),
    })
    const base = planPullStrategy(o)
    for (const seed of [1, 2, 3, 5, 8, 13]) {
      const r = improveWithLns(o, base, { iterations: 10, seed })
      expect(r.plan.totalScore).toBeGreaterThanOrEqual(base.totalScore)
    }
  })

  it('预算守恒：修复后的银行轨迹非负、花费 = 各期购买和', () => {
    const o = opts({
      cards: [card(1, 0), card(2, 0)],
      periods: [period(0, [80000], 'P0'), period(14, [80000], 'P1')],
      initialBank: 15000,
      filmPerVersion: 0,
    })
    const base = planPullStrategy(o)
    const r = improveWithLns(o, base, { iterations: 8 })
    let prev = o.initialBank
    for (const st of r.plan.steps) {
      expect(st.bankBefore).toBeGreaterThanOrEqual(prev)
      expect(st.bankAfter).toBe(st.bankBefore - st.purchases.reduce((a, p) => a + p.cost, 0))
      expect(st.bankAfter).toBeGreaterThanOrEqual(0)
      prev = st.bankAfter
    }
    const spent = r.plan.steps.flatMap(s => s.purchases).reduce((a, p) => a + p.cost, 0)
    expect(spent).toBe(r.plan.totalSpent)
    expect(r.plan.finalBank).toBe(prev)
  })

  it('空计划 / 零期：不抛错、原样返回', () => {
    const o = opts({ cards: [card(1, 0)], periods: [] })
    const base = planPullStrategy(o)
    expect(base.steps).toHaveLength(0)
    const r = improveWithLns(o, base, { iterations: 4 })
    expect(r.plan.totalScore).toBe(0)
    expect(r.stats.iterations).toBe(0)
  })

  it('VCG 走同一精修器：禁购反事实也被 LNS 修过，不再把搜索差异当成价值', () => {
    const o = trapOptions(1)
    const vcgPlain = computeCardValuesVcg(o, planPullStrategy(o))
    const refinedBase = improveWithLns(o, planPullStrategy(o), { iterations: 12 }).plan
    expect(refinedBase.totalScore).toBe(50000)
    const vcgRefined = computeCardValuesVcg(o, refinedBase, opts2 => {
      const b = planPullStrategy(opts2)
      return improveWithLns(opts2, b, { iterations: 12 }).plan
    })
    // 未精修时 A2 的价值被窄 beam 低估（A1 占预算得 10000，禁 A1 反而 50000 ⇒ 负差）
    const plainA1 = vcgPlain.find(v => v.agentId === 'A1')!
    expect(plainA1.searchInconsistent).toBe(true)
    // 精修后 incumbent 已是最优 ⇒ 禁购不可能更好（反事实不等式成立）
    for (const v of vcgRefined) {
      expect(v.searchInconsistent).toBe(false)
      expect(v.rawGap).toBeGreaterThanOrEqual(0)
    }
    expect(vcgRefined.find(v => v.agentId === 'A2')!.value).toBeGreaterThan(0)
  })
})

/**
 * 次要目标（弱梯度）：**同分时最小化菲林冗余消耗**。
 *
 * 为什么需要这组判据：主目标是阶跃的（不抽到角色分数不动），同分区域极大。只认「严格提高分数」时，
 * 搜索一旦撞上「分数已最优但明显多花钱」的解就再也动不了。这里用**分数只由 A2 决定**的夹具构造出
 * 同分两解，把「更省」变成可断言的量：
 *  · 反空洞：incumbent 自己必须真的浪费（花两张卡的钱只拿一张卡的收益）；
 *  · 正向：LNS 必须给出**同分且更省**的解；
 *  · 反向护栏：省钱若会掉分，绝不能采纳（证明次目标不会盖过主目标）。
 */
describe('次要目标：同分时最小化菲林冗余消耗（弱梯度）', () => {
  /** 分数只由 A2 是否持有决定（A1 零贡献）⇒「A1+A2」与「只买 A2」同分，但少花一张卡的钱 */
  function wastefulOptions(): PlannerOptions {
    return opts({
      cards: [card(1, 0), card(2, 0)],
      periods: [period(0, [80000], 'P0'), period(14, [80000], 'P1')],
      initialBank: 40000,
      filmPerVersion: 0,
      oracle: {
        candidates: (_b, h) => {
          const out: Array<{ team: [string, string, string]; score: number }> = [
            { team: ['f0', 'f1', 'f2'], score: 0 },
          ]
          if (h.A2) out.push({ team: ['A2', 'f1', 'f2'], score: 50000 })
          return out.sort((x, y) => y.score - x.score)
        },
      },
    })
  }

  it('★ 同分但更省：incumbent 买了零贡献的 A1 ⇒ LNS 降到只买 A2（分数一分不降、花费少一张卡）', () => {
    const o = wastefulOptions()
    // 直接构造「浪费」的 incumbent：两期都持有 A2，额外白买一张 A1
    const wasteful = replayPlan(o, [
      [
        { agentId: 'A1', tier: 1, cost: tierCost(1) },
        { agentId: 'A2', tier: 1, cost: tierCost(1) },
      ],
      [],
    ])
    expect(wasteful.feasible).toBe(true)
    // 反空洞：incumbent 真的浪费了两张卡的钱
    expect(wasteful.totalSpent).toBe(2 * tierCost(1))
    expect(wasteful.score).toBe(100000)

    const incumbent = {
      steps: wasteful.steps,
      totalScore: wasteful.score,
      holdings: wasteful.holdings,
      finalBank: wasteful.finalBank,
      totalSpent: wasteful.totalSpent,
      stats: { beamStates: 0, oracleCalls: 0 },
    }
    const refined = improveWithLns(o, incumbent as never, { iterations: 12 })
    // 主目标守住：分数一分不降
    expect(refined.plan.totalScore).toBe(wasteful.score)
    // 次目标生效：少买一张卡
    expect(refined.plan.totalSpent).toBe(tierCost(1))
    expect(refined.plan.totalSpent).toBeLessThan(wasteful.totalSpent)
    expect(refined.stats.accepted).toBeGreaterThan(0)
    // 被丢掉的必须是零贡献的 A1，而不是有收益的 A2
    expect(refined.plan.holdings.A2).toBe(1)
    expect(refined.plan.holdings.A1 ?? 0).toBe(0)
  })

  it('反向护栏：省钱会掉分时绝不采纳（次目标不得盖过主目标）', () => {
    // 陷阱夹具里「什么都不买」最省（0 菲林）但只有 0 分，最优是买 A2 得 50000
    const o = trapOptions(8)
    const base = planPullStrategy(o)
    expect(base.totalScore).toBe(50000)
    const refined = improveWithLns(o, base, { iterations: 12 })
    expect(refined.plan.totalScore).toBe(50000)
    // 不许为了省钱把有收益的购买删掉
    expect(refined.plan.totalSpent).toBe(tierCost(1))
  })

  it('已经同分且最省的 incumbent 不被改动（次目标不会制造无意义的改动）', () => {
    const o = wastefulOptions()
    // ⚠ 前提必须**手工构造**：`planPullStrategy` 在分数相同时不比较花费，它自己就会把零贡献的 A1 一起买下
    // （实测 totalSpent = 2×tierCost(1)）。直接拿它当「已经最省」的见证物，断言就会失败在测试自己的前提上。
    const leanReplay = replayPlan(o, [
      [{ agentId: 'A2', tier: 1, cost: tierCost(1) }],
      [],
    ])
    expect(leanReplay.feasible).toBe(true)
    expect(leanReplay.totalSpent).toBe(tierCost(1))
    const lean = {
      steps: leanReplay.steps,
      totalScore: leanReplay.score,
      holdings: leanReplay.holdings,
      finalBank: leanReplay.finalBank,
      totalSpent: leanReplay.totalSpent,
      stats: { beamStates: 0, oracleCalls: 0 },
    }
    const refined = improveWithLns(o, lean as never, { iterations: 12 })
    expect(refined.plan.totalScore).toBe(lean.totalScore)
    // 一分钱都不该多花，也不该少花（同分且已最省 ⇒ 无可改进）
    expect(refined.plan.totalSpent).toBe(lean.totalSpent)
    expect(refined.stats.accepted).toBe(0)
  })
})
