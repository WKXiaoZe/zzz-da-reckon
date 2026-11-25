<template>
  <n-card size="small" :bordered="true" class="boss-impact-panel">
    <template #header>Boss 环境分解（训练木桩基线）</template>
    <div class="impact-intro">
      每次只把一个因素从木桩替换为目标值，再读真实引擎 DPS。<b>完整 Boss</b> 含全部敌人属性、关卡固有 buff 与机制，
      不含可选环境牌；分项存在阈值和交互效应，<b>不能直接相加</b>。基础异常积蓄系数固定沿用木桩，Boss 系数单列。
    </div>
    <div class="impact-controls">
      <div class="ctl-field" title="当前选中期数内，按 Boss 列表顺序取前 N 个；每个 Boss 都会先算一次完整场景">
        <span class="ctl-label">Boss 行</span>
        <n-input-number v-model:value="rowLimit" size="small" :min="1" :max="6" :precision="0" style="width: 76px" />
      </div>
      <div class="ctl-field">
        <span class="ctl-label">计算并显示</span>
        <n-checkbox-group v-model:value="selectedGroups">
          <n-checkbox value="enemy">自身属性</n-checkbox>
          <n-checkbox value="layer">关卡固有 buff</n-checkbox>
          <n-checkbox value="mechanic">Boss 机制</n-checkbox>
          <n-checkbox value="environment">环境牌</n-checkbox>
        </n-checkbox-group>
      </div>
      <span class="impact-cost">至多 {{ estimatedEvaluations }} 次全量求值</span>
    </div>
    <div v-if="hint" class="impact-empty">{{ hint }}</div>
    <div v-else-if="!result" class="impact-empty">
      使用当前第一支已选队伍及其配置码。选好真实期数与分项后，点上方「计算环境分解」；未变化属性直接标 0，不重复求值。
    </div>
    <template v-else>
      <div class="impact-baseline">
        <span>木桩 DPS <b>{{ compact(result.baseline.dps) }}</b></span>
        <span>总伤 {{ compact(result.baseline.damage) }}</span>
        <span>失衡 {{ fmt(result.baseline.stunCount, 2) }} 次</span>
        <span>实际求值 {{ result.evaluations }} 次</span>
        <span v-if="result.aborted" class="impact-warning">已中止，以下保留已算部分</span>
      </div>
      <details v-for="(row, rowIndex) in result.rows" :key="row.bossId + row.phaseId" class="impact-boss" :open="rowIndex === 0">
        <summary>
          <span class="impact-boss-name">{{ row.bossName }}</span>
          <span class="impact-phase">{{ row.phaseLabel }}</span>
          <span>完整 DPS {{ compact(row.full.dps) }}</span>
          <span :class="deltaClass(row.full.deltaPct)">{{ signedPct(row.full.deltaPct) }}</span>
          <span>失衡 {{ fmt(row.full.stunCount, 2) }} 次</span>
        </summary>
        <div class="impact-full-note">
          完整 Boss（不含可选环境牌）：总伤 {{ compact(row.full.damage) }} · DPS {{ compact(row.full.dps) }} ·
          相对木桩 <b :class="deltaClass(row.full.deltaPct)">{{ signedPct(row.full.deltaPct) }}</b>
        </div>
        <div class="impact-table-wrap">
          <table class="impact-table">
            <colgroup>
              <col class="col-group"><col class="col-factor"><col class="col-value"><col class="col-value">
              <col class="col-change"><col class="col-dps"><col class="col-delta"><col class="col-stun">
            </colgroup>
            <thead><tr><th>分类</th><th>因素</th><th>木桩</th><th>Boss / 单项</th><th>原始变化</th><th>单项 DPS</th><th>相对木桩</th><th>失衡次数</th></tr></thead>
            <tbody v-for="group in visibleGroups" :key="group">
              <tr v-for="item in rowsOf(row, group)" :key="item.id">
                <td>{{ groupLabels[group] }}</td>
                <td class="impact-factor">{{ item.label }}</td>
                <td>{{ item.before }}</td>
                <td class="impact-value">{{ item.after }}</td>
                <td>{{ item.change }}</td>
                <template v-if="item.result">
                  <td>{{ compact(item.result.dps) }}</td>
                  <td :class="deltaClass(item.result.deltaPct)">{{ signedPct(item.result.deltaPct) }}</td>
                  <td>{{ fmt(item.result.stunCount, 2) }}</td>
                </template>
                <td v-else colspan="3" class="impact-unmodeled">未建模，仅展示原文</td>
              </tr>
              <tr v-if="rowsOf(row, group).length === 0" class="impact-empty-row">
                <td>{{ groupLabels[group] }}</td><td colspan="7">该 Boss 没有此类已录入变化</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </template>
  </n-card>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { NCard, NCheckbox, NCheckboxGroup, NInputNumber } from 'naive-ui'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { useBatchOwner, type BatchProgress } from '@/composables/batchTask'
import {
  buildBossImpactTarget,
  computeBossImpact,
  type BossImpactGroup,
  type BossImpactResult,
  type BossImpactRow,
  type BossImpactTarget,
} from '@/composables/bossImpact'
import { isTrainingDummyBoss, TRAINING_DUMMY_PHASE_ID } from '@/data/trainingDummy'
import type { BossPreset, PhaseView } from '@/types/bossPreset'
import type { SlotOverrides } from '@/composables/presetSlotOverrides'
import type { TeamPreset } from '@/types/teamPreset'
import { compact, fmt } from '@/utils/format'

const props = defineProps<{
  preset: TeamPreset | null
  slotOverrides?: SlotOverrides
  bosses: BossPreset[]
  phaseViews: PhaseView[]
  periodId: string
}>()
const emit = defineEmits<{
  'update:computing': [value: boolean]
  progress: [value: BatchProgress | null]
}>()

const rowLimit = ref(3)
const selectedGroups = ref<BossImpactGroup[]>(['enemy', 'layer', 'mechanic', 'environment'])
const result = ref<BossImpactResult | null>(null)
const hint = ref('')
const computing = ref(false)
const owner = useBatchOwner()
const groupLabels: Record<BossImpactGroup, string> = {
  enemy: '自身属性', layer: '固有 buff', mechanic: 'Boss 机制', environment: '环境牌',
}
const visibleGroups = computed(() => selectedGroups.value)

const targets = computed<BossImpactTarget[]>(() => {
  if (!props.periodId || props.periodId === TRAINING_DUMMY_PHASE_ID) return []
  const cards = props.phaseViews.find(view => view.phaseId === props.periodId)?.buffs ?? []
  const rows: BossImpactTarget[] = []
  for (const boss of props.bosses) {
    if (isTrainingDummyBoss(boss.id)) continue
    const phases = boss.phases.filter(phase => phase.phaseId === props.periodId)
    const phase = phases.find(item => item.modeType === 'critical_assault') ?? phases[0]
    if (!phase) continue
    rows.push(buildBossImpactTarget(boss, phase, cards))
    if (rows.length >= rowLimit.value) break
  }
  return rows
})
const estimatedEvaluations = computed(() => 1 + targets.value.reduce((sum, target) =>
  sum + 1 + target.factors.filter(item => selectedGroups.value.includes(item.group) && item.changed && item.computable !== false).length, 0))

watch([() => props.periodId, () => props.preset?.id, () => props.slotOverrides, selectedGroups, rowLimit], () => {
  result.value = null
  hint.value = ''
}, { deep: true })

function rowsOf(row: BossImpactRow, group: BossImpactGroup) {
  return row.factors.filter(item => item.group === group)
}
function signedPct(value: number): string {
  if (Math.abs(value) < 0.005) return '0.00%'
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`
}
function deltaClass(value: number): string {
  if (Math.abs(value) < 0.005) return ''
  return value > 0 ? 'cell-pos' : 'cell-neg'
}
function cancel() {
  owner.cancel()
}
async function run() {
  if (!props.preset) {
    hint.value = '先在上方选择至少一支队伍；分解使用第一支已选队伍。'
    return
  }
  if (!targets.value.length) {
    hint.value = '当前期数没有可计算的真实 Boss。请先在上方的「期数」下拉选择一期危局/防卫战，而不是训练木桩。'
    return
  }
  if (!selectedGroups.value.length) {
    hint.value = '至少勾选一个分项类别。'
    return
  }
  hint.value = ''
  const task = owner.start()
  computing.value = true
  emit('update:computing', true)
  emit('progress', { pct: 0, text: '准备木桩基线' })
  try {
    const value = await withAnalysisScenario(scenario => computeBossImpact(scenario, {
      preset: props.preset!,
      slotOverrides: props.slotOverrides,
      targets: targets.value,
      groups: selectedGroups.value,
      control: { signal: task.signal },
      onProgress: progress => task.commit(() => emit('progress', progress)),
    }))
    // 中止会吊销 task.commit 提交权，但 computeBossImpact 已明确返回保留行；本组件一次只跑一批，直接展示这份部分结果。
    if (value.aborted) result.value = value
    else task.commit(() => { result.value = value })
  } catch (error) {
    task.commit(() => { hint.value = '计算失败：' + (error instanceof Error ? error.message : String(error)) })
  } finally {
    // finally 必须无条件复位；取消后 task.commit 会拒绝执行，不能放在 commit 里。
    computing.value = false
    emit('update:computing', false)
    emit('progress', null)
  }
}
onUnmounted(() => {
  owner.cancel()
  emit('update:computing', false)
  emit('progress', null)
})
defineExpose({ run, cancel })
</script>

<style scoped>
.impact-intro { margin-top: 8px; color: var(--fg-3); font-size: 11px; line-height: 1.7; }
.impact-empty { margin-top: 12px; color: var(--fg-3); font-size: 12px; line-height: 1.6; }
.impact-controls { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 14px; margin-top: 12px; }
.impact-controls :deep(.n-checkbox-group) { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.impact-cost { color: var(--fg-3); font-size: 11px; padding-bottom: 4px; }
.impact-baseline { display: flex; flex-wrap: wrap; gap: 8px 18px; margin-top: 12px; color: var(--fg-2); font-size: 12px; }
.impact-warning { color: var(--c-warning); }
.impact-boss { margin-top: 10px; border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-panel); }
.impact-boss summary { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; padding: 10px 12px; cursor: pointer; color: var(--fg-2); font-size: 12px; }
.impact-boss-name { color: var(--app-text-solid); font-size: 14px; font-weight: 600; }
.impact-phase { color: var(--fg-3); }
.impact-full-note { padding: 0 12px 10px; color: var(--fg-2); font-size: 12px; }
.impact-table-wrap { max-width: 100%; overflow-x: auto; border-top: 1px solid var(--app-border); }
.impact-table { width: 100%; min-width: 980px; border-collapse: collapse; table-layout: fixed; font-size: 11px; }
.impact-table th, .impact-table td { padding: 7px 8px; border-bottom: 1px solid var(--app-border); text-align: left; vertical-align: top; white-space: normal; overflow-wrap: anywhere; }
.impact-table th { color: var(--fg-3); background: var(--app-inset); font-weight: 500; }
.impact-table td { color: var(--fg-2); }
.impact-table .impact-factor, .impact-table .impact-value { color: var(--app-text-solid); }
.impact-table .col-group { width: 78px; }
.impact-table .col-factor { width: 160px; }
.impact-table .col-value { width: 190px; }
.impact-table .col-change { width: 92px; }
.impact-table .col-dps { width: 92px; }
.impact-table .col-delta { width: 88px; }
.impact-table .col-stun { width: 76px; }
.impact-table .impact-unmodeled, .impact-table .impact-empty-row { color: var(--fg-3); }
.impact-table :deep(.cell-pos), .cell-pos { color: var(--c-success); }
.impact-table :deep(.cell-neg), .cell-neg { color: var(--c-danger); }
</style>
