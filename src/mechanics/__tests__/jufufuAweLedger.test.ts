import { describe, expect, it } from 'vitest'
import { buildObservedJufufuAweLedger } from '@/mechanics/timelines/jufufuAweLedger'
import { buildObservedJufufuAweFromReplay } from '@/composables/jufufuReplayAwe'
import { B32_SPINS, B35_SPINS } from '@/composables/__tests__/fixtures/replayTriggerObservations'
import { B32_HOTLIMIT_OPENING, B32_HOTLIMIT_WRITES, B35_HOTLIMIT_OPENING, B35_HOTLIMIT_WRITES } from './fixtures/jufufuHotlimitObservations'

const writes = (rows: readonly (readonly [number, number])[]) => rows.map(([delta, after]) => ({ delta, after }))

describe('橘福福Hotlimit逐笔实际资源账', () => {
  it('B35实收3385、79次旋转实得1975、自动消耗33、期末85', () => {
    const result = buildObservedJufufuAweLedger({ opening: B35_HOTLIMIT_OPENING, writes: writes(B35_HOTLIMIT_WRITES), spinHitCount: B35_SPINS.length })
    expect(result).toMatchObject({ totalGain: 3385, spinCount: 79, spinWriteCount: 79, spinGain: 1975, nonSpinGain: 1410, spinGainGap: 0, automaticTigerChainCount: 33, actualSpend: 3300, final: 85 })
    expect(result.nonSpinGain + result.spinGain).toBe(result.totalGain)
  })

  it('B32实收3300、70次旋转实得1725；25差额保留未定而非强指封顶', () => {
    const result = buildObservedJufufuAweLedger({ opening: B32_HOTLIMIT_OPENING, writes: writes(B32_HOTLIMIT_WRITES), spinHitCount: B32_SPINS.length })
    expect(result).toMatchObject({ totalGain: 3300, spinCount: 70, spinWriteCount: 69, spinGain: 1725, nonSpinGain: 1575, spinGainGap: 25, automaticTigerChainCount: 33, actualSpend: 3300, final: 0 })
    expect(result.nonSpinGain + result.spinGain).toBe(result.totalGain)
    expect(result).not.toHaveProperty('spinCapLoss')
  })

  it('到达上限但无25写时保留收益缺口，不把名义25算实收', () => {
    const result = buildObservedJufufuAweLedger({ opening: 0, writes: writes([[100,100],[100,200],[-100,100]]), spinHitCount: 1 })
    expect(result).toMatchObject({ totalGain: 200, spinCount: 1, spinWriteCount: 0, spinGain: 0, nonSpinGain: 200, spinGainGap: 25, automaticTigerChainCount: 1, actualSpend: 100, final: 100 })
  })

  it('重复hit按计数保留，空hit时任何25写都说明输入不完整', () => {
    const repeated = buildObservedJufufuAweLedger({ opening: 0, writes: writes([[25,25],[25,50],[25,75]]), spinHitCount: 3 })
    expect(repeated).toMatchObject({ spinCount: 3, spinWriteCount: 3, spinGain: 75, totalGain: 75, final: 75 })
    const empty = buildObservedJufufuAweLedger({ opening: 0, writes: [], spinHitCount: 0 })
    expect(empty).toMatchObject({ spinCount: 0, spinGain: 0, totalGain: 0, automaticTigerChainCount: 0, final: 0 })
    expect(() => buildObservedJufufuAweLedger({ opening: 0, writes: writes([[25,25]]), spinHitCount: 0 })).toThrow('exceeds')
  })

  it('非法次数与余额不连续失败，不用聚合总额修平输入', () => {
    expect(() => buildObservedJufufuAweLedger({ opening: 0, writes: [], spinHitCount: -1 })).toThrow('spinHitCount')
    expect(() => buildObservedJufufuAweLedger({ opening: 0, writes: [], spinHitCount: 0.5 })).toThrow('spinHitCount')
    expect(() => buildObservedJufufuAweLedger({ opening: 0, writes: writes([[25,26]]), spinHitCount: 0 })).toThrow('balance')
  })

  it('replay转换只按owner/moveId计旋转数，不借另一套时钟逐hit关联', () => {
    const result = buildObservedJufufuAweFromReplay({
      hits: [{ moveId: '1391010', damage_owner_id: '1391' }, { moveId: '1391010', damage_owner_id: '1451' }],
      properties: { timelines: { Fufu_Hotlimit: { opening: 0, writes: [{ delta: 25, after: 25 }] } } },
    })
    expect(result).toMatchObject({ spinCount: 1, spinGain: 25, totalGain: 25, final: 25, spinGainGap: 0 })
  })
})
