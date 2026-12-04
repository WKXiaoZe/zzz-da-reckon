import { describe, expect, it } from 'vitest'
import { computeBanyueCycleFromCfg, banyueMechanic, banyueOverlay, MINGWANG_BASE_PER_STACK } from '@/mechanics/agents/banyue'
import { setupBanyueTest } from './banyueTestSetup'

setupBanyueTest()

describe('CC-17：般岳 directRowBonus（明王行级加成，轴/非轴两臂 + note 逐字）', () => {
  const exec = (moveId: string) => ({ moveId } as never)
  // CC-437：overlay 不透明，用模块 channel 构造（层数臂 / 百分比臂）
  const stacks = (n: number) => banyueOverlay.wrap({ stacksByMove: new Map([['1471010', n]]) })
  const flat = (pct: number) => banyueOverlay.wrap({ flatPct: pct })

  it('轴臂：桶层数 × MINGWANG_BASE_PER_STACK，note「（轴内覆盖）」', () => {
    const rb = banyueMechanic.directRowBonus!({
      exec: exec('1471010'), isAxis: true, stunOverride: 1, overlay: stacks(2),
    })!
    expect(rb.dmgBonus).toBe(2 * MINGWANG_BASE_PER_STACK)
    expect(rb.note).toBe(' · 明王+10.0%（轴内覆盖）')
  })

  it('轴臂：桶里查不到的 moveId → null（不产 0 段）', () => {
    expect(banyueMechanic.directRowBonus!({
      exec: exec('9999'), isAxis: true, stunOverride: 1, overlay: stacks(2),
    })).toBeNull()
  })

  it('非轴臂：读本槽标量，note「（覆盖率近似）」', () => {
    const rb = banyueMechanic.directRowBonus!({
      exec: exec('1471010'), isAxis: false, stunOverride: 0, overlay: flat(7.5),
    })!
    expect(rb.dmgBonus).toBe(7.5)
    expect(rb.note).toBe(' · 明王+7.5%（覆盖率近似）')
  })

  it('两臂皆 0 → null（不产空 note）', () => {
    expect(banyueMechanic.directRowBonus!({
      exec: exec('1471010'), isAxis: false, stunOverride: 0, overlay: flat(0),
    })).toBeNull()
  })

  // ── 实例级（用户口径 2026-10-29）：同一 moveId 的轴内段 / 轴外段分开取值 ──
  const execOut = (moveId: string, outStacks?: number) => ({ moveId, banyueMingwangOutStacks: outStacks } as never)

  it('轴臂·轴外段：读行上的兜底层数，note「（轴外·未入轴怒相）」', () => {
    const rb = banyueMechanic.directRowBonus!({
      exec: execOut('1471009', 3), isAxis: true, stunOverride: 0, overlay: stacks(2),
    })!
    expect(rb.dmgBonus).toBe(3 * MINGWANG_BASE_PER_STACK)
    expect(rb.note).toBe(' · 明王+15.0%（轴外·未入轴怒相）')
  })

  it('轴臂·轴外段：行上没有兜底标记 → null（不再继承轴内平均层数）', () => {
    expect(banyueMechanic.directRowBonus!({
      exec: execOut('1471009'), isAxis: true, stunOverride: 0, overlay: stacks(3),
    })).toBeNull()
  })

  it('轴臂·轴内段不受行上兜底标记影响（仍走时间轴扫描）', () => {
    const rb = banyueMechanic.directRowBonus!({
      exec: execOut('1471010', 3), isAxis: true, stunOverride: 1, overlay: stacks(2),
    })!
    expect(rb.dmgBonus).toBe(2 * MINGWANG_BASE_PER_STACK)
    expect(rb.note).toBe(' · 明王+10.0%（轴内覆盖）')
  })

  it('轴臂·轴外段：本模块本帧不参与（overlay undefined）→ null（额外能力 / 非 6 命的门不可绕过）', () => {
    expect(banyueMechanic.directRowBonus!({
      exec: execOut('1471009', 3), isAxis: true, stunOverride: 0, overlay: undefined,
    })).toBeNull()
  })
})

// 实例级明王（用户口径 2026-10-29）：未入轴的那一次怒相 = 轴表达不了的怒相（rageCount > 轴内连段块数 ÷ 2），
// 它的自身招式行打上轴外兜底层数；怒相外连段行同 moveId 但**不在区间内**，不得白拿。
describe('实例级明王：未入轴怒相的轴外兜底行标记', () => {
  const buildRows = (dual: number, cinemaLevel = 0) => {
    const cfg: any = {
      banyueCinemaLevel: cinemaLevel,
      dodgeCounterCount: 10, parryCount: 6, blockCount: 12, dualCounterCount: dual,
      battleTime: 180, banyueAxisActive: true, banyueAxisEx: { 'banyue-combo': 8 },
      banyueMoveTimes: {}, banyueMoveDmg: {},
    }
    const rows: any[] = []
    banyueMechanic.buildExecutions!({ cfg, state: {} as never, executions: rows })
    return { cfg, rows }
  }
  const stamps = (rows: any[], moveId: string) => rows.filter(r => r.moveId === moveId).map(r => r.banyueMingwangOutStacks ?? 0)

  it('4失衡5嗔火（怒相 5 > 轴内块 8÷2=4）：怒相自身招式行打 3 层，怒相外连段行不打', () => {
    const { cfg, rows } = buildRows(10)
    const cycle = computeBanyueCycleFromCfg(cfg)
    expect(cycle.rageCount).toBe(5)
    expect(cycle.axisInComboCount).toBe(8)
    expect(stamps(rows, '1471015')).toEqual([3, 0, 0]) // 山威·论道连段 / 怒相外连段 / 余数单发
    expect(stamps(rows, '1471016')).toEqual([3, 0])    // 山威·狮子吼·怒 / 怒相外
    expect(stamps(rows, '1471009')).toEqual([3])       // 倾山
    expect(stamps(rows, '1471010')).toEqual([3])       // 摧岳
    expect(stamps(rows, '1471027')).toEqual([0])       // 焚身不在「两个连段 + 倾山摧岳」之内
  })

  it('4失衡4嗔火（怒相数 = 轴内块÷2）：一行都不打，全走轴时间轴扫描', () => {
    const { cfg, rows } = buildRows(0)
    const cycle = computeBanyueCycleFromCfg(cfg)
    expect(cycle.rageCount).toBe(4)
    expect(rows.every(r => r.banyueMingwangOutStacks === undefined)).toBe(true)
  })

  it('6命：不写兜底（6命明王走面板全局 +39%）', () => {
    const { rows } = buildRows(10, 6)
    expect(rows.every(r => r.banyueMingwangOutStacks === undefined)).toBe(true)
  })
})

// CC-18a 2026-09-26：块 3 自 `damagePoolCharExtras.ts` 迁进模块能力 `extraDirectRows`
// （设计稿 `docs/mcp-cc18-extra-direct-rows.md` §2/§5）。逐字锁 id/count/multiplier/note。
describe('CC-18a：般岳 extraDirectRows（C6 摧岳附伤逐字）', () => {
  const crushExec = (count: number, ratio: unknown = 600) => ({
    moveId: '1471009',
    count,
    banyueC6CrushAttach: ratio,
  })
  const panel = { atk: 2000, hp: 10000, sheerForceFlat: 300 } as never
  // CC-18b 2026-09-26：ExtraDirectRowsInput 扩 5 个必填字段；般岳只解构自己需要的字段，桩值不参与。
  const stubs = {
    teammateAt: () => ({ panel: undefined, agent: null }),
    stunCount: 0,
    promoteCount: 0,
    getMechanicSetting: (_k: string, d: number) => d,
    ultimateInAxisFraction: () => 0,
  }

  it('无 banyueC6CrushAttach 标记 → 返回 []（非 C6 不产行）', () => {
    expect(banyueMechanic.extraDirectRows!({
      charResult: { agentId: '1471', executions: [{ moveId: '1471009', count: 4 }] } as never,
      slot: 0, panel, isAxis: false, axisStunFor: () => 0,
      ...stubs,
    })).toEqual([])
  })

  it('C6 倾山行逐字：id/count/multiplier/note + 贯穿力基底', () => {
    const rows = banyueMechanic.extraDirectRows!({
      charResult: { agentId: '1471', executions: [crushExec(4)] } as never,
      slot: 2,
      panel,
      isAxis: false,
      axisStunFor: () => 0,
      ...stubs,
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: 'banyue-c6-crush-attach',
      slot: 2,
      agentId: '1471',
      name: '影画6·摧岳附伤（倾山自动触发）',
      element: 'fire',
      source: '倾山自动触发',
      count: 4,
      multiplier: 600,
      note: '影画6：倾山命中时对周身造成 600% 贯穿力火伤；次数=倾山次数 ×4（自动，不可调）',
      basisValueOverride: 2000 * 0.3 + 10000 * 0.1 + 300,
      basisLabelOverride: '贯穿力（600%附伤）',
      moveId: 'banyue_c6_crush_attach',
      stunOverride: 0,
    })
  })

  it('count 向下取整且为 0 时不产行', () => {
    const cr = (count: number) => ({ charResult: { agentId: '1471', executions: [crushExec(count)] } as never, slot: 0, panel, isAxis: false, axisStunFor: () => 0, ...stubs })
    expect(banyueMechanic.extraDirectRows!(cr(3.9))[0].count).toBe(3)
    expect(banyueMechanic.extraDirectRows!(cr(0))).toEqual([])
  })

  it('axisStunFor 透传：stunOverride = axisStunFor(banyue_c6_crush_attach)', () => {
    const rows = banyueMechanic.extraDirectRows!({
      charResult: { agentId: '1471', executions: [crushExec(2)] } as never,
      slot: 0, panel, isAxis: true,
      axisStunFor: (moveId: string) => (moveId === 'banyue_c6_crush_attach' ? 1 : 0),
      ...stubs,
    })
    expect(rows[0].stunOverride).toBe(1)
  })
})
