import type { AgentPanelInput } from '@/mechanics/types'
import { additionalAbilityActiveOf } from '@/core/additionalAbilityActive'
import { cinemaLevelOf } from '@/data/cinemaLevel'
import { CORE_CRIT_RATE, C2_RES_IGNORE, INITIAL_CRIT_DMG_TO_CRIT_RATE } from './constants'

export function applyClaretPanel({ panel, cinemaLevel, outOfCombatPanel }: AgentPanelInput): void {
  /**
   * 额外能力·残锋的触发条件（raw 1611 passive Lv.7）：「队伍中存在[击破]角色、其他[锋御]或与自身属性相同的角色时触发：」
   * 下面两条（浸染回喧响 / 残锋锐暴 +25%）都只在该条件下生效。
   * ⚠ 原实现无条件写 `sharpCritDmg +25`，且 `1611.json` 从未声明 `additionalAbility` ⇒ 永远不会被门控
   * （实测「克拉蕾+凯撒+本」AA=0 仍得 sharpCritDmg 175 = 基础 150 + 25，锐暴乘区 7.558 vs 6.246 = ×1.21）。
   */
  const aa = additionalAbilityActiveOf(panel)
  // 核心被动·初始转化：每 1% 初始暴击伤害 → 初始暴击率 +0.35%。
  // 初始口径 → 只读局外面板（珂蕾妲潜能等局内暴伤拐不参与转化）；基础暴伤 50（锋御同模板，见 `@fact agent:1611/初始暴伤转暴击`），其余来自副/主词条与驱动盘。
  const initialCritDmg = outOfCombatPanel.critDmg
  if (initialCritDmg > 0) {
    // CC-135 第 159 轮：「每超过 N」统一 floor 整步，docs/mcp-r6-refactor-list.md §2.18：「每拥有 1% 初始暴伤」按整 1% 计（原连续）
    panel.critRate = panel.critRate + Math.floor(initialCritDmg + 1e-9) * INITIAL_CRIT_DMG_TO_CRIT_RATE
  }
  // 核心被动 Lv.7：猩红铭刻/连携/终结/无垢熔锋期间 暴击率 +30%（状态高频维持，满覆盖近似）
  panel.critRate = panel.critRate + CORE_CRIT_RATE
  // 残锋：全队[锋御] 锐暴伤害 +25%（40s 刷新）——★ 2026-10-26 迁 spec `teamBuffs`
  // （`claret.additional_ability_residual_edge`）：原文主语是「全队[锋御]代理人」，写自身面板
  // 只有克拉蕾吃得到（第二个锋御角色 1601 挽昼入库后这条漏给队友）。`sharpCritDmg` 只被锐化伤害
  // 消费 ⇒ 全队施加与只给锋御数值等价；AA 门控由 source 标签「额外能力」自动复刻。
  // ⚠ 不得再在此写 `panel.sharpCritDmg` —— 会与采集通道双计。
  void aa
  // 影画2（薪火荣冠）：猩红铭刻/连携/终结/反制支援/支援突击期间攻击命中无视 18% 电抗
  //   （状态高频维持，满覆盖近似）——★ R55 订正：旧实现是 `>=1` + 16%，门控与数值双错
  if (cinemaLevelOf(cinemaLevel) >= 2) {
    // 「攻击命中时无视目标 18% 电抗」⇒ 自身直伤族（异常读不到，2026-11-09 三通道）
    panel.enemyElectricResIgnoreDirect = panel.enemyElectricResIgnoreDirect + C2_RES_IGNORE
  }
}
