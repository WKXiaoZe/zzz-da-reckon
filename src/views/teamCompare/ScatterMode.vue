<template>
    <!-- 散点图 -->
    <n-card v-if="points.length > 0" size="small" :bordered="true" class="chart-card">
      <div class="chart-area">
        <svg :viewBox="viewBox" class="compare-svg" data-chart-root="scatter">
          <!-- 网格 + y 刻度（SVG 颜色统一 class + 主题变量，var() 在 presentation attribute 上不可靠） -->
          <line v-for="(y, i) in yTicks" :key="'g' + i" :x1="padL" :y1="y" :x2="padL + plotW" :y2="y" class="chart-grid" />
          <text data-chart-axis="y-tick" v-for="(y, i) in yTicks" :key="'yt' + i" :x="padL - 6" :y="y + 4" text-anchor="end" class="chart-tick" font-size="10">{{ fmt(yLabel(i), 0) }}%</text>
          <line v-for="(x, i) in xTickPositions" :key="'xg' + i" :x1="x" :y1="padT" :x2="x" :y2="padT + plotH" class="chart-grid-x" />
          <text data-chart-axis="x-tick" v-for="(x, i) in xTickPositions" :key="'xt' + i" :x="x" :y="padT + plotH + 16" text-anchor="middle" class="chart-tick" font-size="10">{{ fmt(xTickLabels[i], 1) }}</text>

          <!-- 击杀线 100% + 200% 参考线 -->
          <!-- 击杀线走 .curve-kill-line（字面色值统一落在样式表，模板不再写 hex） -->
          <line :x1="padL" :y1="yOf(100)" :x2="padL + plotW" :y2="yOf(100)" class="curve-kill-line time-exceeded" stroke-dasharray="6,4" opacity="0.8" />
          <text data-chart-label data-chart-label-kind="reference" :x="padL + 4" :y="yOf(100) - 4" class="curve-kill-label time-exceeded" font-size="10">击杀线 100%</text>
          <line v-if="yMax > 200" :x1="padL" :y1="yOf(200)" :x2="padL + plotW" :y2="yOf(200)" class="chart-refline" stroke-dasharray="4,4" />
          <text data-chart-label data-chart-label-kind="reference" v-if="yMax > 200" :x="padL + 4" :y="yOf(200) - 4" class="chart-refline-text" font-size="10">200% 两倍血量</text>

          <!-- 坐标轴标签 -->
          <text data-chart-axis="x-title" :x="padL + plotW / 2" :y="padT + plotH + 34" text-anchor="middle" class="chart-axis-label" font-size="11">操作难度（交互加权 + 时间压力）</text>
          <text data-chart-axis="y-title" :x="14" :y="padT + plotH / 2" text-anchor="middle" class="chart-axis-label" font-size="11" transform="rotate(-90 14 0)">伤害/血量 %</text>

          <!-- 散点 -->
          <g v-for="(pt, i) in chartPts" :key="i">
            <circle
              :cx="pt.cx" :cy="pt.cy" :r="pt.r" :fill="pt.color" opacity="0.75"
              class="scatter-dot" stroke-width="0.5" tabindex="0" data-testid="scatter-point"
              @click="inspectScatterPoint(pt)" @keyup.enter="inspectScatterPoint(pt)"
              @mouseenter="hoverIdx = i" @mouseleave="hoverIdx = -1"
            ><title>{{ `${pt.presetName} · ${pt.goldLabel}：点击查看资源池并局部修改` }}</title></circle>
          </g>
          <g v-if="scatterModifiedMarker" class="point-modified-marker" data-testid="scatter-modified-marker">
            <line :x1="scatterModifiedMarker.x" :y1="scatterModifiedMarker.sourceY" :x2="scatterModifiedMarker.x" :y2="scatterModifiedMarker.y" class="point-modified-link" />
            <path :d="modifiedDiamondPath(scatterModifiedMarker.x, scatterModifiedMarker.y, 6)" class="point-modified-diamond">
              <title>{{ `局部修改后：${compact(scatterModifiedMarker.damage)}（${fmt(scatterModifiedMarker.ratio, 2)}%）；原点保留` }}</title>
            </path>
          </g>

          <!-- hover tooltip -->
          <g v-if="hoverIdx >= 0 && chartPts[hoverIdx]" class="chart-hover-layer">
            <circle :cx="chartPts[hoverIdx].cx" :cy="chartPts[hoverIdx].cy" r="5" class="chart-hover-dot" />
            <rect :x="ttX - 4" :y="ttY - 4" :width="ttW + 8" :height="ttH + 8" rx="3" class="chart-tooltip-box" />
            <text data-chart-label data-chart-label-kind="tooltip" v-for="(line, li) in hoverTips" :key="'tt' + li" :x="ttX" :y="ttY + li * 13" class="chart-tooltip-text" font-size="10">{{ line }}</text>
          </g>
        </svg>

        <!-- 图例（点击显隐该队；隐藏的队同时退出坐标轴与明细表） -->
        <ChartLegend
          :items="scatterLegendItems"
          :color-of="colorOf"
          :is-visible="scatterLegend.isVisible"
          :hint="'点图例显隐 · ' + scatterCounts.visible + '/' + scatterCounts.total"
          show-all
          @toggle="scatterLegend.toggle"
          @show-all="scatterLegend.showAll"
        />

        <!-- 第三轴图例（主C首池时间档；只在开启着色时显示，避免与队伍图例抢注意力） -->
        <div v-if="colorByRelease" class="chart-legend time-legend">
          <span class="legend-hint">第三轴 · 主C首池时间（冷 = 早 / 暖 = 晚，点越大越新）</span>
          <span
            v-for="(r, i) in timeLegend" :key="'tl' + i"
            class="lchip" :title="r.title"
          >
            <span class="ldot" :style="{ background: r.color }"></span>{{ r.label }}（{{ r.count }} 队）
          </span>
        </div>
      </div>
    </n-card>

    <!-- 明细表（跟随图例筛选：隐藏的队不出行） -->
    <n-card v-if="points.length > 0" size="small" :bordered="true" class="detail-card">
      <template #header>明细（{{ visiblePoints.length }}/{{ points.length }} 点）</template>
      <ChartTable :columns="scatterTableColumns" table-class="detail-table chart-table-nowrap" align="right" dense>
            <tr v-for="(p, i) in visiblePoints" :key="i" :class="{ 'time-warn': p.timeExceeded }">
              <td class="td-team" :style="{ color: colorOf(p.presetId) }">{{ p.presetName }}</td>
              <td>
                {{ p.goldLabel }}
                <div v-if="p.standardGoldLabel" class="td-standard">{{ p.standardGoldLabel }}</div>
              </td>
              <td class="td-buff">{{ p.buffTitle || '—' }}</td>
              <td>{{ compact(p.damage) }}</td>
              <td :class="{ kill: p.hpRatio >= 100 }">{{ fmt(p.hpRatio, 1) }}%<template v-if="p.hpRatio > 100"><div class="kill-time">≈{{ killSeconds(p.hpRatio) }}s 击杀</div></template></td>
              <td>{{ fmt(p.difficulty, 1) }}</td>
              <!-- 交互明细：复用既有 `.cell-clamp`（max-width 300px + 换行）——不钳制时该列按最长
                   明细撑到 ~1874px，把 10 列表格拉出横向滚动条（ui-check 判「表格横向溢出」）。
                   2026-09-20 实机点通发现；明细文本随难度项增加会继续变长，故按列钳制而不是删内容。 -->
              <td class="td-detail"><div class="cell-clamp">{{ p.difficultyDetail }}</div></td>
              <td>{{ p.cinemas.join('/') }}</td>
              <td>{{ p.wengineMods.join('/') }}</td>
              <td :class="{ 'time-ok': !p.timeExceeded, 'time-exceeded': p.timeExceeded }">{{ p.timeDetail }}</td>
              <!-- 一个点 = 一个金档 ⇒ 就地展开该档**完整资源池**（用户 2026-11-03：「每个点都代表一个金，
                   只有这个能看资源池了」）。没采到现场（`collectScenes` 没开 / 旧结果）⇒ 如实写「无」。 -->
              <td class="td-pool">
                <n-button v-if="canInspectPoint(p)" size="tiny" quaternary @click="inspectScatterPoint(p)">资源池</n-button>
                <span v-else class="td-muted" title="这一点没有采到现场差分 ⇒ 无法重算该档资源池（不编数据）">无</span>
              </td>
            </tr>
      </ChartTable>
    </n-card>
</template>

<script setup lang="ts">
import { NButton, NCard } from 'naive-ui'
import ChartLegend from '@/components/charts/ChartLegend.vue'
import ChartTable from '@/components/charts/ChartTable.vue'
import type { TeamCompareController } from './controller'

const props = defineProps<{ c: TeamCompareController['scatter'] }>()
const {
  canInspectPoint,
  chartPts,
  colorByRelease,
  colorOf,
  compact,
  fmt,
  hoverIdx,
  hoverTips,
  inspectScatterPoint,
  killSeconds,
  modifiedDiamondPath,
  padL,
  padT,
  plotH,
  plotW,
  points,
  scatterCounts,
  scatterLegend,
  scatterLegendItems,
  scatterModifiedMarker,
  scatterTableColumns,
  timeLegend,
  ttH,
  ttW,
  ttX,
  ttY,
  viewBox,
  visiblePoints,
  xTickLabels,
  xTickPositions,
  yLabel,
  yMax,
  yOf,
  yTicks,
} = props.c
</script>

<style scoped>
.scatter-dot { cursor: pointer; }
/* hover 是读数层，不得盖住来源点并吞掉真实 mousedown/mouseup。 */
.chart-hover-layer,
.curve-decoration,
.curve-noaxis-seg,
.curve-noaxis-dot,
.point-modified-marker { pointer-events: none; }
.point-modified-link { stroke: var(--app-accent-gold); stroke-width: 1.5; stroke-dasharray: 3,2; }
.point-modified-diamond { fill: var(--app-accent-gold); stroke: var(--app-tooltip-bg); stroke-width: 1.5; }
</style>
<style scoped src="../comparePage/team-compare-page.css"></style>
