import { readFileSync } from 'node:fs'
import { createSSRApp } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { describe, expect, it } from 'vitest'
import FreeCompareLineChart from '@/components/charts/FreeCompareLineChart.vue'
import ChartLegend from '@/components/charts/ChartLegend.vue'
import {
  freeCompareLineDasharrayOf,
  freeCompareLineSegments,
  freeCompareLineStyleOf,
  type FreeCompareLineStyle,
  type FreeComparePointShape,
} from '@/composables/charts/freeCompareLineSegments'

interface TestSeries {
  id: string
  label: string
  buffTitle: string | null
  values: ReadonlyArray<number | null>
  scenarioId?: string
  sourcePointId?: string
  environmentSummary?: string
  lineStyle?: FreeCompareLineStyle
  pointShape?: FreeComparePointShape
}

function renderChart(series: TestSeries[]): Promise<string> {
  return renderToString(createSSRApp(FreeCompareLineChart, {
    levels: ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9'].map(label => ({ label })),
    series,
    format: (value: number) => 'v' + value,
    higherBetter: true,
    showStepGain: false,
    stepLabelAll: false,
  }))
}

function hitTargets(html: string, seriesId: string): string[] {
  return (html.match(/<circle\b[^>]*class="fc-point-hit"[^>]*>/g) ?? [])
    .filter(tag => tag.includes('data-series-id="' + seriesId + '"'))
}

describe('freeCompareLineSegments', () => {
  it('首尾、中间与连续 null 都断段，并保留原 x index', () => {
    expect(freeCompareLineSegments([null, 1, 2, null, null, 5, null])).toEqual([
      [{ index: 1, value: 1 }, { index: 2, value: 2 }],
      [{ index: 5, value: 5 }],
    ])
    expect(freeCompareLineSegments([1, null, 2, null])).toEqual([
      [{ index: 0, value: 1 }],
      [{ index: 2, value: 2 }],
    ])
  })

  it('NaN / Infinity 与 null 一样不生成点，单点段保留且全空返回空', () => {
    expect(freeCompareLineSegments([Number.NaN, 7, Number.POSITIVE_INFINITY, 8, Number.NEGATIVE_INFINITY])).toEqual([
      [{ index: 1, value: 7 }],
      [{ index: 3, value: 8 }],
    ])
    expect(freeCompareLineSegments([null, Number.NaN, Number.POSITIVE_INFINITY])).toEqual([])
  })

  it('组件只画有限值，断段后的点仍读取原档位标题与环境摘要', async () => {
    const html = await renderChart([{
      id: 'gap',
      label: '断点系列',
      buffTitle: null,
      values: [1, null, Number.NaN, 4],
      environmentSummary: 'Boss A / 环境甲',
      sourcePointId: 'point-gap',
    }])
    const hits = hitTargets(html, 'gap')
    expect(hits).toHaveLength(2)
    expect(hits[0]).toContain('data-point-index="0"')
    expect(hits[1]).toContain('data-point-index="3"')
    expect(html).toContain('断点系列 · L0：v1')
    expect(html).toContain('断点系列 · L3：v4')
    expect(html).toContain('Boss A / 环境甲')
    expect(html).not.toContain('data-point-index="1"')
    expect(html).not.toContain('data-point-index="2"')
    expect(html.match(/<polyline\b/g) ?? []).toHaveLength(2)
  })

  it('同值系列各有独立可选择目标，实虚线与圆菱形都可辨识', async () => {
    const html = await renderChart([
      {
        id: 'old',
        label: '旧点',
        buffTitle: null,
        values: [10, 10],
        lineStyle: 'solid',
        pointShape: 'circle',
        sourcePointId: 'source-old',
        scenarioId: 'scenario-old',
        environmentSummary: '旧环境',
      },
      {
        id: 'new',
        label: '新点',
        buffTitle: null,
        values: [10, 10],
        lineStyle: 'dashed',
        pointShape: 'diamond',
        sourcePointId: 'source-new',
        scenarioId: 'scenario-new',
        environmentSummary: '新环境',
      },
    ])
    for (const [seriesId, sourcePointId, scenarioId] of [
      ['old', 'source-old', 'scenario-old'],
      ['new', 'source-new', 'scenario-new'],
    ]) {
      const hits = hitTargets(html, seriesId)
      expect(hits).toHaveLength(2)
      for (const [index, hit] of hits.entries()) {
        expect(hit).toContain('data-point-index="' + index + '"')
        expect(hit).toContain('data-source-point-id="' + sourcePointId + '"')
        expect(hit).toContain('data-scenario-id="' + scenarioId + '"')
        expect(hit).toContain('role="button"')
        expect(hit).toContain('tabindex="0"')
      }
    }
    const lines = html.match(/<polyline\b[^>]*>/g) ?? []
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(/stroke-dasharray:\s*none/)
    expect(lines[1]).toMatch(/stroke-dasharray:\s*6 4/)
    expect(html).toContain('data-point-shape="circle"')
    expect(html).toContain('data-point-shape="diamond"')
    expect(html).toContain('旧环境')
    expect(html).toContain('新环境')

    const source = readFileSync(new URL('../../../components/charts/FreeCompareLineChart.vue', import.meta.url), 'utf8')
    expect(source).toContain('@click="selectPoint(s, p)"')
    expect(source).toContain('@keydown.enter="selectPoint(s, p)"')
    expect(source).toContain('@keydown.space.prevent="selectPoint(s, p)"')
    expect(source).toContain("emit('select', s.id, p.index, s.sourcePointId)")
    expect(source).toContain("emit('select', s.id, p.index)")
  })

  it('buffTitle 缺省虚线保留，显式 lineStyle 优先；图例接同一组 metadata', async () => {
    expect(freeCompareLineStyleOf({ buffTitle: 'buff' })).toBe('dashed')
    expect(freeCompareLineDasharrayOf({ buffTitle: 'buff' })).toBe('6 4')
    expect(freeCompareLineStyleOf({ buffTitle: 'buff', lineStyle: 'solid' })).toBe('solid')
    expect(freeCompareLineStyleOf({ buffTitle: null })).toBe('solid')

    const html = await renderToString(createSSRApp(ChartLegend, {
      items: [
        { id: 'plain', label: '旧调用' },
        {
          id: 'styled',
          label: '新调用',
          lineStyle: 'dashed' as const,
          pointShape: 'diamond' as const,
          environmentSummary: '系列环境',
        },
      ],
      isVisible: () => true,
    }))
    expect(html).toMatch(/border-top-style:\s*solid/)
    expect(html).toMatch(/border-top-style:\s*dashed/)
    expect(html).toMatch(/class="(?:diamond cl-dot|cl-dot diamond)"/)
    expect(html).toContain('title="系列环境"')
  })
})
