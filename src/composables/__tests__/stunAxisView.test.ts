/** CC-50：axisWindowCounts 口径锁（与 core allocateAxisWindows 一致） */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { axisWindowCounts, layoutBlockLabels, resolveActiveAxisIndex } from '@/composables/stunAxisView'
import { allocateAxisWindows } from '@/core/stunAxisStack'

describe('axisWindowCounts', () => {
  it('按顺序分配，count 缺省兜底吃剩余，窗口不足时后面的轴为 0', () => {
    expect(axisWindowCounts([{ count: 2 }, {}], 6)).toEqual([2, 4])
    expect(axisWindowCounts([{ count: 5 }, { count: 3 }, {}], 6)).toEqual([5, 1, 0])
    expect(axisWindowCounts([{}], 0)).toEqual([0])
  })
  it('与 core allocateAxisWindows 逐值一致', () => {
    const axes = [{ count: 1 }, { count: 3 }, {}, { count: 2 }]
    for (const n of [0, 1, 3, 7, 12]) expect(axisWindowCounts(axes, n)).toEqual(allocateAxisWindows(axes, n))
  })
})

/**
 * 动作块标签分行（2026-10-29，用户报「动作块也短小，写字也不清不楚」）：
 * 块内放不下的名字**外置到标签行**，而不是被 overflow 切掉。
 */
describe('layoutBlockLabels（块标签分行）', () => {
  // 窗口 20s + 假定轴宽 1000px ⇒ 50px/秒；每字 12px、固定开销 10px ⇒ 文字秒数 = (字数×12+10)/50
  const DUR = 20

  it('放得下 ⇒ 写在块内（不占标签行）', () => {
    // 「强特×1 2.5s」9 字 ⇒ (9×12+10)/50 = 2.36s ≤ 2.5 ⇒ 块内
    const r = layoutBlockLabels([{ start: 0, dur: 2.5, text: '强特×1 2.5s' }], DUR)
    expect(r.inside).toEqual([true])
    expect(r.rows).toBe(0)
  })

  it('★ 放不下 ⇒ 外置，且同排不重叠（0.3s 的平A 与 0.75s 的快支挤在一排会重叠）', () => {
    // 「平A×3 0.3s」9 字 = 2.36s；「快支：锋芒所向×1」8 字 = 2.12s —— 两颗只差 0.315s
    const r = layoutBlockLabels([
      { start: 0, dur: 0.315, text: '平A×3 0.3s' },
      { start: 0.315, dur: 0.75, text: '快支：锋芒所向×1' },
    ], DUR)
    expect(r.inside).toEqual([false, false])
    expect(r.row).toEqual([0, 1]) // 第二颗必须换排
    expect(r.rows).toBe(2)
  })

  it('相隔够远 ⇒ 同一排（分行只按重叠，不按数量）', () => {
    const r = layoutBlockLabels([
      { start: 0, dur: 0.3, text: '平A×3 0.3s' },
      { start: 8, dur: 0.3, text: '平A×3 0.3s' },
    ], DUR)
    expect(r.row).toEqual([0, 0])
    expect(r.rows).toBe(1)
  })

  it('跨过文字末端的下一颗仍可回到第一排（分行是区间装箱，不是轮流坐庄）', () => {
    const r = layoutBlockLabels([
      { start: 0, dur: 0.3, text: '平A×3 0.3s' },   // 第 1 排：0 → 2.36
      { start: 0.4, dur: 0.3, text: '平A×3 0.3s' }, // 与第 1 颗重叠 ⇒ 第 2 排：0.4 → 2.76
      { start: 3.0, dur: 0.3, text: '平A×3 0.3s' }, // 两排都空出来了 ⇒ 回第 1 排
    ], DUR)
    expect(r.row).toEqual([0, 1, 0])
  })

  it('贴着窗口右端的块：标签左移到「还放得下」处，不捅出轴外', () => {
    // 19.5s 起、文字需 2.36s ⇒ 放不到 20s ⇒ 落点左移到「刚好放得下」处（at + need = 窗口右端）
    const r = layoutBlockLabels([{ start: 19.5, dur: 0.3, text: '平A×3 0.3s' }], DUR)
    expect(r.inside).toEqual([false])
    expect(r.at[0]! + r.need[0]!).toBeCloseTo(DUR, 6)
    expect(r.at[0]!).toBeLessThan(19.5)
    // 块内文字不占标签行 ⇒ 落点原样保留（它本来就在块里）
    const inside = layoutBlockLabels([{ start: 19.5, dur: 3, text: '强特×1' }], DUR)
    expect(inside.inside).toEqual([true])
    expect(inside.at[0]).toBe(19.5)
  })

  it('空轴 ⇒ 零行；窗口时长 0 不炸（除零保护）', () => {
    expect(layoutBlockLabels([], DUR).rows).toBe(0)
    expect(() => layoutBlockLabels([{ start: 0, dur: 1, text: 'x' }], 0)).not.toThrow()
  })
})

/**
 * 「当前投放轴」解析（2026-11-28，用户报「加动作只能在最后一个轴里面加」）。
 *
 * 判据意义：动作池点击的落点。旧实现写死 `length - 1` ⇒ 本函数不存在、点哪都进最后一条；
 * 现在它负责把界面记着的下标**夹进合法范围**——轴被删 / 轴表被整体替换（应用预设）后下标会过期，
 * 不夹就会把点击投到不存在的轴上（用户看到「点了没反应」，最像「操作面板没做好」的那种）。
 */
describe('resolveActiveAxisIndex（当前投放轴）', () => {
  it('合法值原样返回；前面的轴确实能被选中（不是恒返回最后一条）', () => {
    expect(resolveActiveAxisIndex(0, 3)).toBe(0)
    expect(resolveActiveAxisIndex(1, 3)).toBe(1)
    expect(resolveActiveAxisIndex(2, 3)).toBe(2)
  })

  it('过期 / 越界 / 负数 / NaN 一律夹进范围', () => {
    expect(resolveActiveAxisIndex(9, 3)).toBe(2)
    expect(resolveActiveAxisIndex(-4, 3)).toBe(0)
    expect(resolveActiveAxisIndex(Number.NaN, 3)).toBe(1 - 1)
    expect(resolveActiveAxisIndex(1.7, 3)).toBe(1)
  })

  it('没有轴 ⇒ -1（没有可投放的目标，调用方据此先建轴）', () => {
    expect(resolveActiveAxisIndex(0, 0)).toBe(-1)
    expect(resolveActiveAxisIndex(5, -2)).toBe(-1)
  })
})

/**
 * 源码锁：动作池点击的落点必须走「当前轴」，不许再写死最后一条
 * （用户 2026-11-28 报「加动作只能在最后一个轴里面加，前面的轴动不了」）。
 *
 * 为什么需要形状锁：`resolveActiveAxisIndex` 的判据只证明**函数**夹取正确，
 * 页面完全可以不调它、照旧写 `stunAxes[stunAxes.length - 1]` —— 那正是修前的形态。
 */
describe('源码锁：捏轴页动作池投放目标', () => {
  const src = readFileSync(resolve(__dirname, '../../views/StunAxisPage.vue'), 'utf8')

  it('addToCurrentAxis 用「当前轴」而不是恒取最后一条', () => {
    const body = src.slice(src.indexOf('function addToCurrentAxis'))
    const head = body.slice(0, body.indexOf('\n}', body.indexOf('{')) + 2)
    expect(head, '必须读当前轴').toMatch(/resolvedActiveAxis/)
    expect(head, '不许再写死最后一条（修前形态）').not.toMatch(/axs\[axs\.length\s*-\s*1\]/)
  })

  it('页面上确实有切换当前轴的入口（每条轴的「设为当前」+ 动作池下拉）', () => {
    expect(src, '每条轴有「设为当前 / 当前轴」按钮').toMatch(/设为当前/)
    expect(src, '动作池上方有目标轴下拉').toMatch(/axisTargetOptions/)
    expect(src, '轴被删后当前轴要回落，不许越界').toMatch(/activeAxis\.value > configStore\.stunAxes\.length - 1/)
  })
})
