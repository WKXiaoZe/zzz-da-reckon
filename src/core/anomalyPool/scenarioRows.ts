/** 异常结算的原始场景行：只保存游戏数值表，不含面板或事件投影。 */

// ============ 积蓄上限表（原有，保持不变） ============

/**
 * 积蓄上限表（基础值 × 累计系数 × 元素特殊系数）
 *
 * 数据来源：啵啵獭异常学 + 用户整理的「不同属性积蓄上限.txt」
 * 实际使用时需乘以用户输入的 boss系数 和 危局异常系数
 *
 * 累计系数计算方式：每管 floor(上一管 × 1.02)
 *   - 冰火电以太起始 3000
 *   - 物理起始 3600（3000 × 1.2）
 *   - 风第1管 1500（50%），第2管 2700（90%），第3管起同冰火电
 */
export const BUILDUP_CAP_TABLE: Record<string, number[]> = {
  // 冰/火/电/以太：正常积蓄
  ice:      [3000, 3060, 3121, 3183, 3246, 3310, 3376, 3443, 3511, 3581],
  fire:     [3000, 3060, 3121, 3183, 3246, 3310, 3376, 3443, 3511, 3581],
  electric: [3000, 3060, 3121, 3183, 3246, 3310, 3376, 3443, 3511, 3581],
  ether:    [3000, 3060, 3121, 3183, 3246, 3310, 3376, 3443, 3511, 3581],
  // 物理：始终多20%
  physical: [3600, 3672, 3745, 3819, 3895, 3972, 4051, 4132, 4214, 4298],
  // 风：第1管50%，第2管90%，第3管起同冰火电
  wind:     [1500, 2700, 3121, 3183, 3246, 3310, 3376, 3443, 3511, 3581],
}

/** 最大累计系数档位（第10管起不再增加，index 0-9） */
export const MAX_CAP_INDEX = 9

/**
 * 累积积蓄阈值表（前缀和）
 *
 * 预计算达到第 N+1 管所需的总积蓄值：
 *   threshold[0] = cap[0]               → 达到第1管需要这么多积蓄
 *   threshold[1] = cap[0] + cap[1]      → 达到第2管需要这么多
 *   threshold[N] = Σ cap[0..N]          → 达到第N+1管
 *
 * 计算时只需比较 totalBuildUp >= threshold[N] × boss系数 × 危局系数
 */
export const BUILDUP_THRESHOLD_TABLE: Record<string, number[]> = {}

for (const [element, caps] of Object.entries(BUILDUP_CAP_TABLE)) {
  const thresholds: number[] = []
  let sum = 0
  for (const cap of caps) {
    sum += cap
    thresholds.push(sum)
  }
  BUILDUP_THRESHOLD_TABLE[element] = thresholds
}

// ============ 异常默认持续时间表（新增） ============

/**
 * 异常默认持续时间表（秒）
 *
 * 数据来源：啵啵獭异常学 - 各属性异常的默认DoT持续时间
 * - 物理（畏缩）：10秒
 * - 火（灼烧）：10秒
 * - 冰（霜寒）：10秒
 * - 电（感电）：10秒
 * - 以太（侵蚀）：10秒
 * - 风（风化）：30秒（不被覆盖，T可吃满）
 * - 烈霜（frostfire）：冰属性特殊变体，20秒
 */
export const ANOMALY_DURATION: Record<string, number> = {
  physical:  10,  // 畏缩，10秒
  fire:      10,  // 灼烧，10秒
  ice:       10,  // 霜寒，10秒
  electric:  10,  // 感电，10秒
  ether:     10,  // 侵蚀，10秒
  wind:      30,  // 风化，30秒
  frostfire: 20,  // 烈霜，冰属性特殊变体，20秒
}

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
