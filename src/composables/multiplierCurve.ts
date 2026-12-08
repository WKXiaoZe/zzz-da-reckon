import {
  attributeLabel,
  statZoneOf,
  zoneOfColumn,
  type ContributionPhase,
  type LayeredContribution,
} from '@/composables/attributeLedgerView'

/** 加成账允许进入成长图的两个相位；面板快照不是来源输入。 */
export type MultiplierPhase = Extract<ContributionPhase, 'outOfCombat' | 'inCombat'>
export type MultiplierUnit = LayeredContribution['mode']

export interface MultiplierSource {
  /** 一个来源对象跨所有乘区共用同一身份。 */
  id: string
  originKey: string
  content: LayeredContribution['content']
  provider: string
  providerKind: string
  slot: number
  /** 首次在贡献账出现的顺序；不按名称重排。 */
  order: number
  /** 具体 slotKey / detail，供追溯提示使用，不参与数值聚合。 */
  details: string[]
}

export interface MultiplierCurvePoint {
  sourceId: string
  /** 全局来源顺序，保证不同曲线横向对齐。 */
  sourceIndex: number
  /** 此来源对本属性输入的净贡献（不是伤害增量）。 */
  amount: number
  /** 从该曲线首个真实来源累计到本点的属性输入值。 */
  cumulative: number
  entryCount: number
}

export interface MultiplierCurveSegment {
  id: string
  /** 段归属于到达点来源；首点之前没有段。 */
  sourceId: string
  from: MultiplierCurvePoint
  to: MultiplierCurvePoint
}

export interface MultiplierCurve {
  id: string
  phase: MultiplierPhase
  zoneId: string
  zoneLabel: string
  statKey: string
  statLabel: string
  unit: MultiplierUnit
  points: MultiplierCurvePoint[]
  segments: MultiplierCurveSegment[]
  total: number
}

export interface MultiplierPhaseModel {
  phase: MultiplierPhase
  label: string
  curves: MultiplierCurve[]
}

export interface MultiplierCurveModel {
  /** 两相位共用来源顺序，便于跨图横向追踪同一对象。 */
  sources: MultiplierSource[]
  phases: MultiplierPhaseModel[]
}

export type HighlightedMultiplierCurve = Omit<MultiplierCurve, 'points' | 'segments'> & {
  points: Array<MultiplierCurvePoint & { highlighted: boolean }>
  segments: Array<MultiplierCurveSegment & { highlighted: boolean }>
}

/** 来源身份的唯一构造入口：提供者轨道 + 第三维内容。 */
export function multiplierSourceId(row: Pick<LayeredContribution, 'originKey' | 'content'>): string {
  return `${row.originKey}|${row.content}`
}

function phaseLabel(phase: MultiplierPhase): string {
  return phase === 'outOfCombat' ? '局外输入' : '局内输入'
}

function zoneLabel(zoneId: string): string {
  return statZoneOf(zoneId)?.label ?? '未登记乘区'
}

/**
 * @fact ui:乘区来源曲线 口径: 直接消费未筛选 bonusRows，按 phase→zone→statKey→mode 累计属性输入；sourceId=originKey与content拼接，首点即首个非零真实来源，不添加原点或伤害增量 | 据 任务裁决@2026-12-07·复核@2026-12-08 | 验 src/composables/__tests__/multiplierCurve.test.ts | 锚 src/composables/multiplierCurve.ts#buildMultiplierCurveModel | 信 确认
 * ⟳复核: bonusRows 是否再经 queryContributions、phase/zone/statKey/mode 分组、sourceId 拼接或零点规则变化时，重跑合成行测试并核对首点、累计与单位边界 | 到期 2027-03-31
 *
 * 只在这里做聚合，图表与贡献账因此共享同一份来源、顺序和单位边界。
 * 0 金额行不形成一个“真实来源”点；正负金额都保留，不做钳零。
 */
export function buildMultiplierCurveModel(rows: readonly LayeredContribution[]): MultiplierCurveModel {
  const sources = new Map<string, MultiplierSource>()
  const groups = new Map<string, {
    phase: MultiplierPhase
    zoneId: string
    statKey: string
    unit: MultiplierUnit
    bySource: Map<string, { amount: number; entryCount: number }>
    firstSeen: number
  }>()
  let firstSeen = 0

  for (const row of rows) {
    if (row.phase !== 'outOfCombat' && row.phase !== 'inCombat') continue
    // flattenLedger 已过滤零值；合成行/未来生产方若带零值，也不能造出原点。
    if (row.amount === 0) continue
    const phase = row.phase
    const sourceId = multiplierSourceId(row)
    let source = sources.get(sourceId)
    if (!source) {
      source = {
        id: sourceId,
        originKey: row.originKey,
        content: row.content,
        provider: row.provider,
        providerKind: row.providerKind,
        slot: row.slot,
        order: sources.size,
        details: [],
      }
      sources.set(sourceId, source)
    }
    const detail = row.slotKey || row.detail
    if (detail && !source.details.includes(detail)) source.details.push(detail)

    const zoneId = zoneOfColumn(row.key)
    const id = `${phase}|${zoneId}|${row.key}|${row.mode}`
    let group = groups.get(id)
    if (!group) {
      group = { phase, zoneId, statKey: row.key, unit: row.mode, bySource: new Map(), firstSeen: firstSeen++ }
      groups.set(id, group)
    }
    const bucket = group.bySource.get(sourceId) ?? { amount: 0, entryCount: 0 }
    bucket.amount += row.amount
    bucket.entryCount += 1
    group.bySource.set(sourceId, bucket)
  }

  const orderedSources = [...sources.values()].sort((a, b) => a.order - b.order)
  const sourceIndex = new Map(orderedSources.map(source => [source.id, source.order]))
  const curves: MultiplierCurve[] = []
  for (const group of groups.values()) {
    const points: MultiplierCurvePoint[] = []
    let cumulative = 0
    // Map 的插入顺序是来源在贡献账中的首次出现顺序；显式按全局 order 排序，
    // 让同一来源在不同曲线、不同相位中都落在同一个 x 类别。
    const buckets = [...group.bySource.entries()].sort((a, b) =>
      (sourceIndex.get(a[0]) ?? Number.MAX_SAFE_INTEGER) - (sourceIndex.get(b[0]) ?? Number.MAX_SAFE_INTEGER),
    )
    for (const [sourceId, bucket] of buckets) {
      cumulative += bucket.amount
      points.push({
        sourceId,
        sourceIndex: sourceIndex.get(sourceId) ?? 0,
        amount: bucket.amount,
        cumulative,
        entryCount: bucket.entryCount,
      })
    }
    const segments = points.slice(1).map((to, index) => {
      const from = points[index]!
      return { id: `${group.phase}|${group.zoneId}|${group.statKey}|${group.unit}|${to.sourceId}`, sourceId: to.sourceId, from, to }
    })
    curves.push({
      id: `${group.phase}|${group.zoneId}|${group.statKey}|${group.unit}`,
      phase: group.phase,
      zoneId: group.zoneId,
      zoneLabel: zoneLabel(group.zoneId),
      statKey: group.statKey,
      statLabel: attributeLabel(group.statKey),
      unit: group.unit,
      points,
      segments,
      total: cumulative,
    })
  }

  const curvesFor = (phase: MultiplierPhase) => curves
    .filter(curve => curve.phase === phase)
    .sort((a, b) =>
      (statZoneOf(a.zoneId)?.order ?? Number.MAX_SAFE_INTEGER) - (statZoneOf(b.zoneId)?.order ?? Number.MAX_SAFE_INTEGER)
      || (groups.get(a.id)?.firstSeen ?? 0) - (groups.get(b.id)?.firstSeen ?? 0),
    )

  return {
    sources: orderedSources,
    phases: (['outOfCombat', 'inCombat'] as const).map(phase => ({
      phase,
      label: phaseLabel(phase),
      curves: curvesFor(phase),
    })),
  }
}

/** 只添加高亮标志，不过滤曲线、来源或点；父页筛选账不会改变图的数据。 */
export function highlightMultiplierCurve(
  curve: MultiplierCurve,
  selectedSourceId: string | null | undefined,
): HighlightedMultiplierCurve {
  return {
    ...curve,
    points: curve.points.map(point => ({ ...point, highlighted: point.sourceId === selectedSourceId })),
    segments: curve.segments.map(segment => ({ ...segment, highlighted: segment.sourceId === selectedSourceId })),
  }
}

export function multiplierSourceById(model: MultiplierCurveModel, sourceId: string | null | undefined): MultiplierSource | undefined {
  return sourceId ? model.sources.find(source => source.id === sourceId) : undefined
}
