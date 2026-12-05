/**
 * 整数区域搜索：在「逐点爬山」之外保留区域级探索，用同一个真实目标函数求值。
 *
 * 外部依据：Fribbels HSR Optimizer 的 maxima/SearchTree（MIT，本文件为独立 TypeScript 实现）。
 * 借鉴的是四个结构，而非游戏数值：区域可行性剪枝、伤害/体积双优先队列、代表点、求值缓存。
 * https://github.com/fribbels/hsr-optimizer/tree/098033cd2f4337ee40b3df0c2905d58074560187/src/lib/worker/maxima
 *
 * 代表点伤害只是搜索启发式，绝不当上界。只有调用方显式提供 regionUpperBound 时，
 * 才用该回调进行区域优先级排序与安全剪枝；本模块不为生产伤害目标伪造数学证书。
 * 接口刻意只接受一个目标函数；调用方不需要知道队列、区域、缓存或代表点生成方式。
 */

export interface IntegerRegionSearchOptions {
  /** 各维整数下界（含）。 */
  lower: readonly number[]
  /** 各维整数上界（含）。 */
  upper: readonly number[]
  /** 所有维度之和必须等于 total。 */
  total: number
  /** 已知的合法起点；结果保证不劣于它（目标值相等时保留先找到的点）。 */
  seed: readonly number[]
  /** 真实目标函数；只在新合法点首次求值时调用，必须返回有限数，越大越好。 */
  evaluate: (point: readonly number[]) => number
  /** 总步数与上下界之外的约束，例如 TOP2、暴击合法性。 */
  isValidPoint?: (point: readonly number[]) => boolean
  /** 无需求值即可否决整个区域的约束；只允许保守否决（确定无解才返回 false）。 */
  isRegionFeasible?: (lower: readonly number[], upper: readonly number[]) => boolean
  /**
   * 调用方契约：返回 evaluate 在闭区域内所有合法整数点（含 total 与 isValidPoint）的有限安全上界。
   * 提供后用于开发队列优先级，且仅当返回值严格小于当前 bestValue 才剪枝；缺省时完全不上界剪枝。
   * 代表点值、近似伤害或未取得安全界的生产公式都不满足此契约。
   */
  regionUpperBound?: (lower: readonly number[], upper: readonly number[]) => number
  /** 真实目标函数的最大调用次数；缓存命中不占预算。缺省 80。 */
  maxEvaluations?: number
  /** 连续这么多次真实求值没有改进就停止；缺省 = maxEvaluations。 */
  noImprovementWindow?: number
}

export interface IntegerRegionSearchResult {
  bestPoint: number[]
  bestValue: number
  /** evaluate 的真实调用次数（不等于节点访问数）。 */
  evaluations: number
  cacheHits: number
  regionsPruned: number
  regionsExpanded: number
  completion: 'exhausted' | 'evaluation-budget' | 'no-improvement'
}

interface RegionNode {
  lower: number[]
  upper: number[]
  home: number[]
  value: number
  upperBound?: number
  logVolume: number
  order: number
  expanded: boolean
}

/** 小型稳定最大堆：同优先级按创建顺序弹出；调用方无需依赖这个内部实现。 */
class MaxHeap<T> {
  private rows: { value: T, priority: number }[] = []

  get size(): number { return this.rows.length }

  push(value: T, priority: number): void {
    this.rows.push({ value, priority })
    let i = this.rows.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.rows[p]!.priority >= this.rows[i]!.priority) break
      ;[this.rows[p], this.rows[i]] = [this.rows[i]!, this.rows[p]!]
      i = p
    }
  }

  pop(): T | undefined {
    const first = this.rows[0]?.value
    const tail = this.rows.pop()
    if (!tail || this.rows.length === 0) return first
    this.rows[0] = tail
    let i = 0
    for (;;) {
      const left = i * 2 + 1
      const right = left + 1
      let best = i
      if (left < this.rows.length && this.rows[left]!.priority > this.rows[best]!.priority) best = left
      if (right < this.rows.length && this.rows[right]!.priority > this.rows[best]!.priority) best = right
      if (best === i) break
      ;[this.rows[best], this.rows[i]] = [this.rows[i]!, this.rows[best]!]
      i = best
    }
    return first
  }
}

const sum = (point: readonly number[]): number => point.reduce((a, b) => a + b, 0)
const keyOf = (point: readonly number[]): string => point.join(',')

function assertOptions(options: IntegerRegionSearchOptions): void {
  const { lower, upper, seed, total } = options
  if (lower.length === 0 || lower.length !== upper.length || lower.length !== seed.length) {
    throw new RangeError('lower / upper / seed 必须是非空等长数组')
  }
  if (!Number.isInteger(total)) throw new RangeError('total 必须是整数')
  for (let i = 0; i < lower.length; i++) {
    if (!Number.isInteger(lower[i]) || !Number.isInteger(upper[i]) || !Number.isInteger(seed[i])) {
      throw new RangeError('边界与 seed 必须逐项为整数')
    }
    if (lower[i]! > upper[i]!) throw new RangeError('lower 不得大于 upper')
    if (seed[i]! < lower[i]! || seed[i]! > upper[i]!) throw new RangeError('seed 越出上下界')
  }
  if (sum(seed) !== total) throw new RangeError('seed 的总步数必须等于 total')
  if (options.isValidPoint && !options.isValidPoint(seed)) throw new RangeError('seed 必须满足 isValidPoint')
  const budget = options.maxEvaluations ?? 80
  if (!Number.isInteger(budget) || budget < 1) throw new RangeError('maxEvaluations 必须是正整数')
  const window = options.noImprovementWindow ?? budget
  if (!Number.isInteger(window) || window < 1) throw new RangeError('noImprovementWindow 必须是正整数')
}

/** 把点夹进区域，再以轮转方式补齐/减去总步数，避免代表点永远偏向低维词条。 */
function projectToRegion(point: readonly number[], lower: readonly number[], upper: readonly number[], total: number): number[] {
  const out = point.map((v, i) => Math.max(lower[i]!, Math.min(upper[i]!, Math.round(v))))
  let diff = total - sum(out)
  let direction = diff >= 0 ? 1 : -1
  let guard = Math.abs(diff) + out.length + 1
  while (diff !== 0 && guard-- > 0) {
    let changed = false
    for (let i = 0; i < out.length && diff !== 0; i++) {
      const next = out[i]! + direction
      if (next < lower[i]! || next > upper[i]!) continue
      out[i] = next
      diff -= direction
      changed = true
    }
    if (!changed) break
  }
  return diff === 0 ? out : []
}

function regionVolume(lower: readonly number[], upper: readonly number[]): number {
  let logVolume = 0
  for (let i = 0; i < lower.length; i++) logVolume += Math.log(Math.max(1, upper[i]! - lower[i]!))
  return logVolume
}

function basicRegionFeasible(lower: readonly number[], upper: readonly number[], total: number): boolean {
  return sum(lower) <= total && sum(upper) >= total
}

export function searchIntegerRegions(options: IntegerRegionSearchOptions): IntegerRegionSearchResult {
  assertOptions(options)
  const lower = [...options.lower]
  const upper = [...options.upper]
  const seed = [...options.seed]
  const budget = options.maxEvaluations ?? 80
  const window = options.noImprovementWindow ?? budget
  const cache = new Map<string, number>()
  let evaluations = 0
  let cacheHits = 0
  let regionsPruned = 0
  let regionsExpanded = 0
  let bestPoint = [...seed]
  let bestValue = Number.NEGATIVE_INFINITY
  let lastImprovement = 0
  let order = 0

  const readPoint = (point: readonly number[]): number | null => {
    if (options.isValidPoint && !options.isValidPoint(point)) return null
    const key = keyOf(point)
    const hit = cache.get(key)
    if (hit !== undefined) {
      cacheHits++
      return hit
    }
    if (evaluations >= budget) return null
    const value = options.evaluate(point)
    if (!Number.isFinite(value)) throw new TypeError('evaluate 必须返回有限数')
    evaluations++
    cache.set(key, value)
    if (value > bestValue) {
      bestValue = value
      bestPoint = [...point]
      lastImprovement = evaluations
    }
    return value
  }

  const damageQueue = new MaxHeap<RegionNode>()
  const volumeQueue = new MaxHeap<RegionNode>()
  const makeNode = (
    nodeLower: number[],
    nodeUpper: number[],
    home: number[],
    value: number,
    upperBound?: number,
  ): RegionNode => {
    const node: RegionNode = {
      lower: nodeLower,
      upper: nodeUpper,
      home,
      value,
      upperBound,
      logVolume: regionVolume(nodeLower, nodeUpper),
      order: order++,
      expanded: false,
    }
    damageQueue.push(node, node.upperBound ?? node.value)
    // 非正伤害不能让体积优先级反转；探索队列只比较区域大小，开发队列比较伤害或安全上界。
    volumeQueue.push(node, node.logVolume)
    return node
  }

  const readRegionUpperBound = (nodeLower: readonly number[], nodeUpper: readonly number[]): number | undefined => {
    if (!options.regionUpperBound) return undefined
    const value: unknown = options.regionUpperBound(nodeLower, nodeUpper)
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('regionUpperBound 必须返回有限数')
    return value
  }

  const seedValue = readPoint(seed)
  if (seedValue === null) throw new RangeError('无法求值合法 seed')
  makeNode([...lower], [...upper], [...seed], seedValue, readRegionUpperBound(lower, upper))

  const midpointOf = (nodeLower: readonly number[], nodeUpper: readonly number[]): number[] =>
    nodeLower.map((v, i) => v + Math.floor((nodeUpper[i]! - v) / 2))

  const addChild = (parent: RegionNode, nodeLower: number[], nodeUpper: number[]): void => {
    if (evaluations >= budget) return
    if (!basicRegionFeasible(nodeLower, nodeUpper, options.total)
      || (options.isRegionFeasible && !options.isRegionFeasible(nodeLower, nodeUpper))) {
      regionsPruned++
      return
    }
    const upperBound = readRegionUpperBound(nodeLower, nodeUpper)
    if (upperBound !== undefined && upperBound < bestValue) {
      regionsPruned++
      return
    }
    const middle = midpointOf(nodeLower, nodeUpper)
    const preferences = [parent.home, bestPoint, seed, middle, nodeLower, nodeUpper]
    const seen = new Set<string>()
    for (const preference of preferences) {
      const point = projectToRegion(preference, nodeLower, nodeUpper, options.total)
      if (point.length === 0) continue
      const key = keyOf(point)
      if (seen.has(key)) continue
      seen.add(key)
      const value = readPoint(point)
      if (value === null) {
        if (evaluations >= budget) return
        continue
      }
      makeNode(nodeLower, nodeUpper, point, value, upperBound)
      return
    }
    regionsPruned++
  }

  const popLive = (queue: MaxHeap<RegionNode>): RegionNode | undefined => {
    for (;;) {
      const node = queue.pop()
      if (!node || !node.expanded) return node
    }
  }

  const expand = (node: RegionNode): void => {
    if (node.expanded) return
    node.expanded = true
    regionsExpanded++
    let dimension = -1
    let width = 0
    for (let i = 0; i < node.lower.length; i++) {
      const nextWidth = node.upper[i]! - node.lower[i]!
      if (nextWidth > width) {
        width = nextWidth
        dimension = i
      }
    }
    if (dimension < 0) return
    const middle = node.lower[dimension]! + Math.ceil(width / 2)
    const lowerUpper = [...node.upper]
    lowerUpper[dimension] = middle - 1
    addChild(node, [...node.lower], lowerUpper)
    if (evaluations >= budget) return
    const upperLower = [...node.lower]
    upperLower[dimension] = middle
    addChild(node, upperLower, [...node.upper])
  }

  let completion: IntegerRegionSearchResult['completion'] = 'exhausted'
  for (;;) {
    if (evaluations >= budget) {
      completion = 'evaluation-budget'
      break
    }
    if (evaluations > 0 && evaluations - lastImprovement >= window) {
      completion = 'no-improvement'
      break
    }
    // 与外部 SearchTree 的早期 1:3 探索/开发比例一致；队列失活节点在 popLive 内跳过。
    const preferVolume = regionsExpanded % 4 === 0
    const first = preferVolume ? volumeQueue : damageQueue
    const second = preferVolume ? damageQueue : volumeQueue
    const node = popLive(first) ?? popLive(second)
    if (!node) break
    // best 在节点入队后可能提高；严格小于才剪，等于 best 的区域仍保留找同值点的能力。
    if (node.upperBound !== undefined && node.upperBound < bestValue) {
      node.expanded = true
      regionsPruned++
      continue
    }
    expand(node)
  }

  return {
    bestPoint,
    bestValue,
    evaluations,
    cacheHits,
    regionsPruned,
    regionsExpanded,
    completion,
  }
}
