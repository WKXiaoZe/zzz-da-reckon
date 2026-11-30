<template>
    <!-- 命座提升率网格（用户 2026-10-20：图表类单独给一个，N×M 格 = Boss × 环境 buff） -->
    <n-card size="small" :bordered="true" class="detail-card">
      <template #header>
        命座提升率网格
        <span class="td-muted">
          · {{ selectedPresets[0]?.name ?? '（未选队伍）' }} · {{ slotLabels[upliftSlot] ?? '' }}
          · C0→C{{ upliftMaxLevel }} 累计
          · 期数 {{ upliftPhaseView?.label || selectedPeriodId || '（未选）' }}
        </span>
      </template>
      <!-- 前置条件不满足时的如实提示（原来这些是静默 return，点按钮毫无反应） -->
      <div v-if="upliftHint" class="empty-hint guide-hint uplift-hint">{{ upliftHint }}</div>
      <!-- 期数没有可选牌时的如实提示（2026-10-20：最新 3.3 期的牌全是 (Test1)TBD 占位牌） -->
      <div v-if="upliftUsableCards.length === 0" class="empty-hint guide-hint">
        当前期数「{{ upliftPhaseView?.label || selectedPeriodId }}」<b>没有可用的环境 buff 牌</b>
        <template v-if="upliftPhaseView">（{{ upliftPhaseView.buffs.length }} 张全是测试服占位牌 `(Test1)TBD`）</template>
        ⇒ 网格只会有一列「不吃 buff」。想看吃 buff 的对比，把顶部「期数」切到有正式牌的那一期
        （例如 3.2 或更早）。
      </div>
      <div v-if="!upliftResult" class="td-muted">
        选一队 → 点「计算提升率网格」。行 = <b>当前期数</b>里出现过的 Boss，列 = <b>同一期</b>的可选 buff 牌
        （首列恒「不吃」）。每格跑 <b>{{ upliftMaxLevel + 1 }}</b> 次全量求值（锁口径）；
        勾「含失衡通道」再翻一倍，用来量「不锁失衡次数时命座多拿的收益」。
      </div>
      <div v-else class="uplift-grid-wrap">
        <!--
          锁值横幅（用户 2026-10-20「怕误解就改 ui」）：把锁值从**单元格**提到**表头**。
          原来每格都写「锁 N 窗」，读者会以为那是独立参数、进而横向比较不同锁值下的数字 —— 而
          整数台阶型命座（克拉蕾 C1 残痕效率 +20%，层数 = floor(积蓄/层)）在锁 5 / 锁 6 下差 6 倍
          （实测 42.7% vs 7.0%）。锁值是**整把尺子**，必须一眼看出全表用的是不是同一把。
        -->
        <div class="uplift-lock-banner" :class="upliftLockUniform ? 'lock-uniform' : 'lock-mixed'">
          <template v-if="upliftLockUniform">
            <b>全表统一锁 {{ upliftLockValue }} 窗</b>
            <span class="lock-hint">同一把尺子 ⇒ 各行可直接横向比较</span>
          </template>
          <template v-else>
            <b>⚠ 逐行锁值不同（{{ upliftLockSummary }}）</b>
            <span class="lock-hint">锁值不同 ⇒ <b>不同行之间不可直接比</b>；要比请切「锁值 = 整表统一」</span>
          </template>
        </div>
        <table class="uplift-grid">
          <thead>
            <tr>
              <th class="th-corner">Boss</th>
              <th class="th-lock">锁值</th>
              <th v-for="label in upliftResult.colLabels" :key="label">{{ label }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in upliftGrid" :key="row.label">
              <td class="th-row">{{ row.label }}</td>
              <td class="th-lock">{{ row.lock ?? '—' }}</td>
              <td v-for="(cell, ci) in row.cells" :key="ci" class="uplift-cell">
                <template v-if="cell">
                  <div class="cell-total">{{ signed1(cell.lockedTotalPct) }}%</div>
                  <div v-if="cell.freeTotalPct != null" class="cell-sub">
                    不锁 {{ signed1(cell.freeTotalPct) }}%
                  </div>
                  <div v-if="cell.stunChannelDeltaPct != null" class="cell-delta" :class="upliftCellClass(cell.stunChannelDeltaPct)">
                    失衡通道 {{ signed1(cell.stunChannelDeltaPct) }}pp
                  </div>
                  <!-- **成本轴**（B7 用户 2026-10-20「现在只有收益没有消耗」）：每级命座恒 1 金，
                       故「每金」= 逐级提升率；累计每金与逐级平均**不等**（复利 vs 算术，见 cinemaUpliftCost 头注释）。 -->
                  <div class="cell-pergold" :title="`每金收益：累计 ${cellCost(cell).perGoldTotalPct?.toFixed(2) ?? '—'}% / 金（共 ${cellCost(cell).totalGold} 金）；逐级平均 ${cellCost(cell).perGoldMeanPct?.toFixed(2) ?? '—'}% / 金`">
                    每金 {{ cellCost(cell).perGoldTotalPct == null ? '—' : signed1(cellCost(cell).perGoldTotalPct!) }}
                    <span v-if="cellCost(cell).best" class="cell-pergold-best">
                      · 最划算 C{{ cellCost(cell).best!.level }}
                    </span>
                  </div>
                  <div class="cell-perfilm" :title="`价值口径（用户 2026-10-28）：每万菲林收益 = 累计 ${cellFilmCost(cell).per10kFilmTotalPct?.toFixed(2) ?? '—'}% / 万菲林（共 ${cellFilmCost(cell).totalFilm} 菲林）；逐级平均 ${cellFilmCost(cell).per10kFilmMeanPct?.toFixed(2) ?? '—'}% / 万菲林 —— 与抽卡规划器 cardValuePer10kFilm 同尺`">
                    每万菲林 {{ cellFilmCost(cell).per10kFilmTotalPct == null ? '—' : signed1(cellFilmCost(cell).per10kFilmTotalPct!) }}
                  </div>
                  <div class="cell-steps">
                    <span v-for="e in cell.lockedEntries" :key="e.to" class="cell-step" :title="`C${e.to - 1}→C${e.to}：${e.gainPct.toFixed(2)}%（${GOLD_PER_CINEMA_LEVEL} 金 ⇒ 每金 ${e.gainPct.toFixed(2)}%）`">
                      {{ signed1(e.gainPct) }}
                    </span>
                  </div>
                  <!-- **多锁值样本**（用户 2026-10-28「多次偶然全部展示」）：每档一个「锁N → 累计%」，
                       跨度大 = 这条结论对锁值敏感（整数台阶），别只读基准那一档。
                       ⚠ 样本之间**锁值不同**，所以每个数都必须带锁值前缀，不能只印百分比。 -->
                  <div v-if="cell.samples.length > 1" class="cell-samples" :title="`同一格换几把锁值的尺子各算一遍（累计提升率）：${cell.samples.map(x => '锁' + x.lock + ' ' + signed1(x.totalPct) + '%').join(' / ')}；跨度 ${cell.sampleSpreadPct ? cell.sampleSpreadPct.spread.toFixed(1) : '—'}pp`">
                    <span v-for="sample in cell.samples" :key="sample.lock" class="cell-sample" :class="{ 'cell-sample-base': sample.lock === cell.baseStunCount }">
                      {{ sample.lock }}窗:{{ signed1(sample.totalPct) }}
                    </span>
                    <span v-if="cell.sampleSpreadPct" class="cell-sample-spread">跨{{ cell.sampleSpreadPct.spread.toFixed(1) }}pp</span>
                  </div>
                </template>
                <span v-else class="td-muted">—</span>
              </td>
            </tr>
          </tbody>
        </table>
        <div class="td-muted grid-note">
          <b>锁 N</b> = {{ upliftLockMode === 'grid' ? '整张表统一（取第一行不吃 buff 的 C0 基线）' : '每行各自（取该行不吃 buff 的 C0 基线）' }}
          —— 单格内 C0→C6 恒用它，这样「命座让失衡次数变多」这条价值不会被重复计入。
          <b>失衡通道</b> = 不锁累计 − 锁累计（正 = 不锁时命座从失衡次数/攒条上多拿了收益）。
          <b>每金</b> = 累计提升率 ÷ 总金数（每级命座恒 1 金，见 <code>goldSteps</code> 口径）；
          「最划算 C{n}」= 逐级里每金收益最高那一级——因为累计每金是**复利**口径，与逐级算术平均不等，两个都要看。
          <b>每万菲林</b> = 累计提升率 ÷ (总菲林/10000)，<b>价值/ROI 用这一列</b>（用户 2026-10-28：
          「金数是不严谨的措辞…做价值计算的时候只用万菲林均强度」）——与抽卡规划器 <code>cardValuePer10kFilm</code> 同尺。
          <br>
          勾「多锁值采样」后每格还会并排印出 `锁值:累计%` 的多档读数（含跨度）——那是同一个格子在几把尺子下的样子，
          用来分辨「台阶抖动」与「真的没收益」；跨档数值**不可**互相替代，只作敏感性参考。
          <br>
          <b>⚠ 整数台阶型命座会对锁值跳变</b>：如克拉蕾 C1「残痕积蓄效率 +20%」，
          层数 = floor(积蓄/每层) ⇒ +20% 是否跨过整数边界取决于基线在哪。
          实测同一队锁 5 窗 C1 增益 42.7%、锁 6 窗只有 7.0%——<b>这是真实的台阶效应，不是算错</b>。
          要比不同 Boss 时请用「整表统一」锁值。
        </div>
      </div>
    </n-card>
</template>

<script setup lang="ts">
import { NCard } from 'naive-ui'
import type { TeamCompareController } from './controller'

const props = defineProps<{ c: TeamCompareController['uplift'] }>()
const {
  GOLD_PER_CINEMA_LEVEL,
  cellCost,
  cellFilmCost,
  selectedPeriodId,
  selectedPresets,
  signed1,
  slotLabels,
  upliftCellClass,
  upliftGrid,
  upliftHint,
  upliftLockMode,
  upliftLockSummary,
  upliftLockUniform,
  upliftLockValue,
  upliftMaxLevel,
  upliftPhaseView,
  upliftResult,
  upliftSlot,
  upliftUsableCards,
} = props.c
</script>

<style scoped src="../comparePage/team-compare-page.css"></style>
