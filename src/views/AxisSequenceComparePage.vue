<template>
  <div class="axis-cmp-page">
    <n-card size="small" bordered class="intro-card">
      <template #header><span>多序列失衡轴对比</span></template>
      <template #header-extra>
        <span class="muted">每条序列各自独立求值；等时间、资源差与逐招损益分开列账</span>
      </template>
      <p class="lead">
        典型问题：旗令招「终结技：此行，共赴前路」打在失衡外；放弃一次连携把它挪进失衡，吃满易伤、
        它积攒的烬痕也随之变大，但少了一次强力招式。这里把「连携损失」「招式失衡收益」「烬痕修正」
        「平A补时」逐项列出来，再给逐条相对基准 A 的净盈亏。
        捏出**两条以上**的轴可以直接「+ 加一条轴」并排比较伤害与其它读数（毁伤 / 喧响 / 异常 / 失衡）。
      </p>
    </n-card>

    <AxisSequenceCompareBoard
      :window="windowDraft"
      :rules="rules"
      :phase-buffs="phaseBuffs"
      :phase-buff-options="phaseBuffOptions"
      @update-phase-buffs="updatePhaseBuffs"
      :sides="drafts"
      :move-options="moveOptions"
      :move-options-by-slot="moveOptionsBySlot"
      :slot-options="slotOptions"
      :duration-input-of="durationInputOf"
      :work-of="workOf"
      :duration-of="durationOf"
      :loading="loading"
      :status-text="statusText"
      v-model:window-count="windowCount"
      :mode="mode"
      @run="run"
      v-model:preset-key="selectedPresetKey"
      :preset-options="axisPresetOptions"
      :axes-in-store="configStore.stunAxes.length"
      :settings="axisSettings"
      :entry-bar-element-options="entryBarElementOptions"
      :show-gash="showGash"
      :promotable-of="isPromotableDraft"
      @update-settings="updateSettings"
      @set-entry-bar="setEntryBar"
      @import-axes="importAxesFromStore"
      @load-preset="loadAxisPreset"
      @drop-chain="dropChain"
      @pull-into-window="pullIntoWindow"
      @add-sequence="addSequence"
      @remove-sequence="removeSequence"
      @duplicate-sequence="duplicateSequence"
    />

    <AxisFactorAnalysis :base-input="currentCompareInput()" />

    <n-alert v-if="error" type="error" title="对比失败" closable @close="error = ''">{{ error }}</n-alert>

    <template v-if="result">
      <n-card size="small" bordered class="verdict-card">
        <template #header>
          <span>结论：{{ verdictText }}</span>
        </template>
        <template #header-extra>
          <n-tag :type="bestIndex === 0 ? 'warning' : 'success'" round size="small">
            最高 {{ labelOf(bestIndex) }} · 相对 A 净差 {{ signed(attributionOf(bestIndex)) }}
          </n-tag>
        </template>
        <div class="metric-grid">
          <div v-for="(s, i) in result.sides" :key="i" class="metric">
            <span class="muted">{{ labelOf(i) }} 方案总伤（含烬痕修正）</span>
            <strong>{{ compact(sideTotal(i)) }}</strong>
            <span class="muted">动作净耗时 {{ fmt(s.declaredDuration, 2) }}s · {{ s.windowCount }} 窗</span>
          </div>
          <div class="metric" data-testid="compared-action-block-count">
            <span class="muted">参与比较的有效动作块数</span>
            <strong>{{ comparedActionBlockCountText }}</strong>
            <span class="muted">次数为有限正数的动作块每块计 1，不按块内执行次数折算</span>
          </div>
          <div class="metric">
            <span class="muted">平A补时（相对 A）</span>
            <strong>{{ fillerText }}</strong>
          </div>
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
        <template #header><span>逐项损益（按跨序列极差排序）</span></template>
        <template #header-extra><span class="muted">行 = 招式/结算项，列 = 各序列；最后一列 = 该行在哪些序列间差最多</span></template>
        <div class="delta-table" :style="{ gridTemplateColumns: gridTemplate(result.sides.length) }">
          <div class="delta-head" :style="{ gridTemplateColumns: gridTemplate(result.sides.length) }">
            <span>项目</span><span v-for="(_, i) in result.sides" :key="i">{{ labelOf(i) }}</span><span>极差</span>
          </div>
          <div v-for="row in result.delta.rows" :key="row.key" class="delta-row" :style="{ gridTemplateColumns: gridTemplate(result.sides.length) }">
            <span class="name" :title="row.name">{{ row.name }}</span>
            <span v-for="(v, i) in row.values" :key="i" :class="{ best: row.bestIndex === i, worst: row.worstIndex === i }">
              {{ compact(v) }}
            </span>
            <strong>{{ compact(rowSpread(row)) }}</strong>
          </div>
          <div class="delta-row total" :style="{ gridTemplateColumns: gridTemplate(result.sides.length) }">
            <span class="name">合计</span>
            <span v-for="(_, i) in result.sides" :key="i">{{ compact(sideTotal(i)) }}</span>
            <strong>{{ compact(rowSpread({ values: sideTotals })) }}</strong>
          </div>
        </div>
      </n-card>

      <n-card size="small" bordered>
        <template #header><span>逐条对基准 A 的净盈亏</span></template>
        <template #header-extra><span class="muted">正 = 这条比 A 更赚；平A补时已计入「平A补时」行</span></template>
        <div class="delta-table">
          <div class="delta-head attribution"><span>序列</span><span>总伤</span><span>净差（对 A）</span></div>
          <div v-for="(_, i) in result.sides" :key="i" class="delta-row attribution" :class="{ gain: attributionOf(i) > 0, loss: attributionOf(i) < 0 }">
            <span class="name">{{ labelOf(i) }} 方案{{ i === 0 ? '（基准）' : '' }}</span>
            <span>{{ compact(sideTotal(i)) }}</span>
            <strong>{{ i === 0 ? '—' : signed(attributionOf(i)) }}</strong>
          </div>
        </div>
      </n-card>

      <n-card size="small" bordered>
        <template #header><span>战斗侧指标对比（毁伤 / 喧响 / 异常 / 失衡）</span></template>
        <template #header-extra><span class="muted">全部取自引擎读数，不在此重算</span></template>
        <div class="delta-table" :style="{ gridTemplateColumns: gridTemplate(result.sides.length) }">
          <div class="delta-head" :style="{ gridTemplateColumns: gridTemplate(result.sides.length) }">
            <span>指标</span><span v-for="(_, i) in result.sides" :key="i">{{ labelOf(i) }}</span><span>极差</span>
          </div>
          <div v-for="row in battleRows" :key="row.label" class="delta-row" :style="{ gridTemplateColumns: gridTemplate(result.sides.length) }">
            <span class="name">{{ row.label }}</span>
            <span v-for="(_, i) in result.sides" :key="i">{{ row.fmt(row.values[i] ?? 0) }}</span>
            <strong>{{ row.fmt(row.max - row.min) }}</strong>
          </div>
        </div>
        <p class="hint">毁伤次数/伤害是 0 命也有的烬痕第二来源（40%）；异常只统计触发次数与积蓄量，异常伤害已含在总伤里。</p>
      </n-card>

      <n-card size="small" bordered>
        <template #header><span>时间带（实际执行轨迹）</span></template>
        <div v-for="(s, si) in result.sides" :key="si" class="timeline-block">
          <div class="timeline-title">
            <strong>{{ labelOf(si) }} 方案</strong>
            <span class="muted">动作净耗时 {{ fmt(s.declaredDuration, 2) }}s · 共 {{ s.windowCount }} 窗</span>
          </div>
          <div v-for="w in s.windowCount" :key="w" class="lane">
            <span class="lane-label">窗 {{ w }}</span>
            <svg :viewBox="'0 0 1000 66'" class="timeline-svg" role="img" :aria-label="'side ' + si + ' 窗 ' + w">
              <rect :x="xOf(0)" :y="8" :width="Math.max(0, xOf(windowDraft.duration) - xOf(0))" height="24" class="stun-band" />
              <g v-for="(a, i) in s.executedActions.filter(x => x.window === w)" :key="i">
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
          <n-collapse-item v-for="(s, si) in result.sides" :key="si" :title="labelOf(si) + ' 方案资源池'" :name="'side' + si">
            <ResourcePoolView :snapshot="s.pool" :title="labelOf(si) + ' 方案'" reason="轴对比页·独立场景重算" />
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
import AxisFactorAnalysis from '@/components/AxisFactorAnalysis.vue'
import { useConfigStore } from '@/stores/config'
import { useCatalogStore } from '@/stores/catalog'
import { matchStunAxisPresets, cloneStunAxes } from '@/data/stunAxisPresets'
import { findChainBlockIndex, findPactUltDraft } from '@/data/axisSequenceDemos'
import { agentCombos, agentAxisBlockActionTime, agentAxisDurationInput, agentAxisNonDecibelUltimates, teamOwnsAxisGash } from '@/composables/agentMechanicView'
import { BOSS_ENTRY_ANOMALY_OPTIONS } from '@/data/bossEntryAnomalyOptions'
import { damageElementLabel } from '@/utils/agentLabelMaps'
import { findMoveById } from '@/data/moveTableQueries'
import { chainMoveKind } from '@/data/chainMoveKind'
import { shortMoveLabel } from '@/utils/moveShortLabel'
import { compact, fmt } from '@/utils/format'
import { useResourceCalc } from '@/composables/useResourceCalc'
import {
  axisSequenceLabel,
  axisSequenceWorkSeconds,
  compareAxisSequences,
  type AxisSequenceAxisSettings,
  type AxisSequenceComparison,
  type AxisSequenceCompareInput,
  type AxisSequenceDraft,
  type AxisSequenceWindowDraft,
} from '@/composables/axisSequenceComparison'
import { axisCompareDraftSeeded, useAxisCompareDraft } from '@/composables/axisCompareDraft'
import type { StunAxis, StunAxisAction } from '@/types/resource'
import {
  isAxisPhaseBuffEligible, normalizeAxisPhaseBuffSelections,
  type AxisBuffPhase, type AxisPhaseBuffSelections,
} from '@/composables/axisPhaseBuffs'

const configStore = useConfigStore()
const catalogStore = useCatalogStore()
const message = useMessage()
const calc = useResourceCalc()

/**
 * 草稿**跨页签存活**（用户 2026-11-28 报「功能都是残缺的」）。
 *
 * 病灶与实战对比页部署态同源（见 `stores/ui.ts` 那条 @fact）：页面由
 * `CalculatorView` 的 `<component :is>` 渲染 ⇒ **切页签 = 卸载重挂**，页面局部 ref 一切就清空。
 * 于是「在捏轴页改一条 → 来对比页改另一条 → 回捏轴页」会把对比页所有草稿丢掉。
 * 修法 = 草稿住 ui store（界面态，不是计算输入）+ `persistedRef` 落 localStorage（刷新也还在）。
 */
const session = useAxisCompareDraft()
const windowDraft = computed<AxisSequenceWindowDraft>({
  get: () => session.window,
  set: v => { session.window = v },
})
const rules = computed({
  get: () => session.rules,
  set: v => { session.rules = v },
})
/** 对比窗口数（1 = 单窗；N = 整局 N 次失衡都按同一轴打） */
const windowCount = computed({
  get: () => session.windowCount,
  set: v => { session.windowCount = v },
})
/** N 条序列草稿（下标 = 展示序，0 = 基准 A） */
const drafts = computed<AxisSequenceDraft[][]>({
  get: () => session.drafts,
  set: v => { session.drafts = v },
})
/** 每条序列的**轴级设置**（轴类型/次数/兜底平A槽/进窗异常条/残痕；与 drafts 同序、同长度） */
const axisSettings = computed<AxisSequenceAxisSettings[]>({
  get: () => session.settings,
  set: v => { session.settings = v },
})
/** 让设置数组与序列数组长度对齐（加减序列时必须同步，否则下标错位 ⇒ 设置串到别的序列上） */
function syncSettingsLength(): void {
  const n = drafts.value.length
  const next = axisSettings.value.slice(0, n)
  while (next.length < n) next.push({})
  axisSettings.value = next
}
const result = ref<AxisSequenceComparison | null>(null)
/** 本次结果实际参与比较的动作块数快照：输入后续中间态编辑不改写已展示结果的口径。 */
const comparedActionBlockCounts = ref<number[]>([])
const comparedActionBlockCountText = computed(() => {
  const counts = comparedActionBlockCounts.value
  if (counts.length === 0) return '—'
  const detail = counts.map((count, i) => `${labelOf(i)} ${count}`).join(' / ')
  return `${detail} · 合计 ${counts.reduce((sum, count) => sum + count, 0)}`
})
const error = ref('')
const loading = ref(false)
const mode = ref<'local' | 'team'>('local')
const statusText = ref('未计算')
/** 载入预设后固定用的队伍（手动改序列后仍沿用，避免静默换队） */
const demoTeam = ref<[string, string, string] | null>(null)
/** 当前队伍可用的轴预设（供「从预设载入」下拉） */
const availableAxisPresets = computed(() => {
  const ids = [0, 1, 2].map(i => configStore.team[i]?.agentId ?? '')
  if (ids.some(id => !id)) return []
  return matchStunAxisPresets(ids)
})
const axisPresetOptions = computed(() =>
  availableAxisPresets.value.flatMap(p => {
    // 只列**固定轴**预设：条件轴方案（plans）按资源自选，没有确定的单条轴可当对比底稿
    const axes = p.axes ?? []
    return axes.map((a, i) => ({
      label: axes.length > 1 ? `${p.name} · ${a.name}` : p.name,
      value: `${p.id}#${i}`,
    }))
  }),
)
const selectedPresetKey = ref<string | null>(null)

const phaseBuffOptions = computed(() => {
  const ids = new Set([0, 1, 2].map(slot => demoTeam.value?.[slot] ?? configStore.team[slot]?.agentId ?? ''))
  return (catalogStore.teammateBuffGroups ?? [])
    .filter(group => ids.has(group.id))
    .flatMap(group => group.buffs.filter(isAxisPhaseBuffEligible).map(buff => ({
      label: `${group.name.zhCN ?? group.id}｜${buff.name?.zhCN ?? buff.sourceLabel?.zhCN ?? buff.id}`,
      value: buff.id,
    })))
})
const phaseBuffCandidateIds = computed(() => phaseBuffOptions.value.map(option => option.value))
function inheritedPhaseBuffs(): AxisPhaseBuffSelections {
  const enabled = demoTeam.value
    ? [...phaseBuffCandidateIds.value]
    : phaseBuffCandidateIds.value.filter(id => configStore.isTeammateBuffEnabled(id))
  return { before: [...enabled], inside: [...enabled], after: [...enabled] }
}
const phaseBuffs = computed<AxisPhaseBuffSelections>({
  get: () => session.phaseBuffs ?? inheritedPhaseBuffs(),
  set: value => { session.phaseBuffs = normalizeAxisPhaseBuffSelections(value, phaseBuffCandidateIds.value) },
})
function updatePhaseBuffs(phase: AxisBuffPhase, ids: string[]): void {
  phaseBuffs.value = { ...phaseBuffs.value, [phase]: ids }
  result.value = null
}

const labelOf = (i: number) => axisSequenceLabel(i)

/**
 * 损益 / 指标表的列模板：首列（项目名）+ N 列（每条序列）+ 末列（极差）。
 *
 * 为什么在脚本里拼：列数 = 序列条数（用户随时加/删），CSS 端写死会漏列；
 * 走内联 style 而不是 CSS 自定义属性——自定义属性不在令牌表里，`check-tokens` 会判「未定义 var()」。
 */
function gridTemplate(count: number): string {
  return 'minmax(160px, 2fr) repeat(' + Math.max(1, count) + ', minmax(80px, 1fr)) minmax(70px, 0.9fr)'
}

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

/** 某个槽位的可选招式（该槽角色的组合与技能表；示例队伍优先，避免载入预设后被现场队伍换掉） */
function moveOptionsOfSlot(slot: number): { label: string; value: string }[] {
  const agentId = demoTeam.value?.[slot] ?? configStore.team[slot]?.agentId ?? ''
  if (!agentId) return []
  const skills = catalogStore.getAgentSkills(agentId)
  const out: { label: string; value: string }[] = [{ label: '平A（每秒）', value: 'basic' }]
  const seen = new Set<string>()
  for (const combo of Object.values(agentCombos(agentId) ?? {})) {
    for (const move of combo.moves ?? []) {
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
}
/** 逐槽位的招式表（下标 = 槽位号；空槽 = 空数组，操作板回落到全局那份） */
const moveOptionsBySlot = computed(() => [0, 1, 2].map(moveOptionsOfSlot))
/** 槽位显示名：与捏轴页同一份（角色名，空槽显示「槽N」） */
const slotOptions = computed(() => [0, 1, 2].map(s => ({ label: slotLabel(s), value: s })))
function slotLabel(slot: number): string {
  const agentId = demoTeam.value?.[slot] ?? configStore.team[slot]?.agentId ?? ''
  if (!agentId) return `槽${slot + 1}（空）`
  return catalogStore.agentName(agentId, `槽${slot + 1}`)
}
/** 全局那份 = 各槽并集（操作板在没有逐槽表时回落；同时用于「加动作」的默认招式） */
const moveOptions = computed(() => {
  const seen = new Set<string>()
  const out: { label: string; value: string }[] = []
  for (const list of moveOptionsBySlot.value) {
    for (const o of list) {
      if (seen.has(o.value)) continue
      seen.add(o.value)
      out.push(o)
    }
  }
  return out.length > 0 ? out : [{ label: '平A（每秒）', value: 'basic' }]
})/**
 * 该块能不能选 60/90 转大变体（与捏轴页同一判定，口径见 `StunAxisPage#isPromotable`）：
 * 只有**常规喧响终结技**有；非喧响终结技（仪玄符法千重一类）由角色模块 `axisNonDecibelUltimates` 排除。
 */
function isPromotableDraft(act: Pick<AxisSequenceDraft, 'slot' | 'moveId'>): boolean {
  const agentId = demoTeam.value?.[act.slot] ?? configStore.team[act.slot]?.agentId ?? ''
  if (agentAxisNonDecibelUltimates(agentId).includes(act.moveId)) return false
  for (const slot of [0, 1, 2]) {
    const id = demoTeam.value?.[slot] ?? configStore.team[slot]?.agentId ?? ''
    if (chainMoveKind(catalogStore.getAgentSkills(id), act.moveId) === 'ultimate') return true
  }
  return false
}
/** 角色模块声明的时长输入（仪玄蓄力 0-2s 一类；没声明 ⇒ 不出输入框） */
const durationInputOf = (moveId: string, slot: number) => {
  const agentId = demoTeam.value?.[slot] ?? configStore.team[slot]?.agentId ?? ''
  return agentAxisDurationInput(agentId, moveId)
}

/** 轴内动作 → 草稿（转大/赠送/时长覆盖都要带上；漏一个就等于「载入预设后数变小」） */
function draftFromAction(a: StunAxisAction): AxisSequenceDraft {
  return {
    slot: a.slot, moveId: a.moveId, count: a.count, startTime: a.startTime ?? 0,
    ...(a.duration !== undefined ? { duration: a.duration } : {}),
    ...(a.label ? { label: a.label } : {}),
    ...(a.promoteVariant ? { promoteVariant: a.promoteVariant } : {}),
    ...(a.sourceTag ? { sourceTag: a.sourceTag } : {}),
  }
}
/** 轴 → 轴级设置草稿（预设/捏轴页的轴搬进对比页时用） */
function settingsFromAxis(a: StunAxis): AxisSequenceAxisSettings {
  return {
    ...(a.kind ? { kind: a.kind } : {}),
    ...(a.count !== undefined ? { count: a.count } : {}),
    ...(a.basicFillerSlot !== undefined ? { basicFillerSlot: a.basicFillerSlot } : {}),
    ...(a.entryAnomaly ? { entryAnomaly: a.entryAnomaly } : {}),
    ...(a.entryBars ? { entryBars: { ...a.entryBars } } : {}),
    ...(a.entryGash ? { entryGash: a.entryGash } : {}),
  }
}

/** 进窗异常条可选元素（与捏轴页同一份数据源 `BOSS_ENTRY_ANOMALY_OPTIONS`，页面不另立表） */
const entryBarElementOptions = computed(() =>
  BOSS_ENTRY_ANOMALY_OPTIONS.filter(o => o.value > 0).map(o => ({ label: damageElementLabel(o.element), value: o.element })))
/** 队内是否有残痕类轴内资源（克拉蕾）——决定「进轴残痕值」是否出现 */
const showGash = computed(() => !!teamOwnsAxisGash(configStore.team))
/** 改某条序列的轴级设置（轴被删/换队后仍按该条自己的设置求值） */
function updateSettings(index: number, patch: Partial<AxisSequenceAxisSettings>): void {
  const cur = axisSettings.value[index] ?? {}
  const next: AxisSequenceAxisSettings = { ...cur, ...patch }
  // 兜底槽 -1 = 引擎缺省（主C），落盘时删掉字段而不是写 -1
  if (next.basicFillerSlot === -1) delete next.basicFillerSlot
  // 切离 fixed 时清次数，避免留下「类型是兜底却写着次数」的自相矛盾数据（与捏轴页同口径）
  if (patch.kind && patch.kind !== 'fixed') delete next.count
  if (patch.kind === 'fixed' && !(typeof next.count === 'number' && next.count >= 1)) next.count = 1
  if (next.entryAnomaly === 0) { delete next.entryAnomaly; delete next.entryBars }
  axisSettings.value[index] = next
  result.value = null
}
/** 加/删一条进窗异常条（value <= 0 表示移除该元素） */
function setEntryBar(index: number, element: string, value: number): void {
  const cur = axisSettings.value[index] ?? {}
  const bars = { ...(cur.entryBars ?? {}) }
  if (!(value > 0)) delete bars[element]
  else bars[element] = Math.min(100, Math.round(value))
  axisSettings.value[index] = { ...cur, ...(Object.keys(bars).length > 0 ? { entryBars: bars } : { entryBars: undefined }) }
  result.value = null
}

const workOf = (index: number) =>
  axisSequenceWorkSeconds((drafts.value[index] ?? []).map(toAction), durationOf)

function toAction(a: AxisSequenceDraft): StunAxisAction {
  return {
    slot: a.slot, moveId: a.moveId, count: a.count, startTime: a.startTime,
    ...(a.duration !== undefined ? { duration: a.duration } : {}),
    ...(a.promoteVariant ? { promoteVariant: a.promoteVariant } : {}),
    ...(a.sourceTag ? { sourceTag: a.sourceTag } : {}),
    ...(a.label ? { label: a.label } : {}),
  }
}
/**
 * 草稿 → 轴（求值用）。**轴级设置原样带上**：`kind`/`count` 只影响多窗分配（单条轴在对比场景里
 * 按 `fallback` 恒吃 1 窗），而 `basicFillerSlot` 与进窗异常条/残痕**直接影响数值**——
 * 丢掉它们会让「从预设载入的轴」在对比页与捏轴页算出不同结果。
 */
function toAxis(name: string, actions: AxisSequenceDraft[], settings: AxisSequenceAxisSettings = {}): StunAxis {
  return {
    name,
    kind: settings.kind ?? 'fallback',
    ...(settings.count !== undefined ? { count: settings.count } : {}),
    ...(settings.basicFillerSlot !== undefined ? { basicFillerSlot: settings.basicFillerSlot } : {}),
    ...(settings.entryAnomaly ? { entryAnomaly: settings.entryAnomaly } : {}),
    ...(settings.entryBars ? { entryBars: { ...settings.entryBars } } : {}),
    ...(settings.entryGash ? { entryGash: settings.entryGash } : {}),
    actions: actions.map(toAction),
  }
}
function signed(v: number): string {
  const s = compact(Math.abs(v))
  return `${v >= 0 ? '+' : '−'}${s}`
}
/** 逐条总伤 = 损益表该列之和（与引擎读数同源，不另算一遍） */
function sideTotal(i: number): number {
  const r = result.value
  if (!r) return 0
  return r.delta.rows.reduce((sum, row) => sum + (row.values[i] ?? 0), 0)
}
const sideTotals = computed(() => (result.value?.sides ?? []).map((_, i) => sideTotal(i)))
function attributionOf(i: number): number {
  return result.value?.attribution.find(a => a.index === i)?.netDamage ?? 0
}
const bestIndex = computed(() => {
  const totals = sideTotals.value
  if (totals.length === 0) return 0
  let best = 0
  for (let i = 1; i < totals.length; i++) if ((totals[i] ?? 0) > (totals[best] ?? 0)) best = i
  return best
})
const fillerText = computed(() => {
  const r = result.value
  if (!r) return '—'
  const parts = r.sides
    .map((_, i) => ({ i, tb: r.timeBalances[i] }))
    .filter(x => x.tb && x.tb.fillerSide === 'after' && x.tb.fillerSeconds > 1e-9)
    .map(x => `${labelOf(x.i)} 补 ${fmt(x.tb!.fillerSeconds, 2)}s`)
  return parts.length > 0 ? parts.join(' / ') : '各条相等'
})
/** 一行的跨序列极差（多轴对比里「换轴到底改变了多少」就是这个数） */
function rowSpread(row: { values: number[] }): number {
  if (row.values.length === 0) return 0
  return Math.max(...row.values) - Math.min(...row.values)
}
const battleRows = computed(() => {
  const sides = result.value?.sides
  if (!sides || sides.length === 0) return []
  const make = (label: string, pick: (b: AxisSequenceComparison['sides'][number]['battle']) => number, fmtFn: (v: number) => string) => {
    const values = sides.map(s => pick(s.battle))
    return { label, values, fmt: fmtFn, max: Math.max(...values), min: Math.min(...values) }
  }
  return [
    make('毁伤次数', b => b.maimCount, v => fmt(v, 0)),
    make('毁伤伤害', b => b.maimDamage, v => compact(v)),
    make('残痕点数', b => b.gashPoints, v => fmt(v, 0)),
    make('可用喧响', b => b.decibelTotal, v => fmt(v, 0)),
    make('轴内喧响消耗', b => b.decibelSpentInAxis, v => fmt(v, 0)),
    make('轴内能量消耗', b => b.energySpentInAxis, v => fmt(v, 0)),
    make('异常触发次数', b => b.anomalyTriggers, v => fmt(v, 0)),
    make('紊乱次数', b => b.disorderCount, v => fmt(v, 0)),
    make('异常积蓄总量', b => b.anomalyBuildup, v => compact(v)),
    make('失衡值合计', b => b.stunBuildUp, v => compact(v)),
    make('失衡次数', b => b.stunCount, v => fmt(v, 0)),
  ]
})

const verdictText = computed(() => {
  const r = result.value
  if (!r) return ''
  if (r.sides.length <= 2) {
    const d = r.delta.netDamage
    return d >= 0 ? 'B 方案更赚（把动作移进失衡值得）' : 'A 方案更赚（连携损失更大）'
  }
  const best = bestIndex.value
  const diff = attributionOf(best)
  if (best === 0) return `A（基准）最赚：其余方案都更亏`
  return `${labelOf(best)} 方案最赚：比基准 A 多 ${compact(diff)}`
})
/**
 * 时间带横轴 = **覆盖全部序列全部动作**的区间（含窗外的起手/收招），
 * 不是「留白滑块」的三段和——否则排到窗外的动作会被画布裁掉，看不见就等于没排。
 */
const timeSpan = computed(() => {
  const all = drafts.value.flat()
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

/** 载入预设：**每一条序列都写成同一条轴的副本**，用户再逐条改出想比的那几版 */
function loadAxisPreset(key: string | null): void {
  if (!key) return
  const [presetId, idxRaw] = key.split('#')
  const preset = availableAxisPresets.value.find(p => p.id === presetId)
  const axis = preset?.axes?.[Number(idxRaw)]
  if (!preset || !axis) {
    message.warning('该预设没有可选轴')
    return
  }
  const team: [string, string, string] = [
    preset.team[0] === '*' ? (configStore.team[0]?.agentId ?? '') : preset.team[0],
    preset.team[1] === '*' ? (configStore.team[1]?.agentId ?? '') : preset.team[1],
    preset.team[2] === '*' ? (configStore.team[2]?.agentId ?? '') : preset.team[2],
  ]
  demoTeam.value = team
  const toDraft = draftFromAction
  const cloned = cloneStunAxes([axis])[0]!
  const loaded = cloned.actions.map(toDraft)
  const count = Math.max(2, drafts.value.length)
  drafts.value = Array.from({ length: count }, () => loaded.map(a => ({ ...a })))
  // 轴级设置同样复制给每一条（否则「从预设载入」只带动作、不带兜底槽/进窗状态 ⇒ 算出的数比捏轴页小）
  const settings = settingsFromAxis(cloned)
  axisSettings.value = Array.from({ length: count }, () => ({ ...settings }))
  result.value = null
  statusText.value = `已载入「${axis.name}」，${count} 条序列相同；改出想比的那几条后点计算`
}

/**
 * 把**失衡轴页捏好的全部轴**一次性搬进来当对比序列（用户 2026-11-28：「捏出两个或多个轴对比」）。
 *
 * 为什么需要这个入口：预设轴只有「命中当前队伍的那几条」，而用户自己捏的轴在
 * `configStore.stunAxes` 里、且往往是「同一条轴的两个变体」——那正是要并排比的东西。
 * 少于两条时补一条空位（对比至少要两条），多于两条照单全收（页面本来就是 N 列）。
 */
function importAxesFromStore(): void {
  const store = configStore.stunAxes.filter(a => a.actions.length > 0)
  if (store.length === 0) {
    message.warning('失衡轴页还没有捏好的轴（打开「失衡轴」页先捏一条）')
    return
  }
  const toDraft = draftFromAction
  const cloned = store.map(axis => cloneStunAxes([axis])[0]!)
  drafts.value = cloned.map(axis => axis.actions.map(toDraft))
  axisSettings.value = cloned.map(settingsFromAxis)
  while (drafts.value.length < 2) {
    drafts.value.push(drafts.value[0]!.map(a => ({ ...a })))
    axisSettings.value.push({ ...axisSettings.value[0] })
  }
  result.value = null
  statusText.value = `已导入捏轴页的 ${store.length} 条轴；改完点计算`
}

function addSequence(): void {
  const base = drafts.value[0] ?? []
  drafts.value.push(base.map(a => ({ ...a })))
  axisSettings.value.push({ ...(axisSettings.value[0] ?? {}) })
  statusText.value = `已加第 ${drafts.value.length} 条（复制自 A），改完再计算`
}
function removeSequence(index: number): void {
  if (drafts.value.length <= 2) return
  drafts.value.splice(index, 1)
  axisSettings.value.splice(index, 1)
  syncSettingsLength()
  result.value = null
}
function duplicateSequence(index: number): void {
  const src = drafts.value[index]
  if (!src) return
  drafts.value.splice(index + 1, 0, src.map(a => ({ ...a })))
  axisSettings.value.splice(index + 1, 0, { ...(axisSettings.value[index] ?? {}) })
  statusText.value = `已复制 ${labelOf(index)} 为新的一条`
}

const chainKindOf = (moveId: string): ReturnType<typeof chainMoveKind> => {
  const id = configStore.team[drafts.value[0]?.[0]?.slot ?? 0]?.agentId ?? ''
  return chainMoveKind(catalogStore.getAgentSkills(id), moveId)
}

function dropChain(index: number): void {
  const list = drafts.value[index]
  if (!list) return
  const idx = findChainBlockIndex(list, configStore.team, moveId => chainKindOf(moveId))
  if (idx < 0) return
  const removed = list.splice(idx, 1)[0]!
  shiftAfter(list, removed.startTime, durationOf(removed.moveId, removed.slot, removed.duration))
  message.info(`${labelOf(index)}：已删除 1 次连携；等时间补时会自动补平A`)
}

function pullIntoWindow(index: number): void {
  const list = drafts.value[index]
  if (!list) return
  const target = findPactUltDraft(list)
  if (!target) {
    message.warning(`${labelOf(index)}：该方案没有旗令招（此行，共赴前路）可移动`)
    return
  }
  const idx = findChainBlockIndex(list, configStore.team, moveId => chainKindOf(moveId))
  if (idx >= 0) list.splice(idx, 1)
  target.startTime = Math.max(0, Math.min(windowDraft.value.duration - 0.1, 10))
  message.info(`${labelOf(index)}：已把旗令招移入失衡窗，并让出 1 次连携的时间`)
}

function shiftAfter(list: AxisSequenceDraft[], from: number, seconds: number): void {
  for (const a of list) if (a.startTime > from) a.startTime = Math.max(0, a.startTime - seconds)
}

function currentCompareInput(): AxisSequenceCompareInput {
  return {
    source: configStore,
    beforeAxis: toAxis('A 方案', drafts.value[0] ?? []),
    afterAxis: toAxis(`${labelOf(1)} 方案`, drafts.value[1] ?? []),
    axes: drafts.value.map((list, i) => toAxis(`${labelOf(i)} 方案`, list, axisSettings.value[i])),
    durationOf,
    stunVuln: rules.value.stunVulnPct / 100,
    windowSeconds: windowDraft.value.duration,
    windowCount: windowCount.value,
    cinemaBySlot: { 0: rules.value.cinema[0], 1: rules.value.cinema[1], 2: rules.value.cinema[2] },
    phaseBuffs: normalizeAxisPhaseBuffSelections(phaseBuffs.value, phaseBuffCandidateIds.value),
    phaseBuffCandidateIds: phaseBuffCandidateIds.value,
    configureScenario: undefined,
    ...(demoTeam.value ? { teamPreset: demoTeam.value } : {}),
  }
}

// @fact ui:轴对比/空轴 口径: 每条序列至少一条 count 为有限正数的动作块才调用 compareAxisSequences；任一空轴清空旧结果并报告逐轴/合计有效块数，不产水填平A伤害或输赢结论 | 据 总工@2026-12-09·复核@2026-12-09 | 验 src/views/__tests__/axisSequenceComparePageEmptyGuard.test.ts（5条） | 锚 src/views/AxisSequenceComparePage.vue#run | 信 确认 | ⟳复核: 空轴判定或比较入口变化时，重跑EmptyGuard5项，确认不调用比较器、清空旧结果并报告有效块数 | 到期 2027-03-31
async function run(): Promise<void> {
  error.value = ''
  const actionBlockCounts = drafts.value.map(list => list.filter(a => Number.isFinite(a.count) && a.count > 0).length)
  if (actionBlockCounts.some(count => count === 0)) {
    const emptyLabels = actionBlockCounts.flatMap((count, i) => count === 0 ? [labelOf(i)] : [])
    const countText = actionBlockCounts.map((count, i) => `${labelOf(i)} ${count}`).join(' / ')
    const total = actionBlockCounts.reduce((sum, count) => sum + count, 0)
    result.value = null
    comparedActionBlockCounts.value = []
    error.value = `未产出结论：${emptyLabels.join('、')} 方案没有有效动作块；每条序列至少需要一条有效动作块（动作执行次数须为有限正数）。参与比较的有效动作块数：${countText}（合计 ${total}）。`
    statusText.value = '未计算：空序列不产出结论'
    return
  }
  loading.value = true
  try {
    mode.value = demoTeam.value ? 'team' : 'local'
    const out = await compareAxisSequences(currentCompareInput())
    result.value = out
    comparedActionBlockCounts.value = actionBlockCounts
    statusText.value = `已计算 ${out.sides.length} 条序列（${new Date().toLocaleTimeString()}）`
  } catch (e) {
    error.value = String((e as Error)?.message ?? e)
  } finally {
    loading.value = false
  }
}

// 首次进入用现场轴初始化，避免空板（轴级设置同样带上，否则初值就与捏轴页算得不一样）
if (!axisCompareDraftSeeded() && configStore.stunAxes[0]) {
  const first = cloneStunAxes([configStore.stunAxes[0]])[0]!
  const init = first.actions.map(draftFromAction)
  drafts.value = [init, init.map(a => ({ ...a }))]
  const settings = settingsFromAxis(first)
  axisSettings.value = [{ ...settings }, { ...settings }]
  windowDraft.value.duration = calc.windowDuration.value || 18
  statusText.value = '已用当前编辑轴初始化；也可从上方「载入预设轴」挑一条'
}
</script>

<style scoped>
.axis-cmp-page { display: flex; flex-direction: column; gap: 12px; }
.intro-card { background: var(--app-panel); }
.lead { margin: 0; font-size: 13px; line-height: 1.7; color: var(--app-text-dim); }
.verdict-card { border: 1px solid var(--app-border); }
.metric-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
.metric { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; background: var(--app-inset); border-radius: 6px; }
.metric strong { font-size: 14px; color: var(--app-text-solid); }
.warn { margin-top: 8px; }
.resource-check { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 10px; padding: 8px 10px; border-radius: 6px; background: var(--app-inset); }
.resource-check.ok { border-left: 3px solid var(--app-accent-gold); }
.delta-table { display: flex; flex-direction: column; font-size: 12px; }
.delta-head, .delta-row { display: grid; gap: 8px; padding: 5px 6px; align-items: center; }
.delta-head.attribution, .delta-row.attribution { grid-template-columns: minmax(160px, 2fr) minmax(90px, 1fr) minmax(90px, 1fr); }
.delta-head { color: var(--app-text-dim); border-bottom: 1px solid var(--app-border); }
.delta-row { border-bottom: 1px solid var(--app-border); }
.delta-row .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.delta-row .best { color: var(--app-accent-gold); font-weight: 600; }
.delta-row .worst { color: var(--c-danger); }
.delta-row.gain strong { color: var(--app-accent-gold); }
.delta-row.loss strong { color: var(--c-danger); }
.delta-row.total { font-weight: 600; border-bottom: none; background: var(--app-inset); }
.timeline-block { margin-bottom: 12px; }
.timeline-title { display: flex; gap: 10px; align-items: baseline; font-size: 12px; margin-bottom: 4px; }
.lane { display: flex; align-items: center; gap: 8px; }
.lane-label { flex: 0 0 42px; font-size: 11px; color: var(--app-text-dim); }
.timeline-svg { width: 100%; height: 66px; }
.stun-band { fill: var(--c-success-soft); }
.move-block { rx: 2; }
.move-block.inside { fill: var(--c-success); }
.move-block.outside { fill: var(--fill-active); }
.edge-line { stroke: var(--app-text-dim); stroke-width: 1; stroke-dasharray: 3 3; }
.hint { margin: 4px 0 0; font-size: 12px; color: var(--app-text-dim); }
.muted { color: var(--app-text-dim); font-size: 12px; }
</style>
