<template>
  <div class="axis-cmp-page">
    <n-card size="small" bordered class="intro-card">
      <template #header><span>双序列失衡轴对比</span></template>
      <template #header-extra>
        <span class="muted">A/B 两支动作序列各自独立求值；等时间、资源差与逐招损益分开列账</span>
      </template>
      <p class="lead">
        典型问题：旗令招「终结技：此行，共赴前路」打在失衡外；放弃一次连携把它挪进失衡，吃满易伤、
        它积攒的烬痕也随之变大，但少了一次强力招式。这里把「连携损失」「招式失衡收益」「烬痕修正」
        「平A补时」逐项列出来，再给净盈亏。烬痕积攒名单以原文为准（见下），不在名单里的招式移进去只涨直伤。
      </p>
    </n-card>

    <AxisSequenceCompareBoard
      :window="windowDraft"
      :rules="rules"
      :sides="drafts"
      :move-options="moveOptions"
      :work-of="workOf"
      :loading="loading"
      :status-text="statusText"
      v-model:window-count="windowCount"
      :mode="mode"
      @run="run"
      @load-preset="loadPreset"
      @load-e2="loadE2Demo"
      @load-wishcore="loadWishCoreDemo"
      @drop-chain="dropChain"
      @pull-into-window="pullIntoWindow"
    />

    <n-alert v-if="error" type="error" title="对比失败" closable @close="error = ''">{{ error }}</n-alert>

    <template v-if="result">
      <n-card size="small" bordered class="verdict-card">
        <template #header>
          <span>结论：{{ verdictText }}</span>
        </template>
        <template #header-extra>
          <n-tag :type="result.delta.netDamage >= 0 ? 'success' : 'error'" round size="small">
            净差 {{ signed(result.delta.netDamage) }}
          </n-tag>
        </template>
        <div class="metric-grid">
          <div class="metric"><span class="muted">A 方案总伤（含烬痕修正）</span><strong>{{ compact(result.before.totalDamage) }}</strong></div>
          <div class="metric"><span class="muted">B 方案总伤（含烬痕修正）</span><strong>{{ compact(result.after.totalDamage) }}</strong></div>
          <div class="metric"><span class="muted">动作净耗时差</span><strong>{{ signed(result.timeBalance.afterWorkSeconds - result.timeBalance.beforeWorkSeconds) }} s</strong></div>
          <div class="metric"><span class="muted">平A补时</span><strong>{{ result.timeBalance.fillerSide ? (result.timeBalance.fillerSide === 'after' ? 'B' : 'A') + ' 补 ' + fmt(result.timeBalance.fillerSeconds, 2) + 's' : '两侧相等' }}</strong></div>
          <div class="metric"><span class="muted">连携次数差</span><strong>{{ signed(result.resourceDifference.chainCount) }}</strong></div>
          <div class="metric"><span class="muted">能量/闪能消耗差</span><strong>{{ signed(result.resourceDifference.energySpent) }}</strong></div>
          <div class="metric"><span class="muted">平A秒数差</span><strong>{{ signed(result.resourceDifference.basicSeconds) }} s</strong></div>
        </div>
        <div class="resource-check" :class="{ ok: result.resourceCheck.balanced }">
          <n-tag :type="result.resourceCheck.balanced ? 'success' : 'warning'" size="small" round>
            {{ result.resourceCheck.balanced ? '等资源：可比' : '等资源：有差异（软约束）' }}
          </n-tag>
          <span v-for="issue in result.resourceCheck.issues" :key="issue" class="muted">{{ issue }}</span>
        </div>
        <n-alert v-for="w in result.warnings" :key="w" type="warning" :bordered="false" class="warn">{{ w }}</n-alert>
      </n-card>

      <n-card size="small" bordered>
        <template #header><span>逐项损益（按影响排序）</span></template>
        <template #header-extra><span class="muted">正 = B 更赚；分红=亏损项，绿色=收益项</span></template>
        <div class="delta-table">
          <div class="delta-head">
            <span>项目</span><span>A</span><span>B</span><span>B − A</span>
          </div>
          <div v-for="row in result.delta.rows" :key="row.key" class="delta-row" :class="{ gain: row.damage > 0, loss: row.damage < 0 }">
            <span class="name" :title="row.name">{{ row.name }}</span>
            <span>{{ compact(row.before) }}</span>
            <span>{{ compact(row.after) }}</span>
            <strong>{{ signed(row.damage) }}</strong>
          </div>
          <div class="delta-row total">
            <span class="name">合计</span>
            <span>{{ compact(result.before.totalDamage) }}</span>
            <span>{{ compact(result.after.totalDamage) }}</span>
            <strong>{{ signed(result.delta.netDamage) }}</strong>
          </div>
        </div>
      </n-card>

            <n-card size="small" bordered>
        <template #header><span>战斗侧指标对比（毁伤 / 喧响 / 异常 / 失衡）</span></template>
        <template #header-extra><span class="muted">全部取自引擎读数，不在此重算</span></template>
        <div class="delta-table">
          <div class="delta-head battle"><span>指标</span><span>A</span><span>B</span><span>B − A</span></div>
          <div v-for="row in battleRows" :key="row.label" class="delta-row battle">
            <span class="name">{{ row.label }}</span>
            <span>{{ row.fmt(row.before) }}</span>
            <span>{{ row.fmt(row.after) }}</span>
            <strong>{{ row.fmt(row.after - row.before) }}</strong>
          </div>
        </div>
        <p class="hint">毁伤次数/伤害是 0 命也有的烬痕第二来源（40%）；异常只统计触发次数与积蓄量，异常伤害已含在总伤里。</p>
      </n-card>

<n-card size="small" bordered>
        <template #header><span>时间带（实际执行轨迹）</span></template>
        <div v-for="side in ['before', 'after'] as const" :key="side" class="timeline-block">
          <div class="timeline-title">
            <strong>{{ side === 'before' ? 'A 方案' : 'B 方案' }}</strong>
            <span class="muted">动作净耗时 {{ fmt(sideData(side).declaredDuration, 2) }}s · 共 {{ sideData(side).windowCount }} 窗</span>
          </div>
          <div v-for="w in sideData(side).windowCount" :key="w" class="lane">
            <span class="lane-label">窗 {{ w }}</span>
            <svg :viewBox="'0 0 1000 66'" class="timeline-svg" role="img" :aria-label="side + ' 窗 ' + w">
              <rect :x="xOf(0)" :y="8" :width="Math.max(0, xOf(windowDraft.duration) - xOf(0))" height="24" class="stun-band" />
              <g v-for="(a, i) in sideData(side).executedActions.filter(x => x.window === w)" :key="i">
                <rect
                  :x="xOf(a.startTime)" :y="38" :width="Math.max(1.5, xOf(a.startTime + a.actionTime) - xOf(a.startTime))" height="20"
                  :class="['move-block', a.inAxisCount > 0 ? 'inside' : 'outside']"
                >
                  <title>{{ a.moveId }} @ {{ fmt(a.startTime, 2) }}s · {{ fmt(a.actionTime, 2) }}s · 窗内 {{ fmt(a.inAxisCount, 2) }}</title>
                </rect>
              </g>
              <line :x1="xOf(0)" :x2="xOf(0)" y1="6" y2="60" class="edge-line" />
              <line :x1="xOf(windowDraft.duration)" :x2="xOf(windowDraft.duration)" y1="6" y2="60" class="edge-line" />
            </svg>
          </div>
        </div>
        <p class="hint">蓝色 = 落在失衡内；灰色 = 至少一部分在窗外。每窗一行；多窗时各窗资源不重置（后窗可能因资源不足被截断）。</p>
      </n-card>

      <n-card size="small" bordered>
        <template #header><span>完整资源池（可追溯）</span></template>
        <n-collapse>
          <n-collapse-item title="A 方案资源池" name="a">
            <ResourcePoolView :snapshot="result.before.pool" title="A 方案" reason="轴对比页·独立场景重算" />
          </n-collapse-item>
          <n-collapse-item title="B 方案资源池" name="b">
            <ResourcePoolView :snapshot="result.after.pool" title="B 方案" reason="轴对比页·独立场景重算" />
          </n-collapse-item>
        </n-collapse>
      </n-card>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { NCard, NCollapse, NCollapseItem, NAlert, NTag, useMessage } from 'naive-ui'
import AxisSequenceCompareBoard from '@/components/AxisSequenceCompareBoard.vue'
import ResourcePoolView from '@/components/ResourcePoolView.vue'
import { useConfigStore } from '@/stores/config'
import { useCatalogStore } from '@/stores/catalog'
import { teamPresets } from '@/data/teamPresets'
import { pactUltDemoActions, e2DemoActions, wishCoreE2DemoActions, findChainBlockIndex, findPactUltDraft, resolveSunbringerDemoTeam } from '@/data/axisSequenceDemos'
import { agentCombos, agentAxisBlockActionTime } from '@/composables/agentMechanicView'
import { findMoveById } from '@/data/moveTableQueries'
import { chainMoveKind } from '@/data/chainMoveKind'
import { shortMoveLabel } from '@/utils/moveShortLabel'
import { compact, fmt } from '@/utils/format'
import { useResourceCalc } from '@/composables/useResourceCalc'
import {
  axisSequenceWorkSeconds,
  compareAxisSequences,
  type AxisSequenceComparison,
  type AxisSequenceDraft,
  type AxisSequenceSideKey,
  type AxisSequenceWindowDraft,
} from '@/composables/axisSequenceComparison'
import type { StunAxis, StunAxisAction } from '@/types/resource'

const configStore = useConfigStore()
const catalogStore = useCatalogStore()
const message = useMessage()
const calc = useResourceCalc()

const windowDraft = ref<AxisSequenceWindowDraft>({ preSeconds: 0, duration: 18, postSeconds: 0 })
const rules = ref({ stunVulnPct: 150, cinema: [2, 0, 0] as [number, number, number] })
/** 对比窗口数（1 = 单窗；N = 整局 N 次失衡都按同一轴打） */
const windowCount = ref(1)
const drafts = ref<Record<AxisSequenceSideKey, AxisSequenceDraft[]>>({ before: [], after: [] })
const result = ref<AxisSequenceComparison | null>(null)
const error = ref('')
const loading = ref(false)
const mode = ref<'local' | 'team'>('local')
const statusText = ref('未计算')
/** 示例固定用的队伍（载入示例时写入；手动改序列后仍沿用，避免静默换队） */
const demoTeam = ref<[string, string, string] | null>(null)

const durationOf = (moveId: string, slot: number, override?: number): number => {
  if (override !== undefined && override > 0) return override
  if (moveId === 'basic') return 1
  // 示例队伍只作用于求值场景，页面本地必须用同一份队伍取时长（否则示例的时长会算成 0）
  const agentId = demoTeam.value?.[slot] ?? configStore.team[slot]?.agentId ?? ''
  const skills = catalogStore.getAgentSkills(agentId)
  const declared = agentAxisBlockActionTime(agentId, {
    moveId,
    catalogActionTimeOf: id => findMoveById(skills, id)?.actionTime ?? 0,
  })
  return declared ?? findMoveById(skills, moveId)?.actionTime ?? 0
}

const moveOptions = computed(() => {
  const slot = configStore.team.find(c => c.agentId)?.slot ?? 0
  const agentId = configStore.team[slot]?.agentId ?? ''
  const skills = catalogStore.getAgentSkills(agentId)
  const out: { label: string; value: string }[] = [{ label: '平A（每秒）', value: 'basic' }]
  const seen = new Set<string>()
  for (const [comboId, combo] of Object.entries(agentCombos(agentId) ?? {})) {
    for (const move of combo.moves ?? []) {
      void comboId
      const id = String(move.moveId)
      if (seen.has(id)) continue
      seen.add(id)
      const name = findMoveById(skills, id)?.name?.zhCN
      out.push({ label: shortMoveLabel(name ?? id, id), value: id })
    }
  }
  for (const cat of skills?.categories ?? []) {
    for (const m of cat.moves) {
      const id = String(m.id)
      if (seen.has(id)) continue
      seen.add(id)
      const time = m.actionTime ?? 0
      if (!(time > 0)) continue
      out.push({ label: `[${cat.id}] ${shortMoveLabel(m.name?.zhCN, id)}`, value: id })
    }
  }
  return out
})

const workOf = (key: AxisSequenceSideKey) =>
  axisSequenceWorkSeconds(drafts.value[key].map(toAction), durationOf)

function toAction(a: AxisSequenceDraft): StunAxisAction {
  return {
    slot: a.slot, moveId: a.moveId, count: a.count, startTime: a.startTime,
    ...(a.duration !== undefined ? { duration: a.duration } : {}),
  }
}
function toAxis(name: string, actions: AxisSequenceDraft[]): StunAxis {
  return { name, kind: 'fallback', actions: actions.map(toAction) }
}
function sideData(side: AxisSequenceSideKey) {
  return side === 'before' ? result.value!.before : result.value!.after
}
function signed(v: number): string {
  const s = compact(Math.abs(v))
  return `${v >= 0 ? '+' : '−'}${s}`
}
const battleRows = computed(() => {
  const a = result.value?.before.battle
  const b = result.value?.after.battle
  if (!a || !b) return []
  const int = (v: number) => compact(v)
  const num = (v: number) => fmt(v, 0)
  return [
    { label: '毁伤次数', before: a.maimCount, after: b.maimCount, fmt: num },
    { label: '毁伤伤害', before: a.maimDamage, after: b.maimDamage, fmt: int },
    { label: '残痕点数', before: a.gashPoints, after: b.gashPoints, fmt: num },
    { label: '可用喧响', before: a.decibelTotal, after: b.decibelTotal, fmt: num },
    { label: '轴内喧响消耗', before: a.decibelSpentInAxis, after: b.decibelSpentInAxis, fmt: num },
    { label: '轴内能量消耗', before: a.energySpentInAxis, after: b.energySpentInAxis, fmt: num },
    { label: '异常触发次数', before: a.anomalyTriggers, after: b.anomalyTriggers, fmt: num },
    { label: '紊乱次数', before: a.disorderCount, after: b.disorderCount, fmt: num },
    { label: '异常积蓄总量', before: a.anomalyBuildup, after: b.anomalyBuildup, fmt: int },
    { label: '失衡值合计', before: a.stunBuildUp, after: b.stunBuildUp, fmt: int },
    { label: '失衡次数', before: a.stunCount, after: b.stunCount, fmt: num },
  ]
})

const verdictText = computed(() => {
  if (!result.value) return ''
  const d = result.value.delta
  return d.netDamage >= 0 ? 'B 方案更赚（把动作移进失衡值得）' : 'A 方案更赚（连携损失更大）'
})
/**
 * 时间带横轴 = **覆盖全部已排动作**的区间（含窗外的起手/收招），
 * 不是「留白滑块」的三段和——否则排到窗外的动作会被画布裁掉，看不见就等于没排。
 */
const timeSpan = computed(() => {
  const all = [...drafts.value.before, ...drafts.value.after]
  let lo = -Math.max(0, windowDraft.value.preSeconds)
  let hi = windowDraft.value.duration + Math.max(0, windowDraft.value.postSeconds)
  for (const a of all) {
    const d = a.duration ?? durationOf(a.moveId, a.slot)
    lo = Math.min(lo, a.startTime)
    hi = Math.max(hi, a.startTime + d * Math.max(0, a.count))
  }
  return { lo, hi, span: Math.max(1e-6, hi - lo) }
})
function xOf(t: number): number {
  const { lo, span } = timeSpan.value
  return Math.max(0, Math.min(1000, ((t - lo) / span) * 1000))
}

function loadWishCoreDemo(): void {
  const team = resolveSunbringerDemoTeam(teamPresets.map(p => p.team))
  if (!team) {
    message.warning('没找到挽昼双投轴预设，先用当前轴')
    return
  }
  demoTeam.value = [team[0], team[1], team[2]] as [string, string, string]
  const toDraft = (a: StunAxisAction): AxisSequenceDraft => ({
    slot: a.slot, moveId: a.moveId, count: a.count, startTime: a.startTime ?? 0,
    ...(a.duration !== undefined ? { duration: a.duration } : {}),
  })
  drafts.value.before = wishCoreE2DemoActions('outside').map(toDraft)
  drafts.value.after = wishCoreE2DemoActions('inside').map(toDraft)
  result.value = null
  statusText.value = '已载入愿核 E2 对照：A 在窗外、B 移进失衡（直伤与烬痕同时上升）'
}

function loadE2Demo(): void {
  const team = resolveSunbringerDemoTeam(teamPresets.map(p => p.team))
  if (!team) {
    message.warning('没找到挽昼双投轴预设，先用当前轴')
    return
  }
  demoTeam.value = [team[0], team[1], team[2]] as [string, string, string]
  const toDraft = (a: StunAxisAction): AxisSequenceDraft => ({
    slot: a.slot, moveId: a.moveId, count: a.count, startTime: a.startTime ?? 0,
    ...(a.duration !== undefined ? { duration: a.duration } : {}),
  })
  drafts.value.before = e2DemoActions('outside').map(toDraft)
  drafts.value.after = e2DemoActions('inside').map(toDraft)
  result.value = null
  statusText.value = '已载入 E2 对照：A 在窗外、B 移进失衡（0 命只涨直伤；2 命另涨「其他招式」烬痕）'
}

function loadPreset(): void {
  const team = resolveSunbringerDemoTeam(teamPresets.map(p => p.team))
  if (!team) {
    message.warning('没找到挽昼双投轴预设，先用当前轴')
    return
  }
  // 示例按**预设队伍**求值（当前队伍不一定是挽昼队；否则示例会静默跑在别的队上）
  const presetTeam = [team[0], team[1], team[2]] as [string, string, string]
  const toDraft = (a: StunAxisAction): AxisSequenceDraft => ({
    slot: a.slot, moveId: a.moveId, count: a.count, startTime: a.startTime ?? 0,
    ...(a.duration !== undefined ? { duration: a.duration } : {}),
  })
  demoTeam.value = presetTeam
  drafts.value.before = pactUltDemoActions('outside').map(toDraft)
  drafts.value.after = pactUltDemoActions('inside').map(toDraft)
  result.value = null
  statusText.value = '已载入对照：A 的旗令招在窗外；B 移进失衡（0 命看烬痕增加，2 命看 ×1.3 放大）'
}


function dropChain(key: AxisSequenceSideKey): void {
  const list = drafts.value[key]
  const idx = findChainBlockIndex(list, configStore.team, moveId => {
    const id = configStore.team[list[0]?.slot ?? 0]?.agentId ?? ''
    return chainMoveKind(catalogStore.getAgentSkills(id), moveId)
  })
  if (idx < 0) return
  const removed = list.splice(idx, 1)[0]!
  shiftAfter(list, removed.startTime, durationOf(removed.moveId, removed.slot, removed.duration))
  message.info('已删除 1 次连携；等时间补时会自动补平A')
}

function pullIntoWindow(key: AxisSequenceSideKey): void {
  const list = drafts.value[key]
  const target = findPactUltDraft(list)
  if (!target) {
    message.warning('该方案没有旗令招（此行，共赴前路）可移动')
    return
  }
  const idx = findChainBlockIndex(list, configStore.team, moveId => {
    const id = configStore.team[list[0]?.slot ?? 0]?.agentId ?? ''
    return chainMoveKind(catalogStore.getAgentSkills(id), moveId)
  })
  if (idx >= 0) list.splice(idx, 1)
  target.startTime = Math.max(0, Math.min(windowDraft.value.duration - 0.1, 10))
  message.info('已把旗令招移入失衡窗，并让出 1 次连携的时间')
}

function shiftAfter(list: AxisSequenceDraft[], from: number, seconds: number): void {
  for (const a of list) if (a.startTime > from) a.startTime = Math.max(0, a.startTime - seconds)
}

async function run(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    mode.value = demoTeam.value ? 'team' : 'local'
    const out = await compareAxisSequences({
      source: configStore,
      beforeAxis: toAxis('A 方案', drafts.value.before),
      afterAxis: toAxis('B 方案', drafts.value.after),
      durationOf,
      stunVuln: rules.value.stunVulnPct / 100,
      windowSeconds: windowDraft.value.duration,
      windowCount: windowCount.value,
      cinemaBySlot: { 0: rules.value.cinema[0], 1: rules.value.cinema[1], 2: rules.value.cinema[2] },
      ...(demoTeam.value ? { teamPreset: demoTeam.value } : {}),
    })
    result.value = out
    statusText.value = `已计算（${new Date().toLocaleTimeString()}）`
  } catch (e) {
    error.value = String((e as Error)?.message ?? e)
  } finally {
    loading.value = false
  }
}

// 首次进入用现场轴初始化，避免空板
if (drafts.value.before.length === 0 && configStore.stunAxes[0]) {
  drafts.value.before = configStore.stunAxes[0].actions.map(a => ({ slot: a.slot, moveId: a.moveId, count: a.count, startTime: a.startTime ?? 0, ...(a.duration !== undefined ? { duration: a.duration } : {}) }))
  drafts.value.after = drafts.value.before.map(a => ({ ...a }))
  windowDraft.value.duration = calc.windowDuration.value || 18
  statusText.value = '已用当前编辑轴初始化；也可载入挽昼双投示例'
}
</script>

<style scoped>
.axis-cmp-page { display: flex; flex-direction: column; gap: 12px; }
.intro-card { background: var(--app-panel); }
.lead { margin: 0; font-size: 13px; line-height: 1.7; color: var(--app-text-dim); }
.verdict-card { border: 1px solid var(--app-border); }
.metric-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
.metric { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; background: var(--app-inset); border-radius: 6px; }
.metric strong { font-size: 15px; color: var(--app-text-solid); }
.warn { margin-top: 8px; }
.resource-check { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 10px; padding: 8px 10px; border-radius: 6px; background: var(--app-inset); }
.resource-check.ok { border-left: 3px solid var(--app-accent-gold); }
.delta-table { display: flex; flex-direction: column; font-size: 12px; }
.delta-head, .delta-row { display: grid; grid-template-columns: minmax(180px, 2.2fr) repeat(3, minmax(80px, 1fr)); gap: 8px; padding: 5px 6px; align-items: center; }
.delta-head { color: var(--app-text-dim); border-bottom: 1px solid var(--app-border); }
.delta-row { border-bottom: 1px solid var(--app-border); }
.delta-row .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.delta-row.gain strong { color: var(--app-accent-gold); }
.delta-row.loss strong { color: #e5484d; }
.delta-head.battle, .delta-row.battle { grid-template-columns: minmax(150px, 2fr) repeat(3, minmax(90px, 1fr)); }
.delta-row.total { font-weight: 600; border-bottom: none; background: var(--app-inset); }
.timeline-block { margin-bottom: 12px; }
.timeline-title { display: flex; gap: 10px; align-items: baseline; font-size: 12px; margin-bottom: 4px; }
.lane { display: flex; align-items: center; gap: 8px; }
.lane-label { flex: 0 0 42px; font-size: 11px; color: var(--app-text-dim); }
.timeline-svg { width: 100%; height: 66px; }
.stun-band { fill: rgba(68, 147, 248, 0.16); }
.band-label { fill: var(--app-text-dim); font-size: 11px; }
.move-block { rx: 2; }
.move-block.inside { fill: rgba(68, 147, 248, 0.75); }
.move-block.outside { fill: rgba(148, 163, 184, 0.55); }
.edge-line { stroke: var(--app-text-dim); stroke-width: 1; stroke-dasharray: 3 3; }
.hint { margin: 4px 0 0; font-size: 12px; color: var(--app-text-dim); }
.muted { color: var(--app-text-dim); font-size: 12px; }
</style>
