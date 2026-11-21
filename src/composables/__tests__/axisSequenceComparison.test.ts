import { describe, expect, it } from 'vitest'
import { balanceAxisSequenceTime, buildAxisSequenceDelta, axisSequenceWorkSeconds } from '@/composables/axisSequenceComparison'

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
