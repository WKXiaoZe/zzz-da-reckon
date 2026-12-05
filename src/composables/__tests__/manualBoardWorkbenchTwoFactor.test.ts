import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildTwoFactorDamageCells,
  clearWorkbenchTwoFactorCache,
  computeTwoFactorDamageSplit,
  runWorkbenchTwoFactorSplit,
  type ComputeTwoFactorInput,
  type RunTwoFactorInput,
  type TwoFactorDamageSplit,
  type TwoFactorFrame,
} from '@/composables/manualBoardCinemaSplit'
import * as cinemaBreakdown from '@/composables/cinemaUpliftBreakdown'
import type { DamagePoolContext } from '@/composables/resourceCalc/damagePool'
import type { DamagePoolRow } from '@/composables/resourceCalc/helpers'
import type { PanelValues } from '@/types/catalog'
import type { PointScene } from '@/types/configDelta'
import { captureState } from '@/composables/configDelta'
import { setupHarness } from '@/test/harness'

function row(totalDamage: number, options: {
  id?: string
  slot?: number
  type?: DamagePoolRow['type']
  sourceTag?: DamagePoolRow['sourceTag']
} = {}): DamagePoolRow {
  return {
    id: options.id ?? 'synthetic',
    slot: options.slot ?? 0,
    agentId: '1001',
    agentName: '合成角色',
    type: options.type ?? '直伤',
    name: options.id ?? '合成行',
    element: '物理',
    source: 'test',
    count: 1,
    perDamage: totalDamage,
    totalDamage,
    note: '',
    ...(options.sourceTag ? { sourceTag: options.sourceTag } : {}),
  }
}

function cell(value: number | readonly DamagePoolRow[]) {
  return { rows: typeof value === 'number' ? [row(value)] : value }
}

function cells(
  d00: number | readonly DamagePoolRow[],
  d01: number | readonly DamagePoolRow[],
  d10: number | readonly DamagePoolRow[],
  d11: number | readonly DamagePoolRow[],
): ComputeTwoFactorInput['cells'] {
  return { d00: cell(d00), d01: cell(d01), d10: cell(d10), d11: cell(d11) }
}

function split(overrides: Partial<ComputeTwoFactorInput> = {}): TwoFactorDamageSplit {
  return computeTwoFactorDamageSplit({
    requestedMetricId: 'teamTotalDamage',
    cells: cells(0, 0, 0, 0),
    hpBefore: 100,
    hpAfter: 100,
    timeBefore: 180,
    timeAfter: 180,
    sameFrame: true,
    ...overrides,
  })
}

function expectNullContributions(result: TwoFactorDamageSplit) {
  expect(result.eligible).toBe(false)
  expect(result.closureResidual).toBeNull()
  expect(result.rows).toHaveLength(1)
  expect(result.rows[0]).toMatchObject({
    a0: null, o0: null, interaction: null, phiA: null, phiO: null,
    a0Pct: null, o0Pct: null, interactionPct: null,
  })
}

function expectClose(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(Math.max(1, Math.abs(expected)) * 1e-10)
}

beforeEach(() => clearWorkbenchTwoFactorCache())
afterEach(() => {
  clearWorkbenchTwoFactorCache()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('人工操作台 P3 · 合成四格贡献守恒', () => {
  it('A0+O0+I=D11-D00，两 Shapley 各摊入 I/2 且相加等于总差', () => {
    const result = split({ cells: cells(100, 130, 160, 210) })
    const r = result.rows[0]!
    expect(result.eligible).toBe(true)
    expect([r.a0, r.o0, r.interaction]).toEqual([60, 30, 20])
    expect([r.phiA, r.phiO]).toEqual([70, 40])
    expect(result.totalDelta).toBe(110)
    expect(r.a0! + r.o0! + r.interaction!).toBe(result.totalDelta)
    expect(r.phiA! + r.phiO!).toBe(result.totalDelta)
    expect(result.closureResidual).toBe(0)
    expect(result.totalDeltaPct).toBeCloseTo(110, 10)
    expect([r.a0Pct, r.o0Pct, r.interactionPct]).toEqual([60, 30, 20])
  })

  it('交换 D01/D10 时 A/O 及对应 Shapley 对称，交互与总差不变', () => {
    const original = split({ cells: cells(100, 130, 160, 210) })
    const swapped = split({ cells: cells(100, 160, 130, 210) })
    const a = original.rows[0]!
    const b = swapped.rows[0]!
    expect([b.a0, b.o0, b.phiA, b.phiO]).toEqual([a.o0, a.a0, a.phiO, a.phiA])
    expect(b.interaction).toBe(a.interaction)
    expect(swapped.totalDelta).toBe(original.totalDelta)
  })

  it('纯属性只落 A0，纯其他只落 O0，二者交互均为零', () => {
    const attr = split({ cells: cells(100, 100, 120, 120) }).rows[0]!
    expect(attr).toMatchObject({ a0: 20, o0: 0, interaction: 0, phiA: 20, phiO: 0 })
    const other = split({ cells: cells(100, 130, 100, 130) }).rows[0]!
    expect(other).toMatchObject({ a0: 0, o0: 30, interaction: 0, phiA: 0, phiO: 30 })
  })

  it('构造交互不被并进 A0/O0，新增与丢失行直接进入总量', () => {
    const interaction = split({ cells: cells(100, 110, 120, 150) }).rows[0]!
    expect(interaction).toMatchObject({ a0: 20, o0: 10, interaction: 20, phiA: 30, phiO: 20 })

    const changedRows = split({
      cells: cells(
        [row(80, { id: 'kept' }), row(20, { id: 'lost' })],
        [row(80, { id: 'kept' }), row(20, { id: 'lost' })],
        [row(80, { id: 'kept' }), row(20, { id: 'lost' })],
        [row(100, { id: 'kept' }), row(40, { id: 'new' })],
      ),
    })
    expect(changedRows.d00).toBe(100)
    expect(changedRows.d11).toBe(140)
    expect(changedRows.totalDelta).toBe(40)
    expect(changedRows.rows[0]).toMatchObject({ a0: 0, o0: 0, interaction: 40 })
  })

  it('负贡献、负交互与负 Shapley 原样保留且仍闭合', () => {
    const result = split({ cells: cells(100, 70, 120, 80) })
    expect(result.rows[0]).toMatchObject({ a0: 20, o0: -30, interaction: -10, phiA: 15, phiO: -35 })
    expect(result.totalDelta).toBe(-20)
    expect(result.totalDeltaPct).toBe(-20)
    expect(result.rows[0]!.phiA! + result.rows[0]!.phiO!).toBe(-20)
  })

  it('D00=0 时绝对量可分解，所有百分比均为 null', () => {
    const result = split({ cells: cells(0, 10, 20, 40) })
    expect(result.eligible).toBe(true)
    expect(result.totalDelta).toBe(40)
    expect(result.totalDeltaPct).toBeNull()
    expect(result.rows[0]).toMatchObject({
      a0: 20, o0: 10, interaction: 10,
      a0Pct: null, o0Pct: null, interactionPct: null,
    })
  })

  it('slots 子集与全队使用同一 damage-row filter，槽位分区和等于全队', () => {
    const shared = cells(
      [row(40, { slot: 0 }), row(60, { slot: 1 })],
      [row(50, { slot: 0 }), row(70, { slot: 1 })],
      [row(80, { slot: 0 }), row(90, { slot: 1 })],
      [row(100, { slot: 0 }), row(120, { slot: 1 })],
    )
    const whole = split({ cells: shared })
    const zero = split({ cells: shared, slots: [0] })
    const one = split({ cells: shared, slots: [1] })
    for (const key of ['d00', 'd01', 'd10', 'd11', 'totalDelta'] as const) {
      expectClose(zero[key]! + one[key]!, whole[key]!)
    }
    expect([zero.d00, one.d00, whole.d00]).toEqual([40, 60, 100])
  })
})

describe('人工操作台 P3 · 资格与降级', () => {
  it('非伤害指标固定 N/A，不产生四格或贡献', () => {
    const result = split({ requestedMetricId: 'stunCount', cells: cells(100, 130, 160, 210) })
    expectNullContributions(result)
    expect(result.reason).toContain('不是可分解的伤害读数')
    expect(result.totalDelta).toBeNull()
  })

  it('纯函数：HP 不同与 effectiveTime 不同均 N/A', () => {
    const hp = split({
      requestedMetricId: 'dmgBossHpRatio', cells: cells(100, 130, 160, 210), hpAfter: 200,
    })
    expectNullContributions(hp)
    expect(hp.reason).toContain('HP 不同')
    const time = split({
      requestedMetricId: 'dmgPerSecond', cells: cells(100, 130, 160, 210), timeAfter: 150,
    })
    expectNullContributions(time)
    expect(time.reason).toContain('有效时长不同')
  })

  it('HP=0 或 time=0 造成非有限读数时贡献 N/A', () => {
    expectNullContributions(split({ requestedMetricId: 'dmgBossHpRatio', cells: cells(0, 1, 2, 3), hpBefore: 0, hpAfter: 0 }))
    expectNullContributions(split({ requestedMetricId: 'dmgPerSecond', cells: cells(0, 1, 2, 3), timeBefore: 0, timeAfter: 0 }))
  })

  it('非同帧只保留总差与总差百分比，所有贡献及闭合读数 N/A', () => {
    const result = split({ cells: cells(100, 130, 160, 210), sameFrame: false })
    expectNullContributions(result)
    expect(result.reason).toContain('不是同一')
    expect(result.totalDelta).toBe(110)
    expect(result.totalDeltaPct).toBeCloseTo(110, 10)
    expect(result.d00).toBeNull()
    expect(result.d11).toBeNull()
  })
})

describe('人工操作台 P3 · D10 构造边界', () => {
  it('D10 只复制 attrFields，资源、执行与角色开关保持 before，绝不搬整张 after panel', () => {
    const beforePanel = {
      slot: 0, dmgBonus: 10, critRate: 50,
      energyGainEfficiency: 0, impact: 100, skillLevelBonus: 0, customSwitch: 0,
    } as unknown as PanelValues
    const afterPanel = {
      slot: 0, dmgBonus: 30, critRate: 60,
      energyGainEfficiency: 12, impact: 130, skillLevelBonus: 2, customSwitch: 1,
    } as unknown as PanelValues
    const diff = cinemaBreakdown.diffPanels(
      cinemaBreakdown.snapshotPanels([beforePanel]),
      cinemaBreakdown.snapshotPanels([afterPanel]),
    )
    expect(diff.attrFields.map(field => field.stat)).toEqual(['critRate', 'dmgBonus'])

    const rebuild = vi.spyOn(cinemaBreakdown, 'rebuildDamagePool').mockReturnValue({ total: 0, rows: [] })
    const frame = (marker: string, panel: PanelValues): TwoFactorFrame => ({
      ctx: { damagePanels: [panel], marker } as unknown as DamagePoolContext,
      panels: [panel], rows: [], hp: 100, effectiveTime: 180, lockKey: 'same', reading: null as never,
      withPanels: (source, panels) => ({ ...source, damagePanels: panels }),
    })
    buildTwoFactorDamageCells(frame('before', beforePanel), frame('after', afterPanel))

    expect(rebuild).toHaveBeenCalledTimes(2)
    const d10Ctx = rebuild.mock.calls[1]![0] as DamagePoolContext & { marker: string }
    expect(d10Ctx.marker).toBe('before')
    expect(d10Ctx.damagePanels[0]).toEqual({
      ...beforePanel,
      dmgBonus: 30,
      critRate: 60,
    })
    expect(d10Ctx.damagePanels[0]).not.toEqual(afterPanel)
    expect(d10Ctx.damagePanels[0]).toMatchObject({
      energyGainEfficiency: 0, impact: 100, skillLevelBonus: 0, customSwitch: 0,
    })
  })
})

async function workbenchFixture() {
  const { config, catalog } = await setupHarness([
    { agentId: '1371' }, { agentId: '1391' }, { agentId: '1451' },
  ])
  await catalog.loadBossPresets()
  const base = captureState(config)
  const scene: PointScene = { base, delta: {} }
  const input: RunTwoFactorInput = {
    before: { scene, slotCodes: { 0: { cinema: 0, wengine: 1 } } },
    after: { scene, slotCodes: { 0: { cinema: 2, wengine: 1 } } },
    metricId: 'teamTotalDamage',
  }
  return { base, config, input }
}

function sceneWithEnemy(base: Record<string, unknown>, patch: Record<string, unknown>): PointScene {
  const enemy = base.enemy as Record<string, unknown>
  return { base, delta: { enemy: { ...enemy, ...patch } } }
}

describe('人工操作台 P3 · 真实 setupHarness 求值', () => {
  it('同队 01→21 同帧 eligible、闭合、UI store 不变，ordered pair 第二次命中缓存，slots 过滤一致', async () => {
    const { config, input } = await workbenchFixture()
    const uiBefore = captureState(config)
    const whole = await runWorkbenchTwoFactorSplit(input)
    expect(whole.eligible).toBe(true)
    expect(whole.reason).toBeNull()
    expect(whole.d00).not.toBeNull()
    expect(whole.d11).not.toBeNull()
    expect(Math.abs(whole.d11! - whole.d00!)).toBeGreaterThan(0)
    expectClose(whole.closureResidual!, 0)
    const r = whole.rows[0]!
    expectClose(r.a0! + r.o0! + r.interaction!, whole.totalDelta!)
    expectClose(r.phiA! + r.phiO!, whole.totalDelta!)

    const cached = await runWorkbenchTwoFactorSplit({ ...input })
    expect(cached).toBe(whole)

    const zero = await runWorkbenchTwoFactorSplit({ ...input, slots: [0] })
    const rest = await runWorkbenchTwoFactorSplit({ ...input, slots: [1, 2] })
    expect(zero.eligible).toBe(true)
    expect(rest.eligible).toBe(true)
    for (const key of ['d00', 'd01', 'd10', 'd11', 'totalDelta'] as const) {
      expectClose(zero[key]! + rest[key]!, whole[key]!)
    }
    expect(zero.d00).not.toBe(whole.d00)
    expect(rest.d00).not.toBe(0)
    expect(captureState(config)).toEqual(uiBefore)
    expect(config.team.map(member => member.cinemaLevel)).toEqual([0, 0, 0])
  }, 120_000)

  it('run 包装在 HP/time 不同自动改展 teamTotalDamage，而不是把错误分母拿去分解', async () => {
    const { base, input } = await workbenchFixture()
    const enemy = base.enemy as Record<string, unknown>
    const hp = await runWorkbenchTwoFactorSplit({
      before: input.before,
      after: { ...input.after, scene: sceneWithEnemy(base, { hp: Number(enemy.hp) * 2 }) },
      metricId: 'dmgBossHpRatio',
    })
    expect(hp).toMatchObject({
      requestedMetricId: 'dmgBossHpRatio', metricId: 'teamTotalDamage', eligible: true,
    })
    expect(hp.reason).toContain('自动改展总伤')

    const time = await runWorkbenchTwoFactorSplit({
      before: input.before,
      after: { ...input.after, scene: sceneWithEnemy(base, { battleTime: Number(enemy.battleTime) + 30 }) },
      metricId: 'dmgPerSecond',
    })
    expect(time).toMatchObject({
      requestedMetricId: 'dmgPerSecond', metricId: 'teamTotalDamage', eligible: true,
    })
    expect(time.reason).toContain('自动改展总伤')
  }, 120_000)
})
