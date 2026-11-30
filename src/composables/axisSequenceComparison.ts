import type { EvalConfig } from '@/stores/config'
import type { StunAxis, StunAxisAction, StunAxisKind } from '@/types/resource'
import type { AxisSequenceEmberAnalysis } from '@/mechanics/types'
import type { DamagePoolRow } from '@/composables/resourceCalc/helpers'
import { computeDamageSourceBreakdown, computeDamageSourceTotals } from '@/composables/resourceCalc/helpers'
import type { ResourcePoolSnapshot } from '@/composables/resourcePoolView'
import { getAgentMechanic } from '@/mechanics'
import { chainMoveKind } from '@/data/chainMoveKind'
import { useCatalogStore } from '@/stores/catalog'
import { cloneConfigState, withAnalysisScenario } from '@/composables/analysisScenario'
import { resourcePoolSnapshotFromCalc } from '@/composables/resourcePoolView'
import { shortMoveLabel } from '@/utils/moveShortLabel'
import {
  AXIS_BUFF_PHASES,
  axisPhaseBuffSignature,
  mergeAxisPhaseDamageRows,
  type AxisBuffPhase,
  type AxisPhaseBuffSelections,
} from '@/composables/axisPhaseBuffs'

/**
 * @fact ui:轴对比/多序列 口径: 对比页支持**任意条**动作序列并排（下标 0 = 基准 A）；每条各自 `withAnalysisScenario` 深拷贝求值互不污染，损益表按 key 桶化成 `values: number[]`（逐列读数 + `bestIndex`/`worstIndex`），逐条净差恒对**基准 A**；等时间补时只补给「比基准短」的那条（两条都补等于没补），补时按差额单列为损益项而非往轴里塞平A块；拖块改起点与捏轴页共用 `composables/axisDrag.ts#axisDragStartTime`（0.1s 取整、下界 −块时长、不设上界） | 据 用户@2026-11-28「希望给多个轴拖动修改的机会，像失衡轴捏轴里面一样，这样捏出两个或多个轴对比就可以比较伤害和其他数值」 | 验 src/composables/__tests__/axisSequenceComparison.test.ts + src/composables/__tests__/axisDrag.test.ts + src/composables/__tests__/axisSequenceComparisonIntegration.test.ts | 锚 src/composables/axisSequenceComparison.ts#buildAxisSequenceDeltaN | 信 确认
 * ⟳复核: 若「多序列各条独立求值、净差恒对基准 A」被改成同一场景顺序求值（会互相污染资源池），或等时间补时口径改成「相对基准双向补」，重核本条与 buildAxisSequenceDeltaN 的 fillerSeconds 语义 | 到期 2027-06-30
 */
export type AxisSequenceSideKey = 'before' | 'after'

/** 操作板上的可编辑条目（比较前只是本地草稿，不进任何 store）。 */
/**
 * 一条序列的**轴级设置**（用户在对比页也能改的东西）。
 *
 * 为什么不能只存动作：轴预设里真正决定数值的还有轴类型/次数、兜底平A槽、进窗异常条与残痕起手
 * （全库 18 处 `basicFillerSlot`、1 处 `entryGash`）——只带动作会让「从预设载入」的轴在对比页里
 * 与捏轴页算出不同数，用户看到的是「对比页不认我捏的轴」。
 */
export interface AxisSequenceAxisSettings {
  kind?: StunAxisKind
  count?: number
  basicFillerSlot?: number
  entryAnomaly?: number
  entryBars?: Record<string, number>
  entryGash?: number
}

export interface AxisSequenceDraft {
  slot: number
  moveId: string
  count: number
  startTime: number
  duration?: number
  label?: string
  /** 转大变体（'60' / '90'）：只有终结技块有，缺省 = 常规 */
  promoteVariant?: '60' | '90'
  /** 'gift' = 赠送连携块 */
  sourceTag?: 'gift'
}

/** 操作板的窗口/规则草稿：左右留白只影响摆放，窗宽决定易伤覆盖。 */
export interface AxisSequenceWindowDraft {
  preSeconds: number
  duration: number
  postSeconds: number
}

export type AxisMoveDurationOf = (moveId: string, slot: number, durationOverride?: number) => number

/** 轴内动作净耗时（秒）= Σ count × 单段时长。空隙不计，避免把「捏轴没排紧」当成消耗。 */
export function axisSequenceWorkSeconds(
  actions: readonly StunAxisAction[],
  durationOf: AxisMoveDurationOf,
): number {
  return actions.reduce((sum, a) =>
    sum + Math.max(0, Number(a.count)) * Math.max(0, durationOf(a.moveId, a.slot, a.duration)), 0)
}

/** 时间带跨度 = 最早起点 → 最晚收招（可为负起点；只用于画图与摆放）。 */
export function axisSequenceBounds(
  actions: readonly StunAxisAction[],
  durationOf: AxisMoveDurationOf,
): { start: number; end: number; duration: number } {
  let start = Infinity
  let end = -Infinity
  for (const a of actions) {
    const t0 = Number(a.startTime ?? 0)
    const seconds = Math.max(0, Number(a.count)) * Math.max(0, durationOf(a.moveId, a.slot, a.duration))
    start = Math.min(start, t0)
    end = Math.max(end, t0 + seconds)
  }
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { start: 0, end: 0, duration: 0 }
  return { start, end, duration: Math.max(0, end - start) }
}

/**
 * 等时间软约束：只报告「哪一侧动作净耗时更短、差多少」，并给出补齐所需的平A秒数。
 *
 * ⚠ **不把补时块塞进轴里冒充伤害**：引擎的平A是 180s 战斗预算水填出来的，不读轴内 basic 块；
 * 放一个 basic 块既不会加伤害，也不会被窗尾兜底认领（对比轴已关闭隐式填充）。
 * 因此补时按**差额项**结算：伤害 = 平A秒数 × 该角色平A每秒伤害。
 */
export interface AxisSequenceTimeBalance {
  beforeWorkSeconds: number
  afterWorkSeconds: number
  /** 平A补时：正 = B 需要补，负 = A 需要补 */
  fillerSeconds: number
  /** 补时落在哪一侧 */
  fillerSide: AxisSequenceSideKey | null
}

export function balanceAxisSequenceTime(
  before: readonly StunAxisAction[],
  after: readonly StunAxisAction[],
  durationOf: AxisMoveDurationOf,
): AxisSequenceTimeBalance {
  const beforeWorkSeconds = axisSequenceWorkSeconds(before, durationOf)
  const afterWorkSeconds = axisSequenceWorkSeconds(after, durationOf)
  const diff = beforeWorkSeconds - afterWorkSeconds
  return {
    beforeWorkSeconds,
    afterWorkSeconds,
    fillerSeconds: Math.abs(diff),
    fillerSide: Math.abs(diff) < 1e-9 ? null : diff > 0 ? 'after' : 'before',
  }
}

export type AxisSequenceEmberAtSlot = AxisSequenceEmberAnalysis & {
  slot: number
  agentId: string
}

/** 损益表的一行：同一 key 在多条序列上各有一个读数，`min` 为最小者 */
export interface AxisSequenceDeltaRow {
  key: string
  name: string
  before: number
  after: number
  damage: number
  kind: 'move' | 'ember' | 'filler' | 'other'
  /** 逐序列读数（与比较输入同序；多轴对比用，两条序列时 = [before, after]） */
  values: number[]
  /** 哪条序列最高 / 最低（下标；`null` = 全相等 ⇒ 不点名） */
  bestIndex: number | null
  worstIndex: number | null
}

export interface AxisSequenceDelta {
  rows: AxisSequenceDeltaRow[]
  netDamage: number
  beforeDamage: number
  afterDamage: number
  emberCorrection: number
}

export interface AxisSequenceAttributionRow {
  /** 基准序列下标（`baselineIndex`） */
  baselineIndex: number
  /** 与之比较的序列下标（`baselineIndex` 之外的全部） */
  index: number
  /** 该序列相对基准的净差（正 = 这条更赚） */
  netDamage: number
}

interface EmberLike extends AxisSequenceEmberAnalysis {
  slot?: number
  agentId?: string
}

/** 一条序列在损益表里的输入（按 `sides` 顺序给，N 条都走同一份桶化逻辑） */
export interface AxisSequenceDeltaSide {
  rows: readonly DamagePoolRow[]
  ember?: readonly EmberLike[]
  /** 该序列相对**基准序列**的平A补时（秒，正 = 这条需要补；由调用方按净耗时差算） */
  fillerSeconds?: number
}

export interface AxisSequenceDeltaInput {
  sides: readonly AxisSequenceDeltaSide[]
  /** 基准序列下标（缺省 0）：`fillerSeconds` 的正负号、`after` 兼容字段都相对它 */
  baselineIndex?: number
  fillerDamagePerSecond?: number
}

/**
 * 逐项损益（**N 条序列**）。总伤口径 = 直伤池原始和 + 烬痕源招修正 + 平A补时差额，
 * 且**每一项都必须能在 rows 里找到对应行**，保证 Σrows === netDamage（拒绝不可解释的残差）。
 *
 * 为什么从「两条」推广成「N 条」（用户 2026-11-28：「捏出两个或多个轴对比就可以比较伤害和其他数值」）：
 * 内部本来就按 key 桶化，只是把 `before/after` 两个值换成数组——**桶化、剥离旧积蓄、平A补时
 * 的口径逐字沿用**，两条序列时逐位等于旧实现（`before`/`after` 兼容字段由数组前两项填）。
 *
 * 平A补时口径仍是 `fillerSeconds > 0 ⇒ 这条补多少就加多少`：多序列时**相对基准序列**的净耗时差
 * 为正即补时；基准自己恒不补（只有动作更少的那条补时，否则两条都补等于没补）。
 */
export function buildAxisSequenceDeltaN(input: AxisSequenceDeltaInput): AxisSequenceDelta {
  const sides = input.sides
  const n = sides.length
  const perSec = input.fillerDamagePerSecond ?? 0
  const zeros = () => new Array<number>(n).fill(0)

  const map = new Map<string, { name: string; kind: AxisSequenceDeltaRow['kind']; values: number[] }>()
  const bucket = (key: string, name: string, kind: AxisSequenceDeltaRow['kind']) => {
    let row = map.get(key)
    if (!row) {
      row = { name, kind, values: zeros() }
      map.set(key, row)
    }
    return row
  }
  const correctionOf = (xs: readonly EmberLike[]) =>
    xs.reduce((sum, x) => sum + x.correctedTotalDamage - x.engineTotalDamage, 0)
  /** 该序列相对基准的平A补时（秒）：只有动作更少的那条会补，基准恒为 0 */
  const fillerOf = (i: number) => (perSec > 0 ? Math.abs(sides[i]?.fillerSeconds ?? 0) : 0)

  sides.forEach((side, i) => {
    for (const r of side.rows) {
      const isDirect = r.type === '直伤' && r.moveId
      const name = isDirect ? shortMoveLabel(r.name, r.moveId ?? '') : `${r.type}·${r.name}`
      const key = isDirect ? `move:${r.slot}:${r.moveId}` : `other:${r.slot}:${r.type}:${r.name}`
      bucket(key, name, isDirect ? 'move' : 'other').values[i]! += r.totalDamage
    }
  })

  // 结算行先剥离旧积蓄伤害，再把修正后的积蓄单列 —— 两者不可同时留在直伤桶。
  sides.forEach((side, i) => {
    for (const e of side.ember ?? []) {
      const slot = e.slot ?? 0
      for (const [key, row] of map) {
        if (key === `move:${slot}:${e.settlementMoveId}`) row.values[i]! -= e.engineTotalDamage
      }
      bucket('ember', '烬痕（按源招实际伤害重算）', 'ember').values[i]! += e.correctedTotalDamage
    }
  })

  for (let i = 0; i < n; i++) {
    const additive = fillerOf(i) * perSec
    if (additive > 0) bucket('filler', '平A补时（等时间）', 'filler').values[i]! += additive
  }

  /** 总伤 = 直伤池原始和 + 烬痕修正 + 本条补时（逐项可定位，拒绝不可解释残差） */
  const totals = sides.map((side, i) => side.rows.reduce((sum, r) => sum + r.totalDamage, 0)
    + correctionOf(side.ember ?? []) + fillerOf(i) * perSec)

  const rows: AxisSequenceDeltaRow[] = [...map.entries()]
    .map(([key, r]) => {
      const max = Math.max(...r.values)
      const min = Math.min(...r.values)
      const equal = max - min <= 1e-6
      return {
        key,
        name: r.name,
        kind: r.kind,
        values: r.values,
        // 兼容字段（两条序列口径）：A 列 / B 列 / B−A
        before: r.values[0] ?? 0,
        after: r.values[1] ?? 0,
        damage: (r.values[n - 1] ?? 0) - (r.values[0] ?? 0),
        bestIndex: equal ? null : r.values.indexOf(max),
        worstIndex: equal ? null : r.values.indexOf(min),
      }
    })
    .filter(r => r.values.some(v => Math.abs(v) > 1e-6))
    // 排序口径：**跨序列极差**大的排前（多序列时「影响」= 换轴能改变多少），同极差按 key 稳定
    .sort((a, b) => (Math.max(...b.values) - Math.min(...b.values))
      - (Math.max(...a.values) - Math.min(...a.values)) || a.key.localeCompare(b.key))

  const first = totals[0] ?? 0
  const last = n >= 2 ? totals[n - 1] ?? 0 : first
  return {
    rows,
    netDamage: last - first,
    beforeDamage: first,
    afterDamage: last,
    emberCorrection: (n >= 2 ? correctionOf(sides[n - 1]!.ember ?? []) : 0) - correctionOf(sides[0]?.ember ?? []),
  }
}

/**
 * 逐项损益（**两条序列**的兼容入口）。
 *
 * ⚠ 内部已改成 N 条（`buildAxisSequenceDeltaN`），本条保留是因为「A/B 两支动作序列盈亏」
 * 是本页最常用形态、且既有判据全按它写（逐位不变）。新代码要三条以上请直接调 N 版。
 */
export function buildAxisSequenceDelta(input: {
  beforeRows: readonly DamagePoolRow[]
  afterRows: readonly DamagePoolRow[]
  beforeEmber?: readonly EmberLike[]
  afterEmber?: readonly EmberLike[]
  /** 平A补时（秒）+ 每秒伤害；补在哪一侧由调用方用正负号表达（正 = B 补） */
  fillerSeconds?: number
  fillerDamagePerSecond?: number
}): AxisSequenceDelta {
  const fillerSeconds = input.fillerSeconds ?? 0
  return buildAxisSequenceDeltaN({
    sides: [
      { rows: input.beforeRows, ember: input.beforeEmber ?? [], fillerSeconds: fillerSeconds < 0 ? fillerSeconds : 0 },
      { rows: input.afterRows, ember: input.afterEmber ?? [], fillerSeconds: fillerSeconds > 0 ? fillerSeconds : 0 },
    ],
    baselineIndex: 0,
    fillerDamagePerSecond: input.fillerDamagePerSecond,
  })
}

export interface AxisSequenceResourceMetrics {
  energyAvailable: number
  energySpent: number
  decibelAvailable: number
  /** 轴内实际执行的连携次数（不是「设定值」：轴里删块才会少打） */
  chainCount: number
  basicSeconds: number
}

export interface AxisSequenceBattleMetrics {
  /** 毁伤次数（挽昼 1601114 行 count） */
  maimCount: number
  /** 毁伤伤害（该行 totalDamage） */
  maimDamage: number
  /** 残痕点数（模块循环解） */
  gashPoints: number
  /** 可用喧响 / 本轴轴内喧响消耗 */
  decibelTotal: number
  decibelSpentInAxis: number
  /** 轴内闪能/能量消耗（轴栈读数） */
  energySpentInAxis: number
  /** 异常触发次数（全队） */
  anomalyTriggers: number
  disorderCount: number
  /** 异常积蓄总量（各元素进度之和） */
  anomalyBuildup: number
  /** 本槽轴内失衡值合计 */
  stunBuildUp: number
  /** 失衡池读数：失衡次数 */
  stunCount: number
}

export interface AxisSequenceSideResult {
  axis: StunAxis
  pool: ResourcePoolSnapshot
  damageRows: DamagePoolRow[]
  ember: AxisSequenceEmberAtSlot[]
  rawDamage: number
  totalDamage: number
  declaredDuration: number
  actualDuration: number
  /** 实际执行了几个窗口（时间带按窗分行画） */
  windowCount: number
  executedActions: { moveId: string; slot: number; startTime: number; actionTime: number; inAxisCount: number; window: number }[]
  resources: AxisSequenceResourceMetrics
  /** 毁伤 / 喧响 / 异常 / 失衡（引擎读数） */
  battle: AxisSequenceBattleMetrics
  /** 本次独立场景实际使用的命座（含二维扫描覆盖）。 */
  cinemaBySlot: Readonly<Record<number, number>>
}

export interface AxisSequenceCompareOptions {
  stunVuln?: number
  cinemaBySlot?: Readonly<Record<number, number>>
  /** 分时段伤害 Buff：候选集之外的 Buff 沿用主界面配置，不参与分段覆盖。 */
  phaseBuffs?: AxisPhaseBuffSelections
  phaseBuffCandidateIds?: readonly string[]
  /** 二维因素扫描的场景写入器；在轴规则与命座覆盖之后执行。 */
  configureScenario?: (config: EvalConfig) => void
  teamPreset?: [string, string, string]
}

export interface AxisSequenceCompareInput extends AxisSequenceCompareOptions {
  source: EvalConfig
  /** A 方案轴（= `axes[0]`；保留是为了两条序列的老调用点逐字不变） */
  beforeAxis: StunAxis
  /** B 方案轴（= `axes[1]`；同上） */
  afterAxis: StunAxis
  /**
   * **任意条**序列（用户 2026-11-28：「捏出两个或多个轴对比就可以比较伤害和其他数值」）。
   * 传了就优先于 `beforeAxis`/`afterAxis`；顺序即展示顺序（0 = 基准 A）。
   */
  axes?: StunAxis[]
  durationOf: AxisMoveDurationOf
  /**
   * 目标失衡窗宽（秒）。缺省 = 沿用现场（Boss stunTime + 连携窗 + 全队失衡延长）。
   * 传入时按「现场窗宽 → 目标」的差值改 Boss stunTime，因此**保留**队伍自身的失衡延长的贡献。
   */
  windowSeconds?: number
  /**
   * 对比几个失衡窗。缺省 1 = 单窗（一次连携差只算一次）。
   * 传 N 时轴按 N 窗重复执行，连携损失/烬痕收益都会按窗数放大——**这是刻意的**：
   * 整局口径下「放弃一次连携」本来就是每一窗都要放弃。
   */
  windowCount?: number
}

export interface AxisSequenceResourceCheck {
  /** 全部资源项都在容差内 */
  balanced: boolean
  /** 逐项超差说明（空 = 平衡） */
  issues: string[]
}

export interface AxisSequenceComparison {
  /** 全部序列的结果（与输入 `axes` 同序；两条序列时 = [before, after]） */
  sides: AxisSequenceSideResult[]
  /** 第一条（基准） */
  before: AxisSequenceSideResult
  /** 最后一条 */
  after: AxisSequenceSideResult
  delta: AxisSequenceDelta
  /** 每条序列相对**基准序列**的净差（下标 = 序列下标；基准自己恒 0） */
  attribution: AxisSequenceAttributionRow[]
  /** 每条序列相对基准的等时间补时（正 = 这条要补平A） */
  timeBalances: AxisSequenceTimeBalance[]
  /** 两条序列时的等时间读数（多条时 = `timeBalances[last]`，页面按 sides 取） */
  timeBalance: AxisSequenceTimeBalance
  /** 最后一条相对第一条的资源差（多条时：相对基准） */
  resourceDifference: AxisSequenceResourceMetrics
  /** 每条序列相对基准的资源差（下标 = 序列下标） */
  resourceDifferences: AxisSequenceResourceMetrics[]
  /** 等资源软约束的判定结果（不强行抹平，只如实报「差在哪、是否在容差内」） */
  resourceCheck: AxisSequenceResourceCheck
  warnings: string[]
}

/** 从引擎读数采集对比用的战斗侧指标（只读，不重算任何公式）。 */
function battleMetricsOf(pool: ResourcePoolSnapshot): AxisSequenceBattleMetrics {
  // 毁伤/残痕 = 模块**申报**（GashPoolClaims 通道），不认 moveId 字面量
  let maimCount = 0
  let gashPoints = 0
  for (const c of pool.resourceResult.characters) {
    const claim = c.sunbringerGashSource
    if (!claim) continue
    maimCount += Math.max(0, claim.maimCount ?? 0)
    gashPoints += Math.max(0, claim.points)
  }
  // 毁伤伤害 = 毁伤行伤害合计。识别口径：**倍率落在损](档位附近)**（引擎给损](行乘了层级系数，
  // 实测 161.9 vs 档位 151.6），且该槽确实申报了 maimCount。用区间而非「>= 档位」，
  // 否则队友的平A/强特/大招（倍率数千）会被误判成损](。绝不写死 moveId。
  let maimDamage = 0
  for (const row of pool.damagePoolRows) {
    if (row.type !== '直伤' || !row.moveId || row.multiplier === undefined) continue
    const rank = getAgentMechanic(row.agentId)?.maimDamageRank
    if (!rank) continue
    const claim = pool.resourceResult.characters.find(c => c.slot === row.slot)?.sunbringerGashSource
    if (!claim || !((claim.maimCount ?? 0) > 0)) continue
    if (row.multiplier < rank * 0.95 || row.multiplier > rank * 1.5) continue
    maimDamage += row.totalDamage
  }
  const decibelTotal = pool.resourceResult.characters.reduce((sum, c) => sum + c.decibelSource.total, 0)
  const perElement = pool.anomalyPool?.perElement ?? []
  return {
    maimCount,
    maimDamage,
    gashPoints,
    decibelTotal,
    decibelSpentInAxis: pool.axisStack?.decibelUsed ?? 0,
    energySpentInAxis: pool.axisStack?.energyUsed ?? 0,
    anomalyTriggers: pool.anomalyPool?.totalTriggerCount ?? 0,
    disorderCount: pool.anomalyPool?.disorderCount ?? 0,
    anomalyBuildup: perElement.reduce((sum, e) => sum + Math.max(0, e.totalBuildUp), 0),
    stunBuildUp: pool.stunPool?.totalStunBuildUp ?? 0,
    stunCount: pool.stunPool?.stunCount ?? 0,
  }
}

function actualTraceSeconds(pool: ResourcePoolSnapshot): number {
  const actions = pool.axisStack?.windowTrace.flatMap(w => w.actions) ?? []
  return actions.reduce((sum, a) => sum + Math.max(0, a.actionTime), 0)
}

function analyzeSideEmber(
  pool: ResourcePoolSnapshot,
  damageRows: readonly DamagePoolRow[],
  executedActions: AxisSequenceSideResult['executedActions'],
  cinemaBySlot: Readonly<Record<number, number>>,
): AxisSequenceEmberAtSlot[] {
  const ember: AxisSequenceEmberAtSlot[] = []
  for (const char of pool.resourceResult.characters) {
    const hook = getAgentMechanic(char.agentId)?.axisSequenceEmber
    if (!hook) continue
    // 同一 moveId 可能有轴前/轴内/轴后多行：修正结算必须读合并后的完整伤害。
    const directDamageByMoveId: Record<string, number> = {}
    for (const row of damageRows) {
      if (row.slot !== char.slot || row.type !== '直伤' || !row.moveId) continue
      directDamageByMoveId[row.moveId] = (directDamageByMoveId[row.moveId] ?? 0) + row.totalDamage
    }
    const inUnitsByMove: Record<string, number> = {}
    for (const a of executedActions) {
      if (a.slot !== char.slot) continue
      const key = a.moveId === 'basic_attack' ? 'basic' : a.moveId
      inUnitsByMove[key] = (inUnitsByMove[key] ?? 0) + a.inAxisCount
    }
    const analysis = hook({
      cinemaLevel: cinemaBySlot[char.slot] ?? 0,
      executions: char.executions,
      directDamageByMoveId,
      axisInUnits: moveId => inUnitsByMove[moveId === 'basic_attack' ? 'basic' : moveId] ?? 0,
    })
    if (analysis) ember.push({ ...analysis, slot: char.slot, agentId: char.agentId })
  }
  return ember
}

async function evaluatePhasedSide(
  input: AxisSequenceCompareInput,
  axis: StunAxis,
): Promise<AxisSequenceSideResult> {
  const selections = input.phaseBuffs!
  const candidates = input.phaseBuffCandidateIds ?? []
  const scenarios = new Map<string, AxisSequenceSideResult>()
  const byPhase = {} as Record<AxisBuffPhase, AxisSequenceSideResult>
  // withAnalysisScenario 是栈式现场：异时段求值必须串行，不能让多个场景异步叠跑。
  for (const phase of AXIS_BUFF_PHASES) {
    const key = axisPhaseBuffSignature(selections, phase, candidates)
    if (!scenarios.has(key)) {
      scenarios.set(key, await evaluateSide({
        ...input,
        phaseBuffs: undefined,
        configureScenario(config) {
          const selected = new Set(selections[phase])
          for (const id of candidates) {
            config.teammateBuffSelections[id] = {
              enabled: selected.has(id),
              coverage: config.teammateBuffSelections[id]?.coverage ?? 100,
            }
          }
          input.configureScenario?.(config)
        },
      }, axis))
    }
    byPhase[phase] = scenarios.get(key)!
  }
  const base = byPhase.inside
  const damageRows = mergeAxisPhaseDamageRows({
    before: byPhase.before.damageRows,
    inside: base.damageRows,
    after: byPhase.after.damageRows,
  }, axis, input.windowSeconds ?? base.pool.windowDuration, input.durationOf)
  const pool = cloneConfigState(base.pool)
  pool.damagePoolRows = damageRows
  pool.damage = damageRows.reduce((sum, row) => sum + row.totalDamage, 0)
  pool.damageSourceBreakdown = computeDamageSourceBreakdown(damageRows)
  pool.damageSourceTotals = computeDamageSourceTotals(pool.damageSourceBreakdown)
  const ember = analyzeSideEmber(pool, damageRows, base.executedActions, base.cinemaBySlot)
  const totalDamage = pool.damage + ember.reduce((sum, e) => sum + e.correctedTotalDamage - e.engineTotalDamage, 0)
  return { ...base, pool, damageRows, ember, rawDamage: pool.damage, totalDamage, battle: battleMetricsOf(pool) }
}

async function evaluateSide(
  input: AxisSequenceCompareInput,
  axis: StunAxis,
): Promise<AxisSequenceSideResult> {
  if (input.phaseBuffs) return evaluatePhasedSide(input, axis)
  return await withAnalysisScenario(s => {
    if (input.teamPreset) s.config.applyTeamPreset(input.teamPreset)
    s.config.stunAxes = [cloneConfigState(axis)]
    s.config.stunAxisPlans = []
    s.config.useStunAxis = true
    s.config.autoYidhariAxis = false
    // 对比口径 = 单窗：N 窗会把一次连携差放大成 N 次，净盈亏不可解释。
    s.config.enemy.stunCountLock = Math.max(1, Math.floor(input.windowCount ?? 1))
    s.config.enemy.stunClipLock = 0
    // 操作板窗宽：按「现场窗宽 → 目标」的差值改 Boss stunTime（保留队伍失衡延长的贡献）
    if (input.windowSeconds !== undefined && input.windowSeconds > 0) {
      const current = s.calc.windowDuration.value
      const delta = input.windowSeconds - current
      if (Math.abs(delta) > 1e-9) {
        s.config.enemy.stunTime = Math.max(0.1, s.config.enemy.stunTime + delta)
      }
    }
    if (input.stunVuln !== undefined) s.config.enemy.stunVuln = Math.max(0, input.stunVuln)
    for (const [slot, cinema] of Object.entries(input.cinemaBySlot ?? {})) {
      const char = s.config.team[Number(slot)]
      if (char) char.cinemaLevel = Math.max(0, Math.min(6, Math.floor(cinema)))
    }
    input.configureScenario?.(s.config)
    const pool = resourcePoolSnapshotFromCalc(s.calc, s.config)
    if (!pool) throw new Error('当前队伍没有可用的资源计算结果（检查队伍是否满三人、配装是否已应用）')
    const damageRows = cloneConfigState(pool.damagePoolRows)
    const executedActions = (pool.axisStack?.windowTrace ?? []).flatMap((w, i) => w.actions.map(a => ({
      moveId: a.moveId, slot: a.slot, startTime: a.startTime, actionTime: a.actionTime,
      inAxisCount: a.inAxisCount, window: i + 1,
    })))
    const cinemaBySlot: Record<number, number> = Object.fromEntries(s.config.team.map(c => [c.slot, c.cinemaLevel]))
    const ember = analyzeSideEmber(pool, damageRows, executedActions, cinemaBySlot)
    const declaredDuration = axisSequenceWorkSeconds(axis.actions, input.durationOf)
    const rawDamage = pool.damage
    const totalDamage = rawDamage + ember.reduce((sum, e) => sum + e.correctedTotalDamage - e.engineTotalDamage, 0)
    // 连携实际执行次数 = 连段池里 category==='chain' 的块在轴内执行量（按模块声明，不写死 moveId）
    // 连携块判定走单一事实源 `chainMoveKind`（分类 + 英文名），不写死 moveId、也不猜 combos 形状
    const chainMoveIds = new Set<string>()
    for (const c of pool.resourceResult.characters) {
      const skills = useCatalogStore().getAgentSkills(c.agentId)
      for (const e of c.executions) {
        if (chainMoveKind(skills, e.moveId) === 'chainAttack') chainMoveIds.add(e.moveId)
      }
    }
    const resources: AxisSequenceResourceMetrics = {
      energyAvailable: pool.resourceResult.characters.reduce((sum, c) => sum + c.energySource.total, 0),
      energySpent: pool.resourceResult.characters.reduce((sum, c) =>
        sum + c.executions.reduce((acc, e) => acc + Math.max(0, e.totalEnergyConsume), 0), 0),
      decibelAvailable: pool.resourceResult.characters.reduce((sum, c) => sum + c.decibelSource.total, 0),
      chainCount: executedActions.filter(a => chainMoveIds.has(a.moveId)).reduce((sum, a) => sum + a.inAxisCount, 0),
      basicSeconds: pool.resourceResult.characters.reduce((sum, c) =>
        sum + c.executions.filter(e => e.moveId === 'basic_attack').reduce((acc, e) => acc + e.totalTime, 0), 0),
    }
    return {
      axis: cloneConfigState(axis), pool, damageRows, ember, rawDamage, totalDamage,
      declaredDuration,
      actualDuration: actualTraceSeconds(pool),
      executedActions,
      windowCount: Math.max(1, ...executedActions.map(a => a.window)),
      resources,
      battle: battleMetricsOf(pool),
      cinemaBySlot,
    }
  }, input.source)
}

/**
 * 等资源软约束：**软** = 不强行对齐，只判「这次对比是否在资源上可比」。
 *
 * 容差口径：能量/闪能 0.5 点（一次施放的舍入噪声）；喧响 1 点；
 * 连携是**损益项本身**，不做平衡要求（少一次连携正是要比较的收益/代价）。
 */
export function checkResourceBalance(
  diff: AxisSequenceResourceMetrics,
  time: AxisSequenceTimeBalance,
  /** 序列显示名（多轴对比时 `after` 不再是「B」，默认沿用 A/B 文案） */
  labelOf: { before?: string; after?: string } = {},
): AxisSequenceResourceCheck {
  const issues: string[] = []
  if (Math.abs(diff.energySpent) > 0.5) issues.push(`能量/闪能消耗差 ${diff.energySpent.toFixed(1)} 点（超过 ±0.5）`)
  if (time.fillerSide && time.fillerSeconds > 1e-9) {
    const who = time.fillerSide === 'after' ? (labelOf.after ?? 'B') : (labelOf.before ?? 'A')
    issues.push(`动作净耗时不等：${who} 短 ${time.fillerSeconds.toFixed(2)}s，已用平A补时`)
  }
  return { balanced: issues.length === 0, issues }
}

/** 序列显示名（A/B/C…；26 条以上用序号，页头与结果表共用这一份） */
export function axisSequenceLabel(index: number): string {
  return index >= 0 && index < 26 ? String.fromCharCode(65 + index) : `#${index + 1}`
}

function metricsDiff(after: AxisSequenceResourceMetrics, before: AxisSequenceResourceMetrics): AxisSequenceResourceMetrics {
  return {
    energyAvailable: after.energyAvailable - before.energyAvailable,
    energySpent: after.energySpent - before.energySpent,
    decibelAvailable: after.decibelAvailable - before.decibelAvailable,
    chainCount: after.chainCount - before.chainCount,
    basicSeconds: after.basicSeconds - before.basicSeconds,
  }
}

/**
 * 求值 **N 条动作序列**并给出逐条读数与逐对损益。
 *
 * - `axes` 缺省 = `[beforeAxis, afterAxis]` ⇒ 两条序列的老调用点逐字不变（逐位同旧结果）。
 * - 每条序列各自 `withAnalysisScenario` 深拷贝求值 ⇒ **互不污染**，也不改 UI 现场。
 * - 等时间口径：基准序列 = 下标 0；其余每条各自与基准比净耗时，**只有动作更少的那条补平A**，
 *   补时归它名下（多轴对比时用户要问的是「这条比基准少打多久、补了多少伤害」）。
 */
export async function compareAxisSequences(input: AxisSequenceCompareInput): Promise<AxisSequenceComparison> {
  const axes = input.axes && input.axes.length > 0 ? input.axes : [input.beforeAxis, input.afterAxis]
  const sides: AxisSequenceSideResult[] = []
  for (let i = 0; i < axes.length; i++) {
    sides.push(await evaluateSide(input, {
      ...cloneConfigState(axes[i]!),
      name: `${axisSequenceLabel(i)} 方案`,
      kind: 'fallback', count: undefined, timingMode: 'geometric', disableBasicFiller: true,
    }))
  }
  const base = sides[0]!
  const timeBalances = sides.map(s => balanceAxisSequenceTime(base.axis.actions, s.axis.actions, input.durationOf))
  // 平A每秒伤害取本队实际平A行（含加成），不另造公式；多序列时取全部序列的并集
  const basicRows = sides.flatMap(s => s.damageRows).filter(r => r.moveId === 'basic_attack')
  const basicSeconds = sides
    .flatMap(s => s.pool.resourceResult.characters)
    .flatMap(c => c.executions.filter(e => e.moveId === 'basic_attack').map(e => e.totalTime))
    .reduce((a, b) => a + b, 0)
  const fillerDamagePerSecond = basicSeconds > 0
    ? basicRows.reduce((sum, r) => sum + r.totalDamage, 0) / basicSeconds
    : 0
  /**
   * 每条序列的补时秒数（正 = 这条要补）：只有**比基准短**的序列补时——
   * 两条都补等于没补，且基准本来就该是「不补的那一侧」。
   */
  const fillerSecondsOf = sides.map((_, i) => {
    const tb = timeBalances[i]!
    return tb.fillerSide === 'after' ? tb.fillerSeconds : 0
  })
  const delta = buildAxisSequenceDeltaN({
    sides: sides.map((s, i) => ({
      rows: s.damageRows,
      ember: s.ember,
      fillerSeconds: fillerSecondsOf[i]!,
    })),
    baselineIndex: 0,
    fillerDamagePerSecond,
  })
  // 逐条总伤 = 损益表该列的合计（**同一份桶化结果**，不另算一遍 ⇒ Σ行 ≡ 该列总伤）
  const sideTotals = sides.map((_, i) => delta.rows.reduce((sum, r) => sum + (r.values[i] ?? 0), 0))
  const attribution: AxisSequenceAttributionRow[] = sides.map((_, i) => ({
    baselineIndex: 0,
    index: i,
    netDamage: i === 0 ? 0 : (sideTotals[i] ?? 0) - (sideTotals[0] ?? 0),
  }))
  const resourceDifferences = sides.map(s => metricsDiff(s.resources, base.resources))
  const last = sides.length - 1
  const resourceDifference = resourceDifferences[last]!
  const timeBalance = timeBalances[last]!
  const resourceCheck = checkResourceBalance(resourceDifference, timeBalance, {
    before: axisSequenceLabel(0),
    after: axisSequenceLabel(last),
  })
  const warnings: string[] = []
  for (let i = 1; i < sides.length; i++) {
    const who = axisSequenceLabel(i)
    const diff = resourceDifferences[i]!
    if (Math.abs(diff.energySpent) > 0.05) warnings.push(`${who} 相对 ${axisSequenceLabel(0)}：能量/闪能消耗差 ${diff.energySpent.toFixed(1)} 点`)
    if (Math.abs(diff.decibelAvailable) > 1) warnings.push(`${who} 相对 ${axisSequenceLabel(0)}：可用喧响差 ${diff.decibelAvailable.toFixed(0)} 点`)
    const tb = timeBalances[i]!
    if (tb.fillerSide) warnings.push(`等时间：${who} 动作比 ${axisSequenceLabel(0)} 少 ${tb.fillerSeconds.toFixed(2)}s，已按平A补时计入「平A补时」一行`)
  }
  return {
    sides,
    before: base,
    after: sides[last]!,
    delta,
    attribution,
    timeBalances,
    timeBalance,
    resourceDifference,
    resourceDifferences,
    resourceCheck,
    warnings,
  }
}
