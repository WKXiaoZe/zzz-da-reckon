<template>
    <!-- 逐点资源池明细（用户 2026-10-16）：点曲线点 / 点表行 / 点 3D 图 ⇒ 该档的完整资源池。
         ⚠ T186 起**回到页面下方全宽卡片**（用户 2026-11-02：「这个侧边栏还是太窄了，还是不做了，
         移到下面展示完整资源池更好」）—— 620px 抽屉里三张资源卡会被压成一列一个宽的字行。 -->
    <!-- **哪一档的资源池**（T189 泛化到三个比较入口；用户 2026-11-03：「很多地方的比较中都会要求
         完整的资源展示页显示」/「每个点都代表一个金」/「显示整队的好」）。
         三个入口（难度曲线点 / 散点金档 / 第三人候选）共用同一张卡片、同一条重放链、同一个共享视图。 -->
    <n-card v-if="poolPick" size="small" :bordered="true" class="detail-card">
      <template #header>
        <div class="curve-head">
          <span>{{ poolTitle }}</span>
          <n-button size="tiny" @click="closePointPool()">收起</n-button>
        </div>
      </template>
      <div v-if="poolChangedKeys.length > 0" class="compare-note curve-note">
        这一档相对<b>运行起点</b>的输入变动：{{ poolChangedKeys.map(stateKeyLabel).join('、') }}
        <span class="td-muted">（面板重算用的就是这份差分；判据 `pointSceneCapture.test.ts` 断言重算伤害与该档读数逐位相等）</span>
      </div>
      <!-- 点级局部修改（用户 2026-11-29「可以对已经计算的内容进行局部修改，然后局部重算画出新的图」）：
           面板只改**这一档**、只在重算场景里生效；改完的清单与前提核对在下方图注里随图展示。 -->
      <InteractionTierComparison
        v-if="poolPick.kind !== 'sweep'"
        :rows="tierRows" :active-tier="activeInteractionTier" :running="tierRunning"
        :results="tierResults" :error="tierError"
        @run="runTierComparison" @select="selectInteractionTier"
      />
      <PointOverridePanel
        v-bind="pointOverride.panelProps.value"
        @update:overrides="pointOverride.setOverrides"
        @recompute="pointOverride.recompute"
      />
      <div v-if="curvePool.loading.value" class="empty-hint">重算该档资源池中…</div>
      <div v-else-if="curvePool.error.value" class="empty-hint curve-neg">重算失败：{{ curvePool.error.value }}</div>
      <template v-else>
        <!-- **这一档的轴**（R10 第 2 条）：逐条列出轴内动作 / 被跳过的招 + 原因 + 打出来的次数。
             数据全部来自引擎读数（`axisDetailOf` 只做分组，不重算判定）。
             ⚠ 只对**难度曲线档**显示：散点/第三人没有「轴预设 vs 实打」这组对照（那是曲线档的
             `CurveDatum.axis` 才有的口径）⇒ 非 curve 不渲染，而不是拿空态糊一张「无轴」上去。 -->
        <div v-if="poolPick.kind === 'curve'" class="curve-axis-detail">
          <div class="curve-axis-title">
            这一档的轴 · <b>{{ curveAxisDetail.title }}</b>
            <span class="td-muted">（{{ curveAxisDetail.note }}）</span>
          </div>
          <!-- **交互 / 合轴并排**（R10 第 3 条：用户要「对照交互和合轴率看能不能优化」）。
               缺省写「—」并带原因，**不写 0**（0 是测到 0，null 是没测）。 -->
          <div class="curve-axis-compare">
            <span>
              交互 手填 <b>{{ curveAxisCompare.interactionsFilled ?? '—' }}</b>
              / 实打 <b>{{ curveAxisCompare.interactionsPlayed ?? '—' }}</b>
              <span v-if="curveAxisCompare.nullReason.interactionsFilled" class="td-muted">（{{ curveAxisCompare.nullReason.interactionsFilled }}）</span>
            </span>
            <span>
              合轴吸收 <b>{{ curveAxisCompare.absorb === null ? '—' : fmt(curveAxisCompare.absorb * 100, 0) + '%' }}</b>
              <span v-if="curveAxisCompare.nullReason.absorb" class="td-muted">（{{ curveAxisCompare.nullReason.absorb }}）</span>
            </span>
            <span>
              合轴节省 <b>{{ curveAxisCompare.overlapSeconds === null ? '—' : fmt(curveAxisCompare.overlapSeconds, 2) + 's' }}</b>
              <span v-if="curveAxisCompare.nullReason.overlapSeconds" class="td-muted">（{{ curveAxisCompare.nullReason.overlapSeconds }}）</span>
            </span>
          </div>
          <div v-if="curveAxisDetail.skipTotals.length > 0" class="curve-axis-skips">
            跳过原因：
            <span v-for="(t, ti) in curveAxisDetail.skipTotals" :key="t.reason" class="curve-axis-skip-tag">
              {{ t.text }} <b>{{ t.count }}</b> 招<template v-if="ti < curveAxisDetail.skipTotals.length - 1">、</template>
            </span>
          </div>
          <div v-if="curveAxisDetail.skipped.length > 0" class="curve-axis-list">
            <div class="td-muted">被跳过的动作（{{ curveAxisDetail.skipped.length }} 条）</div>
            <div v-for="(k, ki) in curveAxisDetail.skipped" :key="'sk' + ki" class="curve-axis-row curve-axis-row-skip">
              <span class="curve-axis-slot">{{ slotLabels[k.slot] ?? (k.slot + 1) + ' 号位' }}</span>
              <span class="curve-axis-move">{{ k.name }}</span>
              <span class="curve-axis-reason">{{ k.reasonText }}</span>
            </div>
          </div>
          <div v-if="curveAxisDetail.executed.length > 0" class="curve-axis-list">
            <div class="td-muted">轴内实际执行（{{ curveAxisDetail.executed.length }} 条）</div>
            <div v-for="(e, ei) in curveAxisDetail.executed" :key="'ex' + ei" class="curve-axis-row">
              <span class="curve-axis-slot">{{ slotLabels[e.slot] ?? (e.slot + 1) + ' 号位' }}</span>
              <span class="curve-axis-move">{{ e.name }}</span>
              <span class="curve-axis-count">{{ fmt(e.count, 2) }} 次<template v-if="Math.abs(e.inAxisCount - e.count) > 1e-9">（窗内 {{ fmt(e.inAxisCount, 2) }}）</template></span>
            </div>
          </div>
          <div v-else-if="curveAxisDetail.kind !== 'none'" class="empty-hint">
            引擎这一档没有执行任何轴内动作（轴被弃或全被门控掉）——如实为空，不补造。
          </div>
        </div>
        <div v-if="curvePool.pool.value" class="compare-note curve-note">
          总伤害 {{ compact(curvePool.pool.value.damage) }} · 迭代 {{ curvePool.pool.value.resourceResult.iterations }} 次
          {{ curvePool.pool.value.resourceResult.converged ? '·已收敛' : '·未收敛' }}
          · 失衡 {{ curvePool.pool.value.stunPool?.stunCount ?? 0 }} 次
          · 连携 {{ curvePool.pool.value.stunPool?.chainCountTotal ?? 0 }} 次
          · 重算耗时 {{ fmt(curvePool.pool.value.ms, 0) }}ms
        </div>
        <!-- **完整资源池 = 资源页那个共享视图**（用户 2026-11-03 逐字：「我在很多地方的比较中都会要求
             **完整的资源展示页显示**，**资源页的一切**支撑了结果的有效性和可溯源性」）。
             与 `views/ResultPage.vue` 是**同一个组件、同一条快照构造入口**（`resourcePoolSnapshotFromCalc`
             跑在**该档的重放场景**里）：池摘要 / 失衡池 / 轴窗卡 / 异常池 / 虚拟面板 / 异常事件 /
             特殊动作 / 队伍总览 / 伤害占比 / 伤害来源 / 伤害池 / 三角色资源卡全在，**不裁剪**（完整 = 默认全含）。
             缺读数（非轴队 / 弃轴 / 未采）由视图**如实写「无/未采 + 原因」**，不补造、不编 0。 -->
        <ResourcePoolView
          :snapshot="curvePool.pool.value"
          :title="poolTitle"
          :reason="poolReason"
        />
      </template>
      <!-- 本图的改动清单（用户 2026-11-29：「需要标注该图做了哪些修改」）：
           与修改面板同源（`stores/pointOverride#legendOf`），前提翻转（金数/尺子）单独标黄。 -->
      <PointModificationLegend :legends="pointOverride.allLegends.value" />
    </n-card>
</template>

<script setup lang="ts">
import { NButton, NCard } from 'naive-ui'
import InteractionTierComparison from '@/components/InteractionTierComparison.vue'
import PointOverridePanel from '@/components/PointOverridePanel.vue'
import ResourcePoolView from '@/components/ResourcePoolView.vue'
import PointModificationLegend from '@/components/PointModificationLegend.vue'
import type { TeamCompareController } from './controller'

const props = defineProps<{ c: TeamCompareController['pointEditor'] }>()
const {
  activeInteractionTier,
  closePointPool,
  compact,
  curveAxisCompare,
  curveAxisDetail,
  curvePool,
  fmt,
  pointOverride,
  poolChangedKeys,
  poolPick,
  poolReason,
  poolTitle,
  runTierComparison,
  selectInteractionTier,
  slotLabels,
  stateKeyLabel,
  tierError,
  tierResults,
  tierRows,
  tierRunning,
} = props.c
</script>

<style scoped src="../comparePage/team-compare-page.css"></style>
