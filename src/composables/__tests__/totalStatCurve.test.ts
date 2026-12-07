/**
 * 总词条累计收益曲线：真实引擎反事实路径与副词条零点投影判据。
 * 小预算只减少采样点，不用合成伤害替代 1601 的真实管线见证。
 */
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { applyDriveDiscConfig, emptyPanel, type AnalysisDriveDiscConfig } from '@/core/panel'
import { SUBSTAT_CAP_SETTING } from '@/core/substatOptimizer'
import { pointGain } from '@/composables/substatCurve'
import { sampleTotalStatCurves, projectSubstatPoints } from '@/composables/totalStatCurve'

const flush = async () => { await new Promise<void>(resolve => setTimeout(resolve, 0)) }

async function sharpHarness() {
  const h = await setupHarness([{
    agentId: '1601',
    driveDisc: {
      fourPieceSetId: '',
      twoPieceSetId: '34200',
      thirdTwoPieceSetId: '',
      mainStats: { 4: 'critRate', 5: 'fireDmg', 6: 'defPct' },
      subStatAllocation: {},
    },
  }, '', ''])
  h.config.setMechanicSetting(SUBSTAT_CAP_SETTING, 2)
  await flush()
  return h
}

describe('总词条累计收益曲线 · 固定主词条分析桥', () => {
  it('旧配置缺省固定主词条逐位保留；扩展配置显式空键才可省略', async () => {
    const h = await setupHarness([''])
    const rules = h.catalog.statRules!
    const legacy = {
      fourPieceSetId: '', twoPieceSetId: '', mainStats: {}, subStatAllocation: {},
    }
    const explicit: AnalysisDriveDiscConfig = {
      ...legacy,
      mainStats: { 1: undefined, 2: null, 3: undefined },
    }
    const oldPanel = applyDriveDiscConfig(emptyPanel(), legacy, rules)
    const barePanel = applyDriveDiscConfig(emptyPanel(), explicit, rules)
    const maxMain = rules.driveDisc.sRankMaxMainStat
    expect(oldPanel.hp).toBe(maxMain.hpFlat)
    expect(oldPanel.atk).toBe(maxMain.atkFlat)
    expect(oldPanel.def).toBe(maxMain.defFlat)
    expect(barePanel.hp).toBe(0)
    expect(barePanel.atk).toBe(0)
    expect(barePanel.def).toBe(0)
    // 显式空 1/2/3 不改变 4/5/6 的既有选择语义。
    const withMain: AnalysisDriveDiscConfig = {
      ...explicit,
      mainStats: { ...explicit.mainStats, 4: 'critRate' },
    }
    expect(applyDriveDiscConfig(emptyPanel(), withMain, rules).critRate)
      .toBe(5 + rules.driveDisc.sRankMaxMainStat.critRate!)
  })
})

describe('总词条累计收益曲线 · 真实引擎来源链', () => {
  it('1601 critRate/defPct：来源真实采样、末段原点相同、base/step 投影逐点同对象且源 store 不变', async () => {
    const h = await sharpHarness()
    const sourceBefore = JSON.stringify(h.config.$state)
    const result = await withAnalysisScenario(async scenario => {
      const scenarioBefore = JSON.stringify(scenario.config.$state)
      const sampled = await sampleTotalStatCurves(scenario, {
        slot: 0,
        stats: ['critRate', 'defPct'],
        allocation: { critRate: 1, defPct: 1 },
      })
      expect(JSON.stringify(scenario.config.$state)).toBe(scenarioBefore)
      return sampled
    }, h.config)

    expect(result.reason).toBe('')
    expect(result.complete).toBe(true)
    expect(result.series.map(s => s.stat)).toEqual(['critRate', 'defPct'])
    expect(result.substat.baseDamage).toBeGreaterThan(0)
    const expectedIds = ['wengine', 'mainStats', 'driveSets', 'otherSubstats', 'teammateBuffs', 'globalBuffs', 'boss', 'substats']
    const evidence: unknown[] = []

    for (const series of result.series) {
      expect(series.originDamage).toBeGreaterThan(0)
      expect(series.segments.map(s => s.id)).toEqual(expectedIds)
      expect(series.segments.at(-1)!.kind).toBe('substats')
      expect(series.substatOffset).toBe(series.segments.at(-1)!.xStart)
      const finalPrefix = series.segments.at(-2)!
      const substatSegment = series.segments.at(-1)!
      // 这是真实反事实链的接榫，不允许拿近似值或重算公式替代。
      expect(finalPrefix.damageEnd).toBe(series.substat.originDamage)
      expect(substatSegment.damageStart).toBe(series.substat.originDamage)

      let previousX = 0
      let previousDamage = series.originDamage
      for (const segment of series.segments) {
        expect(segment.xStart).toBe(previousX)
        expect(segment.damageStart).toBe(previousDamage)
        expect(segment.equivalentSteps).toBeCloseTo(segment.xEnd - segment.xStart, 12)
        expect(segment.gainPct).toBeCloseTo(
          ((segment.damageEnd - segment.damageStart) / result.substat.baseDamage) * 100, 10,
        )
        expect(segment.gainStepPct).toBeCloseTo(
          ((segment.damageEnd - segment.damageStart) / segment.damageStart) * 100, 10,
        )
        expect(segment.cumulativeEndPct).toBeCloseTo(
          ((segment.damageEnd - series.originDamage) / series.originDamage) * 100, 10,
        )
        expect(segment.points.length).toBeGreaterThan(0)
        expect(segment.points.at(-1)!.damage).toBe(segment.damageEnd)
        previousX = segment.xEnd
        previousDamage = segment.damageEnd
      }

      for (const reading of ['base', 'step'] as const) {
        const projected = projectSubstatPoints(series, reading)
        expect(projected.length).toBe(series.substat.points.length)
        for (let i = 0; i < projected.length; i++) {
          const original = series.substat.points[i]!
          const actual = projected[i]!
          const absolute = substatSegment.points[i]!
          expect(actual.x).toBe(original.x)
          expect(actual.y).toBe(pointGain(original, reading))
          expect(actual.point).toBe(original)
          expect(actual.point.damage).toBe(original.damage)
          expect(actual.point.axisJump).toBe(original.axisJump)
          expect(absolute.sourcePoint).toBe(original)
          expect(absolute.x - series.substatOffset).toBeCloseTo(original.x, 12)
        }
      }
      const nonSubstat = series.segments.filter(s => s.kind !== 'substats')
      const active = nonSubstat.filter(s => Math.abs(s.damageEnd - s.damageStart) > 1e-9)
      expect(active.length, `${series.stat} 必须有真实非副词条来源增量`).toBeGreaterThan(0)
      expect(series.substatOffset).toBeGreaterThan(0)
      evidence.push({
        stat: series.stat,
        nonSubstatSegments: nonSubstat.length,
        activeNonSubstatSegments: active.length,
        substatOffset: series.substatOffset,
        originDamage: series.originDamage,
        finalPrefixDamage: finalPrefix.damageEnd,
        sourceIncrements: active.map(s => ({ id: s.id, delta: s.damageEnd - s.damageStart, width: s.equivalentSteps })),
      })
    }
    expect(result.evals).toBeGreaterThanOrEqual(result.substat.evals + result.series.length * 8)
    expect(JSON.stringify(h.config.$state)).toBe(sourceBefore)
    console.log('[totalStatCurve 1601]', JSON.stringify({ evals: result.evals, substatEvals: result.substat.evals, evidence }))
  }, 120000)

  it('取消与空槽不抛，也不补做来源采样', async () => {
    const h = await sharpHarness()
    const controller = new AbortController()
    controller.abort()
    const cancelled = await withAnalysisScenario(
      s => sampleTotalStatCurves(s, { slot: 0, stats: ['critRate'], control: { signal: controller.signal } }),
      h.config,
    )
    expect(cancelled.complete).toBe(false)
    expect(cancelled.substat.complete).toBe(false)
    expect(cancelled.series).toEqual([])
    const empty = await withAnalysisScenario(s => sampleTotalStatCurves(s, { slot: 2 }), h.config)
    expect(empty.reason).toBe('该槽位没有角色')
    expect(empty.series).toEqual([])
    expect(empty.evals).toBe(0)
  }, 120000)
})
