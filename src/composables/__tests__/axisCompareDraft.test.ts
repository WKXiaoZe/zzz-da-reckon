/**
 * 轴对比页草稿会话（2026-11-28，用户报「功能都是残缺的」）。
 *
 * 判据形态 = **同一份 localStorage、两次独立解析**（正是「切页签卸载重挂 / 刷新页面」的形状）：
 * 存进去什么，下一次进来必须一字不差地还在；而脏存档必须**整段回落默认**，
 * 不许把半截数据送进求值（`drafts` 与 `settings` 按下标对齐，单丢一条会让轴级设置串到别的序列）。
 */
import { describe, expect, it } from 'vitest'
import { parseAxisCompareDraft, type AxisCompareDraftState } from '@/composables/axisCompareDraft'

const sample: AxisCompareDraftState = {
  drafts: [
    [{ slot: 0, moveId: '1601010', count: 1, startTime: 0, duration: 2.5, promoteVariant: '90', sourceTag: 'gift' }],
    [{ slot: 1, moveId: 'basic', count: 3, startTime: 1.4 }],
  ],
  settings: [{ kind: 'tail', basicFillerSlot: 1, entryAnomaly: 2, entryBars: { fire: 60 }, entryGash: 1200 }, {}],
  window: { preSeconds: 1, duration: 20, postSeconds: 2 },
  rules: { stunVulnPct: 160, cinema: [6, 2, 0] },
  windowCount: 3,
  phaseBuffs: { before: ['trigger.core'], inside: [], after: ['trigger.core', 'other.buff'] },
}

describe('轴对比草稿存档（跨页签 / 跨刷新）', () => {
  it('★ 存进去再读出来逐字相同（切页签卸载重挂、刷新页面都是这条）', () => {
    const back = parseAxisCompareDraft(JSON.parse(JSON.stringify(sample)))
    expect(back).toEqual(sample)
  })

  it('两条序列 + 两条设置：长度不等 ⇒ 整段回落（宁可重捏，不许设置串位）', () => {
    const broken = { ...JSON.parse(JSON.stringify(sample)), settings: [{}] }
    expect(parseAxisCompareDraft(broken)).toBeUndefined()
  })

  it('非法动作被丢弃，但序列与设置仍按原长度对齐', () => {
    const raw = JSON.parse(JSON.stringify(sample))
    raw.drafts[1].push({ slot: 'x', moveId: null })
    const back = parseAxisCompareDraft(raw)
    expect(back?.drafts[1]).toHaveLength(1)
    expect(back?.drafts).toHaveLength(2)
    expect(back?.settings).toHaveLength(2)
  })

  it('窗口 / 命座 / 窗口数越界值被夹回合法域', () => {
    const raw = {
      ...JSON.parse(JSON.stringify(sample)),
      window: { preSeconds: 0, duration: 0, postSeconds: 0 },
      rules: { stunVulnPct: 150, cinema: [9, -3, 'x'] },
      windowCount: 99,
    }
    const back = parseAxisCompareDraft(raw)!
    expect(back.window.duration, '窗宽 0 会让求值除以 0 ⇒ 回落缺省').toBe(18)
    expect(back.rules.cinema).toEqual([6, 0, 0])
    expect(back.windowCount).toBe(20)
  })

  it('完全不是存档 ⇒ undefined（调用方回落默认，不抛）', () => {
    expect(parseAxisCompareDraft(null)).toBeUndefined()
    expect(parseAxisCompareDraft({ drafts: 'nope', settings: [] })).toBeUndefined()
  })
})
