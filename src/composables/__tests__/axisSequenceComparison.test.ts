import { describe, expect, it } from 'vitest'
import {
  axisSequenceLabel, balanceAxisSequenceTime, buildAxisSequenceDelta, buildAxisSequenceDeltaN,
  axisSequenceWorkSeconds,
} from '@/composables/axisSequenceComparison'

const act = (moveId: string, startTime: number, count = 1) => ({ slot: 0, moveId, count, startTime })
const duration = (moveId: string) => moveId === 'basic' ? 1 : ({ e2: 2, chain: 3 }[moveId] ?? 1)

describe('双序列轴对比纯函数', () => {
  it('等时间按动作净耗时：只给较短一侧补平A，并指出补在哪边', () => {
    const a = [act('e2', -2), act('chain', 2)]
    const b = [act('e2', 0)]
    expect(axisSequenceWorkSeconds(a, duration)).toBe(5)
    expect(axisSequenceWorkSeconds(b, duration)).toBe(2)
    const bal = balanceAxisSequenceTime(a, b, duration)
    expect(bal.fillerSeconds).toBe(3)
    expect(bal.fillerSide).toBe('after')
  })

  it('直伤差 + 烬痕修正 + 平A补时 = 总盈亏，结算大招本体不重复计', () => {
    const row = (moveId: string, totalDamage: number) => ({
      id: moveId, slot: 0, agentId: 'a', agentName: 'A', type: '直伤' as const,
      name: moveId, element: 'fire', source: '测试', count: 1, perDamage: totalDamage,
      totalDamage, note: '', moveId,
    })
    const ember = (engineTotalDamage: number, ownEngineDamage: number, ownSourceWeightedDamage: number) => ({
      settlementMoveId: 'ult', engineTotalDamage, ownEngineDamage, ownSourceWeightedDamage,
      correctedTotalDamage: engineTotalDamage - ownEngineDamage + ownSourceWeightedDamage,
      settlementBaseDamage: 100, sources: [],
    })
    const delta = buildAxisSequenceDelta({
      beforeRows: [row('chain', 300), row('e2', 100), row('ult', 200)],
      afterRows: [row('e2', 180), row('ult', 260)],
      beforeEmber: [ember(100, 80, 80)],
      afterEmber: [ember(160, 80, 130)],
      fillerSeconds: 3,
      fillerDamagePerSecond: 10,
    })
    // 结算行先剥旧积蓄：A = 600；B = 440 + 30(平A补时) + 50(烬痕修正) = 520 ⇒ 净差 −80
    expect(delta.netDamage).toBeCloseTo(-80, 8)
    expect(delta.rows.find(r => r.key === 'ember')?.damage).toBeCloseTo(110, 8)
    expect(delta.rows.find(r => r.key === 'filler')?.damage).toBeCloseTo(30, 8)
    expect(delta.rows.find(r => r.key === 'move:0:ult')?.damage).toBeCloseTo(0, 8)
    // 每一分净差都必须能在表中定位
    expect(delta.rows.reduce((s, r) => s + r.damage, 0)).toBeCloseTo(delta.netDamage, 8)
  })
})

/**
 * N 条序列（用户 2026-11-28：「希望给多个轴拖动修改的机会……这样捏出两个或多个轴对比就可以比较伤害和其他数值」）。
 *
 * 判据形态 = **同一条序列放三条**：多序列口径下「同一份输入 ⇒ 极差为 0、基准差为 0」，
 * 且 Σ行 ≡ 每条自己的总伤（多轴对比最容易出的错，就是把某条的总伤算成「两条的差」）。
 */
describe('多序列轴对比（3 条以上）', () => {
  const row = (moveId: string, totalDamage: number) => ({
    id: moveId, slot: 0, agentId: 'a', agentName: 'A', type: '直伤' as const,
    name: moveId, element: 'fire', source: '测试', count: 1, perDamage: totalDamage,
    totalDamage, note: '', moveId,
  })

  it('同一份输入放三条：逐列读数相同、极差 0、净差 0', () => {
    const same = [row('e2', 100), row('chain', 300)]
    const delta = buildAxisSequenceDeltaN({
      sides: [{ rows: same }, { rows: same }, { rows: same }],
      fillerDamagePerSecond: 10,
    })
    for (const r of delta.rows) {
      expect(new Set(r.values.map(v => v.toFixed(6))).size, `${r.key} 三条读数应相同`).toBe(1)
      expect(r.bestIndex, '全相等不点名').toBeNull()
      expect(r.worstIndex).toBeNull()
    }
    expect(delta.netDamage).toBe(0)
    expect(delta.beforeDamage).toBeCloseTo(delta.afterDamage, 8)
  })

  it('三条各自不同：每列总伤 = 该列损益行之和，基准差只对基准', () => {
    const delta = buildAxisSequenceDeltaN({
      sides: [
        { rows: [row('e2', 100)], fillerSeconds: 0 },
        { rows: [row('e2', 180)], fillerSeconds: 2 },
        { rows: [row('e2', 140), row('chain', 40)], fillerSeconds: 0 },
      ],
      fillerDamagePerSecond: 10,
    })
    const total = (i: number) => delta.rows.reduce((s, r) => s + (r.values[i] ?? 0), 0)
    // B：直伤 180 + 补时 2s×10 = 200；C：140+40 = 180
    expect(total(0)).toBeCloseTo(100, 8)
    expect(total(1)).toBeCloseTo(200, 8)
    expect(total(2)).toBeCloseTo(180, 8)
    expect(delta.rows.find(r => r.key === 'filler')?.values).toEqual([0, 20, 0])
    // 极差：e2 = 100/180/140 ⇒ 最高是 B(1)、最低是 A(0)
    const e2 = delta.rows.find(r => r.key === 'move:0:e2')!
    expect(e2.bestIndex).toBe(1)
    expect(e2.worstIndex).toBe(0)
    // 兼容字段：before/after 仍是「A 列 / B 列」（两条序列口径），damage 与净差同源 = 末列 − 首列
    expect(e2.before).toBe(100)
    expect(e2.after).toBe(180)
    expect(e2.damage).toBe(40)
    expect(delta.netDamage, '净差口径仍 = 末列 − 首列').toBeCloseTo(80, 8)
    // 不变量：Σ行 ≡ 净差（多序列时同样成立，否则残差无法定位）
    expect(delta.rows.reduce((s, r) => s + r.damage, 0)).toBeCloseTo(delta.netDamage, 8)
  })

  it('多条时按极差排序（换轴能改变多少），而不是按 A→B 的差', () => {
    const delta = buildAxisSequenceDeltaN({
      sides: [
        { rows: [row('small', 10), row('big', 1000)] },
        { rows: [row('small', 12), row('big', 1000)] },
        { rows: [row('small', 30), row('big', 1000)] },
      ],
      fillerDamagePerSecond: 10,
    })
    // 大招三条一模一样（极差 0 ⇒ 换轴没影响），小招差 20 ⇒ 小招才是「换轴能改变多少」的那一行
    expect(delta.rows.every(r => r.values.length === 3)).toBe(true)
    expect(delta.rows[0]!.key).toBe('move:0:small')
  })

  it('序列标签：A/B/C… 与页头、结果表同源', () => {
    expect([0, 1, 2, 25].map(axisSequenceLabel)).toEqual(['A', 'B', 'C', 'Z'])
    expect(axisSequenceLabel(26)).toBe('#27')
  })
})
