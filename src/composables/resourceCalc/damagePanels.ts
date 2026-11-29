import type { PanelValues } from '@/types/catalog'

/**
 * 结算面板盖章：霜寒暴击区与风化侵染区按同一帧异常覆盖率折算。
 * 正常完整管线与命座纯属性静态帧共用，禁止各写一份盖章公式。
 */
export function applyDamagePanelCoverage(
  panels: readonly PanelValues[],
  frostBonus: number,
  infectionCoverage: number,
  hasWindChar: boolean,
): PanelValues[] {
  return panels.map(p => ({
    ...p,
    enemyCritDmgTakenBonus: p.enemyCritDmgTakenBonus + frostBonus,
    // 面板已经含通用基础与角色额外加成；这里只乘覆盖率，不重置来源。
    infectionZoneBonus: hasWindChar ? Math.max(0, p.infectionZoneBonus) * infectionCoverage : 0,
    windInfectionRate: hasWindChar ? infectionCoverage : 0,
  }))
}
