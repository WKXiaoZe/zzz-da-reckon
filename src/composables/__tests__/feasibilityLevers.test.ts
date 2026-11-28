/**
 * 可行性阶梯的「有没有杠杆」判据（2026-11-28）。
 *
 * 判据意义：这两条函数是**跳过整条试算臂**的唯一入口。跳过是性能优化，
 * 前提必须是「输入逐位不变 ⇒ 结果必然相同」；只要有一条不成立，就会变成**改落点**的隐性 bug。
 * 所以本文件的负控比正控更重要：全 0 才跳过、有一个 > 0 就必须照旧扫。
 */
import { describe, expect, it } from 'vitest'
import { hasAxisAutoTrimLever, hasDownscaleLever } from '@/composables/resourceCalc/feasibilityLevers'

const cfg = (over: Record<string, number> = {}, agentId = '1601') => ({
  agentId,
  slot: 0,
  parryCount: 0,
  blockCount: 0,
  dualCounterCount: 0,
  dodgeCounterCount: 0,
  autoEvadeCount: 0,
  ...over,
})

describe('hasDownscaleLever（降配臂的杠杆前置判据）', () => {
  it('全 0 ⇒ 无杠杆（scale 映射到同一份输入，17 档试算必然同结果）', () => {
    expect(hasDownscaleLever([cfg(), cfg(), cfg()])).toBe(false)
  })

  it('★ 任一可缩字段 > 0 ⇒ 有杠杆（负控：不许跳过真会变的档）', () => {
    expect(hasDownscaleLever([cfg(), cfg({ parryCount: 1 }), cfg()])).toBe(true)
    expect(hasDownscaleLever([cfg(), cfg(), cfg({ autoEvadeCount: 3 })])).toBe(true)
    expect(hasDownscaleLever([cfg({ blockCount: 1 })])).toBe(true)
  })

  it('★ 晚于最小档的值也算有杠杆：最小档 0.0625 才能把它舍入成 0，仍要扫', () => {
    // 0.0625 × 8 = 0.5 → Math.round = 1 ⇒ 仍有变化；只有先证明「最小档也不变」才可跳过，
    // 而本判据保守：> 0 即视为有杠杆。
    expect(hasDownscaleLever([cfg({ dodgeCounterCount: 8 })])).toBe(true)
  })

  it('空队伍 ⇒ 无杠杆（不是因为算好了，而是没有可缩的输入）', () => {
    expect(hasDownscaleLever([])).toBe(false)
  })
})

describe('hasAxisAutoTrimLever（挤压臂的杠杆前置判据）', () => {
  it('队里没有声明 axisSwaySupply 的角色 ⇒ 无杠杆（axisAutoTrim 全库唯一读者是般岳）', () => {
    // 1601 挽昼 / 1621 洛克茜 / 1661 知更鸟：都不声明该能力
    expect(hasAxisAutoTrimLever([{ agentId: '1601' }, { agentId: '1621' }, { agentId: '1661' }])).toBe(false)
  })

  it('★ 队里有声明者 ⇒ 有杠杆（负控：般岳 1471 必须在场时才启用挤压臂）', () => {
    expect(hasAxisAutoTrimLever([{ agentId: '1471' }])).toBe(true)
  })

  it('未收录角色 / 空队 ⇒ 无杠杆（不炸）', () => {
    expect(hasAxisAutoTrimLever([{ agentId: 'no-such-agent' }])).toBe(false)
    expect(hasAxisAutoTrimLever([])).toBe(false)
  })
})
