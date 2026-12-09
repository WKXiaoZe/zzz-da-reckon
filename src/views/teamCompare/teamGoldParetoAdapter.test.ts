import { describe, expect, it } from 'vitest'
import { computeTeamGoldPareto, type TeamGoldDamagePoint } from './teamGoldPareto'
import {
  computeExactTeamGoldPareto,
  generateTeamGoldAdapterPoints,
  toExactTeamGoldParetoPoints,
  type TeamGoldAdapterPoint,
  type TeamGoldConfigDescription,
  type TeamGoldPointMode,
} from './teamGoldParetoAdapter'

interface FakeConfig {
  payload: string
}

const config = (teamId: string, configId: string, goldCost: number): TeamGoldConfigDescription<FakeConfig> => ({
  teamId,
  configId,
  goldCost,
  config: { payload: `fake:${teamId}/${configId}` },
})

const evaluation = (teamTotalDamage: number, mode: TeamGoldPointMode = 'exact') => ({
  teamTotalDamage,
  mode,
})

const exactPoint = (teamId: string, configId: string, goldCost: number, teamTotalDamage: number) => ({
  teamId,
  configId,
  goldCost,
  teamTotalDamage,
  mode: 'exact' as const,
  config: { payload: `fake:${teamId}/${configId}` },
})

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 10; index += 1) await Promise.resolve()
}

describe('generateTeamGoldAdapterPoints', () => {
  it('生成 P0 超集点，保持输入顺序、完整来源与 exact/preview 标记', async () => {
    const inputs = [config('B', 'b1', 1), config('A', 'a0', 0), config('C', 'c2', 2)]
    const snapshot = inputs.map(input => ({ ...input, config: { ...input.config } }))
    const seen: string[] = []
    const damage: Record<string, number> = { B: 120, A: 100, C: 110 }

    const points = await generateTeamGoldAdapterPoints(inputs, async source => {
      seen.push(source.config.payload)
      // 让后输入先完成，验证结果槽位按输入下标而不是完成顺序写入。
      if (source.teamId === 'B') await Promise.resolve().then(() => Promise.resolve())
      return {
        ...evaluation(damage[source.teamId]!, source.teamId === 'A' ? 'preview' : 'exact'),
        marker: `evaluation:${source.configId}`,
      }
    })

    expect(seen).toEqual(['fake:B/b1', 'fake:A/a0', 'fake:C/c2'])
    expect(points).toEqual([
      { ...exactPoint('B', 'b1', 1, 120), marker: 'evaluation:b1' },
      { ...exactPoint('A', 'a0', 0, 100), mode: 'preview', marker: 'evaluation:a0' },
      { ...exactPoint('C', 'c2', 2, 110), marker: 'evaluation:c2' },
    ])
    expect(points.map(point => point.mode)).toEqual(['exact', 'preview', 'exact'])
    expect(points.map(point => point.config.payload)).toEqual(['fake:B/b1', 'fake:A/a0', 'fake:C/c2'])
    expect(inputs).toEqual(snapshot)
  })

  it('空描述集不调用回调，并可直接进入 exact P0 得到双空结果', async () => {
    let calls = 0
    const points = await generateTeamGoldAdapterPoints([], async () => {
      calls += 1
      return evaluation(1)
    })
    expect(calls).toBe(0)
    expect(points).toEqual([])
    expect(computeExactTeamGoldPareto(points)).toEqual({ frontier: [], rawPoints: [] })
  })

  it('单点保留全部字段，并形成唯一前沿点', async () => {
    const points = await generateTeamGoldAdapterPoints([config('A', 'only', 7)], async () => ({
      ...evaluation(123.5),
      engineResult: { fake: true },
    }))
    expect(points).toEqual([{ ...exactPoint('A', 'only', 7, 123.5), engineResult: { fake: true } }])
    expect(computeExactTeamGoldPareto(points).frontier).toEqual([{
      goldCost: 7,
      teamTotalDamage: 123.5,
      tiedConfigs: [{ teamId: 'A', configId: 'only' }],
    }])
  })

  it('原样传播回调异常，不解析出半成品点集', async () => {
    const failure = new Error('fake point generation failed')
    const inputs = [config('A', 'a0', 0), config('B', 'bad', 1), config('C', 'c2', 2)]
    const pending = generateTeamGoldAdapterPoints(inputs, async source => {
      if (source.configId === 'bad') throw failure
      return evaluation(100)
    }, { concurrency: 2 })
    await expect(pending).rejects.toBe(failure)
  })

  it.each([
    ['缺 mode', { teamTotalDamage: 100 }],
    ['非法 mode', { teamTotalDamage: 100, mode: 'estimate' }],
    ['NaN 伤害', { teamTotalDamage: Number.NaN, mode: 'exact' }],
  ])('回调返回非法点生成结果时拒绝：%s', async (_name, result) => {
    await expect(generateTeamGoldAdapterPoints(
      [config('A', 'a0', 0)],
      async () => result as { teamTotalDamage: number; mode: TeamGoldPointMode },
    )).rejects.toThrow(/points\[0\]|mode|teamTotalDamage/)
  })

  it.each([0, -1, 1.5])('拒绝非法并发上限 %s，且不启动回调', async concurrency => {
    let calls = 0
    await expect(generateTeamGoldAdapterPoints([config('A', 'a0', 0)], async () => {
      calls += 1
      return evaluation(1)
    }, { concurrency })).rejects.toThrow(/concurrency/)
    expect(calls).toBe(0)
  })

  async function expectConcurrencyLimit(concurrency: number | undefined): Promise<void> {
    const inputs = Array.from({ length: 14 }, (_, index) => config(`T${index % 3}`, `c${index}`, index))
    const releases: Array<() => void> = []
    let calls = 0
    let active = 0
    let maximumActive = 0
    const expectedLimit = concurrency ?? 6

    const pending = generateTeamGoldAdapterPoints(inputs, source => {
      calls += 1
      active += 1
      maximumActive = Math.max(maximumActive, active)
      return new Promise<{ teamTotalDamage: number; mode: TeamGoldPointMode; source: string }>(resolve => {
        releases.push(() => {
          active -= 1
          resolve({ ...evaluation(Number(source.configId.slice(1))), source: source.config.payload })
        })
      })
    }, concurrency === undefined ? {} : { concurrency })

    expect(calls).toBe(expectedLimit)
    for (let index = 0; index < inputs.length; index += 1) {
      const release = releases[index]
      expect(release, `第 ${index} 个 fake 回调应已启动`).toBeTypeOf('function')
      release?.()
      await flushMicrotasks()
    }
    const points = await pending
    expect(points).toHaveLength(inputs.length)
    expect(points.map(point => point.configId)).toEqual(inputs.map(input => input.configId))
    expect(calls).toBe(inputs.length)
    expect(maximumActive).toBe(expectedLimit)
    expect(active).toBe(0)
  }

  it('默认受控并发上限为 6，且完成乱序不改变归属', async () => {
    await expectConcurrencyLimit(undefined)
  })

  it('可注入更小的受控并发上限', async () => {
    await expectConcurrencyLimit(2)
  })
})

describe('exact P0 fail-closed 转换', () => {
  it.each([
    ['preview', 'preview'],
    ['缺 mode', undefined],
  ])('%s 不得进入声称 exact 的 P0 路径', (_name, mode) => {
    const points = [{ ...exactPoint('A', 'a0', 0, 100), mode }] as unknown as TeamGoldAdapterPoint[]
    expect(() => toExactTeamGoldParetoPoints(points)).toThrow(/points\[0\]\.mode/)
    expect(() => computeExactTeamGoldPareto(points)).toThrow(/points\[0\]\.mode/)
  })

  it.each([
    ['teamId', '', /teamId/],
    ['configId', '   ', /configId/],
    ['goldCost', -1, /goldCost/],
    ['goldCost', 1.5, /goldCost/],
    ['teamTotalDamage', Number.NaN, /teamTotalDamage/],
    ['teamTotalDamage', Number.POSITIVE_INFINITY, /teamTotalDamage/],
  ])('非法 exact 点被拒绝：%s = %s', (field, value, expected) => {
    const points = [{ ...exactPoint('A', 'a0', 0, 100), [field]: value }] as unknown as TeamGoldAdapterPoint[]
    expect(() => toExactTeamGoldParetoPoints(points)).toThrow(expected)
    expect(() => computeExactTeamGoldPareto(points)).toThrow(expected)
  })

  it('拒绝非对象 exact 点，不交给 P0 兜底', () => {
    const points = [null] as unknown as TeamGoldAdapterPoint[]
    expect(() => toExactTeamGoldParetoPoints(points)).toThrow(/points\[0\]/)
    expect(() => computeExactTeamGoldPareto(points)).toThrow(/points\[0\]/)
  })

  it('并入 P0 后前沿与手工构造逐点一致，并保留 rawPoints 顺序和扩展字段', async () => {
    const inputs = [
      config('A', 'a0', 0),
      config('B', 'b0', 0),
      config('C', 'c0', 0),
      config('B', 'b1', 1),
      config('C', 'c2', 2),
      config('A', 'a3', 3),
    ]
    const damages = [100, 100, 99, 90, 120, 110]
    const points = await generateTeamGoldAdapterPoints(inputs, async source => ({
      ...evaluation(damages[inputs.indexOf(source)]!),
      fakeSource: source.config.payload,
    }))
    const manual: TeamGoldDamagePoint[] = inputs.map((input, index) => ({
      teamId: input.teamId,
      configId: input.configId,
      goldCost: input.goldCost,
      teamTotalDamage: damages[index]!,
    }))

    const result = computeExactTeamGoldPareto(points)
    expect(result.frontier).toEqual(computeTeamGoldPareto(manual).frontier)
    expect(result.frontier).toEqual([
      {
        goldCost: 0,
        teamTotalDamage: 100,
        tiedConfigs: [
          { teamId: 'A', configId: 'a0' },
          { teamId: 'B', configId: 'b0' },
        ],
      },
      {
        goldCost: 2,
        teamTotalDamage: 120,
        tiedConfigs: [{ teamId: 'C', configId: 'c2' }],
      },
    ])
    expect(result.rawPoints).toEqual(points)
    expect(result.rawPoints.map(point => point.fakeSource)).toEqual(inputs.map(input => input.config.payload))
  })

  it('非凸 0/0、1/100、2/101 三点经 adapter 与 P0 后仍全部保留', async () => {
    const inputs = [config('A', 'a2', 2), config('A', 'a0', 0), config('A', 'a1', 1)]
    const damages = [101, 0, 100]
    const points = await generateTeamGoldAdapterPoints(inputs, async source =>
      evaluation(damages[inputs.indexOf(source)]!),
    )
    const result = computeExactTeamGoldPareto(points)
    expect(result.frontier.map(point => [point.goldCost, point.teamTotalDamage])).toEqual([
      [0, 0],
      [1, 100],
      [2, 101],
    ])
  })
})
