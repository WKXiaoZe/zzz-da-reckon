<template>
  <n-card size="small" :bordered="true" class="point-mod-legend">
    <template #header>
      <div class="pml-head">
        <span class="pml-title">这张图做过的修改</span>
        <n-tag size="tiny" type="warning" :bordered="false">{{ legends.length }} 点</n-tag>
        <span class="pml-sub">
          改动只作用于各自那一点；<b>带「非同等条件」的项</b>说明该点的对比前提已变（金数/尺子不同），不可直接与其它点比大小。
        </span>
      </div>
    </template>
    <div v-if="legends.length === 0" class="pml-empty">
      本图没有任何改动——所有点都是引擎按当前口径算出来的原值。
    </div>
    <div v-else class="pml-rows">
      <div v-for="l in legends" :key="l.id" class="pml-row">
        <span class="pml-label">{{ l.label }}</span>
        <span class="pml-text">{{ l.text }}</span>
        <span v-if="l.deltaPct != null" class="pml-delta" :class="l.deltaPct >= 0 ? 'up' : 'down'">
          {{ l.deltaPct >= 0 ? '+' : '' }}{{ fmt(l.deltaPct * 100, 2) }}%
        </span>
        <span v-if="l.checks.length > 0" class="pml-warn">
          ⚠ 非同等条件：{{ l.checks.join('、') }}
        </span>
      </div>
    </div>
  </n-card>
</template>

<script setup lang="ts">
/**
 * **图注：这张图做过的修改**（用户 2026-11-29：「需要标注该图做了哪些修改」）。
 *
 * 用户原话的下一句是重点：「有些对比固定了金数，你这里修改之后就需要正确标注，**不能说改了以后
 * 别人图表显示 6 金对比，结果其中有个悄悄弄成 36 金**，就不公平了」⇒ 标注分两层：
 *
 * 1. **改了什么**（`PointOverride` 逐条）——让人能复现；
 * 2. **前提有没有被改掉**（`PointConstraintCheck.changed`）——让人知道这个点还能不能跟别的点比。
 *
 * 组件只吃 `legends`（`stores/pointOverride#legends` 的产物），不自己算：
 * 图注与修改面板必须是同一份口径，否则两处措辞/判断会漂（这正是「悄悄改了」的土壤）。
 */
import { computed } from 'vue'
import { NCard, NTag } from 'naive-ui'
import { fmt } from '@/utils/format'
import type { PointModLegendRow } from '@/types/pointOverride'

const props = defineProps<{
  legends: PointModLegendRow[]
  /** 标题（默认「这张图做过的修改」） */
  title?: string
}>()

const legends = computed(() => props.legends)
</script>

<style scoped>
.point-mod-legend { margin-top: 10px; min-width: 0; }
.pml-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.pml-title { font-size: 13px; font-weight: 600; color: var(--app-text-solid); }
.pml-sub { font-size: 11px; color: var(--app-text-dim); }
.pml-empty { font-size: 12px; color: var(--app-text-dim); }
.pml-rows { display: flex; flex-direction: column; gap: 4px; }
.pml-row { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; font-size: 12px; }
.pml-label { font-weight: 600; color: var(--app-text); min-width: 120px; }
.pml-text { color: var(--app-text-dim); flex: 1 1 240px; min-width: 0; overflow-wrap: anywhere; }
.pml-delta { font-weight: 600; }
.pml-delta.up { color: var(--c-success-strong); }
.pml-delta.down { color: var(--c-danger-strong); }
.pml-warn {
  flex-basis: 100%; font-size: 11px; color: var(--c-warning-strong);
  background: var(--c-warning-soft); border-radius: 4px; padding: 2px 6px;
}
@media (max-width: 520px) { .pml-label { min-width: 0; } }
</style>
