import { describe, expect, it } from 'vitest'
import { computeBanyueMingwangStacks, computeBanyueMingwangBlocks } from '@/mechanics/agents/banyue'
import { setupBanyueTest } from './banyueTestSetup'

setupBanyueTest()

describe('computeBanyueMingwangStacks（明王时间轴覆盖，非6命，用户口径）', () => {
  const axis = (actions: { moveId: string; count: number; startTime?: number }[]) => [
    { name: '轴1', count: 1, actions: actions.map(a => ({ slot: 0, ...a })) },
  ]

  it('怒相二连块触发 2 层窗口（8s），触发块自身不享受，窗口内后续招式按层数', () => {
    const m = computeBanyueMingwangStacks(0, axis([
      { moveId: 'banyue-combo', count: 1, startTime: 0 },
      { moveId: '1471009', count: 2, startTime: 2 },
      { moveId: '1471010', count: 1, startTime: 9 },
    ]), 0)
    expect(m.get('1471009')).toBe(2)
    expect(m.get('1471010')).toBeUndefined()
    expect(m.has('banyue-combo')).toBe(false)
  })

  it('窗口内再次触发 → 3 层并刷新窗口', () => {
    const m = computeBanyueMingwangStacks(0, axis([
      { moveId: 'banyue-combo', count: 1, startTime: 0 },
      { moveId: '1471009', count: 1, startTime: 3 },
      { moveId: 'banyue-combo', count: 1, startTime: 7 },
      { moveId: '1471010', count: 1, startTime: 12 },
      { moveId: '1471012', count: 1, startTime: 20 },
    ]), 0)
    expect(m.get('1471009')).toBe(2)
    expect(m.get('1471010')).toBe(3)
    expect(m.get('1471012')).toBeUndefined()
  })

  it('单招论道/狮子吼·怒是普通强特：不触发窗口（但窗口内可享受）', () => {
    // 单招论道@0 不触发 → 后续无窗口；连段块@0 触发 → 单招论道@2 落窗享受
    const m1 = computeBanyueMingwangStacks(0, axis([
      { moveId: '1471015', count: 1, startTime: 0 }, // 论道（普通强特）
      { moveId: '1471009', count: 1, startTime: 2 },
    ]), 0)
    expect(m1.get('1471009')).toBeUndefined() // 无窗口

    const m2 = computeBanyueMingwangStacks(0, axis([
      { moveId: 'banyue-combo', count: 1, startTime: 0 }, // 怒相连段触发
      { moveId: '1471015', count: 1, startTime: 2 }, // 单招论道落窗享受
      { moveId: '1471014', count: 1, startTime: 9 }, // 窗外
    ]), 0)
    expect(m2.get('1471015')).toBe(2)
    expect(m2.get('1471014')).toBeUndefined()
  })

  it('同招式多块按 count 实例加权平均层数', () => {
    const m = computeBanyueMingwangStacks(0, axis([
      { moveId: 'banyue-combo', count: 1, startTime: 0 },
      { moveId: '1471009', count: 1, startTime: 2 },
      { moveId: 'banyue-combo', count: 1, startTime: 6 },
      { moveId: '1471009', count: 2, startTime: 10 },
    ]), 0)
    expect(m.get('1471009')).toBeCloseTo(8 / 3, 6)
  })

  it('窗外块计入分母：同招式一半落窗一半窗外 ⇒ 层数取一半（用户口径 2026-10-30）', () => {
    // 修前窗外那一次不记账 ⇒ 分母只剩落窗块 ⇒ 报成 2 层（= 窗口只覆盖 1 个动作块，却按 2 个都吃到算）
    const m = computeBanyueMingwangStacks(0, axis([
      { moveId: 'banyue-combo', count: 1, startTime: 0 }, // 触发 2 层，窗到 8
      { moveId: '1471020', count: 1, startTime: 3 },      // 落窗 → 2 层
      { moveId: '1471020', count: 1, startTime: 9 },      // 窗外 → 0 层（但必须计入分母）
    ]), 0)
    expect(m.get('1471020')).toBe(1) // (2 + 0) / 2
  })

  it('每条轴独立扫描：前一条轴的明王窗口不罩到后一条轴（不同轴不是一条时间线）', () => {
    const withTrigger = { name: 'A', actions: [
      { slot: 0, moveId: 'banyue-combo', count: 1, startTime: 0 },
      { slot: 0, moveId: '1471009', count: 1, startTime: 3 },
    ] }
    const withoutTrigger = { name: 'B', actions: [
      { slot: 0, moveId: '1471009', count: 1, startTime: 3 }, // 本轴没有触发块 ⇒ 0 层
    ] }
    // A 轴 2 层 + B 轴 0 层 ⇒ (2 + 0) / 2 = 1；修前 flatMap + 按 startTime 排序 ⇒ B 轴的块被 A 轴的窗口罩住（恒 2）
    expect(computeBanyueMingwangStacks(0, [withTrigger, withoutTrigger], 0).get('1471009')).toBe(1)
  })

  it('按各轴分到的窗口数加权（用户口径 2026-10-30：某些轴 2 次、某些 1 次、某些 0 次）', () => {
    const hot = { name: '热', actions: [
      { slot: 0, moveId: 'banyue-combo', count: 1, startTime: 0 },
      { slot: 0, moveId: '1471009', count: 1, startTime: 3 },
    ] }
    const cold = { name: '冷', actions: [
      { slot: 0, moveId: '1471009', count: 1, startTime: 3 },
    ] }
    // 热轴 2 窗（各 2 层）/ 冷轴 1 窗（0 层）⇒ (2×2 + 0×1) / 3
    expect(computeBanyueMingwangStacks(0, [hot, cold], 0, [2, 1]).get('1471009')).toBeCloseTo(4 / 3, 6)
    // 窗口数 0 的轴整条不参与
    expect(computeBanyueMingwangStacks(0, [hot, cold], 0, [2, 0]).get('1471009')).toBe(2)
  })
  it('6命满覆盖：不扫描（返回空，伤害走全局 buff）', () => {
    const m = computeBanyueMingwangStacks(0, axis([
      { moveId: 'banyue-combo', count: 1, startTime: 0 },
      { moveId: '1471009', count: 1, startTime: 2 },
    ]), 6)
    expect(m.size).toBe(0)
  })

  it('触发块自己吃「本次获得的层数」：轴上只有连段块时也照样记账（用户口径 2026-10-29）', () => {
    // 首次触发 = 2 层（原文档写的「触发块自身不享受」是错的：明王在发动瞬间就生效并开始倒计时，
    // 招式伤害也不是瞬间出完）；窗内再触发 = 3 层。
    const first = computeBanyueMingwangStacks(0, axis([{ moveId: 'banyue-combo', count: 1, startTime: 0 }]), 0)
    expect(first.get('1471015')).toBe(2) // 论道（连段块展开）
    expect(first.get('1471016')).toBe(2) // 狮子吼·怒（连段块展开）
    const retrigger = computeBanyueMingwangStacks(0, axis([
      { moveId: 'banyue-combo', count: 1, startTime: 0 },
      { moveId: 'banyue-combo', count: 1, startTime: 4 },
    ]), 0)
    expect(retrigger.get('1471015')).toBe(2.5) // (2 + 3) / 2
    expect(retrigger.get('1471016')).toBe(2.5)
    // 地动连段块展开的是另一对招式
    const didong = computeBanyueMingwangStacks(0, axis([{ moveId: 'banyue-combo-didong', count: 1, startTime: 0 }]), 0)
    expect(didong.get('1471013')).toBe(2)
    expect(didong.get('1471017')).toBe(2)
  })

  it('非般岳槽位动作不参与', () => {
    const axes = [
      { name: '轴1', actions: [
        { slot: 1, moveId: 'banyue-combo', count: 1, startTime: 0 },
        { slot: 0, moveId: '1471009', count: 1, startTime: 2 },
      ] },
    ]
    expect(computeBanyueMingwangStacks(0, axes, 0).size).toBe(0)
  })

  it('地动山摇怒连段块（banyue-combo-didong）同样触发明王窗口', () => {
    const m = computeBanyueMingwangStacks(0, axis([
      { moveId: 'banyue-combo-didong', count: 1, startTime: 0 },
      { moveId: '1471013', count: 1, startTime: 2 }, // 地动（块内招式落窗）
      { moveId: '1471017', count: 1, startTime: 3 }, // 山摇·怒（落窗）
      { moveId: '1471010', count: 1, startTime: 9 }, // 窗外
    ]), 0)
    expect(m.get('1471013')).toBe(2)
    expect(m.get('1471017')).toBe(2)
    expect(m.get('1471010')).toBeUndefined()
    expect(m.has('banyue-combo-didong')).toBe(false)
    // 两个连段块可混合触发：didong@0 触发 2 层 → 论道块@5 触发 3 层刷新
    const m2 = computeBanyueMingwangStacks(0, axis([
      { moveId: 'banyue-combo-didong', count: 1, startTime: 0 },
      { moveId: 'banyue-combo', count: 1, startTime: 5 },
      { moveId: '1471009', count: 1, startTime: 10 },
    ]), 0)
    expect(m2.get('1471009')).toBe(3)
  })
})

describe('computeBanyueMingwangBlocks（轴编辑器块级标注）', () => {
  const axes = (banyueSlot = 0) => [{ name: '轴1', actions: [
    { slot: banyueSlot, moveId: 'banyue-combo', count: 1, startTime: 0 },
    { slot: banyueSlot, moveId: '1471009', count: 1, startTime: 2 },
    { slot: banyueSlot, moveId: '1471010', count: 1, startTime: 9 },
  ] }]

  it('触发块标 trigger，落窗块标层数，窗外块 0', () => {
    const m = computeBanyueMingwangBlocks(axes(), 0, 0)
    expect(m.get('0:0')).toEqual({ layers: 2, trigger: true })
    expect(m.get('0:1')).toEqual({ layers: 2, trigger: false })
    expect(m.get('0:2')).toEqual({ layers: 0, trigger: false })
  })

  it('6命不标注（满覆盖，UI 单独提示）', () => {
    expect(computeBanyueMingwangBlocks(axes(), 0, 6).size).toBe(0)
  })
})

describe('般琉通用预设轴（用户录入）：怒/普分化后的明王触发', () => {
  it('只有怒相连段块触发明王；单招论道/狮子吼·怒（普通强特）不触发但窗口内享受', async () => {
    const { default: preset } = await import('@/data/stunAxisPresets/般琉通用.json') as any
    const split = preset.plans[0].split
    const axes = [split.baseAxis, split.upgradeAxis]
    // 常规轴：连段@2.4 触发 2 层；连段@6.6 窗口内再触发 → 3 层并刷新到 14.6
    const m = computeBanyueMingwangStacks(0, axes, 0)
    // 分母 = 该招式在轴内的**全部单位**（窗外块记 0 层，用户口径 2026-10-30「动作块和实例没有联系起来」）。
    // 转大块：基础轴 @4.1(2层) + @7.8(3层)；升级轴 @0(窗外) + @8.3(3层) + @12.2(窗外)
    //   ⇒ (2+3+0+3+0) / 5 = 1.6（修前只数落窗块 ⇒ 恒 3）
    expect(m.get('1471021')).toBeCloseTo(1.6, 6)
    expect(m.get('1471009')).toBe(3) // 倾山@10.3（基础轴）/ @4.9（升级轴）都在窗内
    expect(m.get('1471010')).toBe(3) // 摧岳@12.2（基础轴）/ @6.8（升级轴）都在窗内
    // 连段块**自己也记账**（用户口径 2026-10-29：首次 2 层、窗内再触发 3 层）+ 单招普通强特落窗 3 层
    // + 窗外那一次计入分母：基础轴 (1×2 + 1×3 + 1×3)/3、升级轴 (1×2 + 1×3 + 1×0)/3 ⇒ 13/6 ≈ 2.1667
    expect(m.get('1471016')).toBeCloseTo(13 / 6, 6)
    expect(m.get('1471015')).toBeCloseTo(13 / 6, 6)
    // 单招狮子吼@14.8 窗外（> 14.6）→ 不享受
    expect(m.get('1471014')).toBeUndefined()
  })
})
