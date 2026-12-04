// 测试文件拆分判据：逐 describe 主体 SHA-256 全等，并保持静态/运行测试名与条数不变。
// 条数只能证明没丢没重；SHA 全等才证明主体逐字未改。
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
