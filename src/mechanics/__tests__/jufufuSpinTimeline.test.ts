import { beforeAll, describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { buildJufufuSpinTimeline } from '@/mechanics/timelines/jufufuSpinTimeline'

beforeAll(async () => { await setupHarness([]) })

describe('橘福福旋转接触时间轴候选', () => {
  it('精确输入只在接触段产事件，无接触段和长间隙保持为零', () => {
    const result = buildJufufuSpinTimeline([
      { startMs: 0, endMs: 100, hitTimesMs: [25] },
      { startMs: 100, endMs: 1000, hitCount: 0, label: '无接触' },
      { startMs: 40000, endMs: 40100, hitTimesMs: [40050] },
    ])
    expect(result.events).toEqual([
      { timeMs: 25, segmentIndex: 0 },
      { timeMs: 40050, segmentIndex: 2 },
    ])
    expect(result.totalCount).toBe(2)
    expect(result.emptyContactSegmentCount).toBe(1)
    expect(result.gaps).toContainEqual({ startMs: 1000, endMs: 40000, durationMs: 39000 })
    expect(result.events.every(row => row.timeMs < 100 || row.timeMs >= 40000)).toBe(true)
  })

  it('聚合输入只返回段计数，不伪造逐发时刻', () => {
    const result = buildJufufuSpinTimeline([
      { startMs: 0, endMs: 1000, hitCount: 2 },
      { startMs: 1000, endMs: 2000, hitCount: 0 },
      { startMs: 2000, endMs: 4000, hitCount: 1 },
    ])
    expect(result.precision).toBe('aggregate')
    expect(result.totalCount).toBe(3)
    expect(result.events).toEqual([])
    expect(result.segments.map(row => row.count)).toEqual([2, 0, 1])
  })

  it('复现原始规模与最长空档，但不把展示簇当固定CD', () => {
    const b35Counts = [...Array(20).fill(1), ...Array(8).fill(2), ...Array(6).fill(3), ...Array(5).fill(4), 5]
    const b32Counts = [...Array(13).fill(1), ...Array(4).fill(2), ...Array(7).fill(3), ...Array(7).fill(4)]
    const make = (counts: number[], longestGap: number) => {
      let cursor = 0
      const segments = counts.map((hitCount, index) => {
        if (index === 1) cursor += longestGap
        else if (index > 0) cursor += 1000
        const row = { startMs: cursor, endMs: cursor + 1000, hitCount }
        cursor += 1000
        return row
      })
      return buildJufufuSpinTimeline(segments)
    }
    const b35 = make(b35Counts, 26235)
    const b32 = make(b32Counts, 38782)
    expect(b35.totalCount).toBe(79)
    expect(b35.segments).toHaveLength(40)
    expect(Math.max(...b35.gaps.map(row => row.durationMs))).toBe(26235)
    expect(b32.totalCount).toBe(70)
    expect(b32.segments).toHaveLength(31)
    expect(Math.max(...b32.gaps.map(row => row.durationMs))).toBe(38782)
    expect(b35.events).toEqual([])
    expect(b32.events).toEqual([])
  })

  it('混合输入保留精度标识，并拒绝段外命中和重叠接触段', () => {
    const mixed = buildJufufuSpinTimeline([
      { startMs: 0, endMs: 100, hitTimesMs: [50] },
      { startMs: 100, endMs: 200, hitCount: 2 },
    ])
    expect(mixed.precision).toBe('mixed')
    expect(mixed.totalCount).toBe(3)
    expect(() => buildJufufuSpinTimeline([{ startMs: 0, endMs: 100, hitTimesMs: [100] }])).toThrow('inside')
    expect(() => buildJufufuSpinTimeline([
      { startMs: 0, endMs: 100, hitCount: 1 },
      { startMs: 50, endMs: 150, hitCount: 1 },
    ])).toThrow('non-overlapping')
    expect(() => buildJufufuSpinTimeline([{ startMs: 0, endMs: 100, hitCount: 0.5 }])).toThrow('non-negative integer')
  })
})
