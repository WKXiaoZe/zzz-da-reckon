<template>
  <section class="axis-entry-state" aria-label="进轴初始状态">
    <div class="entry-state-heading">
      <span class="entry-state-title">进轴初始状态</span>
      <n-select :value="entryAnomaly ?? 0" size="small" class="entry-anomaly-select" :options="anomalyOptions"
        :disabled="disabled" @update:value="v => emit('update:anomaly', Number(v ?? 0))" />
      <span class="entry-state-caption">异常积蓄</span>
    </div>
    <div class="entry-bar-grid">
      <div v-for="item in damageElements" :key="item.element" class="entry-bar-cell">
        <span class="entry-element">{{ item.label }}</span>
        <n-slider :value="entryBars?.[item.element] ?? 0" :min="0" :max="100" :step="1" :disabled="disabled"
          @update:value="v => setBar(item.element, v)" />
        <n-input-number :value="entryBars?.[item.element] ?? 0" size="small" :min="0" :max="100" :step="10"
          suffix="%" :show-button="false" :disabled="disabled" @update:value="v => setBar(item.element, v)" />
      </div>
    </div>
    <div v-if="showGash" class="entry-gash-row">
      <span class="entry-state-title">残痕</span>
      <n-slider :value="entryGash ?? 0" :min="0" :max="gashMaxPoints" :step="gashPerLayer" :disabled="disabled"
        @update:value="v => emit('update:gash', Number(v))" />
      <n-input-number :value="entryGash ?? 0" size="small" :min="0" :max="gashMaxPoints" :step="gashPerLayer"
        suffix="点" :show-button="false" :disabled="disabled" @update:value="v => emit('update:gash', Number(v ?? 0))" />
      <div class="gash-layer-group" aria-label="起手残痕层数">
        <n-button v-for="layer in gashLayers" :key="layer" size="tiny" quaternary
          :type="currentGashLayers === layer ? 'warning' : 'default'" :disabled="disabled"
          @click="emit('update:gash', layer * gashPerLayer)">{{ layer }} 层</n-button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { NButton, NInputNumber, NSelect, NSlider } from 'naive-ui'
import { BOSS_ENTRY_ANOMALY_OPTIONS } from '@/data/bossEntryAnomalyOptions'
import { damageElementLabel } from '@/utils/agentLabelMaps'

const props = withDefaults(defineProps<{
  entryAnomaly?: number
  entryBars?: Readonly<Record<string, number>>
  entryGash?: number
  showGash?: boolean
  gashPerLayer?: number
  gashMaxPoints?: number
  disabled?: boolean
}>(), {
  entryAnomaly: 0,
  entryGash: 0,
  showGash: false,
  gashPerLayer: 1,
  gashMaxPoints: 1,
  disabled: false,
})

const emit = defineEmits<{
  'update:anomaly': [value: number]
  'update:bars': [value: Record<string, number>]
  'update:gash': [value: number]
}>()

// 单源只含六种可积蓄的真实伤害元素；流明没有属性异常条，不提供伪输入。
const damageElements = BOSS_ENTRY_ANOMALY_OPTIONS
  .filter(option => option.value > 0)
  .map(option => ({ element: option.element, label: damageElementLabel(option.element) }))
const anomalyOptions = [
  { label: '异常：无', value: 0 },
  ...damageElements.map((item, index) => ({ label: '异常：' + item.label, value: index + 1 })),
]
const gashLayers = computed(() => Array.from(
  { length: Math.max(0, Math.floor(props.gashMaxPoints / props.gashPerLayer)) },
  (_, index) => index + 1,
))
const currentGashLayers = computed(() => Math.floor((props.entryGash ?? 0) / props.gashPerLayer))

function setBar(element: string, value: number | null) {
  const next = { ...(props.entryBars ?? {}) }
  const normalized = Math.round(Number(value ?? 0))
  if (!(normalized > 0)) delete next[element]
  else next[element] = Math.min(100, normalized)
  emit('update:bars', next)
}
</script>

<style scoped>
.axis-entry-state { display: grid; gap: 8px; margin: 8px 0; padding: 9px 10px; border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-panel); }
.entry-state-heading, .entry-gash-row { display: flex; align-items: center; gap: 8px; }
.entry-state-title { flex: 0 0 auto; font-size: 12px; color: var(--fg-2); font-weight: 600; }
.entry-state-caption { font-size: 11px; color: var(--fg-3); }
.entry-anomaly-select { width: 128px; }
.entry-bar-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px 16px; }
.entry-bar-cell { display: grid; grid-template-columns: 34px minmax(60px, 1fr) 68px; align-items: center; gap: 7px; min-width: 0; }
.entry-element { font-size: 12px; color: var(--fg-2); }
.entry-bar-cell :deep(.n-input) { width: 68px; }
.entry-gash-row :deep(.n-slider) { flex: 1 1 auto; min-width: 80px; }
.entry-gash-row :deep(.n-input) { width: 82px; }
.gash-layer-group { display: flex; gap: 2px; }
@media (max-width: 900px) { .entry-bar-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) {
  .entry-bar-grid { grid-template-columns: 1fr; }
  .entry-gash-row { flex-wrap: wrap; }
  .entry-gash-row :deep(.n-slider) { flex-basis: 45%; }
}
</style>
