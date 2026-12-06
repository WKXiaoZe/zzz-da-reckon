<template>
  <section class="vs-panel" data-testid="version-lines-panel">
    <p class="vs-muted">
      从既有完整队伍点建立独立持续线；生态位只是 metadata。同一点、同一版本可建立多条线，线 id 不去重合并。
    </p>

    <div class="vs-create-grid">
      <label>
        <span>线名称（可选）</span>
        <n-input v-model:value="createLabel" size="small" placeholder="默认 = 锚角色 · 队伍点" :disabled="disabled" />
      </label>
      <label>
        <span>锚角色</span>
        <n-select
          v-model:value="createAnchorAgentId"
          size="small"
          filterable
          :options="agentOptions"
          :disabled="disabled"
          placeholder="选择首次 UP 的锚角色"
          data-testid="version-line-anchor"
        />
      </label>
      <label>
        <span>生态位 metadata</span>
        <n-input v-model:value="createNiche" size="small" placeholder="如：击破 / 异常" :disabled="disabled" />
      </label>
      <label>
        <span>既有完整队伍点</span>
        <n-select
          v-model:value="createPointId"
          size="small"
          filterable
          :options="pointOptions"
          :disabled="disabled"
          placeholder="仅列出完整三人且有 scene 的点"
          data-testid="version-line-point"
        />
      </label>
      <n-button
        size="small"
        type="primary"
        :disabled="disabled || !createAnchorAgentId || !createPointId"
        data-testid="add-version-line"
        @click="addLine"
      >新增持续线</n-button>
    </div>

    <div class="vs-filterbar">
      <label>
        <span>生态位筛选（只过滤显示，不删线、不改继承）</span>
        <n-select
          v-model:value="nicheFilterModel"
          size="small"
          multiple
          clearable
          :options="nicheOptions"
          placeholder="全部生态位"
          data-testid="version-line-niche-filter"
        />
      </label>
      <n-checkbox v-model:checked="groupByNicheModel" data-testid="version-line-group">
        按生态位分组（仅显示）
      </n-checkbox>
      <span class="vs-muted">显示 {{ visibleLines.length }} / {{ schedule.lines.length }} 条</span>
    </div>

    <div v-if="schedule.issues.length" class="vs-issues" data-testid="version-line-issues" role="alert">
      <b>adapter issues · 需录入</b>
      <div v-for="issue in schedule.issues" :key="issue">{{ issue }}</div>
    </div>
    <div v-if="error" class="vs-error" role="alert">{{ error }}</div>
    <div v-if="notice" class="vs-notice" role="status">{{ notice }}</div>
    <div v-if="schedule.lines.length === 0" class="vs-empty">
      尚无版本持续线。先选一个完整队伍点；创建后选择版本即可设置 override 或标缺。
    </div>
    <div v-else-if="visibleLines.length === 0" class="vs-empty">当前生态位筛选没有可见线；已存线仍保留。</div>

    <div v-for="group in visibleGroups" :key="group.niche" class="vs-group">
      <h3 v-if="groupByNiche">{{ group.niche }} · {{ group.lines.length }} 条</h3>
      <details
        v-for="line in group.lines"
        :key="line.id"
        class="vs-line"
        :data-line-id="line.id"
        open
      >
        <summary>
          <span class="vs-line-title">{{ line.label }}</span>
          <span class="vs-muted">
            {{ line.id }} · 锚 {{ agentName(line.anchorAgentId) }} ·
            {{ line.up.versionId ? `首次 UP ${line.up.versionId}（${line.up.nodeId}）` : '首次 UP 未知' }} ·
            生态位 {{ line.niche || '未标' }}
          </span>
          <n-button
            size="tiny"
            quaternary
            :disabled="disabled"
            :aria-label="`删除持续线 ${line.label}`"
            @click.stop.prevent="removeLine(line)"
          >删除</n-button>
        </summary>

        <div class="vs-editor-row">
          <label>
            <span>目标版本</span>
            <n-select
              :value="selectedVersion(line)"
              size="small"
              :options="versionOptions"
              :disabled="disabled"
              @update:value="setEditorVersion(line.id, $event)"
            />
          </label>
          <label>
            <span>override 来源（另一既有完整队伍点）</span>
            <n-select
              :value="editorPoints[line.id] ?? null"
              size="small"
              filterable
              clearable
              :options="pointOptions"
              :disabled="disabled"
              placeholder="选择完整队伍点"
              @update:value="setEditorPoint(line.id, $event)"
            />
          </label>
          <div class="vs-editor-actions">
            <n-button
              size="small"
              type="primary"
              secondary
              :disabled="disabled || !selectedVersion(line) || !editorPoints[line.id]"
              data-testid="set-version-override"
              @click="setOverride(line)"
            >设置 override</n-button>
            <n-button
              size="small"
              :disabled="disabled || !selectedVersion(line)"
              data-testid="set-version-missing"
              @click="setMissing(line)"
            >显式标缺场景</n-button>
            <n-button
              size="small"
              :disabled="disabled || !rawLine(line.id)?.overrides[selectedVersion(line)]"
              data-testid="restore-version-inheritance"
              @click="restoreInheritance(line)"
            >恢复继承</n-button>
          </div>
        </div>

        <div class="vs-cell-scroll">
          <table class="vs-cell-table">
            <thead>
              <tr>
                <th>版本</th>
                <th>adapter 状态</th>
                <th>实际生效队伍</th>
                <th>sourceVersionId</th>
                <th>sourcePointId</th>
                <th>需录入 / 生效原因</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="cell in line.cells"
                :key="cell.versionId"
                data-testid="version-effective-cell"
                :data-status="cell.status"
                :data-source-version-id="cell.sourceVersionId ?? ''"
              >
                <td>{{ cell.label }}</td>
                <td><span class="vs-status" :class="`vs-status-${cell.status}`">{{ statusText(cell.status) }}</span></td>
                <td>{{ memberNames(cell.members) }}</td>
                <td>{{ cell.sourceVersionId ?? '—' }}</td>
                <td>
                  <template v-if="cell.sourcePointId">
                    {{ cell.sourcePointId }}<span v-if="cell.sourceLabel" class="vs-muted"> · {{ cell.sourceLabel }}</span>
                  </template>
                  <template v-else>—</template>
                </td>
                <td>{{ cell.reason }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * P5 版本持续线编辑器：只编辑 base + overrides 配置并直接展示 adapter cells。
 * 继承、UP 前 null、缺场景、版本排序与来源解析全部留在 versionScenarioLines adapter。
 */
import { computed, ref } from 'vue'
import { NButton, NCheckbox, NInput, NSelect } from 'naive-ui'
import { membersOf, type BoardPoint } from '@/composables/manualBoard'
import {
  versionScenarioLineFromPoint,
  withVersionScenarioOverride,
  type ResolvedVersionScenarioLine,
  type VersionScenarioCellStatus,
  type VersionScenarioSchedule,
} from '@/composables/versionScenarioLines'
import { useCatalogStore } from '@/stores/catalog'
import { useManualBoardStore } from '@/stores/manualBoard'

const props = defineProps<{
  schedule: VersionScenarioSchedule
  points: readonly BoardPoint[]
  nicheFilter: string[]
  groupByNiche: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{
  changed: []
  'update:nicheFilter': [value: string[]]
  'update:groupByNiche': [value: boolean]
}>()

const store = useManualBoardStore()
const catalogStore = useCatalogStore()
const createLabel = ref('')
const createAnchorAgentId = ref<string | null>(null)
const createNiche = ref('')
const createPointId = ref<string | null>(null)
const editorVersions = ref<Record<string, string>>({})
const editorPoints = ref<Record<string, string>>({})
const error = ref('')
const notice = ref('')
let localSerial = 0

const nicheFilterModel = computed<string[]>({
  get: () => props.nicheFilter,
  set: value => emit('update:nicheFilter', value),
})
const groupByNicheModel = computed<boolean>({
  get: () => props.groupByNiche,
  set: value => emit('update:groupByNiche', value),
})
const agentOptions = computed(() => catalogStore.displayAgents.map(agent => ({
  value: agent.id,
  label: `${catalogStore.agentName(agent.id)}（${agent.rarity}）`,
})))
const pointOptions = computed(() => props.points
  .filter(point => Boolean(point.poolScene ?? point.scene) && membersOf(point).length === 3)
  .map(point => ({
    value: point.id,
    label: `${point.label || point.id} · ${membersOf(point).map(agentName).join('/')}`,
  })))
const versionOptions = computed(() => props.schedule.variable.options.map(option => ({
  value: option.id,
  label: option.label,
})))
const nicheOptions = computed(() => [...new Set(props.schedule.lines.map(line => line.niche.trim()).filter(Boolean))]
  .sort((a, b) => a.localeCompare(b, 'zh-CN'))
  .map(niche => ({ value: niche, label: niche })))
const visibleLines = computed(() => props.schedule.lines.filter(line =>
  props.nicheFilter.length === 0 || props.nicheFilter.includes(line.niche),
))
const visibleGroups = computed(() => {
  if (!props.groupByNiche) return [{ niche: '全部持续线', lines: visibleLines.value }]
  const groups = new Map<string, ResolvedVersionScenarioLine[]>()
  for (const line of visibleLines.value) {
    const niche = line.niche || '未标生态位'
    groups.set(niche, [...(groups.get(niche) ?? []), line])
  }
  return [...groups].map(([niche, lines]) => ({ niche, lines }))
})

function agentName(agentId: string): string {
  return catalogStore.agentName(agentId)
}
function memberNames(members: readonly string[]): string {
  return members.length ? members.map(agentName).join(' / ') : '—'
}
function rawLine(id: string) {
  return store.versionLines.find(line => line.id === id)
}
function selectedVersion(line: ResolvedVersionScenarioLine): string {
  return editorVersions.value[line.id]
    ?? line.cells.find(cell => cell.status === 'base')?.versionId
    ?? line.up.versionId
    ?? props.schedule.variable.options[0]?.id
    ?? ''
}
function setEditorVersion(id: string, value: string): void {
  editorVersions.value = { ...editorVersions.value, [id]: value }
}
function setEditorPoint(id: string, value: string | null): void {
  const next = { ...editorPoints.value }
  if (value) next[id] = value
  else delete next[id]
  editorPoints.value = next
}
function pointById(id: string | null): BoardPoint {
  const point = props.points.find(row => row.id === id)
  if (!point || !(point.poolScene ?? point.scene) || membersOf(point).length !== 3) {
    throw new Error('请选择有完整 scene 的三人队伍点')
  }
  return point
}
function persist(message: string): void {
  error.value = ''
  notice.value = message
  emit('changed')
}
function runEdit(edit: () => string): void {
  error.value = ''
  notice.value = ''
  try { persist(edit()) }
  catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause) }
}
function newLineId(): string {
  localSerial += 1
  return `version-line-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${localSerial}`}`
}
function addLine(): void {
  runEdit(() => {
    const point = pointById(createPointId.value)
    if (!createAnchorAgentId.value) throw new Error('请选择锚角色')
    const id = newLineId()
    const line = versionScenarioLineFromPoint(point, {
      id,
      anchorAgentId: createAnchorAgentId.value,
      niche: createNiche.value,
      label: createLabel.value.trim() || `${agentName(createAnchorAgentId.value)} · ${point.label || point.id}`,
    })
    store.saveVersionLine(line)
    createLabel.value = ''
    editorVersions.value = { ...editorVersions.value, [id]: line.baseVersionId }
    return `已新增独立持续线 ${id}；再次点击可对同一点 / 同版本继续新增。`
  })
}
function removeLine(line: ResolvedVersionScenarioLine): void {
  runEdit(() => {
    store.removeVersionLine(line.id)
    return `已删除持续线 ${line.label}。`
  })
}
function setOverride(line: ResolvedVersionScenarioLine): void {
  runEdit(() => {
    const raw = rawLine(line.id)
    const versionId = selectedVersion(line)
    if (!raw || !versionId) throw new Error('找不到持续线或目标版本')
    const source = versionScenarioLineFromPoint(pointById(editorPoints.value[line.id] ?? null), {
      id: `${line.id}:override-source`,
      anchorAgentId: raw.anchorAgentId,
    }).base
    if (!source) throw new Error('来源点没有可用完整场景')
    store.saveVersionLine(withVersionScenarioOverride(raw, versionId, source))
    return `已保存 ${line.label} / ${versionId} 的 override；后续未覆盖版本由 adapter 重新解析。`
  })
}
function setMissing(line: ResolvedVersionScenarioLine): void {
  runEdit(() => {
    const raw = rawLine(line.id)
    const versionId = selectedVersion(line)
    if (!raw || !versionId) throw new Error('找不到持续线或目标版本')
    store.saveVersionLine(withVersionScenarioOverride(raw, versionId, null))
    return `已保存 ${line.label} / ${versionId} 的显式缺场景；图中保持 null 断线。`
  })
}
function restoreInheritance(line: ResolvedVersionScenarioLine): void {
  runEdit(() => {
    const raw = rawLine(line.id)
    const versionId = selectedVersion(line)
    if (!raw || !versionId) throw new Error('找不到持续线或目标版本')
    store.saveVersionLine(withVersionScenarioOverride(raw, versionId, undefined))
    return `已清除 ${line.label} / ${versionId} 的 override；恢复 adapter 继承。`
  })
}
function statusText(status: VersionScenarioCellStatus): string {
  return status
}
</script>

<style scoped>
.vs-panel { display: grid; gap: 10px; color: var(--app-text); }
.vs-muted { color: var(--app-text-dim); font-size: 11px; line-height: 1.55; }
.vs-panel > p { margin: 0; }
.vs-create-grid {
  display: grid;
  grid-template-columns: minmax(160px, 1fr) minmax(170px, 1fr) minmax(130px, .8fr) minmax(250px, 1.5fr) auto;
  gap: 8px;
  align-items: end;
}
.vs-create-grid label, .vs-filterbar label, .vs-editor-row label { display: grid; gap: 4px; min-width: 0; color: var(--app-text-dim); font-size: 11px; }
.vs-filterbar { display: flex; align-items: end; gap: 12px; flex-wrap: wrap; padding: 8px; border: 1px solid var(--app-border); border-radius: var(--radius-sm); background: var(--app-panel); }
.vs-filterbar label { flex: 1 1 330px; }
.vs-issues, .vs-error, .vs-notice, .vs-empty { padding: 7px 9px; border-radius: var(--radius-sm); font-size: 12px; line-height: 1.65; overflow-wrap: anywhere; }
.vs-issues, .vs-error { color: var(--app-accent-gold); background: var(--wa-55); border: 1px solid var(--app-border); }
.vs-notice { color: var(--app-primary); background: var(--wa-35); }
.vs-empty { color: var(--app-text-dim); border: 1px dashed var(--app-border); }
.vs-group { display: grid; gap: 8px; }
.vs-group h3 { margin: 4px 0 0; color: var(--app-text-solid); font-size: 13px; }
.vs-line { min-width: 0; border: 1px solid var(--app-border); border-radius: var(--radius-sm); background: var(--app-panel); }
.vs-line summary { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px; cursor: pointer; background: var(--wa-25); }
.vs-line-title { color: var(--app-text-solid); font-size: 13px; font-weight: 600; }
.vs-line summary .vs-muted { flex: 1 1 520px; }
.vs-editor-row { display: grid; grid-template-columns: minmax(130px, .55fr) minmax(280px, 1.4fr) auto; gap: 8px; align-items: end; padding: 8px; border-top: 1px solid var(--app-border); }
.vs-editor-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.vs-cell-scroll { overflow-x: auto; }
.vs-cell-table { width: 100%; min-width: 980px; border-collapse: collapse; font-size: 11px; }
.vs-cell-table th, .vs-cell-table td { padding: 6px 8px; border-top: 1px solid var(--app-border); text-align: left; vertical-align: top; }
.vs-cell-table th { color: var(--app-text-dim); font-weight: 500; white-space: nowrap; }
.vs-cell-table td { color: var(--app-text); }
.vs-cell-table td:nth-child(3) { min-width: 170px; }
.vs-cell-table td:last-child { min-width: 190px; }
.vs-status { color: var(--app-text-solid); white-space: nowrap; }
.vs-status-missing, .vs-status-unknown-up { color: var(--app-accent-gold); }
.vs-status-before-up { color: var(--app-text-dim); }
.vs-status-override { color: var(--app-primary); }
@media (max-width: 1100px) {
  .vs-create-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .vs-editor-row { grid-template-columns: 1fr; }
}
@media (max-width: 640px) {
  .vs-create-grid { grid-template-columns: 1fr; }
}
</style>
