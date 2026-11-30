<template>
  <div class="axis-compare-board">
    <n-card size="small" bordered class="board-card">
      <template #header>
        <div class="card-head">
          <span>对比操作板</span>
          <div class="head-right">
            <n-tag size="small" :type="mode === 'local' ? 'warning' : 'success'" round>
              {{ mode === 'local' ? '只看本槽（未覆盖全队）' : '整队重算' }}
            </n-tag>
            <n-button size="tiny" type="primary" ghost :disabled="loading" @click="emit('add-sequence')">+ 加一条轴</n-button>
          </div>
        </div>
      </template>

      <n-collapse :default-expanded-names="['window', 'rules', 'phaseBuffs', 'sequence']">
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

        <n-collapse-item title="轴前 / 轴内 / 轴后 Buff" name="phaseBuffs">
          <div class="phase-buff-panel">
            <div class="phase-buff-head">
              <strong>分时段 Buff</strong>
              <span class="muted">只列不改变资源/动作轨迹的伤害类 Buff；未列出的 Buff 沿用主界面统一设置</span>
            </div>
            <div class="phase-buff-grid">
              <label v-for="phase in phaseLabels" :key="phase.key" class="field">
                <span>{{ phase.label }}</span>
                <n-select
                  multiple filterable clearable size="small" max-tag-count="responsive"
                  :value="phaseBuffs[phase.key]" :options="phaseBuffOptions"
                  :placeholder="phaseBuffOptions.length ? '选择该时段生效的 Buff' : '当前队伍没有可分段 Buff'"
                  @update:value="ids => emit('update-phase-buffs', phase.key, ids)"
                />
              </label>
            </div>
            <div class="muted">普通失衡易伤仍只在失衡段生效；扳机核心这类 Always 易伤按原公式覆盖轴外。无手动块可认领的后台 DoT／异常结算归轴后。</div>
          </div>
        </n-collapse-item>

        <n-collapse-item title="多条序列（每条都能拖块改起点）" name="sequence">
          <p class="hint seq-tip">
            每条序列 = 一支完整的失衡轴。**在时间带上拖动方块**改起点（与捏轴页同一套换算：0.1s 取整、可拖到窗前后），
            下方表格改招式/次数；三条以上时结果表按列并排，逐条对**基准 A** 出净差。
          </p>
          <div class="seq-columns">
            <div v-for="(side, si) in sides" :key="si" class="seq-col">
              <div class="seq-head">
                <span class="seq-badge" :class="'b' + (si % 3)">{{ labelOf(si) }}</span>
                <n-button size="tiny" quaternary @click="addAction(si)">加动作</n-button>
                <n-button size="tiny" quaternary :disabled="sides.length < 2" @click="emit('remove-sequence', si)">删这条</n-button>
                <n-button size="tiny" quaternary @click="emit('duplicate-sequence', si)">复制</n-button>
              </div>

              <!-- 时间带：拖块改起点（与捏轴页共用 axisDrag 换算，两页落点一致） -->
              <div
                class="seq-track"
                :style="{ height: trackHeightPx + 'px' }"
                @pointermove="onTrackMove($event, si)"
                @pointerup="endDrag"
                @pointerleave="endDrag"
              >
                <div
                  class="seq-band"
                  :style="{ left: pctOf(0, si) + '%', width: Math.max(0.5, pctOf(window.duration, si) - pctOf(0, si)) + '%' }"
                  :title="'失衡窗 0~' + fmt(window.duration, 1) + 's'"
                >
                  <span class="seq-band-text">失衡 {{ fmt(window.duration, 1) }}s</span>
                </div>
                <div
                  v-for="s in 3"
                  :key="'lane' + s"
                  class="seq-lane"
                  :class="'s' + (s - 1)"
                  :style="{ top: (laneTop + (s - 1) * laneH) + 'px', height: (laneH - 2) + 'px' }"
                />
                <div
                  v-for="(act, idx) in side"
                  :key="idx"
                  class="seq-block"
                  :class="['s' + (act.slot % 3), { outside: isOutside(act), dragging: isDragging(si, idx) }]"
                  :style="blockStyle(si, act)"
                  :title="blockTitle(act)"
                  @pointerdown.prevent="startDrag($event, si, idx)"
                >
                  <span class="seq-block-text">{{ blockText(act) }}</span>
                </div>
              </div>

              <!-- 逐条编辑：招式 / 槽位 / 起点 / 次数 / 单段时长（时长只有角色模块声明过才出现，
                   与捏轴页同一份声明源 `axisDurationInputs`——否则用户会在对比页看到「时长改不了」） -->
              <div v-for="(act, idx) in side" :key="'row' + idx" class="seq-row">
                <n-select
                  :value="act.slot" :options="slotOptions" size="tiny" style="width: 84px"
                  @update:value="v => setSlot(act, v)"
                />
                <n-select :value="act.moveId" :options="moveOptionsFor(act.slot)" size="tiny" filterable style="min-width: 150px"
                  @update:value="v => setMove(act, v)" />
                <n-input-number :value="act.startTime" :step="0.1" size="tiny" style="width: 88px"
                  @update:value="v => { act.startTime = round1(Number(v ?? 0)) }">
                  <template #prefix>@</template>
                </n-input-number>
                <n-input-number :value="act.count" :min="0.1" :step="0.1" size="tiny" style="width: 78px"
                  @update:value="v => { act.count = Math.max(0.1, Number(v ?? 1)) }" />
                <n-input-number
                  v-if="durationInputFor(act)"
                  :value="act.duration ?? durationInputFor(act)!.default"
                  :min="durationInputFor(act)!.min" :max="durationInputFor(act)!.max" :step="durationInputFor(act)!.step"
                  size="tiny" style="width: 96px" :title="durationInputFor(act)!.title"
                  @update:value="v => { act.duration = Number(v ?? durationInputFor(act)!.default) }"
                >
                  <template #prefix>{{ durationInputFor(act)!.label }}</template>
                </n-input-number>
                <span class="seq-dur" :title="'单段 ' + blockText(act) + ' 的时长（拖块宽度就是它）'">
                  {{ fmt(durationOf(act.moveId, act.slot, act.duration), 2) }}s
                </span>
                <n-select
                  v-if="promotableOf(act)"
                  :value="act.promoteVariant ?? ''" size="tiny" style="width: 82px"
                  :options="PROMOTE_OPTIONS" title="转大变体：好评把队友连携升级为终结技"
                  @update:value="v => { act.promoteVariant = v === '60' || v === '90' ? v : undefined }"
                />
                <n-tag v-if="act.sourceTag === 'gift'" size="small" :bordered="false">赠</n-tag>
                <n-button size="tiny" tertiary type="error" @click="side.splice(idx, 1)">删</n-button>
              </div>
              <div v-if="side.length === 0" class="seq-empty">还没有动作：点「加动作」，或从下方预设轴载入</div>
              <!-- 轴级设置（与捏轴页同源口径）：轴类型/次数、兜底平A槽、进窗异常条/残痕。
                   不放这里的话，「从预设载入」的轴只带动作、不带这些 ⇒ 对比页与捏轴页会算出不同的数。 -->
              <div class="seq-settings">
                <n-select
                  :value="settings[si]?.kind ?? 'fallback'" size="tiny" style="width: 96px"
                  :options="axisKindOptions" :title="axisKindHint(settings[si]?.kind ?? 'fallback')"
                  @update:value="v => emit('update-settings', si, { kind: v })"
                />
                <template v-if="(settings[si]?.kind ?? 'fallback') === 'fixed'">
                  <span class="seq-set-label">×</span>
                  <n-input-number
                    :value="settings[si]?.count ?? 1" :min="1" :max="20" size="tiny" style="width: 68px"
                    :show-button="false" title="该轴打几次失衡窗口"
                    @update:value="v => emit('update-settings', si, { count: v ?? 1 })"
                  />
                </template>
                <span class="seq-set-label">兜底平A</span>
                <n-select
                  :value="settings[si]?.basicFillerSlot ?? -1" size="tiny" style="width: 108px"
                  :options="fillerOptions" title="窗尾空档由谁打平A兜底（缺省 = 轴内主C）"
                  @update:value="v => emit('update-settings', si, { basicFillerSlot: v })"
                />
                <span class="seq-set-label">初始状态</span>
                <n-select
                  :value="settings[si]?.entryAnomaly ?? 0" size="tiny" style="width: 96px"
                  :options="entryAnomalyOptions" title="进这段失衡时敌方身上的异常状态"
                  @update:value="v => emit('update-settings', si, { entryAnomaly: v ?? 0 })"
                />
                <template v-for="el in entryBarKeys(si)" :key="'bar' + el">
                  <span class="seq-set-label">{{ entryBarLabel(el) }}</span>
                  <n-input-number
                    :value="settings[si]?.entryBars?.[el] ?? 0" :min="0" :max="100" :step="10" suffix="%" size="tiny" style="width: 92px"
                    @update:value="v => emit('set-entry-bar', si, el, Number(v ?? 0))"
                  />
                </template>
                <n-select
                  v-if="entryBarCandidates(si).length > 0" size="tiny" style="width: 86px" placeholder="+异常条"
                  :options="entryBarCandidates(si).map(el => ({ label: entryBarLabel(el), value: el }))"
                  @update:value="v => v && emit('set-entry-bar', si, String(v), 50)"
                />
                <template v-if="showGash">
                  <span class="seq-set-label">残痕</span>
                  <n-input-number
                    :value="settings[si]?.entryGash ?? 0" :min="0" :max="99999" :step="600" suffix="点" size="tiny" style="width: 100px"
                    title="进轴时敌人身上已有的残痕值（600 点 = 1 层）"
                    @update:value="v => emit('update-settings', si, { entryGash: Number(v ?? 0) })"
                  />
                </template>
              </div>

              <div class="seq-meta">
                <span>净耗时 {{ fmt(workOf(si), 2) }}s</span>
                <n-button size="tiny" tertiary type="warning" @click="emit('drop-chain', si)">删 1 次连携</n-button>
                <n-button size="tiny" tertiary @click="emit('pull-into-window', si)">把末招移入失衡</n-button>
              </div>
            </div>
          </div>
          <p class="hint">「等时间」按动作净耗时补齐**比基准 A 短**的那些序列的平A（不把轴内空隙算成消耗）；实际执行时间与资源差会在结果里单列。</p>
        </n-collapse-item>
      </n-collapse>

      <div class="actions">
        <n-select
          v-model:value="presetKey"
          :options="presetOptions"
          placeholder="从预设轴载入（全部序列相同，再改）"
          size="small"
          clearable
          style="min-width: 260px"
          :disabled="loading || presetOptions.length === 0"
        />
        <n-button size="small" :disabled="loading || !presetKey" @click="emit('load-preset', presetKey)">载入</n-button>
        <n-button size="small" :disabled="loading || axesInStore === 0" @click="emit('import-axes')">
          导入捏轴页全部（{{ axesInStore }} 条）
        </n-button>
        <span v-if="presetOptions.length === 0" class="muted">当前队伍没有匹配到的轴预设（换队或先在失衡轴页捏一条）</span>
        <n-button type="primary" :loading="loading" @click="emit('run')">计算净盈亏</n-button>
        <span class="muted">{{ statusText }}</span>
      </div>
    </n-card>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { NCard, NCollapse, NCollapseItem, NInputNumber, NSelect, NButton, NTag } from 'naive-ui'
import type { AxisSequenceAxisSettings, AxisSequenceDraft, AxisSequenceWindowDraft } from '@/composables/axisSequenceComparison'
import type { StunAxisKind } from '@/types/resource'
import { axisSequenceLabel } from '@/composables/axisSequenceComparison'
import { axisDragStartTime } from '@/composables/axisDrag'
import { fmt } from '@/utils/format'
import type { AxisBuffPhase, AxisPhaseBuffSelections } from '@/composables/axisPhaseBuffs'

const props = defineProps<{
  window: AxisSequenceWindowDraft
  rules: { stunVulnPct: number; cinema: [number, number, number] }
  phaseBuffs: AxisPhaseBuffSelections
  phaseBuffOptions: { label: string; value: string }[]
  /** N 条序列（下标即展示顺序，0 = 基准 A） */
  sides: AxisSequenceDraft[][]
  moveOptions: { label: string; value: string }[]
  /** 逐槽位可选招式（槽 0/1/2 各自那份；缺省槽回落第一个有角色的槽） */
  moveOptionsBySlot: { label: string; value: string }[][]
  /** 槽位显示名（与捏轴页同一份：角色名） */
  slotOptions: { label: string; value: number }[]
  /** 角色模块声明的时长输入（仪玄蓄力一类；没声明 = 不出输入框） */
  durationInputOf: (moveId: string, slot: number) => { label: string; title: string; min: number; max: number; step: number; default: number } | undefined
  /** 某序列的动作净耗时 */
  workOf: (index: number) => number
  /** 招式单段时长（画块宽 + 拖拽下界；与页面求值同一份口径） */
  durationOf: (moveId: string, slot: number, override?: number) => number
  loading: boolean
  statusText: string
  mode: 'local' | 'team'
  /** 可载入的轴预设（当前队伍匹配到的；空 = 没有可用预设） */
  presetOptions: { label: string; value: string }[]
  /** 失衡轴页当前捏了几条轴（0 = 没得导入，按钮置灰） */
  axesInStore: number
  /** 每条序列的轴级设置（与 sides 同序） */
  settings: AxisSequenceAxisSettings[]
  /** 进窗异常条候选元素（按钮组） */
  entryBarElementOptions: { label: string; value: string }[]
  /** 队内是否有残痕类轴内资源（克拉蕾）——决定「进轴残痕值」是否出现 */
  showGash: boolean
  /** 该块能不能选 60/90 转大变体（与捏轴页同一判定：常规喧响终结技，排除非喧响终结技） */
  promotableOf: (act: Pick<AxisSequenceDraft, 'slot' | 'moveId'>) => boolean
}>()
const presetKey = defineModel<string | null>('presetKey', { default: null })
const windowCount = defineModel<number>('windowCount', { default: 1 })

const emit = defineEmits<{
  (e: 'run'): void
  (e: 'update-phase-buffs', phase: AxisBuffPhase, ids: string[]): void
  (e: 'load-preset', key: string | null): void
  (e: 'drop-chain', index: number): void
  (e: 'pull-into-window', index: number): void
  (e: 'import-axes'): void
  (e: 'update-settings', index: number, patch: Partial<AxisSequenceAxisSettings>): void
  (e: 'set-entry-bar', index: number, element: string, value: number): void
  (e: 'add-sequence'): void
  (e: 'remove-sequence', index: number): void
  (e: 'duplicate-sequence', index: number): void
}>()

const window = computed(() => props.window)
const rules = computed(() => props.rules)
const sides = computed(() => props.sides)
const phaseLabels: { key: AxisBuffPhase; label: string }[] = [
  { key: 'before', label: '轴前 Buff（起点 < 0）' },
  { key: 'inside', label: '轴内 Buff（失衡窗）' },
  { key: 'after', label: '轴后 Buff（收招 / 轴外）' },
]

/** 该槽位可选的招式（槽位为空 ⇒ 回落全局那份，避免下拉空掉） */
function moveOptionsFor(slot: number): { label: string; value: string }[] {
  const own = props.moveOptionsBySlot[slot]
  return own && own.length > 0 ? own : props.moveOptions
}
function durationInputFor(act: AxisSequenceDraft) {
  return props.durationInputOf(act.moveId, act.slot)
}
const round1 = (v: number) => Math.round(v * 10) / 10
/** 转大变体（与捏轴页同一份选项；空串 = 常规） */
const PROMOTE_OPTIONS = [
  { label: '常规', value: '' },
  { label: '60转大', value: '60' },
  { label: '90转大', value: '90' },
]
/**
 * 换槽位：招式 id 是**该槽位角色的**倍率表 id，跨槽位通常无效 ⇒ 换槽时把招式重置为平A，
 * 让用户在新槽位的招式表里重新挑（比留着一个别的角色的 id 静默算 0 时长要好）。
 */
function setSlot(act: AxisSequenceDraft, slot: number | null): void {
  if (slot === null || slot === act.slot) return
  act.slot = slot
  act.moveId = 'basic'
  act.duration = undefined
  act.label = undefined
}
function setMove(act: AxisSequenceDraft, moveId: string | null): void {
  if (!moveId) return
  act.moveId = moveId
  // 时长覆盖是**按招式**声明的 ⇒ 换招必须清掉，否则会带着上一个招式的秒数
  act.duration = undefined
  act.label = undefined
}

/** 轴类型（与捏轴页同一份语义；标签文字直白，不隐藏逻辑） */
const axisKindOptions: { label: string; value: StunAxisKind }[] = [
  { label: '兜底', value: 'fallback' },
  { label: '收尾', value: 'tail' },
  { label: '尽量打', value: 'bestEffort' },
  { label: '固定次数', value: 'fixed' },
]
/** 兜底槽：-1 = 默认（主C兜底，引擎缺省口径） */
const fillerOptions = computed(() => [{ label: '默认（主C）', value: -1 }, ...props.slotOptions])
const entryAnomalyOptions = computed(() => [{ label: '无', value: 0 }, ...props.entryBarElementOptions.map((o, i) => ({ label: o.label, value: i + 1 }))])
function axisKindHint(k: StunAxisKind): string {
  if (k === 'tail') return '收尾轴：末尾优先，先预留 1 窗（最后一次失衡打这条）'
  if (k === 'bestEffort') return '尽量打：有富余给 1 窗、没富余给 0 窗'
  if (k === 'fixed') return '固定次数：按右侧填写的次数精确分配'
  return '兜底轴：吃掉所有剩余失衡窗口'
}
function entryBarKeys(si: number): string[] {
  return Object.keys(props.settings[si]?.entryBars ?? {})
}
function entryBarCandidates(si: number): string[] {
  const used = new Set(entryBarKeys(si))
  return props.entryBarElementOptions.map(o => o.value).filter(el => !used.has(el))
}
function entryBarLabel(el: string): string {
  return props.entryBarElementOptions.find(o => o.value === el)?.label ?? el
}

const laneH = 24
const bandH = 16
const laneTop = bandH + 6
const trackHeightPx = laneTop + laneH * 3 + 6

const labelOf = (i: number) => axisSequenceLabel(i)
const labelMap = computed(() => {
  const m = new Map<string, string>()
  for (const o of props.moveOptions) m.set(o.value, o.label)
  return m
})

/** 该序列的时间跨度 = 覆盖全部动作 + 失衡窗（拖到窗外的块不许被裁掉） */
function spanOf(si: number): { lo: number; span: number } {
  const list = props.sides[si] ?? []
  let lo = 0
  let hi = Math.max(0.1, props.window.duration)
  for (const a of list) {
    const d = props.durationOf(a.moveId, a.slot, a.duration) * Math.max(0, a.count)
    lo = Math.min(lo, a.startTime)
    hi = Math.max(hi, a.startTime + d)
  }
  return { lo, span: Math.max(1e-6, hi - lo) }
}
function pctOf(t: number, si: number): number {
  const { lo, span } = spanOf(si)
  return ((t - lo) / span) * 100
}
function blockSeconds(act: AxisSequenceDraft): number {
  return props.durationOf(act.moveId, act.slot, act.duration) * Math.max(0, act.count)
}
function isOutside(act: AxisSequenceDraft): boolean {
  return act.startTime < 0 || act.startTime + blockSeconds(act) > props.window.duration + 1e-9
}
function blockStyle(si: number, act: AxisSequenceDraft) {
  const left = pctOf(act.startTime, si)
  const width = Math.max(0.8, (blockSeconds(act) / spanOf(si).span) * 100)
  return { left: left + '%', width: width + '%', top: (laneTop + (act.slot % 3) * laneH) + 'px', height: (laneH - 4) + 'px' }
}
function blockText(act: AxisSequenceDraft): string {
  const name = labelMap.value.get(act.moveId) ?? act.moveId
  return act.count > 1 ? `${name}×${act.count}` : name
}
function blockTitle(act: AxisSequenceDraft): string {
  return `${blockText(act)} · 起点 ${act.startTime.toFixed(1)}s · 时长 ${blockSeconds(act).toFixed(2)}s（拖动改起点）`
}

// ===== 拖拽（与捏轴页共用 axisDrag 换算） =====
const dragging = ref<{ si: number; idx: number; startX: number; origStart: number } | null>(null)
function isDragging(si: number, idx: number): boolean {
  return !!dragging.value && dragging.value.si === si && dragging.value.idx === idx
}
function startDrag(e: PointerEvent, si: number, idx: number): void {
  const act = props.sides[si]?.[idx]
  if (!act) return
  dragging.value = { si, idx, startX: e.clientX, origStart: act.startTime }
}
function onTrackMove(e: PointerEvent, si: number): void {
  const d = dragging.value
  if (!d || d.si !== si) return
  const act = props.sides[si]?.[d.idx]
  if (!act) return
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  act.startTime = axisDragStartTime({
    startX: d.startX,
    currentX: e.clientX,
    trackPx: rect.width,
    spanSeconds: spanOf(si).span,
    origStart: d.origStart,
    blockSeconds: blockSeconds(act),
  })
}
function endDrag(): void { dragging.value = null }

function addAction(si: number): void {
  const list = props.sides[si]
  if (!list) return
  const last = list[list.length - 1]
  list.push({ slot: last?.slot ?? 0, moveId: 'basic', count: 1, startTime: last ? Math.round((last.startTime + blockSeconds(last)) * 10) / 10 : 0 })
}
</script>

<style scoped>
.board-card { background: var(--app-panel); }
.card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.head-right { display: flex; align-items: center; gap: 8px; }
.field-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px 14px; }
.phase-buff-panel { display: flex; flex-direction: column; gap: 8px; }
.phase-buff-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.phase-buff-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
@media (max-width: 900px) { .phase-buff-grid { grid-template-columns: 1fr; } }
.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--app-text-dim); }
.seq-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
.seq-col { display: flex; flex-direction: column; gap: 6px; }
.seq-head { display: flex; align-items: center; gap: 6px; }
.seq-badge { width: 20px; height: 20px; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 600; background: var(--fill-active); color: var(--app-text-solid); }
.seq-badge.b0 { border-left: 3px solid var(--c-success); }
.seq-badge.b1 { border-left: 3px solid var(--c-warning); }
.seq-badge.b2 { border-left: 3px solid var(--c-info); }
.seq-row { display: flex; align-items: center; gap: 6px; }
.seq-settings { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 6px 8px; background: var(--app-inset); border: 1px solid var(--app-border); border-radius: 4px; }
.seq-set-label { font-size: 11px; color: var(--app-text-dim); }
.seq-dur { font-size: 11px; color: var(--app-text-dim); font-variant-numeric: tabular-nums; min-width: 44px; text-align: right; }
.seq-meta { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--app-text-dim); flex-wrap: wrap; }
.seq-empty { font-size: 12px; color: var(--app-text-dim); padding: 4px 0; }
.seq-tip { margin-bottom: 6px; }
/* 时间带：拖块改起点。底与墨都走语义令牌（亮色档同样可读） */
.seq-track { position: relative; background: var(--app-inset); border: 1px solid var(--app-border); border-radius: 4px; user-select: none; touch-action: none; overflow: hidden; }
.seq-band { position: absolute; top: 0; height: 16px; background: var(--c-success-soft); border-bottom: 1px solid var(--c-success); }
.seq-band-text { position: absolute; left: 4px; top: 1px; font-size: 10px; line-height: 14px; color: var(--c-success-strong); white-space: nowrap; }
.seq-lane { position: absolute; left: 0; right: 0; border-radius: 3px; background: var(--fill-hover); }
.seq-lane.s1 { opacity: 0.75; }
.seq-lane.s2 { opacity: 0.55; }
.seq-block { position: absolute; display: flex; align-items: center; padding: 0 4px; border-radius: 3px; border: 1px solid transparent; box-sizing: border-box; cursor: grab; overflow: hidden; }
.seq-block.s0 { background: var(--c-success-soft); border-color: var(--c-success); }
.seq-block.s1 { background: var(--c-warning-soft); border-color: var(--c-warning); }
.seq-block.s2 { background: var(--c-info-soft); border-color: var(--c-info); }
.seq-block.outside { border-style: dashed; border-color: var(--c-danger); }
.seq-block.dragging { background: var(--fill-active); border-color: var(--app-accent-gold); z-index: 5; }
.seq-block-text { font-size: 10px; line-height: 1.2; color: var(--fg-2); white-space: nowrap; overflow: hidden; pointer-events: none; }
.hint { margin: 6px 0 0; font-size: 12px; color: var(--app-text-dim); line-height: 1.6; }
.actions { display: flex; align-items: center; gap: 10px; margin-top: 12px; flex-wrap: wrap; }
.muted { color: var(--app-text-dim); font-size: 12px; }
</style>
