<template>
  <section
    class="totalc"
    data-total-curve-root
    :data-highlighted-source="highlightedSource ?? ''"
    :data-substat-zero="zeroAligned ? 'true' : 'false'"
    :data-total-reading="reading"
  >
    <template v-if="currentSeries && plot">
      <div class="totalc-head">
        <div>
          <div class="totalc-title">总词条累计收益曲线 · {{ statLabel(currentSeries.stat) }}</div>
          <div class="totalc-sub">同一来源路径画线，点击图例按钮或线段高亮；再点一次取消</div>
        </div>
        <div class="totalc-controls">
          <n-select
            :value="selectedStat"
            :options="statOptions"
            size="small"
            style="width: 142px"
            aria-label="总曲线词条"
            @update:value="selectStat"
          />
          <n-select
            :value="reading"
            :options="readingOptions"
            size="small"
            style="width: 158px"
            aria-label="总曲线读数"
            @update:value="setReading"
          />
          <label class="totalc-zero-toggle">
            <n-switch :value="zeroAligned" size="small" @update:value="setZeroAligned" />
            <span>副词条零点对齐</span>
          </label>
        </div>
      </div>

      <div class="totalc-reading-note">
        <strong>{{ readingTitle }}</strong>：{{ readingDescription }}
        <span v-if="zeroAligned" class="totalc-zero-note">
          零点只平移 x；base/step 的 y、damage 与轴态逐点沿用原副词条采样。
        </span>
        <span v-if="zeroSwitchedFromCumulative" class="totalc-zero-note">
          累计总收益不是逐步边际读数，进入零点时已自动切到「相比于基础」。
        </span>
      </div>

      <div class="totalc-sources" aria-label="来源高亮">
        <button
          v-for="s in plot.segments"
          :key="s.id"
          type="button"
          class="totalc-source"
          :class="{ active: highlightedSource === s.id }"
          :style="{ borderColor: colorOf(s.kind) }"
          :aria-pressed="highlightedSource === s.id"
          :data-source-button="s.id"
          :title="segmentTitle(s)"
          @click="toggleHighlight(s.id)"
        >
          <span class="totalc-swatch" :style="{ background: colorOf(s.kind) }"></span>
          <span>{{ s.label }}</span>
          <span class="totalc-source-metric">{{ fmt(s.equivalentSteps, 3) }} 步 · Δ{{ signedDamage(s.damageDelta) }}</span>
        </button>
        <button v-if="highlightedSource" type="button" class="totalc-clear" data-clear-highlight @click="highlightedSource = null">取消高亮</button>
      </div>

      <div class="totalc-plot">
        <svg :viewBox="plot.viewBox" class="totalc-svg" data-chart-root="total-stat-curve">
          <g v-for="g in plot.yTicks" :key="g.key">
            <line :x1="plot.left" :y1="g.y" :x2="plot.width - plot.right" :y2="g.y" class="totalc-grid" />
            <text data-chart-axis="y-tick" :x="plot.left - 7" :y="g.y + 3" text-anchor="end" class="totalc-tick">{{ fmt(g.value, 3) }}%</text>
          </g>
          <line
            v-if="plot.yMin < 0"
            :x1="plot.left"
            :y1="plot.zeroY"
            :x2="plot.width - plot.right"
            :y2="plot.zeroY"
            class="totalc-zero-axis"
          />
          <text
            v-for="t in plot.xTicks"
            :key="t.key"
            data-chart-axis="x-tick"
            :x="t.x"
            :y="plot.xTickY"
            text-anchor="middle"
            class="totalc-tick"
          >{{ fmt(t.value, 2) }}</text>
          <text data-chart-axis="x-title" :x="plot.titleX" :y="plot.axisTitleY" text-anchor="middle" class="totalc-axis-title">
            {{ zeroAligned ? '目标副词条第 x 步（从 0 起）' : '该属性的等效副词条步数（固定加入顺序）' }}
          </text>

          <g
            v-for="s in plot.segments"
            :key="s.id"
            :data-source-segment="s.id"
            role="button"
            tabindex="0"
            :aria-label="segmentTitle(s)"
            @click="toggleHighlight(s.id)"
            @keydown.enter.prevent="toggleHighlight(s.id)"
            @keydown.space.prevent="toggleHighlight(s.id)"
          >
            <title>{{ segmentTitle(s) }}</title>
            <polyline
              :points="s.path"
              fill="none"
              stroke-linejoin="round"
              stroke-linecap="round"
              :style="{ stroke: colorOf(s.kind), strokeWidth: s.strokeWidth, opacity: s.opacity }"
            />
            <polyline
              :points="s.path"
              fill="none"
              :style="{ stroke: 'transparent', strokeWidth: '16', opacity: '1', pointerEvents: 'stroke', cursor: 'pointer' }"
            />
            <template v-for="p in s.points.slice(1)" :key="p.key">
              <circle :cx="p.cx" :cy="p.cy" :r="p.sourcePoint?.axisJump ? 4 : 2.8" :style="pointStyle(s, p)" />
              <circle
                :cx="p.cx"
                :cy="p.cy"
                r="9"
                :style="{ fill: 'transparent', opacity: '1', pointerEvents: 'all', cursor: 'pointer' }"
              >
                <title>{{ pointTitle(s, p) }}</title>
              </circle>
            </template>
          </g>
        </svg>
      </div>

      <div class="totalc-caption">
        这是<strong>固定加入顺序的反事实路径</strong>，不是顺序无关贡献；伤害与增量均为<strong>全队总伤</strong>。
        起点保留角色本体 / 自身机制、队友本体与不可关闭机制，只清目标槽装备和可关闭外部来源。
        目标副词条最后加入，所以零点切片与原副词条图同源；0 宽来源仍保留伤害增量，并可用端点热区或来源按钮点击。
      </div>
      <div v-if="!result.complete" class="totalc-partial">本次总来源采样未完整结束；当前展示已采部分，未重新采样。</div>
    </template>
    <div v-else class="totalc-empty">
      总曲线暂无可显示来源（采样被取消或未完成）；上方原副词条结果不受此处影响。
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch, type CSSProperties } from 'vue'
import { NSelect, NSwitch } from 'naive-ui'
import type {
  TotalStatCurveResult,
  TotalStatCurveSegmentKind,
} from '@/composables/totalStatCurve'
import {
  buildTotalCurvePlot,
  type TotalCurvePlotPoint,
  type TotalCurvePlotSegment,
  type TotalStatCurveReading,
} from '@/composables/totalStatCurveView'
import { substatShortLabel } from '@/data/substatLabels'
import { compact, fmt } from '@/utils/format'

const props = defineProps<{ result: TotalStatCurveResult }>()

const statLabel = substatShortLabel
const selectedStat = ref('')
const highlightedSource = ref<string | null>(null)
const reading = ref<TotalStatCurveReading>('cumulative')
const zeroAligned = ref(false)
const zeroSwitchedFromCumulative = ref(false)

watch(() => props.result.series.map(s => s.stat), stats => {
  if (!stats.includes(selectedStat.value)) selectedStat.value = stats[0] ?? ''
}, { immediate: true })
watch(selectedStat, () => { highlightedSource.value = null })

const currentSeries = computed(() => {
  const all = props.result.series
  return all.find(s => s.stat === selectedStat.value) ?? all[0] ?? null
})
const statOptions = computed(() => props.result.series.map(s => ({ label: statLabel(s.stat), value: s.stat })))
const readingOptions = computed(() => [
  ...(!zeroAligned.value ? [{ label: '累计总收益', value: 'cumulative' }] : []),
  { label: '相比于基础', value: 'base' },
  { label: '相比于上一步', value: 'step' },
])
const readingTitle = computed(() => reading.value === 'cumulative'
  ? '累计总收益'
  : reading.value === 'base' ? '相比于基础' : '相比于上一步')
const readingDescription = computed(() => reading.value === 'cumulative'
  ? '(该点全队总伤 − 裸装起点) ÷ 裸装起点，沿固定来源路径累计。'
  : reading.value === 'base'
    ? '本段 / 本步伤害增量 ÷ 原采样现场的全配基础总伤；目标副词条段与原图 base 逐点相等。'
    : '本段 / 本步伤害增量 ÷ 上一点全队总伤；目标副词条段与原图 step 逐点相等。')

const plot = computed(() => currentSeries.value
  ? buildTotalCurvePlot(currentSeries.value, reading.value, {
    zeroAligned: zeroAligned.value,
    highlightedSource: highlightedSource.value,
  })
  : null)

/** 来源数据色：编码来源身份，明暗主题共用；表面、文字与网格仍使用主题令牌。 */
const SOURCE_COLORS: Record<TotalStatCurveSegmentKind, string> = {
  wengine: '#38bdf8',
  mainStats: '#f0a020',
  driveSets: '#a78bfa',
  otherSubstats: '#63e2b7',
  teammateBuffs: '#f472b6',
  globalBuffs: '#facc15',
  boss: '#fb7185',
  substats: '#34d399',
}
function colorOf(kind: TotalStatCurveSegmentKind): string { return SOURCE_COLORS[kind] }

function selectStat(stat: string) { selectedStat.value = stat }
function toggleHighlight(id: string) {
  highlightedSource.value = highlightedSource.value === id ? null : id
}
function setZeroAligned(value: boolean) {
  zeroAligned.value = value
  if (!value) {
    zeroSwitchedFromCumulative.value = false
    return
  }
  zeroSwitchedFromCumulative.value = reading.value === 'cumulative'
  if (reading.value === 'cumulative') reading.value = 'base'
  if (highlightedSource.value && highlightedSource.value !== 'substats') highlightedSource.value = null
}
function setReading(value: TotalStatCurveReading) {
  zeroSwitchedFromCumulative.value = false
  reading.value = zeroAligned.value && value === 'cumulative' ? 'base' : value
}

function signed(value: number, digits = 3): string { return (value >= 0 ? '+' : '') + fmt(value, digits) }
function signedDamage(value: number): string { return (value >= 0 ? '+' : '') + compact(value) }
function segmentTitle(s: TotalCurvePlotSegment): string {
  return s.label + '：等效 ' + fmt(s.equivalentSteps, 3) + ' 步（x ' + fmt(s.xStart, 3) + ' → ' + fmt(s.xEnd, 3)
    + '）；全队总伤 ' + compact(s.damageStart) + ' → ' + compact(s.damageEnd) + '（Δ' + signedDamage(s.damageDelta)
    + '）；累计 ' + signed(s.cumulativeEndPct - s.cumulativeStartPct) + ' 个百分点；相比于基础 ' + signed(s.gainPct)
    + '%；相比于上一步 ' + signed(s.gainStepPct) + '%。点击切换来源高亮。'
}
function pointTitle(s: TotalCurvePlotSegment, p: TotalCurvePlotPoint): string {
  const original = p.sourcePoint
  if (original) {
    return '目标副词条第 ' + original.x + ' 步：相比于基础 ' + signed(original.gainPct) + '%；相比于上一步 '
      + signed(original.gainStepPct) + '%；全队总伤 ' + compact(original.damage)
      + (original.axisJump ? '。⚠ 此点轴态跳变，标记与原副词条图一致。' : '。')
  }
  return segmentTitle(s)
}
function pointStyle(s: TotalCurvePlotSegment, p: TotalCurvePlotPoint): CSSProperties {
  return p.sourcePoint?.axisJump
    ? { fill: 'var(--app-panel)', stroke: 'var(--c-warning)', strokeWidth: '1.8', opacity: s.opacity, pointerEvents: 'none' }
    : { fill: colorOf(s.kind), stroke: 'none', opacity: s.opacity, pointerEvents: 'none' }
}
</script>

<style scoped>
.totalc { margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--app-border); }
.totalc-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.totalc-title { font-size: 14px; font-weight: 600; color: var(--app-text-solid); }
.totalc-sub { margin-top: 2px; font-size: 11px; color: var(--fg-3); }
.totalc-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.totalc-zero-toggle { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: var(--fg-2); }
.totalc-reading-note { margin: 9px 0 7px; font-size: 11px; line-height: 1.7; color: var(--fg-2); }
.totalc-zero-note { display: block; color: var(--c-warning-strong); }
.totalc-sources { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 7px; }
.totalc-source { display: inline-flex; align-items: center; gap: 5px; border: 1px solid; border-radius: 4px; padding: 4px 7px; background: var(--app-panel); color: var(--app-text); font-size: 11px; cursor: pointer; }
.totalc-source.active { background: var(--app-inset); box-shadow: inset 0 0 0 1px var(--app-border); }
.totalc-source-metric { color: var(--fg-3); }
.totalc-swatch { width: 12px; height: 3px; border-radius: 2px; flex: none; }
.totalc-clear { border: 0; padding: 4px 7px; background: transparent; color: var(--link-color); font-size: 11px; cursor: pointer; }
.totalc-plot { width: 100%; overflow-x: auto; }
.totalc-svg { display: block; width: 100%; min-width: 620px; height: auto; background: var(--app-inset); border-radius: 4px; }
.totalc-grid { stroke: var(--line); }
.totalc-zero-axis { stroke: var(--fg-3); stroke-dasharray: 4, 3; }
.totalc-tick { fill: var(--fg-2); font-size: 10px; }
.totalc-axis-title { fill: var(--fg-3); font-size: 10px; }
.totalc-caption { margin-top: 7px; font-size: 11px; line-height: 1.75; color: var(--fg-3); }
.totalc-partial, .totalc-empty { margin-top: 7px; font-size: 11px; color: var(--c-warning-strong); }
.totalc g[role="button"]:focus { outline: none; }
</style>
