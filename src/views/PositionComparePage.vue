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
    </n-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { NCard, NSelect, NButton } from 'naive-ui'
import { usePresetTeamPicker } from '@/composables/usePresetTeamPicker'
import { useCustomTeamsStore, resolveSelectedPresets } from '@/composables/customTeams'
import CustomTeamsEditor from '@/components/CustomTeamsEditor.vue'
import { useCatalogStore } from '@/stores/catalog'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { useBatchOwner } from '@/composables/batchTask'
import { computePositionCompare, type ComparePosition, type PositionCompareRow } from '@/composables/positionCompare'
import PositionCompareChart from '@/components/charts/PositionCompareChart.vue'
import ChartTable from '@/components/charts/ChartTable.vue'
import type { BossPreset } from '@/types/bossPreset'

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

onMounted(async () => {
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
    const res = await withAnalysisScenario(scenario => computePositionCompare(scenario, presets, boss, phase, {
      position: selectedPosition,
      signal: run.signal,
      onProgress: next => run.commit(() => {
        progress.value = { completed: next.completed, total: next.total }
        stage.value = next.stage
      }),
    }))
    if (!run.signal.aborted) run.commit(() => {
      results.value = res
      stage.value = '计算完成'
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
</style>
