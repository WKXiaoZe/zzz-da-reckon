<template>
  <!-- ============ Chart 1：队伍强度随版本演变 ============ -->
  <n-card v-if="result" size="small" :bordered="true" title="队伍强度随版本演变">
    <template #header-extra>
      <span class="chart-subtitle">
        {{ result.mainName }} · {{ result.bossName }}（{{ result.phaseLabel }}）· {{ result.budget }} 金预算
        ｜ {{ result.nodes.length }} 节点 · {{ result.swapEvents.length }} 次换人
        <template v-if="result.stats.nonConverged > 0"> · {{ result.stats.nonConverged }} 队未收敛已排除</template>
        · 耗时 {{ (result.stats.durationMs / 1000).toFixed(1) }}s
      </span>
    </template>

    <!-- SVG：折线 + 换人标记 + 泳道 -->
    <div class="timeline-wrap">
    <svg
      :viewBox="`0 0 ${svgW} ${svgH}`"
      class="timeline-svg"
      @mousemove="onSvgMove"
      @mouseleave="hoverNode = -1"
    >
      <!-- 折线图网格 -->
      <g v-for="(y, i) in yTicks" :key="'g' + i">
        <line :x1="padL" :x2="svgW - padR" :y1="y" :y2="y" class="grid-line" />
        <text :x="padL - 8" :y="y + 3" class="axis-label" text-anchor="end">{{ yLabel(i) }}%</text>
      </g>

      <!-- 折线 -->
      <polyline :points="linePoints" class="trend-line" />

      <!-- 换人垂直参考线 -->
      <g v-for="(ev, i) in swapGuides" :key="'s' + i">
        <line
          :x1="ev.x" :y1="padT" :x2="ev.x"
          :y2="padT + plotH + laneTotalH"
          class="swap-line"
        />
      </g>

      <!-- 数据点 -->
      <g v-for="(pt, i) in chartPts" :key="'p' + i">
        <circle
          :cx="pt.x" :cy="pt.y"
          :r="pt.isSwap ? 6 : 4"
          :fill="pt.color"
          :style="{ stroke: hoverNode === i ? 'var(--app-text-solid)' : 'var(--wa-250)', strokeWidth: hoverNode === i ? '2px' : '1px' }"
          class="trend-point"
        />
      </g>

      <!-- 泳道：主C / 队友1 / 队友2 -->
      <g v-for="lane in laneDefs" :key="lane.key">
        <text :x="padL - 8" :y="lane.y + laneH / 2 + 3" class="lane-label" text-anchor="end">{{ lane.label }}</text>
        <rect
          v-for="(cell, i) in lane.cells"
          :key="lane.key + i"
          :x="cell.x"
          :y="lane.y"
          :width="cellW + 0.5"
          :height="laneH"
          :fill="cell.color"
          class="lane-cell"
        >
          <title>{{ cell.name }}</title>
        </rect>
        <text
          v-for="(label, i) in lane.labels"
          :key="'l' + lane.key + i"
          :x="label.x"
          :y="lane.y + laneH / 2 + 3"
          class="lane-text"
        >{{ label.text }}</text>
      </g>

      <!-- 泳道：当期 Boss 排期（选中 Boss 命中的节点高亮） -->
      <g>
        <text :x="padL - 8" :y="bossLaneY + laneH / 2 + 3" class="lane-label" text-anchor="end">当期Boss</text>
        <template v-for="(n, i) in result?.nodes ?? []" :key="'b' + n.nodeId">
          <rect
            :x="i === 0 ? padL : padL + i * cellW"
            :y="bossLaneY"
            :width="cellW + 0.5"
            :height="laneH"
            :style="{ fill: selectedBossAppearances.has(n.nodeId) ? 'rgba(246,173,85,0.22)' : 'var(--wa-40)', stroke: selectedBossAppearances.has(n.nodeId) ? '#f6ad55' : 'none', strokeWidth: '1px' }"
            class="lane-cell"
          >
            <title>{{ bossCellTitle(periodOf(n.nodeId)) }}</title>
          </rect>
          <text
            :x="padL + i * cellW + 4"
            :y="bossLaneY + laneH / 2 + 3"
            class="lane-text"
            :class="{ 'boss-hit': selectedBossAppearances.has(n.nodeId) }"
          >{{ bossCellText(periodOf(n.nodeId)) || '—' }}</text>
        </template>
      </g>

      <!-- X 轴节点标签 -->
      <g v-for="(t, i) in xTicks" :key="'x' + i">
        <text
          :x="t.x"
          :y="svgH - 8"
          class="axis-label x-label"
          text-anchor="middle"
        >{{ t.label }}</text>
      </g>

      <!-- 悬浮提示 -->
      <g v-if="hoverNode >= 0">
        <line
          :x1="chartPts[hoverNode].x" :y1="padT"
          :x2="chartPts[hoverNode].x" :y2="padT + plotH"
          class="hover-line"
        />
      </g>
    </svg>

    <!-- 悬浮卡外壳见 components/ChartHoverCard.vue（行内容由 hoverRows 提供） -->
    <ChartHoverCard
      v-if="hoverNode >= 0 && hoverInfo"
      :x="hoverCardX"
      :y="hoverCardY"
      :title="hoverInfo.nodeLabel"
      :rows="hoverRows"
    />
    </div>

    <!-- 换人事件列表 -->
    <div v-if="result.swapEvents.length > 0" class="swap-events">
      <span class="swap-events-title">换人事件：</span>
      <span
        v-for="(ev, i) in result.swapEvents"
        :key="i"
        class="swap-chip"
      >
        {{ ev.nodeLabel }}：换上 {{ agentName(ev.swappedIn) }}（换下 {{ agentName(ev.swappedOut) }}）
        <span v-if="ev.swapKind" class="swap-kind" :class="ev.swapKind">{{ swapKindLabel(ev.swapKind, ev.swapUpliftPct) }}</span>
      </span>
    </div>

    <!-- 选中 Boss 的出场节点摘要 -->
    <div v-if="selectedBossName && selectedBossAppearances.size > 0" class="boss-appearance">
      {{ selectedBossName }} 出场节点（{{ selectedBossAppearances.size }}）：{{ appearanceLabels.join(' · ') || '不在当前主C时间范围内' }}
    </div>
  </n-card>

  <!-- ============ Chart 2：多队并存强度（队伍×版本矩阵，跌出 Top-K 即淘汰） ============ -->
  <n-card v-if="result && result.strengthSeeds.length > 0" size="small" :bordered="true">
    <template #header>
      多队并存强度
      <span class="chart-subtitle">每个版本包容前 K 名；可达集合只增 ⇒ 排名不升，跌出即永久淘汰</span>
    </template>
    <template #header-extra>
      <span class="ctl-label">每期并存 K</span>
      <n-input-number v-model:value="survivalK" :min="1" :max="6" size="small" style="width: 90px" />
    </template>

    <!-- 图例（点击显隐某队横带）。筛选是**纯展示**：Top-K 排名与淘汰判定是数据性质
         （K 是游戏约束，不是显示选项），隐藏某队不会让别的队「递补存活」——只少画一条带 -->
    <ChartLegend
      :items="strengthLegendItems"
      :color-of="colorOf"
      :is-visible="strengthLegend.isVisible"
      :hint="'点图例显隐 · 显示 ' + strengthCounts.visible + '/' + strengthCounts.total + ' 队'"
      show-all
      @toggle="strengthLegend.toggle"
      @show-all="strengthLegend.showAll"
    />

    <div class="timeline-wrap">
      <svg :viewBox="`0 0 ${svgW} ${strengthSvgH}`" class="timeline-svg">
        <!-- 网格 + Y 轴（复用 Chart1 的血量%尺度） -->
        <g v-for="(y, i) in yTicks" :key="'sg' + i">
          <line :x1="padL" :x2="svgW - padR" :y1="y" :y2="y" class="grid-line" />
          <text :x="padL - 8" :y="y + 3" class="axis-label" text-anchor="end">{{ yLabel(i) }}%</text>
        </g>
        <!-- 每队一条存活横带：覆盖其存活的版本格 -->
        <g v-for="b in visibleStrengthBands" :key="b.seed.key" class="strength-row">
          <line
            :x1="padL + b.startIndex * cellW"
            :y1="bandY(b.seed.hpRatio)"
            :x2="padL + (b.endIndex + 1) * cellW"
            :y2="bandY(b.seed.hpRatio)"
            :stroke="colorOf(b.seed.key)"
            stroke-width="3.5"
            stroke-linecap="round"
          >
            <title>{{ bandTitle(b) }}</title>
          </line>
          <text
            :x="padL + b.startIndex * cellW + 5"
            :y="bandY(b.seed.hpRatio) - 5"
            :fill="colorOf(b.seed.key)"
            class="strength-label"
          >{{ b.seed.shortLabel }} {{ fmt(b.seed.hpRatio, 1) }}%</text>
          <g v-if="b.eliminatedAt != null">
            <line
              :x1="padL + (b.endIndex + 1) * cellW - 4"
              :y1="bandY(b.seed.hpRatio) - 4"
              :x2="padL + (b.endIndex + 1) * cellW + 4"
              :y2="bandY(b.seed.hpRatio) + 4"
              stroke="#ff6b6b"
              stroke-width="1.6"
            />
            <line
              :x1="padL + (b.endIndex + 1) * cellW - 4"
              :y1="bandY(b.seed.hpRatio) + 4"
              :x2="padL + (b.endIndex + 1) * cellW + 4"
              :y2="bandY(b.seed.hpRatio) - 4"
              stroke="#ff6b6b"
              stroke-width="1.6"
            />
            <title>{{ bandTitle(b) }}</title>
          </g>
        </g>
        <!-- X 轴节点标签（抽稀同 Chart1） -->
        <g v-for="(t, i) in xTicks" :key="'sx' + i">
          <text :x="t.x" :y="strengthSvgH - 8" class="axis-label x-label" text-anchor="middle">{{ t.label }}</text>
        </g>
      </svg>
    </div>
  </n-card>

  <!-- ============ 明细表 ============ -->
  <n-card v-if="result" size="small" :bordered="true" title="各版本节点明细">
    <ChartTable
      :columns="timelineTableColumns"
      table-class="tl-table chart-table-nowrap"
      :empty="result.nodes.length ? '' : '暂无明细'"
    >
      <tr
        v-for="(r, i) in result.nodes"
        :key="r.nodeId"
        :class="{ 'swap-row': !!r.swappedIn }"
        @mouseenter="hoverNode = i"
        @mouseleave="hoverNode = -1"
      >
        <td>
          {{ r.nodeLabel }}
          <span v-if="r.nodeNote" class="node-note" :title="r.nodeNote">{{ r.nodeNote }}</span>
        </td>
        <td>
          <span class="team-cell">
            <span class="dot" :style="{ background: colorOf(r.team[0]) }"></span>{{ agentName(r.team[0]) }}
            <span class="dot" :style="{ background: colorOf(r.team[1]) }"></span>{{ agentName(r.team[1]) }}
            <span class="dot" :style="{ background: colorOf(r.team[2]) }"></span>{{ agentName(r.team[2]) }}
          </span>
        </td>
        <td>{{ compact(r.damage) }}</td>
        <td :class="{ 'kill-line': r.hpRatio >= 100 }">{{ fmt(r.hpRatio, 1) }}%</td>
        <td class="gold-cell">{{ r.goldLabel }}</td>
        <td>
          <span
            v-if="bossCellText(periodOf(r.nodeId))"
            :class="{ 'boss-hit': selectedBossAppearances.has(r.nodeId) }"
          >{{ bossCellText(periodOf(r.nodeId)) }}</span>
          <span v-else class="no-change">—</span>
        </td>
        <td>
          <span v-if="r.swappedIn" class="swap-badge">
            换入 {{ agentName(r.swappedIn) }} ⬅ 换出 {{ agentName(r.swappedOut ?? '') }}
            <span v-if="r.swapKind" class="swap-kind" :class="r.swapKind">{{ swapKindLabel(r.swapKind, r.swapUpliftPct) }}</span>
          </span>
          <span v-else-if="r.newAgentBench" class="bench-note">{{ benchText(r.newAgentBench, agentName) }}</span>
          <span v-else class="no-change">—</span>
        </td>
      </tr>
    </ChartTable>
  </n-card>

  <!-- 未计算时的引导 -->
  <n-card v-else size="small" :bordered="true">
    <div class="empty-hint">
      选择主C、Boss（必选，默认最新危局）与限定金预算后点击「计算」；横轴自动覆盖主C实装起到最新的全部期数，所选 Boss 的历次出场会在「当期Boss」车道高亮。<br />
      示例：仪玄（2.0 上半实装）→ 可见橘福福（2.0 下半）、卢西娅（2.3）、琉音（2.4）、诺姆（3.0）等节点换人带来的队伍强度变化。
    </div>
  </n-card>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { NCard, NInputNumber } from 'naive-ui'
import { useCatalogStore } from '@/stores/catalog'
import { type TeamTimelineResult } from '@/composables/teamTimeline'
import {
  TIMELINE_LAYOUT,
  buildTimelineChart,
  timelineBossLaneY,
  timelineLaneTotalH,
  timelineSvgWidth,
} from '@/composables/timelineChart'
import { computeStrengthBands, strengthBandTitle, type StrengthBand } from '@/composables/strengthBands'
import { hoverCardPosition, readSvgPointer } from '@/composables/svgPointer'
import { nearestIndexByX, xHitTolerance } from '@/composables/svgHitTest'
import ChartHoverCard, { type HoverCardRow } from '@/components/ChartHoverCard.vue'
import ChartLegend from '@/components/charts/ChartLegend.vue'
import ChartTable from '@/components/charts/ChartTable.vue'
import type { PeriodAxisNode } from '@/composables/bossSchedule'
import { useSeriesFilter } from '@/composables/seriesFilter'
// 纯展示助手 / 悬浮卡行已出函 composables/charts/（第一、二片拆分）
import { benchText, bossCellText, bossCellTitle, colorOf, swapKindLabel } from '@/composables/charts/agentPresentation'
import { timelineHoverRows as buildTimelineHoverRows } from '@/composables/charts/hoverCardRows'
import { buildTimelineHoverInfo } from '@/composables/charts/hoverInfoBuilders'
import { fmt, compact } from '@/utils/format'
import type { BossPreset } from '@/types/bossPreset'

const props = defineProps<{
  result: TeamTimelineResult | null
  selectedBoss: BossPreset | null
  periodAxis: PeriodAxisNode[]
}>()

const catalogStore = useCatalogStore()

function agentName(id: string): string {
  return catalogStore.agentName(id)
}

// ========== Boss 排期（由壳传入期数轴；本标签只关心选中 Boss 的登场期） ==========
const periodById = computed(() => new Map(props.periodAxis.map(p => [p.id, p])))
function periodOf(nodeId: string): PeriodAxisNode | undefined {
  return periodById.value.get(nodeId)
}
const selectedBossId = computed(() => props.selectedBoss?.id ?? '')
const selectedBossName = computed(() => props.selectedBoss?.name ?? '')
const selectedBossAppearances = computed(() => {
  const out = new Set<string>()
  if (!selectedBossId.value) return out
  for (const [pid, p] of periodById.value) {
    if ([...p.normalBosses, ...p.criticalBosses].some(b => b.bossId === selectedBossId.value)) out.add(pid)
  }
  return out
})
const appearanceLabels = computed(() =>
  (props.result?.nodes ?? []).filter(n => selectedBossAppearances.value.has(n.nodeId)).map(n => n.nodeLabel),
)

// ========== SVG 布局 ==========
// 时间线图几何/标度已抽到 composables/timelineChart.ts（纯函数，可单测）；
// 此处只留同名适配层（模板与其余图表零改动）。
const svgW = computed(() => timelineSvgWidth(typeof window !== 'undefined' ? window.innerWidth : undefined))
const { padL, padR, padT, plotH, laneH, xLabelH } = TIMELINE_LAYOUT
const laneTotalH = timelineLaneTotalH()
const bossLaneY = timelineBossLaneY()
const tl = computed(() => buildTimelineChart({
  nodes: props.result?.nodes ?? [],
  svgW: svgW.value,
  nameOf: (id) => agentName(id),
  colorOf: (id) => colorOf(id),
}))
const svgH = computed(() => tl.value.svgH)
const nodeCount = computed(() => tl.value.nodeCount)
const plotW = computed(() => tl.value.plotW)
const cellW = computed(() => tl.value.cellW)
const yMax = computed(() => tl.value.yMax)
function yOf(v: number): number { return tl.value.yOf(v) }
const yTicks = computed(() => tl.value.yTicks)
function yLabel(i: number): number { return tl.value.yLabel(i) }
const chartPts = computed(() => tl.value.chartPts)
const linePoints = computed(() => tl.value.linePoints)
const swapGuides = computed(() => tl.value.swapGuides)
const laneDefs = computed(() => tl.value.laneDefs)
const xTicks = computed(() => tl.value.xTicks)

// ========== 悬浮 ==========
const hoverNode = ref(-1)
const hoverInfo = computed(() =>
  buildTimelineHoverInfo(props.result?.nodes[hoverNode.value], { agentName, periodOf }))
const hoverRows = computed<HoverCardRow[]>(() => buildTimelineHoverRows(hoverInfo.value))
const hoverCardX = ref(0)
const hoverCardY = ref(0)
function onSvgMove(e: MouseEvent) {
  const { relX, relY, svgX, rect } = readSvgPointer(e, { w: svgW.value, h: svgH.value })
  if (nodeCount.value <= 0) return
  const { index: best, distance: bestDist } = nearestIndexByX(chartPts.value, svgX)
  if (best >= 0 && bestDist < xHitTolerance(plotW.value, nodeCount.value, 1)) {
    hoverNode.value = best
    const card = hoverCardPosition({ relX, relY, containerWidth: rect.width, cardWidth: 240 })
    hoverCardX.value = card.x
    hoverCardY.value = card.y
  } else {
    hoverNode.value = -1
  }
}

// ========== 共享表格的列定义（期数/队伍/伤害/血量%/金数/Boss/变化） ==========
const timelineTableColumns = computed(() => [
  { key: 'node', label: '期数' },
  { key: 'team', label: '队伍（' + (props.result?.mainName ?? '') + ' + 队友）' },
  { key: 'damage', label: '伤害' },
  { key: 'ratio', label: '伤害/血量%' },
  { key: 'gold', label: '金数明细' },
  { key: 'boss', label: '当期Boss' },
  { key: 'delta', label: '变化' },
])

// ========== 多队并存强度（演示.xlsx 口径：队伍×版本矩阵，跌出 Top-K 即永久淘汰） ==========
const survivalK = ref(3)
const strengthBands = computed<StrengthBand[]>(() =>
  computeStrengthBands(props.result?.strengthSeeds ?? [], props.result?.nodes.length ?? 0, survivalK.value),
)

// ========== 图例筛选（Chart 2：多队并存强度） ==========
// 与散点/曲线不同，这里的筛选**只作用于画不画那条带**：Top-K 排名与淘汰判定是数据性质
// （K 是游戏里的并存约束，不是显示选项），隐藏一队不会让别的队「递补存活」——
// 那会造出一个不存在的强度结论。所以 strengthBands 全量保留，只在模板里按可见性跳过。
const strengthLegend = useSeriesFilter(() =>
  strengthBands.value.map(b => ({ id: b.seed.key, name: b.seed.shortLabel })),
)
const strengthCounts = strengthLegend.counts
const strengthLegendItems = computed(() => strengthBands.value.map(b => ({
  id: b.seed.key,
  label: b.seed.shortLabel + ' ' + fmt(b.seed.hpRatio, 1) + '%',
  color: colorOf(b.seed.key),
  title: b.seed.team.map(agentName).join(' + ') + '：点击' + (strengthLegend.isVisible(b.seed.key) ? '隐藏' : '显示') + '这条存活带（Top-K 排名不变——K 是游戏约束）',
})))
/** 图上真正画出的带（隐藏的跳过；排名/淘汰标注仍按全量算） */
const visibleStrengthBands = computed(() => strengthBands.value.filter(b => strengthLegend.isVisible(b.seed.key)))
const strengthSvgH = computed(() => padT + plotH + 12 + xLabelH)
/** 横带 Y = 血量% 尺度，钳制进绘图区 */
function bandY(hpRatio: number): number {
  return yOf(Math.min(hpRatio, yMax.value))
}
function bandTitle(b: StrengthBand): string {
  return strengthBandTitle(b, {
    k: survivalK.value,
    nameOf: (id) => agentName(id),
    labelOf: (i) => props.result?.nodes[i]?.nodeLabel,
    fmtCompact: compact,
    fmtRatio: fmt,
  })
}
</script>

<style scoped src="./timeline-tab.css"></style>
<!-- 图表块通用基元（本标签多块共享）：独立文件 + scoped src ⇒ 带本组件 scope id、特异性不变，源码仅一份。 -->
<style scoped src="@/styles/chart-blocks.css"></style>
