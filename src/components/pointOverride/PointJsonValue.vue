<template>
  <div class="po-json" :data-json-path="path">
    <template v-if="isArray">
      <div class="po-json-toolbar">
        <span>{{ name }} · {{ items.length }} 行</span>
        <button type="button" class="po-small-button" :disabled="!canAdd" data-testid="json-add" @click="addRow">添加一行</button>
      </div>
      <div v-if="items.length === 0" class="po-json-empty">空数组。{{ canAdd ? '点击「添加一行」建立结构。' : '暂无可用的行模板。' }}</div>
      <details v-for="(item, index) in items" :key="index" class="po-json-node" :open="depth < 1">
        <summary>
          <span>第 {{ index + 1 }} 行</span>
          <button type="button" class="po-small-button danger" :aria-label="`删除第 ${index + 1} 行`" @click.prevent="removeRow(index)">删除</button>
        </summary>
        <PointJsonValue :value="item" :name="`第 ${index + 1} 行`" :path="`${path}.${index}`" :options="options" :depth="depth + 1" :item-template="itemTemplate" @update:value="value => updateRow(index, value)" />
      </details>
    </template>

    <details v-else-if="isObject" class="po-json-node" :open="depth < 2">
      <summary>{{ name }} · {{ entries.length }} 个字段</summary>
      <div class="po-json-object">
        <div v-for="[key, child] in entries" :key="key" class="po-json-property">
          <PointJsonValue :value="child" :name="keyLabel(key)" :path="`${path}.${key}`" :options="options" :depth="depth + 1" :item-template="itemTemplate" @update:value="value => updateKey(key, value)" />
        </div>
      </div>
    </details>

    <label v-else class="po-json-scalar">
      <span>{{ name }}</span>
      <input v-if="typeof value === 'boolean'" type="checkbox" :checked="value" :data-json-path="path" @change="emitBoolean" />
      <input v-else-if="typeof value === 'number'" type="number" :value="value" :data-json-path="path" @input="emitNumber" />
      <select v-else-if="name === '属性' && options.length > 0" :value="String(value ?? '')" :data-json-path="path" @change="emitSelect">
        <option v-for="option in options" :key="String(option.value)" :value="String(option.value)">{{ option.label }}</option>
      </select>
      <input v-else type="text" :value="String(value ?? '')" :data-json-path="path" @input="emitText" />
    </label>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { cloneStructured, type PointOverrideOption } from './editorModel'

const props = withDefaults(defineProps<{
  value: unknown
  name: string
  path?: string
  options?: PointOverrideOption[]
  depth?: number
  itemTemplate?: unknown
}>(), { path: '', options: () => [], depth: 0 })

const emit = defineEmits<{ (e: 'update:value', value: unknown): void }>()
const isArray = computed(() => Array.isArray(props.value))
const isObject = computed(() => props.value !== null && typeof props.value === 'object' && !Array.isArray(props.value))
const items = computed<unknown[]>(() => isArray.value ? props.value as unknown[] : [])
const entries = computed(() => isObject.value ? Object.entries(props.value as Record<string, unknown>) : [])
const canAdd = computed(() => items.value.length > 0 || props.itemTemplate !== undefined)

const KEY_LABELS: Record<string, string> = {
  id: '标识', name: '名称', stat: '属性', value: '数值', enabled: '启用',
  targetSkillType: '目标招式', startTime: '开始时间', duration: '时长', count: '次数',
  actions: '动作', slot: '槽位', moveId: '招式', label: '标签',
}
function keyLabel(key: string): string { return KEY_LABELS[key] ?? key }

function updateRow(index: number, value: unknown) {
  const next = cloneStructured(items.value)
  next[index] = value
  emit('update:value', next)
}
function removeRow(index: number) {
  const next = cloneStructured(items.value)
  next.splice(index, 1)
  emit('update:value', next)
}
function addRow() {
  if (!canAdd.value) return
  const next = cloneStructured(items.value)
  const item = cloneStructured(items.value.length > 0 ? items.value[items.value.length - 1] : props.itemTemplate)
  if (item && typeof item === 'object' && !Array.isArray(item) && 'id' in item) {
    (item as Record<string, unknown>).id = `point-${Date.now()}`
  }
  next.push(item)
  emit('update:value', next)
}
function updateKey(key: string, value: unknown) {
  const next = cloneStructured(props.value as Record<string, unknown>)
  next[key] = value
  emit('update:value', next)
}
function emitNumber(event: Event) {
  const raw = (event.target as HTMLInputElement).value
  if (raw === '') return
  const value = Number(raw)
  if (Number.isFinite(value)) emit('update:value', value)
}
function emitBoolean(event: Event) { emit('update:value', (event.target as HTMLInputElement).checked) }
function emitText(event: Event) { emit('update:value', (event.target as HTMLInputElement).value) }
function emitSelect(event: Event) {
  const raw = (event.target as HTMLSelectElement).value
  emit('update:value', props.options.find(option => String(option.value) === raw)?.value ?? raw)
}
</script>

<style scoped>
.po-json { min-width: 0; width: 100%; }
.po-json-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.po-json-node { border: 1px solid var(--app-border); border-radius: 6px; padding: 6px 8px; margin-top: 6px; min-width: 0; }
.po-json-node > summary { cursor: pointer; color: var(--fg-2); display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.po-json-object { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 10px; margin-top: 8px; }
.po-json-property { min-width: 0; }
.po-json-scalar { display: flex; align-items: center; gap: 6px; min-width: 0; }
.po-json-scalar > span { color: var(--fg-2); font-size: 11px; flex: 0 0 auto; }
.po-json-scalar input[type="text"], .po-json-scalar input[type="number"], .po-json-scalar select { min-width: 0; width: 100%; }
.po-json-empty { color: var(--fg-3); padding: 6px 0; }
.po-small-button { border: 1px solid var(--app-border); border-radius: 4px; background: var(--app-inset); color: var(--app-text); padding: 3px 8px; cursor: pointer; }
.po-small-button.danger { color: var(--c-danger-strong); }
.po-small-button:disabled { opacity: .5; cursor: not-allowed; }
@media (max-width: 520px) { .po-json-object { grid-template-columns: minmax(0, 1fr); } }
</style>
