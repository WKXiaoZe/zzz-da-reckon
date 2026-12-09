import { describe, expect, it } from 'vitest'
import {
  computeTeamGoldPareto,
  type TeamGoldDamagePoint,
  type TeamGoldParetoResult,
} from './teamGoldPareto'

const point = (teamId: string, configId: string, goldCost: number, teamTotalDamage: number): TeamGoldDamagePoint => ({
  teamId, configId, goldCost, teamTotalDamage,
})

type Coordinate = Pick<TeamGoldDamagePoint, 'goldCost' | 'teamTotalDamage'>

/** 测试独立采用 O(n²) 定义，不复用生产扫描逻辑。 */
function dominates(b: Coordinate, a: Coordinate): boolean {
  return b.goldCost <= a.goldCost
    && b.teamTotalDamage >= a.teamTotalDamage
    && (b.goldCost < a.goldCost || b.teamTotalDamage > a.teamTotalDamage)
}

function sameCoordinate(a: Coordinate, b: Coordinate): boolean {
  return a.goldCost === b.goldCost && a.teamTotalDamage === b.teamTotalDamage
}

function coordinates(points: readonly Coordinate[]): Array<[number, number]> {
  return points.map(p => [p.goldCost, p.teamTotalDamage])
}

function expectFrontierInvariants<T extends TeamGoldDamagePoint>(
  points: readonly T[],
): TeamGoldParetoResult<T> {
  const result = computeTeamGoldPareto(points)
  expect(result.rawPoints).toEqual(points)

  // 充要条件一：逐输入点找出不被任何其他输入支配者，再按坐标去重。
  const expectedPoints = points.filter(a => !points.some(b => dominates(b, a)))
  const expectedUnique = expectedPoints.filter((a, index) =>
    expectedPoints.findIndex(b => sameCoordinate(a, b)) === index,
  )
  expectedUnique.sort((a, b) => a.goldCost - b.goldCost)
  expect(coordinates(result.frontier)).toEqual(coordinates(expectedUnique))

  for (const frontierPoint of result.frontier) {
    // 充要条件二：前沿点不得被任何输入点支配。
    expect(points.some(input => dominates(input, frontierPoint))).toBe(false)
    // 同坐标的所有 team/config 都是并列标签，包括同队的不同配置。
    expect(frontierPoint.tiedConfigs).toEqual(points
      .filter(input => sameCoordinate(input, frontierPoint))
      .map(({ teamId, configId }) => ({ teamId, configId })))
  }

  // 充要条件三：不在前沿坐标上的每个输入，都至少被一个前沿点支配。
  const nonFrontier = points.filter(input =>
    !result.frontier.some(frontierPoint => sameCoordinate(input, frontierPoint)),
  )
  for (const input of nonFrontier) {
    expect(result.frontier.some(frontierPoint => dominates(frontierPoint, input))).toBe(true)
  }
  return result
}

describe('computeTeamGoldPareto', () => {
  it('保留非凸的 0/0、1/100、2/101 三点，不套用凸包', () => {
    const result = expectFrontierInvariants([
      point('A', 'a2', 2, 101),
      point('A', 'a0', 0, 0),
      point('A', 'a1', 1, 100),
    ])
    expect(coordinates(result.frontier)).toEqual([[0, 0], [1, 100], [2, 101]])
  })

  it('跨队同金只留最高伤，同金低伤被剔除', () => {
    const result = expectFrontierInvariants([
      point('A', 'a0', 4, 80),
      point('B', 'b0', 4, 100),
      point('C', 'c0', 4, 90),
    ])
    expect(result.frontier).toEqual([{
      goldCost: 4,
      teamTotalDamage: 100,
      tiedConfigs: [{ teamId: 'B', configId: 'b0' }],
    }])
  })

  it('同伤的更高金点被更低金前沿支配', () => {
    const result = expectFrontierInvariants([
      point('A', 'a0', 0, 100),
      point('B', 'b1', 1, 100),
      point('C', 'c2', 2, 99),
    ])
    expect(coordinates(result.frontier)).toEqual([[0, 100]])
  })

  it('剔除普通支配点，同时保留后续严格伤害新高', () => {
    const result = expectFrontierInvariants([
      point('A', 'a0', 0, 100),
      point('B', 'b1', 1, 90),
      point('C', 'c2', 2, 120),
      point('D', 'd3', 3, 110),
    ])
    expect(coordinates(result.frontier)).toEqual([[0, 100], [2, 120]])
  })

  it('同金同伤保留全部队伍与配置并列标签', () => {
    const result = expectFrontierInvariants([
      point('A', 'a0', 0, 100),
      point('A', 'a0-copy', 0, 100),
      point('B', 'b0', 0, 100),
      point('C', 'c0', 0, 99),
      point('A', 'a1', 1, 101),
      point('B', 'b1', 1, 101),
    ])
    expect(result.frontier[0]?.tiedConfigs).toEqual([
      { teamId: 'A', configId: 'a0' },
      { teamId: 'A', configId: 'a0-copy' },
      { teamId: 'B', configId: 'b0' },
    ])
    expect(result.frontier[1]?.tiedConfigs).toEqual([
      { teamId: 'A', configId: 'a1' },
      { teamId: 'B', configId: 'b1' },
    ])
  })

  it('空候选集返回空前沿与空原始点', () => {
    expect(expectFrontierInvariants([])).toEqual({ frontier: [], rawPoints: [] })
  })

  it('直接比较原始伤害，不用显示舍入制造或消除支配', () => {
    const precise = 100.00000000000001
    const result = expectFrontierInvariants([
      point('A', 'rounded-down', 0, 100),
      point('B', 'precise-winner', 0, precise),
      point('C', 'higher-gold', 1, precise),
    ])
    expect(result.frontier).toHaveLength(1)
    expect(result.frontier[0]?.teamTotalDamage).toBe(precise)
    expect(result.frontier[0]?.tiedConfigs).toEqual([{ teamId: 'B', configId: 'precise-winner' }])
  })

  it('保留完整引擎点的扩展字段和输入顺序，且不修改输入', () => {
    const inputs = [
      { ...point('B', 'b1', 1, 120), engineResult: { marker: 'b' } },
      { ...point('A', 'a0', 0, 100), engineResult: { marker: 'a' } },
      { ...point('C', 'c2', 2, 110), engineResult: { marker: 'c' } },
    ]
    const snapshot = inputs.map(input => ({ ...input, engineResult: { ...input.engineResult } }))
    const result = expectFrontierInvariants(inputs)
    expect(inputs).toEqual(snapshot)
    expect(result.rawPoints).not.toBe(inputs)
    expect(result.rawPoints.map(input => input.engineResult.marker)).toEqual(['b', 'a', 'c'])
  })

  it('对全部 128 个候选子集做 O(n²) 支配充要对拍', () => {
    const universe = [
      point('A', 'a0', 0, 0),
      point('B', 'b0', 0, 0),
      point('A', 'a1', 1, 100),
      point('B', 'b1', 1, 99),
      point('C', 'c1', 1, 100),
      point('C', 'c2', 2, 101),
      point('A', 'a3', 3, 101),
    ]
    for (let mask = 0; mask < 2 ** universe.length; mask += 1) {
      expectFrontierInvariants(universe.filter((_, index) => (mask & (1 << index)) !== 0))
    }
  })

  it.each([
    ['缺字段', undefined],
    ['NaN', Number.NaN],
    ['正 Infinity', Number.POSITIVE_INFINITY],
    ['负 Infinity', Number.NEGATIVE_INFINITY],
    ['负数', -1],
    ['小数', 1.5],
    ['超安全整数', Number.MAX_SAFE_INTEGER + 1],
    ['字符串', '1'],
    ['null', null],
  ])('拒绝非法 goldCost：%s', (_name, goldCost) => {
    const invalid = [{ ...point('A', 'a0', 0, 100), goldCost }]
    expect(() => computeTeamGoldPareto(invalid as unknown as TeamGoldDamagePoint[]))
      .toThrowError(/points\[0\]\.goldCost 必须是非负安全整数/)
  })

  it.each([
    ['缺字段', undefined],
    ['NaN', Number.NaN],
    ['正 Infinity', Number.POSITIVE_INFINITY],
    ['负 Infinity', Number.NEGATIVE_INFINITY],
    ['负数', -1],
    ['字符串', '100'],
    ['null', null],
  ])('拒绝非法 teamTotalDamage：%s', (_name, teamTotalDamage) => {
    const invalid = [{ ...point('A', 'a0', 0, 100), teamTotalDamage }]
    expect(() => computeTeamGoldPareto(invalid as unknown as TeamGoldDamagePoint[]))
      .toThrowError(/points\[0\]\.teamTotalDamage 必须是有限非负数/)
  })

  it.each(['teamId', 'configId'] as const)('%s 缺字段或空值时显式失败', field => {
    for (const value of [undefined, '', '   ', 7]) {
      const invalid = [{ ...point('A', 'a0', 0, 100), [field]: value }]
      expect(() => computeTeamGoldPareto(invalid as unknown as TeamGoldDamagePoint[]))
        .toThrowError(new RegExp(`points\\[0\\]\\.${field} 必须是非空字符串`))
    }
  })

  it('拒绝非对象点与非数组输入，不用零点兜底', () => {
    expect(() => computeTeamGoldPareto([null] as unknown as TeamGoldDamagePoint[]))
      .toThrowError(/points\[0\] 必须是包含/)
    expect(() => computeTeamGoldPareto(undefined as unknown as TeamGoldDamagePoint[]))
      .toThrowError(/points 必须是数组/)
  })
})
