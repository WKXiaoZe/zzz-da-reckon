<template>
<n-card size="small" :bordered="true">
  <template #header>
    抽卡规划器 · 危局最优策略
    <span class="chart-subtitle">从起点节点、每版本 {{ PLANNER_FILM }}/菲林收入出发，beam search 规划限定卡抽取（本体/专武/满配阶梯，首 UP 窗口唯一），每期 3 Boss × 9 人不重叠组队最大化危局总分；卡价值 = VCG 反事实差分（禁用重规划的分数损失）</span>
  </template>
  <template #header-extra>
    <div class="chart3-actions">
      <n-select v-model:value="ppPreset" :options="ppPresetOptions" size="small" style="width: 170px" />
      <n-select v-model:value="ppStartDate" :options="ppStartOptions" size="small" style="width: 130px" filterable />
      <n-button size="small" type="primary" :loading="ppComputing" @click="runPlanner">
        {{ ppResult ? '重新规划' : '规划' }}
      </n-button>
      <n-button v-if="ppComputing" size="small" @click="cancelPlanner">取消</n-button>
    </div>
  </template>

  <!-- 参数 -->
  <div class="sim-controls">
    <div class="ctl-field">
      <span class="ctl-label">起点银行（菲林）</span>
      <n-input-number v-model:value="ppInitialBank" :min="0" :max="500000" :step="5000" size="small" style="width: 120px" />
    </div>
    <div class="ctl-field">
      <span class="ctl-label">每版本菲林（默认 25000）</span>
      <n-input-number v-model:value="ppFilmPerVersion" :min="0" :max="100000" :step="1000" size="small" style="width: 120px" />
    </div>
    <div class="ctl-field">
      <span class="ctl-label">beam 宽度</span>
      <n-input-number v-model:value="ppBeamWidth" :min="1" :max="16" size="small" style="width: 80px" />
    </div>
    <div class="ctl-field">
      <span class="ctl-label">规划期数上限（0=全部）</span>
      <n-input-number v-model:value="ppMaxPeriods" :min="0" :max="47" size="small" style="width: 110px" />
    </div>
    <div class="ctl-field">
      <label class="ctl-check">
        <input v-model="ppWithVcg" type="checkbox" />
        VCG 卡价值归因（每卡一次重规划，慢）
      </label>
    </div>
    <div class="ctl-field">
      <label class="ctl-check">
        <input v-model="ppWithLns" type="checkbox" />
        DC-LNS 精修（依赖引导大邻域搜索，补窄 beam 的漏）
      </label>
    </div>
    <div class="ctl-field ctl-hint">
      <span class="ctl-label">口径：分数 = 分段线性伤害分（0~60000，非线性——前段血值分多）；操作分是附加分、与强度无关，已剔除。
        限定卡首 UP 窗口唯一可购（复刻不建模）；购买阶梯 = 本体 15000 → 专武 10000 → 满配增量 130000。
        贬值内生（每期 Boss 血量/抗性数据驱动，无折现参数）。
        首次规划可能需要数分钟。调整预算后，同一房间、同一档位的队伍可以复用已算排名。</span>
    </div>
  </div>

  <PullPlannerHoldingsEditor
    v-if="ppPreset === 'custom'"
    v-model="ppCustomHoldings"
    :cards="ppCustomCards"
    :name-of="agentName"
    :disabled="ppComputing"
  />

  <div v-if="ppComputing || ppProgress" class="chart-progress">
    <n-progress type="line" :percentage="Math.round((ppProgress?.pct ?? 0) * 100)" :show-indicator="false" :height="6" />
    <span class="progress-text">{{ ppProgress?.text ?? '' }}</span>
  </div>

  <template v-if="ppResult">
    <!-- 结果摘要 -->
    <div class="pv-summary">
      <span>规划 {{ ppResult!.plan.steps.length }} 期 · 总分 {{ fmt(ppResult!.plan.totalScore, 0) }}（均值 {{ fmt(ppResult!.plan.totalScore / Math.max(1, ppResult!.plan.steps.length), 0) }}/期）</span>
      <span>持有 {{ Object.keys(ppResult!.plan.holdings).filter(k => ppResult!.plan.holdings[k] > 0).length }} 张限定 · 累计花费 {{ compact(ppResult!.plan.totalSpent) }} 菲林 · 终态银行 {{ compact(ppResult!.plan.finalBank) }}</span>
      <span v-if="ppResultCustomHoldings">起点：自定义持有（{{ ppResultCustomHeldCount }} 张限定，其余卡均未持有）</span>
      <!--
        精修读数 = **两个目标各一列**（主目标分数 / 次目标花费）。
        ⚠ 只印分数会误导：「同分但更省」的采纳让分数一字不变，读者会以为精修没生效。
      -->
      <span v-if="ppResult!.lns" class="pp-lns-gain">
        DC-LNS：beam {{ fmt(ppResult!.basePlan.totalScore, 0) }} → {{ fmt(ppResult!.plan.totalScore, 0) }} 分
        <template v-if="ppLnsSpentSaving">· 省 {{ compact(ppLnsSpentSaving) }} 菲林</template>
        （{{ ppResult!.lns.accepted }}/{{ ppResult!.lns.repairs }} 轮采纳）·
        求值 {{ ppResult!.lns.evaluations }} 次（剪枝 {{ ppResult!.lns.pruned }}）
      </span>
      <span v-if="ppResult!.stats">引擎求值 {{ ppResult!.stats.evaluations }} 次（整房命中 {{ ppResult!.stats.cacheHits }}，主位排名命中 {{ ppResult!.stats.rankingHits }}）· 耗时 {{ (ppResult!.stats.durationMs / 1000).toFixed(1) }}s</span>
    </div>

    <!-- 泳道图例（点击显隐；泳道各自 y 固定，隐藏后留空位而不重排——避免开关一下整张图跳动） -->
    <ChartLegend
      :items="ppLegendItems"
      :is-visible="ppLegend.isVisible"
      hint="点图例显隐泳道"
      show-all
      @toggle="ppLegend.toggle"
      @show-all="ppLegend.showAll"
    />

    <!-- 策略甘特：期数 × 购买/队伍 -->
    <div class="timeline-wrap pp-plot">
      <svg data-chart-root="pull-planner" :viewBox="`0 0 ${svgW} ${ppSvgH}`" class="timeline-svg">
        <!-- 期刻度 -->
        <g v-for="t in ppXTicks" :key="'ppx' + t.index">
          <line :x1="ppX(t.index)" :y1="ppPadT - 6" :x2="ppX(t.index)" :y2="ppSvgH - ppXLabelH" class="grid-line" />
          <text data-chart-axis="x-tick" :x="ppX(t.index)" :y="ppSvgH - 8" text-anchor="middle" class="axis-label x-label">{{ t.label }}</text>
        </g>
        <!-- 购买泳道 -->
        <template v-if="ppLegend.isVisible('purchase')">
        <text data-chart-axis="lane-title" :x="ppLabelW - 6" :y="ppPadT + 8" text-anchor="end" class="lane-label">购买</text>
        <g v-for="(st, i) in ppResult.plan.steps" :key="'ppp' + i">
          <rect
            v-for="(p, j) in st.purchases"
            :key="j"
            :x="ppX(i) - 9"
            :y="ppPadT - 6 + j * 14"
            :width="18" :height="12" rx="3"
            :fill="colorOf(p.agentId)"
            class="pp-purchase"
          >
            <title>{{ st.periodLabel }}：{{ agentName(p.agentId) }} {{ ppTierLabel(p.tier) }}（−{{ p.cost }} 菲林）</title>
          </rect>
          <text data-chart-label data-chart-label-kind="value" v-if="st.purchases.length > 0" :x="ppX(i)" :y="ppPadT + 30" text-anchor="middle" class="pp-purchase-label">
            {{ st.purchases.map(p => agentName(p.agentId)).join('/') }}
          </text>
        </g>
        </template>
        <!-- 分数折线（期总分 + 累计） -->
        <template v-if="ppLegend.isVisible('score')">
        <text data-chart-axis="lane-title" :x="ppLabelW - 6" :y="ppScoreY(0) + 4" text-anchor="end" class="lane-label">期分</text>
        <polyline :points="ppScoreLine" class="pp-score-line" />
        <g v-for="(pt, i) in ppScorePts" :key="'pps' + i">
          <circle :cx="pt.x" :cy="pt.y" r="3" fill="var(--app-primary)" class="trend-point">
            <title>{{ pt.label }}：{{ fmt(pt.score, 0) }} 分</title>
          </circle>
        </g>
        </template>
        <!-- 三队伍泳道（当期 3 Boss 的选队） -->
        <template v-for="(lane, li) in ppVisibleTeamLanes" :key="'pptl' + li">
          <text data-chart-axis="lane-title" :x="ppLabelW - 6" :y="lane.y + 10" text-anchor="end" class="lane-label">房{{ lane.roomNo }}</text>
          <g v-for="(cell, i) in lane.cells" :key="i">
            <rect
              :x="ppX(i) - ppCellW / 2" :y="lane.y" :width="ppCellW - 1" :height="lane.h"
              :fill="cell.empty ? 'var(--wa-30)' : 'rgba(99, 179, 237, 0.13)'"
              class="lane-cell"
            >
              <title>{{ cell.title }}</title>
            </rect>
            <text data-chart-label data-chart-label-kind="value" v-if="!cell.empty" :x="ppX(i)" :y="lane.y + lane.h / 2 + 3" text-anchor="middle" class="lane-text pp-team-text">
              {{ cell.text }}
            </text>
          </g>
        </template>
      </svg>
    </div>

    <!-- VCG 台账 -->
    <div v-if="ppResult.values.length > 0" class="table-wrap pp-values">
      <table class="tl-table">
        <thead>
          <tr>
            <th>卡</th>
            <th>VCG 价值（分）</th>
            <th>禁用后总分</th>
            <th>规划终态档位</th>
            <th>该卡实际投入</th>
            <th>折算（分/万菲林）</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="v in ppTopValues"
            :key="v.agentId"
            :class="{ 'pv-sel-row': v.value > 0 && v.tierInPlan > 0, 'pp-inconsistent': v.searchInconsistent }"
            :title="v.searchInconsistent
              ? `⚠ 搜索不自洽：禁购该卡后重规划反而高 ${fmt(-v.rawGap, 0)} 分（beam 宽度 ${ppBeamWidth} 偏窄）。此行的 0 是搜索上限，不代表该卡完全下位——请加大 beam 宽度重算。`
              : (v.value === 0 ? '价值 0：在起点持有集下未能提高最优可行收益（完全下位，建议不抽）' : '')"
          >
            <td><span class="dot" :style="{ background: colorOf(v.agentId) }"></span>{{ agentName(v.agentId) }}</td>
            <td :class="{ 'kill-line': v.value > 0 }">
              {{ fmt(v.value, 0) }}<span v-if="v.searchInconsistent" class="pp-warn"> ⚠</span>
            </td>
            <td>{{ fmt(v.baselineTotal, 0) }}</td>
            <td>{{ ppTierLabel(v.tierInPlan) }}</td>
            <td>{{ v.spentInPlan > 0 ? compact(v.spentInPlan) : '—' }}</td>
            <td>{{ ppPer10k(v) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 显式保存：只有点击才把本次结果落成 AnalysisRun；自动重算不覆盖已命名运行 -->
    <div class="pp-run-save" style="display:flex;align-items:center;gap:8px;margin-top:8px">
      <n-input v-model:value="ppRunName" size="small" placeholder="运行名称（缺省 = Boss + 日期）" style="width: 240px" />
      <n-button size="small" :disabled="ppComputing" @click="saveCurrentRun">保存本次运行</n-button>
    </div>
  </template>
  <div v-else class="empty-hint small-hint">
    选起点预设与起始节点后点「规划」：beam search 在每版本节点展开「买卡 / 攒菲林」分支，
    每期用真实引擎算 3 Boss × 9 人不重叠最优组队，全程最大化危局总分。勾选 VCG 出卡价值台账
    （禁用该卡重规划的分数损失——卢西娅式「专拐被禁 → 被迫用潘引壶」的机会差会直接呈现）。
  </div>

  <!-- AnalysisRun：保存的运行列表 + A/B 差分（无结果时也可载入 / 导入旧运行） -->
  <PullPlannerRuns
    :runs="ppRuns"
    :name-of="agentName"
    :message="ppRunMessage"
    @load="loadRun"
    @rename="renameRun"
    @remove="removeRun"
    @import-text="importRunText"
  />
</n-card>
</template>

<script setup lang="ts">
/**
 * Chart 6「抽卡规划器 · 危局最优策略」（2026-09-14 从 TimeChartsPage 抽组件，165 行模板 + 82 行脚本）。
 *
 * 与 Chart 4/7 同型：`catalogStore`/`agentName` 在组件内自取，布局/数据经 props 注入；
 * 规划求值跑在 Web Worker 的独立场景上（beam/LNS/VCG 均离开 UI 线程，UI store 全程看不到中间态）。
 * **组件内状态**（页面不关心，规划器自身就很大）：起点预设/起始节点/银行/每版本菲林/beam 宽度/
 * 期数上限/VCG 开关、跑批状态（ppComputing/ppProgress/ppResult）、泳道图例显隐、几何适配层。
 * **props 注入**（页面级状态，Chart 1/2/4/7 与顶部控件也在用，不许下沉）：
 * - `svgW`（页面 svgW 计算属性）——本组件只用宽度，pad/plot 由 `pullPlannerChart.ts` 自带
 *   （ppLabelW/ppPadT/ppXLabelH 直接读自 buildPlannerChart 的返回值，原样保留非响应式写法）；
 * - `boss`（顶部所选 Boss）——runPlanner 的 `boss` 入参与「先选 Boss」校验用它；
 * - `bosses`（页面 fetch 的 bossPresets 全量）（关卡 buff 随 `phases[].layerBuffs`）。
 * ⚠ 文案与 `formula` 口径字符串逐字保留（有测试断言，改一个字就红）。
 */
import { computed, nextTick, onMounted, ref } from 'vue'
import { NButton, NCard, NInput, NInputNumber, NProgress, NSelect } from 'naive-ui'
import { useConfigStore } from '@/stores/config'
import { useCatalogStore } from '@/stores/catalog'
import { useBatchOwner } from '@/composables/batchTask'
import { useSeriesFilter } from '@/composables/seriesFilter'
import ChartLegend from '@/components/charts/ChartLegend.vue'
import PullPlannerHoldingsEditor from '@/components/charts/PullPlannerHoldingsEditor.vue'
import PullPlannerRuns from '@/components/charts/PullPlannerRuns.vue'
import {
  buildAnalysisRun,
  createAnalysisRunStore,
  type AnalysisRun,
  type AnalysisRunInput,
} from '@/composables/analysisRun'
import { colorOf } from '@/composables/charts/agentPresentation'
import {
  buildPlannerChart,
  PP_LANE_DEFS,
  ppTierLabelOf,
} from '@/composables/pullPlannerChart'
import { cardValuePer10kFilm, type CardValueVcg } from '@/composables/pullPlanner'
import { PLANNER_FILM_PER_VERSION } from '@/data/filmEconomy'
import { buildPlannerCards, type PlannerRunResult } from '@/composables/pullPlannerEngine'
import { capturePullPlannerWorkerRequest, createPullPlannerWorkerClient } from '@/workers/pullPlannerClient'
import { VERSION_NODES } from '@/data/versionTimeline'
import { fmt, compact } from '@/utils/format'
import type { BossPreset } from '@/types/bossPreset'

const props = defineProps<{
  /** 布局宽度（页面 svgW；本图纵向几何自带，见头注释） */
  svgW: number
  /** 顶部所选 Boss（规划对象；空时点击「规划」给引导提示） */
  boss: BossPreset | null
  /** 全部 Boss（页面 fetch 的 boss-presets.json bosses） */
  bosses: BossPreset[]
}>()

const catalogStore = useCatalogStore()
function agentName(id: string): string {
  return catalogStore.agentName(id)
}

// ========== Chart 6：抽卡规划器（beam search 最优策略 + VCG 价值归因） ==========
const PLANNER_FILM = PLANNER_FILM_PER_VERSION
const ppPreset = ref<'fresh' | 'established' | 'custom'>('established')
const ppPresetOptions = [
  { value: 'established', label: '成型号（常驻S+A 免费，0 限定）' },
  { value: 'fresh', label: '新号（全限定待抽）' },
  { value: 'custom', label: '自选持有（逐卡设置起点档位）' },
]
/** 自定义持有表只属组件内状态：切换预设不清空；重算时取快照，避免跑批中编辑污染本次输入。 */
const ppCustomHoldings = ref<Record<string, number>>({})
const ppCustomCards = computed(() => buildPlannerCards('custom', ppStartDate.value))
const ppStartDate = ref('2026-07-08')
/** 起点候选 = 版本节点日期（近 12 个） */
const ppStartOptions = computed(() =>
  VERSION_NODES.slice(-14).map(n => ({ value: n.date, label: `${n.label}（${n.date}）` })),
)
const ppInitialBank = ref(30000)
const ppFilmPerVersion = ref(PLANNER_FILM_PER_VERSION)
const ppBeamWidth = ref(2)
const ppMaxPeriods = ref(1)
const ppWithVcg = ref(false)
/** DC-LNS 精修开关（默认关：精修按 oracle 求值计费，与 loadoutOptimizer 同档——显式触发、可取消） */
const ppWithLns = ref(false)
const ppComputing = ref(false)
const ppProgress = ref<{ pct: number; text: string } | null>(null)
const ppResult = ref<PlannerRunResult | null>(null)
/** null = 非自定义结果；{} 也是有效的自定义结果（全部未持有）。 */
const ppResultCustomHoldings = ref<Record<string, number> | null>(null)
const ppResultCustomHeldCount = computed(() =>
  Object.values(ppResultCustomHoldings.value ?? {}).filter(tier => tier > 0).length,
)
/** 新运行 / 取消 / 卸载都经 signal 终止旧 Worker；commit 再挡一次旧运行迟到提交。 */
const ppOwner = useBatchOwner()
const ppConfig = useConfigStore()
const ppWorker = createPullPlannerWorkerClient()

function cancelPlanner() {
  ppOwner.cancel()
  ppComputing.value = false
  ppProgress.value = null
}

async function runPlanner() {
  const catalog = catalogStore
  const boss = props.boss
  if (!boss) {
    ppProgress.value = { pct: 1, text: '先选 Boss（顶部）' }
    setTimeout(() => { ppProgress.value = null }, 2500)
    return
  }
  const preset = ppPreset.value
  const customHoldings = preset === 'custom' ? { ...ppCustomHoldings.value } : undefined
  const run = ppOwner.start()
  ppComputing.value = true
  ppProgress.value = { pct: 0, text: '准备…' }
  await nextTick()
  try {
    // 配置、目录开关、Boss 与规划参数先拍成纯数据；beam/LNS/VCG 全在 Worker 内执行。
    const request = capturePullPlannerWorkerRequest(ppConfig, catalog, props.bosses, {
      boss,
      allAgentIds: catalog.displayAgents.map(a => a.id),
      preset,
      ...(customHoldings ? { customHoldings } : {}),
      startDate: ppStartDate.value,
      maxPeriods: ppMaxPeriods.value || undefined,
      initialBank: ppInitialBank.value,
      filmPerVersion: ppFilmPerVersion.value,
      beamWidth: ppBeamWidth.value,
      withVcg: ppWithVcg.value,
      withLns: ppWithLns.value,
    })
    const res = await ppWorker.run(request, {
      signal: run.signal,
      onProgress: p => run.commit(() => { ppProgress.value = p }),
    })
    run.commit(() => {
      ppResult.value = res
      ppResultCustomHoldings.value = customHoldings ?? null
      ppProgress.value = { pct: 1, text: '完成' }
    })
    setTimeout(() => run.commit(() => { ppProgress.value = null }), 1500)
  } catch (e) {
    // 取消 / 新运行顶掉 / 卸载都是正常生命周期，不显示 Abort 错误。
    if (run.signal.aborted || !run.isCurrent() || (e instanceof DOMException && e.name === 'AbortError')) return
    run.commit(() => { ppProgress.value = { pct: 1, text: `规划失败：${e instanceof Error ? e.message : String(e)}` } })
    setTimeout(() => run.commit(() => { ppProgress.value = null }), 4000)
  } finally {
    run.commit(() => { ppComputing.value = false })
  }
}

// ---- Chart 6 几何与泳道模型：见 composables/pullPlannerChart.ts（纯函数，可单测）----
const ppc = computed(() => buildPlannerChart({
  steps: ppResult.value?.plan.steps ?? [],
  svgW: props.svgW,
  nameOf: (id) => agentName(id),
  fmt,
  isLaneVisible: (id) => ppLegend.isVisible(id),
}))
const ppLaneDefs = PP_LANE_DEFS
const ppLegend = useSeriesFilter(() => ppLaneDefs.map(d => ({ id: d.id, name: d.label })))
const ppLegendItems = computed(() => ppLaneDefs.map(d => ({
  id: d.id,
  label: d.label,
  color: d.color,
  title: d.desc + '：点击' + (ppLegend.isVisible(d.id) ? '隐藏' : '显示'),
})))
const ppLabelW = ppc.value.labelW
const ppPadT = ppc.value.padT
const ppXLabelH = ppc.value.xLabelH
const ppSvgH = computed(() => ppc.value.svgH)
const ppCellW = computed(() => ppc.value.cellW)
function ppX(i: number): number { return ppc.value.x(i) }
const ppXTicks = computed(() => ppc.value.xTicks)
function ppScoreY(v: number): number { return ppc.value.scoreY(v) }
const ppScorePts = computed(() => ppc.value.scorePts)
const ppScoreLine = computed(() => ppc.value.scoreLine)
const ppVisibleTeamLanes = computed(() => ppc.value.visibleTeamLanes)
const ppTierLabel = ppTierLabelOf
/** 每万菲林 = value / (实际增量投入/10000)；分母来自规划轨迹而非档位均价（见 pullPlanner#cardValuePer10kFilm） */
function ppPer10k(v: CardValueVcg): string {
  const per = cardValuePer10kFilm(v)
  return per == null ? '—' : fmt(per, 0)
}
const ppTopValues = computed(() => (ppResult.value?.values ?? []).slice(0, 20))
/**
 * 精修省下的菲林（次目标的读数，**与分数分开呈现**）。
 *
 * 为什么单列：采纳口径是字典序双目标（分数降序优先、同分比花费升序）。「同分但更省」的采纳
 * 让分数一字不变 —— 只印分数读者会以为精修没生效。0 时不显示（没有节省就没有这一行）。
 */
const ppLnsSpentSaving = computed(() => {
  const r = ppResult.value
  if (!r?.lns) return 0
  return Math.max(0, r.basePlan.totalSpent - r.plan.totalSpent)
})

// ========== AnalysisRun（任务 07）：显式保存 / 载入 / 重命名 / 删除 / 导入 ==========
// 持久化与差分逻辑在 composables/analysisRun.ts（纯函数 + 可注入存储）；组件只接交互。
// 自动重算绝不写这里——唯一写入入口是 saveCurrentRun / 行内重命名 / 删除 / 导入。
const ppRunStore = createAnalysisRunStore()
const ppRuns = ref<AnalysisRun[]>([])
const ppRunMessage = ref<string | null>(null)
const ppRunName = ref('')

onMounted(() => {
  const res = ppRunStore.load()
  ppRuns.value = res.runs
  if (!res.ok) ppRunMessage.value = res.error
})

/** 输入快照：规划参数 + 来源标注（队伍/敌人只做差分展示；不复制 config state 整表、不复制 catalog） */
function captureRunInput(): AnalysisRunInput {
  const preset = ppPreset.value
  const boss = props.boss
  return {
    preset,
    customHoldings: preset === 'custom' ? { ...ppCustomHoldings.value } : {},
    startDate: ppStartDate.value,
    maxPeriods: ppMaxPeriods.value,
    initialBank: ppInitialBank.value,
    filmPerVersion: ppFilmPerVersion.value,
    beamWidth: ppBeamWidth.value,
    withVcg: ppWithVcg.value,
    withLns: ppWithLns.value,
    bossId: boss?.id ?? null,
    bossLabel: boss?.name ?? null,
    teamIds: ppConfig.team.map(m => m.agentId).filter((id): id is string => !!id),
    enemyLabel: ppConfig.appliedBoss
      ? (props.boss?.name ?? ('Boss 预设 ' + ppConfig.appliedBoss.presetId))
      : '自由训练（未应用 Boss 预设）',
    periodCount: ppResult.value?.plan.steps.length ?? 0,
  }
}

function saveCurrentRun() {
  const result = ppResult.value
  if (!result) return
  const name = ppRunName.value.trim() || ((props.boss?.name ?? '规划') + ' ' + new Date().toISOString().slice(0, 10))
  const run = buildAnalysisRun(name, captureRunInput(), result)
  const res = ppRunStore.add(run)
  ppRuns.value = res.runs
  ppRunMessage.value = res.ok
    ? ('已保存「' + run.name + '」' + (res.evicted ? '（超出容量，淘汰最旧 ' + res.evicted + ' 条）' : ''))
    : res.error
  if (res.ok) ppRunName.value = ''
}

/**
 * 载入 = 显式动作：只恢复组件自己的规划参数与结果视图，不替换 config store 内部引用。
 * Boss 是页面级 props，不在本组件恢复范围——不同时给提示（重新规划前先换 Boss）。
 */
function loadRun(run: AnalysisRun) {
  ppPreset.value = run.input.preset
  ppCustomHoldings.value = { ...run.input.customHoldings }
  ppStartDate.value = run.input.startDate || ppStartDate.value
  ppMaxPeriods.value = run.input.maxPeriods
  ppInitialBank.value = run.input.initialBank
  ppFilmPerVersion.value = run.input.filmPerVersion
  ppBeamWidth.value = run.input.beamWidth
  ppWithVcg.value = run.input.withVcg
  ppWithLns.value = run.input.withLns
  ppResult.value = run.result
  ppResultCustomHoldings.value = run.input.preset === 'custom' ? { ...run.input.customHoldings } : null
  const boss = props.boss
  const bossHint = run.input.bossId && boss && boss.id !== run.input.bossId
    ? '。注意：该运行的 Boss 是「' + (run.input.bossLabel ?? run.input.bossId) + '」，与当前所选「' + boss.name + '」不同，重新规划前请先换 Boss'
    : ''
  ppRunMessage.value = '已载入「' + run.name + '」（参数与结果视图；点「重新规划」才重算）' + bossHint
}

function renameRun(id: string, name: string) {
  const res = ppRunStore.rename(id, name)
  ppRuns.value = res.runs
  if (!res.ok) ppRunMessage.value = res.error
}

function removeRun(id: string) {
  const res = ppRunStore.remove(id)
  ppRuns.value = res.runs
  ppRunMessage.value = res.ok ? null : res.error
}

function importRunText(text: string) {
  const res = ppRunStore.importRuns(text)
  ppRuns.value = res.runs
  ppRunMessage.value = res.ok
    ? ('已导入 ' + res.imported + ' 条运行' + (res.migratedFrom ? '（v' + res.migratedFrom + ' 旧版文件，已迁移）' : ''))
    : res.error
}
</script>

<style scoped src="@/styles/chart-blocks.css"></style>
<style scoped src="../../views/timeCharts/pull-planner-chart.css"></style>
