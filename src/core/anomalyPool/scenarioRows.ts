/** 异常结算的原始场景行：只保存游戏数值表，不含面板或事件投影。 */

/** 乱流CD（秒）：乱流槽位 = floor(风化时长 / CD) */
export const TURBULENCE_CD_SECONDS = 3

/**
 * 各异常的「一跳」：每跳倍率（%）与跳间隔（秒）。紊乱、乱流、DoT 都读这一张（r730 前三张表各抄一遍、逐行相同）：
 * - 紊乱 / 乱流的 T 段：被覆盖异常剩余 T 秒按跳折算 = floor(T / tickInterval) × tickMultiplier（remainingTickMultiplier）；
 * - 灼烧 / 感电 / 侵蚀的 DoT：默认持续时间内逐跳结算（standardDot），单跳倍率也是它们的单次基底（ANOMALY_SINGLE_HIT_MULTIPLIER）。
 * 物理 / 冰 / 烈霜没有逐跳伤害，只在紊乱 / 乱流里按跳折算剩余时间。
 *
 * 数据来源：啵啵獭异常学 - 紊乱 / 乱流倍率公式；NGA 公式帖（DoT）
 */
export const ANOMALY_TICK: Record<string, { tickMultiplier: number; tickInterval: number }> = {
  physical:  { tickMultiplier: 7.5,  tickInterval: 1   },
  ice:       { tickMultiplier: 7.5,  tickInterval: 1   },
  fire:      { tickMultiplier: 50,   tickInterval: 0.5 },  // 灼烧 50%/0.5s
  electric:  { tickMultiplier: 125,  tickInterval: 1   },  // 感电 125%/s
  ether:     { tickMultiplier: 62.5, tickInterval: 0.5 },  // 侵蚀 62.5%/0.5s
  frostfire: { tickMultiplier: 75,   tickInterval: 1   },  // 烈霜
}

/**
 * 紊乱基础倍率（%）：紊乱倍率 = 基础 + 基础倍率提升 + remainingTickMultiplier(元素, T)，T = 被覆盖异常的剩余时间（秒）。
 * 数据来源：啵啵獭异常学 - 紊乱倍率公式。注意：紊乱不继承异常增伤和异常暴击
 */
export const DISORDER_BASE_MULTIPLIER: Record<string, number> = {
  physical: 450, ice: 450, fire: 450, electric: 450, ether: 450,
  frostfire: 600,  // 烈霜
}

/**
 * 乱流基础倍率（%）：乱流倍率 = 基础 + remainingTickMultiplier(元素, T)，T = 非风异常默认持续时间（风化不被覆盖，T 可吃满）。
 * 数据来源：啵啵獭异常学 - 乱流倍率公式。注意：乱流继承异常增伤和异常暴击
 */
export const TURBULENCE_BASE_MULTIPLIER: Record<string, number> = {
  physical: 800, ice: 1300, fire: 900, electric: 650, ether: 650, frostfire: 0,
}
