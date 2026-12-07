<template>
  <section class="multiplier-source-explorer" data-multiplier-explorer>
    <div class="explorer-head">
      <div>
        <div class="explorer-title">乘区 × 来源成长</div>
        <div class="explorer-subtitle">
          每条线是一个相位的属性输入累计值；同一来源跨乘区共用高亮，线段可纵向追溯来源。
          这里不表示总伤或完整暴击乘区。
        </div>
      </div>
      <button
        type="button"
        class="explorer-clear"
        data-clear-link
        :disabled="!selectedSourceId && !selectedZoneId"
        @click="emit('clear')"
      >清除联动</button>
    </div>

    <div class="phase-tabs" role="tablist" aria-label="输入相位">
      <button
        v-for="phase in model.phases"
        :key="phase.phase"
        type="button"
        class="phase-tab"
        :class="{ active: activePhase === phase.phase }"
        :aria-selected="activePhase === phase.phase"
        :data-phase-tab="phase.phase"
        role="tab"
        @click="activePhase = phase.phase"
      >
        {{ phase.label }}
        <span>{{ fmt(phase.curves.length, 0) }} 条曲线</span>
      </button>
    </div>

    <div v-if="model.sources.length && activePhaseModel.curves.length" class="phase-scroll">
      <div class="phase-wide" :style="{ minWidth: `${chartWidth + 190}px` }">
        <div class="source-axis-row" :style="{ gridTemplateColumns: `190px ${chartWidth}px` }">
          <div class="source-axis-label">
            <span>来源类别</span>
            <small>点击只高亮图形，并筛选下方账</small>
          </div>
          <div class="source-track" :style="{ width: `${chartWidth}px` }">
            <button
              v-for="source in model.sources"
              :key="source.id"
              type="button"
              class="source-chip"
              :class="{ active: selectedSourceId === source.id }"
              :style="sourceChipStyle(source)"
              :aria-pressed="selectedSourceId === source.id"
              :data-source-id="source.id"
              :title="sourceTitle(source)"
              @click="selectSource(source.id)"
            >
              <span class="source-provider">{{ source.provider }}</span>
              <span class="source-content">{{ source.content }}</span>
            </button>
          </div>
        </div>

        <article
          v-for="curve in renderedCurves"
          :key="curve.id"
          class="curve-card"
          :class="{ 'zone-selected': selectedZoneId === curve.zoneId }"
          :data-zone-id="curve.zoneId"
          :data-stat-key="curve.statKey"
          :data-unit="curve.unit"
        >
          <div class="curve-main" :style="{ gridTemplateColumns: `190px ${chartWidth}px` }">
            <div class="curve-meta">
              <button
                type="button"
                class="zone-button"
                :aria-pressed="selectedZoneId === curve.zoneId"
                :data-zone-select="curve.zoneId"
                :title="`定位到${curve.zoneLabel}的贡献账矩阵`"
                @click="emit('select-zone', curve.zoneId)"
              >
                <span class="zone-name">{{ curve.zoneLabel }}</span>
                <span class="stat-name">{{ curve.statLabel }}</span>
              </button>
              <span class="unit-label">{{ unitLabel(curve.unit) }}</span>
              <span class="curve-total">{{ formatValue(curve, curve.total) }}</span>
              <span class="curve-total-caption">当前累计输入</span>
            </div>
            <svg
              class="curve-svg"
              :width="chartWidth"
              :height="plotHeight"
              :viewBox="`0 0 ${chartWidth} ${plotHeight}`"
              :data-curve-id="curve.id"
              role="img"
              :aria-label="`${curve.zoneLabel}${curve.statLabel}属性输入累计曲线`"
            >
              <g v-for="tick in yTicks(curve)" :key="tick.key">
                <line
                  :x1="plotLeft"
                  :y1="tick.y"
                  :x2="chartWidth - plotRight"
                  :y2="tick.y"
                  class="curve-grid"
                />
                <text :x="plotLeft - 7" :y="tick.y + 3" text-anchor="end" class="curve-tick">
                  {{ formatValue(curve, tick.value) }}
                </text>
              </g>
              <line
                v-if="zeroY(curve) !== null"
                :x1="plotLeft"
                :y1="zeroY(curve)!"
                :x2="chartWidth - plotRight"
                :y2="zeroY(curve)!"
                class="curve-zero"
              />
              <g v-for="segment in curve.segments" :key="segment.id" :data-segment-source="segment.sourceId">
                <line
                  :x1="pointX(segment.from)"
                  :y1="pointY(curve, segment.from)"
                  :x2="pointX(segment.to)"
                  :y2="pointY(curve, segment.to)"
                  :style="segmentStyle(segment)"
                  stroke-linecap="round"
                />
                <line
                  :x1="pointX(segment.from)"
                  :y1="pointY(curve, segment.from)"
                  :x2="pointX(segment.to)"
                  :y2="pointY(curve, segment.to)"
                  :style="hitLineStyle"
                  @click="selectSource(segment.sourceId)"
                >
                  <title>{{ segmentTitle(curve, segment) }}</title>
                </line>
              </g>
              <g v-for="point in curve.points" :key="point.sourceId" :data-point-source="point.sourceId">
                <circle
                  :cx="pointX(point)"
                  :cy="pointY(curve, point)"
                  :r="point.highlighted ? 5 : 3.5"
                  :style="pointStyle(point)"
                />
                <circle
                  :cx="pointX(point)"
                  :cy="pointY(curve, point)"
                  r="10"
                  :style="hitPointStyle"
                  @click="selectSource(point.sourceId)"
                >
                  <title>{{ pointTitle(curve, point) }}</title>
                </circle>
              </g>
            </svg>
          </div>
          <div class="curve-foot">
            <span>首点就是首个真实来源；线段只连接相邻真实来源，不补原点。</span>
            <span>{{ fmt(curve.points.length, 0) }} 个来源 · {{ fmt(curve.segments.length, 0) }} 段</span>
          </div>
        </article>
      </div>
    </div>
    <div v-else class="explorer-empty">
      {{ model.sources.length ? '当前相位没有可显示的来源输入，切换另一相位查看。' : '加成账暂无可显示的来源输入。' }}
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { fmt } from '@/utils/format'
import {
  formatAttributeValue,
  type LayeredContribution,
} from '@/composables/attributeLedgerView'
import {
  buildMultiplierCurveModel,
  highlightMultiplierCurve,
  multiplierSourceById,
  type HighlightedMultiplierCurve,
  type MultiplierCurve,
  type MultiplierCurvePoint,
  type MultiplierCurveSegment,
  type MultiplierPhase,
  type MultiplierSource,
} from '@/composables/multiplierCurve'

const props = withDefaults(defineProps<{
  /** 必须传未经过 queryContributions 过滤的 bonusRows。 */
  rows: readonly LayeredContribution[]
  selectedSourceId?: string | null
  selectedZoneId?: string | null
}>(), {
  selectedSourceId: null,
  selectedZoneId: null,
})

const emit = defineEmits<{
  'select-source': [source: MultiplierSource]
  'select-zone': [zoneId: string]
  clear: []
}>()

const model = computed(() => buildMultiplierCurveModel(props.rows))
const activePhase = ref<MultiplierPhase>('outOfCombat')
const activePhaseModel = computed(() => model.value.phases.find(phase => phase.phase === activePhase.value)!)

/** 账格反向选中另一相位的来源时，切到能实际看到高亮的那张图。 */
watch(() => props.selectedSourceId, sourceId => {
  if (!sourceId) return
  const hasSource = (phase: MultiplierPhase) => model.value.phases.find(item => item.phase === phase)?.curves
    .some(curve => curve.points.some(point => point.sourceId === sourceId)) ?? false
  if (!hasSource(activePhase.value)) {
    const target = model.value.phases.find(phase => hasSource(phase.phase))
    if (target) activePhase.value = target.phase
  }
})
watch(() => props.selectedZoneId, zoneId => {
  if (!zoneId) return
  const hasZone = (phase: MultiplierPhase) => model.value.phases.find(item => item.phase === phase)?.curves
    .some(curve => curve.zoneId === zoneId) ?? false
  if (!hasZone(activePhase.value)) {
    const target = model.value.phases.find(phase => hasZone(phase.phase))
    if (target) activePhase.value = target.phase
  }
})

const renderedCurves = computed<HighlightedMultiplierCurve[]>(() =>
  activePhaseModel.value.curves.map(curve => highlightMultiplierCurve(curve, props.selectedSourceId)),
)

const plotLeft = 48
const plotRight = 20
const plotTop = 14
const plotBottom = 25
const plotHeight = 142
const chartWidth = computed(() => Math.max(640, 100 + model.value.sources.length * 108))
const hitLineStyle = { stroke: 'transparent', strokeWidth: 14, pointerEvents: 'stroke', cursor: 'pointer' } as const
const hitPointStyle = { fill: 'transparent', pointerEvents: 'all', cursor: 'pointer' } as const

/** 数据色只编码来源身份；表面、网格与文字仍全部走主题令牌。 */
const SOURCE_COLORS = ['#38bdf8', '#f0a020', '#a78bfa', '#63e2b7', '#f472b6', '#facc15', '#fb7185', '#34d399']
function colorForSource(sourceId: string): string {
  const source = multiplierSourceById(model.value, sourceId)
  return SOURCE_COLORS[(source?.order ?? 0) % SOURCE_COLORS.length]!
}
function sourceChipStyle(source: MultiplierSource) {
  return {
    left: `${sourceButtonLeft(source.order)}px`,
    borderColor: colorForSource(source.id),
  }
}
function sourceButtonLeft(order: number): number {
  return Math.max(0, Math.min(chartWidth.value - 102, pointX({ sourceIndex: order }) - 51))
}
function pointX(point: Pick<MultiplierCurvePoint, 'sourceIndex'>): number {
  const count = model.value.sources.length
  if (count <= 1) return plotLeft + (chartWidth.value - plotLeft - plotRight) / 2
  return plotLeft + (chartWidth.value - plotLeft - plotRight) * point.sourceIndex / (count - 1)
}
function curveDomain(curve: MultiplierCurve): { min: number; max: number } {
  const values = curve.points.map(point => point.cumulative)
  let min = Math.min(0, ...values)
  let max = Math.max(0, ...values)
  if (min === max) {
    const pad = Math.abs(min) || 1
    min -= pad
    max += pad
  } else {
    const pad = (max - min) * 0.12
    min -= pad
    max += pad
  }
  return { min, max }
}
function pointY(curve: MultiplierCurve, point: Pick<MultiplierCurvePoint, 'cumulative'>): number {
  const { min, max } = curveDomain(curve)
  const usable = plotHeight - plotTop - plotBottom
  return plotTop + (max - point.cumulative) / (max - min) * usable
}
function zeroY(curve: MultiplierCurve): number | null {
  const { min, max } = curveDomain(curve)
  return min < 0 && max > 0 ? pointY(curve, { cumulative: 0 }) : null
}
function yTicks(curve: MultiplierCurve): Array<{ key: string; value: number; y: number }> {
  const { min, max } = curveDomain(curve)
  return [max, (max + min) / 2, min].map((value, index) => ({
    key: `${curve.id}-tick-${index}`,
    value,
    y: pointY(curve, { cumulative: value }),
  }))
}
function formatValue(curve: MultiplierCurve, value: number, signed = false): string {
  return formatAttributeValue(curve.statKey, value, signed)
}
function unitLabel(unit: MultiplierCurve['unit']): string {
  return unit === 'pct' ? '百分比点数输入' : '固定值输入'
}
function sourceTitle(source: MultiplierSource): string {
  const details = source.details.length ? `；${source.details.join('、')}` : ''
  return `${source.provider} · ${source.content}${details}`
}
function pointTitle(curve: MultiplierCurve, point: MultiplierCurvePoint): string {
  const source = multiplierSourceById(model.value, point.sourceId)
  return `${source ? sourceTitle(source) : point.sourceId}；本段 ${formatValue(curve, point.amount, true)}；累计 ${formatValue(curve, point.cumulative)}`
}
function segmentTitle(curve: MultiplierCurve, segment: MultiplierCurveSegment): string {
  return `${pointTitle(curve, segment.to)}；连接上一真实来源 ${formatValue(curve, segment.from.cumulative)}`
}
function segmentStyle(segment: MultiplierCurveSegment & { highlighted: boolean }) {
  return {
    stroke: colorForSource(segment.sourceId),
    strokeWidth: segment.highlighted ? 3.2 : 1.8,
    opacity: props.selectedSourceId && !segment.highlighted ? 0.2 : 0.92,
  }
}
function pointStyle(point: MultiplierCurvePoint & { highlighted: boolean }) {
  return {
    fill: colorForSource(point.sourceId),
    stroke: point.highlighted ? 'var(--app-text-solid)' : 'var(--app-panel)',
    strokeWidth: point.highlighted ? 2 : 1,
    opacity: props.selectedSourceId && !point.highlighted ? 0.25 : 1,
  }
}
function selectSource(sourceId: string): void {
  const source = multiplierSourceById(model.value, sourceId)
  if (source) emit('select-source', source)
}
</script>

<style scoped>
.multiplier-source-explorer { margin: 10px 0 12px; padding: 10px; border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-panel); }
.explorer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.explorer-title { color: var(--app-text-solid); font-size: 13px; font-weight: 600; }
.explorer-subtitle { margin-top: 3px; color: var(--fg-2); font-size: 11px; line-height: 1.6; }
.explorer-clear { flex: none; border: 1px solid var(--app-border); border-radius: 4px; padding: 4px 9px; background: var(--app-inset); color: var(--fg-2); cursor: pointer; font-size: 11px; }
.explorer-clear:hover:not(:disabled) { color: var(--fg-2); border-color: var(--app-primary); }
.explorer-clear:disabled { cursor: default; opacity: .5; }
.phase-tabs { display: flex; gap: 4px; margin: 9px 0 8px; border-bottom: 1px solid var(--app-border); }
.phase-tab { display: inline-flex; align-items: baseline; gap: 7px; border: 0; border-bottom: 2px solid transparent; padding: 5px 10px; background: transparent; color: var(--fg-2); cursor: pointer; font-size: 12px; }
.phase-tab span { color: var(--fg-3); font-size: 10px; }
.phase-tab.active { border-bottom-color: var(--app-primary); color: var(--app-text-solid); }
.phase-scroll { overflow-x: auto; padding-bottom: 4px; }
.phase-wide { display: flex; flex-direction: column; gap: 7px; }
.source-axis-row, .curve-main { display: grid; align-items: stretch; }
.source-axis-label { display: flex; flex-direction: column; justify-content: center; gap: 3px; padding: 4px 8px; color: var(--fg-2); font-size: 11px; }
.source-axis-label small { color: var(--fg-3); font-size: 10px; line-height: 1.4; }
.source-track { position: relative; height: 47px; }
.source-chip { position: absolute; top: 3px; display: flex; flex-direction: column; align-items: flex-start; width: 98px; min-height: 39px; overflow: hidden; border: 1px solid var(--app-border); border-radius: 4px; padding: 3px 5px; background: var(--app-inset); color: var(--fg-2); cursor: pointer; text-align: left; }
.source-chip:hover, .source-chip.active { background: var(--app-panel); color: var(--app-text-solid); box-shadow: 0 0 0 1px var(--app-primary); }
.source-provider, .source-content { display: block; width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.source-provider { font-size: 10px; }
.source-content { margin-top: 2px; color: var(--fg-3); font-size: 9px; }
.curve-card { border: 1px solid var(--app-border); border-radius: 5px; background: var(--app-panel); }
.curve-card.zone-selected { border-color: var(--app-primary); box-shadow: 0 0 0 1px var(--app-primary); }
.curve-meta { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 3px; padding: 7px 8px; border-right: 1px solid var(--app-border); }
.zone-button { display: flex; flex-direction: column; align-items: flex-start; border: 0; padding: 0; background: transparent; color: var(--app-text-solid); cursor: pointer; text-align: left; }
.zone-button:hover .zone-name { color: var(--app-primary); }
.zone-button:focus-visible, .source-chip:focus-visible, .phase-tab:focus-visible, .explorer-clear:focus-visible { outline: 2px solid var(--app-primary); outline-offset: 2px; }
.zone-name { font-size: 12px; font-weight: 600; }
.stat-name { margin-top: 2px; color: var(--fg-2); font-size: 11px; }
.unit-label { color: var(--fg-3); font-size: 10px; }
.curve-total { margin-top: 3px; color: var(--app-primary); font-size: 16px; font-variant-numeric: tabular-nums; }
.curve-total-caption { color: var(--fg-3); font-size: 10px; }
.curve-svg { display: block; overflow: visible; }
.curve-grid { stroke: var(--app-border); stroke-width: 1; stroke-dasharray: 2 4; }
.curve-zero { stroke: var(--fg-3); stroke-width: 1; }
.curve-tick { fill: var(--fg-2); font-size: 9px; }
.curve-foot { display: flex; justify-content: space-between; gap: 10px; padding: 4px 8px; border-top: 1px solid var(--app-border); color: var(--fg-3); font-size: 10px; line-height: 1.4; }
.explorer-empty { padding: 16px 8px; color: var(--fg-2); font-size: 12px; text-align: center; }
@media (max-width: 720px) {
  .multiplier-source-explorer { padding: 7px; }
  .explorer-head { flex-direction: column; }
  .explorer-clear { align-self: flex-end; }
  .curve-foot { flex-direction: column; }
}
</style>
