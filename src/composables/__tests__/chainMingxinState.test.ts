import { beforeAll, describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { allocateChainEventCounts, resolveChainEventStates } from '@/core/resource/moveLookup'
import { predictYeshuguangChainStates, yeshuguangChainStatesFromReplay } from '@/mechanics/agents/yeshuguang'
import { resolveChainGiftState } from '@/composables/resourceCalc/chainGift'
import type { CharacterResourceResult, ResourceCalcConfig } from '@/types/resource'

async function builtConfig(team: Array<{ agentId: string }>): Promise<ResourceCalcConfig> {
  await setupHarness(team)
  const calc = useResourceCalc()
  for (let i = 0; i < 50; i++) {
    void calc.resourceResult.value
    const value = calc.resourceConfig.value
    if (value && value.characters.length === team.length) return JSON.parse(JSON.stringify(value)) as ResourceCalcConfig
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error('resourceConfig 未就绪')
}

describe('叶瞬光 / 琉音逐窗逐 Chain 状态分配', () => {
  let config: ResourceCalcConfig
  beforeAll(async () => {
    config = await builtConfig([{ agentId: '1481' }, { agentId: '1431' }, { agentId: '1441' }])
  })

  it('琉音普通 Chain 为 0，叶瞬光每窗基础为 2，并接收同源转大扣减输入', () => {
    const liuyin = config.characters.find(c => c.agentId === '1481')!
    const yeshuguang = config.characters.find(c => c.agentId === '1431')!
    expect(liuyin.chainCountPerStun).toBe(0)
    expect(yeshuguang.chainCountPerStun).toBe(2)
    expect(yeshuguang.chainGiftTotal).toBe(yeshuguang.yeshuguangGiftUltCount ?? 0)
  })

  it('每窗 2/1/0 由当窗转大扣减；转大进境只影响当窗剩余 Chain', () => {
    const states = predictYeshuguangChainStates({
      chainCounts: [2, 1, 0], giftCounts: [0, 1, 2], decibelForms: 0,
    })
    expect(states).toEqual(['default', 'default', 'mingxin'])
    expect(predictYeshuguangChainStates({
      chainCounts: [2, 2, 1], giftCounts: [0, 0, 0], decibelForms: 1,
    })).toEqual(['mingxin', 'mingxin', 'default', 'default', 'default'])
  })

  it('境内多次、归尘后普通、再次进境；B43 实测序列是普通1+明心2', () => {
    const actions = [
      { castMoveId: 1431028 },
      { castMoveId: 1431026 },
      { agentId: '1431', castMoveId: 1431026 },
      { agentId: '1431', castMoveId: 1431019 },
      { agentId: '1431', castMoveId: 1431024 },
      { agentId: '1431', castMoveId: 1431025 },
      { agentId: '1431', castMoveId: 1431026 },
      { agentId: '1481', castMoveId: 1481005 },
    ]
    expect(yeshuguangChainStatesFromReplay(actions)).toEqual(['mingxin', 'mingxin', 'default', 'mingxin'])
    const b43 = yeshuguangChainStatesFromReplay([
      { agentId: '1431', castMoveId: 1431025 },
      { agentId: '1431', castMoveId: 1431026 },
      { agentId: '1431', castMoveId: 1431019 },
      { agentId: '1431', castMoveId: 1431024 },
      { agentId: '1431', castMoveId: 1431025 },
      { agentId: '1431', castMoveId: 1431026 },
    ])
    const yeshuguang = config.characters.find(c => c.agentId === '1431')!
    const resolved = resolveChainEventStates(3, { ...yeshuguang, chainEventStates: b43 })!
    const counts = allocateChainEventCounts(3, index => resolved[index] ?? 'default')
    expect(counts).toEqual([{ state: 'mingxin', count: 2 }, { state: 'default', count: 1 }])
    expect(counts.map(row => yeshuguang.chainVariants?.[row.state]?.moveId).sort()).toEqual(['1431024', '1431026'])
  })

  it('chainGift 复用 rowBuild 写入结果的逐次序列；其他角色不变体', () => {
    const yeshuguang = config.characters.find(c => c.agentId === '1431')!
    const target = { chainEventStates: ['mingxin', 'default'] } as unknown as CharacterResourceResult
    expect(resolveChainGiftState(yeshuguang, 0, undefined, target.chainEventStates)).toBe('mingxin')
    expect(resolveChainGiftState(yeshuguang, 1, undefined, target.chainEventStates)).toBe('default')
    const other = config.characters.find(c => c.agentId === '1441')!
    expect(other.chainVariants).toBeUndefined()
    expect(resolveChainEventStates(3, other)).toBeUndefined()
  })
})
