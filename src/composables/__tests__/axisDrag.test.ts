/**
 * 动作块横向拖拽纯函数（2026-11-28，多轴对比与捏轴页共用）。
 *
 * 判据意义：拖拽是两页唯一「不走 editAxis / 不走 computed」的写路径（捏轴页注释原话），
 * 一旦口径漂移（取整位数、负向下界、夹取与否），用户会看到「同一个拖动在两页落点不同」。
 */
import { describe, expect, it } from 'vitest'
import { axisDragStartTime } from '@/composables/axisDrag'

describe('axisDragStartTime（拖动改起点）', () => {
  const base = { startX: 100, trackPx: 1000, spanSeconds: 20, origStart: 2, blockSeconds: 1.5 }

  it('像素 → 秒：1000px 表示 20s ⇒ 每 50px = 1s，取整到 0.1s', () => {
    expect(axisDragStartTime({ ...base, currentX: 100 })).toBe(2)
    expect(axisDragStartTime({ ...base, currentX: 150 })).toBe(3)
    expect(axisDragStartTime({ ...base, currentX: 107 })).toBe(2.1)
  })

  it('向左可以越过 0：下界 = −块时长（整段滑到窗起点之前），再往左就夹住', () => {
    expect(axisDragStartTime({ ...base, currentX: 0, origStart: 0 })).toBe(-1.5)
    expect(axisDragStartTime({ ...base, currentX: -10_000, origStart: 0 })).toBe(-1.5)
  })

  it('向右不设上界（拖到窗外就看它真的在外面，夹了会像「拖不动」）', () => {
    expect(axisDragStartTime({ ...base, currentX: 100 + 50 * 60 })).toBe(62)
  })

  it('轨道未测量 / 时间跨度为 0：原样返回（首帧还没量到宽时不许把块弹飞）', () => {
    expect(axisDragStartTime({ ...base, currentX: 999, trackPx: 0 })).toBe(2)
    expect(axisDragStartTime({ ...base, currentX: 999, spanSeconds: 0 })).toBe(2)
  })

  it('负时长（数据脏）按 0 处理：下界恒为 0，不会把块推到正数起点以左', () => {
    expect(axisDragStartTime({ ...base, currentX: -10_000, origStart: 0, blockSeconds: -3 })).toBe(0)
  })
})
