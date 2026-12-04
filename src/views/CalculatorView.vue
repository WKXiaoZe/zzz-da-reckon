<template>
  <div class="calc-root">
    <!-- 顶部导航 -->
    <AppHeader />

    <!-- 用户目标导航：四个一级桶；AppHeader 只保留品牌、设置、日志与主题工具。 -->
    <nav class="goal-navigation" aria-label="用户目标导航">
      <n-tabs
        :value="activeGoal"
        type="line"
        size="large"
        class="goal-tabs"
        @update:value="selectGoal"
      >
        <n-tab-pane v-for="goal in goals" :key="goal.key" :name="goal.key" :tab="goal.label" />
      </n-tabs>
      <n-tabs
        v-if="activeGoal !== 'workbench'"
        :value="uiStore.activeTab"
        type="line"
        class="goal-page-tabs"
        @update:value="selectPage"
      >
        <n-tab-pane
          v-for="page in currentGoal.pages"
          :key="page.key"
          :name="page.key"
          :tab="page.label"
        />
      </n-tabs>
    </nav>

    <!-- 内容区域 -->
    <div class="calc-content" :data-startup-status="contentStatus">
      <n-spin :show="contentStatus === 'loading'">
        <template v-if="contentStatus === 'error'">
          <n-alert type="error" title="启动数据加载失败" style="margin: 20px">
            <p>{{ contentError }}</p>
            <p>依赖未就绪，暂不开放编辑和完整计算。重试不会覆盖已有配置。</p>
            <n-button type="primary" size="small" @click="retry">重试加载</n-button>
          </n-alert>
        </template>

        <template v-else-if="contentStatus === 'ready'">
          <component :is="currentPage" />
        </template>

        <template v-else>
          <div class="loading-placeholder">
            <n-spin size="small" />
            <span>正在加载目录、队友 Buff、配装推荐与角色机制…</span>
          </div>
        </template>
      </n-spin>
    </div>

    <!--
      便携记录小窗：**渲染在 pageMap 之外** ⇒ 切页签不重挂（用户口径「操作页改、小窗实时看」）。
      读数来源 = 本视图的应用级 calc 实例（经 props 传入）。⚠ 小窗内**不得**再调 useResourceCalc()：
      每次调用新建一整套 computed 图，r705 事故实测让页面每次状态变化整条管线跑两遍（重队 430–506ms）。
      引擎级最贵的 calcOutput 自 r707 起跨实例共享记忆化 ⇒ 这里多出的实例不额外求值外层不动点。
    -->
    <RecordWindow v-if="contentStatus === 'ready'" :calc="calc" :hp="enemyHp" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch, defineAsyncComponent, h, type AsyncComponentLoader, type Component } from 'vue'
import { NSpin, NAlert, NButton, NTabs, NTabPane } from 'naive-ui'
import { useUiStore } from '@/stores/ui'
import { useConfigStore } from '@/stores/config'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { useTimeWeightAutoAllocation } from '@/composables/timeWeightAllocation'
import { useCalculatorStartup } from '@/composables/calculatorStartup'
import { ensureAgentMechanics } from '@/mechanics'
import AppHeader from '@/components/AppHeader.vue'
import RecordWindow from '@/components/RecordWindow.vue'

const uiStore = useUiStore()
const configStore = useConfigStore()
const { status: startupStatus, error: startupError, start } = useCalculatorStartup()

// 换队是同步 store 写入、角色代码是异步取码：先用 sync watch 关内容门，再 await 当前队。
// revision 丢弃慢请求的旧完成态，快速连续换队时只有最后一队能把页面重新打开。
const mechanicsStatus = ref<'loading' | 'ready' | 'error'>('loading')
const mechanicsError = ref<string | null>(null)
let mechanicsRevision = 0
async function ensureCurrentTeamMechanics(): Promise<boolean> {
  const revision = ++mechanicsRevision
  mechanicsStatus.value = 'loading'
  mechanicsError.value = null
  try {
    await ensureAgentMechanics(configStore.team.map(member => member.agentId))
    if (revision === mechanicsRevision) mechanicsStatus.value = 'ready'
    return true
  } catch (cause: unknown) {
    if (revision === mechanicsRevision) {
      mechanicsStatus.value = 'error'
      mechanicsError.value = cause instanceof Error ? cause.message : '角色机制加载失败，请重试'
    }
    return false
  }
}
watch(
  () => configStore.team.map(member => member.agentId),
  () => { void ensureCurrentTeamMechanics() },
  { immediate: true, flush: 'sync' },
)

const contentStatus = computed<'loading' | 'ready' | 'error'>(() => {
  if (startupStatus.value === 'error' || mechanicsStatus.value === 'error') return 'error'
  if (startupStatus.value === 'ready' && mechanicsStatus.value === 'ready') return 'ready'
  return 'loading'
})
const contentError = computed(() => mechanicsError.value ?? startupError.value)
async function retry(): Promise<void> {
  await Promise.all([start(), ensureCurrentTeamMechanics()])
}

/**
 * 应用级资源计算实例：记录小窗的读数来源（经 props 传给小窗）。
 * ⚠ 小窗**不自己调** `useResourceCalc()`（r705：自建第二个实例 ⇒ 整条管线跑两遍）。
 * 最贵的 calcOutput 自 r707 起跨实例共享记忆化 ⇒ 页面各自的实例不额外付外层不动点。
 */
const calc = useResourceCalc()
/** Boss 血量比指标的入参（引擎里没有这个量，见 freeCompare/metrics.ts#MetricEnv） */
const enemyHp = computed(() => configStore.enemy.hp)

// 平A池权重·分配策略**三态**（用户裁决）：'static' 不跑（静态/手填权重）/ 'balanced' 默认＝边际均衡（B，
// ≈3 倍求值）/ 'joint' ＝多杠杆联合（C，更慢）。必须在「计算外侧」——策略要读伤害做有限差分，
// 放进响应式计算会递归（见 timeWeightAllocation.ts）。
useTimeWeightAutoAllocation()

/** 懒加载占位：快页面（<120ms）不闪 loading，慢页面显示小圈 */
const PageLoading = {
  render: () =>
    h('div', { style: 'display:flex;align-items:center;justify-content:center;padding:40px;min-height:200px' }, [
      h(NSpin, { size: 'small' }),
    ]),
}

const lazyPage = (loader: AsyncComponentLoader<Component>) =>
  defineAsyncComponent({ loader, loadingComponent: PageLoading, delay: 120 })

// 默认页也复用既有异步门（不是重做 14 个已懒页面）：启动 ensure 与默认页代码可并行取。
const TeamConfigPage = lazyPage(() => import('@/views/TeamConfigPage.vue'))

const pageMap: Record<string, Component> = {
  team: TeamConfigPage,
  attribute: lazyPage(() => import('@/views/AttributeConfigPage.vue')),
  resource: lazyPage(() => import('@/views/ResourcePage.vue')),
  result: lazyPage(() => import('@/views/ResultPage.vue')),
  resourceUtilization: lazyPage(() => import('@/views/ResourceUtilizationPage.vue')),
  stunAxis: lazyPage(() => import('@/views/StunAxisPage.vue')),
  axisSequenceCompare: lazyPage(() => import('@/views/AxisSequenceComparePage.vue')),
  teamCompare: lazyPage(() => import('@/views/TeamComparePage.vue')),
  interactionSweep: lazyPage(() => import('@/views/InteractionSweepPage.vue')),
  breakerCompare: lazyPage(() => import('@/views/PositionComparePage.vue')),
  freeCompare: lazyPage(() => import('@/views/FreeComparePage.vue')),
  timeline: lazyPage(() => import('@/views/TimeChartsPage.vue')),
  manualBoard: lazyPage(() => import('@/views/ManualBoardPage.vue')),
  multiplierCoeff: lazyPage(() => import('@/views/MultiplierCoeffPage.vue')),
  attributeLedger: lazyPage(() => import('@/views/AttributeLedgerPage.vue')),
  upliftAnalysis: lazyPage(() => import('@/views/UpliftAnalysisPage.vue')),
  runArchive: lazyPage(() => import('@/views/RunArchivePage.vue')),
  charIncrement: lazyPage(() => import('@/views/CharIncrementPage.vue')),
  bossHp: lazyPage(() => import('@/views/BossHpInflationPage.vue')),
  agentProfile: lazyPage(() => import('@/views/AgentProfilePage.vue')),
  workbench: lazyPage(() => import('@/views/WorkbenchPage.vue')),
  // 旧入口别名：不改 key、不丢 query，统一由工作台内部选择对应工具。
  positionCompare: lazyPage(() => import('@/views/WorkbenchPage.vue')),
  timeCharts: lazyPage(() => import('@/views/WorkbenchPage.vue')),
  pullPlanner: lazyPage(() => import('@/views/WorkbenchPage.vue')),
}

type GoalKey = 'calculate' | 'loadout' | 'review' | 'workbench'
type PageKey = keyof typeof pageMap

const goals: ReadonlyArray<{
  key: GoalKey
  label: string
  pages: ReadonlyArray<{ key: PageKey; label: string }>
}> = [
  {
    key: 'calculate',
    label: '计算',
    pages: [
      { key: 'stunAxis', label: '失衡轴' },
      { key: 'axisSequenceCompare', label: '轴对比' },
      { key: 'resourceUtilization', label: '资源利用率' },
      { key: 'interactionSweep', label: '交互扫描' },
      { key: 'resource', label: '倍率表' },
      { key: 'multiplierCoeff', label: '倍率系数记录' },
    ],
  },
  {
    key: 'loadout',
    label: '配装',
    pages: [
      { key: 'team', label: '队伍配置' },
      { key: 'attribute', label: '属性配置' },
    ],
  },
  {
    key: 'review',
    label: '复盘',
    pages: [
      { key: 'result', label: '资源池' },
      { key: 'upliftAnalysis', label: '收益分析' },
      { key: 'attributeLedger', label: '属性贡献账' },
      { key: 'runArchive', label: '实战复盘' },
      { key: 'agentProfile', label: '代理人六维' },
      { key: 'bossHp', label: '血量膨胀' },
      { key: 'manualBoard', label: '人工记录板' },
    ],
  },
  { key: 'workbench', label: '对比与规划', pages: [] },
]

const workbenchPages = new Set<PageKey>([
  'workbench', 'teamCompare', 'freeCompare', 'breakerCompare', 'positionCompare',
  'timeline', 'timeCharts', 'charIncrement', 'pullPlanner',
])
const goalByPage = new Map<PageKey, GoalKey>()
for (const goal of goals) {
  for (const page of goal.pages) goalByPage.set(page.key, goal.key)
}
for (const page of workbenchPages) goalByPage.set(page, 'workbench')

const activeGoal = computed<GoalKey>(() => goalByPage.get(uiStore.activeTab) ?? 'loadout')
const currentGoal = computed(() => goals.find(goal => goal.key === activeGoal.value) ?? goals[1])

function selectGoal(goal: string) {
  const target = goals.find(item => item.key === goal)
  if (!target) return
  uiStore.activeTab = target.key === 'workbench' ? 'teamCompare' : target.pages[0]?.key ?? 'team'
}

function selectPage(page: string) {
  if (pageMap[page]) uiStore.activeTab = page
}

// 书签与刷新恢复：接受原 page key（page/view/tab 三种旧写法），其余 query 与 hash 原样保留。
if (typeof window !== 'undefined') {
  const params = new URLSearchParams(window.location.search)
  const requested = params.get('page') ?? params.get('view') ?? params.get('tab') ?? ''
  if (pageMap[requested]) uiStore.activeTab = requested
}

watch(() => uiStore.activeTab, tab => {
  if (typeof window === 'undefined' || !pageMap[tab]) return
  const url = new URL(window.location.href)
  url.searchParams.set('page', tab)
  if (url.searchParams.has('view')) url.searchParams.set('view', tab)
  if (url.searchParams.has('tab') && pageMap[url.searchParams.get('tab') ?? '']) {
    url.searchParams.set('tab', tab)
  }
  window.history.replaceState(window.history.state, '', url)
}, { immediate: true })

const currentPage = computed(() => {
  if (workbenchPages.has(uiStore.activeTab)) return pageMap.workbench
  return pageMap[uiStore.activeTab] ?? TeamConfigPage
})

// 完整依赖成功前不挂编辑页；重试复用同一入口，默认队伍的防覆写由 config store 自身保证。
onMounted(() => { void start() })
</script>

<style scoped>
.calc-root {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--app-bg, #0f0f12);
}

.calc-root :deep(.app-header) {
  justify-content: space-between;
}

.calc-root :deep(.app-header .header-center) {
  display: none;
}

.goal-navigation {
  position: sticky;
  top: 60px;
  z-index: var(--z-sticky);
  padding: 0 24px;
  background: var(--app-header-bg);
  border-bottom: 1px solid var(--app-border);
  backdrop-filter: blur(10px);
}

.goal-tabs {
  --n-tab-font-size: 15px;
}

.goal-page-tabs {
  --n-tab-font-size: 13px;
}

.calc-content {
  flex: 1;
  max-width: 1400px;
  width: 100%;
  margin: 0 auto;
  padding: 18px 24px 32px;
}

.loading-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 80px 0;
  color: var(--wa-500);
  font-size: 14px;
}

@media (max-width: 768px) {
  .goal-navigation {
    padding: 0 10px;
  }

  .calc-content {
    padding: 12px 10px 24px;
  }
}
</style>