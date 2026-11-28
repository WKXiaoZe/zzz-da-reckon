import { describe, it, expect } from 'vitest'
import { setupHarness, TRAINING_DUMMY_ENEMY } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'

/**
 * 锁：标准异常行的失衡易伤口径（用户 2026-11-28 裁决）
 *
 * 用户口径：「风化如果是强击那种一次异常事件，那显然在易伤内才会吃易伤」+
 * 「想完全精确，一定要轴模式」+「要接线前面说的失衡轴模式的异常计算」
 *
 * ⇒ 轴模式：stunned = inWindowFraction(element)（轴内触发占比）
 * ⇒ 非轴模式：stunned = stunCoverage（池级时间覆盖率，均匀分布假设）
 *
 * 反证：把 damagePoolAnomaly.ts 的 eventStunCoverage 改回 stunCoverage，
 *      本测试「轴模式 ≠ 池级覆盖率」断言即红。
 */

const TEAM = [
  { agentId: '1641', cinemaLevel: 2, chainCountPerStun: 2, wEngineId: '14164',
    driveDisc: { fourPieceSetId: '31300', twoPieceSetId: '33000', mainStats: { '4': 'anomalyProficiency', '5': 'fireDmg', '6': 'anomalyMastery' },
      subStatAllocation: { atkPct: 13, defPct: 1, anomalyProficiency: 21, penFlat: 5, critRate: 4, hpPct: 3, atkFlat: 3 } } },
  { agentId: '1561', cinemaLevel: 2, chainCountPerStun: 2, wEngineId: '14156',
    driveDisc: { fourPieceSetId: '33900', twoPieceSetId: '33400', mainStats: { '4': 'anomalyProficiency', '5': 'penRatio', '6': 'energyRegen' },
      subStatAllocation: { atkPct: 16, anomalyProficiency: 18, penFlat: 5, defPct: 5, defFlat: 4, hpPct: 2, critDmg: 1 } } },
  { agentId: '1581', cinemaLevel: 0, chainCountPerStun: 2, wEngineId: '14158',
    driveDisc: { fourPieceSetId: '34100', twoPieceSetId: '31300', mainStats: { '4': 'anomalyProficiency', '5': 'atkPct', '6': 'atkPct' },
      subStatAllocation: { hpFlat: 1, anomalyProficiency: 21, atkPct: 9, defPct: 4, atkFlat: 6, defFlat: 1, penFlat: 2, hpPct: 4 } } },
]

// 只把菲欧妮普攻放进轴：火积蓄大量落轴内、风积蓄几乎全在轴外 ⇒ 两个元素的入窗率必须不同
const AXIS = [{ name: 'W1', kind: 'fixed', count: 1, basicFillerSlot: 0,
  actions: [
    { slot: 0, moveId: '1641003', count: 6 },
    { slot: 0, moveId: '1641004', count: 4 },
  ] }]

const standardAnomalyRows = (calc: any) =>
  (calc.damagePoolRows.value as any[]).filter(r =>
    ['灼烧', '感电', '侵蚀', '强击', '碎冰', '风化'].includes(String(r.type)))

describe('标准异常行的失衡易伤口径（轴模式 = 轴内触发占比 / 非轴 = 池级覆盖率）', () => {
  it('轴模式用 inWindowFraction，且不等于池级覆盖率', async () => {
    const { config } = await setupHarness(TEAM as any, { productionBasicWeights: true,
      fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
    config.setAxisState({ stunAxes: AXIS as any, stunAxisPlans: [], useStunAxis: true })
    await new Promise(r => setTimeout(r, 250))
    const calc = useResourceCalc() as any
    const ctx = calc.damagePoolContext.value as any
    const poolCov = ctx.stunCoverage as number
    const rows = standardAnomalyRows(calc)
    expect(rows.length, '轴模式下应至少产出一条标准异常行').toBeGreaterThan(0)

    const is = ctx.inStunAnomalyState as any
    expect(is, '轴模式下必须有 inStunAnomalyState（否则会回落池级覆盖率）').toBeTruthy()

    // 每一行的 stunWindowCoverage 必须等于该元素自己的 inWindowFraction，而不是池级覆盖率
    // 分子必须用 triggerCountTotal（整场口径）—— triggerCount 是代表窗口径，count>1 时会少算 N 倍
    const inFrac = (el: string) => {
      const tot = (ctx.anomalyPoolResult.perElement as any[]).find((p: any) => p.element === el)?.triggerCount ?? 0
      const entry = (is.elements as any[]).find((e: any) => e.element === el)
      const inside = entry?.triggerCountTotal ?? entry?.triggerCount ?? 0
      return tot > 0 ? Math.max(0, Math.min(1, inside / tot)) : 0
    }
    for (const r of rows) {
      const expected = inFrac(String(r.element))
      expect(Number(r.stunWindowCoverage), `行 ${r.id} 的易伤覆盖应为 ${expected}（元素 ${r.element} 的轴内触发占比）`)
        .toBeCloseTo(expected, 6)
    }

    // 反证面：至少一个元素的入窗率必须**不同于**池级覆盖率（否则这条接线等于没接）
    const distinct = rows.some(r => Math.abs(Number(r.stunWindowCoverage) - poolCov) > 1e-6)
    expect(distinct, '轴模式下标准异常行的易伤覆盖必须区别于池级覆盖率（接线生效的反证面）').toBe(true)
  }, 120_000)

  it('非轴模式保持池级覆盖率', async () => {
    const { config } = await setupHarness(TEAM as any, { productionBasicWeights: true,
      fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
    config.setAxisState({ stunAxes: [], stunAxisPlans: [], useStunAxis: false })
    await new Promise(r => setTimeout(r, 250))
    const calc = useResourceCalc() as any
    const poolCov = calc.damagePoolContext.value.stunCoverage as number
    const rows = standardAnomalyRows(calc)
    expect(rows.length, '非轴模式应有标准异常行').toBeGreaterThan(0)
    for (const r of rows) {
      expect(Number(r.stunWindowCoverage), `非轴行 ${r.id} 应回落池级覆盖率`).toBeCloseTo(poolCov, 6)
    }
  }, 120_000)

  /**
   * windowAlloc 锁：条目 count>1 时只跑**一个代表窗**，整场口径必须按 windowAlloc 乘回。
   * 读的是 inStunAnomalyState.elements[].triggerCountTotal（= inWindowFraction 的分子）。
   * 反证：把 inWindowFraction 的分子改回 triggerCount，a.total 会退化成代表窗口径（差 count 倍）。
   */
  it('条目 count>1 的整场轴内触发次数必须等于「代表窗 × windowAlloc」', async () => {
    const ACT = [{ slot: 0, moveId: '1641008', count: 30 }]
    const one = [{ name: 'A', kind: 'fixed', count: 3, basicFillerSlot: 0, actions: ACT }]
    const three = [1, 2, 3].map(i => ({ name: 'W' + i, kind: 'fixed', count: 1, basicFillerSlot: 0, actions: ACT }))
    const read = async (axes: any[]) => {
      const { config } = await setupHarness(TEAM as any, { productionBasicWeights: true,
        fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
      config.setAxisState({ stunAxes: axes as any, stunAxisPlans: [], useStunAxis: true })
      await new Promise(r => setTimeout(r, 250))
      const calc = useResourceCalc() as any
      const is = calc.damagePoolContext.value.inStunAnomalyState
      const el = ((is?.elements ?? []) as any[]).find((e: any) => e.element === 'fire')
      return { rep: Number(el?.triggerCount ?? 0), total: Number(el?.triggerCountTotal ?? 0), alloc: is?.windowAlloc, windows: is?.windows }
    }
    const a = await read(one)
    const b = await read(three)
    expect(a.windows, '1 条目只跑 1 个代表窗').toBe(1)
    expect(b.windows, '3 条目跑多个代表窗').toBeGreaterThanOrEqual(1)
    // 核心断言：整场口径 = 代表窗口径 × 该窗代表的失衡窗数
    expect(a.total, 'count=3 的整场口径 = 代表窗 × windowAlloc').toBe(a.rep * (a.alloc?.[0] ?? 1))
    // 多代表窗时 rep 已经是跨窗合计 ⇒ 只需保证 total ≥ rep（每窗 alloc ≥ 1）
    expect(b.total, '多代表窗时整场口径不得小于代表窗合计').toBeGreaterThanOrEqual(b.rep)
    // 不得停在代表窗口径（反证面：count>1 时 total 必须大于 rep）
    expect(a.total, '不得停在代表窗口径').toBeGreaterThan(a.rep)
  }, 120_000)
})

/**
 * 伴随异常族（乱流 / 耀变）的失衡易伤口径 —— 用户 2026-11-28 裁决：
 * 「乱流 = 标准异常触发的伴随事件」「耀变 = 挂在蕾米招式末尾的伴随事件」。
 *
 * ⇒ 轴模式按**触发它的事件**在轴内的占比结算，非轴保持池级时间覆盖率（均匀分布假设）。
 * 反证面：把 damagePoolAnomaly / remielle 的覆盖值改回 `stunCoverage`，下列「≠ 池级覆盖率」断言即红。
 */
describe('伴随异常族的失衡易伤口径（乱流 / 耀变）', () => {
  // 轴里塞 30 次火强特（1641008）⇒ 火积蓄几乎全落轴内；蕾米三个载体各放一次
  const COMPANION_TEAM = [
    { agentId: '1641', cinemaLevel: 2, chainCountPerStun: 2, basicAttackTimeWeight: 1, wEngineId: '14164',
      driveDisc: { fourPieceSetId: '31300', twoPieceSetId: '33000', mainStats: { '4': 'anomalyProficiency', '5': 'fireDmg', '6': 'anomalyMastery' },
        subStatAllocation: { atkPct: 13, defPct: 1, anomalyProficiency: 21, penFlat: 5 } } },
    { agentId: '1561', cinemaLevel: 0, chainCountPerStun: 2, basicAttackTimeWeight: 0, wEngineId: '14156',
      driveDisc: { fourPieceSetId: '33900', twoPieceSetId: '33400', mainStats: { '4': 'anomalyProficiency', '5': 'penRatio', '6': 'energyRegen' },
        subStatAllocation: { atkPct: 16, anomalyProficiency: 18 } } },
    { agentId: '1581', cinemaLevel: 0, chainCountPerStun: 2, basicAttackTimeWeight: 1, wEngineId: '14158',
      driveDisc: { fourPieceSetId: '34100', twoPieceSetId: '31300', mainStats: { '4': 'anomalyProficiency', '5': 'atkPct', '6': 'atkPct' },
        subStatAllocation: { anomalyProficiency: 21, atkPct: 9 } } },
  ] as any
  const CARRIERS = [
    ['remielle-luminize-assist', '1581015'],
    ['remielle-luminize-ultimate', '1581016'],
    ['remielle-luminize-basic', '1581008'],
  ] as const
  const axisOf = (windowCount: number): any[] =>
    Array.from({ length: windowCount }, (_, i) => ({
      name: 'W' + i, kind: 'fixed', count: 1, basicFillerSlot: 0,
      actions: [
        { slot: 0, moveId: '1641008', count: 30 },
        ...CARRIERS.map(([, moveId]) => ({ slot: 2, moveId, count: 1 })),
      ],
    }))

  const run = async (axes: any[], useAxis = true) => {
    const { config } = await setupHarness(COMPANION_TEAM, { productionBasicWeights: true,
      fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
    config.setAxisState({ stunAxes: axes as any, stunAxisPlans: [], useStunAxis: useAxis })
    await new Promise(r => setTimeout(r, 250))
    return useResourceCalc() as any
  }
  const rowsOf = (calc: any, type: string) =>
    (calc.damagePoolRows.value as any[]).filter(r => String(r.type) === type)

  it('乱流：轴模式按「非风异常触发轴内占比」结算，且不等于池级覆盖率', async () => {
    const calc = await run(axisOf(1))
    const ctx = calc.damagePoolContext.value as any
    const poolCov = Number(ctx.stunCoverage)
    const rows = rowsOf(calc, '乱流')
    expect(rows.length, '轴模式下应有乱流行').toBeGreaterThan(0)

    const is = ctx.inStunAnomalyState
    expect(is, '轴模式下必须有 inStunAnomalyState').toBeTruthy()
    const nonWindIn = (is.elements as any[])
      .filter(e => e.element !== 'wind')
      .reduce((s, e) => s + (e.triggerCountTotal ?? e.triggerCount), 0)
    const nonWindPool = (ctx.anomalyPoolResult.perElement as any[])
      .filter(p => p.element !== 'wind')
      .reduce((s, p) => s + p.triggerCount, 0)
    expect(nonWindPool, '反空洞：确有非风触发').toBeGreaterThan(0)
    const expected = Math.max(0, Math.min(1, nonWindIn / nonWindPool))

    for (const r of rows) {
      expect(Number(r.stunWindowCoverage), `行 ${r.id} 的易伤覆盖应为非风轴内占比 ${expected}`)
        .toBeCloseTo(expected, 6)
    }
    expect(Math.abs(Number(rows[0].stunWindowCoverage) - poolCov),
      '乱流的易伤覆盖必须区别于池级覆盖率（接线生效的反证面）').toBeGreaterThan(1e-6)
  }, 120_000)

  it('耀变：轴模式按**载体招式**的轴内占比结算，不同载体读数不同', async () => {
    const calc = await run(axisOf(1))
    const ctx = calc.damagePoolContext.value as any
    const poolCov = Number(ctx.stunCoverage)
    const rows = rowsOf(calc, '耀变')
    expect(rows.length, '轴模式下应有耀变行').toBeGreaterThan(0)

    const alloc = ctx.axisAllocation as Record<string, any>
    const rem = (ctx.adjustedResourceResult?.characters ?? []).find((c: any) => c.slot === 2)
    const covs: number[] = []
    for (const [rowPrefix, moveId] of CARRIERS) {
      const units = alloc[`2:${moveId}`]?.inAxisUnits ?? 0
      const total = ((rem?.executions ?? []) as any[])
        .filter(e => e.moveId === moveId).reduce((s, e) => s + e.count, 0)
      const expected = total > 0 ? Math.max(0, Math.min(1, units / total)) : poolCov
      const hit = rows.filter(r => String(r.id).startsWith(rowPrefix))
      expect(hit.length, `${rowPrefix} 应有耀变行`).toBeGreaterThan(0)
      for (const r of hit) {
        expect(Number(r.stunWindowCoverage), `行 ${r.id} 应跟随载体 ${moveId} 的轴内占比 ${expected}`)
          .toBeCloseTo(expected, 6)
      }
      covs.push(expected)
    }
    expect(covs.some(c => Math.abs(c - poolCov) > 1e-6), '耀变必须区别于池级覆盖率').toBe(true)
    expect(new Set(covs.map(c => c.toFixed(6))).size, '不同载体的轴内占比应互不相同').toBeGreaterThan(1)
  }, 120_000)

  it('非轴模式：乱流与耀变都回落池级覆盖率', async () => {
    const calc = await run([], false)
    const ctx = calc.damagePoolContext.value as any
    const poolCov = Number(ctx.stunCoverage)
    for (const type of ['乱流', '耀变']) {
      const rows = rowsOf(calc, type)
      expect(rows.length, `非轴模式应有${type}行`).toBeGreaterThan(0)
      for (const r of rows) {
        expect(Number(r.stunWindowCoverage), `非轴行 ${r.id} 应回落池级覆盖率`).toBeCloseTo(poolCov, 6)
      }
    }
  }, 120_000)

  /**
   * windowAlloc 锁（与非风占比同族）：条目 `count=3` 只跑一个代表窗，整场口径必须按 windowAlloc 乘回。
   * 反证：把 `inAxisTriggerCountOf` 的分子改回 `triggerCount`，count=3 的占比会退化成 1/3。
   */
  it('多代表窗的乱流占比按整场口径放大（不得停在单窗口径）', async () => {
    const read = async (windows: number) => {
      const calc = await run(axisOf(windows))
      const ctx = calc.damagePoolContext.value as any
      const rows = rowsOf(calc, '乱流')
      const fire = (ctx.inStunAnomalyState?.elements ?? []).find((e: any) => e.element === 'fire')
      return { cov: Number(rows[0]?.stunWindowCoverage ?? 0), windows: ctx.inStunAnomalyState?.windows, fire }
    }
    const one = await read(1)
    const three = await read(3)
    expect(one.windows, '1 条 count=1 的轴 = 1 个代表窗').toBe(1)
    expect(one.fire?.triggerCountTotal, 'count=1 ⇒ 整场口径 == 代表窗口径').toBe(one.fire?.triggerCount)
    // 代表窗只模拟一遍，整场口径必须按 windowAlloc 乘回（反证：改回 triggerCount 时这里恒等）
    expect(three.fire?.triggerCountTotal, '3 个代表窗的整场口径必须大于单窗')
      .toBeGreaterThan(one.fire?.triggerCountTotal ?? 0)
    // 覆盖率随之单调不减，且夹在 [0,1]（3 窗时本夹具会到顶 = 1，属正确行为不是 bug）
    expect(three.cov, '覆盖率不得低于单窗').toBeGreaterThanOrEqual(one.cov)
    expect(three.cov, '覆盖率必须夹到 1 以内').toBeLessThanOrEqual(1)
  }, 180_000)
})

/**
 * 紊乱 / 极性紊乱 / 掣电 的失衡易伤口径 —— 用户 2026-11-29 裁决：
 * 「**紊乱可以接啊，失衡轴内有异常状态计算，覆盖就是失衡了**」
 * 「**极性紊乱跟随招式事件，也可以计数**」
 * 「**掣电也是跟随 e 的动作块**，原来事先决定了总的内容，接入失衡轴后轴内可以先决定一部分内容，
 *   剩下的自动计算模块再算 out 的」
 */
describe('紊乱 / 极性紊乱 / 掣电 的失衡易伤口径', () => {
  /**
   * 火（菲欧妮）+ 电（格莉丝）+ 以太（妮可）三元素：轴内足够次数就能造出「替换型紊乱点」。
   *
   * ⚠ 夹具刻意**只给 agentId / 命座 / 连携数**，不加音擎与驱动盘：实测加了之后
   * 格莉丝的积蓄效率变高、火先被电覆盖的顺序翻转，窗内只剩一种元素 ⇒ 紊乱点归零
   * （夹具前提失效，不是判据坏）。要改配装先重跑「轴内紊乱点 > 0」这条反空洞断言。
   */
  const TRIO = [
    { agentId: '1641', cinemaLevel: 2, chainCountPerStun: 2 },
    { agentId: '1181', cinemaLevel: 0, chainCountPerStun: 2 },
    { agentId: '1031', cinemaLevel: 0, chainCountPerStun: 2 },
  ] as any
  // 火强特 1641008 与格莉丝强特 1181006 交替投放 ⇒ 窗内先挂电、再被火覆盖 = 一个替换型紊乱点
  const TRIO_AXIS = [{ name: 'W1', kind: 'fixed', count: 1, basicFillerSlot: 0, actions: [
    { slot: 0, moveId: '1641008', count: 10 },
    { slot: 1, moveId: '1181006', count: 8 },
    { slot: 2, moveId: '1031010', count: 10 },
  ] }]

  const runTrio = async (useAxis = true) => {
    const { config } = await setupHarness(TRIO, { productionBasicWeights: true,
      fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
    config.setAxisState({ stunAxes: (useAxis ? TRIO_AXIS : []) as any, stunAxisPlans: [], useStunAxis: useAxis })
    await new Promise(r => setTimeout(r, 300))
    return useResourceCalc() as any
  }

  it('紊乱：轴模式按 Boss 异常状态轴的紊乱点切成 in/out 两段，总次数守恒', async () => {
    const calc = await runTrio()
    const ctx = calc.damagePoolContext.value as any
    const boss = ctx.bossAnomalyState
    const is = ctx.inStunAnomalyState
    expect(boss, '轴模式下必须有 bossAnomalyState').toBeTruthy()
    expect(is, '轴模式下必须有 inStunAnomalyState').toBeTruthy()
    expect(boss.disorders.length, '反空洞：轴内确实造出了紊乱点').toBeGreaterThan(0)

    const rows = (calc.damagePoolRows.value as any[]).filter(r => String(r.type) === '紊乱')
    expect(rows.length, '应有紊乱行').toBeGreaterThan(0)
    // 每个池内 detail 的 events 必须被它的 in + out 两段完整覆盖（守恒）
    const poolDetails = (ctx.anomalyPoolResult?.disorderDamage?.details ?? []) as any[]
    for (const d of poolDetails) {
      const segs = rows.filter(r => String(r.element) === d.element && Number(r.count) > 0)
      const sum = segs.reduce((s, r) => s + Number(r.count), 0)
      expect(sum, `元素 ${d.element} 的 in+out 次数必须等于池内 events ${d.events}`).toBe(d.events)
    }
    // 轴内段必须存在且 stunWindowCoverage = 1；轴外段 = 0（反证面：改回 stunCoverage 时两段都变池级值）
    const inSegs = rows.filter(r => Number(r.stunWindowCoverage) === 1)
    expect(inSegs.length, '反空洞：应有轴内紊乱段').toBeGreaterThan(0)
    for (const r of rows) {
      expect([0, 1], `轴模式紊乱段的覆盖只能是 0 或 1（行 ${r.id}）`).toContain(Number(r.stunWindowCoverage))
    }
  }, 120_000)

  it('紊乱：count>1 的轴条目按 windowAlloc 放大整场次数', async () => {
    const read = async (count: number) => {
      const axes = [{ name: 'W1', kind: 'fixed', count, basicFillerSlot: 0, actions: [
        { slot: 0, moveId: '1641008', count: 10 },
        { slot: 1, moveId: '1181006', count: 8 },
        { slot: 2, moveId: '1031010', count: 10 },
      ] }]
      const { config } = await setupHarness(TRIO, { productionBasicWeights: true,
        fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
      config.setAxisState({ stunAxes: axes as any, stunAxisPlans: [], useStunAxis: true })
      await new Promise(r => setTimeout(r, 300))
      const calc = useResourceCalc() as any
      const ctx = calc.damagePoolContext.value as any
      const rows = (calc.damagePoolRows.value as any[]).filter(r => String(r.type) === '紊乱')
      const inCount = rows.filter(r => Number(r.stunWindowCoverage) === 1).reduce((s, r) => s + Number(r.count), 0)
      return { inCount, alloc: ctx.inStunAnomalyState?.windowAlloc, points: ctx.bossAnomalyState?.disorders?.length ?? 0 }
    }
    const one = await read(1)
    const three = await read(3)
    expect(one.points, '反空洞：单窗轴也能造出紊乱点').toBeGreaterThan(0)
    // 整场口径 = 代表窗紊乱点数 × windowAlloc；不乘时 3 倍轴与 1 倍轴读数相同（反证面）
    expect(three.inCount, 'count=3 的轴内紊乱次数必须大于 count=1（按 windowAlloc 放大）')
      .toBeGreaterThan(one.inCount)
  }, 180_000)

  it('紊乱：非轴模式只有一段，覆盖率回落池级', async () => {
    const calc = await runTrio(false)
    const ctx = calc.damagePoolContext.value as any
    const poolCov = Number(ctx.stunCoverage)
    const rows = (calc.damagePoolRows.value as any[]).filter(r => String(r.type) === '紊乱')
    expect(rows.length, '非轴模式应有紊乱行').toBeGreaterThan(0)
    for (const r of rows) {
      expect(String(r.id)).not.toMatch(/-in$|-out$/)
      expect(Number(r.stunWindowCoverage), `非轴行 ${r.id} 应回落池级覆盖率`).toBeCloseTo(poolCov, 6)
    }
  }, 120_000)

  it('极性紊乱 / 掣电：轴模式跟随载体招式的轴内占比', async () => {
    // 卡芙卡（1651）：极性紊乱三支载体 + 掣电 EX 支载体 = 1651008 宣叙
    const KAFKA_TEAM = [
      { agentId: '1641', cinemaLevel: 2, chainCountPerStun: 2, basicAttackTimeWeight: 1, wEngineId: '14164',
        driveDisc: { fourPieceSetId: '31300', twoPieceSetId: '33000', mainStats: { '4': 'anomalyProficiency', '5': 'fireDmg', '6': 'anomalyMastery' },
          subStatAllocation: { atkPct: 13, anomalyProficiency: 21 } } },
      { agentId: '1651', cinemaLevel: 2, chainCountPerStun: 2, basicAttackTimeWeight: 0, wEngineId: '14165',
        driveDisc: { fourPieceSetId: '31300', twoPieceSetId: '33000', mainStats: { '4': 'anomalyProficiency', '5': 'electricDmg', '6': 'anomalyMastery' },
          subStatAllocation: { atkPct: 12, anomalyProficiency: 20 } } },
      { agentId: '1031', cinemaLevel: 0, chainCountPerStun: 2, basicAttackTimeWeight: 0, wEngineId: '14103',
        driveDisc: { fourPieceSetId: '31300', twoPieceSetId: '33000', mainStats: { '4': 'anomalyProficiency', '5': 'etherDmg', '6': 'anomalyMastery' },
          subStatAllocation: { atkPct: 12, anomalyProficiency: 20 } } },
    ] as any
    const axes = [{ name: 'W1', kind: 'fixed', count: 1, basicFillerSlot: 0, actions: [
      { slot: 0, moveId: '1641008', count: 10 },
      { slot: 1, moveId: '1651008', count: 4 },   // 宣叙：只把 4 次放进轴（整场 20+ 次）
      { slot: 2, moveId: '1031010', count: 10 },
    ] }]
    const { config } = await setupHarness(KAFKA_TEAM, { productionBasicWeights: true,
      fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
    config.setAxisState({ stunAxes: axes as any, stunAxisPlans: [], useStunAxis: true })
    await new Promise(r => setTimeout(r, 350))
    const calc = useResourceCalc() as any
    const ctx = calc.damagePoolContext.value as any
    const poolCov = Number(ctx.stunCoverage)
    const alloc = ctx.axisAllocation as Record<string, any>
    const kafka = (ctx.adjustedResourceResult?.characters ?? []).find((c: any) => c.slot === 1)
    const sincereTotal = ((kafka?.executions ?? []) as any[])
      .filter(e => e.moveId === '1651008').reduce((s, e) => s + e.count, 0)
    expect(sincereTotal, '反空洞：宣叙有执行行').toBeGreaterThan(0)
    const expected = Math.max(0, Math.min(1, (alloc['1:1651008']?.inAxisUnits ?? 0) / sincereTotal))

    const thunder = (calc.damagePoolRows.value as any[]).filter(r => String(r.type) === '掣电' && String(r.id) === 'kafka-thunderclap-ex')
    expect(thunder.length, '反空洞：应产出掣电 EX 行').toBeGreaterThan(0)
    for (const r of thunder) {
      expect(Number(r.stunWindowCoverage), `掣电 EX 行应跟随 1651008 的轴内占比 ${expected}`).toBeCloseTo(expected, 6)
    }
    // 反证面：必须区别于池级覆盖率（否则等于没接）
    if (Math.abs(expected - poolCov) > 1e-6) {
      expect(Math.abs(Number(thunder[0].stunWindowCoverage) - poolCov)).toBeGreaterThan(1e-6)
    }

    // 极性紊乱：载体各自不同（普攻第四段 / 失序回响 / 终结技），至少要有一行 ≠ 池级覆盖率
    const polar = (calc.damagePoolRows.value as any[]).filter(r => String(r.type) === '极性紊乱')
    expect(polar.length, '反空洞：应产出极性紊乱行').toBeGreaterThan(0)
    for (const r of polar) {
      expect(Number(r.stunWindowCoverage)).toBeGreaterThanOrEqual(0)
      expect(Number(r.stunWindowCoverage)).toBeLessThanOrEqual(1)
    }
    const distinct = polar.some(r => Math.abs(Number(r.stunWindowCoverage) - poolCov) > 1e-6)
    expect(distinct, '极性紊乱的易伤覆盖必须区别于池级覆盖率（载体接线生效的反证面）').toBe(true)
  }, 180_000)
})
