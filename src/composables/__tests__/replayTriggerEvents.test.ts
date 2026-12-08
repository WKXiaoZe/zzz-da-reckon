import { describe, expect, it } from 'vitest'
import { buildObservedReplayTriggers, type ReplayTriggerHit, type ReplayTriggerSource } from '@/composables/replayTriggerEvents'
import { buildAgentTriggerTimelines } from '@/mechanics/timelines/agentTriggerTimelines'
import { classifyLuciaSummonExecution } from '@/mechanics/timelines/luciaTriggerSemantics'
import { buildJufufuObservedHitTimeline } from '@/mechanics/timelines/jufufuSpinTimeline'
import { B32_GROUPS, B32_SPINS, B35_GROUPS, B35_SPINS, type ReplayGroupFixture } from './fixtures/replayTriggerObservations'

let seq = 1
const hit = (time_s: number, moveId: string | null, owner: string, tags: string): ReplayTriggerHit => ({ seq: seq++, time_s, moveId, damage_owner_id: owner, attack_tags: tags })
const spins = (times: readonly number[]) => times.map(t => hit(t, '1391010', '1391', 'AttackNormal|Rush'))
const groups = (rows: readonly ReplayGroupFixture[]) => rows.flatMap(g => {
  const base = g.kind === 'skillUpgrade' ? 'AttackSpecial|NormalSp|ExSummonUpgrade' : g.id === '1451015' ? 'ChainAttack|AttackAid' : 'ChainAttack|AttackNormal|Normal'
  return [
    hit(g.start, g.id, '1451', base + '|ExSummonHit'),
    hit(g.end, g.id, '1451', base + '|ExSummonHit|ExSummonLastHit'),
  ]
})
const source = (rows: readonly ReplayGroupFixture[], spinTimes: readonly number[]): ReplayTriggerSource => ({
  meta: { durationSeconds: 180 }, hits: [...groups(rows), ...spins(spinTimes)].sort((a, b) => a.time_s - b.time_s || a.seq - b.seq),
})

describe('真实replay hit/cast与稳定Lucia执行语义', () => {
  it('按稳定moveId或ExSummonUpgrade分类，自然合唱和未升级随想不刷新', () => {
    expect(classifyLuciaSummonExecution({ moveIds: ['1451006'], attackTags: [] })).toBe('skillUpgrade')
    expect(classifyLuciaSummonExecution({ moveIds: [null], attackTags: ['ExSummonUpgrade'] })).toBe('skillUpgrade')
    expect(classifyLuciaSummonExecution({ moveIds: ['1451015'], attackTags: [] })).toBe('additionalAttack')
    expect(classifyLuciaSummonExecution({ moveIds: ['1451011'], attackTags: ['ExSp', 'ExSummonHit'] })).toBeNull()
    expect(classifyLuciaSummonExecution({ moveIds: ['1451005'], attackTags: ['ExSummonHit'] })).toBeNull()
    expect(() => classifyLuciaSummonExecution({ moveIds: ['1451007'], attackTags: ['ExSummonUpgrade'] })).toThrow('conflicting')
  })

  it('B35得9次追加3次升级和79个旋转hit，缺cast不伪造童谣时间轴', () => {
    const result = buildObservedReplayTriggers(source(B35_GROUPS, B35_SPINS))
    expect(result.luciaExecutions.filter(e => e.kind === 'additionalAttack')).toHaveLength(9)
    expect(result.luciaExecutions.filter(e => e.kind === 'skillUpgrade').map(e => [e.startMs, e.endMs])).toEqual([
      [38124, 39387], [79571, 80807], [119399, 120677],
    ])
    expect(result.stream.events.filter(e => e.kind === 'jufufuSpinHit')).toHaveLength(79)
    expect(result.stream.events.every(e => e.phase === 'hit')).toBe(true)
    const timelines = buildAgentTriggerTimelines(result.stream)
    expect(timelines.lucia.status).toBe('unavailable')
    if (timelines.jufufu.status === 'ready') {
      expect(timelines.jufufu.timeline.totalCount).toBe(79)
      expect(Math.max(...timelines.jufufu.timeline.gaps.map(g => g.durationMs))).toBeCloseTo(23_840, 6)
      expect(timelines.jufufu.timeline.gapBasis).toBe('observedHits')
    } else throw new Error('hit evidence must produce a spin timeline')
  })

  it('B32得11次追加1次闪反升级和70个旋转hit，保留重复时刻', () => {
    const result = buildObservedReplayTriggers(source(B32_GROUPS, B32_SPINS))
    expect(result.luciaExecutions.filter(e => e.kind === 'additionalAttack')).toHaveLength(11)
    expect(result.luciaExecutions.filter(e => e.kind === 'skillUpgrade').map(e => [e.moveId, e.startMs, e.endMs])).toEqual([['1451014', 158637, 158767]])
    const timelines = buildAgentTriggerTimelines(result.stream)
    if (timelines.jufufu.status !== 'ready') throw new Error('hit evidence must produce a spin timeline')
    expect(timelines.jufufu.timeline.totalCount).toBe(70)
    expect(timelines.jufufu.timeline.events.filter(e => e.timeMs === 83_350)).toHaveLength(3)
    expect(Math.max(...timelines.jufufu.timeline.gaps.map(g => g.durationMs))).toBeCloseTo(34_362, 6)
  })

  it('显式hitSeq关联的cast才刷新12秒，首hit和末hit都不是cast', () => {
    const hits = [
      hit(1.5, '1451007', '1451', 'ChainAttack|AttackNormal|ExSummonHit'),
      hit(1.6, '1451007', '1451', 'ChainAttack|AttackNormal|ExSummonHit|ExSummonLastHit'),
    ]
    const result = buildObservedReplayTriggers({ meta: { durationSeconds: 20 }, hits, casts: [{ ...hits[0], time_s: 1, hitSeqs: hits.map(h => h.seq) }] })
    expect(result.luciaExecutions[0].castTimeMs).toBe(1000)
    const timelines = buildAgentTriggerTimelines(result.stream)
    expect(timelines.lucia.status).toBe('ready')
    expect(timelines.lucia.status === 'ready' && timelines.lucia.timeline.triggers.map(t => [t.timeMs, t.kind])).toEqual([[1000, 'additionalAttack']])
  })

  it('未闭合触发簇不猜cast；显式空hit是零事件而非一次空转', () => {
    seq = 10_000
    const unclosed = buildObservedReplayTriggers({ meta: { durationSeconds: 20 }, hits: [hit(1.5, '1451007', '1451', 'ChainAttack|AttackNormal|ExSummonHit')] })
    expect(buildAgentTriggerTimelines(unclosed.stream).lucia.status).toBe('unavailable')
    const empty = buildObservedReplayTriggers({ meta: { durationSeconds: 20 }, hits: [], casts: [] })
    const timelines = buildAgentTriggerTimelines(empty.stream)
    expect(timelines.lucia.status).toBe('ready')
    expect(timelines.jufufu.status).toBe('ready')
    if (timelines.jufufu.status === 'ready') expect(timelines.jufufu.timeline.totalCount).toBe(0)
  })

  it('hit-only时间轴给无hit间隙，不冒充contact；重复hit不去重', () => {
    const result = buildJufufuObservedHitTimeline([50, 40_050, 40_050], { battleStartMs: 0, battleEndMs: 50_000 })
    expect(result.events.map(e => e.timeMs)).toEqual([50, 40_050, 40_050])
    expect(result.contactDurationMs).toBe(0)
    expect(result.gapBasis).toBe('observedHits')
    expect(result.gaps).toEqual([
      { startMs: 0, endMs: 50, durationMs: 50 },
      { startMs: 50, endMs: 40_050, durationMs: 40_000 },
      { startMs: 40_050, endMs: 50_000, durationMs: 9950 },
    ])
  })
})
