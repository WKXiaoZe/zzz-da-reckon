<template>
  <div class="pp-runs">
    <div class="pp-runs-head">
      <span class="pp-runs-title">已保存运行（{{ runs.length }}）</span>
      <span class="pp-runs-rule">最多 {{ maxCount }} 条、共 {{ (maxBytes / 1000000).toFixed(1) }} MB，超出淘汰最旧；仅存本机，不跨设备同步</span>
      <n-button size="tiny" :disabled="runs.length === 0" @click="exportRuns()">导出全部</n-button>
      <n-button size="tiny" @click="fileInput?.click()">导入</n-button>
      <input ref="fileInput" type="file" accept=".json,application/json" style="display:none" @change="onImportFile" />
    </div>
    <div v-if="message" class="pp-runs-message">{{ message }}</div>
    <div v-if="runs.length === 0" class="pp-runs-empty">
      规划完成后，用「保存本次运行」把输入与结果存下来；两次运行可勾选 A/B 比较输入差与结果差。
    </div>
    <table v-else class="pp-runs-table">
      <thead>
        <tr>
          <th>名称</th>
          <th>保存时间</th>
          <th>总分</th>
          <th>花费（菲林）</th>
          <th>期数</th>
          <th>比较</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="run in runs" :key="run.id">
          <td>
            <n-input
              :value="run.name" size="tiny" class="pp-runs-name"
              @update:value="emit('rename', run.id, $event)"
            />
          </td>
          <td>{{ run.createdAt.slice(0, 10) }}</td>
          <td>{{ fmt(run.summary.totalScore, 0) }}</td>
          <td>{{ compact(run.summary.totalSpent) }}</td>
          <td>{{ run.summary.periods }}</td>
          <td class="pp-runs-ab">
            <label><input type="radio" name="pp-run-a" :checked="compareA === run.id" @change="compareA = run.id" /> A</label>
            <label><input type="radio" name="pp-run-b" :checked="compareB === run.id" @change="compareB = run.id" /> B</label>
          </td>
          <td class="pp-runs-actions">
            <n-button size="tiny" type="primary" @click="emit('load', run)">载入</n-button>
            <n-button size="tiny" @click="exportRuns([run.id])">导出</n-button>
            <n-button size="tiny" @click="emit('remove', run.id)">删除</n-button>
          </td>
        </tr>
      </tbody>
    </table>

    <!-- A/B 差分：输入差 + 结果差（不新增图表，直接复用表格） -->
    <div v-if="diff && runA && runB" class="pp-runs-diff">
      <div class="pp-runs-diff-head">
        A = {{ runA.name }}（{{ runA.createdAt.slice(0, 10) }}）· B = {{ runB.name }}（{{ runB.createdAt.slice(0, 10) }}）
      </div>
      <div class="pp-runs-diff-result">
        总分 {{ fmt(diff.totalScore.a, 0) }} → {{ fmt(diff.totalScore.b, 0) }}（Δ {{ signed(diff.totalScore.delta) }}）
        · 花费 {{ compact(diff.totalSpent.a) }} → {{ compact(diff.totalSpent.b) }}（Δ {{ signed(diff.totalSpent.delta) }}）
        · 终态银行 {{ compact(diff.finalBank.a) }} → {{ compact(diff.finalBank.b) }}（Δ {{ signed(diff.finalBank.delta) }}）
        · 期数 {{ diff.periods.a }} → {{ diff.periods.b }}
      </div>
      <template v-if="diff.inputs.length > 0">
        <div class="pp-runs-diff-sub">输入差</div>
        <table class="pp-runs-table">
          <thead><tr><th>参数</th><th>A</th><th>B</th></tr></thead>
          <tbody>
            <tr v-for="row in diff.inputs" :key="row.key">
              <td>{{ row.key.startsWith('custom:') ? '起点持有 · ' + nameOf(row.key.slice(7)) : row.label }}</td>
              <td>{{ row.key === 'team' ? teamNames(row.a) : row.a }}</td>
              <td>{{ row.key === 'team' ? teamNames(row.b) : row.b }}</td>
            </tr>
          </tbody>
        </table>
      </template>
      <div v-else class="pp-runs-diff-sub">输入完全一致（只有结果不同）</div>
      <template v-if="diff.holdings.length > 0">
        <div class="pp-runs-diff-sub">终态持有档位差（0 = 未持有；档位 = 0 本体未抽 / 1 本体 / 2 专武 / 3 满配）</div>
        <table class="pp-runs-table">
          <thead><tr><th>卡</th><th>A 档位</th><th>B 档位</th></tr></thead>
          <tbody>
            <tr v-for="h in diff.holdings" :key="h.agentId">
              <td>{{ nameOf(h.agentId) }}</td><td>{{ h.a }}</td><td>{{ h.b }}</td>
            </tr>
          </tbody>
        </table>
      </template>
      <template v-if="diff.values.length > 0">
        <div class="pp-runs-diff-sub">VCG 价值差（— = 那次运行没跑 VCG 或该卡不在台账，不是价值 0）</div>
        <table class="pp-runs-table">
          <thead><tr><th>卡</th><th>A 价值</th><th>B 价值</th></tr></thead>
          <tbody>
            <tr v-for="v in diff.values" :key="v.agentId">
              <td>{{ nameOf(v.agentId) }}</td>
              <td>{{ v.a === null ? '—' : fmt(v.a, 0) }}</td>
              <td>{{ v.b === null ? '—' : fmt(v.b, 0) }}</td>
            </tr>
          </tbody>
        </table>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 抽卡规划 AnalysisRun 列表与 A/B 差分视图（任务 07）。
 *
 * 纯展示组件：数据与持久化全在父组件（PullPlannerChart）持有的 analysisRun store 里；
 * 这里只管列表渲染、行内重命名（输入即改名）、A/B 选择与差分展示、导出文件下载、导入文件读取。
 * 差分 = 输入差（规划参数 + 逐卡起点持有 + 队伍/敌人快照）与结果差（总分/花费/银行/期数/
 * 终态档位/VCG 价值），复用表格，不新增图表。
 */
import { computed, ref } from 'vue'
import { NButton, NInput } from 'naive-ui'
import {
  ANALYSIS_RUN_MAX_BYTES,
  ANALYSIS_RUN_MAX_COUNT,
  diffRuns,
  serializeRuns,
  type AnalysisRun,
} from '@/composables/analysisRun'
import { compact, fmt } from '@/utils/format'

const props = defineProps<{
  runs: AnalysisRun[]
  /** 卡名查询（catalogStore.agentName；差分表用，不复制 catalog） */
  nameOf: (agentId: string) => string
  /** 保存/载入/导入等操作的结果提示（含错误；由父组件写入） */
  message: string | null
}>()
const emit = defineEmits<{
  load: [run: AnalysisRun]
  rename: [id: string, name: string]
  remove: [id: string]
  importText: [text: string]
}>()

const maxCount = ANALYSIS_RUN_MAX_COUNT
const maxBytes = ANALYSIS_RUN_MAX_BYTES
const fileInput = ref<HTMLInputElement | null>(null)

const compareA = ref<string | null>(null)
const compareB = ref<string | null>(null)
const runA = computed(() => props.runs.find(r => r.id === compareA.value) ?? null)
const runB = computed(() => props.runs.find(r => r.id === compareB.value) ?? null)
const diff = computed(() => (runA.value && runB.value && runA.value.id !== runB.value.id ? diffRuns(runA.value, runB.value) : null))

function signed(v: number): string {
  return (v > 0 ? '+' : '') + fmt(v, 0)
}

function teamNames(ids: string): string {
  if (!ids || ids === '—') return '—'
  return ids.split('+').map(props.nameOf).join(' / ')
}

/** 导出 = 当前 schema 的 JSON 文件下载（单条与全部同形状，导入可回读） */
function exportRuns(ids?: string[]) {
  const text = serializeRuns(ids ? props.runs.filter(r => ids.includes(r.id)) : props.runs)
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'pull-planner-runs-' + new Date().toISOString().slice(0, 10) + '.json'
  a.click()
  URL.revokeObjectURL(url)
}

async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  emit('importText', await file.text())
}
</script>

<style scoped>
.pp-runs { margin-top: 10px; border-top: 1px dashed var(--wa-30, #444); padding-top: 8px; }
.pp-runs-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pp-runs-title { font-weight: 600; }
.pp-runs-rule { font-size: 12px; opacity: 0.65; }
.pp-runs-message { margin-top: 6px; font-size: 12px; color: var(--app-primary, #63b3ed); white-space: pre-wrap; }
.pp-runs-empty { margin-top: 6px; font-size: 12px; opacity: 0.65; }
.pp-runs-table { margin-top: 6px; width: 100%; border-collapse: collapse; font-size: 12px; }
.pp-runs-table th, .pp-runs-table td { padding: 3px 6px; text-align: left; border-bottom: 1px solid var(--wa-30, #333); }
.pp-runs-name { min-width: 140px; }
.pp-runs-ab { white-space: nowrap; }
.pp-runs-ab label { margin-right: 6px; cursor: pointer; }
.pp-runs-actions { white-space: nowrap; }
.pp-runs-actions .n-button { margin-right: 4px; }
.pp-runs-diff { margin-top: 8px; }
.pp-runs-diff-head { font-weight: 600; }
.pp-runs-diff-result { margin-top: 4px; font-size: 12px; }
.pp-runs-diff-sub { margin-top: 6px; font-size: 12px; opacity: 0.75; }
</style>
