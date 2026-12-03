/**
 * 技能等级系数计算
 *
 * ZZZ 中 3命/5命会提升技能等级 +2/+4（共+4），影响伤害倍率和失衡倍率。
 * 成长规则为线性：1级时归一化值为1，12级时伤害×2、失衡×1.5。
 *
 * 归一化公式（L1=1）：
 *   伤害: 1 + (L-1)/11
 *   失衡: 1 + 0.5×(L-1)/11
 *
 * 相对于 12 级表的系数：
 *   伤害系数 = (L + 10) / 22
 *   失衡系数 = (L + 21) / 33
 *
 * 三档结果：
 * | 技能等级 | 伤害系数   | 失衡系数   |
 * |---------|-----------|-----------|
 * | 12（3命以下） | 1.0       | 1.0       |
 * | 14（3-4命）   | 1.090909  | 1.060606  |
 * | 16（5命以上） | 1.181818  | 1.121212  |
 */

export interface SkillLevelCoef {
  /** 实际技能等级（12/14/16） */
  skillLevel: number
  /** 伤害倍率系数，乘到 12 级表的 damage 行 */
  damageCoef: number
  /** 失衡倍率系数，乘到 12 级表的 daze 行 */
  dazeCoef: number
}

/** C3/C5 影画到技能等级提升量的唯一映射；面板与实战日志翻译共用。 */
export function getCinemaSkillLevelBonus(cinemaLevel: number): number {
  return cinemaLevel >= 5 ? 4 : cinemaLevel >= 3 ? 2 : 0
}

/**
 * 根据技能等级提升量计算伤害/失衡系数
 *
 * @param skillLevelBonus 技能等级提升（0=无提升, 2=3命, 4=5命）
 * @returns { skillLevel, damageCoef, dazeCoef }
 */
export function getSkillLevelCoef(skillLevelBonus: number): SkillLevelCoef {
  return getSkillLevelCoefAtLevel(12 + Math.max(0, skillLevelBonus))
}

// @fact engine:skillLevel/catalog-base 口径: catalog damage/daze values[0] 是 Lv12 基准；显式实际总等级 L 按 damage=(L+10)/22、daze=(L+21)/33 选倍率，L 已含 C3/C5 时不得再叠 panel.skillLevelBonus | 据 既有线性公式与 Battle3/1651010、Battle38/1541017 的 Lv12×26/22 实测，及 Battle16 raw loadout 丽娜 rank6/skills12@2026-12-04 | 验 src/composables/__tests__/runReplayAdapter.test.ts + src/core/__tests__/skillLevel.test.ts | 锚 src/core/skillLevel.ts#getSkillLevelCoefAtLevel | 信 高
/** 按实际总技能等级取 catalog Lv12 表值的系数；供 replay 显式等级逐行覆盖命座推导。 */
export function getSkillLevelCoefAtLevel(skillLevel: number): SkillLevelCoef {
  return {
    skillLevel,
    damageCoef: (skillLevel + 10) / 22,
    dazeCoef: (skillLevel + 21) / 33,
  }
}

/**
 * 1 级表 → 12 级表的固定换算（与上方线性式同源反推：L=1 时系数为 11/22、22/33）。
 * 标准倍率表口径用：社区标准表按 1 级 A 角色记录，catalog 录的是 12 级单值。
 */
export const LEVEL1_TO_LEVEL12 = {
  damage: 22 / (1 + 10),
  daze: 33 / (1 + 21),
} as const
