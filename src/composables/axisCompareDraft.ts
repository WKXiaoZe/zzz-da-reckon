/**
 * 轴对比页的**草稿会话**（用户 2026-11-28 报「功能都是残缺的」）。
 *
 * 病灶：页面由 `CalculatorView` 的 `<component :is="currentPage" />` 渲染 —— **切页签 = 卸载重挂**，
 * 而 N 条序列草稿、轴级设置、窗口/命座规则原本都是页面局部 ref ⇒ 一次「去捏轴页改一下再回来」
 * 就把对比页所有编辑丢掉（与 2026-10-29 实战对比页部署态那个事故同一个形状）。
 *
 * 归属判断（照 `stores/ui.ts` 的口径）：**草稿不是计算输入**（不参与 calcOutput 记忆化键），
 * 是不折不扣的界面态 ⇒ 住 ui store，并走 `persistedRef` 落 localStorage（刷新页面也还在）。
 *
 * ⚠ 只有**草稿**持久化：`result`（求值产物，含整份资源池快照）刻意不存——它体积大且与队伍强绑，
 * 换队后拿旧结果会让读数与新配置对不上。重挂时状态栏会提示「切回来要重新点计算」。
 */
import { persistedRef } from '@/composables/persistedRef'
import type {
  AxisSequenceAxisSettings, AxisSequenceDraft, AxisSequenceWindowDraft,
} from '@/composables/axisSequenceComparison'
import { normalizeAxisPhaseBuffSelections, type AxisPhaseBuffSelections } from '@/composables/axisPhaseBuffs'

export const AXIS_COMPARE_DRAFT_KEY = 'zzz-axis-compare-draft:v1'

/** 轴对比页的规则草稿（BOSS 失衡易伤 + 逐槽命座） */
export interface AxisCompareRules {
  stunVulnPct: number
  cinema: [number, number, number]
}

/** 持久化载荷（**只收草稿**，不含 result；见文件头） */
export interface AxisCompareDraftState {
  drafts: AxisSequenceDraft[][]
  settings: AxisSequenceAxisSettings[]
  window: AxisSequenceWindowDraft
  rules: AxisCompareRules
  windowCount: number
  /** 缺省 = 旧草稿/首次进入，继承主界面当前已启用的可分时段 Buff。 */
  phaseBuffs?: AxisPhaseBuffSelections
}

const DEFAULT_WINDOW: AxisSequenceWindowDraft = { preSeconds: 0, duration: 18, postSeconds: 0 }
const DEFAULT_RULES: AxisCompareRules = { stunVulnPct: 150, cinema: [2, 0, 0] }

/** 一条草稿动作是否合法（存档可能来自旧版本 / 手改 localStorage） */
function parseAction(raw: unknown): AxisSequenceDraft | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  if (typeof o.slot !== 'number' || typeof o.moveId !== 'string') return undefined
  if (typeof o.count !== 'number' || typeof o.startTime !== 'number') return undefined
  if (!Number.isFinite(o.count) || !Number.isFinite(o.startTime)) return undefined
  const out: AxisSequenceDraft = { slot: o.slot, moveId: o.moveId, count: o.count, startTime: o.startTime }
  if (typeof o.duration === 'number' && Number.isFinite(o.duration)) out.duration = o.duration
  if (typeof o.label === 'string') out.label = o.label
  if (o.promoteVariant === '60' || o.promoteVariant === '90') out.promoteVariant = o.promoteVariant
  if (o.sourceTag === 'gift') out.sourceTag = 'gift'
  return out
}

function parseSettings(raw: unknown): AxisSequenceAxisSettings {
  if (!raw || typeof raw !== 'object') return {}
  const o = raw as Record<string, unknown>
  const out: AxisSequenceAxisSettings = {}
  if (o.kind === 'fallback' || o.kind === 'tail' || o.kind === 'bestEffort' || o.kind === 'fixed') out.kind = o.kind
  if (typeof o.count === 'number' && Number.isFinite(o.count)) out.count = o.count
  if (typeof o.basicFillerSlot === 'number' && Number.isFinite(o.basicFillerSlot)) out.basicFillerSlot = o.basicFillerSlot
  if (typeof o.entryAnomaly === 'number') out.entryAnomaly = o.entryAnomaly
  if (typeof o.entryGash === 'number' && Number.isFinite(o.entryGash)) out.entryGash = o.entryGash
  if (o.entryBars && typeof o.entryBars === 'object') {
    const bars: Record<string, number> = {}
    for (const [k, v] of Object.entries(o.entryBars as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) bars[k] = v
    }
    if (Object.keys(bars).length > 0) out.entryBars = bars
  }
  return out
}

/**
 * 存档解析：**校验不通过就整段回落默认**（宁可让用户重捏，也不要把半截脏数据送进求值）。
 *
 * 为什么整段而不是逐条丢弃：`settings` 与 `drafts` 是**按下标对齐**的两个数组，
 * 单独丢一条会让轴级设置串到别的序列上（静默算错，比清空更难查）。
 */
export function parseAxisCompareDraft(raw: unknown): AxisCompareDraftState | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.drafts) || !Array.isArray(o.settings)) return undefined
  const drafts: AxisSequenceDraft[][] = o.drafts.map(list =>
    Array.isArray(list) ? list.map(parseAction).filter((a): a is AxisSequenceDraft => !!a) : [])
  const settings = o.settings.map(parseSettings)
  if (drafts.length === 0 || drafts.length !== settings.length) return undefined
  const w = (o.window ?? {}) as Record<string, unknown>
  const window: AxisSequenceWindowDraft = {
    preSeconds: typeof w.preSeconds === 'number' && Number.isFinite(w.preSeconds) ? w.preSeconds : DEFAULT_WINDOW.preSeconds,
    duration: typeof w.duration === 'number' && w.duration > 0 ? w.duration : DEFAULT_WINDOW.duration,
    postSeconds: typeof w.postSeconds === 'number' && Number.isFinite(w.postSeconds) ? w.postSeconds : DEFAULT_WINDOW.postSeconds,
  }
  const rr = (o.rules ?? {}) as Record<string, unknown>
  const cinemaRaw = Array.isArray(rr.cinema) ? rr.cinema : []
  const rules: AxisCompareRules = {
    stunVulnPct: typeof rr.stunVulnPct === 'number' && Number.isFinite(rr.stunVulnPct) ? rr.stunVulnPct : DEFAULT_RULES.stunVulnPct,
    cinema: [0, 1, 2].map(i => {
      const v = cinemaRaw[i]
      return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(6, Math.floor(v))) : DEFAULT_RULES.cinema[i]!
    }) as [number, number, number],
  }
  const wc = typeof o.windowCount === 'number' && Number.isFinite(o.windowCount) ? Math.floor(o.windowCount) : 1
  const phaseBuffs = o.phaseBuffs && typeof o.phaseBuffs === 'object'
    ? normalizeAxisPhaseBuffSelections(o.phaseBuffs as Partial<AxisPhaseBuffSelections>)
    : undefined
  return { drafts, settings, window, rules, windowCount: Math.max(1, Math.min(20, wc)), phaseBuffs }
}

/**
 * 轴对比页草稿会话（模块级单例：页面重挂时**同一份**状态还在）。
 *
 * 用模块级 `persistedRef` 而不是 pinia store：本页是纯展示层产物，没有一个计算路径读它，
 * 放进 stores/ 只会让「哪些 store 参与记忆化键」这件事更难读（`stores/ui.ts` 里已有先例式的界面态，
 * 但那些要被别的组件读；本页草稿只有本页读）。
 */
const state = persistedRef<AxisCompareDraftState>(
  AXIS_COMPARE_DRAFT_KEY,
  parseAxisCompareDraft,
  () => ({ drafts: [[], []], settings: [{}, {}], window: { ...DEFAULT_WINDOW }, rules: { ...DEFAULT_RULES, cinema: [...DEFAULT_RULES.cinema] }, windowCount: 1 }),
)

/**
 * 取草稿会话（页面唯一入口）。
 *
 * `persistedRef` 内部已经 `watch(deep)` 写回 localStorage ⇒ 此处**不再挂第二个 watch**
 * （两个 watch 会把每次编辑写成两遍，且第二个没有任何读者）。
 */
export function useAxisCompareDraft() {
  return state.value
}

export function axisCompareDraftSeeded(): boolean {
  return state.value.drafts.some(list => list.length > 0)
}