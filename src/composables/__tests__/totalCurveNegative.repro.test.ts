/** 用户回归：1561 维琳娜推荐配装总图出现诡异负提升；禁止钳零或隐藏负段。 */
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { sampleTotalStatCurves } from '@/composables/totalStatCurve'

describe('总图来源增量 · 维琳娜负提升复现', () => {
  it('1561 推荐配装自动配比：非负装备来源不得造成负总伤增益', async () => {
    const h = await setupHarness([{ agentId: '1561' }, { agentId: '1261' }, { agentId: '1581' }], { recommendedBuild: true })
    const res = await withAnalysisScenario(s => sampleTotalStatCurves(s, {
      slot: 0,
    }), h.config)
    const segments = res.series.flatMap(series => series.segments.map(s => ({
      stat: series.stat, id: s.id, damageStart: s.damageStart, damageEnd: s.damageEnd,
      delta: s.damageEnd - s.damageStart, gainStepPct: s.gainStepPct, width: s.equivalentSteps,
    })))
    const negativePoints = res.series.flatMap(series => series.segments.flatMap(s => s.points
      .filter(p => p.gainStepPct < 0)
      .map(p => ({ stat: series.stat, id: s.id, x: p.x, damage: p.damage, gainStepPct: p.gainStepPct }))))
    console.log('[1561-negative-repro]', JSON.stringify({
      origins: res.series.map(s => ({ stat: s.stat, origin: s.originDamage, prefix: s.substat.originDamage })),
      negativeSegments: segments.filter(s => s.delta < 0), negativePoints,
    }))
    expect(segments.filter(s => s.delta < 0), '来源段出现负提升；需定位引擎/反事实路径根因').toEqual([])
    expect(negativePoints, '来源逐点出现负提升；需定位引擎/反事实路径根因').toEqual([])
    for (const series of res.series) {
      const substat = series.segments.find(s => s.id === 'substats')!
      expect(substat.damageStart).toBe(series.substat.originDamage)
    }
  }, 120_000)

  it('固定分配同类来源：拆音擎不得把同步重开的队友 Buff 算进音擎增量', async () => {
    const h = await setupHarness([{ agentId: '1561' }, { agentId: '1261' }, { agentId: '1581' }], { recommendedBuild: true })
    const sourceBefore = JSON.stringify(h.config.$state)
    const res = await withAnalysisScenario(s => sampleTotalStatCurves(s, {
      slot: 0,
      stats: ['anomalyProficiency'],
      allocation: { anomalyProficiency: 0 },
    }), h.config)
    const wengine = res.series[0]!.segments.find(s => s.id === 'wengine')!
    const teammateBuffs = res.series[0]!.segments.find(s => s.id === 'teammateBuffs')!
    console.log('[1561-negative-fixed-allocation]', JSON.stringify({
      wengine: { damageStart: wengine.damageStart, damageEnd: wengine.damageEnd, delta: wengine.damageEnd - wengine.damageStart },
      teammateBuffs: { damageStart: teammateBuffs.damageStart, damageEnd: teammateBuffs.damageEnd },
    }))
    expect(wengine.damageStart, '无音擎端不得混入被 watcher 重开的队友 Buff').toBeCloseTo(21671253.82144043, 6)
    expect(wengine.damageEnd, '有音擎端保持真实引擎伤害').toBeCloseTo(30229853.04105422, 6)
    expect(wengine.damageEnd - wengine.damageStart, '精确正值同时否决原负提升与钳零伪修复').toBeCloseTo(8558599.21961379, 6)
    expect(JSON.stringify(h.config.$state), '反事实采样不得改写源 UI store').toBe(sourceBefore)
  }, 120_000)
})
