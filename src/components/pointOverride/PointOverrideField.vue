<template>
  <section class="po-field-row" :class="{ modified: field.modified }" :data-field-key="field.key">
    <div class="po-field-head">
      <div class="po-field-name">
        <span>{{ field.label }}</span>
        <small v-if="field.control.description">{{ field.control.description }}</small>
      </div>
      <span class="po-field-state" :class="{ changed: field.modified }">{{ field.modified ? '已修改' : '原值' }}</span>
    </div>

    <div class="po-field-values">
      <span>原值 <b>{{ originalText }}</b></span>
      <span>当前 <b>{{ currentText }}</b></span>
      <span v-if="field.control.unit && field.controlKind !== 'json'" class="po-field-unit">单位 {{ field.control.unit }}</span>
    </div>

    <div class="po-field-editor">
      <PointJsonValue
        v-if="field.controlKind === 'json'"
        :value="field.value"
        :name="field.label"
        :path="field.key"
        :options="field.options"
        :item-template="itemTemplate"
        @update:value="value => emit('update:value', value)"
      />
      <label v-else-if="field.controlKind === 'switch'" class="po-switch-control">
        <input
          type="checkbox" role="switch" :checked="Boolean(field.value)" :aria-label="field.label"
          :data-testid="`input-${field.control.knobId}`" @change="emitBoolean"
        />
        <span>{{ Boolean(field.value) ? '开启' : '关闭' }}</span>
      </label>
      <select
        v-else-if="field.controlKind === 'select'"
        :value="String(field.value ?? '')" :aria-label="field.label" :data-testid="`input-${field.control.knobId}`"
        @change="emitSelect"
      >
        <option value="" disabled>请选择</option>
        <option v-if="hasMissingOption" :value="String(field.value)">{{ field.value }}（当前）</option>
        <option v-for="option in field.options" :key="String(option.value)" :value="String(option.value)">{{ option.label }}</option>
      </select>
      <input
        v-else-if="field.controlKind === 'text'"
        type="text" :value="String(field.value ?? '')" :aria-label="field.label"
        :data-testid="`input-${field.control.knobId}`" @input="event => emit('update:value', textOf(event))"
      />
      <div v-else-if="field.controlKind === 'slider'" class="po-slider-control">
        <input
          type="range" :min="inputMin" :max="inputMax" :step="inputStep" :value="numericValue"
          :aria-label="field.label" :data-testid="`input-${field.control.knobId}`" @input="emitNumber"
        />
        <input
          type="number" :min="inputMin" :max="inputMax" :step="inputStep" :value="numericValue"
          :aria-label="`${field.label}数值`" @input="emitNumber"
        />
      </div>
      <input
        v-else
        type="number" :min="field.min" :max="field.max" :step="field.step ?? (field.control.kind === 'int' ? 1 : 0.01)"
        :value="numericValue" :aria-label="field.label" :data-testid="`input-${field.control.knobId}`" @input="emitNumber"
      />

      <button
        v-if="field.controlKind !== 'json' || field.modified"
        type="button" class="po-reset" :disabled="!field.modified" :aria-label="`恢复 ${field.label}`"
        :data-testid="`reset-${field.control.knobId}`" @click="emit('reset')"
      >恢复原值</button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import PointJsonValue from './PointJsonValue.vue'
import { fieldValueText, type EditorField } from './editorModel'

const props = defineProps<{ field: EditorField }>()
const emit = defineEmits<{ (e: 'update:value', value: unknown): void; (e: 'reset'): void }>()

function displayText(value: unknown): string {
  if (props.field.controlKind === 'switch') {
    if (value === null || value === undefined || value === '') return '未采集'
    return Boolean(value) ? '开' : '关'
  }
  return fieldValueText(value, props.field.control.unit, props.field.percentScale)
}
const originalText = computed(() => displayText(props.field.originalValue))
const currentText = computed(() => displayText(props.field.value))
const numericValue = computed(() => typeof props.field.value === 'number' ? props.field.value * props.field.percentScale : '')
const inputMin = computed(() => props.field.min === undefined ? undefined : props.field.min * props.field.percentScale)
const inputMax = computed(() => props.field.max === undefined ? undefined : props.field.max * props.field.percentScale)
const inputStep = computed(() => (props.field.step ?? 0.01) * props.field.percentScale)
const hasMissingOption = computed(() => props.field.value !== null && props.field.value !== undefined && props.field.value !== ''
  && !props.field.options.some(option => option.value === props.field.value))
const itemTemplate = computed(() => {
  const described = (props.field.control as typeof props.field.control & { itemTemplate?: unknown }).itemTemplate
  if (described !== undefined) return described
  if (props.field.control.path === 'globalBuffs') {
    return { id: 'point-buff', name: '新 Buff', stat: 'atkPct', value: 0, enabled: true, targetSkillType: 'all' }
  }
  return undefined
})
function textOf(event: Event): string { return (event.target as HTMLInputElement).value }
function emitNumber(event: Event) {
  const raw = (event.target as HTMLInputElement).value
  emit('update:value', raw === '' ? null : Number(raw))
}
function emitBoolean(event: Event) { emit('update:value', (event.target as HTMLInputElement).checked) }
function emitSelect(event: Event) {
  const raw = (event.target as HTMLSelectElement).value
  const option = props.field.options.find(item => String(item.value) === raw)
  if (option) emit('update:value', option.value)
}
</script>

<style scoped>
.po-field-row { border-bottom: 1px solid var(--app-border); padding: 12px 0; min-width: 0; }
.po-field-row.modified { border-bottom-color: var(--c-warning); }
.po-field-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.po-field-name { color: var(--app-text); font-size: 13px; font-weight: 600; min-width: 0; }
.po-field-name small { display: block; color: var(--fg-3); font-weight: 400; margin-top: 3px; line-height: 1.5; }
.po-field-state { flex: 0 0 auto; border-radius: 4px; color: var(--fg-3); background: var(--app-inset); padding: 2px 6px; font-size: 11px; }
.po-field-state.changed { color: var(--c-warning-strong); background: var(--c-warning-soft); }
.po-field-values { display: flex; flex-wrap: wrap; gap: 4px 14px; color: var(--fg-3); font-size: 11px; margin: 5px 0 8px; }
.po-field-values b { color: var(--fg-2); font-weight: 500; }
.po-field-unit { color: var(--fg-3); }
.po-field-editor { display: flex; align-items: center; gap: 8px; min-width: 0; }
.po-field-editor > input, .po-field-editor > select { width: min(260px, 100%); min-width: 0; }
.po-slider-control { display: grid; grid-template-columns: minmax(100px, 1fr) 90px; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.po-switch-control { display: inline-flex; gap: 8px; align-items: center; color: var(--app-text); }
.po-reset { margin-left: auto; flex: 0 0 auto; border: 0; background: transparent; color: var(--link-color); cursor: pointer; padding: 5px; }
.po-reset:disabled { color: var(--fg-disabled); cursor: default; }
@media (max-width: 520px) {
  .po-field-editor { flex-wrap: wrap; }
  .po-field-editor > input, .po-field-editor > select { width: 100%; }
  .po-slider-control { flex-basis: 100%; grid-template-columns: minmax(0, 1fr) 80px; }
  .po-reset { margin-left: 0; }
}
</style>
