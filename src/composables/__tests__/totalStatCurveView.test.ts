import { describe, expect, it } from 'vitest'
import { pointGain, type SubstatCurvePoint, type SubstatCurveSeries } from '@/composables/substatCurve'
import {
  projectSubstatPoints,
  type TotalStatCurvePoint,
  type TotalStatCurveSegment,
  type TotalStatCurveSeries,
} from '@/composables/totalStatCurve'
import {
  buildTotalCurvePlot,
  totalCurveSegments,
  totalCurveY,
} from '@/composables/totalStatCurveView'

const AXIS = { stunCount: 4, coverage: 0.5 }

function originalPoint(x: number, gainPct: number, gainStepPct: number, damage: number): SubstatCurvePoint {
  return { x, gainPct, gainStepPct, damage, axis: AXIS, axisJump: x === 3 }
}

function totalPoint(
  x: number,
  damage: number,
  cumulativePct: number,
  gainPct: number,
  gainStepPct: number,
  sourcePoint?: SubstatCurvePoint,
): TotalStatCurvePoint {
  return { x, damage, cumulativePct, gainPct, gainStepPct, ...(sourcePoint ? { sourcePoint } : {}) }
}

function segment(patch: Partial<TotalStatCurveSegment> & Pick<TotalStatCurveSegment, 'id' | 'label'>): TotalStatCurveSegment {
  return {
    kind: patch.kind ?? (patch.id as TotalStatCurveSegment['kind']),
    xStart: 0,
    xEnd: 1,
    equivalentSteps: 1,
    damageStart: 800,
    damageEnd: 900,
    cumulativeStartPct: 0,
    cumulativeEndPct: 12.5,
    gainPct: 5,
    gainStepPct: 12.5,
    points: [totalPoint(1, 900, 12.5, 5, 12.5)],
    ...patch,
    id: patch.id,
  }
}

function fixture(): TotalStatCurveSeries {
  const originals = [
    originalPoint(1, 2, 2.5, 1020),
    originalPoint(2, 1.5, 1.8, 1030),
    originalPoint(3, -0.5, -0.6, 1018),
  ]
  const substat: SubstatCurveSeries = {
    stat: 'critRate',
    points: originals,
    allocatedSteps: 2,
    originDamage: 1000,
    cumulativePct: 3.5,
    cumulativeToCapPct: 3,
    axisStableSteps: 2,
    axisChangedAt: [3],
    stopped: false,
  }
  return {
    stat: 'critRate',
    originDamage: 800,
    substatOffset: 4,
    substat,
    segments: [
      segment({ id: 'wengine', label: '音擎', xStart: 0, xEnd: 2.5, equivalentSteps: 2.5 }),
      segment({
        id: 'mainStats', label: '主词条', xStart: 2.5, xEnd: 2.5, equivalentSteps: 0,
        damageStart: 900, damageEnd: 920, cumulativeStartPct: 12.5, cumulativeEndPct: 15,
        gainPct: 1, gainStepPct: 2.222,
        points: [totalPoint(2.5, 920, 15, 1, 2.222)],
      }),
      segment({
        id: 'driveSets', label: '驱动套装', xStart: 2.5, xEnd: 4, equivalentSteps: 1.5,
        damageStart: 920, damageEnd: 900, cumulativeStartPct: 15, cumulativeEndPct: 12.5,
        gainPct: -1, gainStepPct: -2.173913,
        points: [totalPoint(4, 900, 12.5, -1, -2.173913)],
      }),
      segment({
        id: 'substats', label: '目标副词条 · critRate', xStart: 4, xEnd: 7, equivalentSteps: 3,
        damageStart: 1000, damageEnd: 1018, cumulativeStartPct: 25, cumulativeEndPct: 27.25,
        gainPct: 0.9, gainStepPct: 1.8,
        points: originals.map((point, index) => totalPoint(
          index + 5,
          point.damage,
          25 + index * 1.25,
          point.gainPct,
          point.gainStepPct,
          point,
        )),
      }),
    ],
  }
}

describe('总词条曲线展示投影', () => {
  it('累计 / 相比于基础 / 相比于上一步只读原字段，切读数不改 damage', () => {
    const series = fixture()
    const source = series.segments[0]!.points[0]!
    expect(totalCurveY(source, 'cumulative')).toBe(source.cumulativePct)
    expect(totalCurveY(source, 'base')).toBe(source.gainPct)
    expect(totalCurveY(source, 'step')).toBe(source.gainStepPct)
    const cumulative = totalCurveSegments(series, 'cumulative')
    const base = totalCurveSegments(series, 'base')
    const step = totalCurveSegments(series, 'step')
    expect(cumulative.map(s => s.points.map(p => p.y))).not.toEqual(base.map(s => s.points.map(p => p.y)))
    expect(base.map(s => s.points.map(p => p.y))).not.toEqual(step.map(s => s.points.map(p => p.y)))
    const damages = (input: ReturnType<typeof totalCurveSegments>) => input.map(s => s.points.map(p => p.damage))
    expect(damages(base)).toEqual(damages(cumulative))
    expect(damages(step)).toEqual(damages(cumulative))
  })

  it.each(['base', 'step'] as const)('%s：后续段承接前段终点，0 宽段保留非零竖直跳变', reading => {
    const segments = totalCurveSegments(fixture(), reading)
    expect(segments[1]!.points[0]!.y).toBe(segments[0]!.points.at(-1)!.y)
    const zero = segments[1]!
    expect(zero.xStart).toBe(zero.xEnd)
    expect(zero.points[1]!.y - zero.points[0]!.y).not.toBe(0)
  })

  it('负 y 与 0 宽段都保留；0 宽来源仍有可命中的垂直几何', () => {
    const plot = buildTotalCurvePlot(fixture(), 'step')
    expect(plot.segments.map(s => s.id)).toEqual(['wengine', 'mainStats', 'driveSets', 'substats'])
    expect(plot.yMin).toBeLessThan(0)
    expect(plot.segments.find(s => s.id === 'driveSets')!.points.at(-1)!.y).toBeLessThan(0)
    const zero = plot.segments.find(s => s.id === 'mainStats')!
    expect(zero.equivalentSteps).toBe(0)
    expect(zero.points).toHaveLength(2)
    expect(zero.points[0]!.cx).toBe(zero.points[1]!.cx)
    expect(zero.points[0]!.cy).not.toBe(zero.points[1]!.cy)
    expect(zero.path).not.toBe('')
  })

  it('来源高亮只改 opacity / width，不删来源、点或伤害', () => {
    const plain = buildTotalCurvePlot(fixture(), 'base')
    const highlighted = buildTotalCurvePlot(fixture(), 'base', { highlightedSource: 'substats' })
    expect(highlighted.segments.map(s => s.id)).toEqual(plain.segments.map(s => s.id))
    for (let i = 0; i < plain.segments.length; i++) {
      expect(highlighted.segments[i]!.points.map(p => [p.x, p.y, p.damage]))
        .toEqual(plain.segments[i]!.points.map(p => [p.x, p.y, p.damage]))
    }
    expect(highlighted.segments.find(s => s.id === 'substats')!.strokeWidth).toBeGreaterThan(1.8)
    for (const item of highlighted.segments.filter(s => s.id !== 'substats')) {
      expect(item.opacity).toBeGreaterThan(0)
      expect(item.opacity).toBeLessThan(1)
    }
  })

  it.each(['base', 'step'] as const)('零点投影逐点复用 pointGain：%s 的 x/y/damage/axisJump 全等', reading => {
    const series = fixture()
    const projected = projectSubstatPoints(series, reading)
    const view = totalCurveSegments(series, reading, true)
    expect(view).toHaveLength(1)
    expect(view[0]!.id).toBe('substats')
    expect(view[0]!.points[0]).toMatchObject({ x: 0, y: 0, damage: series.substat.originDamage })
    const actual = view[0]!.points.slice(1)
    expect(actual).toHaveLength(projected.length)
    actual.forEach((point, index) => {
      const original = series.substat.points[index]!
      expect(point.x).toBe(projected[index]!.x)
      expect(point.y).toBe(pointGain(original, reading))
      expect(point.damage).toBe(original.damage)
      expect(point.sourcePoint).toBe(original)
      expect(point.sourcePoint!.axisJump).toBe(original.axisJump)
    })
  })

  it('纯函数边界：累计读数请求零点投影时明确退到 base，且不伪造累计值', () => {
    const series = fixture()
    const view = totalCurveSegments(series, 'cumulative', true)
    const base = projectSubstatPoints(series, 'base')
    expect(view[0]!.points.slice(1).map(p => p.y)).toEqual(base.map(p => p.y))
    expect(view[0]!.points.slice(1).map(p => p.damage)).toEqual(base.map(p => p.point.damage))
  })
})
