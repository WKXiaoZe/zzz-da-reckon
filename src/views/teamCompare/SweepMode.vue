<template>
    <n-card v-if="sweepResult" size="small" :bordered="true" class="detail-card">
      <template #header>
        第三人对比（固定 {{ agentNameOf(sweepResult.fixed[0]) }} + {{ agentNameOf(sweepResult.fixed[1]) }} ·
        {{ slotLabels[sweepResult.slot] }} · {{ sweepResult.points.length }} 名候选<template v-if="sweepResult.skipped > 0"> · 跳过未收敛 {{ sweepResult.skipped }}</template>）
      </template>
      <div class="compare-note">
        候选范围：{{ sweepSpecLabel }}<template v-if="sweepCandidateSel.length > 0">（手选 {{ sweepCandidateSel.length }} 名）</template>。
        同一 Boss / 期数 / 限定金预算（{{ sweepBudget }}金）下逐候选求值（{{ sweepOptimalGold ? '逐金贪婪最优加金' : '主C优先确定性分配' }}）；
        按伤害降序，名字条长度 = 相对第 1 名的伤害占比。不含当期 buff / 自动下位；各队总金可能低于预算（低于基础金时钳制）。
      </div>
      <ChartTable :columns="sweepTableColumns" table-class="detail-table chart-table-nowrap" align="right" dense>
            <tr v-for="(p, i) in sweepResult.points" :key="p.candidateId" class="sweep-row">
              <td>{{ i + 1 }}</td>
              <td
                class="td-team sweep-name"
                :style="{ background: `linear-gradient(90deg, rgba(99,226,183,0.16) ${sweepBarPct(p.damage)}%, transparent ${sweepBarPct(p.damage)}%)` }"
              >{{ p.candidateName }}</td>
              <td>{{ compact(p.damage) }}</td>
              <td :class="{ kill: p.hpRatio >= 100 }">{{ fmt(p.hpRatio, 1) }}%<template v-if="p.hpRatio > 100"><div class="kill-time">≈{{ killSeconds(p.hpRatio) }}s 击杀</div></template></td>
              <td>{{ p.totalGold }}</td>
              <td class="td-detail"><div class="cell-clamp">{{ goldDetail(p.goldLabel) }}</div></td>
              <td class="td-detail">{{ teamNames(p.team) }}</td>
              <!-- 候选行 ⇒ 就地展开**整队**资源池（用户 2026-11-03：「显示整队的好，单一角色分析是从整队
                   数据挑选部分数据来分析的」）——不另造「单角色视图」。 -->
              <td class="td-pool">
                <n-button v-if="canInspectPoint(p)" size="tiny" quaternary @click="inspectSweepPoint(p)">资源池</n-button>
                <span v-else class="td-muted" title="这一名候选没有采到现场差分 ⇒ 无法重算资源池（不编数据）">无</span>
              </td>
            </tr>
            <tr v-if="sweepResult.points.length === 0">
              <td colspan="8" class="td-detail">没有可用候选：全部未收敛或候选池为空（检查固定队友选择）。</td>
            </tr>
      </ChartTable>
    </n-card>
</template>

<script setup lang="ts">
import { NButton, NCard } from 'naive-ui'
import ChartTable from '@/components/charts/ChartTable.vue'
import type { TeamCompareController } from './controller'

const props = defineProps<{ c: TeamCompareController['sweep'] }>()
const {
  agentNameOf,
  canInspectPoint,
  compact,
  fmt,
  goldDetail,
  inspectSweepPoint,
  killSeconds,
  slotLabels,
  sweepBarPct,
  sweepBudget,
  sweepCandidateSel,
  sweepOptimalGold,
  sweepResult,
  sweepSpecLabel,
  sweepTableColumns,
  teamNames,
} = props.c
</script>

<style scoped src="../comparePage/team-compare-page.css"></style>
