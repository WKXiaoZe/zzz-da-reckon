import { beforeEach } from 'vitest'
import { mockStaticFetch, newPiniaWithFixtures } from '@/test/harness'

export const baseConfig = {
  wEngineId: '', wEngineModLevel: 5,
  driveDisc: { fourPieceSetId: '', twoPieceSetId: '', mainStats: { 4: 'atkPct' as any, 5: 'fireDmg' as any, 6: 'critRate' as any }, subStatAllocation: {} },
  parryCount: 10, dodgeCounterCount: 6, blockCount: 20, chainCountPerStun: 0, basicAttackTimeWeight: 1,
}

// 每个用例一份干净 pinia + fetch stub；仅由确实跨文件的般岳测试共享。
export function setupBanyueTest() {
  beforeEach(() => {
    newPiniaWithFixtures()
    mockStaticFetch()
  })
}
