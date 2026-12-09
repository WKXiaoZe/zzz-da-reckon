/**
 * 一个已由完整引擎算出的队伍配置点。
 * 调用方必须保证所有点使用同一固定敌人与同一固定轴。
 */
export interface TeamGoldDamagePoint {
  teamId: string
  configId: string
  /** 该份实际队伍配置的限定金数，不是购买阶梯或数组下标。 */
  goldCost: number
  /** 未做显示舍入的队伍总伤害。 */
  teamTotalDamage: number
}

export interface TeamGoldConfigLabel {
  teamId: string
  configId: string
}

export interface TeamGoldParetoFrontierPoint {
  goldCost: number
  teamTotalDamage: number
  /** 同金且同最高伤的全部配置；同一队伍的不同配置也逐项保留。 */
  tiedConfigs: TeamGoldConfigLabel[]
}

export interface TeamGoldParetoResult<T extends TeamGoldDamagePoint = TeamGoldDamagePoint> {
  frontier: TeamGoldParetoFrontierPoint[]
  /** 全部原始候选（含被支配点），保持输入顺序与扩展字段，供后续按 teamId 分曲线。 */
  rawPoints: T[]
}

function validatePoint(point: TeamGoldDamagePoint, index: number): void {
  if (typeof point !== 'object' || point === null || Array.isArray(point)) {
    throw new TypeError(`points[${index}] 必须是包含 teamId/configId/goldCost/teamTotalDamage 的对象`)
  }
  const raw = point as unknown as Record<string, unknown>
  for (const field of ['teamId', 'configId'] as const) {
    const value = raw[field]
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new TypeError(`points[${index}].${field} 必须是非空字符串，实际为 ${String(value)}`)
    }
  }
  const goldCost = raw.goldCost
  if (typeof goldCost !== 'number' || !Number.isSafeInteger(goldCost) || goldCost < 0) {
    throw new TypeError(`points[${index}].goldCost 必须是非负安全整数，实际为 ${String(goldCost)}`)
  }
  const damage = raw.teamTotalDamage
  if (typeof damage !== 'number' || !Number.isFinite(damage) || damage < 0) {
    throw new TypeError(`points[${index}].teamTotalDamage 必须是有限非负数，实际为 ${String(damage)}`)
  }
}

/**
 * 计算显式输入候选集的跨队非支配前沿，不枚举配置，也不宣称全局配装最优。
 *
 * B 支配 A 当且仅当 B 金数 <= A、伤害 >= A，且至少一项严格。
 * 同金同最高伤不互相支配，而是合并为一个坐标并保留所有 team/config 标签。
 * 全程直接比较原始数值；显示格式化只属于后续视图层。
 *
 * 时间复杂度 O(n log n)（同金分组后按金排序），空间复杂度 O(n)；不修改输入。
 */
export function computeTeamGoldPareto<T extends TeamGoldDamagePoint>(
  points: readonly T[],
): TeamGoldParetoResult<T> {
  if (!Array.isArray(points)) throw new TypeError('points 必须是数组')
  points.forEach((point, index) => validatePoint(point, index))
  const rawPoints = [...points]
  const bestByGold = new Map<number, TeamGoldParetoFrontierPoint>()

  for (const point of rawPoints) {
    const label = { teamId: point.teamId, configId: point.configId }
    const best = bestByGold.get(point.goldCost)
    if (!best || point.teamTotalDamage > best.teamTotalDamage) {
      bestByGold.set(point.goldCost, {
        goldCost: point.goldCost,
        teamTotalDamage: point.teamTotalDamage,
        tiedConfigs: [label],
      })
    } else if (point.teamTotalDamage === best.teamTotalDamage) {
      best.tiedConfigs.push(label)
    }
  }

  const byGold = [...bestByGold.values()].sort((a, b) => a.goldCost - b.goldCost)
  const frontier: TeamGoldParetoFrontierPoint[] = []
  let lowerGoldMaximumDamage = -Infinity
  for (const point of byGold) {
    if (point.teamTotalDamage > lowerGoldMaximumDamage) {
      frontier.push(point)
      lowerGoldMaximumDamage = point.teamTotalDamage
    }
  }
  return { frontier, rawPoints }
}
