import { describe, expect, it } from 'vitest'
import { applyEffect } from '@/core/buff'
import { getAnomalyCritStats } from '@/core/anomalyPool/helpers'
import { emptyPanel } from '@/core/panel'
import type { BuffEffect, StatId } from '@/types/catalog'

function probeEffect(stat: StatId, value: number): BuffEffect {
  return {
    id: `axis-remaining6-${stat}`,
    type: 'fixed',
    stat,
    mode: 'pct',
    value,
    target: { kind: 'default' },
  }
}

// 仅锁有独立事实源的精确口径；其余五项诊断见 axis-buff-remaining6-diagnosis-2026-12-09.md。
describe('轴 Buff 剩余六项：仅有独立事实源的通道锁', () => {
  it('iceBreakCritDmg=50 只进冰/碎冰暴伤，不冒充通用异常暴伤', () => {
    const panel = { ...emptyPanel(), anomalyCritRate: 100 }
    applyEffect(panel, probeEffect('iceBreakCritDmg', 50))

    expect(getAnomalyCritStats(panel, 'ice').dmg).toBe(50)
    expect(getAnomalyCritStats(panel, 'fire').dmg).toBe(0)
    expect(panel.anomalyCritDmg).toBe(0)
  })

  it('负控：通用 anomalyCritDmg=50 同时作用于冰与火，不能表达冰破专属', () => {
    const panel = { ...emptyPanel(), anomalyCritRate: 100 }
    applyEffect(panel, probeEffect('anomalyCritDmg', 50))

    expect(getAnomalyCritStats(panel, 'ice').dmg).toBe(50)
    expect(getAnomalyCritStats(panel, 'fire').dmg).toBe(50)
    expect(panel.anomalyCritDmg).toBe(50)
  })
})
