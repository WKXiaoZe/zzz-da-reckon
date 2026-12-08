<template>
  <n-card size="small" bordered class="axis-factor-card">
    <template #header>二维因素分析 · X × Y × 轴总伤</template>
    <template #header-extra><span class="muted">复用自由对比图表；每格完整重算全部轴</span></template>
    <div class="factor-controls">
      <label class="field"><span>X 因素</span>
        <n-select v-model:value="xId" :options="variableOptions" filterable :disabled="running" />
      </label>
      <label class="field field-wide"><span>X 采样值（逗号分隔）</span>
        <n-input v-model:value="xText" :disabled="running" placeholder="0, 1, 2, 3, 4, 5, 6" @blur="normalizeSamples('x')" @keyup.enter="normalizeSamples('x')" />
      </label>
      <label class="field"><span>Y 因素</span>
        <n-select v-model:value="yId" :options="variableOptions" filterable :disabled="running" />
      </label>
      <label class="field field-wide"><span>Y 采样值（逗号分隔）</span>
        <n-input v-model:value="yText" :disabled="running" placeholder="1, 1.25, 1.5, 1.75, 2" @blur="normalizeSamples('y')" @keyup.enter="normalizeSamples('y')" />
      </label>
      <div class="factor-actions">
        <n-button type="primary" :loading="running" :disabled="axisCount === 0" @click="run">生成二维面</n-button>
        <n-button v-if="running" @click="cancel">取消</n-button>
      </div>
    </div>
    <div class="factor-meta">
      <span>{{ axisCount }} 条轴 · 预计 {{ estimatedEvaluations }} 次整队求值</span>
      <span v-if="running">已完成 {{ progress.done }} / {{ progress.total }} 格</span>
      <span v-else-if="result">{{ result.evaluations }} 次求值 · {{ (result.durationMs / 1000).toFixed(1) }}s</span>
    </div>
    <n-progress v-if="running" type="line" :percentage="progressPercent" :show-indicator="false" />
    <n-alert v-if="error" type="error" closable @close="error = ''">{{ error }}</n-alert>
    <n-empty v-if="!result && !running" description="默认：X = 槽 1 的 0–6 命，Y = Boss 失衡易伤；每条轴一条线，Z = 轴总伤（含修正）" />

    <template v-if="result">
      <n-alert type="info" :show-icon="false" class="factor-summary">{{ result.environmentSummary }}</n-alert>
      <div class="factor-result-tools">
        <n-radio-group v-model:value="view" size="small">
          <n-radio-button value="3d">3D 响应面</n-radio-button>
          <n-radio-button value="grid">Y 切片网格</n-radio-button>
          <n-radio-button value="table">精确数值表</n-radio-button>
        </n-radio-group>
        <n-select v-model:value="selectedSliceId" size="small" :options="sliceOptions" class="slice-select" />
      </div>
      <FreeCompare3DChart
        v-if="view === '3d'"
        :levels="result.levels" :slices="result.slices" :series="chart3dSeries"
        :color-of="colorOf" :format="formatDamage"
        :x-label="result.axisLabel" :slice-label="result.sliceLabel ?? 'Y'" :z-label="result.metricLabel"
        :selected-slice-id="selectedSliceId" @select-slice="selectedSliceId = $event"
      />
      <SliceGridChart
        v-else-if="view === 'grid'"
        :levels="result.levels" :panels="result.slices" :color-of="colorOf" :format="formatDamage"
        :selected-id="selectedSliceId" @select="selectedSliceId = $event"
      />
      <FreeCompareTable
        v-else-if="currentSlice"
        :levels="result.levels" :series="currentSlice.series" :def="damageDef" show-step-gain
      />
    </template>
  </n-card>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { NAlert, NButton, NCard, NEmpty, NInput, NProgress, NRadioButton, NRadioGroup, NSelect } from 'naive-ui'
import FreeCompare3DChart from '@/components/charts/FreeCompare3DChart.vue'
import SliceGridChart from '@/components/charts/SliceGridChart.vue'
import FreeCompareTable from '@/components/FreeCompareTable.vue'
import { colorOf } from '@/composables/charts/agentPresentation'
import { compact } from '@/utils/format'
import { metricDef } from '@/composables/freeCompare/metrics'
import type { FreeCompareResult } from '@/composables/freeCompare/engine'
import type { AxisSequenceCompareInput } from '@/composables/axisSequenceComparison'
import {
  AXIS_FACTOR_VARIABLES, DEFAULT_AXIS_FACTOR_X, DEFAULT_AXIS_FACTOR_Y,
  DEFAULT_AXIS_FACTOR_X_VALUES, DEFAULT_AXIS_FACTOR_Y_VALUES,
  axisFactorVariable, computeAxisFactorAnalysis, normalizeAxisFactorValuesText, parseAxisFactorValues,
} from '@/composables/axisFactorAnalysis'

const props = defineProps<{ baseInput: AxisSequenceCompareInput }>()
const xId = ref(DEFAULT_AXIS_FACTOR_X)
const yId = ref(DEFAULT_AXIS_FACTOR_Y)
const xText = ref(DEFAULT_AXIS_FACTOR_X_VALUES.join(', '))
const yText = ref(DEFAULT_AXIS_FACTOR_Y_VALUES.join(', '))
const running = ref(false)
const error = ref('')
const result = ref<FreeCompareResult | null>(null)
const selectedSliceId = ref('')
const view = ref<'3d' | 'grid' | 'table'>('3d')
const progress = ref({ done: 0, total: 0 })
let controller: AbortController | null = null

const variableOptions = AXIS_FACTOR_VARIABLES.map(variable => ({
  label: `${variable.group}｜${variable.label}`,
  value: variable.id,
}))
const damageDef = metricDef('teamTotalDamage')!
const axisCount = computed(() => (props.baseInput.axes?.length ?? 0) || 2)
const estimatedEvaluations = computed(() => {
  try {
    return parseAxisFactorValues(xText.value).length * parseAxisFactorValues(yText.value).length * axisCount.value
  } catch { return 0 }
})
const progressPercent = computed(() => progress.value.total > 0 ? progress.value.done / progress.value.total * 100 : 0)
const sliceOptions = computed(() => (result.value?.slices ?? []).map(slice => ({ label: slice.label, value: slice.id })))
const currentSlice = computed(() => result.value?.slices.find(slice => slice.id === selectedSliceId.value) ?? result.value?.slices[0] ?? null)
const chart3dSeries = computed(() => {
  const r = result.value
  if (!r) return []
  return (r.slices[0]?.series ?? []).map(series => ({
    id: series.id,
    label: series.label,
    values: r.slices.map(slice => slice.series.find(candidate => candidate.id === series.id)?.values ?? []),
  }))
})
const formatDamage = (value: number) => compact(value)

function defaultSamples(id: string): number[] {
  if (id.startsWith('axisCinema:')) return [...DEFAULT_AXIS_FACTOR_X_VALUES]
  if (id === DEFAULT_AXIS_FACTOR_Y) return [...DEFAULT_AXIS_FACTOR_Y_VALUES]
  const [min, max] = axisFactorVariable(id).defaultRange
  return Array.from({ length: 5 }, (_, index) => Number((min + (max - min) * index / 4).toFixed(4)))
}
function normalizeSamples(dimension: 'x' | 'y'): void {
  const id = dimension === 'x' ? xId.value : yId.value
  const target = dimension === 'x' ? xText : yText
  try {
    target.value = normalizeAxisFactorValuesText(target.value, id.startsWith('axisCinema:'))
    error.value = ''
  } catch (cause) {
    error.value = String((cause as Error)?.message ?? cause)
  }
}
watch(xId, id => { xText.value = defaultSamples(id).join(', '); result.value = null })
watch(yId, id => { yText.value = defaultSamples(id).join(', '); result.value = null })
watch(() => props.baseInput, () => { result.value = null; error.value = '' })
watch(result, value => {
  if (value) selectedSliceId.value = value.slices[0]?.id ?? ''
})

async function run(): Promise<void> {
  if (running.value) return
  running.value = true
  error.value = ''
  result.value = null
  controller = new AbortController()
  progress.value = { done: 0, total: 0 }
  try {
    const xVariable = axisFactorVariable(xId.value)
    const yVariable = axisFactorVariable(yId.value)
    const xValues = parseAxisFactorValues(xText.value, xVariable.id.startsWith('axisCinema:'))
    const yValues = parseAxisFactorValues(yText.value, yVariable.id.startsWith('axisCinema:'))
    xText.value = xValues.join(', ')
    yText.value = yValues.join(', ')
    result.value = await computeAxisFactorAnalysis(props.baseInput, {
      xId: xId.value, xValues, yId: yId.value, yValues,
      signal: controller.signal,
      onProgress: (done, total) => { progress.value = { done, total } },
    })
  } catch (cause) {
    if ((cause as Error)?.name !== 'AbortError') error.value = String((cause as Error)?.message ?? cause)
  } finally {
    running.value = false
    controller = null
  }
}
function cancel(): void { controller?.abort() }
onBeforeUnmount(() => controller?.abort())
</script>

<style scoped>
.axis-factor-card { background: var(--app-panel); }
.factor-controls { display: grid; grid-template-columns: minmax(170px, 0.8fr) minmax(230px, 1.2fr) minmax(170px, 0.8fr) minmax(230px, 1.2fr) auto; gap: 10px; align-items: end; }
.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--app-text-dim); }
.factor-actions { display: flex; gap: 6px; }
.factor-meta { display: flex; gap: 16px; margin: 8px 0; font-size: 12px; color: var(--app-text-dim); }
.factor-summary { margin: 10px 0; }
.factor-result-tools { display: flex; justify-content: space-between; gap: 10px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; }
.slice-select { width: min(320px, 100%); }
.muted { color: var(--app-text-dim); font-size: 12px; }
@media (max-width: 1100px) { .factor-controls { grid-template-columns: 1fr 1fr; } .factor-actions { grid-column: 1 / -1; } }
@media (max-width: 640px) { .factor-controls { grid-template-columns: 1fr; } }
</style>
