<template>
  <div class="point-override-root">
    <button v-if="!open" ref="launcherRef" type="button" class="po-launcher" @click="openDrawer">
      <span>{{ title }}</span><b>{{ overrides.length > 0 ? `已修改 ${overrides.length} 项` : '未修改' }}</b>
    </button>

    <div v-else class="po-layer">
      <button type="button" class="po-backdrop" aria-label="关闭点覆盖编辑器" @click="closeDrawer" />
      <aside class="point-override-drawer" role="dialog" aria-modal="true" :aria-label="title" @keydown.esc="closeDrawer">
        <header class="po-header">
          <div class="po-head">
            <span class="po-title">{{ title }}</span>
            <span class="po-mod-tag" :class="{ active: overrides.length > 0 }">{{ overrides.length > 0 ? `已修改 ${overrides.length} 项` : '未修改' }}</span>
            <span class="po-sub">{{ subtitle }}</span>
          </div>
          <button type="button" class="po-close" aria-label="关闭" @click="closeDrawer">×</button>
        </header>

        <div class="po-note">改动只作用于<b>这一个计算点</b>，不改当前全局现场。修改后点击「<b>重算这一点</b>」更新读数；改动清单随图展示。</div>

        <div class="po-toolbar">
          <label class="po-search"><span>搜索参数</span><input ref="searchRef" :value="query" type="search" placeholder="搜索名称、分组或参数" @input="onSearchInput" /></label>
          <label class="po-modified-only"><input :checked="onlyModified" type="checkbox" @change="onOnlyModifiedInput" />只看已修改</label>
        </div>

        <div class="po-region-tabs" role="tablist" aria-label="参数范围">
          <button type="button" role="tab" :aria-selected="region === 'outer'" :class="{ active: region === 'outer' }" @click="region = 'outer'">局外 <small>队伍 / 配装 / 敌人 / Buff</small></button>
          <button type="button" role="tab" :aria-selected="region === 'inner'" :class="{ active: region === 'inner' }" @click="region = 'inner'">局内 <small>机制 / 覆盖率 / 异常 / 轴</small></button>
        </div>

        <div v-if="region === 'outer' && slots.length > 0" class="po-slot-tabs" role="group" aria-label="角色槽位">
          <span>角色槽位</span>
          <button v-for="row in slots" :key="row.slot" type="button" :class="{ active: activeSlot === row.slot }" @click="activeSlot = row.slot">{{ row.slot + 1 }} · {{ row.name }}</button>
        </div>

        <div class="po-drawer-body">
          <div v-if="visibleGroups.length === 0" class="po-empty">没有匹配的参数。可切换局外/局内、角色槽位，或清除搜索与「只看已修改」。</div>
          <section v-for="group in visibleGroups" :key="group.id" class="po-group">
            <h3>{{ group.label }} <small>{{ group.fields.length }} 项</small></h3>
            <PointOverrideField v-for="field in group.fields" :key="field.key" :field="field" @update:value="value => updateField(field, value)" @reset="resetField(field)" />
          </section>

          <section class="po-group po-change-list">
            <h3>改动清单 <small>这张图做过的修改，随图展示；全部清空 = 全部撤销</small></h3>
            <div v-if="overrides.length === 0" class="po-empty">还没有改动。任意输入都会记入这里，可逐条撤销。</div>
            <div v-else class="po-chips">
              <span v-for="override in overrides" :key="override.id" class="po-chip">
                <span>{{ describeOverride(override) }}</span>
                <button type="button" :aria-label="`撤销 ${override.label}`" @click="emit('update:overrides', removeOverride(overrides, override.id))">×</button>
              </span>
            </div>
          </section>
        </div>

        <footer class="po-footer">
          <div class="po-result-line">
            <span class="po-footer-count">修改 <b>{{ overrides.length }}</b> 项</span>
            <template v-if="result">
              <span class="po-damage-value">{{ fmt(result.damage, 0) }}</span><span class="po-damage-label">总伤害</span>
              <span class="po-delta" :class="result.deltaDamage >= 0 ? 'up' : 'down'">{{ result.deltaDamage >= 0 ? '+' : '' }}{{ fmt(result.deltaDamage, 0) }}<template v-if="result.deltaPct != null">（{{ result.deltaPct >= 0 ? '+' : '' }}{{ fmt(result.deltaPct * 100, 2) }}%）</template></span>
            </template>
            <span v-else class="po-cost">尚未重算</span>
            <span v-if="loading" class="po-loading" role="status">重算中…</span>
          </div>
          <div v-if="error" class="po-error" role="alert">重算失败：{{ error }}</div>
          <div v-if="disabledReason" class="po-disabled">{{ disabledReason }}</div>

          <div v-if="result" class="po-checks">
            <div v-for="check in result.checks" :key="check.id" class="po-check" :class="check.changed ? 'changed' : 'same'">
              <span class="po-check-label">{{ check.label }}</span><span class="po-check-value">{{ check.before }} → {{ check.after }}</span>
              <span v-if="check.detail" class="po-check-detail">{{ check.detail }}</span>
            </div>
            <div v-if="changedChecks.length > 0" class="po-warn">⚠ 这次改动动了同场对比的前提：{{ changedChecks.map(check => check.label).join('、') }}。图表已按「非同等条件」标注。</div>
          </div>
          <div v-else-if="!disabledReason && !error" class="po-empty">修改只写入覆盖清单；点「重算这一点」后才重新求值。无改动时重算可核对原读数。</div>

          <div class="po-actions">
            <button type="button" class="po-button subtle" :disabled="overrides.length === 0" @click="emit('update:overrides', clearOverrides())">全部清空（全部撤销）</button>
            <button v-if="result" type="button" class="po-button subtle" @click="emit('apply-to-team')">写回当前队伍</button>
            <span v-if="result?.ms != null" class="po-cost">{{ fmt(result.ms, 0) }} ms</span>
            <button type="button" class="po-button primary" data-testid="recompute" :disabled="!canRecompute" @click="emit('recompute')">{{ loading ? '重算中…' : '重算这一点' }}</button>
          </div>
        </footer>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 点覆盖编辑器：白名单 controls → 搜索/分组字段 → update:overrides；重算只由显式按钮触发。
 * controls 的 baselineValue 来自该点冻结 PointScene；legacy props 仅作兼容，不读当前全局 config。
 */
import { computed, nextTick, ref, watch } from 'vue'
import { fmt } from '@/utils/format'
import { clearOverrides, describeOverride, removeOverride } from '@/composables/pointOverride'
import type { PointOverride, PointRecomputeResult } from '@/types/pointOverride'
import PointOverrideField from './pointOverride/PointOverrideField.vue'
import {
  buildEditorFields, EDITOR_GROUP_LABELS, filterEditorFields, resetEditorValue, setEditorValue,
  type EditorField, type EditorGroup, type EditorRegion, type EditorSlotRow, type PointOverrideControl,
} from './pointOverride/editorModel'

export interface PointOverrideSlotRow extends EditorSlotRow {}
const props = withDefaults(defineProps<{
  title: string
  subtitle?: string
  overrides: PointOverride[]
  slots: PointOverrideSlotRow[]
  enemyHp: number | null
  battleTime: number | null
  stunCountLock: number | null
  result: PointRecomputeResult | null
  loading?: boolean
  disabledReason?: string
  controls?: PointOverrideControl[]
  error?: string | null
}>(), { subtitle: '', loading: false, disabledReason: '', error: null })
const emit = defineEmits<{
  (e: 'update:overrides', value: PointOverride[]): void
  (e: 'recompute'): void
  (e: 'apply-to-team'): void
}>()

// SSR 展开以保留可检索文本/旧测试；浏览器默认只显示启动条，避免页面一加载就遮挡图表。
const open = ref(typeof window === 'undefined')
const query = ref('')
const onlyModified = ref(false)
const region = ref<EditorRegion>('outer')
const activeSlot = ref<number | null>(props.slots[0]?.slot ?? null)
const searchRef = ref<HTMLInputElement | null>(null)
const launcherRef = ref<HTMLButtonElement | null>(null)
watch(() => props.slots, rows => {
  if (!rows.some(row => row.slot === activeSlot.value)) activeSlot.value = rows[0]?.slot ?? null
}, { deep: true })
function openDrawer() { open.value = true; nextTick(() => searchRef.value?.focus()) }
function closeDrawer() { open.value = false; nextTick(() => launcherRef.value?.focus()) }
function onSearchInput(event: Event) { query.value = (event.target as HTMLInputElement).value }
function onOnlyModifiedInput(event: Event) { onlyModified.value = (event.target as HTMLInputElement).checked }

const fields = computed(() => buildEditorFields(props))
const filteredFields = computed(() => filterEditorFields(fields.value, {
  region: region.value, query: query.value, onlyModified: onlyModified.value, activeSlot: activeSlot.value,
}))
const GROUP_ORDER: Record<EditorRegion, EditorGroup[]> = {
  outer: ['team', 'equipment', 'enemy', 'buffs', 'misc'],
  inner: ['mechanics', 'coverage', 'anomaly', 'axis', 'misc'],
}
const visibleGroups = computed(() => GROUP_ORDER[region.value].flatMap(id => {
  const rows = filteredFields.value.filter(field => field.group === id)
  return rows.length > 0 ? [{ id, label: EDITOR_GROUP_LABELS[id], fields: rows }] : []
}))
const canRecompute = computed(() => !props.loading && !props.disabledReason)
const changedChecks = computed(() => (props.result?.checks ?? []).filter(check => check.changed))
function updateField(field: EditorField, value: unknown) { emit('update:overrides', setEditorValue(props.overrides, field, value)) }
function resetField(field: EditorField) { emit('update:overrides', resetEditorValue(props.overrides, field)) }
</script>

<style scoped>
.point-override-root { min-width: 0; }
.po-layer { position: fixed; inset: 0; z-index: 1200; pointer-events: none; }
.po-backdrop { position: absolute; inset: 0; border: 0; background: var(--wa-600); pointer-events: auto; cursor: default; }
.point-override-drawer { position: absolute; top: 0; right: 0; width: min(720px, 100vw); height: 100dvh; display: flex; flex-direction: column; pointer-events: auto; color: var(--app-text); background: var(--app-bg); border-left: 1px solid var(--app-border); box-shadow: -12px 0 36px var(--wa-300); outline: none; }
.po-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 18px 8px; }
.po-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.po-title { font-size: 17px; font-weight: 700; color: var(--app-text-solid); }
.po-sub { font-size: 12px; color: var(--app-text-dim); overflow-wrap: anywhere; }
.po-mod-tag { font-size: 11px; color: var(--fg-2); background: var(--app-inset); border-radius: 4px; padding: 2px 7px; }
.po-mod-tag.active { color: var(--c-warning-strong); background: var(--c-warning-soft); }
.po-close { border: 0; background: transparent; color: var(--fg-2); font-size: 26px; line-height: 1; cursor: pointer; padding: 0 5px; }
.po-note { margin: 0 18px 10px; font-size: 12px; line-height: 1.6; color: var(--fg-2); background: var(--app-inset); border-radius: 6px; padding: 7px 10px; }
.po-toolbar { display: flex; gap: 12px; align-items: flex-end; padding: 0 18px 10px; }
.po-search { display: grid; gap: 4px; flex: 1; min-width: 0; color: var(--fg-2); font-size: 11px; }
.po-modified-only { display: flex; align-items: center; gap: 6px; color: var(--app-text); font-size: 12px; white-space: nowrap; min-height: 32px; }
.po-region-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 0 18px 10px; }
.po-region-tabs button { border: 1px solid var(--app-border); background: var(--app-panel); color: var(--fg-2); border-radius: 6px; padding: 8px; cursor: pointer; font-weight: 600; }
.po-region-tabs button.active { border-color: var(--app-primary); color: var(--app-text-solid); background: var(--app-inset); }
.po-region-tabs small { display: block; font-size: 10px; font-weight: 400; margin-top: 3px; }
.po-slot-tabs { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 0 18px 10px; color: var(--fg-2); font-size: 11px; }
.po-slot-tabs button { border: 1px solid var(--app-border); border-radius: 5px; background: transparent; color: var(--fg-2); padding: 4px 8px; cursor: pointer; }
.po-slot-tabs button.active { color: var(--app-text-solid); border-color: var(--app-primary); }
.po-drawer-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 18px 16px; }
.po-group { margin-bottom: 14px; }
.po-group h3 { margin: 0; padding: 7px 0; border-bottom: 1px solid var(--app-border); color: var(--app-text-solid); font-size: 13px; }
.po-group h3 small { color: var(--fg-3); font-size: 11px; font-weight: 400; margin-left: 6px; }
.po-empty { color: var(--fg-3); font-size: 12px; line-height: 1.6; padding: 7px 0; }
.po-chips { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 8px; }
.po-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; border-radius: 5px; background: var(--c-warning-soft); color: var(--c-warning-strong); padding: 4px 7px; font-size: 11px; overflow-wrap: anywhere; }
.po-chip button { border: 0; background: transparent; color: inherit; cursor: pointer; padding: 0 2px; }
.po-footer { flex: 0 0 auto; max-height: 46dvh; overflow-y: auto; border-top: 1px solid var(--app-border); background: var(--app-panel); padding: 10px 18px 12px; }
.po-result-line { display: flex; align-items: baseline; gap: 7px; flex-wrap: wrap; }
.po-footer-count { color: var(--fg-2); font-size: 12px; margin-right: auto; }
.po-damage-value { color: var(--app-text-solid); font-size: 20px; font-weight: 700; }
.po-damage-label, .po-cost, .po-disabled { color: var(--fg-3); font-size: 11px; }
.po-delta { font-size: 12px; font-weight: 600; }
.po-delta.up { color: var(--c-success-strong); }
.po-delta.down { color: var(--c-danger-strong); }
.po-loading { color: var(--app-primary); font-size: 12px; }
.po-error { color: var(--c-danger-strong); background: var(--c-danger-soft); border-radius: 5px; padding: 6px 8px; margin-top: 7px; font-size: 12px; }
.po-checks { margin-top: 7px; }
.po-check { display: flex; gap: 7px; align-items: baseline; flex-wrap: wrap; padding: 2px 0; font-size: 11px; }
.po-check-label { min-width: 90px; color: var(--fg-3); }
.po-check-value { color: var(--app-text); }
.po-check.changed .po-check-value { color: var(--c-warning-strong); font-weight: 600; }
.po-check-detail { flex-basis: 100%; color: var(--fg-3); padding-left: 97px; }
.po-warn { margin-top: 7px; color: var(--c-warning-strong); background: var(--c-warning-soft); border: 1px solid var(--c-warning); border-radius: 5px; padding: 6px 8px; font-size: 11px; line-height: 1.5; }
.po-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; margin-top: 9px; }
.po-button { border: 1px solid var(--app-border); border-radius: 6px; padding: 7px 12px; cursor: pointer; font-weight: 600; }
.po-button.primary { background: var(--app-primary); border-color: var(--app-primary); color: var(--app-text-solid); }
.po-button.subtle { background: transparent; color: var(--fg-2); }
.po-button:disabled { opacity: .5; cursor: not-allowed; }
.po-launcher { width: 100%; display: flex; justify-content: space-between; gap: 10px; border: 1px solid var(--app-border); border-radius: 7px; background: var(--app-panel); color: var(--app-text); padding: 10px 12px; cursor: pointer; }
input, select { font: inherit; }
.point-override-drawer input[type="search"], .point-override-drawer input[type="text"], .point-override-drawer input[type="number"], .point-override-drawer select { box-sizing: border-box; border: 1px solid var(--app-border); border-radius: 5px; background: var(--app-inset); color: var(--app-text-solid); padding: 6px 8px; min-height: 32px; }
.point-override-drawer input:focus-visible, .point-override-drawer select:focus-visible, .point-override-drawer button:focus-visible { outline: 2px solid var(--app-primary); outline-offset: 2px; }
@media (max-width: 767px) {
  .point-override-drawer { width: 100vw; border-left: 0; box-shadow: none; }
  .po-header, .po-toolbar, .po-region-tabs, .po-slot-tabs, .po-drawer-body, .po-footer { padding-left: 12px; padding-right: 12px; }
  .po-note { margin-left: 12px; margin-right: 12px; }
  .po-toolbar { align-items: center; flex-wrap: wrap; gap: 7px; }
  .po-search { flex-basis: 100%; }
  .po-footer { max-height: 50dvh; }
  .po-check-detail { padding-left: 0; }
}
@media (min-width: 768px) { .po-backdrop { background: var(--wa-450); } }
</style>
