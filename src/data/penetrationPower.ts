/**
 * 贯穿力（命破 / 贯穿伤害的基础值）=（攻击力 × 0.3 + 生命值 × 0.1 + 固定贯穿力）×（1 + sheerForcePct / 100）。
 *
 * 单一来源（CC-228）：引擎（命破 calcBasisValue、琉音 / 般岳 / 诺姆模块）
 * 与展示层（FinalPanel / StatPanel——展示层禁止值 import core，此前各自手写一份）共用。
 * 与 `critMultiplier.ts` / `sharpCritMultiplier.ts` / `anomalyElement.ts` 同属「引擎与展示共用的纯规则」。
 * 源码锁：`src/data/__tests__/penetrationPower.test.ts`。
 */
declare module '@/types/catalog' {
  interface PanelValues {
    /** 轴 Buff 最终贯穿力提升（百分比）；缺省等价于 0，不写入 sheerForceFlat。 */
    sheerForcePct?: number
  }
}

export interface PenetrationPowerInput {
  atk: number
  hp: number
  sheerForceFlat?: number
  sheerForcePct?: number
}

/** 贯穿力系数（CC-430 单源：数值与下面两个文案函数都从这里取；游戏改系数只改这两行） */
export const PENETRATION_POWER_ATK_COEF = 0.3
export const PENETRATION_POWER_HP_COEF = 0.1

/**
 * @fact engine:axisBuff/sheerForcePct最终贯穿力 口径: sheerForcePct 只乘最终贯穿力基底（atk×0.3 + hp×0.1 + sheerForceFlat），不累加或改写 sheerForceFlat | 据 lead轴Buff缺失通道修复brief@2026-12-09·复核@2026-12-09 | 验 src/composables/__tests__/axisBuffChannelMissingChannels.test.ts | 锚 src/data/penetrationPower.ts#calcPenetrationPower | 信 确认 | ⟳复核: 贯穿力公式或sheerForcePct通道变化时，重跑缺失通道测试，确认2100→2625且flat=200 | 到期 2027-03-31
 */
export function calcPenetrationPower(panel: PenetrationPowerInput): number {
  const base = panel.atk * PENETRATION_POWER_ATK_COEF + panel.hp * PENETRATION_POWER_HP_COEF + (panel.sheerForceFlat ?? 0)
  return base * (1 + (panel.sheerForcePct ?? 0) / 100)
}

/**
 * 公式骨架文案：`atk × 0.3 + hp × 0.1 + sheerForceFlat`（标签可换，如「局内 atk」「贯穿力提升」）。
 * CC-430：此前 FinalPanel / DebugPage ×3（该页 2026-10-26 下线）/ core/damage.ts basisFormula 各自手写系数，改系数会让解释文案与数值分叉。
 */
export function penetrationPowerFormulaLabel(atkLabel = 'atk', hpLabel = 'hp', flatLabel = 'sheerForceFlat'): string {
  return `${atkLabel} × ${PENETRATION_POWER_ATK_COEF} + ${hpLabel} × ${PENETRATION_POWER_HP_COEF} + ${flatLabel}`
}

/** 带数值的展开式：`<atk> × 0.3 + <hp> × 0.1 + <flat>`；格式化函数由调用方传入（data 层不依赖 utils/format） */
export function penetrationPowerFormulaText(panel: PenetrationPowerInput, fmtNum: (n: number) => string): string {
  return `${fmtNum(panel.atk)} × ${PENETRATION_POWER_ATK_COEF} + ${fmtNum(panel.hp)} × ${PENETRATION_POWER_HP_COEF} + ${fmtNum(panel.sheerForceFlat ?? 0)}`
}
