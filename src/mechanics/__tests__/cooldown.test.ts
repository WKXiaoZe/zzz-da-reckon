import { describe, expect, it } from 'vitest'
import { cooldownTriggerCap } from '@/mechanics/cooldown'

describe('cooldownTriggerCap', () => {
  it('首次机会在0秒，后续按CD且整数右端不提前计下一次', () => {
    expect(cooldownTriggerCap(0, 2)).toBe(1)
    expect(cooldownTriggerCap(1.999, 2)).toBe(1)
    expect(cooldownTriggerCap(2, 2)).toBe(1)
    expect(cooldownTriggerCap(2.001, 2)).toBe(2)
    expect(cooldownTriggerCap(180, 2)).toBe(90)
    expect(cooldownTriggerCap(180, 3)).toBe(60)
    expect(cooldownTriggerCap(180, 10)).toBe(18)
  })

  it('非正CD不制造无限次数，负战斗时间只有首次机会', () => {
    expect(cooldownTriggerCap(180, 0)).toBe(0)
    expect(cooldownTriggerCap(-1, 10)).toBe(1)
  })
})
