import {
  projectSubstatPoints,
  type TotalStatCurvePoint,
  type TotalStatCurveSegment,
  type TotalStatCurveSegmentKind,
  type TotalStatCurveSeries,
} from '@/composables/totalStatCurve'
import type { SubstatCurvePoint, SubstatCurveReading } from '@/composables/substatCurve'

/** 总图的第三种读数；base/step 与原副词条图共用同一类型。 */
export type TotalStatCurveReading = 'cumulative' | SubstatCurveReading

export interface TotalCurvePointView {
  key: string
  x: number
  y: number
  damage: number
  sourcePoint?: SubstatCurvePoint
}

export interface TotalCurveSegmentView {
  id: string
  kind: TotalStatCurveSegmentKind
  label: string
  xStart: number
  xEnd: number
  equivalentSteps: number
  damageStart: number
  damageEnd: number
  damageDelta: number
  cumulativeStartPct: number
  cumulativeEndPct: number
  gainPct: number
  gainStepPct: number
  points: TotalCurvePointView[]
}

export interface TotalCurvePlotPoint extends TotalCurvePointView {
  cx: number
  cy: number
}

export interface TotalCurvePlotSegment extends Omit<TotalCurveSegmentView, 'points'> {
  points: TotalCurvePlotPoint[]
  path: string
  opacity: number
  strokeWidth: number
}

export interface TotalCurvePlotOptions {
  zeroAligned?: boolean
  highlightedSource?: string | null
  width?: number
  height?: number
}

/** 只取采样器已算好的字段，不在展示层重推伤害或百分比。 */
export function totalCurveY(
  point: Pick<TotalStatCurvePoint, 'cumulativePct' | 'gainPct' | 'gainStepPct'>,
  reading: TotalStatCurveReading,
): number {
  if (reading === 'cumulative') return point.cumulativePct
  return reading === 'step' ? point.gainStepPct : point.gainPct
}

function startPoint(segment: TotalStatCurveSegment, reading: TotalStatCurveReading, previousY: number): TotalCurvePointView {
  return {
    key: segment.id + '-start',
    x: segment.xStart,
    y: reading === 'cumulative' ? segment.cumulativeStartPct : previousY,
    damage: segment.damageStart,
  }
}

/**
 * 生成线段逻辑坐标。高亮不在这里过滤来源；零点模式才按需求只取目标副词条段。
 * 每段都显式保留起点，因此 0 宽来源会留下垂直段/ endpoint 热区，负 y 也不会被裁掉。
 */
export function totalCurveSegments(
  series: TotalStatCurveSeries,
  reading: TotalStatCurveReading,
  zeroAligned = false,
): TotalCurveSegmentView[] {
  if (!zeroAligned) {
    let previousY = 0
    return series.segments.map((segment): TotalCurveSegmentView => {
      const start = startPoint(segment, reading, previousY)
      const points = [
        start,
        ...segment.points.map((point, index) => ({
          key: segment.id + '-point-' + index,
          x: point.x,
          y: totalCurveY(point, reading),
          damage: point.damage,
          ...(point.sourcePoint ? { sourcePoint: point.sourcePoint } : {}),
        })),
      ]
      previousY = points.at(-1)?.y ?? start.y
      return { ...segment, damageDelta: segment.damageEnd - segment.damageStart, points }
    })
  }

  const target = series.segments.find(segment => segment.id === 'substats')
  if (!target) return []
  // 累计口径没有「逐步边际」的零点投影；组件进入零点时会同步切到 base，这里也守住纯函数边界。
  const projectedReading: SubstatCurveReading = reading === 'cumulative' ? 'base' : reading
  const projected = projectSubstatPoints(series, projectedReading)
  const damageEnd = projected.at(-1)?.point.damage ?? series.substat.originDamage
  const projectedTarget: TotalCurveSegmentView = {
    ...target,
    xStart: 0,
    xEnd: projected.at(-1)?.x ?? 0,
    damageStart: series.substat.originDamage,
    damageEnd,
    damageDelta: damageEnd - series.substat.originDamage,
    points: [
      { key: 'substats-zero-start', x: 0, y: 0, damage: series.substat.originDamage },
      ...projected.map((item, index) => ({
        key: 'substats-zero-point-' + index,
        x: item.x,
        y: item.y,
        damage: item.point.damage,
        sourcePoint: item.point,
      })),
    ],
  }
  return [projectedTarget]
}

/** 高亮只改变视觉编码：其他段仍保留全部点和非零透明度。 */
export function totalSourceVisual(
  id: string,
  highlightedSource: string | null = null,
): { opacity: number; strokeWidth: number } {
  return {
    opacity: highlightedSource && highlightedSource !== id ? 0.18 : 1,
    strokeWidth: highlightedSource === id ? 3.2 : 1.8,
  }
}

export function buildTotalCurvePlot(
  series: TotalStatCurveSeries,
  reading: TotalStatCurveReading,
  options: TotalCurvePlotOptions = {},
) {
  const width = options.width ?? 920
  const height = options.height ?? 320
  const left = 66
  const right = 18
  const top = 18
  const bottom = 46
  const plotWidth = Math.max(1, width - left - right)
  const plotHeight = Math.max(1, height - top - bottom)
  const logical = totalCurveSegments(series, reading, options.zeroAligned)
  const xs = logical.flatMap(segment => segment.points.map(point => point.x))
  const ys = logical.flatMap(segment => segment.points.map(point => point.y))
  const xMin = Math.min(0, ...xs)
  const rawXMax = Math.max(0, ...xs)
  const xMax = rawXMax > xMin ? rawXMax : xMin + 1
  const rawYMin = Math.min(0, ...ys)
  const rawYMax = Math.max(0, ...ys)
  const ySpan = rawYMax - rawYMin
  const yPad = ySpan > 0 ? ySpan * 0.08 : 1
  const yMin = rawYMin < 0 ? rawYMin - yPad : rawYMin
  const yMax = rawYMax + yPad
  const xRange = xMax - xMin || 1
  const yRange = yMax - yMin || 1
  const sx = (x: number) => left + ((x - xMin) / xRange) * plotWidth
  const sy = (y: number) => top + plotHeight - ((y - yMin) / yRange) * plotHeight
  const highlighted = options.highlightedSource ?? null
  const segments: TotalCurvePlotSegment[] = logical.map(segment => ({
    ...segment,
    ...totalSourceVisual(segment.id, highlighted),
    points: segment.points.map(point => ({ ...point, cx: sx(point.x), cy: sy(point.y) })),
  })).map(segment => ({
    ...segment,
    path: segment.points.map(point => point.cx.toFixed(2) + ',' + point.cy.toFixed(2)).join(' '),
  }))
  const xTicks = Array.from({ length: 6 }, (_, index) => {
    const value = xMin + (xRange * index) / 5
    return { key: 'x-' + index, value, x: sx(value) }
  })
  const yTicks = Array.from({ length: 5 }, (_, index) => {
    const value = yMax - (yRange * index) / 4
    return { key: 'y-' + index, value, y: sy(value) }
  })
  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    viewBox: '0 0 ' + width + ' ' + height,
    xMin,
    xMax,
    yMin,
    yMax,
    xTicks,
    yTicks,
    segments,
    xTickY: top + plotHeight + 17,
    axisTitleY: height - 4,
    titleX: left + plotWidth / 2,
    zeroY: sy(0),
  }
}
