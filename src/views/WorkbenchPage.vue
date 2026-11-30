<template>
  <div class="workbench-page">
    <n-tabs
      :value="activeTool"
      type="line"
      size="large"
      class="workbench-tabs"
      @update:value="selectTool"
    >
      <n-tab-pane
        v-for="tool in tools"
        :key="tool.key"
        :name="tool.key"
        :tab="tool.label"
      />
    </n-tabs>

    <TeamComparePage v-if="activeTool === 'teamCompare'" />
    <FreeComparePage v-else-if="activeTool === 'freeCompare'" />
    <PositionComparePage v-else-if="activeTool === 'breakerCompare'" />
    <CharIncrementPage v-else-if="activeTool === 'charIncrement'" />
    <TimeChartsPage v-else-if="activeTool === 'timeline'" />
    <section v-else class="pull-planner-tool" aria-label="抽卡规划">
      <div class="planner-context">
        <span>规划 Boss</span>
        <n-select
          v-model:value="selectedBossId"
          :options="bossOptions"
          size="small"
          filterable
          placeholder="选择 Boss"
        />
      </div>
      <PullPlannerTab :boss="selectedBoss" :bosses="bossPresets" />
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NSelect, NTabPane, NTabs } from 'naive-ui'
import { useCatalogStore } from '@/stores/catalog'
import { useUiStore } from '@/stores/ui'
import type { BossPreset } from '@/types/bossPreset'
import TeamComparePage from '@/views/TeamComparePage.vue'
import FreeComparePage from '@/views/FreeComparePage.vue'
import PositionComparePage from '@/views/PositionComparePage.vue'
import CharIncrementPage from '@/views/CharIncrementPage.vue'
import TimeChartsPage from '@/views/TimeChartsPage.vue'
import PullPlannerTab from '@/views/timeCharts/PullPlannerTab.vue'

type WorkbenchTool = 'teamCompare' | 'freeCompare' | 'breakerCompare' | 'charIncrement' | 'timeline' | 'pullPlanner'

const tools: ReadonlyArray<{ key: WorkbenchTool; label: string }> = [
  { key: 'teamCompare', label: '队伍对比' },
  { key: 'freeCompare', label: '自由对比' },
  { key: 'breakerCompare', label: '换人对比' },
  { key: 'charIncrement', label: '角色兑现' },
  { key: 'timeline', label: '时间图表' },
  { key: 'pullPlanner', label: '抽卡规划' },
]

// 旧 page key 仍然作为 URL 与 uiStore 的别名；工作台只决定挂载哪个既有页面，不接管其求值。
const pageToolAliases: Record<string, WorkbenchTool> = {
  workbench: 'teamCompare',
  teamCompare: 'teamCompare',
  freeCompare: 'freeCompare',
  breakerCompare: 'breakerCompare',
  positionCompare: 'breakerCompare',
  charIncrement: 'charIncrement',
  timeline: 'timeline',
  timeCharts: 'timeline',
  pullPlanner: 'pullPlanner',
}

function requestedTool(): WorkbenchTool | undefined {
  if (typeof window === 'undefined') return undefined
  const params = new URLSearchParams(window.location.search)
  const explicit = params.get('tool') ?? params.get('tab') ?? ''
  return pageToolAliases[explicit]
}

const uiStore = useUiStore()
const activeTool = ref<WorkbenchTool>(
  (uiStore.activeTab === 'workbench' ? requestedTool() : undefined)
  ?? requestedTool()
  ?? pageToolAliases[uiStore.activeTab]
  ?? 'teamCompare',
)

function selectTool(tool: string) {
  if (!tools.some(item => item.key === tool)) return
  activeTool.value = tool as WorkbenchTool
}

watch(activeTool, tool => {
  uiStore.activeTab = tool
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.searchParams.set('page', tool)
  // 保留所有非导航 query；旧链接若显式使用 tool/tab，则同步其值而不是留下会过期恢复的旧工具。
  if (url.searchParams.has('tool')) url.searchParams.set('tool', tool)
  if (url.searchParams.has('tab') && pageToolAliases[url.searchParams.get('tab') ?? '']) {
    url.searchParams.set('tab', tool)
  }
  window.history.replaceState(window.history.state, '', url)
}, { immediate: true })

watch(() => uiStore.activeTab, page => {
  const tool = pageToolAliases[page]
  if (tool && tool !== activeTool.value) activeTool.value = tool
})

const catalogStore = useCatalogStore()
const bossPresets = ref<BossPreset[]>([])
const selectedBossId = ref('')
const bossOptions = computed(() => bossPresets.value.map(boss => ({ value: boss.id, label: boss.name })))
const selectedBoss = computed(() => bossPresets.value.find(boss => boss.id === selectedBossId.value) ?? null)
let bossLoad: Promise<void> | undefined

async function ensureBosses(): Promise<void> {
  if (bossLoad) return bossLoad
  bossLoad = catalogStore.loadBossPresets().then(data => {
    bossPresets.value = data.bosses ?? []
    if (!bossPresets.value.some(boss => boss.id === selectedBossId.value)) {
      selectedBossId.value = bossPresets.value[0]?.id ?? ''
    }
  }).catch(() => {
    // PullPlannerChart 自带空态；Boss 数据失败不影响工作台其它工具。
    bossLoad = undefined
  })
}
watch(activeTool, tool => { if (tool === 'pullPlanner') void ensureBosses() }, { immediate: true })
</script>

<style scoped>
.workbench-tabs {
  margin-bottom: 16px;
  padding: 0 12px;
  background: var(--app-panel);
  border: 1px solid var(--app-border);
  border-radius: var(--radius-md);
}

.planner-context {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  color: var(--fg-2);
  font-size: 13px;
}

.planner-context :deep(.n-select) {
  width: min(320px, 100%);
}
</style>
