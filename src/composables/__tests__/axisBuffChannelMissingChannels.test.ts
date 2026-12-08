import { describe, expect, it } from 'vitest'
import { applyEffect } from '@/core/buff'
import { getAnomalyCritStats } from '@/core/anomalyPool/helpers'
import { emptyPanel } from '@/core/panel'
import { calcPenetrationPower } from '@/data/penetrationPower'
import type { BuffEffect, StatId } from '@/types/catalog'

function probeEffect(stat: StatId, value: number): BuffEffect {
  return {
    id: `axis-probe-${stat}`,
    type: 'fixed',
    stat,
    mode: 'pct',
    value,
    target: { kind: 'default' },
  }
}

// DEBT_READY：正确修复需要越出 worker 允许文件；本文件有意留红，不 zc done、不提交。
describe('轴 Buff 缺失通道（debt-ready 停止红测）', () => {
  it('BLOCKED sheerForcePct=25 由真实贯穿力公式消费，最终值 2100→2625 且不塞 flat', () => {
    const panel = { ...emptyPanel(), atk: 3000, hp: 10000, sheerForceFlat: 200 }
    expect(calcPenetrationPower(panel)).toBe(2100)

    applyEffect(panel, probeEffect('sheerForcePct', 25))

    expect(calcPenetrationPower(panel)).toBeCloseTo(2625, 9)
    expect(panel.sheerForceFlat).toBe(200)
  })

  it('BLOCKED iceBreakCritRate=50 只进冰/碎冰暴击，不冒充通用异常暴击', () => {
    const panel = { ...emptyPanel(), anomalyCritDmg: 100 }
    applyEffect(panel, probeEffect('iceBreakCritRate', 50))

    expect(getAnomalyCritStats(panel, 'ice').rate).toBe(50)
    expect(getAnomalyCritStats(panel, 'fire').rate).toBe(0)
    expect(panel.anomalyCritRate).toBe(0)
  })
})
