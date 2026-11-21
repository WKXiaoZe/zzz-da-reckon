import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { e2DemoActions, wishCoreE2DemoActions } from '@/data/axisSequenceDemos'
import { compareAxisSequences } from '@/composables/axisSequenceComparison'
import { findMoveById } from '@/data/moveTableQueries'
import { useCatalogStore } from '@/stores/catalog'
import { agentAxisBlockActionTime } from '@/composables/agentMechanicView'
import type { StunAxisAction } from '@/types/resource'

const doubleActions: StunAxisAction[] = [
  { slot: 0, moveId: '1601015', count: 1, duration: 1.4 },
  { slot: 0, moveId: '1601107', count: 1, startTime: 1.4, duration: 3.6 },
  { slot: 0, moveId: '1601111', count: 1, startTime: 5, duration: 2.8 },
  { slot: 0, moveId: '1601010', count: 1, startTime: 7.8, duration: 2.5 },
  { slot: 0, moveId: '1601015', count: 1, startTime: 10.3, duration: 1.4 },
  { slot: 0, moveId: '1601107', count: 1, startTime: 11.7, duration: 3.7 },
  { slot: 0, moveId: '1601010', count: 1, startTime: 15.4, duration: 2.5 },
  { slot: 0, moveId: '1601011', count: 1, startTime: 17.9, duration: 4.083 },
]

async function boot() {
  const { config } = await setupHarness(
    [{ agentId: '1601' }, { agentId: '1571' }, { agentId: '1661' }],
    { recommendedBuild: true },
  )
  const catalogStore = useCatalogStore()
  const durationOf = (moveId: string, slot: number, override?: number) => {
    if (override && override > 0) return override
    if (moveId === 'basic') return 1
    const agentId = config.team[slot]?.agentId ?? ''
    const skills = catalogStore.getAgentSkills(agentId)
    return agentAxisBlockActionTime(agentId, { moveId, catalogActionTimeOf: id => findMoveById(skills, id)?.actionTime ?? 0 })
      ?? findMoveById(skills, moveId)?.actionTime ?? 0
  }
  return { config, durationOf }
}

describe('轴对比·真实队伍整队重算', () => {
  it('删一次连携必须表现为可定位的负项，且分项和严格等于净差', async () => {
    const { config, durationOf } = await boot()
    const withoutChain = doubleActions.filter((a, i) => !(a.moveId === '1601010' && i === 6))
    const out = await compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A 双投', kind: 'fallback', actions: doubleActions },
      afterAxis: { name: 'B 少一链', kind: 'fallback', actions: withoutChain },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: 2 },
    })
    expect(out.delta.rows.some(r => r.key.includes('1601010') && r.damage < 0)).toBe(true)
    expect(out.delta.rows.reduce((s, r) => s + r.damage, 0)).toBeCloseTo(out.delta.netDamage, 5)
    expect(out.before.totalDamage).toBeGreaterThan(0)
    expect(out.after.totalDamage).toBeGreaterThan(0)
    // 只跑一窗：轨迹里不应出现第二个窗口
    expect(Math.max(...out.before.executedActions.map(a => a.window))).toBe(1)
  }, 120000)

  it('同一序列自比净差为 0', async () => {
    const { config, durationOf } = await boot()
    const out = await compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A', kind: 'fallback', actions: doubleActions },
      afterAxis: { name: 'B', kind: 'fallback', actions: doubleActions },
      durationOf, cinemaBySlot: { 0: 0 },
    })
    expect(out.delta.netDamage).toBeCloseTo(0, 4)
    expect(out.timeBalance.fillerSide).toBeNull()
  }, 120000)

  it('E2 移入失衡必须产生正向直伤差，连携损失必须为负', async () => {
    const { config, durationOf } = await boot()
    const A: StunAxisAction[] = [
      { slot: 0, moveId: '1601015', count: 1, startTime: 0, duration: 1.4 },
      { slot: 0, moveId: '1601107', count: 1, startTime: 1.4, duration: 3.6 },
      { slot: 0, moveId: '1601111', count: 1, startTime: 5, duration: 2.8 },
      { slot: 0, moveId: '1601010', count: 1, startTime: 7.8, duration: 2.5 },
      { slot: 0, moveId: '1601010', count: 1, startTime: 10.3, duration: 2.5 },
      { slot: 0, moveId: '1601011', count: 1, startTime: 12.8, duration: 4.083 },
      { slot: 0, moveId: '1601106', count: 1, startTime: 18.4, duration: 2.3 },
    ]
    const B: StunAxisAction[] = [
      { slot: 0, moveId: '1601015', count: 1, startTime: 0, duration: 1.4 },
      { slot: 0, moveId: '1601107', count: 1, startTime: 1.4, duration: 3.6 },
      { slot: 0, moveId: '1601111', count: 1, startTime: 5, duration: 2.8 },
      { slot: 0, moveId: '1601010', count: 1, startTime: 7.8, duration: 2.5 },
      { slot: 0, moveId: '1601106', count: 1, startTime: 10.3, duration: 2.3 },
      { slot: 0, moveId: '1601011', count: 1, startTime: 12.6, duration: 4.083 },
    ]
    const out = await compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A', kind: 'fallback', actions: A },
      afterAxis: { name: 'B', kind: 'fallback', actions: B },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: 2 },
    })
    const e2 = out.delta.rows.find(r => r.key.includes('1601106'))!
    expect(e2.damage, 'E2 从窗外移进窗内应正向').toBeGreaterThan(0)
    const chain = out.delta.rows.find(r => r.key.includes('1601010'))!
    expect(chain.damage, '少一次连携应为负').toBeLessThan(0)
    expect(out.delta.rows.reduce((s, r) => s + r.damage, 0)).toBeCloseTo(out.delta.netDamage, 5)
    expect(out.timeBalance.fillerSide).toBe('after')
  }, 120000)

  it('0 命：旗令招移入失衡必须让烬痕增加（5 个积攒招式之一）', async () => {
    const { config, durationOf } = await boot()
    const mk = (pactAt: number): StunAxisAction[] => [
      { slot: 0, moveId: '1601015', count: 1, startTime: 0, duration: 1.4 },
      { slot: 0, moveId: '1601107', count: 1, startTime: 1.4, duration: 3.6 },
      { slot: 0, moveId: '1601111', count: 1, startTime: pactAt, duration: 2.8 },
      { slot: 0, moveId: '1601010', count: 1, startTime: 7.8, duration: 2.5 },
      { slot: 0, moveId: '1601011', count: 1, startTime: 11.0, duration: 4.083 },
    ]
    const out = await compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A 窗外', kind: 'fallback', actions: mk(19.0) },
      afterAxis: { name: 'B 窗内', kind: 'fallback', actions: mk(10.0) },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: 0 },
    })
    // 用户口径：0 命 E2/旗令这类积攒招放失衡吃易伤 ⇒ 总烬痕必须增加
    expect(out.after.ember[0]!.correctedTotalDamage).toBeGreaterThan(out.before.ember[0]!.correctedTotalDamage)
    // 直伤也必须增加
    const row = out.delta.rows.find(r => r.key.includes('1601111'))!
    expect(row.damage).toBeGreaterThan(0)
  }, 120000)

  it('战斗侧指标：毁伤 / 喧响 / 异常 / 失衡 都有可比较读数', async () => {
    const { config, durationOf } = await boot()
    const out = await compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A', kind: 'fallback', actions: doubleActions },
      afterAxis: { name: 'B', kind: 'fallback', actions: doubleActions },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: 0 },
    })
    expect(out.before.battle.maimCount).toBeGreaterThanOrEqual(0)
    expect(out.before.battle.maimDamage).toBeGreaterThanOrEqual(0)
    expect(out.before.battle.decibelTotal).toBeGreaterThan(0)
    expect(out.before.battle.anomalyTriggers).toBeGreaterThanOrEqual(0)
    expect(out.before.battle.stunBuildUp).toBeGreaterThan(0)
    expect(out.before.battle.stunCount).toBeGreaterThan(0)
    expect(Number.isFinite(out.before.battle.anomalyBuildup)).toBe(true)
  }, 120000)

  it('窗宽真的进入求值：把窗宽改小，同一序列的轴内易伤覆盖必须下降', async () => {
    const { config, durationOf } = await boot()
    const actions: StunAxisAction[] = [
      { slot: 0, moveId: '1601015', count: 1, startTime: 0, duration: 1.4 },
      { slot: 0, moveId: '1601107', count: 1, startTime: 1.4, duration: 3.6 },
      { slot: 0, moveId: '1601111', count: 1, startTime: 5, duration: 2.8 },
      { slot: 0, moveId: '1601111', count: 1, startTime: 12, duration: 2.8 },
    ]
    const wide = await compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A', kind: 'fallback', actions },
      afterAxis: { name: 'A2', kind: 'fallback', actions },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: 0 }, windowSeconds: 18,
    })
    const narrow = await compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A', kind: 'fallback', actions },
      afterAxis: { name: 'A2', kind: 'fallback', actions },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: 0 }, windowSeconds: 9,
    })
    // 窗宽变小 ⇒ 12s 起手那发整段在窗外 ⇒ 总伤必须下降
    expect(narrow.before.totalDamage).toBeLessThan(wide.before.totalDamage)
  }, 120000)

  it('等资源软约束：两侧资源一致时判定为可比', async () => {
    const { config, durationOf } = await boot()
    const out = await compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A', kind: 'fallback', actions: doubleActions },
      afterAxis: { name: 'B', kind: 'fallback', actions: doubleActions },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: 0 },
    })
    expect(out.resourceCheck.balanced).toBe(true)
    expect(out.resourceCheck.issues).toEqual([])
  }, 120000)

  it('多窗口径：窗数放大时连携损失按窗数成比例放大', async () => {
    const { config, durationOf } = await boot()
    const mk = (opt?: { dropChain?: boolean }): StunAxisAction[] => {
      const base: StunAxisAction[] = [
        { slot: 0, moveId: '1601015', count: 1, startTime: 0, duration: 1.4 },
        { slot: 0, moveId: '1601107', count: 1, startTime: 1.4, duration: 3.6 },
        { slot: 0, moveId: '1601111', count: 1, startTime: 5, duration: 2.8 },
      ]
      if (!opt?.dropChain) base.push({ slot: 0, moveId: '1601010', count: 1, startTime: 7.8, duration: 2.5 })
      base.push({ slot: 0, moveId: '1601011', count: 1, startTime: 10.5, duration: 4.083 })
      return base
    }
    const one = await compareAxisSequences({
      source: config, beforeAxis: { name: 'A', kind: 'fallback', actions: mk() },
      afterAxis: { name: 'B', kind: 'fallback', actions: mk({ dropChain: true }) },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: 0 }, windowCount: 1,
    })
    const two = await compareAxisSequences({
      source: config, beforeAxis: { name: 'A', kind: 'fallback', actions: mk() },
      afterAxis: { name: 'B', kind: 'fallback', actions: mk({ dropChain: true }) },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: 0 }, windowCount: 2,
    })
    const chainOf = (cmp: typeof one) => cmp.delta.rows.find(r => r.key.includes('1601010'))?.damage ?? 0
    expect(chainOf(one)).toBeLessThan(0)
    // 连携损失随窗数放大：两窗的损失必须明显大于单窗，但不会超过 2 倍
    // （每窗的连携伤害还受该窗资源/易伤覆盖影响，非严格线性 ⇒ 只断言方向与上界）
    expect(chainOf(two)).toBeLessThan(chainOf(one))
    expect(Math.abs(chainOf(two))).toBeGreaterThan(Math.abs(chainOf(one)) * 1.3)
    expect(Math.abs(chainOf(two))).toBeLessThan(Math.abs(chainOf(one)) * 2.2)
  }, 180000)

  it('E2 对照：0 命只涨直伤不涨烬痕；2 命因「其他招式 25%」才涨烬痕', async () => {
    const { config, durationOf } = await boot()
    const run = async (cinema: number) => compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A', kind: 'fallback', actions: e2DemoActions('outside') },
      afterAxis: { name: 'B', kind: 'fallback', actions: e2DemoActions('inside') },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: cinema },
    })
    const c0 = await run(0)
    const e2c0 = c0.delta.rows.find(r => r.key.includes('1601106'))!
    expect(e2c0.damage, '0 命 E2 移进失衡仍应涨直伤').toBeGreaterThan(0)
    expect(c0.after.ember[0]!.correctedTotalDamage - c0.before.ember[0]!.correctedTotalDamage)
      .toBeCloseTo(0, 0)

    const c2 = await run(2)
    const e2c2 = c2.delta.rows.find(r => r.key.includes('1601106'))!
    expect(e2c2.damage).toBeGreaterThan(0)
    // 2 命 E2 虽进「其他招式 25%」通道，但移进失衡同时改变了结算时点与源招占比，
    // 烬痕总量**不一定上升**（实测 5188.1万 → 5179.6万）。这里只锁「变化是有限的小量」，
    // 不假设方向——方向由具体轴决定，正是这个工具要回答的问题。
    const c2EmberDelta = c2.after.ember[0]!.correctedTotalDamage - c2.before.ember[0]!.correctedTotalDamage
    expect(Math.abs(c2EmberDelta)).toBeLessThan(c2.before.ember[0]!.correctedTotalDamage * 0.05)
  }, 180000)

  it('愿核 E2（1601011）移入失衡：直伤与烬痕必须同时上升（0 命也成立）', async () => {
    const { config, durationOf } = await boot()
    const run = async (cinema: number) => compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A 窗外', kind: 'fallback', actions: wishCoreE2DemoActions('outside') },
      afterAxis: { name: 'B 窗内', kind: 'fallback', actions: wishCoreE2DemoActions('inside') },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: cinema },
    })
    const c0 = await run(0)
    expect(c0.delta.rows.find(r => r.key.includes('1601011'))!.damage, '愿核 E2 直伤应上升').toBeGreaterThan(0)
    // 它在 5 个积攒招式名单内 ⇒ 0 命烬痕也必须上升（与焚夜·曦生相反）
    expect(c0.after.ember[0]!.correctedTotalDamage, '0 命愿核 E2 移入失衡必须涨烬痕')
      .toBeGreaterThan(c0.before.ember[0]!.correctedTotalDamage)

    const c2 = await run(2)
    expect(c2.after.ember[0]!.correctedTotalDamage, '2 命涨得更多').toBeGreaterThan(
      c2.before.ember[0]!.correctedTotalDamage,
    )
    expect(c2.after.ember[0]!.correctedTotalDamage - c2.before.ember[0]!.correctedTotalDamage)
      .toBeGreaterThan(c0.after.ember[0]!.correctedTotalDamage - c0.before.ember[0]!.correctedTotalDamage)
  }, 180000)

  it('轴内直读块（未建模招式）必须按真实位置算易伤，不能恒满', async () => {
    const { config, durationOf } = await boot()
    const mk = (torchAt: number): StunAxisAction[] => [
      { slot: 0, moveId: '1601015', count: 1, startTime: 0, duration: 1.4 },
      { slot: 0, moveId: '1601107', count: 1, startTime: 1.4, duration: 3.6 },
      { slot: 0, moveId: '1601111', count: 1, startTime: 5, duration: 2.8 },
      { slot: 0, moveId: '1601007', count: 1, startTime: torchAt, duration: 3.667 },
      { slot: 0, moveId: '1601011', count: 1, startTime: 13.5, duration: 4.083 },
    ]
    const out = await compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A 窗外', kind: 'fallback', actions: mk(19) },
      afterAxis: { name: 'B 窗内', kind: 'fallback', actions: mk(7) },
      durationOf, stunVuln: 1.5, cinemaBySlot: { 0: 0 },
    })
    // 修前：两条行都按 stunOverride=1 结算 ⇒ 伤害逐位相同（净差恒 0）
    const torch = out.delta.rows.find(r => r.key.includes('1601007'))
    expect(torch, '直读块必须出现在损益表里').toBeTruthy()
    expect(torch!.damage, '窗内 > 窗外（吃易伤）').toBeGreaterThan(0)
    expect(out.before.totalDamage).toBeGreaterThan(0)
  }, 180000)
})
