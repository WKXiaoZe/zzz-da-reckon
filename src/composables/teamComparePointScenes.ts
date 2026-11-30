/**
 * 队伍对比的点身份与四档交互现场。
 *
 * 原图点与局部编辑点是两份数据：这里只从来源点的 PointScene 派生新现场，绝不改原图点。
 * 四档求值是显式命令（页面按钮 / 测试调用），不得放进 computed 或点选处理器里隐式跑。
 */
import { captureState, restoreStateDelta, stateDeltaOf } from '@/composables/configDelta'
import { clearInteractions } from '@/composables/interactionControls'
import { liveInteractions } from '@/composables/liveInteractions'
import { applyComparisonInteractionLevel, applyPresetInteractions } from '@/composables/teamCompare'
import { INTERACTION_MODE_SETTING } from '@/data/interactionOptimization'
import type { AnalysisContext } from '@/composables/analysisScenario'
import type { PointScene } from '@/types/configDelta'
import type { TeamPreset } from '@/types/teamPreset'
import type { KnobPointName } from '@/composables/difficultyLadder'

export const INTERACTION_TIERS = ['manual', 'zero', 'optimal', 'max'] as const
export type InteractionTier = typeof INTERACTION_TIERS[number]
export type TeamCompareChartKind = 'scatter' | 'curve' | 'sweep'

export const INTERACTION_TIER_LABELS: Record<InteractionTier, string> = {
  manual: 'manual · 手填',
  zero: 'zero · 0 交互',
  optimal: 'optimal · 最优',
  max: 'max · 最高',
}

export type TeamComparePointIdentity =
  | { kind: 'scatter'; runId: string; presetId: string; goldCount: number }
  | { kind: 'curve'; runId: string; laneKey: string; point: KnobPointName; cost: number }
  | { kind: 'sweep'; runId: string; key: string }

function part(value: string | number): string {
  return encodeURIComponent(String(value))
}

/** 图型、运行、队伍/曲线档与交互档共同构成主键；切任何一项都不会继承旧覆盖。 */
export function teamComparePointId(identity: TeamComparePointIdentity, tier: InteractionTier): string {
  const base = identity.kind === 'scatter'
    ? `scatter:${part(identity.runId)}:${part(identity.presetId)}:${identity.goldCount}`
    : identity.kind === 'curve'
      ? `curve:${part(identity.runId)}:${part(identity.laneKey)}:${identity.point}:${identity.cost.toFixed(9)}`
      : `sweep:${part(identity.runId)}:${part(identity.key)}`
  return `teamCompare:${base}:${tier}`
}

export function chartKindOf(pick: { kind: string } | null | undefined): TeamCompareChartKind | null {
  return pick?.kind === 'scatter' || pick?.kind === 'curve' || pick?.kind === 'sweep' ? pick.kind : null
}

export function scatterSelectedOf<T>(pick: { kind: string; source: unknown } | null | undefined): T | null {
  return pick?.kind === 'scatter' ? pick.source as T : null
}

export function curveSelectedOf<T>(pick: { kind: string; source: unknown } | null | undefined): T | null {
  return pick?.kind === 'curve' ? pick.source as T : null
}

export interface InteractionTierRow {
  tier: InteractionTier
  label: string
  pointId: string
  /** 该档未叠局部覆盖的原读数。 */
  damage: number
  dps: number
  battleTime: number
  deltaDamage: number
  deltaPct: number | null
  actualInteractions: number
  /** 与本行 damage 同刻采集；重放必须复现本行而不是当前 UI 配置。 */
  scene: PointScene
  warning: string
}

export interface InteractionTierComputationInput {
  sourceScene: PointScene
  preset: TeamPreset
  identity: TeamComparePointIdentity
}

/** 每档都从同一来源现场重新开始，先恢复手填交互，再应用本档策略，避免档间残留。 */
export function computeInteractionTierRows(
  scenario: AnalysisContext,
  input: InteractionTierComputationInput,
): InteractionTierRow[] {
  const { config, calc } = scenario
  const rows: InteractionTierRow[] = []
  for (const tier of INTERACTION_TIERS) {
    restoreStateDelta(config, input.sourceScene.base, input.sourceScene.delta)
    config.setTimeWeightStrategy('static')
    config.setMechanicSetting(INTERACTION_MODE_SETTING, 0)
    clearInteractions({ config, calc })
    applyPresetInteractions(config, input.preset.interactions)
    applyComparisonInteractionLevel({ configStore: config, calc }, tier)
    const damage = calc.teamTotalDamage.value
    const resource = calc.resourceResult.value
    const actualInteractions = liveInteractions(config, input.preset, resource)
      .reduce((sum, item) => sum + item.count, 0)
    const battleTime = config.enemy.battleTime
    rows.push({
      tier,
      label: INTERACTION_TIER_LABELS[tier],
      pointId: teamComparePointId(input.identity, tier),
      damage,
      dps: battleTime > 0 ? damage / battleTime : 0,
      battleTime,
      deltaDamage: 0,
      deltaPct: null,
      actualInteractions,
      scene: {
        base: input.sourceScene.base,
        delta: stateDeltaOf(input.sourceScene.base, captureState(config)),
      },
      warning: tier === 'manual' ? '' : '交互策略与 manual 不同；差值是策略对照，不代表同等操作量。',
    })
  }
  const manual = rows[0]!
  for (const row of rows) {
    row.deltaDamage = row.damage - manual.damage
    row.deltaPct = manual.damage !== 0 ? row.deltaDamage / manual.damage : null
  }
  return rows
}

/** 测试与 UI 调试共用：只重放某一行自己的现场，不读 UI store。 */
export function replayInteractionTierDamage(scenario: AnalysisContext, row: InteractionTierRow): number {
  restoreStateDelta(scenario.config, row.scene.base, row.scene.delta)
  return scenario.calc.teamTotalDamage.value
}
