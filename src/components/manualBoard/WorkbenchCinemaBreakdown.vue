<template>
  <section class="wb-cinema-breakdown" aria-label="属性与其他贡献分解">
    <div v-if="!eligible" class="wb-cinema-na">N/A<span v-if="reason"> · {{ reason }}</span></div>
    <div v-else-if="rows.length === 0" class="wb-cinema-na">N/A · 暂无可展示的同帧分解</div>
    <div v-else class="wb-cinema-table-wrap">
      <table>
        <thead><tr><th>分解</th><th>A0 · 属性独立</th><th>O0 · 其他独立</th><th>交互 I</th><th>φA · 属性摊半</th><th>φO · 其他摊半</th></tr></thead>
        <tbody>
          <tr v-for="row in rows" :key="row.label">
            <th>{{ row.label }}</th>
            <td>{{ show(row.a0) }}</td><td>{{ show(row.o0) }}</td><td>{{ show(row.interaction) }}</td>
            <td>{{ show(row.phiA) }}</td><td>{{ show(row.phiO) }}</td>
          </tr>
        </tbody>
      </table>
      <p>φA / φO 各摊入 I/2；无数据、非伤害或不同帧均为 N/A，不补 0。</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { fmt } from '@/utils/format'
export interface WorkbenchCinemaBreakdownRow {
  label: string
  a0: number | null
  o0: number | null
  interaction: number | null
  phiA: number | null
  phiO: number | null
}
withDefaults(defineProps<{
  rows: WorkbenchCinemaBreakdownRow[]
  eligible: boolean
  reason?: string
}>(), { reason: '' })
function show(value: number | null): string {
  return value === null || !Number.isFinite(value) ? 'N/A' : fmt(value, 2)
}
</script>

<style scoped>
.wb-cinema-breakdown { min-width: 0; }
.wb-cinema-na { padding: 10px; border: 1px dashed var(--app-border); border-radius: var(--radius-sm); color: var(--fg-3); font-size: 12px; }
.wb-cinema-table-wrap { overflow-x: auto; }
table { width: 100%; min-width: 650px; border-collapse: collapse; font-size: 12px; color: var(--app-text); }
th, td { padding: 6px 8px; border-bottom: 1px solid var(--app-border); text-align: right; font-variant-numeric: tabular-nums; }
th:first-child { text-align: left; }
thead th { color: var(--fg-3); font-weight: 500; background: var(--app-tablehead-bg); }
p { margin: 6px 0 0; color: var(--fg-3); font-size: 11px; }
</style>
