/**
 * 人工板两因素同帧分解：属性字段 vs 其他现场。
 * 四格只复用 cinemaUpliftBreakdown 的面板冻结/伤害池重建，不另写伤害公式。
 */
import { nextTick } from 'vue'
import { withAnalysisScenario, type AnalysisScenario } from '@/composables/analysisScenario'
import { prepareWorkbenchScenario, type EvaluateWorkbenchPointInput } from '@/composables/pointRecompute'
import {
  bindPoolStore,
  diffPanels,
  freezeExecStats,
  rebuildDamagePool,
  snapshotPanels,
} from '@/composables/cinemaUpliftBreakdown'
import { readCinemaScene } from '@/composables/cinemaUplift'
import type { DamagePoolContext } from '@/composables/resourceCalc/damagePool'
import type { DamagePoolRow } from '@/composables/resourceCalc/helpers'
import type { PanelValues } from '@/types/catalog'
import { getPanelStat, setPanelStat } from '@/utils/panelStat'
import { metricDef } from '@/composables/freeCompare/metrics'
import { useCatalogStore } from '@/stores/catalog'

export const TWO_FACTOR_DAMAGE_METRICS = new Set([
  'teamTotalDamage', 'dmgBySlot', 'dmgBossHpRatio', 'dmgPerSecond', 'dmgAnomaly', 'dmgGift',
])

export interface TwoFactorDamageCell { rows: readonly DamagePoolRow[] }
export interface TwoFactorDamageCells { d00: TwoFactorDamageCell; d01: TwoFactorDamageCell; d10: TwoFactorDamageCell; d11: TwoFactorDamageCell }

export interface TwoFactorSplitRow {
  label: string
  a0: number | null
  o0: number | null
  interaction: number | null
  phiA: number | null
  phiO: number | null
  a0Pct: number | null
  o0Pct: number | null
  interactionPct: number | null
}

export interface TwoFactorDamageSplit {
  requestedMetricId: string
  metricId: string
  eligible: boolean
  reason: string | null
  d00: number | null
  d01: number | null
  d10: number | null
  d11: number | null
  totalDelta: number | null
  totalDeltaPct: number | null
  closureResidual: number | null
  rows: TwoFactorSplitRow[]
}

export interface TwoFactorFrame {
  ctx: DamagePoolContext
  panels: PanelValues[]
  rows: readonly DamagePoolRow[]
  hp: number
  effectiveTime: number
  lockKey: string
  reading: ReturnType<typeof readCinemaScene>
  withPanels: (ctx: DamagePoolContext, panels: PanelValues[]) => DamagePoolContext
}

function pool(rows: readonly DamagePoolRow[]): TwoFactorDamageCell { return { rows } }

/** D01=afterCtx+旧panels；D10=beforeCtx+仅after attrFields。 */
export function buildTwoFactorDamageCells(before: TwoFactorFrame, after: TwoFactorFrame): TwoFactorDamageCells {
  const beforeSnapshot = snapshotPanels(before.panels)
  const afterSnapshot = snapshotPanels(after.panels)
  const afterWithOldPanels = after.ctx.damagePanels.map(panel => {
    const slot = panel.slot
    if (typeof slot !== 'number' || slot < 0) return panel
    const target = beforeSnapshot.get(slot) ?? panel
    return freezeExecStats(target, afterSnapshot.get(slot) ?? panel)
  })
  const d01Ctx = after.withPanels(after.ctx, afterWithOldPanels)

  const attrChanges = diffPanels(beforeSnapshot, afterSnapshot).attrFields
  const beforeWithAfterAttrs = before.ctx.damagePanels.map(panel => {
    const slot = panel.slot
    if (typeof slot !== 'number' || slot < 0) return panel
    const afterPanel = afterSnapshot.get(slot)
    if (!afterPanel) return panel
    const next = { ...panel }
    for (const change of attrChanges) {
      const value = getPanelStat(afterPanel, change.stat)
      if (value !== undefined) setPanelStat(next, change.stat, value)
    }
    return next
  })
  const d10Ctx = before.withPanels(before.ctx, beforeWithAfterAttrs)
  return {
    d00: pool(before.rows),
    d01: pool(rebuildDamagePool(d01Ctx, (_slot, panel) => panel).rows),
    d10: pool(rebuildDamagePool(d10Ctx, (_slot, panel) => panel).rows),
    d11: pool(after.rows),
  }
}

function rowAllowed(row: DamagePoolRow, metricId: string): boolean {
  if (metricId === 'dmgAnomaly') return row.type !== '直伤'
  if (metricId === 'dmgGift') return row.sourceTag === 'gift' || row.sourceTag === 'stun'
  return true
}

function cellValue(cell: TwoFactorDamageCell, metricId: string, slots: readonly number[] | undefined): number {
  let total = 0
  for (const row of cell.rows) {
    if (slots && slots.length > 0 && !slots.includes(row.slot)) continue
    if (rowAllowed(row, metricId)) total += row.totalDamage
  }
  return total
}

function nullableRow(label: string): TwoFactorSplitRow {
  return { label, a0: null, o0: null, interaction: null, phiA: null, phiO: null, a0Pct: null, o0Pct: null, interactionPct: null }
}

export interface ComputeTwoFactorInput {
  requestedMetricId: string
  metricId?: string
  cells: TwoFactorDamageCells
  hpBefore: number
  hpAfter: number
  timeBefore: number
  timeAfter: number
  sameFrame: boolean
  slots?: readonly number[]
  fallbackReason?: string
}

export function computeTwoFactorDamageSplit(input: ComputeTwoFactorInput): TwoFactorDamageSplit {
  const metricId = input.metricId ?? input.requestedMetricId
  const label = metricDef(metricId)?.label ?? metricId
  const base = {
    requestedMetricId: input.requestedMetricId,
    metricId,
    d00: null, d01: null, d10: null, d11: null,
    totalDelta: null, totalDeltaPct: null, closureResidual: null,
    rows: [nullableRow(label)],
  } satisfies Omit<TwoFactorDamageSplit, 'eligible' | 'reason'>
  if (!TWO_FACTOR_DAMAGE_METRICS.has(metricId)) return { ...base, eligible: false, reason: '该指标不是可分解的伤害读数，固定 N/A' }
  if (!input.sameFrame) {
    const scale = metricId === 'dmgBossHpRatio'
      ? (input.hpBefore > 0 && input.hpBefore === input.hpAfter ? 1 / input.hpBefore : Number.NaN)
      : metricId === 'dmgPerSecond'
        ? (input.timeBefore > 0 && input.timeBefore === input.timeAfter ? 1 / input.timeBefore : Number.NaN)
        : 1
    const d00 = cellValue(input.cells.d00, metricId, input.slots) * scale
    const d11 = cellValue(input.cells.d11, metricId, input.slots) * scale
    const totalDelta = d11 - d00
    return {
      ...base,
      eligible: false,
      reason: '新旧场景不是同一 K/δ 锁定口径，只展总差',
      ...(Number.isFinite(totalDelta) ? { totalDelta } : {}),
      totalDeltaPct: d00 !== 0 && Number.isFinite(d00) && Number.isFinite(totalDelta) ? totalDelta / Math.abs(d00) * 100 : null,
    }
  }
  if (metricId === 'dmgBossHpRatio' && input.hpBefore !== input.hpAfter) return { ...base, eligible: false, reason: '新旧 HP 不同，HP% 改展总伤分解' }
  if (metricId === 'dmgPerSecond' && input.timeBefore !== input.timeAfter) return { ...base, eligible: false, reason: '新旧有效时长不同，DPS 改展总伤分解' }
  const scale = metricId === 'dmgBossHpRatio'
    ? (input.hpBefore > 0 ? 1 / input.hpBefore : Number.NaN)
    : metricId === 'dmgPerSecond'
      ? (input.timeBefore > 0 ? 1 / input.timeBefore : Number.NaN)
      : 1
  const raw = {
    d00: cellValue(input.cells.d00, metricId, input.slots),
    d01: cellValue(input.cells.d01, metricId, input.slots),
    d10: cellValue(input.cells.d10, metricId, input.slots),
    d11: cellValue(input.cells.d11, metricId, input.slots),
  }
  const d00 = raw.d00 * scale
  const d01 = raw.d01 * scale
  const d10 = raw.d10 * scale
  const d11 = raw.d11 * scale
  if (![d00, d01, d10, d11].every(Number.isFinite)) return { ...base, eligible: false, reason: '四格存在非有限读数，贡献 N/A' }
  const a0 = d10 - d00
  const o0 = d01 - d00
  const interaction = d11 - d10 - d01 + d00
  const phiA = ((d10 - d00) + (d11 - d01)) / 2
  const phiO = ((d01 - d00) + (d11 - d10)) / 2
  const totalDelta = d11 - d00
  const denominator = Math.abs(d00)
  const pct = (value: number): number | null => denominator > 0 && Number.isFinite(denominator) ? value / denominator * 100 : null
  return {
    ...base,
    eligible: true,
    reason: input.fallbackReason ?? null,
    d00, d01, d10, d11, totalDelta,
    totalDeltaPct: pct(totalDelta),
    closureResidual: totalDelta - a0 - o0 - interaction,
    rows: [{ label, a0, o0, interaction, phiA, phiO, a0Pct: pct(a0), o0Pct: pct(o0), interactionPct: pct(interaction) }],
  }
}

async function captureFrame(
  scenario: AnalysisScenario,
  input: Omit<EvaluateWorkbenchPointInput, 'analysis'>,
): Promise<TwoFactorFrame> {
  const { config, calc } = await prepareWorkbenchScenario(scenario, input)
  await nextTick()
  const ctx = bindPoolStore(
    calc.damagePoolContext.value,
    Object.fromEntries(config.team.map((member, slot) => [slot, member.cinemaLevel])),
  )
  return {
    ctx,
    panels: [...ctx.damagePanels],
    rows: [...calc.damagePoolRows.value],
    hp: Number(config.enemy.hp),
    effectiveTime: Number(calc.resourceResult.value?.totalTime ?? config.enemy.battleTime),
    lockKey: JSON.stringify([config.enemy.stunCountLock ?? null, config.enemy.stunClipLock ?? null]),
    reading: readCinemaScene(calc),
    withPanels: (source, panels) => calc.damagePoolContextWithPanels(panels, source),
  }
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value as Record<string, unknown>).sort().map(key => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(',')}}`
  return JSON.stringify(value) ?? 'null'
}

export interface RunTwoFactorInput {
  before: Omit<EvaluateWorkbenchPointInput, 'analysis'>
  after: Omit<EvaluateWorkbenchPointInput, 'analysis'>
  metricId: string
  slots?: readonly number[]
}

const splitCache = new Map<string, TwoFactorDamageSplit>()
export function clearWorkbenchTwoFactorCache(): void { splitCache.clear() }

/** 点对选择后懒算；ordered pair + metric + slots + catalog/protocol 同键复用。 */
export async function runWorkbenchTwoFactorSplit(input: RunTwoFactorInput): Promise<TwoFactorDamageSplit> {
  const catalogGeneratedAt = useCatalogStore().bossPresetFile?.generatedAt || 'catalog.json'
  const key = stable({ ...input, catalogGeneratedAt, protocolVersion: 'manual-board-two-factor/v1' })
  const cached = splitCache.get(key)
  if (cached) {
    splitCache.delete(key)
    splitCache.set(key, cached)
    return cached
  }
  let result: TwoFactorDamageSplit
  if (!TWO_FACTOR_DAMAGE_METRICS.has(input.metricId)) {
    result = computeTwoFactorDamageSplit({
      requestedMetricId: input.metricId,
      cells: { d00: pool([]), d01: pool([]), d10: pool([]), d11: pool([]) },
      hpBefore: 0, hpAfter: 0, timeBefore: 0, timeAfter: 0, sameFrame: true,
    })
  } else {
    result = await withAnalysisScenario(async beforeScenario => {
      const before = await captureFrame(beforeScenario, input.before)
      return withAnalysisScenario(async afterScenario => {
        const after = await captureFrame(afterScenario, input.after)
        let metricId = input.metricId
        let fallbackReason: string | undefined
        if (metricId === 'dmgBossHpRatio' && before.hp !== after.hp) {
          metricId = 'teamTotalDamage'
          fallbackReason = '新旧 HP 不同，已自动改展总伤分解'
        } else if (metricId === 'dmgPerSecond' && before.effectiveTime !== after.effectiveTime) {
          metricId = 'teamTotalDamage'
          fallbackReason = '新旧有效时长不同，已自动改展总伤分解'
        }
        return computeTwoFactorDamageSplit({
          requestedMetricId: input.metricId,
          metricId,
          cells: buildTwoFactorDamageCells(before, after),
          hpBefore: before.hp, hpAfter: after.hp,
          timeBefore: before.effectiveTime, timeAfter: after.effectiveTime,
          sameFrame: before.lockKey === after.lockKey,
          ...(input.slots ? { slots: input.slots } : {}),
          ...(fallbackReason ? { fallbackReason } : {}),
        })
      })
    })
  }
  splitCache.set(key, result)
  while (splitCache.size > 128) {
    const oldest = splitCache.keys().next().value
    if (typeof oldest === 'string') splitCache.delete(oldest)
  }
  return result
}
