import { describe, it, expect } from 'vitest'
import { stunProfileOf, stunBonusOf, boundsOf, normalizeBoardState } from '@/composables/manualBoard'

describe('stunProfileOf · 解析（非法输入 = 没填，不造 0）', () => {
  const ok = { poolDps: 223140, axisDps: 231940, coverage: 0.2111, axisBaseCoverage: 0.2365, stunVuln: 1.5 }

  it('正常输入逐字段还原', () => {
    const p = stunProfileOf(ok)!
    expect(p.poolDps).toBeCloseTo(223140, 6)
    expect(p.axisDps).toBeCloseTo(231940, 6)
    expect(p.coverage).toBeCloseTo(0.2111, 6)
    expect(p.axisBaseCoverage).toBeCloseTo(0.2365, 6)
    expect(p.stunVuln).toBe(1.5)
  })

  it('poolDps = 0 ⇒ null（算不出 B 的分母）', () => {
    expect(stunProfileOf({ ...ok, poolDps: 0 })).toBeNull()
  })

  it('coverage = 0 ⇒ null（同上）', () => {
    expect(stunProfileOf({ ...ok, coverage: 0 })).toBeNull()
  })

  it('非对象 ⇒ null', () => {
    expect(stunProfileOf(null)).toBeNull()
    expect(stunProfileOf('x')).toBeNull()
    expect(stunProfileOf(42)).toBeNull()
  })

  it('coverage 越界钳到 1；stunVuln 缺省 = 1.5', () => {
    const p = stunProfileOf({ ...ok, coverage: 3, stunVuln: 0 })!
    expect(p.coverage).toBe(1)
    expect(p.stunVuln).toBe(1.5)
  })

  it('perSlot 过滤无效项 + 按 share 降序', () => {
    const p = stunProfileOf({
      ...ok,
      perSlot: [
        { agentId: '1641', name: '菲', b: 1.352, share: 0.051 },
        { agentId: '1561', name: '维', b: 0.797, share: 0.587 },
        { agentId: '1581', name: '丹', b: 1.651, share: 0.362 },
        { agentId: '', b: 2 },
        { agentId: '9999', b: 0 },
      ],
    })!
    expect(p.perSlot.map(x => x.agentId)).toEqual(['1561', '1581', '1641'])
    expect(p.perSlot[0].share).toBeCloseTo(0.587, 6)
  })
})

describe('boundsOf · 参数上下限（用户口径：用难度曲线的上下限，不用实测值）', () => {
  it('正常解析 + note 保留', () => {
    const b = boundsOf({ ranges: [{ key: '弹刀', unit: '次', min: 0, mid: 8, max: 50, note: '全队池' }] })!
    expect(b.ranges).toHaveLength(1)
    expect(b.ranges[0]).toMatchObject({ key: '弹刀', unit: '次', min: 0, mid: 8, max: 50, note: '全队池' })
  })

  it('缺 mid ⇒ 不造 0（页面显示「中间值待定」）', () => {
    const b = boundsOf({ ranges: [{ key: '弹刀', min: 0, max: 50 }] })!
    expect(b.ranges[0].mid).toBeUndefined()
  })

  it('mid 越界 ⇒ 钳回 [min,max]（不静默丢项）', () => {
    const b = boundsOf({ ranges: [{ key: 'x', min: 0, mid: 999, max: 50 }] })!
    expect(b.ranges[0].mid).toBe(50)
  })

  it('max < min ⇒ 丢项（录错不翻过来）', () => {
    const b = boundsOf({ ranges: [{ key: 'bad', min: 50, max: 10 }, { key: 'ok', min: 0, max: 5 }] })!
    expect(b.ranges.map(r => r.key)).toEqual(['ok'])
  })

  it('全空 ⇒ null（页面不画那一栏）', () => {
    expect(boundsOf({ ranges: [] })).toBeNull()
    expect(boundsOf(null)).toBeNull()
  })
})

describe('stunProfileOf · bounds / axisSource 随点走', () => {
  it('两个可选字段都能解析出来', () => {
    const p = stunProfileOf({
      poolDps: 100, coverage: 0.3, axisSource: 'preset',
      bounds: { ranges: [{ key: '弹刀', min: 0, max: 50 }] },
    })!
    expect(p.axisSource).toBe('preset')
    expect(p.bounds?.ranges).toHaveLength(1)
  })

  it('axisSource 非法值 ⇒ 不写（不猜）', () => {
    const p = stunProfileOf({ poolDps: 100, coverage: 0.3, axisSource: 'magic' })!
    expect(p.axisSource).toBeUndefined()
  })
})

describe('stunBonusOf · 轴模式加成读数', () => {
  it('c̄ 相同 ⇒ capacity = 1、upliftFromCoverage = 1', () => {
    const r = stunBonusOf({ poolDps: 100, axisDps: 100, coverage: 0.3, axisBaseCoverage: 0.3, stunVuln: 1.5, perSlot: [] })
    expect(r.capacity).toBeCloseTo(1, 10)
    expect(r.upliftFromCoverage).toBeCloseTo(1, 10)
  })

  it('B43 实测：0.2111 → 0.2365 ⇒ capacity 1.120、易伤层 +1.15%（其余来自次数变化）', () => {
    const r = stunBonusOf({ poolDps: 223140, axisDps: 231940, coverage: 0.2111, axisBaseCoverage: 0.2365, stunVuln: 1.5, perSlot: [] })
    expect(r.capacity).toBeCloseTo(1.1203, 3)
    expect(r.upliftFromCoverage - 1).toBeCloseTo(0.01149, 4)
    // 实测总伤比才是权威（含次数变化）
    expect(r.uplift).toBeCloseTo(231940 / 223140, 6)
  })

  it('没填 axisBaseCoverage ⇒ 回落到 coverage（此时 B = 1，不假装有加成）', () => {
    const r = stunBonusOf({ poolDps: 100, axisDps: 100, coverage: 0.3, stunVuln: 1.5, perSlot: [] })
    expect(r.capacity).toBeCloseTo(1, 10)
  })

  it('m = 1（无失衡易伤）⇒ 易伤层恒 1，capacity 仍能 > 1（那是纯排布，不是易伤）', () => {
    const r = stunBonusOf({ poolDps: 100, axisDps: 100, coverage: 0.2, axisBaseCoverage: 0.5, stunVuln: 1, perSlot: [] })
    expect(r.upliftFromCoverage).toBeCloseTo(1, 10)
    expect(r.capacity).toBeCloseTo(2.5, 10)
  })
})

describe('normalizeBoardState · stunProfile 随点走', () => {
  it('合法圈进点、非法丢弃（不造半个对象）', () => {
    const s = normalizeBoardState({
      points: [
        { id: 'a', mainAgentId: '1581', dps: 1, stunProfile: { poolDps: 100, coverage: 0.3 } },
        { id: 'b', mainAgentId: '1581', dps: 2, stunProfile: { poolDps: 0, coverage: 0.3 } },
      ],
    })
    expect(s.points[0].stunProfile?.poolDps).toBeCloseTo(100, 6)
    expect(s.points[1].stunProfile).toBeUndefined()
  })
})