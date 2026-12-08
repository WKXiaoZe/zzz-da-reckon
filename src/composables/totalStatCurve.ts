/**
 * 总词条累计收益曲线：在固定反事实路径上，用真实引擎逐来源采样。
 *
 * 权威副词条采样仍是 sampleSubstatCurves。本模块不复制伤害或面板公式：
 * 每个目标词条先取原采样的 origin 现场（其他词条留在 allocation、目标=0），
 * 在子 AnalysisScenario 中反向逐项 ablate，再反转快照得到固定来源顺序。
 * 因而目标副词条永远最后加入，末段起点严格等于原 originDamage。
 *
 * x = 来源前后真实面板原始属性差 / sRankSubStatBaseStep；Atk/Hp/Def 的 pct/flat
 * 读两相位 accumulator，不拿合成后的 atk/hp/def 差冒充词条输入。小数、0 与负宽度都保留。
 * Boss 段只中和额外易伤/克制/盾/无敌修正；敌人本体 HP/DEF/等级/抗性和战斗轴保留。
 * 裸装保留角色本体、自身技能/影画、队友本体与不可关闭机制，只清目标槽装备和可关闭外部来源。
 *
 * @fact ui:总词条累计收益曲线/固定反事实路径 口径: 来源顺序=音擎→主词条→驱动套装→其他副词条→可开关队友buff→全局/环境buff→Boss→目标副词条；目标段复用原SubstatCurvePoint，零点投影不改y/damage/axisJump | 据 总工设计契约@2026-12-07·复核@2026-12-08 | 验 src/composables/__tests__/totalStatCurve.test.ts | 锚 src/composables/totalStatCurve.ts#sampleTotalStatCurves | 信 高
 * ⟳复核: SOURCE_ORDER、反事实ablate顺序、目标段sourcePoint或projectSubstatPoints变化时，重跑真实引擎来源链与base/step零点投影，保持原点引用及axisJump不变 | 到期 2027-03-31
 */
import { createAnalysisScenario, type AnalysisContext } from '@/composables/analysisScenario'
import { isBatchAborted } from '@/composables/batchTask'
import {
  pointGain,
  sampleSubstatCurves,
  type SubstatCurveOptions,
  type SubstatCurvePoint,
  type SubstatCurveReading,
  type SubstatCurveResult,
  type SubstatCurveSeries,
} from '@/composables/substatCurve'
import { panelAt, type AnalysisDriveDiscConfig } from '@/core/panel'
import { useCatalogStore } from '@/stores/catalog'
import type { PanelValues } from '@/types/catalog'
import { getPanelStat } from '@/utils/panelStat'

export type TotalStatCurveSegmentKind =
  | 'wengine' | 'mainStats' | 'driveSets' | 'otherSubstats'
  | 'teammateBuffs' | 'globalBuffs' | 'boss' | 'substats'

export interface TotalStatCurvePoint {
  /** 总曲线绝对 x；末段减 substatOffset 即原副词条步数。 */
  x: number
  damage: number
  /** 累计总收益：(damage − naked) / naked，%。 */
  cumulativePct: number
  /** 本段/本步相比于全配基础：Δ / sampleSubstatCurves.baseDamage，%。 */
  gainPct: number
  /** 本段/本步相比于上一点：Δ / previousDamage，%。 */
  gainStepPct: number
  /** 仅目标副词条段：原采样点对象引用，供恒等式与轴态标记使用。 */
  sourcePoint?: SubstatCurvePoint
}

export interface TotalStatCurveSegment {
  /** 稳定来源 id；当前等于 kind，未来可细分为具体队友/buff/主词条而不破坏接口。 */
  id: string
  kind: TotalStatCurveSegmentKind
  label: string
  xStart: number
  xEnd: number
  equivalentSteps: number
  damageStart: number
  damageEnd: number
  cumulativeStartPct: number
  cumulativeEndPct: number
  gainPct: number
  gainStepPct: number
  /** 不含起点；普通来源一个终点，目标副词条段逐步携带原点引用。 */
  points: TotalStatCurvePoint[]
}

export interface TotalStatCurveSeries {
  stat: string
  /** 裸装保留项下的全队总伤。 */
  originDamage: number
  /** 目标副词条加入前的累计等效步数；投影只做 absoluteX − offset。 */
  substatOffset: number
  segments: TotalStatCurveSegment[]
  substat: SubstatCurveSeries
}

export interface TotalStatCurveResult {
  slot: number
  substat: SubstatCurveResult
  series: TotalStatCurveSeries[]
  /** 原副词条求值 + 来源反事实求值。 */
  evals: number
  complete: boolean
  reason: string
}

export type TotalStatCurveOptions = SubstatCurveOptions

const SOURCE_ORDER = [
  { id: 'wengine', label: '音擎' },
  { id: 'mainStats', label: '主词条（含固定1/2/3）' },
  { id: 'driveSets', label: '驱动套装' },
  { id: 'otherSubstats', label: '其他副词条' },
  { id: 'teammateBuffs', label: '可开关队友 Buff' },
  { id: 'globalBuffs', label: '全局 / 环境 Buff' },
  { id: 'boss', label: 'Boss 修正' },
] as const satisfies readonly { id: TotalStatCurveSegmentKind; label: string }[]

const ACCUM_INPUT = {
  hpPct: ['Hp', 'Pct'], hpFlat: ['Hp', 'Flat'],
  atkPct: ['Atk', 'Pct'], atkFlat: ['Atk', 'Flat'],
  defPct: ['Def', 'Pct'], defFlat: ['Def', 'Flat'],
} as const

/** 原始属性输入，而非合成后的最终属性。 */
function rawPanelStat(panel: PanelValues, stat: string): number {
  const accum = ACCUM_INPUT[stat as keyof typeof ACCUM_INPUT]
  if (accum) {
    const [base, kind] = accum
    return (getPanelStat(panel, `outOfCombat${base}${kind}`) ?? 0)
      + (getPanelStat(panel, `inCombat${base}${kind}`) ?? 0)
  }
  return getPanelStat(panel, stat) ?? 0
}

function pct(delta: number, denominator: number): number {
  return denominator > 0 ? (delta / denominator) * 100 : 0
}

interface SourceSnapshot {
  damage: number
  rawStat: number
}

interface BuildSeriesResult {
  series: TotalStatCurveSeries
  evals: number
}

function sourcePoint(
  x: number,
  damage: number,
  previousDamage: number,
  nakedDamage: number,
  baseDamage: number,
  original?: SubstatCurvePoint,
): TotalStatCurvePoint {
  return {
    x,
    damage,
    cumulativePct: pct(damage - nakedDamage, nakedDamage),
    gainPct: original?.gainPct ?? pct(damage - previousDamage, baseDamage),
    gainStepPct: original?.gainStepPct ?? pct(damage - previousDamage, previousDamage),
    ...(original ? { sourcePoint: original } : {}),
  }
}

function sourceSegment(
  spec: { id: TotalStatCurveSegmentKind; label: string },
  xStart: number,
  before: SourceSnapshot,
  after: SourceSnapshot,
  subStep: number,
  nakedDamage: number,
  baseDamage: number,
): TotalStatCurveSegment {
  const equivalentSteps = (after.rawStat - before.rawStat) / subStep
  const xEnd = xStart + equivalentSteps
  return {
    id: spec.id,
    kind: spec.id,
    label: spec.label,
    xStart,
    xEnd,
    equivalentSteps,
    damageStart: before.damage,
    damageEnd: after.damage,
    cumulativeStartPct: pct(before.damage - nakedDamage, nakedDamage),
    cumulativeEndPct: pct(after.damage - nakedDamage, nakedDamage),
    gainPct: pct(after.damage - before.damage, baseDamage),
    gainStepPct: pct(after.damage - before.damage, before.damage),
    points: [sourcePoint(xEnd, after.damage, before.damage, nakedDamage, baseDamage)],
  }
}

/** 单目标词条的独立反事实场景；所有变更局限在 child，finally 必定 dispose。 */
function buildTotalSeries(
  scenario: AnalysisContext,
  substat: SubstatCurveSeries,
  allocation: Record<string, number>,
  baseDamage: number,
  subStep: number,
  slot: number,
): BuildSeriesResult {
  if (!(subStep > 0)) throw new Error(`词条 ${substat.stat} 缺少有效 S 级副词条步长`)
  const child = createAnalysisScenario(scenario.config)
  let evals = 0
  try {
    const char = child.config.team[slot]
    if (!char) throw new Error('总曲线采样时目标槽位消失')
    char.driveDisc.subStatAllocation = { ...allocation, [substat.stat]: 0 }
    const panelStat = () => {
      const damage = child.calc.teamTotalDamage.value
      const panel = panelAt(child.calc.panels.value, slot)
      if (!panel) throw new Error('总曲线采样时目标槽位没有结算面板')
      evals++
      return { damage, rawStat: rawPanelStat(panel, substat.stat) }
    }

    // 最终前缀 → 反向逐项移除。每次 snapshot 都读同一 calc.teamTotalDamage 管线。
    const reverse: SourceSnapshot[] = [panelStat()]
    child.config.enemy.stunVuln = 1
    child.config.enemy.bossAnomalyCoeff = 1
    child.config.enemy.bossStunGift = 0
    child.config.enemy.shieldCount = 0
    child.config.enemy.energyShield = 0
    child.config.enemy.invincibleTime = 0
    child.config.enemy.weakness = []
    reverse.push(panelStat()) // 无 Boss 额外修正

    for (const buff of child.config.globalBuffs) buff.enabled = false
    reverse.push(panelStat()) // 再无全局/环境 Buff

    const disableOptionalTeammateBuffs = () => {
      for (const selection of Object.values(child.config.teammateBuffSelections)) selection.enabled = false
    }
    disableOptionalTeammateBuffs()
    reverse.push(panelStat()) // 再无可开关队友 Buff，队友本体保留

    char.driveDisc.subStatAllocation = { [substat.stat]: 0 }
    reverse.push(panelStat()) // 再无其他副词条

    char.driveDisc.fourPieceSetId = ''
    char.driveDisc.twoPieceSetId = ''
    char.driveDisc.thirdTwoPieceSetId = ''
    reverse.push(panelStat()) // 再无目标槽驱动套装

    char.driveDisc.mainStats = { 1: undefined, 2: undefined, 3: undefined } as AnalysisDriveDiscConfig['mainStats']
    reverse.push(panelStat()) // 再无主词条（含固定 1/2/3）

    char.wEngineId = ''
    // config 的 sync watcher 监听 wEngineId，会同步重开上面已拆的队友 Buff；
    // 子场景必须重申反事实状态，否则音擎段会把队友增量反向算成音擎负收益。
    disableOptionalTeammateBuffs()
    reverse.push(panelStat()) // 裸装保留项

    const forward = reverse.reverse()
    const nakedDamage = forward[0]!.damage
    const segments: TotalStatCurveSegment[] = []
    let x = 0
    for (let i = 0; i < SOURCE_ORDER.length; i++) {
      const before = forward[i]!
      const after = forward[i + 1]!
      const segment = sourceSegment(SOURCE_ORDER[i]!, x, before, after, subStep, nakedDamage, baseDamage)
      segments.push(segment)
      x = segment.xEnd
    }

    // 最终前缀 = Boss 段终点，必须和原采样 origin 逐位相同；不相同就响亮失败，绝不覆写伪装。
    const finalPrefixDamage = segments.at(-1)!.damageEnd
    if (finalPrefixDamage !== substat.originDamage) {
      throw new Error(`总曲线最终前缀与原副词条 origin 不一致：${finalPrefixDamage} !== ${substat.originDamage}`)
    }
    const substatOffset = x
    const last = substat.points.at(-1)
    const damageEnd = last?.damage ?? substat.originDamage
    const xEnd = substatOffset + (last?.x ?? 0)
    const points = substat.points.map(point => sourcePoint(
      substatOffset + point.x,
      point.damage,
      point.x === 1 ? substat.originDamage : substat.points[point.x - 2]?.damage ?? substat.originDamage,
      nakedDamage,
      baseDamage,
      point,
    ))
    segments.push({
      id: 'substats',
      kind: 'substats',
      label: `目标副词条 · ${substat.stat}`,
      xStart: substatOffset,
      xEnd,
      equivalentSteps: last?.x ?? 0,
      damageStart: substat.originDamage,
      damageEnd,
      cumulativeStartPct: pct(substat.originDamage - nakedDamage, nakedDamage),
      cumulativeEndPct: pct(damageEnd - nakedDamage, nakedDamage),
      gainPct: pct(damageEnd - substat.originDamage, baseDamage),
      gainStepPct: pct(damageEnd - substat.originDamage, substat.originDamage),
      points,
    })
    return {
      series: { stat: substat.stat, originDamage: nakedDamage, substatOffset, segments, substat },
      evals,
    }
  } finally {
    child.dispose()
  }
}

export async function sampleTotalStatCurves(
  scenario: AnalysisContext,
  opts: TotalStatCurveOptions,
): Promise<TotalStatCurveResult> {
  const substat = await sampleSubstatCurves(scenario, opts)
  const base = {
    slot: opts.slot,
    substat,
    evals: substat.evals,
    reason: substat.reason,
  }
  if (substat.reason) return { ...base, series: [], complete: false }
  if (isBatchAborted(opts.control)) return { ...base, series: [], complete: false }

  const catalog = useCatalogStore()
  const series: TotalStatCurveSeries[] = []
  let evals = substat.evals
  let complete = substat.complete
  for (const item of substat.series) {
    if (isBatchAborted(opts.control)) {
      complete = false
      break
    }
    const step = catalog.statRules?.driveDisc.sRankSubStatBaseStep[item.stat]
    const built = buildTotalSeries(scenario, item, substat.allocation, substat.baseDamage, step ?? 0, opts.slot)
    series.push(built.series)
    evals += built.evals
  }
  return { ...base, series, evals, complete }
}

export interface ProjectedSubstatPoint {
  x: number
  y: number
  point: SubstatCurvePoint
}

/** 纯投影：x 回到原步数，y 走 pointGain；point 保留原对象引用。 */
export function projectSubstatPoints(
  series: TotalStatCurveSeries,
  reading: SubstatCurveReading,
): ProjectedSubstatPoint[] {
  return series.substat.points.map(point => ({ x: point.x, y: pointGain(point, reading), point }))
}
