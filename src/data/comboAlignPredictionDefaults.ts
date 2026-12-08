/**
 * 三队统一合轴预测的逐招缺省（纯数据）。
 *
 * 这里只提供没有显式覆盖时的预测值；实战/结果页写入 store 的显式比例始终优先。
 */
// @fact engine:comboAlign/三队统一预测默认 口径: 仅1431016/1431019与1341010/1341013/1341014缺省为1；store显式覆盖（含observed的0、0.65、0.7457738337030893）优先，1341008后台fixed仍为0 | 据 用户裁决@2026-12-05（三队统一合轴简化）·复核@2026-12-08 | 验 src/composables/__tests__/comboAlignPredictionDefaults.test.ts + src/composables/__tests__/yeshuguangBoard.test.ts | 锚 src/data/comboAlignPredictionDefaults.ts#COMBO_ALIGN_PREDICTION_DEFAULTS | 信 确认
// ⟳复核: 默认招式集、store/observed覆盖优先级或1341008后台fixed口径变化时，重跑默认值与叶瞬光四点位测试，保持显式0及历史比例优先 | 到期 2027-03-31
export const COMBO_ALIGN_PREDICTION_DEFAULTS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  '1431': {
    '1431016': 1,
    '1431019': 1,
  },
  '1341': {
    '1341010': 1,
    '1341013': 1,
    '1341014': 1,
  },
}
