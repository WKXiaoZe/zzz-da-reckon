import { describe, expect, it } from 'vitest'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { COMBO_ALIGN_PREDICTION_DEFAULTS } from '@/data/comboAlignPredictionDefaults'
import { setupHarness } from '@/test/harness'

function characterOf(cfg: ReturnType<typeof useResourceCalc>['resourceConfig']['value'], agentId: string) {
  return cfg?.characters.find(character => character.agentId === agentId)
}

describe('三队统一合轴预测默认', () => {
  it('只登记叶两招与照E/Q/连携，buildCharConfig消费默认且非目标不变', async () => {
    expect(COMBO_ALIGN_PREDICTION_DEFAULTS).toEqual({
      '1431': { '1431016': 1, '1431019': 1 },
      '1341': { '1341010': 1, '1341013': 1, '1341014': 1 },
    })
    await setupHarness([{ agentId: '1431' }, { agentId: '1341' }, { agentId: '1061' }])
    const calc = useResourceCalc()
    const cfg = calc.resourceConfig.value
    const ye = characterOf(cfg, '1431')
    const zhao = characterOf(cfg, '1341')
    const other = characterOf(cfg, '1061')
    expect(ye?.comboAlignRatioByMoveId?.['1431016']).toBe(1)
    expect(ye?.comboAlignRatioByMoveId?.['1431019']).toBe(1)
    expect(zhao?.exSpecialMoveId).toBe('1341010')
    expect(zhao?.exSpecialComboAlignRatio).toBe(1)
    expect(zhao?.chainMoveId).toBe('1341013')
    expect(zhao?.chainComboAlignRatio).toBe(1)
    expect(zhao?.ultimateMoveId).toBe('1341014')
    expect(zhao?.ultimateComboAlignRatio).toBe(1)
    expect(zhao?.comboAlignRatioByMoveId?.['1341008'] ?? 0).toBe(0)
    expect(ye?.comboAlignRatioByMoveId?.['1431008'] ?? 0).toBe(0)
    const otherRatios = Object.values(other?.comboAlignRatioByMoveId ?? {})
    expect(otherRatios.length).toBeGreaterThan(0)
    expect(otherRatios.every(ratio => ratio === 0)).toBe(true)
  })

  it('store显式/observed覆盖含0与两场历史比例，均优先于统一默认', async () => {
    const { config } = await setupHarness([{ agentId: '1431' }, { agentId: '1341' }, { agentId: '1061' }])
    const calc = useResourceCalc()
    for (const ratio of [0, 0.65, 0.7457738337030893] as const) {
      config.setComboAlignOverride(0, '1431019', ratio)
      expect(characterOf(calc.resourceConfig.value, '1431')?.comboAlignRatioByMoveId?.['1431019']).toBe(ratio)
    }
    config.setComboAlignOverride(1, '1341010', 0)
    expect(characterOf(calc.resourceConfig.value, '1341')?.exSpecialComboAlignRatio).toBe(0)
  })
})
