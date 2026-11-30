<template>
  <div class="time-charts-page">
    <!-- ============ 控制面板（队伍演变标签的输入源；其余标签只吃共享 Boss / 预算 / 策展池） ============ -->
    <!-- 整块已抽组件 components/charts/TimeChartsControls.vue（2026-09-14 第三片）。
         共享控件基元在 src/styles/charts.css；boss-data-* 随组件走。 -->
    <TimeChartsControls
      v-model:main-agent-id="mainAgentId"
      v-model:selected-boss-id="selectedBossId"
      v-model:budget="budget"
      v-model:candidate-pool="candidatePool"
      v-model:auto-build="autoBuild"
      v-model:optimal-gold="optimalGold"
      :main-agent-options="mainAgentOptions"
      :boss-options="bossOptions"
      :candidate-options="candidateOptions"
      :computing="computing"
      :progress="progress"
      :result="result"
      :selected-boss="selectedBoss"
      :selected-phase="selectedPhase"
      @run="runCompute"
    />

    <!-- ============ 标签壳：一个标签一个页面组件（2026-11-30 拆分） ============ -->
    <!-- 旧版是纵向堆叠（六块图表全在一页）。本壳只保留导航与确实共享的状态：
         具体图表逻辑与布局随 timeCharts 目录下的各 tab 组件走。 -->
    <n-tabs v-model:value="activeTab" type="line" size="large" class="time-charts-tabs">
      <n-tab-pane name="timeline" tab="队伍演变">
        <TimelineTab
          :result="result"
          :selected-boss="selectedBoss"
          :period-axis="periodAxis"
        />
      </n-tab-pane>

      <!-- ============ 限定S首次UP × 版本直伤系数（倍率演算引擎静态推导，无需点计算） ============ -->
      <n-tab-pane name="directDamage" tab="限定S直伤">
        <DirectDamageTab />
      </n-tab-pane>

      <!-- ============ Chart 3：每期新角色 · 强队强度 ============ -->
      <n-tab-pane name="newCharacter" tab="每期新角色">
        <NewCharacterTab
          :boss="selectedBoss"
          :phase="selectedPhase"
          :budget="budget"
          :auto-build="autoBuild"
          :optimal-gold="optimalGold"
        />
      </n-tab-pane>

      <!-- ============ Chart 7：同槽位角色对比 ============ -->
      <n-tab-pane name="slotCompare" tab="同槽位对比">
        <SlotCompareTab
          :boss-options="bossOptions"
          :selected-boss-id="selectedBossId"
          :bosses="bossPresets"
          :budget="budget"
          :auto-build="autoBuild"
          :optimal-gold="optimalGold"
        />
      </n-tab-pane>

      <!-- ============ Chart 4：菲林经济模拟 ============ -->
      <n-tab-pane name="filmSim" tab="菲林经济模拟">
        <FilmSimTab
          :boss="selectedBoss"
          :axis-nodes="bossPeriodAxis"
          :main-agent-id="mainAgentId"
          :candidate-pool="candidatePool"
          :auto-build="autoBuild"
        />
      </n-tab-pane>

      <!-- ============ Chart 6：抽卡规划器 ============ -->
      <n-tab-pane name="pullPlanner" tab="抽卡规划">
        <PullPlannerTab :boss="selectedBoss" :bosses="bossPresets" />
      </n-tab-pane>
    </n-tabs>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { NTabs, NTabPane } from 'naive-ui'
import { useConfigStore } from '@/stores/config'
import { persistedRef } from '@/composables/persistedRef'
import { useCatalogStore } from '@/stores/catalog'
import { type TeamTimelineResult } from '@/composables/teamTimeline'
import { buildPeriodAxis, latestPhaseOf } from '@/composables/bossSchedule'
import { AGENT_RELEASE_NODE, VERSION_NODES, nodeIndexOf } from '@/data/versionTimeline'
import { TIMELINE_DEFAULT_MAIN_AGENT_ID, TIMELINE_DEFAULT_CANDIDATE_POOL } from '@/data/viewAgentDefaults'
import { datasetFromTimeline } from '@/composables/analysis/dataset'
import { publishAnalysis } from '@/composables/analysis/transfer'
import { runTeamTimelineCompute } from '@/composables/charts/chartRunners'
import { useBatchOwner } from '@/composables/batchTask'
import TimelineTab from '@/views/timeCharts/TimelineTab.vue'
import DirectDamageTab from '@/views/timeCharts/DirectDamageTab.vue'
import NewCharacterTab from '@/views/timeCharts/NewCharacterTab.vue'
import FilmSimTab from '@/views/timeCharts/FilmSimTab.vue'
import SlotCompareTab from '@/views/timeCharts/SlotCompareTab.vue'
import PullPlannerTab from '@/views/timeCharts/PullPlannerTab.vue'
import TimeChartsControls from '@/components/charts/TimeChartsControls.vue'
import type { BossPreset } from '@/types/bossPreset'

useConfigStore()
const catalogStore = useCatalogStore()

// ========== 标签导航（拆分新增：旧版六块纵向堆叠，无旧 tab id 可保） ==========
// 顺序 = 旧纵向堆叠顺序；默认 = 第一块（队伍演变）。id 是纯页面内导航态，不进 URL / localStorage。
const activeTab = ref('timeline')

// ========== 主C 选择（只列 S 级：AGENT_RELEASE_NODE 收录即 S 级） ==========
const mainAgentId = ref(TIMELINE_DEFAULT_MAIN_AGENT_ID) // 默认值见 data/viewAgentDefaults（CC-431）
const mainAgentOptions = computed(() =>
  Object.keys(AGENT_RELEASE_NODE)
    .sort((a, b) => nodeIndexOf(AGENT_RELEASE_NODE[a]) - nodeIndexOf(AGENT_RELEASE_NODE[b]))
    .map(id => ({
      value: id,
      label: `${catalogStore.agentName(id)}（${AGENT_RELEASE_NODE[id]}）`,
    })),
)

// ========== Boss（必选直选；期数概念已移除——横轴固定为主C实装起到最新） ==========
const bossPresets = ref<BossPreset[]>([])
const selectedBossId = ref('')

/** Boss 最近一次出场开打时间（倒序排列用） */
function latestBeginOf(b: BossPreset): string {
  let latest = ''
  for (const ph of b.phases) {
    if (ph.begin > latest) latest = ph.begin
  }
  return latest
}
const bossOptions = computed(() =>
  [...bossPresets.value]
    .sort((a, b) => latestBeginOf(b).localeCompare(latestBeginOf(a)))
    .map(b => ({ value: b.id, label: b.name })),
)

onMounted(async () => {
  try {
    const data = await useCatalogStore().loadBossPresets()
    bossPresets.value = data.bosses ?? []
    // 默认选最新危局 Boss（无危局期数的 Boss 不作默认）
    const withCA = bossOptions.value.filter(o => {
      const b = bossPresets.value.find(x => x.id === o.value)
      return b?.phases.some(p => p.modeType === 'critical_assault')
    })
    selectedBossId.value = withCA[0]?.value ?? bossOptions.value[0]?.value ?? ''
  } catch { /* boss 数据缺失时页面显示引导 */ }
})

const selectedBoss = computed(() => bossPresets.value.find(b => b.id === selectedBossId.value) ?? null)
/** 数值取该 Boss 的「数值期」（bossSchedule#latestPhaseOf：优先危局·困难，否则最新期；结果标题会显示所用期数） */
const selectedPhase = computed(() => (selectedBoss.value ? latestPhaseOf(selectedBoss.value) : null))

// ========== 危局期数轴（横轴：一版约 3 期、每期 ~14 天）+ 每期 Boss 排期 ==========
// 演变只看危局·普通（defense）；危局·困难（critical_assault）仅记录不作为轴依据。测试服占位期默认剔除。
const testServerVersions = computed(() => new Set(VERSION_NODES.filter(n => (n.note ?? '').includes('测试服')).map(n => n.version)))
const periodAxis = computed(() =>
  buildPeriodAxis(bossPresets.value, { testServerVersions: testServerVersions.value }),
)
/** 所选 Boss 的登场期数（从首次登场起）：横轴只算这些期，体现对抗单 Boss 的队伍成长 */
const bossPeriodAxis = computed(() => {
  const boss = selectedBoss.value
  if (!boss) return []
  return periodAxis.value.filter(p => [...p.normalBosses, ...p.criticalBosses].some(b => b.bossId === boss.id))
})

// ========== 金数 ==========
const budget = ref(6)

// ========== 候选队友策展池（localStorage 持久化；轻量速算 = 只枚举池内 C(n,2) 组合） ==========
const CANDIDATE_POOL_KEY = 'zzz-timeline-candidate-pool'
const candidatePool = persistedRef<string[]>(CANDIDATE_POOL_KEY, arr => {
  if (!Array.isArray(arr)) return undefined
  // CC-431：排除的是**当前**主 C（原写死 '1371'：换主 C 后旧池可能把主 C 自己当候选）
  const valid = arr.filter((id: unknown) => typeof id === 'string' && id !== mainAgentId.value && AGENT_RELEASE_NODE[id as string])
  return valid.length >= 2 ? valid as string[] : undefined
}, () => [...TIMELINE_DEFAULT_CANDIDATE_POOL])
const autoBuild = ref(false)
const optimalGold = ref(false)
const candidateOptions = Object.keys(AGENT_RELEASE_NODE)
  .sort((x, y) => nodeIndexOf(AGENT_RELEASE_NODE[x]) - nodeIndexOf(AGENT_RELEASE_NODE[y]))
  .map(id => ({ value: id, label: `${catalogStore.agentName(id)}（${AGENT_RELEASE_NODE[id]}）` }))

// ========== 计算 ==========
const computing = ref(false)
const progress = ref<{ pct: number; text: string } | null>(null)
const result = ref<TeamTimelineResult | null>(null)
/** 批任务归属（S4，CC-343）：重算吊销上一次，离开页面也吊销 */
const chartOwner = useBatchOwner()

async function runCompute() {
  // 校验/装配/调用已出函 composables/charts/chartRunners.ts#runTeamTimelineCompute（第一片拆分，逐字搬迁）
  await runTeamTimelineCompute({
    owner: chartOwner,
    computing, progress, result,
    boss: selectedBoss.value,
    phase: selectedPhase.value,
    mainAgentId: mainAgentId.value,
    // 横轴刻度用期号（seq，如「45」代表 69045）；只算所选 Boss 登场的期数
    axisNodes: bossPeriodAxis.value.map(p => ({ id: p.id, label: `${p.seq}`, date: p.begin })),
    candidatePool: candidatePool.value,
    budget: budget.value,
    autoBuild: autoBuild.value,
    optimalGold: optimalGold.value,
  })
  const res = result.value
  if (res) {
    const label = `${res.mainName} · ${res.bossName} · ${res.phaseLabel}`
    publishAnalysis({ id: 'timeline-damage', source: '时间图表', label, dataset: datasetFromTimeline(res, { metric: 'damage' }) })
    publishAnalysis({ id: 'timeline-hp', source: '时间图表', label: label + ' · 血量%', dataset: datasetFromTimeline(res, { metric: 'hpRatio' }) })
  }
}

</script>

<style scoped src="./timeCharts/TimeChartsPage.css"></style>
