<template>
  <n-card size="small" :bordered="true" class="tier-card" data-testid="interaction-tier-comparison">
    <template #header>
      <div class="tier-head">
        <span>四档交互对照</span>
        <n-button size="tiny" type="primary" :loading="running" data-testid="run-tier-comparison" @click="emit('run')">
          {{ rows.length ? '重新计算四档' : '计算四档对照' }}
        </n-button>
      </div>
    </template>
    <div class="tier-note">
      仅在点击按钮后计算 manual / zero / optimal / max。每档从来源点的独立现场重算并保存 PointScene；
      点击一行切换下方局部修改面板，原图点不会被覆盖。
    </div>
    <div v-if="error" class="tier-error" data-testid="tier-error">{{ error }}</div>
    <div v-if="rows.length === 0" class="tier-empty">尚未计算四档；点图点不会自动触发这四套引擎求值。</div>
    <div v-else class="tier-table-wrap">
      <table class="tier-table">
        <thead><tr>
          <th>交互档位</th><th>原伤害</th><th>原 DPS</th><th>相对 manual</th>
          <th>实际交互数</th><th>修改后伤害 / DPS</th><th>条件说明</th>
        </tr></thead>
        <tbody>
          <tr
            v-for="row in rows" :key="row.pointId"
            :class="{ active: row.tier === activeTier }"
            :data-tier="row.tier"
            @click="emit('select', row.tier)"
          >
            <td><button type="button" class="tier-select" :data-testid="'select-tier-' + row.tier">{{ row.label }}</button></td>
            <td>{{ fmt(row.damage, 0) }}</td>
            <td>{{ fmt(row.dps, 0) }}</td>
            <td>{{ signed(row.deltaDamage) }}<template v-if="row.deltaPct !== null">（{{ signed(row.deltaPct * 100) }}%）</template></td>
            <td>{{ fmt(row.actualInteractions, 2) }}</td>
            <td>
              <template v-if="results[row.pointId]">
                {{ fmt(results[row.pointId]!.damage, 0) }} / {{ fmt(results[row.pointId]!.damage / row.battleTime, 0) }}
              </template>
              <span v-else class="muted">未局部重算</span>
            </td>
            <td class="warning-cell">
              <span v-if="row.warning">{{ row.warning }}</span>
              <span v-if="changedChecks(row.pointId).length" class="changed">
                ⚠ 非同等条件：{{ changedChecks(row.pointId).join('、') }}
              </span>
              <span v-if="!row.warning && !changedChecks(row.pointId).length" class="muted">基准</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </n-card>
</template>

<script setup lang="ts">
import { NButton, NCard } from 'naive-ui'
import { fmt } from '@/utils/format'
import type { InteractionTier, InteractionTierRow } from '@/composables/teamComparePointScenes'
import type { PointRecomputeResult } from '@/types/pointOverride'

const props = defineProps<{
  rows: InteractionTierRow[]
  activeTier: InteractionTier
  running: boolean
  error?: string
  results: Record<string, PointRecomputeResult | undefined>
}>()
const emit = defineEmits<{ run: []; select: [tier: InteractionTier] }>()

function signed(value: number): string {
  return (value > 0 ? '+' : '') + fmt(value, 2)
}
function changedChecks(pointId: string): string[] {
  return (props.results[pointId]?.checks ?? []).filter(check => check.changed).map(check => check.label)
}
</script>

<style scoped>
.tier-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.tier-note { color: var(--fg-2); font-size: 12px; line-height: 1.65; margin-bottom: 10px; }
.tier-empty { color: var(--fg-3); padding: 12px 0; }
.tier-error { color: var(--c-error-strong); padding: 8px 0; }
.tier-table-wrap { overflow-x: auto; }
.tier-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.tier-table th, .tier-table td { border-bottom: 1px solid var(--app-border); padding: 7px 8px; text-align: right; white-space: nowrap; }
.tier-table th:first-child, .tier-table td:first-child, .tier-table th:last-child, .tier-table td:last-child { text-align: left; }
.tier-table tbody tr { cursor: pointer; }
.tier-table tbody tr:hover, .tier-table tbody tr.active { background: var(--wa-45); }
.tier-select { border: 0; background: transparent; color: var(--link-color); cursor: pointer; padding: 0; font: inherit; }
.warning-cell { white-space: normal; min-width: 220px; max-width: 360px; color: var(--fg-2); }
.changed { display: block; color: var(--c-error-strong); }
.muted { color: var(--fg-3); }
</style>
