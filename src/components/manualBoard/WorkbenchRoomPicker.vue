<template>
  <div class="wb-room-picker">
    <div class="wb-room-grid">
      <label>
        <span>Boss</span>
        <n-select
          size="small"
          :value="bossId"
          :options="bossOptions"
          :disabled="disabled || !file"
          @update:value="selectBoss"
        />
      </label>
      <label>
        <span>phase / 关卡</span>
        <n-select
          size="small"
          :value="phaseKey"
          :options="phaseOptions"
          :disabled="disabled || !selectedBoss"
          placeholder="先选 Boss"
          @update:value="selectPhase"
        />
      </label>
      <label>
        <span>layer / 关卡固有</span>
        <n-select
          size="small"
          :value="layerValue"
          :options="layerOptions"
          :disabled="disabled || !selectedBoss"
          @update:value="selectLayer"
        />
      </label>
      <label v-if="modelValue.layerSource === 'other'">
        <span>layer 来源房间</span>
        <n-select
          size="small"
          filterable
          :value="layerBossKey"
          :options="roomOptions"
          :disabled="disabled"
          placeholder="选择 Boss / phase"
          @update:value="selectLayerBoss"
        />
      </label>
      <label>
        <span>period / 当期牌</span>
        <n-select
          size="small"
          :value="periodValue"
          :options="periodOptions"
          :disabled="disabled || !selectedBoss"
          @update:value="selectPeriod"
        />
      </label>
    </div>
    <div v-if="!file" class="wb-room-note">Boss 目录尚未加载；运行前会显式加载，失败会显示错误。</div>
    <div v-if="selectedPeriod?.rawDesc" class="wb-room-note">
      <b>当期原文：</b>{{ selectedPeriod.rawDesc }}
    </div>
    <div v-if="declaredNotes.length > 0" class="wb-room-declared" data-testid="workbench-room-declared">
      <b>declaredOnly · 仅声明 / 未机读，不参与求值</b>
      <div v-for="note in declaredNotes" :key="note">{{ note }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { NSelect } from 'naive-ui'
import type { BossPresetFile } from '@/types/bossPreset'
import type { BossRoomRef, RoomLayerSource, WorkbenchRoomSelection } from '@/composables/bossRoom'

const props = withDefaults(defineProps<{
  modelValue: WorkbenchRoomSelection
  file: BossPresetFile | null
  disabled?: boolean
}>(), { disabled: false })
const emit = defineEmits<{ 'update:modelValue': [value: WorkbenchRoomSelection] }>()

const DUMMY = 'dummy'
const NONE = 'none'
const bosses = computed(() => props.file?.bosses ?? [])
const selectedBoss = computed(() => bosses.value.find(boss => boss.id === props.modelValue.boss?.presetId) ?? null)
const selectedPhase = computed(() => selectedBoss.value?.phases.find(phase =>
  phase.phaseId === props.modelValue.boss?.phaseId && phase.zoneKey === props.modelValue.boss.zoneKey,
) ?? null)
const bossId = computed(() => selectedBoss.value?.id ?? DUMMY)
const bossOptions = computed(() => [
  { value: DUMMY, label: '训练木桩（无 layer / period）' },
  ...bosses.value.map(boss => ({ value: boss.id, label: boss.name })),
])
function keyOfRef(ref: BossRoomRef): string { return [ref.presetId, ref.phaseId, ref.zoneKey].join('|') }
function keyOf(presetId: string, phase: { phaseId: string, zoneKey: string }): string {
  return keyOfRef({ presetId, phaseId: phase.phaseId, zoneKey: phase.zoneKey })
}
const phaseKey = computed(() => props.modelValue.boss ? keyOfRef(props.modelValue.boss) : '')
const phaseOptions = computed(() => (selectedBoss.value?.phases ?? []).map(phase => ({
  value: keyOf(selectedBoss.value!.id, phase),
  label: `${phase.label || phase.phaseId} · ${phase.stageName || phase.zoneKey}`,
})))
const roomOptions = computed(() => bosses.value.flatMap(boss => boss.phases.map(phase => ({
  value: keyOf(boss.id, phase),
  label: `${boss.name} · ${phase.label || phase.phaseId} · ${phase.stageName || phase.zoneKey}`,
}))))
const layerValue = computed(() => props.modelValue.layerSource ?? NONE)
const layerOptions = [
  { value: 'same', label: '同房间已机读 layer' },
  { value: 'other', label: '另一房间的 layer' },
  { value: NONE, label: '不应用 layer' },
]
const layerBossKey = computed(() => props.modelValue.layerBoss ? keyOfRef(props.modelValue.layerBoss) : '')
const phaseView = computed(() => props.file?.phaseViews?.find(view => view.phaseId === selectedPhase.value?.phaseId) ?? null)
const selectedPeriod = computed(() => props.modelValue.periodCardIndex === null
  ? null
  : phaseView.value?.buffs[props.modelValue.periodCardIndex] ?? null)
const periodValue = computed(() => props.modelValue.periodCardIndex === null ? NONE : String(props.modelValue.periodCardIndex))
const periodOptions = computed(() => [
  { value: NONE, label: '不使用当期牌' },
  ...(phaseView.value?.buffs ?? []).map((card, index) => ({
    value: String(index),
    label: `${index + 1}. ${card.title}${card.effects.length === 0 ? '（仅声明）' : ''}`,
  })),
])
function patch(value: Partial<WorkbenchRoomSelection>): void {
  emit('update:modelValue', { ...props.modelValue, ...value })
}
function emptyRoom(): WorkbenchRoomSelection {
  return { boss: null, layerSource: null, layerBoss: null, periodCardIndex: null }
}
function selectBoss(value: string): void {
  if (value === DUMMY) { emit('update:modelValue', emptyRoom()); return }
  const boss = bosses.value.find(item => item.id === value)
  const phase = boss?.phases[0]
  if (!boss || !phase) return
  patch({
    boss: { presetId: boss.id, phaseId: phase.phaseId, zoneKey: phase.zoneKey },
    layerSource: props.modelValue.layerSource ?? 'same',
    periodCardIndex: null,
  })
}
function refByKey(key: string): BossRoomRef | null {
  for (const boss of bosses.value) {
    const phase = boss.phases.find(item => keyOf(boss.id, item) === key)
    if (phase) return { presetId: boss.id, phaseId: phase.phaseId, zoneKey: phase.zoneKey }
  }
  return null
}
function selectPhase(value: string): void {
  const boss = refByKey(value)
  if (boss) patch({ boss, periodCardIndex: null })
}
function selectLayer(value: string): void {
  const layerSource = value === NONE ? null : value as RoomLayerSource
  patch({ layerSource, layerBoss: layerSource === 'other' ? props.modelValue.layerBoss : null })
}
function selectLayerBoss(value: string): void {
  const layerBoss = refByKey(value)
  if (layerBoss) patch({ layerBoss })
}
function selectPeriod(value: string): void {
  patch({ periodCardIndex: value === NONE ? null : Number(value) })
}
const declaredNotes = computed(() => {
  const notes: string[] = []
  const layerRef = props.modelValue.layerSource === 'other' ? props.modelValue.layerBoss : props.modelValue.boss
  const layerBoss = props.modelValue.layerSource === null ? null : bosses.value.find(boss => boss.id === layerRef?.presetId)
  const layerPhase = layerBoss?.phases.find(phase => phase.phaseId === layerRef?.phaseId && phase.zoneKey === layerRef.zoneKey)
  for (const card of layerPhase?.layerBuffs ?? []) {
    if (card.effects.length === 0 && card.rawDesc?.trim()) notes.push(`layer：${card.rawDesc.trim()}`)
    for (const row of card.unparsed) if (row.trim()) notes.push(`layer 未解析：${row.trim()}`)
  }
  const card = selectedPeriod.value
  if (card?.effects.length === 0 && card.rawDesc?.trim()) notes.push(`period：${card.rawDesc.trim()}`)
  for (const row of card?.unparsed ?? []) if (row.trim()) notes.push(`period 未解析：${row.trim()}`)
  return [...new Set(notes)]
})
</script>

<style scoped>
.wb-room-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
.wb-room-grid label { display: grid; gap: 4px; min-width: 0; color: var(--fg-2); font-size: 11px; }
.wb-room-note { margin-top: 7px; color: var(--fg-3); font-size: 11px; line-height: 1.6; overflow-wrap: anywhere; }
.wb-room-declared { margin-top: 7px; padding: 7px 9px; border: 1px solid var(--c-warning); border-radius: var(--radius-sm); color: var(--c-warning-strong); background: var(--c-warning-soft); font-size: 11px; line-height: 1.6; overflow-wrap: anywhere; }
</style>
