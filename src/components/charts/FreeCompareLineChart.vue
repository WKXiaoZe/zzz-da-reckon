<template>
  <div class="fc-plot-wrap">
    <svg :viewBox="'0 0 ' + svgW + ' ' + svgH" class="fc-svg">
      <g v-for="(y, i) in yGrid" :key="'g' + i">
        <line :x1="padL" :x2="svgW - padR" :y1="y" :y2="y" class="grid-line" />
        <text :x="padL - 8" :y="y + 3" class="axis-label" text-anchor="end">{{ yLabel(i) }}</text>
      </g>
      <g v-for="(lv, i) in levels" :key="'x' + i">
        <text :x="levelX(i)" :y="svgH - 8" class="axis-label x-label" text-anchor="middle">{{ lv.label }}</text>
      </g>
      <template v-for="s in visibleLines" :key="s.id">
        <polyline
          v-for="seg in s.segments"
          :key="seg.key"
          :points="seg.points"
          class="fc-line"
          :style="{ stroke: colorOf(s.id), strokeDasharray: freeCompareLineDasharrayOf(s) }"
        />
      </template>
      <template v-for="s in visibleLines" :key="'p' + s.id">
        <template v-for="p in s.pts" :key="p.index">
          <rect
            v-if="s.pointShape === 'diamond'"
            :x="p.x - 4"
            :y="p.y - 4"
            width="8"
            height="8"
            :transform="'rotate(45 ' + p.x + ' ' + p.y + ')'"
            class="trend-point"
            data-point-shape="diamond"
            :style="{ fill: colorOf(s.id) }"
          />
          <circle
            v-else
            :cx="p.x"
            :cy="p.y"
            r="4"
            class="trend-point"
            data-point-shape="circle"
            :style="{ fill: colorOf(s.id) }"
          />
          <circle
            :cx="p.x"
            :cy="p.y"
            r="10"
            class="fc-point-hit"
            role="button"
            tabindex="0"
            :aria-label="pointTitle(s, p)"
            :data-series-id="s.id"
            :data-source-point-id="s.sourcePointId"
            :data-scenario-id="s.scenarioId"
            :data-point-index="p.index"
            @click="selectPoint(s, p)"
            @keydown.enter="selectPoint(s, p)"
            @keydown.space.prevent="selectPoint(s, p)"
          >
            <title>{{ pointTitle(s, p) }}</title>
          </circle>
        </template>
      </template>
      <text
        v-for="lab in stepLabels"
        :key="lab.key"
        :x="lab.x"
        :y="lab.y"
        text-anchor="middle"
        class="fc-step-label"
        :style="{ fill: lab.color }"
      >{{ lab.text }}</text>
    </svg>
  </div>
</template>

<script setup lang="ts">
/**
 * 自由对比 · 当前切片折线。
 *
 * 接缝只承接已经投影好的 levels / 可见系列与显示开关；页面仍负责求值、选片和图例筛选。
 * 这里独占 SVG 几何、点/线绘制与逐档标注，改动坐标或标注不必进入工作台编排。
 * null / 非有限值不画点、不连线、不落轴底；点选始终报告原 x index。
 */
import { computed } from 'vue'
import { colorOf } from '@/composables/charts/agentPresentation'
import {
  freeCompareLineDasharrayOf,
  freeCompareLineSegments,
  type FreeCompareSeriesMetadata,
} from '@/composables/charts/freeCompareLineSegments'
import { layoutStepLabels } from '@/composables/charts/stepLabelLayout'
import {
  bestStepIndexByLevel,
  formatSignedDeltaPercent,
  stepGainsOf,
} from '@/composables/freeCompare/views'
import { scGridStartOf, scYGridOf, scYOf, scYRangeOf, scYStepOf } from '@/composables/versionChartGeometry'

interface FreeCompareLineSeries extends FreeCompareSeriesMetadata {
  id: string
  label: string
  buffTitle: string | null
  values: ReadonlyArray<number | null>
}

interface RenderedPoint {
  index: number
  x: number
  y: number
  text: string
}

const props = defineProps<{
  levels: ReadonlyArray<{ label: string }>
  series: ReadonlyArray<FreeCompareLineSeries>
  format: (value: number) => string
  higherBetter: boolean
  showStepGain: boolean
  stepLabelAll: boolean
}>()

const emit = defineEmits<{
  select: [seriesId: string, index: number, sourcePointId?: string]
}>()

const svgW = 900
const svgH = 340
const padL = 74
const padR = 24
const padT = 18
const plotH = 250

/** 纵轴只量调用方给定的可见系列；隐藏系列在页面侧已退出本模块的输入。 */
const yRange = computed(() =>
  scYRangeOf(
    props.series
      .flatMap(s => s.values)
      .filter((v): v is number => v !== null && Number.isFinite(v)),
  ),
)
const plotBox = { padT, plotH }
const yGrid = computed(() => scYGridOf(yRange.value, plotBox))
function yOf(v: number): number {
  return scYOf(v, yRange.value, plotBox)
}
function yLabel(i: number): string {
  const step = scYStepOf(yRange.value)
  const v = scGridStartOf(yRange.value, step) + i * step
  return formatValue(v)
}
function levelX(i: number): number {
  const n = props.levels.length
  if (n <= 1) return padL + (svgW - padL - padR) / 2
  return padL + (i / (n - 1)) * (svgW - padL - padR)
}
function formatValue(v: number): string {
  return props.format(v)
}

const visibleLines = computed(() => props.series.map(s => {
  const segments = freeCompareLineSegments(s.values).map(segment =>
    segment.map(p => ({
      index: p.index,
      x: levelX(p.index),
      y: yOf(p.value),
      text: formatValue(p.value),
    })),
  )
  return {
    ...s,
    segments: segments.map(segment => ({
      key: segment[0]!.index + '-' + segment[segment.length - 1]!.index,
      points: segment.map(p => p.x + ',' + p.y).join(' '),
    })),
    pts: segments.flat(),
  }
}))

function pointTitle(s: FreeCompareLineSeries, p: RenderedPoint): string {
  const base = s.label + ' · ' + (props.levels[p.index]?.label ?? '') + '：' + p.text
  return s.environmentSummary ? base + '\n环境：' + s.environmentSummary : base
}

function selectPoint(s: FreeCompareLineSeries, p: RenderedPoint): void {
  if (s.sourcePointId !== undefined) {
    emit('select', s.id, p.index, s.sourcePointId)
    return
  }
  emit('select', s.id, p.index)
}

/** 逐档提升标注与图下矩阵共用 stepGainsOf / bestStepIndexByLevel；这里只负责线上布局。 */
const stepLabels = computed(() => {
  if (!props.showStepGain || props.levels.length < 2) return []
  const gains = stepGainsOf(props.series, props.levels.length)
  const best = bestStepIndexByLevel(gains, props.higherBetter)
  const out: Array<{ key: string; x: number; y: number; text: string; color: string }> = []
  for (let i = 1; i < props.levels.length; i++) {
    // 垂直避让算法单源在 composables/charts/stepLabelLayout（纯函数 + 单测，别的折线图可复用）
    const opts = { level: i, topBound: padT + 30, format: formatSignedDeltaPercent }
    if (props.stepLabelAll) {
      const points: Array<{ id: string; x: number; y: number; gain: number; color: string }> = []
      props.series.forEach((s, si) => {
        const p = visibleLines.value[si]?.pts.find(point => point.index === i)
        const g = gains[si]?.[i]
        if (!p || g == null) return
        points.push({ id: s.id, x: p.x, y: p.y, gain: g, color: colorOf(s.id) })
      })
      out.push(...layoutStepLabels(points, opts))
      continue
    }
    const si = best[i]
    if (si < 0) continue
    const s = props.series[si]
    const p = visibleLines.value[si]?.pts.find(point => point.index === i)
    const g = gains[si]?.[i]
    if (!s || !p || g == null) continue
    out.push(...layoutStepLabels([{ id: s.id, x: p.x, y: p.y, gain: g, color: colorOf(s.id) }], opts))
  }
  return out
})
</script>

<style scoped>
.fc-plot-wrap {
  width: 100%;
  overflow-x: auto;
}
.fc-svg {
  width: 100%;
  min-width: 620px;
  display: block;
}
.grid-line {
  stroke: var(--line);
  stroke-width: 1;
}
.axis-label {
  font-size: 11px;
  fill: var(--fg-3);
}
.fc-line {
  fill: none;
  stroke-width: 2;
}
.trend-point {
  stroke: var(--line-strong);
  stroke-width: 1;
  pointer-events: none;
}
/* 每条系列各有按钮：重合点也能分别 Tab 聚焦并用 Enter / Space 选择。 */
.fc-point-hit {
  fill: transparent;
  stroke: transparent;
  stroke-width: 1;
  pointer-events: all;
  cursor: pointer;
  outline: none;
}
.fc-point-hit:focus {
  stroke: var(--app-text);
}
/* 逐档提升标注：压在折线上，用主题光晕保证双主题都可读（UI_THEME_GUIDE §4） */
.fc-step-label {
  font-size: 10px;
  font-weight: 600;
  paint-order: stroke;
  stroke: var(--chart-halo);
  stroke-width: 3px;
  stroke-linejoin: round;
  pointer-events: none;
}
</style>
