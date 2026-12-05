/**
 * 自由对比折线的无读数语义：连续有限值成段，null / 非有限值只断段。
 * 每点保留原 x index；单点段也保留，供组件渲染孤立点。
 */
export interface FreeCompareSegmentPoint {
  index: number
  value: number
}

export type FreeCompareLineSegment = FreeCompareSegmentPoint[]

export function freeCompareLineSegments(
  values: ReadonlyArray<number | null>,
): FreeCompareLineSegment[] {
  const segments: FreeCompareLineSegment[] = []
  let current: FreeCompareLineSegment = []
  values.forEach((value, index) => {
    if (value === null || !Number.isFinite(value)) {
      if (current.length > 0) {
        segments.push(current)
        current = []
      }
      return
    }
    current.push({ index, value })
  })
  if (current.length > 0) segments.push(current)
  return segments
}

export type FreeCompareLineStyle = 'solid' | 'dashed'
export type FreeComparePointShape = 'circle' | 'diamond'

/** 通用系列 metadata；旧调用不提供任何字段时仍为实线圆点。 */
export interface FreeCompareSeriesMetadata {
  scenarioId?: string
  sourcePointId?: string
  environmentSummary?: string
  lineStyle?: FreeCompareLineStyle
  pointShape?: FreeComparePointShape
}

/** buffTitle 的历史虚线外观保留为缺省值；显式 lineStyle 优先。 */
export function freeCompareLineStyleOf(series: {
  buffTitle?: string | null
  lineStyle?: FreeCompareLineStyle
}): FreeCompareLineStyle {
  return series.lineStyle ?? (series.buffTitle ? 'dashed' : 'solid')
}

export function freeCompareLineDasharrayOf(series: {
  buffTitle?: string | null
  lineStyle?: FreeCompareLineStyle
}): '6 4' | 'none' {
  return freeCompareLineStyleOf(series) === 'dashed' ? '6 4' : 'none'
}
