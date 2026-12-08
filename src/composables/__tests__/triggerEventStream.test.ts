import { describe, expect, it } from 'vitest'
import type { StackTraversalResult } from '@/core/stunAxisStack'
import { buildTriggerEventStream, type BattleTriggerEvent, type TriggerEventStream } from '@/core/triggerEventStream'
import {
  buildAgentTriggerDiagnostics, buildAgentTriggerTimelines, buildDefaultTriggerEventStream,
  luciaDreamSongBonusAt, observedLuciaDreamSongTailBonusAt,
} from '@/mechanics/timelines/agentTriggerTimelines'

const stream = (patch: Partial<TriggerEventStream>): TriggerEventStream => buildTriggerEventStream({
  battleStartMs: 0, battleEndMs: 50_000, complete: true,
  events: [], windowEvents: [], intervals: [], gaps: [], limitations: [], ...patch,
})

const observed = (event: Omit<BattleTriggerEvent, 'source' | 'phase'> & { phase?: BattleTriggerEvent['phase'] }): BattleTriggerEvent => ({ phase: 'cast', ...event, source: 'replay.observed' })

describe('全场trigger事件流与既有时间轴消费者', () => {
  it('默认stack只产窗内相对事件，缺绝对时钟时不伪造可用生命周期', () => {
    const stack = { windowTrace: [
      { actions: [{ slot: 1, moveId: '1451007', startTime: 2 }] },
      { actions: [{ slot: 0, moveId: '1391010', startTime: 1 }] },
    ] } as unknown as StackTraversalResult
    const result = buildDefaultTriggerEventStream(stack, 180_000)
    expect(result.complete).toBe(false)
    expect(result.events).toEqual([])
    expect(result.windowEvents.map(e => [e.windowIndex, e.owner, e.kind, e.windowTimeMs, e.source])).toEqual([
      [0, 'slot:1', 'additionalAttack', 2000, 'stack.windowTrace'],
      [1, 'slot:0', 'jufufuSpinHit', 1000, 'stack.windowTrace'],
    ])
    expect(buildAgentTriggerTimelines(result).lucia.status).toBe('unavailable')
    expect(buildAgentTriggerTimelines(result).jufufu.status).toBe('unavailable')
  })

  it('最终诊断聚合同源派生stream与机制时间轴', () => {
    const diagnostics = buildAgentTriggerDiagnostics(null, 180_000)
    expect(diagnostics.triggerEventStream.battleEndMs).toBe(180_000)
    expect(diagnostics.agentTriggerTimelines).toEqual(buildAgentTriggerTimelines(diagnostics.triggerEventStream))
  })

  it('合轴观察按开始时刻排序，同时保留原执行sequence', () => {
    const stack = { windowTrace: [{ actions: [
      { slot: 0, moveId: 'a', startTime: 2 }, { slot: 1, moveId: 'b', startTime: -1 },
    ] }] } as unknown as StackTraversalResult
    expect(buildDefaultTriggerEventStream(stack, 180_000).windowEvents.map(e => [e.moveId, e.windowTimeMs, e.sequence]))
      .toEqual([['b', -1000, 1], ['a', 2000, 0]])
  })

  it('跨界动作保留负的窗内开始时刻，不钳成零', () => {
    const stack = { windowTrace: [{ actions: [{ slot: 0, moveId: '1391013', startTime: -23.443 }] }] } as unknown as StackTraversalResult
    const result = buildDefaultTriggerEventStream(stack, 180_000)
    expect(result.windowEvents[0]).toMatchObject({ moveId: '1391013', windowTimeMs: -23_443, timeBasis: 'stunWindow' })
  })

  it('Lucia精确trigger按刷新与end-exclusive到期输出逐发20%', () => {
    const result = buildAgentTriggerTimelines(stream({ events: [
      observed({ owner: '1451', kind: 'additionalAttack', moveId: '1451007', timeMs: 1000 }),
      observed({ owner: '1451', kind: 'skillUpgrade', timeMs: 5000 }),
      observed({ owner: '1451', kind: 'additionalAttack', moveId: '1451007', timeMs: 20_000 }),
    ] }))
    expect(result.lucia.status).toBe('ready')
    expect([1000, 16_999, 17_000, 19_999, 20_000].map(t => luciaDreamSongBonusAt(result.lucia, t, 20)))
      .toEqual([20, 20, 0, 0, 20])
  })

  it('橘福福只在显式接触段出事件，长间隙和空接触不产命中', () => {
    const result = buildAgentTriggerTimelines(stream({
      intervals: [
        { id: 'a', owner: '1391', kind: 'jufufuSpinContact', startMs: 0, endMs: 100, source: 'replay.observed' },
        { id: 'b', owner: '1391', kind: 'jufufuSpinContact', startMs: 40_000, endMs: 40_100, source: 'replay.observed' },
        { id: 'empty', owner: '1391', kind: 'jufufuSpinContact', startMs: 41_000, endMs: 41_100, source: 'replay.observed' },
      ],
      events: [
        observed({ owner: '1391', kind: 'jufufuSpinHit', moveId: '1391010', timeMs: 50, intervalId: 'a', phase: 'hit' }),
        observed({ owner: '1391', kind: 'jufufuSpinHit', moveId: '1391010', timeMs: 40_050, intervalId: 'b', phase: 'hit' }),
      ],
    }))
    expect(result.jufufu.status).toBe('ready')
    if (result.jufufu.status !== 'ready') return
    expect(result.jufufu.timeline.events.map(e => e.timeMs)).toEqual([50, 40_050])
    expect(result.jufufu.timeline.emptyContactSegmentCount).toBe(1)
    expect(Math.max(...result.jufufu.timeline.gaps.map(g => g.durationMs))).toBe(39_900)
  })

  it('完整无触发输入是真实零事件，不是缺数据', () => {
    const result = buildAgentTriggerTimelines(stream({}))
    expect(result.lucia.status).toBe('ready')
    expect(result.jufufu.status).toBe('ready')
    expect(luciaDreamSongBonusAt(result.lucia, 1000, 20)).toBe(0)
    if (result.jufufu.status === 'ready') {
      expect(result.jufufu.timeline.totalCount).toBe(0)
      expect(result.jufufu.timeline.gaps).toEqual([{ startMs: 0, endMs: 50_000, durationMs: 50_000 }])
    }
  })

  it('B35观测只给到期区间：区间内未知，区间结束后20%失效', () => {
    const lastTrigger = { startMs: 162_791, endMs: 163_416 }
    expect(observedLuciaDreamSongTailBonusAt(lastTrigger, 174_790, 20)).toBe(20)
    expect(observedLuciaDreamSongTailBonusAt(lastTrigger, 175_102, 20)).toBeNull()
    expect(observedLuciaDreamSongTailBonusAt(lastTrigger, 175_186, 20)).toBeNull()
    expect(observedLuciaDreamSongTailBonusAt(lastTrigger, 175_416, 20)).toBe(0)
  })

  it('拒绝无序、越界、假完整和没有接触段归属的旋转命中', () => {
    expect(() => stream({ events: [
      observed({ owner: '1451', kind: 'additionalAttack', timeMs: 2000 }),
      observed({ owner: '1451', kind: 'skillUpgrade', timeMs: 1000 }),
    ] })).toThrow('ordered')
    expect(() => stream({ gaps: [{ startMs: 0, endMs: 1, reason: 'unknown' }] })).toThrow('complete')
    expect(() => buildTriggerEventStream({
      battleStartMs: 0, battleEndMs: 1, complete: false,
      events: [], windowEvents: [], intervals: [], gaps: [], limitations: [],
    })).toThrow('incomplete')
    expect(() => buildAgentTriggerTimelines(stream({ events: [
      observed({ owner: '1391', kind: 'jufufuSpinHit', timeMs: 50, phase: 'hit' }),
    ] }))).toThrow('intervalId')
    expect(() => buildAgentTriggerTimelines(stream({ events: [
      { owner: '1451', kind: 'additionalAttack', timeMs: 50, source: 'replay.observed' },
    ] }))).toThrow('explicit cast/hit phase')
    expect(() => buildAgentTriggerTimelines(stream({ events: [
      observed({ owner: '1451', kind: 'additionalAttack', timeMs: 50, phase: 'hit' }),
    ] }))).toThrow('hit-only triggers')
  })
})
