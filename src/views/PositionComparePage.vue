<template>
  <div class="position-compare">
    <n-card title="位置对比" class="compare-card">
      <p class="intro">选择队伍和对比号位。预设队使用固定基础配置，自定义队可通过配置码调整各槽位的限定金投入。</p>
      <div class="controls">
        <div class="control">
          <span class="label">对比号位</span>
          <n-select v-model:value="position" :options="positionOptions" size="small" style="width: 130px" />
        </div>
        <div class="control">
          <span class="label">Boss</span>
          <n-select v-model:value="selectedBossId" :options="bossOptions" size="small" style="width: 200px" />
        </div>
        <div class="control">
          <span class="label">期数</span>
          <n-select v-model:value="selectedPhaseId" :options="phaseOptions" size="small" style="width: 220px" />
        </div>
        <div class="control">
          <span class="label">选择队伍</span>
          <n-select
            v-model:value="presetGroupSel"
            :options="presetGroupOptionsC"
            size="small"
            style="width: 100px"
            placeholder="职业"
            title="一级分类：先选职业，再选属性，最后出队伍（2026-09-03 三级筛选）"
          />
          <n-select
            v-model:value="presetSubSel"
            :options="presetSubOptions"
            size="small"
            style="width: 100px"
            placeholder="属性"
            title="二级分类：该职业下的属性/体系"
          />
          <n-select
            v-model:value="selectedPresetIds"
            :options="presetFilteredOptions"
            multiple
            size="small"
            filterable
            max-tag-count="responsive"
            :fallback-option="presetLabelOf"
            style="width: 220px"
            title="筛选只决定下拉列出什么，不影响已经选中的队伍（可跨职业/属性勾选）"
          />
          <n-select
            v-model:value="quickPickMainC"
            :options="mainCQuickOptions"
            size="small"
            style="width: 130px"
            placeholder="按主C快选"
            title="选择主C → 勾选替换为仅含该主C的队伍（其他主C的队伍移除）"
            clearable
          />
        </div>
      </div>
      <CustomTeamsEditor v-model:selected-ids="selectedPresetIds" numbered-slots />
      <div class="controls">
        <n-button type="primary" size="small" :loading="computing" :disabled="!canRun" @click="run">
          对比
        </n-button>
        <n-button v-if="computing" size="small" @click="cancelRun">取消</n-button>
        <span v-if="computing || stage" class="batch-status" role="status">
          {{ stage }}<template v-if="progress.total > 0"> · 已完成 {{ progress.completed }} / {{ progress.total }} 队</template>
        </span>
        <span v-if="teamsWithoutPosition.length" class="hint">
          {{ teamsWithoutPosition.map(team => team.name).join('、') }} 的{{ selectedPositionLabel }}为空，跳过对比。
        </span>
      </div>
    </n-card>

    <n-card v-if="results.length > 0" class="result-card">
      <template #header>
        <div class="result-head">
          <span>贡献构成（{{ positionLabel }}视角）</span>
          <div class="sort-control">
            <span class="label">排序</span>
            <n-select v-model:value="sortKey" :options="sortOptions" size="tiny" style="width: 120px" />
          </div>
        </div>
      </template>
      <PositionCompareChart :rows="displayRows" :position-label="positionLabel" />
      <h4 class="detail-title">明细</h4>
      <ChartTable :columns="tableColumns" table-class="position-table chart-table-nowrap" align="right" dense>
          <tr v-for="r in displayRows" :key="r.presetId">
            <td>{{ r.presetName }}</td>
            <td>{{ r.agentName }}</td>
            <td>{{ r.goldCount }}</td>
            <td>{{ r.stunCount }}</td>
            <td class="num">{{ fmt(r.daze) }}</td>
            <td class="num">{{ r.dazeShare.toFixed(1) }}%</td>
            <td class="num">{{ fmt(r.totalDamage) }}</td>
            <td class="num">{{ fmt(r.selfDamage) }} <span class="pct">{{ pct(r.selfDamage, r.totalDamage) }}</span></td>
            <template v-if="hasMainRows">
              <td class="num">{{ fmt(r.buildUp) }}</td>
              <td class="num">{{ r.buildUpShare.toFixed(1) }}%</td>
              <td class="num"><template v-if="r.isMain">{{ fmt(r.directDamage) }} <span class="pct">{{ pct(r.directDamage, r.totalDamage) }}</span></template><span v-else>—</span></td>
              <td class="num"><template v-if="r.isMain">{{ fmt(r.releaseDamage) }} <span class="pct">{{ pct(r.releaseDamage, r.totalDamage) }}</span></template><span v-else>—</span></td>
              <td class="num"><template v-if="r.isMain">{{ fmt(r.disorderDamage) }} <span class="pct">{{ pct(r.disorderDamage, r.totalDamage) }}</span></template><span v-else>—</span></td>
              <td class="num"><template v-if="r.isMain">{{ fmt(r.anomalyOtherDamage) }} <span class="pct">{{ pct(r.anomalyOtherDamage, r.totalDamage) }}</span></template><span v-else>—</span></td>
            </template>
            <template v-if="hasOtherRows">
              <td class="num"><template v-if="!r.isMain">{{ fmt(r.giftDamage) }} <span class="pct">{{ pct(r.giftDamage, r.totalDamage) }}</span></template><span v-else>—</span></td>
              <td class="num"><template v-if="!r.isMain">{{ fmt(r.buffContribution) }} <span class="pct">{{ pct(r.buffContribution, r.totalDamage) }}</span></template><span v-else>—</span></td>
              <td class="num"><template v-if="!r.isMain">{{ fmt(r.otherDamage) }} <span class="pct">{{ pct(r.otherDamage, r.totalDamage) }}</span></template><span v-else>—</span></td>
            </template>
          </tr>
      </ChartTable>
      <p class="hint">
        失衡值/占比来自失衡池逐槽统计，后台自动招式（莱卡恩围猎闪反、橘福福虎威、露西、丽娜邦布、仪玄合轴等）的失衡贡献已计入。
        积蓄量/占比按「异属性赠送归接收人」口径逐槽归因（与资源池页同口径）。
        拐力提升 = 关掉该位置角色 teammate-buffs（失衡易伤/增伤/减抗等）重算的总伤差值（含拐力带来的失衡次数变化）。
        各自队伍自动匹配各自预设轴（琉音队用琉音转大轴等）。送连携 = source='gift' 行（诺姆膛温换连携/琉音好评转大等）。
      </p>
      <div class="run-save">
        <n-input v-model:value="runName" size="small" placeholder="运行名称（缺省 = 位置 + Boss）" />
        <n-button size="small" :disabled="computing" @click="saveCurrentRun">保存本次运行</n-button>
      </div>
    </n-card>

    <n-card size="small" class="saved-runs">
      <template #header>
        <div class="runs-head">
          <span>已保存运行（{{ savedRuns.length }}）</span>
          <span class="hint-inline">最多 20 条、共 1.5 MB；仅存本机</span>
          <n-button size="tiny" :disabled="savedRuns.length === 0" @click="exportSavedRuns()">导出全部</n-button>
          <n-button size="tiny" @click="fileInput?.click()">导入</n-button>
          <input ref="fileInput" type="file" accept=".json,application/json" class="file-input" @change="onImportFile" />
        </div>
      </template>
      <div v-if="runMessage" class="run-message">{{ runMessage }}</div>
      <div v-if="savedRuns.length === 0" class="empty-runs">计算后可保存输入与结果；选两条运行做 A/B 差分，也可导出 JSON 备份。</div>
      <div v-else class="runs-table-wrap">
        <table class="runs-table">
          <thead><tr><th>名称</th><th>日期</th><th>位置</th><th>行数</th><th>总伤合计</th><th>比较</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="saved in savedRuns" :key="saved.id">
              <td><n-input :value="saved.name" size="tiny" class="run-name" @update:value="renameSavedRun(saved.id, $event)" /></td>
              <td>{{ saved.createdAt.slice(0, 10) }}</td>
              <td>{{ saved.input.position + 1 }} 号位</td>
              <td>{{ saved.summary.rows }}</td>
              <td>{{ formatRunNumber(saved.summary.totalDamage) }}</td>
              <td class="run-ab">
                <label><input type="radio" name="position-run-a" :checked="compareA === saved.id" @change="compareA = saved.id" /> A</label>
                <label><input type="radio" name="position-run-b" :checked="compareB === saved.id" @change="compareB = saved.id" /> B</label>
              </td>
              <td class="run-actions">
                <n-button size="tiny" type="primary" @click="loadSavedRun(saved)">载入</n-button>
                <n-button size="tiny" @click="exportSavedRuns([saved.id])">导出</n-button>
                <n-button size="tiny" @click="removeSavedRun(saved.id)">删除</n-button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="runDiff && runA && runB" class="run-diff">
        <strong>A = {{ runA.name }} · B = {{ runB.name }}</strong>
        <div class="diff-summary">
          <span v-for="row in runDiff.summary" :key="row.key">{{ row.label }} {{ formatRunNumber(row.a) }} → {{ formatRunNumber(row.b) }}（Δ {{ formatRunDelta(row.delta) }}）</span>
        </div>
        <template v-if="runDiff.inputs.length > 0">
          <h4 class="diff-title">输入差</h4>
          <div class="runs-table-wrap"><table class="runs-table">
            <thead><tr><th>参数</th><th>A</th><th>B</th></tr></thead>
            <tbody><tr v-for="row in runDiff.inputs" :key="row.key"><td>{{ row.label }}</td><td>{{ row.a }}</td><td>{{ row.b }}</td></tr></tbody>
          </table></div>
        </template>
        <div v-else class="diff-title">输入完全一致</div>
        <template v-if="runDiff.details.length > 0">
          <h4 class="diff-title">结果差（只列变化项）</h4>
          <div class="runs-table-wrap diff-details"><table class="runs-table">
            <thead><tr><th>项目</th><th>A</th><th>B</th><th>Δ</th></tr></thead>
            <tbody><tr v-for="row in runDiff.details" :key="row.key"><td>{{ row.label }}</td><td>{{ formatRunNumber(row.a) }}</td><td>{{ formatRunNumber(row.b) }}</td><td>{{ formatRunDelta(row.delta) }}</td></tr></tbody>
          </table></div>
        </template>
      </div>
    </n-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { NCard, NSelect, NButton, NInput } from 'naive-ui'
import { usePresetTeamPicker } from '@/composables/usePresetTeamPicker'
import { useCustomTeamsStore, resolveSelectedPresets } from '@/composables/customTeams'
import CustomTeamsEditor from '@/components/CustomTeamsEditor.vue'
import { useCatalogStore } from '@/stores/catalog'
import { useBatchOwner } from '@/composables/batchTask'
import { type ComparePosition, type PositionCompareRow } from '@/composables/positionCompare'
import { useConfigStore } from '@/stores/config'
import { capturePositionCompareWorkerRequest, createPositionCompareWorkerClient } from '@/workers/positionCompareClient'
import PositionCompareChart from '@/components/charts/PositionCompareChart.vue'
import ChartTable from '@/components/charts/ChartTable.vue'
import type { BossPreset } from '@/types/bossPreset'
import {
  ANALYSIS_RUN_STORAGE_KEYS,
  buildPositionCompareRun,
  createAnalysisRunStore,
  diffComparisonRuns,
  type PositionCompareAnalysisRun,
} from '@/composables/analysisRun'

const bossPresets = ref<BossPreset[]>([])
const selectedBossId = ref('')
const selectedPhaseId = ref('')
const { selectedPresetIds, presetGroupSel, presetSubSel, presetGroupOptionsC, presetSubOptions, presetFilteredOptions, presetLabelOf, quickPickMainC, mainCQuickOptions } = usePresetTeamPicker()  // CC-482：两级筛选 + 主C快选的状态簇，与另一比较页共用
const customTeams = useCustomTeamsStore()
/** 已选 id → 队伍（预设库 + 自定义队合并解析；同 TeamComparePage，见 customTeams#resolveSelectedPresets） */
const selectedPresets = computed(() =>
  resolveSelectedPresets(selectedPresetIds.value, customTeams.defs, customTeams.toCustomPreset),
)
const results = ref<PositionCompareRow[]>([])
const computing = ref(false)
const progress = ref({ completed: 0, total: 0 })
const stage = ref('')
const position = ref<ComparePosition>(1)

/**
 * 位置选项 = **槽位号**（T180，用户口径 2026-10-16）。
 *
 * > 「位置对比中，分的职业，但是如果**多个同职业角色在同队就不能分辨了，不智能**，
 * >   希望改成**几号位的自由对比**。」
 *
 * 原按职业（主C/击破手/辅助）+ `findPositionSlot` 取**第一个**匹配槽位
 * ⇒ 全库 **28+ 支预设队含同职业重复**（如 `auto-1541-1561-1581` 三人全是 `anomaly`）时无法选后者。
 */
const positionOptions: { value: ComparePosition; label: string }[] = [
  { value: 0, label: '1 号位' },
  { value: 1, label: '2 号位' },
  { value: 2, label: '3 号位' },
]
const selectedPositionLabel = computed(() => positionOptions[position.value].label)
const positionLabel = computed(() => positionOptions[results.value[0]?.position ?? position.value].label)
const hasMainRows = computed(() => results.value.some(row => row.isMain))
const hasOtherRows = computed(() => results.value.some(row => !row.isMain))
const eligiblePresets = computed(() => selectedPresets.value.filter(team => team.team[position.value]))
const teamsWithoutPosition = computed(() => selectedPresets.value.filter(team => !team.team[position.value]))

type SortKey = 'order' | 'damage' | 'daze' | 'buildUp'
const sortKey = ref<SortKey>('order')
const sortOptions: Array<{ value: SortKey; label: string }> = [
  { value: 'order', label: '选择顺序' },
  { value: 'damage', label: '总伤' },
  { value: 'daze', label: '失衡占比' },
  { value: 'buildUp', label: '积蓄占比' },
]
/** 显示顺序（图与表共用；不改 results 本身，切换排序不重算） */
const displayRows = computed(() => {
  const rows = [...results.value]
  if (sortKey.value === 'order') return rows
  const field = sortKey.value === 'damage' ? 'totalDamage' : sortKey.value === 'daze' ? 'dazeShare' : 'buildUpShare'
  return rows.sort((a, b) => b[field] - a[field])
})

/** 明细表列：主C/非主C两套；表头从 markup 移到数据，单元格仍由 slot 给 */
const tableColumns = computed(() => {
  const cols = [
    { key: 'preset', label: '队伍' },
    { key: 'agent', label: positionLabel.value },
    { key: 'gold', label: '限定金' },
    { key: 'stun', label: '失衡次数' },
    { key: 'daze', label: '失衡值' },
    { key: 'dazeShare', label: '失衡占比' },
    { key: 'total', label: '总伤' },
    { key: 'self', label: '自身伤害' },
  ]
  if (hasMainRows.value) {
    cols.push(
      { key: 'buildUp', label: '积蓄量' },
      { key: 'buildUpShare', label: '积蓄占比' },
      { key: 'direct', label: '直伤' },
      { key: 'release', label: '异放' },
      { key: 'disorder', label: '紊乱' },
      { key: 'anomaly', label: '其他异常' },
    )
  }
  if (hasOtherRows.value) {
    cols.push(
      { key: 'gift', label: '送连携/赠送' },
      { key: 'buff', label: '拐力提升(差分)' },
      { key: 'other', label: '其他' },
    )
  }
  return cols
})

// ---------- 已保存运行：显式保存，载入只恢复本页输入与结果 ----------
const runStore = createAnalysisRunStore<PositionCompareAnalysisRun>(undefined, {
  kind: 'position-compare',
  storageKey: ANALYSIS_RUN_STORAGE_KEYS['position-compare'],
})
const savedRuns = ref<PositionCompareAnalysisRun[]>([])
const runMessage = ref<string | null>(null)
const runName = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const compareA = ref<string | null>(null)
const compareB = ref<string | null>(null)
const runA = computed(() => savedRuns.value.find(run => run.id === compareA.value) ?? null)
const runB = computed(() => savedRuns.value.find(run => run.id === compareB.value) ?? null)
const runDiff = computed(() => runA.value && runB.value && runA.value.id !== runB.value.id
  ? diffComparisonRuns(runA.value, runB.value)
  : null)

function saveCurrentRun() {
  const boss = selectedBoss.value
  const phase = selectedPhase.value
  if (results.value.length === 0 || !boss || !phase) return
  const name = runName.value.trim() || selectedPositionLabel.value + ' · ' + boss.name
  const saved = buildPositionCompareRun(name, {
    presets: eligiblePresets.value.map(preset => ({ id: preset.id, name: preset.name })),
    bossId: boss.id,
    bossLabel: boss.name,
    phaseId: phase.phaseId,
    phaseLabel: phase.label + ' · ' + phase.stageName,
    position: position.value,
  }, results.value)
  const res = runStore.add(saved)
  savedRuns.value = res.runs
  runMessage.value = res.ok
    ? '已保存「' + saved.name + '」' + (res.evicted ? '（淘汰最旧 ' + res.evicted + ' 条）' : '')
    : res.error
  if (res.ok) runName.value = ''
}

function loadSavedRun(saved: PositionCompareAnalysisRun) {
  owner.cancel()
  selectedPresetIds.value = saved.input.presets.map(preset => preset.id)
  position.value = saved.input.position
  selectedBossId.value = saved.input.bossId
  selectedPhaseId.value = saved.input.phaseId
  // watch(flush: sync) 会在输入变化时清旧结果，所以结果必须最后恢复。
  results.value = saved.result
  sortKey.value = 'order'
  stage.value = '已载入保存运行'
  const missing = saved.input.presets.length - selectedPresets.value.length
  runMessage.value = '已载入「' + saved.name + '」（输入与结果；点「对比」才重算）'
    + (missing > 0 ? '；有 ' + missing + ' 支原队伍当前不存在，已保存结果仍可查看' : '')
}

function renameSavedRun(id: string, name: string) {
  const res = runStore.rename(id, name)
  savedRuns.value = res.runs
  runMessage.value = res.ok ? null : res.error
}

function removeSavedRun(id: string) {
  const res = runStore.remove(id)
  savedRuns.value = res.runs
  runMessage.value = res.ok ? null : res.error
}

function exportSavedRuns(ids?: string[]) {
  const blob = new Blob([runStore.exportRuns(ids)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'position-compare-runs-' + new Date().toISOString().slice(0, 10) + '.json'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const res = runStore.importRuns(await file.text())
    savedRuns.value = res.runs
    runMessage.value = res.ok
      ? '已导入 ' + (res.imported ?? 0) + ' 条运行' + (res.migratedFrom ? '（从 v' + res.migratedFrom + ' 迁移）' : '')
      : res.error
  } catch (e) {
    runMessage.value = '读取导入文件失败：' + (e instanceof Error ? e.message : String(e))
  }
}

function formatRunNumber(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '—' : Math.round(value).toLocaleString()
}

function formatRunDelta(value: number | null): string {
  return value === null ? '—' : (value > 0 ? '+' : '') + formatRunNumber(value)
}

onMounted(async () => {
  const stored = runStore.load()
  savedRuns.value = stored.runs
  if (!stored.ok) runMessage.value = stored.error
  try {
    const data = await useCatalogStore().loadBossPresets()
    bossPresets.value = data.bosses ?? []
    if (bossPresets.value.length > 0) selectedBossId.value = bossPresets.value[0].id
  } catch { /* 忽略 */ }
})

const selectedBoss = computed(() => bossPresets.value.find(b => b.id === selectedBossId.value) ?? null)
const bossOptions = computed(() => bossPresets.value.map(b => ({ value: b.id, label: b.name })))
const phaseOptions = computed(() =>
  (selectedBoss.value?.phases ?? []).map(p => ({ value: p.phaseId, label: `${p.label} · ${p.stageName}` })),
)
const selectedPhase = computed(() =>
  selectedBoss.value?.phases.find(p => p.phaseId === selectedPhaseId.value)
  ?? selectedBoss.value?.phases[0] ?? null,
)
const canRun = computed(() => eligiblePresets.value.length >= 1 && selectedBoss.value && selectedPhase.value)

/** 批任务归属（S4，CC-343）：重算吊销上一次，离开页面也吊销 */
const owner = useBatchOwner()
const workerClient = createPositionCompareWorkerClient()
watch([position, selectedPresets, selectedBoss, selectedPhase], () => {
  owner.cancel()
  results.value = []
  progress.value = { completed: 0, total: 0 }
  stage.value = ''
}, { flush: 'sync' })

async function run() {
  if (!canRun.value) return
  const presets = eligiblePresets.value
  const selectedPosition = position.value
  const boss = selectedBoss.value!
  const phase = selectedPhase.value!
  const run = owner.start()
  computing.value = true
  progress.value = { completed: 0, total: presets.length }
  stage.value = '正在加载数据'
  try {
    // useResourceCalc 的 load 是 fire-and-forget：先显式等 catalog/teammateBuffs 就绪，
    // 否则 teammateBuffGroups 为空 → 面板缺拐力 → 差分恒 0（此前页面显示拐力 0 的根因）
    const catalog = useCatalogStore()
    await catalog.load()
    await catalog.loadTeammateBuffs()
    if (run.signal.aborted) return
    const payload = capturePositionCompareWorkerRequest(
      useConfigStore(), catalog, presets, boss, phase, selectedPosition,
    )
    const res = await workerClient.run(payload, {
      signal: run.signal,
      onProgress: next => run.commit(() => {
        progress.value = { completed: next.completed, total: next.total }
        stage.value = next.stage
      }),
    })
    run.commit(() => {
      results.value = res
      stage.value = '计算完成'
    })
  } catch (error) {
    if ((error as Record<string, unknown> | null)?.name !== 'AbortError') run.commit(() => {
      stage.value = '计算失败：' + (error instanceof Error ? error.message : String(error))
    })
  } finally {
    run.commit(() => { computing.value = false })
  }
}

function cancelRun() {
  if (!computing.value) return
  owner.cancel()
  stage.value = '已取消'
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString()
}
function pct(part: number, total: number): string {
  if (total <= 0) return ''
  return `(${((part / total) * 100).toFixed(1)}%)`
}
</script>

<style scoped>
.position-compare {
  padding: 16px;
  max-width: 1200px;
  margin: 0 auto;
}
.controls {
  display: flex;
  gap: 16px;
  align-items: center;
  flex-wrap: wrap;
}
.intro {
  font-size: 13px;
  color: var(--fg-2);
  line-height: 1.8;
  margin: 0 0 12px;
  padding: 10px 12px;
  background: var(--wa-40);
  border-radius: 6px;
}
.control {
  display: flex;
  align-items: center;
  gap: 6px;
}
.label {
  font-size: 13px;
  color: #888;
  white-space: nowrap;
}
.result-card {
  margin-top: 16px;
}
.result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.sort-control {
  display: flex;
  align-items: center;
  gap: 6px;
}
.detail-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--fg-2);
  margin: 0 0 8px;
}
.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.pct {
  color: #888;
  font-size: 12px;
  margin-left: 4px;
}
.batch-status {
  font-size: 12px;
  color: var(--fg-2);
  font-variant-numeric: tabular-nums;
}
.hint {
  font-size: 12px;
  color: #888;
  margin-top: 12px;
  line-height: 1.6;
}
.run-save {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}
.run-save .n-input { max-width: 280px; }
.saved-runs { margin-top: 16px; }
.runs-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.hint-inline { font-size: 12px; color: var(--fg-2); }
.file-input { display: none; }
.run-message { margin-bottom: 8px; font-size: 12px; color: var(--app-primary); white-space: pre-wrap; }
.empty-runs { font-size: 12px; color: var(--fg-2); }
.runs-table-wrap { overflow: auto; }
.runs-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.runs-table th, .runs-table td { padding: 5px 6px; text-align: left; border-bottom: 1px solid var(--app-border); }
.run-name { min-width: 140px; }
.run-ab, .run-actions { white-space: nowrap; }
.run-ab label { margin-right: 6px; cursor: pointer; }
.run-actions .n-button { margin-right: 4px; }
.run-diff { margin-top: 12px; }
.diff-summary { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 8px; font-size: 12px; }
.diff-title { margin: 10px 0 4px; font-size: 12px; color: var(--fg-2); }
.diff-details { max-height: 420px; }
</style>
