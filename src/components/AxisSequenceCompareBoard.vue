<template>
  <div class="axis-compare-board">
    <n-card size="small" bordered class="board-card">
      <template #header>
        <div class="card-head">
          <span>对比操作板</span>
          <n-tag size="small" :type="mode === 'local' ? 'warning' : 'success'" round>
            {{ mode === 'local' ? '只看本槽（未覆盖全队）' : '整队重算' }}
          </n-tag>
        </div>
      </template>

      <n-collapse :default-expanded-names="['window', 'rules', 'sequence']">
        <n-collapse-item title="失衡窗口（前后两侧都能自由加宽）" name="window">
          <div class="field-grid">
            <label class="field">
              <span>失衡前留白（秒）</span>
              <n-input-number v-model:value="window.preSeconds" :min="0" :step="0.5" size="small" />
            </label>
            <label class="field">
              <span>失衡窗宽（秒）</span>
              <n-input-number v-model:value="window.duration" :min="1" :step="0.5" size="small" />
            </label>
            <label class="field">
              <span>失衡后留白（秒）</span>
              <n-input-number v-model:value="window.postSeconds" :min="0" :step="0.5" size="small" />
            </label>
            <label class="field">
              <span>BOSS 失衡易伤（%）</span>
              <n-input-number v-model:value="rules.stunVulnPct" :min="0" :step="5" size="small" />
            </label>
            <label class="field">
              <span>对比窗口数</span>
              <n-input-number v-model:value="windowCount" :min="1" :max="20" :step="1" size="small" />
            </label>
          </div>
          <p class="hint">负起点 = 失衡前起手；起点超过窗宽 = 收招落在失衡后（画布会自动扩到覆盖全部动作，不会被裁掉）。对比窗口数 &gt; 1 时整局按 N 次失衡重复同一轴，连携损失与烬痕收益都会按窗数放大。</p>
        </n-collapse-item>

        <n-collapse-item title="烬痕规则 / 命座（逐槽位）" name="rules">
          <div class="field-grid">
            <label v-for="slot in 3" :key="slot" class="field">
              <span>槽 {{ slot - 1 }} 命座</span>
              <n-input-number v-model:value="rules.cinema[slot - 1]" :min="0" :max="6" size="small" />
            </label>
          </div>
          <p class="hint">挽昼二命把烬痕积攒整体 ×1.3，并让「其他招式」也按实际伤害的 25% 积攒；规则由角色模块给出，页面不复制数值。</p>
        </n-collapse-item>

        <n-collapse-item title="两条序列（时间轴条目）" name="sequence">
          <div class="seq-columns">
            <div v-for="(side, key) in sides" :key="key" class="seq-col">
              <div class="seq-head">
                <strong>{{ key === 'before' ? 'A 方案' : 'B 方案' }}</strong>
                <n-button size="tiny" quaternary @click="addAction(key)">加动作</n-button>
              </div>
              <div v-for="(act, idx) in side" :key="idx" class="seq-row">
                <n-select v-model:value="act.moveId" :options="moveOptions" size="tiny" filterable style="min-width: 150px" />
                <n-input-number v-model:value="act.startTime" :step="0.1" size="tiny" style="width: 88px">
                  <template #prefix>@</template>
                </n-input-number>
                <n-input-number v-model:value="act.count" :min="0.1" :step="0.1" size="tiny" style="width: 78px" />
                <n-button size="tiny" tertiary type="error" @click="side.splice(idx, 1)">删</n-button>
              </div>
              <div class="seq-meta">
                <span>净耗时 {{ fmt(workOf(key), 2) }}s</span>
                <n-button size="tiny" tertiary type="warning" @click="dropChain(key)">删 1 次连携</n-button>
                <n-button size="tiny" tertiary @click="pullIntoWindow(key)">把末招移入失衡</n-button>
              </div>
            </div>
          </div>
          <p class="hint">「等时间」按动作净耗时补齐较短一侧的平A（不把轴内空隙算成消耗）；实际执行时间与资源差会在结果里单列。</p>
        </n-collapse-item>
      </n-collapse>

      <div class="actions">
        <n-select
          v-model:value="presetKey"
          :options="presetOptions"
          placeholder="从预设轴载入（两侧相同，再改）"
          size="small"
          clearable
          style="min-width: 260px"
          :disabled="loading || presetOptions.length === 0"
        />
        <n-button size="small" :disabled="loading || !presetKey" @click="$emit('load-preset', presetKey)">载入</n-button>
        <span v-if="presetOptions.length === 0" class="muted">当前队伍没有匹配到的轴预设（换队或先在失衡轴页捏一条）</span>
        <n-button type="primary" :loading="loading" @click="$emit('run')">计算净盈亏</n-button>
        <span class="muted">{{ statusText }}</span>
      </div>
    </n-card>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { NCard, NCollapse, NCollapseItem, NInputNumber, NSelect, NButton, NTag } from 'naive-ui'
import type { AxisSequenceDraft, AxisSequenceSideKey, AxisSequenceWindowDraft } from '@/composables/axisSequenceComparison'
import { fmt } from '@/utils/format'

const props = defineProps<{
  window: AxisSequenceWindowDraft
  rules: { stunVulnPct: number; cinema: [number, number, number] }
  sides: Record<AxisSequenceSideKey, AxisSequenceDraft[]>
  moveOptions: { label: string; value: string }[]
  workOf: (key: AxisSequenceSideKey) => number
  loading: boolean
  statusText: string
  mode: 'local' | 'team'
  /** 可载入的轴预设（当前队伍匹配到的；空 = 没有可用预设） */
  presetOptions: { label: string; value: string }[]
}>()
const presetKey = defineModel<string | null>('presetKey', { default: null })
const windowCount = defineModel<number>('windowCount', { default: 1 })

const emit = defineEmits<{
  (e: 'run'): void
  (e: 'load-preset', key: string | null): void
  (e: 'drop-chain', key: AxisSequenceSideKey): void
  (e: 'pull-into-window', key: AxisSequenceSideKey): void
}>()

const window = computed(() => props.window)
const rules = computed(() => props.rules)
const sides = computed(() => props.sides)
const moveOptions = computed(() => props.moveOptions)

function addAction(key: AxisSequenceSideKey): void {
  const list = props.sides[key]
  const last = list[list.length - 1]
  list.push({ slot: last?.slot ?? 0, moveId: 'basic', count: 1, startTime: (last?.startTime ?? 0) + 1 })
}
function dropChain(key: AxisSequenceSideKey): void { emit('drop-chain', key) }
function pullIntoWindow(key: AxisSequenceSideKey): void { emit('pull-into-window', key) }
</script>

<style scoped>
.board-card { background: var(--app-panel); }
.card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.field-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px 14px; }
.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--app-text-dim); }
.seq-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 16px; }
.seq-col { display: flex; flex-direction: column; gap: 6px; }
.seq-head { display: flex; align-items: center; justify-content: space-between; }
.seq-row { display: flex; align-items: center; gap: 6px; }
.seq-meta { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--app-text-dim); flex-wrap: wrap; }
.hint { margin: 6px 0 0; font-size: 12px; color: var(--app-text-dim); line-height: 1.6; }
.actions { display: flex; align-items: center; gap: 10px; margin-top: 12px; flex-wrap: wrap; }
.muted { color: var(--app-text-dim); font-size: 12px; }
</style>
