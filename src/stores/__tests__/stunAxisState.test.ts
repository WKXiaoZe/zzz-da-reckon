/**
 * 失衡轴状态唯一读写入口（config store：getAxisState / setAxisState / applyStunAxisPreset，arena-D 第 368 轮）。
 */
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { resolveStunAxisPlan, stunAxisPresets } from '@/data/stunAxisPresets'
import type { StunAxis, StunAxisPlan } from '@/types/resource'

const AXIS: StunAxis = { name: '轴A', actions: [{ slot: 0, moveId: '1191011', count: 1 }] } as StunAxis
const PLAN = { when: [], axes: [AXIS] } as unknown as StunAxisPlan

describe('config store 轴状态', () => {
  it('getAxisState / setAxisState 深拷贝：同一份快照可反复恢复，store 编辑不改快照', async () => {
    const { config } = await setupHarness([{ agentId: '1191' }, { agentId: '1211' }, { agentId: '1311' }])
    config.setAxisState({ stunAxes: [AXIS], stunAxisPlans: [], useStunAxis: true })
    const snap = config.getAxisState()
    config.stunAxes[0].name = '改过'
    expect(snap.stunAxes[0].name).toBe('轴A')
    config.setAxisState(snap)
    config.stunAxes[0].name = '再改'
    expect(snap.stunAxes[0].name).toBe('轴A')
    config.setAxisState(snap)
    expect(config.stunAxes[0].name).toBe('轴A')
    expect(config.useStunAxis).toBe(true)
    expect(AXIS.name).toBe('轴A')
  })

  it('applyStunAxisPreset：方案与固定轴互斥写入、打开总开关；两者皆空不改动', async () => {
    const { config } = await setupHarness([{ agentId: '1191' }, { agentId: '1211' }, { agentId: '1311' }])
    config.setAxisState({ stunAxes: [AXIS], stunAxisPlans: [], useStunAxis: false })
    expect(config.applyStunAxisPreset({ plans: [PLAN], axes: [AXIS] })).toBe(true)
    expect(config.stunAxisPlans.length).toBe(1)
    expect(config.stunAxes.length).toBe(0)
    expect(config.useStunAxis).toBe(true)
    expect(config.applyStunAxisPreset({ axes: [AXIS] })).toBe(true)
    expect(config.stunAxisPlans.length).toBe(0)
    expect(config.stunAxes.length).toBe(1)
    const before = JSON.stringify(config.getAxisState())
    config.useStunAxis = false
    expect(config.applyStunAxisPreset({ axes: [], plans: [] })).toBe(false)
    expect(config.useStunAxis).toBe(false)
    expect(JSON.stringify(config.stunAxes)).toBe(JSON.stringify(JSON.parse(before).stunAxes))
  })

  /**
   * **条件方案 → 手动轴**（用户 2026-11-17：「挽昼我想自己捏轴，打开轴后他选了只读条件轴，我想更新都没办法交互」）。
   *
   * 前提必须钉住：挽昼队唯一命中的预设是 **plans-only**（无 `axes`）⇒ 页面 `hasPlans` 为真时所有编辑入口
   * 都被 `beginEdit` 拒写，若再没有「解除」通道，用户就只能去改 JSON。
   * 这里锁的是解除动作的**契约**：把命中方案解析出的轴物化成手动轴 + 清空方案表（页面按钮走同一条 store 入口）。
   */
  it('条件方案（plans-only 预设）可物化为手动轴：方案表清空、轴可编辑', async () => {
    const { config } = await setupHarness([{ agentId: '1601' }, { agentId: '1571' }, { agentId: '1661' }])
    const preset = stunAxisPresets.find(x => x.id === 'preset-1601-any-window')!
    expect(preset.plans?.length, '挽昼通用必须是条件方案型').toBeGreaterThan(0)
    expect(preset.axes ?? [], '且确认它是 plans-only（否则页面本来就能编辑）').toEqual([])
    expect(config.applyStunAxisPreset(preset)).toBe(true)
    expect(config.stunAxisPlans.length).toBe(preset.plans!.length)
    const resolved = resolveStunAxisPlan(config.stunAxisPlans, { stunCount: 4, goodReview: 0, windowDuration: 20 })
    expect(resolved, '给足 state 必须能解析出轴').not.toBeNull()
    config.applyStunAxisPreset({ axes: resolved!.axes, plans: [] })
    expect(config.stunAxisPlans.length, '物化后方案表必须清空（否则编辑器仍是只读）').toBe(0)
    expect(config.stunAxes.length, '物化后必须留下可编辑的手动轴').toBeGreaterThan(0)
  })

  it('内置轴预设全部非空（applyStunAxisPreset 的「皆空」分支对内置数据不可达）', () => {
    const empty = stunAxisPresets.filter(p => !(p.plans?.length) && !(p.axes?.length)).map(p => p.id)
    expect(empty).toEqual([])
  })
})

/**
 * 写入口的**动作规范序**（用户口径 2026-11-03）：预设 JSON 里怎么写顺序都不再影响结果——
 * store 落盘即按 `startTime` 时间序（乱序预设 `preset-1371-1391-1451` 就是实例）。
 */
describe('setAxisState 规范化动作顺序', () => {
  it('乱序轴 + 方案轴 ⇒ 落盘即时间序，且不改快照本体', async () => {
    const { config } = await setupHarness([{ agentId: '1191' }, { agentId: '1211' }, { agentId: '1311' }])
    const messy = { name: '轴1', actions: [
      { slot: 0, moveId: 'm0', count: 1, startTime: 0 },
      { slot: 0, moveId: 'm5', count: 1, startTime: 5 },
      { slot: 0, moveId: 'm3', count: 1, startTime: 3 },
    ] } as StunAxis
    const plan = { when: [], axes: [messy] } as unknown as StunAxisPlan
    config.setAxisState({ stunAxes: [messy], stunAxisPlans: [plan], useStunAxis: true })
    expect(config.stunAxes[0].actions.map(a => a.moveId)).toEqual(['m0', 'm3', 'm5'])
    expect(config.stunAxisPlans[0].axes![0]!.actions.map(a => a.moveId)).toEqual(['m0', 'm3', 'm5'])
    expect(messy.actions.map(a => a.moveId), '快照本体不动').toEqual(['m0', 'm5', 'm3'])
  })
})
