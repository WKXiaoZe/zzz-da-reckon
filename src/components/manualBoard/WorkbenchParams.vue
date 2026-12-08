<template>
  <div class="wb-params">
    <div class="wb-preset-name-bar">
      <label>
        <span>新场景名称</span>
        <n-input
          size="small"
          :value="name"
          :disabled="disabled"
          placeholder="例如：同队 21 · 新 Boss"
          @update:value="value => emit('update:name', value)"
        />
      </label>
      <span>PresetNameBar · 仅命名 clone，保存时才写入记录板</span>
    </div>

    <div class="wb-code-head">
      <b>三槽两位码</b>
      <span>左 = 影画，右 = 精炼；右位 0 = 无专武并走既有下位音擎。非法码不进入场景。</span>
      <n-button size="tiny" :disabled="disabled" @click="setAll('01')">全 01</n-button>
      <n-button size="tiny" :disabled="disabled" @click="setAll('21')">全 21</n-button>
    </div>
    <div class="wb-code-grid">
      <label v-for="slot in SLOTS" :key="slot">
        <span>槽 {{ slot + 1 }} · {{ slotNames[slot] || teamName(slot) }}</span>
        <n-input
          size="small"
          :value="codeText[slot]"
          :disabled="disabled"
          :status="parseSetupCode(codeText[slot]) ? undefined : 'error'"
          placeholder="01"
          inputmode="numeric"
          @update:value="value => setCode(slot, value)"
        />
      </label>
    </div>
    <div v-if="codeError" class="wb-code-error" role="alert">{{ codeError }}</div>

    <PointOverridePanel
      title="新场景参数覆盖（enemy 白名单 / 队伍 / Buff / 轴）"
      subtitle="房间与配置码之后应用；不改旧点，也不改 UI 当前队伍"
      :overrides="overrides"
      :slots="slots"
      :enemy-hp="enemyNumber('hp')"
      :battle-time="enemyNumber('battleTime')"
      :stun-count-lock="enemyNumber('stunCountLock')"
      :result="null"
      :loading="running"
      :controls="controls"
      :disabled-reason="disabled ? '请先选择有完整 scene 的旧点并 clone' : ''"
      @update:overrides="value => emit('update:overrides', value)"
      @recompute="emit('recompute')"
    />
  </div>
</template>

<script lang="ts">
import { cloneConfigState } from '@/composables/analysisScenario'
import { workbenchCellAt, type FreeCompareResult } from '@/composables/freeCompare/engine'
import type { WorkbenchScenario } from '@/composables/freeCompare/axes'
import { METRICS, TOTAL_KEY } from '@/composables/freeCompare/metrics'
import type { BoardPoint } from '@/composables/manualBoard'
import type { WorkbenchRoomSelection } from '@/composables/bossRoom'
import type { EvaluateWorkbenchPointResult } from '@/composables/pointRecompute'
import type { SaveDerivedPointInput } from '@/stores/manualBoard'
import { parseSetupCode as parseDraftSetupCode } from '@/utils/setupCode'

/** clone 只复制场景与来源链；旧 BoardPoint 和 poolScene 始终由原 store 持有且不可变。 */
export function cloneManualBoardScenario(point: BoardPoint): WorkbenchScenario | null {
  const sourceScene = point.poolScene ?? point.scene
  if (!sourceScene) return null
  const slotCodes = Object.keys(point.provenance?.slotCodes ?? {}).length > 0
    ? cloneConfigState(point.provenance!.slotCodes)
    : { 0: { cinema: 0, wengine: 1 }, 1: { cinema: 0, wengine: 1 }, 2: { cinema: 0, wengine: 1 } }
  return {
    scene: cloneConfigState(sourceScene),
    ...(point.provenance?.room && point.provenance.roomApplied !== false ? { room: cloneConfigState(point.provenance.room) } : {}),
    slotCodes,
    overrides: cloneConfigState(point.provenance?.overrides ?? []),
    sceneSource: 'archive',
    ...(point.provenance?.origin ? { origin: cloneConfigState(point.provenance.origin) } : {}),
  }
}

export function withUniformManualBoardCodes(scenario: WorkbenchScenario, text: string): WorkbenchScenario {
  const code = parseDraftSetupCode(text)
  if (!code) throw new Error('配置码必须是两位数字：影画 0–6 / 精炼 0–5')
  return {
    ...scenario,
    slotCodes: { 0: { ...code }, 1: { ...code }, 2: { ...code } },
  }
}

export function withManualBoardRoom(scenario: WorkbenchScenario, room: WorkbenchRoomSelection): WorkbenchScenario {
  return { ...scenario, room: cloneConfigState(room) }
}

export interface WorkbenchDerivedSaver {
  saveDerived(sourceId: string, input: SaveDerivedPointInput): unknown
}

/**
 * stale、缺单元、覆盖未完整应用或任一 21Y 非有限值都拒绝提升为 engine 副本。
 * @fact ui:人工记录板/操作台副本 口径: 旧点不可变；仅当前revision完整有效的新场景单元可saveDerived，失败或取消不覆盖有效evaluation | 据 用户@2026-12-05 人工对账操作台方案·复核@2026-12-08 | 验 src/composables/__tests__/manualBoardWorkbench.integration.test.ts | 锚 src/components/manualBoard/WorkbenchParams.vue#saveManualBoardDerivedCell | 信 确认
 * ⟳复核: saveDerived 的 revision/完整性门或旧点不可变契约改动时，重跑集成测试确认无效候选零调用、有效候选克隆保存且旧点逐位不变 | 到期 2027-03-31
 */
export function workbenchCellForSave(
  result: FreeCompareResult | null,
  seriesId: string,
  xIndex: number,
  expectedSeriesId: string,
  stale: boolean,
): EvaluateWorkbenchPointResult | null {
  if (stale || !result || seriesId !== expectedSeriesId) return null
  if (result.workbenchErrors?.[seriesId]?.[xIndex]) return null
  const cell = workbenchCellAt(result, seriesId, xIndex)
  if (!cell || cell.evaluation.coverageViolations.length > 0) return null
  if (!METRICS.every(def => Number.isFinite(cell.evaluation.metrics[def.id]))) return null
  const dps = cell.evaluation.metrics[TOTAL_KEY]
  return Number.isFinite(dps) && dps >= 0 ? cell : null
}

export function saveManualBoardDerivedCell(
  saver: WorkbenchDerivedSaver,
  sourceId: string,
  result: FreeCompareResult | null,
  seriesId: string,
  xIndex: number,
  expectedSeriesId: string,
  stale: boolean,
  label: string,
): unknown | null {
  const cell = workbenchCellForSave(result, seriesId, xIndex, expectedSeriesId, stale)
  if (!cell) return null
  return saver.saveDerived(sourceId, {
    scene: cloneConfigState(cell.scene),
    evaluation: cloneConfigState(cell.evaluation),
    provenance: cloneConfigState(cell.provenance),
    label,
  })
}
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NButton, NInput } from 'naive-ui'
import PointOverridePanel, { type PointOverrideSlotRow } from '@/components/PointOverridePanel.vue'
import { buildPointOverrideControls, stateOfPointScene } from '@/composables/pointOverride'
import type { WorkbenchSetupCode } from '@/composables/freeCompare/axes'
import type { PointScene } from '@/types/configDelta'
import type { PointOverride } from '@/types/pointOverride'
import { formatSetupCode, parseSetupCode } from '@/utils/setupCode'

const props = withDefaults(defineProps<{
  scene: PointScene
  name: string
  codes: Partial<Record<number, WorkbenchSetupCode>>
  overrides: PointOverride[]
  slotNames?: readonly string[]
  disabled?: boolean
  running?: boolean
}>(), { slotNames: () => [], disabled: false, running: false })
const emit = defineEmits<{
  'update:name': [value: string]
  'update:codes': [value: Partial<Record<number, WorkbenchSetupCode>>]
  'update:overrides': [value: PointOverride[]]
  recompute: []
}>()
const SLOTS = [0, 1, 2] as const
const DEFAULT_CODE = { cinema: 0, wengine: 1 } as const
const state = computed(() => stateOfPointScene(props.scene))
const team = computed(() => Array.isArray(state.value.team) ? state.value.team as Array<Record<string, unknown>> : [])
const slots = computed<PointOverrideSlotRow[]>(() => team.value.map((member, slot) => ({
  slot,
  name: props.slotNames[slot] || String(member.agentId ?? `槽 ${slot + 1}`),
  cinema: typeof member.cinemaLevel === 'number' ? member.cinemaLevel : null,
  mod: typeof member.wEngineModLevel === 'number' ? member.wEngineModLevel : null,
  potential: typeof member.potentialLevel === 'number' ? member.potentialLevel : null,
  potentialEnabled: typeof member.potentialEnabled === 'boolean' ? member.potentialEnabled : null,
})))
const controls = computed(() => buildPointOverrideControls(state.value, props.overrides))
const enemy = computed(() => (state.value.enemy && typeof state.value.enemy === 'object' ? state.value.enemy : {}) as Record<string, unknown>)
function enemyNumber(key: string): number | null {
  const value = Number(enemy.value[key])
  return Number.isFinite(value) ? value : null
}
function teamName(slot: number): string { return String(team.value[slot]?.agentId ?? `槽 ${slot + 1}`) }
const codeText = ref<[string, string, string]>(['01', '01', '01'])
watch(() => props.codes, codes => {
  codeText.value = SLOTS.map(slot => formatSetupCode(codes[slot] ?? DEFAULT_CODE)) as [string, string, string]
}, { deep: true, immediate: true })
const codeError = computed(() => codeText.value.some(text => !parseSetupCode(text))
  ? '每槽必须是两位数字：影画 0–6 / 精炼 0–5。当前非法输入未写入场景。'
  : '')
function setCode(slot: number, text: string): void {
  codeText.value[slot] = text
  const parsed = parseSetupCode(text)
  if (!parsed) return
  emit('update:codes', { ...props.codes, [slot]: parsed })
}
function setAll(text: string): void {
  const parsed = parseSetupCode(text)
  if (!parsed) return
  codeText.value = [text, text, text]
  emit('update:codes', { 0: { ...parsed }, 1: { ...parsed }, 2: { ...parsed } })
}
</script>

<style scoped>
.wb-params { display: grid; gap: 9px; min-width: 0; }
.wb-preset-name-bar { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
.wb-preset-name-bar label { display: grid; gap: 4px; width: min(360px, 100%); color: var(--fg-2); font-size: 11px; }
.wb-preset-name-bar > span, .wb-code-head > span { color: var(--fg-3); font-size: 11px; line-height: 1.5; }
.wb-code-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--app-text); font-size: 12px; }
.wb-code-head > span { flex: 1 1 300px; }
.wb-code-grid { display: grid; grid-template-columns: repeat(3, minmax(100px, 1fr)); gap: 8px; }
.wb-code-grid label { display: grid; gap: 4px; color: var(--fg-2); font-size: 11px; min-width: 0; }
.wb-code-error { color: var(--c-danger); font-size: 11px; }
@media (max-width: 640px) { .wb-code-grid { grid-template-columns: 1fr; } }
</style>
