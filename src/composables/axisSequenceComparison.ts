import type { EvalConfig } from '@/stores/config'
import type { StunAxis, StunAxisAction } from '@/types/resource'
import type { AxisSequenceEmberAnalysis } from '@/mechanics/types'
import type { DamagePoolRow } from '@/composables/resourceCalc/helpers'
import type { ResourcePoolSnapshot } from '@/composables/resourcePoolView'
import { getAgentMechanic } from '@/mechanics'
import { chainMoveKind } from '@/data/chainMoveKind'
import { useCatalogStore } from '@/stores/catalog'
import { cloneConfigState, withAnalysisScenario } from '@/composables/analysisScenario'
import { resourcePoolSnapshotFromCalc } from '@/composables/resourcePoolView'
import { shortMoveLabel } from '@/utils/moveShortLabel'

export type AxisSequenceSideKey = 'before' | 'after'

/** 操作板上的可编辑条目（比较前只是本地草稿，不进任何 store）。 */
export interface AxisSequenceDraft {
  slot: number
  moveId: string
  count: number
  startTime: number
  duration?: number
  label?: string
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

export interface AxisSequenceDeltaRow {
  key: string
  name: string
  before: number
  after: number
  damage: number
  kind: 'move' | 'ember' | 'filler' | 'other'
}

export interface AxisSequenceDelta {
  rows: AxisSequenceDeltaRow[]
  netDamage: number
  beforeDamage: number
  afterDamage: number
  emberCorrection: number
}

interface EmberLike extends AxisSequenceEmberAnalysis {
  slot?: number
  agentId?: string
}

/**
 * 逐项损益。总伤口径 = 直伤池原始和 + 烬痕源招修正 + 平A补时差额，
 * 且**每一项都必须能在 rows 里找到对应行**，保证 Σrows === netDamage（拒绝不可解释的残差）。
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
  const beforeEmber = input.beforeEmber ?? []
  const afterEmber = input.afterEmber ?? []
  const correctionOf = (xs: readonly EmberLike[]) =>
    xs.reduce((sum, x) => sum + x.correctedTotalDamage - x.engineTotalDamage, 0)
  const rawBefore = input.beforeRows.reduce((sum, r) => sum + r.totalDamage, 0)
  const rawAfter = input.afterRows.reduce((sum, r) => sum + r.totalDamage, 0)
  const beforeDamage = rawBefore + correctionOf(beforeEmber)
  const afterDamage = rawAfter + correctionOf(afterEmber)

  const map = new Map<string, AxisSequenceDeltaRow>()
  const bucket = (key: string, name: string, kind: AxisSequenceDeltaRow['kind']) => {
    let row = map.get(key)
    if (!row) {
      row = { key, name, before: 0, after: 0, damage: 0, kind }
      map.set(key, row)
    }
    return row
  }
  const collect = (rows: readonly DamagePoolRow[], side: 'before' | 'after') => {
    for (const r of rows) {
      const isDirect = r.type === '直伤' && r.moveId
      const name = isDirect ? shortMoveLabel(r.name, r.moveId ?? '') : `${r.type}·${r.name}`
      const key = isDirect ? `move:${r.slot}:${r.moveId}` : `other:${r.slot}:${r.type}:${r.name}`
      bucket(key, name, isDirect ? 'move' : 'other')[side] += r.totalDamage
    }
  }
  collect(input.beforeRows, 'before')
  collect(input.afterRows, 'after')

  // 结算行先剥离旧积蓄伤害，再把修正后的积蓄单列 —— 两者不可同时留在直伤桶。
  for (const [side, analyses] of [['before', beforeEmber], ['after', afterEmber]] as const) {
    for (const e of analyses) {
      const slot = e.slot ?? 0
      for (const [key, row] of map) {
        if (key === `move:${slot}:${e.settlementMoveId}`) row[side] -= e.engineTotalDamage
      }
      bucket('ember', '烬痕（按源招实际伤害重算）', 'ember')[side] += e.correctedTotalDamage
    }
  }

  const fillerSeconds = input.fillerSeconds ?? 0
  const perSec = input.fillerDamagePerSecond ?? 0
  if (Math.abs(fillerSeconds) > 1e-9 && perSec > 0) {
    const row = bucket('filler', '平A补时（等时间）', 'filler')
    if (fillerSeconds > 0) row.after += fillerSeconds * perSec
    else row.before += -fillerSeconds * perSec
  }

  const rows = [...map.values()]
    .filter(r => Math.abs(r.before) > 1e-6 || Math.abs(r.after) > 1e-6)
    .map(r => ({ ...r, damage: r.after - r.before }))
    .sort((a, b) => a.damage - b.damage || a.key.localeCompare(b.key))
  return {
    rows,
    beforeDamage: beforeDamage + (fillerSeconds < 0 ? -fillerSeconds * perSec : 0),
    afterDamage: afterDamage + (fillerSeconds > 0 ? fillerSeconds * perSec : 0),
    netDamage: (afterDamage + (fillerSeconds > 0 ? fillerSeconds * perSec : 0))
      - (beforeDamage + (fillerSeconds < 0 ? -fillerSeconds * perSec : 0)),
    emberCorrection: correctionOf(afterEmber) - correctionOf(beforeEmber),
  }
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
}

export interface AxisSequenceCompareOptions {
  stunVuln?: number
  cinemaBySlot?: Readonly<Record<number, number>>
  teamPreset?: [string, string, string]
}

export interface AxisSequenceCompareInput extends AxisSequenceCompareOptions {
  source: EvalConfig
  beforeAxis: StunAxis
  afterAxis: StunAxis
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
  before: AxisSequenceSideResult
  after: AxisSequenceSideResult
  delta: AxisSequenceDelta
  timeBalance: AxisSequenceTimeBalance
  resourceDifference: AxisSequenceResourceMetrics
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

async function evaluateSide(
  input: AxisSequenceCompareInput,
  axis: StunAxis,
): Promise<AxisSequenceSideResult> {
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
    const pool = resourcePoolSnapshotFromCalc(s.calc, s.config)
    if (!pool) throw new Error('当前队伍没有可用的资源计算结果（检查队伍是否满三人、配装是否已应用）')
    const damageRows = cloneConfigState(pool.damagePoolRows)
    const executedActions = (pool.axisStack?.windowTrace ?? []).flatMap((w, i) => w.actions.map(a => ({
      moveId: a.moveId, slot: a.slot, startTime: a.startTime, actionTime: a.actionTime,
      inAxisCount: a.inAxisCount, window: i + 1,
    })))
    const ember: AxisSequenceEmberAtSlot[] = []
    for (const char of pool.resourceResult.characters) {
      const hook = getAgentMechanic(char.agentId)?.axisSequenceEmber
      if (!hook) continue
      // ⚠ 同一 moveId 可能有多行（轴内/轴外各一行）：必须按 moveId 求和，
      // 只取第一行会让「结算行携带的积蓄伤害」被系统性低估。
      const directDamageByMoveId: Record<string, number> = {}
      for (const row of damageRows) {
        if (row.slot !== char.slot || row.type !== '直伤' || !row.moveId) continue
        directDamageByMoveId[row.moveId] = (directDamageByMoveId[row.moveId] ?? 0) + row.totalDamage
      }
      const cinemaLevel = s.config.team.find(c => c.slot === char.slot)?.cinemaLevel ?? 0
      // 轴内执行量（引擎 expandExecutedToCounts 口径）：源招基数按它缩放，整场次数不能直接当本窗次数
      const inUnitsByMove: Record<string, number> = {}
      for (const a of executedActions) {
        if (a.slot !== char.slot) continue
        const key = a.moveId === 'basic_attack' ? 'basic' : a.moveId
        inUnitsByMove[key] = (inUnitsByMove[key] ?? 0) + a.inAxisCount
      }
      const analysis = hook({
        cinemaLevel,
        executions: char.executions,
        directDamageByMoveId,
        axisInUnits: moveId => inUnitsByMove[moveId === 'basic_attack' ? 'basic' : moveId] ?? 0,
      })
      if (analysis) ember.push({ ...analysis, slot: char.slot, agentId: char.agentId })
    }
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
): AxisSequenceResourceCheck {
  const issues: string[] = []
  if (Math.abs(diff.energySpent) > 0.5) issues.push(`能量/闪能消耗差 ${diff.energySpent.toFixed(1)} 点（超过 ±0.5）`)
  if (time.fillerSide && time.fillerSeconds > 1e-9) {
    issues.push(`动作净耗时不等：${time.fillerSide === 'after' ? 'B' : 'A'} 短 ${time.fillerSeconds.toFixed(2)}s，已用平A补时`)
  }
  return { balanced: issues.length === 0, issues }
}

export async function compareAxisSequences(input: AxisSequenceCompareInput): Promise<AxisSequenceComparison> {
  const before = await evaluateSide(input, { ...cloneConfigState(input.beforeAxis), name: 'A 方案', kind: 'fallback', count: undefined, timingMode: 'geometric', disableBasicFiller: true })
  const after = await evaluateSide(input, { ...cloneConfigState(input.afterAxis), name: 'B 方案', kind: 'fallback', count: undefined, timingMode: 'geometric', disableBasicFiller: true })
  const timeBalance = balanceAxisSequenceTime(before.axis.actions, after.axis.actions, input.durationOf)
  // 平A每秒伤害取本队实际平A行（含加成），不另造公式
  const basicRows = [...before.damageRows, ...after.damageRows].filter(r => r.moveId === 'basic_attack')
  const basicSeconds = [...before.pool.resourceResult.characters, ...after.pool.resourceResult.characters]
    .flatMap(c => c.executions.filter(e => e.moveId === 'basic_attack').map(e => e.totalTime))
    .reduce((a, b) => a + b, 0)
  const fillerDamagePerSecond = basicSeconds > 0
    ? basicRows.reduce((sum, r) => sum + r.totalDamage, 0) / basicSeconds
    : 0
  const signedFiller = timeBalance.fillerSide === 'after' ? timeBalance.fillerSeconds
    : timeBalance.fillerSide === 'before' ? -timeBalance.fillerSeconds : 0
  const delta = buildAxisSequenceDelta({
    beforeRows: before.damageRows,
    afterRows: after.damageRows,
    beforeEmber: before.ember,
    afterEmber: after.ember,
    fillerSeconds: signedFiller,
    fillerDamagePerSecond,
  })
  const resourceDifference: AxisSequenceResourceMetrics = {
    energyAvailable: after.resources.energyAvailable - before.resources.energyAvailable,
    energySpent: after.resources.energySpent - before.resources.energySpent,
    decibelAvailable: after.resources.decibelAvailable - before.resources.decibelAvailable,
    chainCount: after.resources.chainCount - before.resources.chainCount,
    basicSeconds: after.resources.basicSeconds - before.resources.basicSeconds,
  }
  const resourceCheck = checkResourceBalance(resourceDifference, timeBalance)
  const warnings: string[] = []
  if (Math.abs(resourceDifference.energySpent) > 0.05) warnings.push(`能量/闪能消耗差 ${resourceDifference.energySpent.toFixed(1)} 点`)
  if (Math.abs(resourceDifference.decibelAvailable) > 1) warnings.push(`可用喧响差 ${resourceDifference.decibelAvailable.toFixed(0)} 点`)
  if (timeBalance.fillerSide) warnings.push(`等时间：${timeBalance.fillerSide === 'after' ? 'B' : 'A'} 方案动作少 ${timeBalance.fillerSeconds.toFixed(2)}s，已按平A补时计入「平A补时」一行`)
  return {
    before,
    after,
    delta,
    timeBalance,
    resourceDifference,
    resourceCheck,
    warnings,
  }
}
