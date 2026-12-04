import { beforeAll, describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { buildLuciaDreamSongTimeline, isLuciaDreamSongActiveAt, luciaDreamSongExpiryWindow } from '@/mechanics/timelines/luciaDreamSongTimeline'

beforeAll(async () => { await setupHarness([]) })

describe('Lucia巡梦童谣12秒时间轴候选', () => {
  it('追加攻击只开启12秒，边界到期和无触发长段均不生效', () => {
    const timeline = buildLuciaDreamSongTimeline([{ timeMs: 1000, kind: 'additionalAttack' }])
    expect(timeline.activeWindows).toEqual([{ startMs: 1000, endMs: 13000 }])
    expect(isLuciaDreamSongActiveAt(timeline, 0)).toBe(false)
    expect(isLuciaDreamSongActiveAt(timeline, 1000)).toBe(true)
    expect(isLuciaDreamSongActiveAt(timeline, 12999)).toBe(true)
    expect(isLuciaDreamSongActiveAt(timeline, 13000)).toBe(false)
    expect(isLuciaDreamSongActiveAt(timeline, 40000)).toBe(false)
  })

  it('追加攻击与招式升级重叠刷新，只有真正到期后才断开', () => {
    const timeline = buildLuciaDreamSongTimeline([
      { timeMs: 1000, kind: 'additionalAttack' },
      { timeMs: 5000, kind: 'skillUpgrade' },
      { timeMs: 20000, kind: 'additionalAttack' },
    ])
    expect(timeline.activeWindows).toEqual([
      { startMs: 1000, endMs: 17000 },
      { startMs: 20000, endMs: 32000 },
    ])
    expect(timeline.triggers.map(row => row.kind)).toEqual(['additionalAttack', 'skillUpgrade', 'additionalAttack'])
    expect(isLuciaDreamSongActiveAt(timeline, 13000)).toBe(true)
    expect(isLuciaDreamSongActiveAt(timeline, 16999)).toBe(true)
    expect(isLuciaDreamSongActiveAt(timeline, 17000)).toBe(false)
    expect(isLuciaDreamSongActiveAt(timeline, 19000)).toBe(false)
    expect(isLuciaDreamSongActiveAt(timeline, 20000)).toBe(true)
  })

  it('B35追加攻击触发窗口只推到期区间，不伪造精确刷新时刻', () => {
    const expiry = luciaDreamSongExpiryWindow({ startMs: 162791, endMs: 163416 })
    expect(expiry).toEqual({ startMs: 174791, endMs: 175416 })
    expect(expiry).not.toHaveProperty('activeWindows')
    for (const observedMs of [175102, 175186]) {
      expect(expiry.startMs <= observedMs && observedMs <= expiry.endMs).toBe(true)
    }
  })

  it('空触发保持无buff，非审计输入直接拒绝', () => {
    const empty = buildLuciaDreamSongTimeline([])
    expect(empty.activeWindows).toEqual([])
    expect(isLuciaDreamSongActiveAt(empty, 0)).toBe(false)
    expect(() => buildLuciaDreamSongTimeline([{ timeMs: Number.NaN, kind: 'additionalAttack' }])).toThrow('finite')
    expect(() => buildLuciaDreamSongTimeline([{ timeMs: -1, kind: 'additionalAttack' }])).toThrow('>= 0')
    expect(() => buildLuciaDreamSongTimeline([{ timeMs: 0, kind: 'ultimate' as any }])).toThrow('kind')
    expect(() => buildLuciaDreamSongTimeline([
      { timeMs: 5000, kind: 'additionalAttack' },
      { timeMs: 1000, kind: 'skillUpgrade' },
    ])).toThrow('sorted')
    expect(() => luciaDreamSongExpiryWindow({ startMs: 10, endMs: 5 })).toThrow('endMs')
  })
})
