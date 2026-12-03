import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { computeLiuyinSource, liuyinMechanic } from '@/mechanics/agents/liuyin'
import type { AgentNextRoundFeedbackInput } from '@/mechanics/types'
import type { StunPoolResult } from '@/types/resource'
import { initialCalcRoundThreads } from '@/composables/resourceCalc/roundThreads'
import { emptyAnomalyPool } from '@/test/fixtures'
import { exSpecialComboAlignCredit } from '@/core/resource/rowAccounting'
import { calcStunPool, continuousStunCount } from '@/core/stunPool'
import { emptyPanel } from '@/core/panel'

function poolOf(o: {
  baseline: number
  supplyPure?: number
  perEffective?: number
  perGross?: number
  boss?: number
  refund?: number
  gift?: number
}): StunPoolResult {
  const pure = o.supplyPure ?? 0
  const effective = o.perEffective ?? 100
  const gross = o.perGross ?? effective
  const contribution = (count: number) => ({
    moveId: '1481009', moveName: '客诉抱拳', slot: 0, count, baseDaze: gross,
    perHitStun: gross, totalStun: gross * count,
    inAxisFraction: gross > 0 ? 1 - effective / gross : 0,
    inAxisStun: (gross - effective) * count,
    effectiveStun: effective * count,
  })
  const contributions = [contribution(1)]
  if (pure > 0) contributions.push(contribution(pure))
  return {
    contributions,
    totalStunBuildUp: o.baseline + pure * effective,
    grossStunBuildUp: o.baseline + pure * gross,
    inAxisStunTotal: 0,
    bossStunValue: o.boss ?? 1000,
    stunCount: 0,
    stunRefundRatio: o.refund ?? 0,
    stunRefundValue: 0,
    stunGift: o.gift ?? 0,
    chainCountPerStun: 3,
    chainCountTotal: 0,
    perSlotStun: [o.baseline + pure * effective, 0, 0],
  }
}

function feedbackFor(pool: StunPoolResult, ultimateCount: number, currentPure = 0, plannedStunCount = 1): number | undefined {
  const cfg = { agentId: '1481', slot: 0, liuyinPureFarewellCount: currentPure }
  const own = { agentId: '1481', slot: 0, ultimateCount }
  const hook = liuyinMechanic.nextRoundFeedback
  expect(typeof hook, '琉音必须声明 nextRoundFeedback，纯抱拳反馈不能靠编排层特判').toBe('function')
  const ret = hook!({
    slot: 0,
    cfg,
    characters: [cfg],
    teamResult: { characters: [own], plannedStunCount },
    displayResult: { characters: [own], plannedStunCount },
    adjustedResult: { characters: [own], plannedStunCount },
    anomalyPool: emptyAnomalyPool(),
    stunPool: pool,
    prevThreads: initialCalcRoundThreads(),
    combatTime: 180,
    getAgentSkills: () => undefined,
  } as unknown as AgentNextRoundFeedbackInput) as Record<string, number> | void
  return ret?.liuyinPureFarewellCount
}

describe('琉音纯伤害抱拳：默认 0，只补未攒满的下一窗', () => {
  it('自身终结技只给客诉供给，不再默认全部兑现；兼容总数仍等于两类之和', () => {
    const input = {
      exSpecialCount: 10, ultimateCount: 4, combatTime: 120, cinemaLevel: 0, previousTeammateSlot: 1,
    }
    const initial = computeLiuyinSource(input)
    expect(initial.promoteWindows).toBe(2)
    expect(initial.promoteFarewellCount).toBe(2)
    expect(initial.ownUltimateCount).toBe(4)
    expect(initial.pureDamageFarewellCount).toBe(0)
    expect(initial.farewellCount).toBe(2)

    const enabled = computeLiuyinSource({ ...input, pureDamageFarewellCount: 3 })
    expect(enabled.goodReviewTotal).toBe(initial.goodReviewTotal)
    expect(enabled.promoteWindows, '纯抱拳反馈不得增加好评开窗').toBe(initial.promoteWindows)
    expect(enabled.promoteFarewellCount).toBe(2)
    expect(enabled.pureDamageFarewellCount).toBe(3)
    expect(enabled.farewellCount).toBe(5)
    expect(computeLiuyinSource({ ...input, pureDamageFarewellCount: 99 }).pureDamageFarewellCount).toBe(4)
  })

  it.each([
    ['已攒满整数窗，不主动再开新条', poolOf({ baseline: 1000 }), 3, 0],
    ['缺一次且 1 个够', poolOf({ baseline: 900 }), 1, 1],
    ['缺一次取达到下一窗的最小 k', poolOf({ baseline: 650 }), 5, 4],
    ['全部供给也不够下一窗则取 0', poolOf({ baseline: 500 }), 4, 0],
    ['返还与白送沿用池反函数而非 N×boss', poolOf({ baseline: 1600, refund: 0.25, gift: 100 }), 1, 1, 2],
  ])('%s', (_name, pool, supply, expected, planned = 1) => {
    expect(feedbackFor(pool, supply, 0, planned)).toBe(expected)
  })

  it('是否启用看计划缺口：计划足则0；计划缺窗时零基线或整数基线也求下一整窗', () => {
    expect(feedbackFor(poolOf({ baseline: 0 }), 10, 0, 0)).toBe(0)
    expect(feedbackFor(poolOf({ baseline: 1200 }), 3, 0, 1)).toBe(0)
    expect(feedbackFor(poolOf({ baseline: 0 }), 10, 0, 1)).toBe(10)
    expect(feedbackFor(poolOf({ baseline: 1000 }), 10, 0, 1.2)).toBe(10)
  })

  it('每次有效失衡读池贡献的 effectiveStun/count，含轴内作废而非毛值', () => {
    const pool = poolOf({ baseline: 850, perEffective: 80, perGross: 160 })
    expect(feedbackFor(pool, 2)).toBe(2)
  })

  it('先移除上一轮纯抱拳再求值：同一基线重复调用不递增、不形成 0↔k', () => {
    const cold = poolOf({ baseline: 650 })
    expect(feedbackFor(cold, 5, 0)).toBe(4)
    const hot = poolOf({ baseline: 650, supplyPure: 4 })
    expect(feedbackFor(hot, 5, 4)).toBe(4)
  })
})

describe('琉音两类抱拳：独立计数、独立合轴、同源物化', () => {
  it('necessaryTime / GROSS credit / 执行行 / 伤害与失衡贡献使用同一分类计数', () => {
    const ratio = 0.86925
    const cfg = {
      agentId: '1481', exSpecialActionTime: 0.617, battleTime: 180,
      liuyinCinemaLevel: 0, liuyinPreviousTeammateSlot: 0,
      liuyinFarewellActionTime: 1.6, liuyinFarewellDamage: 321,
      liuyinFarewellDecibel: 2, liuyinPureFarewellCount: 2,
      comboAlignRatioByMoveId: {
        '1481011': 0.25, '1481012': 0.5, '1481013': 0.75, '1481009': ratio,
      },
    } as any
    const state = { exSpecialCount: 20, ultimateCount: 2, basicAttackTime: 0 }
    const source = computeLiuyinSource({
      exSpecialCount: 20, ultimateCount: 2, combatTime: 180,
      cinemaLevel: 0, previousTeammateSlot: 0, pureDamageFarewellCount: 2,
    })
    expect(source.promoteFarewellCount).toBe(3)
    expect(source.pureDamageFarewellCount).toBe(2)

    const est = liuyinMechanic.estimateExSpecialTime!({ cfg, ...state })!
    const exTime = 7 * 0.617 + 7 * 0.867 + 6 * 1.383
    const expectedCombo = 7 * 0.617 * 0.25 + 7 * 0.867 * 0.5 + 6 * 1.383 * 0.75 + 3 * 1.6 * ratio + 2 * 1.6
    expect(est.necessaryTime).toBeCloseTo(exTime + 5 * 1.6, 9)
    expect(est.comboAlignTime).toBeCloseTo(expectedCombo, 9)
    expect(exSpecialComboAlignCredit(cfg, 20, 2)).toBeCloseTo(expectedCombo, 9)

    const executions: any[] = []
    liuyinMechanic.buildExecutions!({ cfg, state, executions } as any)
    const rows = executions.filter(row => row.moveId === '1481009')
    expect(rows).toHaveLength(2)
    const promote = rows.find(row => row.count === source.promoteFarewellCount)!
    const pure = rows.find(row => row.count === source.pureDamageFarewellCount)!
    expect(promote.comboAlignRatio).toBe(ratio)
    expect(promote.comboAlignSource).toBe('setting')
    expect(pure.comboAlignRatio, '纯伤害无好评快切固定 100%，不读 1481009 样本等效覆盖').toBe(1)
    expect(pure.comboAlignSource).toBe('fixed')
    expect(pure.totalComboAlignTime).toBe(2 * 1.6)
    expect(rows.reduce((sum, row) => sum + row.totalTime, 0)).toBeCloseTo(5 * 1.6, 9)
    expect(rows.reduce((sum, row) => sum + row.totalComboAlignTime, 0)).toBeCloseTo(3 * 1.6 * ratio + 2 * 1.6, 9)
    expect(rows.every(row => row.damageMultiplier === 321)).toBe(true)

    const pool = calcStunPool({
      executions: rows.map(row => ({ ...row, slot: 0, baseDaze: 120, element: 'physical' })),
      panels: [{ ...emptyPanel(), impact: 100 }],
      bossStunValue: 1e9,
      chainCountPerStun: 3,
    })
    expect(pool.contributions.map(c => c.count)).toEqual([3, 2])
    expect(pool.contributions.reduce((sum, c) => sum + c.effectiveStun, 0)).toBeCloseTo(5 * 120, 9)
  })

  it('pure=1 且无好评转大时，无好评快切使 GROSS credit=抱拳数×动作时间', () => {
    const cfg = {
      agentId: '1481', exSpecialActionTime: 0.617, battleTime: 0,
      liuyinCinemaLevel: 0, liuyinPreviousTeammateSlot: 0,
      liuyinFarewellActionTime: 1.6, liuyinPureFarewellCount: 1,
      comboAlignRatioByMoveId: { '1481009': 0 },
    } as any
    const state = { exSpecialCount: 0, ultimateCount: 2, basicAttackTime: 0 }
    const source = computeLiuyinSource({
      exSpecialCount: 0, ultimateCount: 2, combatTime: 0,
      cinemaLevel: 0, previousTeammateSlot: 0, pureDamageFarewellCount: 1,
    })
    expect(source.pureDamageFarewellCount).toBe(1)
    expect(source.promoteFarewellCount).toBe(0)
    const expectedCredit = source.farewellCount * 1.6
    expect(liuyinMechanic.estimateExSpecialTime!({ cfg, ...state })!.comboAlignTime).toBeCloseTo(expectedCredit, 9)
    expect(exSpecialComboAlignCredit(cfg, 20, 2)).toBeCloseTo(expectedCredit, 9)

    const executions: any[] = []
    liuyinMechanic.buildExecutions!({ cfg, state, executions } as any)
    const rows = executions.filter(row => row.moveId === '1481009')
    expect(rows).toHaveLength(1)
    const pure = rows[0]!
    expect(pure.count).toBe(source.pureDamageFarewellCount)
    expect(pure.comboAlignRatio).toBe(1)
    expect(pure.totalComboAlignTime).toBeCloseTo(1.6, 9)
    expect(rows.reduce((sum, row) => sum + row.totalComboAlignTime, 0)).toBeCloseTo(expectedCredit, 9)
  })
})

describe('琉音纯抱拳真实管线', () => {
  it('反馈进入外层签名并稳定收敛：不 2-循环、不耗尽 8 轮', async () => {
    const { config } = await setupHarness([
      { agentId: '1191', cinemaLevel: 6 }, { agentId: '1481' }, { agentId: '1311' },
    ], { recommendedBuild: true })
    config.setMechanicSetting('time.stunPlanProjection', 0)
    config.enemy.stunCountLock = 1
    config.setEnemy({ stunValue: 1e9 })
    const calc = useResourceCalc()
    const initial = calc.stunPoolResult.value!
    const farewell = initial.contributions.find(c => c.slot === 1 && c.moveId === '1481009' && c.count > 0)!
    expect(farewell, '夹具必须先有好评转大抱拳贡献作每次有效失衡读数').toBeTruthy()
    const perEffective = farewell.effectiveStun / farewell.count
    expect(perEffective).toBeGreaterThan(0)

    // 锁 1 窗隔离外层时间靶；把首窗阈值放在基线上方 1/4 次纯抱拳处，真实反馈应选 1 而非供给全用。
    config.setEnemy({ stunValue: initial.totalStunBuildUp + perEffective * 0.25 })
    const rr = calc.resourceResult.value!
    const source = rr.characters.find(c => c.agentId === '1481')!.liuyinMechanicSource!
    expect(source.ownUltimateCount, '夹具必须有自身终结技客诉供给').toBeGreaterThan(0)
    expect(source.pureDamageFarewellCount).toBe(1)
    expect(source.farewellCount).toBe(source.promoteFarewellCount + source.pureDamageFarewellCount)
    expect(rr.convergence.outerConverged).toBe(true)
    expect(rr.convergence.outerExit).toBe('stable')
    expect(rr.convergence.outerRounds).toBeLessThan(8)
    // 锁窗会重建展示 stunCount；原始总池的连续物理窗才是本反馈要凑满的量。
    expect(continuousStunCount(calc.stunPoolResult.value!)).toBeGreaterThanOrEqual(1)
  }, 120000)
})
