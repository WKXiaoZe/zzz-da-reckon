import {
  CONTENT_KIND_ORDER,
  buildLedgerTable,
  contentKindOf,
  facetByContent,
  filterContributions,
  flattenLedger,
  type ContentKind,
  type FlatContribution,
  type LedgerTable,
} from '@/core/contributionLedger'
import { type AttributeLedger, type DiscContributionLike, type StatFormula } from '@/core/attributeLedger'
import { STAT_ZONES, childZonesOf, statZoneOf as zoneById, zonePathOf, type ChainEffect, type StatChain } from '@/core/statZones'
import { isNonAttributeField, metaZoneOf, resolveZoneOfField } from '@/core/statZoneFields'
import { STAT_META } from '@/utils/statMeta'
import { getPanelStat } from '@/utils/panelStat'
import type { PanelValues } from '@/types/catalog'
import { fmt } from '@/utils/format'

/** 页面三层：基础/最终是面板快照；加成是产生这些面板的逐条输入。 */
export type AttributeLayer = 'base' | 'bonus' | 'final'
export type ContributionPhase = 'outOfCombat' | 'inCombat' | 'snapshot'

export interface LayeredContribution extends FlatContribution {
  /** 逻辑属性（例如 atk）；key 保留实际输入字段（例如 atkPct / atkFlat）。 */
  stat: string
  phase: ContributionPhase
  originKey: string
  entryId: string
}

export interface AttributeLedgerQuery {
  search: string
  /** 乘区 id（`statZones`）或 'all'；与矩阵表头同一套分区，不再用属性归类 FormulaZone */
  zone: string
  providers: readonly string[]
  contents: readonly ContentKind[]
}

export const EMPTY_LEDGER_QUERY: AttributeLedgerQuery = {
  search: '',
  zone: 'all',
  providers: [],
  contents: [],
}

const STAT_META_BY_KEY = new Map(STAT_META.map(meta => [meta.value, meta]))

export function attributeLabel(stat: string): string {
  return (STAT_META_BY_KEY.get(stat)?.label ?? stat).replace('（阶段继承）', '')
}

export function attributeMode(stat: string): 'flat' | 'pct' {
  return STAT_META_BY_KEY.get(stat)?.mode ?? 'flat'
}

export function formatAttributeValue(stat: string, value: number, signed = false): string {
  if (!Number.isFinite(value)) return '—'
  const decimals = Math.abs(value) >= 100 ? 1 : 2
  const prefix = signed && value > 0 ? '+' : ''
  return `${prefix}${fmt(value, decimals)}${attributeMode(stat) === 'pct' ? '%' : ''}`
}

/** 属性区顺序与公式表一致；不再把内部累加器字段当成独立属性。 */
export function displayStats(ledger: AttributeLedger): StatFormula[] {
  return ledger.formulas
}

/** 乘算属性展示公式输入；加法属性展示它本身。 */
export function sourceKeysOf(formula: StatFormula): string[] {
  return formula.kind === 'mult'
    ? [`${formula.stat}Pct`, `${formula.stat}Flat`]
    : [formula.stat]
}

/**
 * 列键 → 逻辑属性（atkPct/atkFlat → atk）。乘算属性的列是输入量，摘要与来源说明都按逻辑属性讲；
 * 找不到对应逻辑属性时原样返回（加法属性列键 == 逻辑属性）。
 */
export function logicalStatOf(key: string, ledger: AttributeLedger): string {
  const match = /^(.*)(Pct|Flat)$/.exec(key)
  if (!match) return key
  const base = match[1]
  return ledger.formulas.some(formula => formula.stat === base) ? base : key
}

export function layerStatKeys(ledger: AttributeLedger, layer: AttributeLayer): string[] {
  return displayStats(ledger).flatMap(formula =>
    layer === 'bonus' ? sourceKeysOf(formula) : [formula.stat],
  )
}

function tableForLayer(ledger: AttributeLedger, layer: AttributeLayer) {
  if (layer === 'base') return [{ table: ledger.base, phase: 'snapshot' as const }]
  if (layer === 'final') return [{ table: ledger.final, phase: 'snapshot' as const }]
  return [
    { table: ledger.outOfCombat, phase: 'outOfCombat' as const },
    // inCombat 已含 statLine；不能再单独追加 statLine，否则驱动盘词条会双计。
    { table: ledger.inCombat, phase: 'inCombat' as const },
  ]
}

/**
 * 三层唯一的扁平行来源。矩阵、分面、下钻、导出全部消费它，禁止各视图各算一份。
 * 最终层与基础层是快照；加成层合并局外/局内输入，并保留相位供下钻解释。
 */
export function layerContributions(
  ledger: AttributeLedger,
  layer: AttributeLayer,
  discContributions: readonly DiscContributionLike[] = [],
): LayeredContribution[] {
  const logicalStatByKey = new Map<string, string>()
  for (const formula of displayStats(ledger)) {
    for (const key of layer === 'bonus' ? sourceKeysOf(formula) : [formula.stat]) {
      logicalStatByKey.set(key, formula.stat)
    }
  }
  const out: LayeredContribution[] = []
  const hasDetailedStatLines = layer === 'bonus' && discContributions.length > 0
  for (const { table, phase } of tableForLayer(ledger, layer)) {
    const flat = flattenLedger(table)
    flat.forEach((row, index) => {
      // statLine 只是把 withDiscs-base 合成一个数；有逐条上报时用它替换，分面才不会把主副词条误归套装。
      if (hasDetailedStatLines && row.providerKind === 'driveDisc'
        && row.provider === '驱动盘词条' && row.slot === -1) return
      const stat = logicalStatByKey.get(row.key)
      if (!stat) return
      // 技能倍率类字段不进属性表（按技能等级成长，不是配装属性；用户 2026-11-20）
      if (isNonAttributeField(row.key)) return
      const originKey = `${row.providerKind}|${row.provider}|${row.slot}`
      out.push({
        ...row,
        stat,
        phase,
        originKey,
        entryId: `${phase}|${originKey}|${row.key}|${row.slotKey}|${index}`,
      })
    })
  }
  if (layer === 'bonus') {
    discContributions.forEach((contribution, index) => {
      const stat = logicalStatByKey.get(contribution.stat)
      if (!stat || contribution.value === 0) return
      const origin = contribution.origin
      const originKey = `${origin.kind}|${origin.provider}|${origin.slot}`
      // 第三维缺省为空串（= 未标注内容），与 flattenLedger 的口径一致；entryId 另带序号保证不重。
      const slotKey = contribution.slotKey ?? ''
      out.push({
        key: contribution.stat,
        stat,
        amount: contribution.value,
        mode: contribution.mode,
        provider: origin.provider,
        providerKind: origin.kind,
        slot: origin.slot,
        content: contentKindOf(slotKey, origin.kind),
        slotKey,
        detail: origin.source,
        phase: 'outOfCombat',
        originKey,
        entryId: `disc|${originKey}|${slotKey}|${contribution.stat}|${index}`,
      })
    })
  }
  return out
}

/** 所有视图共用的查询。空条件不限制；搜索同时命中属性、来源、内容和明细。 */
export function queryContributions(
  rows: readonly LayeredContribution[],
  query: AttributeLedgerQuery,
): LayeredContribution[] {
  const search = query.search.trim().toLocaleLowerCase()
  const prefiltered = filterContributions(rows, {
    providers: query.providers,
    contents: query.contents,
  }) as LayeredContribution[]
  return prefiltered.filter(row => {
    if (query.zone !== 'all' && zoneOfColumn(row.key) !== query.zone) return false
    if (!search) return true
    const haystack = [
      row.stat,
      attributeLabel(row.stat),
      row.key,
      attributeLabel(row.key),
      row.provider,
      row.content,
      row.slotKey,
      row.detail,
    ].join(' ').toLocaleLowerCase()
    return haystack.includes(search)
  })
}

/** 从同一份扁平行重建通用矩阵；聚合仍由 contributionLedger 负责。 */
export function buildLayerMatrix(
  rows: readonly LayeredContribution[],
  orderedKeys: readonly string[],
): LedgerTable<string> {
  const order = new Map(orderedKeys.map((key, index) => [key, index]))
  const table = buildLedgerTable(rows, {
    keyOf: row => row.key,
    amountOf: row => row.amount,
    modeOf: row => row.mode,
    originOf: row => ({
      key: row.originKey,
      label: row.provider,
      kind: row.providerKind,
      slot: row.slot,
    }),
    detailOf: row => row.detail,
    idOf: row => row.entryId,
    slotKeyOf: row => row.slotKey,
    orderKey: key => order.get(key) ?? Number.MAX_SAFE_INTEGER,
  })
  const kindOrder: Record<string, number> = {
    agent: 0,
    wEngine: 1,
    driveDisc: 2,
    teammate: 3,
    teamEffect: 4,
    team: 5,
    global: 6,
    base: 7,
    final: 8,
    other: 9,
  }
  table.rows.sort((a, b) =>
    (kindOrder[a.origin.kind] ?? 20) - (kindOrder[b.origin.kind] ?? 20)
    || (a.origin.slot ?? -1) - (b.origin.slot ?? -1)
    || a.origin.label.localeCompare(b.origin.label),
  )
  return table
}

export interface ContentFacet {
  kind: ContentKind
  rows: LayeredContribution[]
  table: LedgerTable<string>
}

/** 内容分面与矩阵使用完全相同的筛选后行；各分面条目数之和必须等于总行数。 */
export function buildContentFacets(
  rows: readonly LayeredContribution[],
  orderedKeys: readonly string[],
): ContentFacet[] {
  const grouped = facetByContent(rows)
  return CONTENT_KIND_ORDER.flatMap(kind => {
    const facetRows = (grouped.get(kind) ?? []) as LayeredContribution[]
    return facetRows.length
      ? [{ kind, rows: facetRows, table: buildLayerMatrix(facetRows, orderedKeys) }]
      : []
  })
}

/** 格内下钻：属性必选，提供者可選；不再用 provider/key/slotKey 字符串拼接反推。 */
export function drillContributions(
  rows: readonly LayeredContribution[],
  stat: string,
  originKey?: string,
): LayeredContribution[] {
  return rows.filter(row =>
    (row.stat === stat || row.key === stat)
    && (!originKey || row.originKey === originKey || row.provider === originKey),
  )
}

export interface AttributeSummary {
  formula: StatFormula
  base: number
  outOfCombat: number
  final: number
  net: number
}

export function attributeSummary(ledger: AttributeLedger, stat: string): AttributeSummary | null {
  const formula = ledger.formulas.find(item => item.stat === stat)
  if (!formula) return null
  const base = ledger.base.totals.get(stat) ?? 0
  const final = ledger.final.totals.get(stat) ?? formula.inTotal
  return {
    formula,
    base,
    outOfCombat: formula.outTotal,
    final,
    net: final - base,
  }
}

/** 导出当前矩阵，而不是未筛选的原始账本。 */
export function matrixMarkdown(
  table: LedgerTable<string>,
  columns: readonly string[],
  heading?: string,
): string {
  const lines: string[] = []
  if (heading) lines.push(`### ${heading}`, '')
  lines.push(
    `| 提供者 | ${columns.map(key => attributeLabel(key)).join(' | ')} |`,
    `| --- | ${columns.map(() => '---:').join(' | ')} |`,
  )
  for (const row of table.rows) {
    const cells = columns.map(key => {
      const cell = row.cells.get(key)
      return cell ? formatAttributeValue(key, cell.amount) : '—'
    })
    lines.push(`| ${row.origin.label} | ${cells.join(' | ')} |`)
  }
  return lines.join('\n')
}

export function facetsMarkdown(facets: readonly ContentFacet[], columns: readonly string[]): string {
  return facets.map(facet => matrixMarkdown(facet.table, columns, facet.kind)).join('\n\n')
}

// ============================================================================
// 乘区分组（2026-11-20 用户口径）：链 → 区 → 子区，而不是 14 个平铺属性区
// ============================================================================

export interface ZoneNode {
  id: string
  label: string
  chain: StatChain
  effect: ChainEffect
  note: string
  depth: number
  /** 本区（含子区）下的属性**列键**（顺序 = 引擎结算顺序 + 公式表顺序） */
  statKeys: string[]
  children: ZoneNode[]
}

/** 未映射字段的兜底区 id（**显式列出**，不许静默丢弃） */
export const UNMAPPED_ZONE_ID = '__unmapped__'

/** 某属性键属于哪个乘区；未登记 ⇒ UNMAPPED_ZONE_ID */
export function zoneOfColumn(stat: string): string {
  return resolveZoneOfField(stat) ?? UNMAPPED_ZONE_ID
}

/**
 * 「待归类」区的说明（用户 2026-11-20：「不然出个新角色又来一个未知名词你还是要错误分类」）。
 *
 * 认不出来的字段不再猜一个乘区塞进去，而是聚到这里并**逐个列出** + 给出登记线索，
 * 让「分类没做」和「分类做错」在界面上可区分。
 */
export function unmappedHint(stat: string): string {
  const zone = metaZoneOf(stat)
  return zone ? '属性归类声明为「' + zone + '」，但该区成员语义混杂，需显式登记乘区' : '未在 STAT_META 登记'
}


/**
 * 按乘区把列键组织成树。
 *
 * ⚠ 关键口径（用户 2026-11-20）：父区与子区是**加算归属**，展示为父子而不是并排；
 * 资源链单独一棵树，且明确「不是伤害乘区」。
 *
 * 只保留**有列的**区（空区不占位）；但子区有列时必须连带父区出现（否则树断链）。
 */
export function buildZoneTree(columns: readonly string[]): ZoneNode[] {
  const byZone = new Map<string, string[]>()
  for (const key of columns) {
    const zone = zoneOfColumn(key)
    const list = byZone.get(zone) ?? []
    list.push(key)
    byZone.set(zone, list)
  }
  const keep = new Set(byZone.keys())
  // 子区在册 ⇒ 父区也要在册（否则树上挂不住）
  for (const id of [...keep]) {
    for (const zone of zonePathOf(id)) keep.add(zone.id)
  }
  const build = (zoneId: string, depth: number): ZoneNode | null => {
    const zone = statZoneOf(zoneId)
    if (!zone || !keep.has(zoneId)) return null
    const children = childZonesOf(zoneId)
      .map(child => build(child.id, depth + 1))
      .filter((node): node is ZoneNode => !!node)
    const own = byZone.get(zoneId) ?? []
    return {
      id: zone.id,
      label: zone.label,
      chain: zone.chain,
      effect: zone.effect,
      note: zone.note,
      depth,
      statKeys: own,
      children,
    }
  }
  const roots: ZoneNode[] = []
  for (const zone of STAT_ZONES) {
    if (zone.parent) continue
    const node = build(zone.id, 0)
    if (node) roots.push(node)
  }
  // 未映射字段：单独一个区并显式标出，绝不混进任何乘区
  const unmapped = byZone.get(UNMAPPED_ZONE_ID) ?? []
  if (unmapped.length) {
    roots.push({
      id: UNMAPPED_ZONE_ID,
      label: '未登记乘区',
      chain: 'resource',
      effect: { direct: false, anomaly: false },
      note: '未在乘区表登记：请补 src/core/statZoneFields.ts（判据 statZones 会红）',
      depth: 0,
      statKeys: unmapped,
      children: [],
    })
  }
  return roots
}

/** 树上所有节点（展平，供渲染） */
export function flattenZoneTree(nodes: readonly ZoneNode[]): ZoneNode[] {
  const out: ZoneNode[] = []
  const walk = (list: readonly ZoneNode[]) => {
    for (const node of list) {
      out.push(node)
      walk(node.children)
    }
  }
  walk(nodes)
  return out
}

/** 某乘区（含子区）覆盖的全部列键 */
export function zoneColumnKeys(node: ZoneNode): string[] {
  return [...node.statKeys, ...node.children.flatMap(child => zoneColumnKeys(child))]
}

/** 生效面文案：直伤 / 异常 / 两者 / 都不是（资源） */
export function effectLabel(effect: ChainEffect): string {
  if (effect.direct && effect.anomaly) return '直伤 · 异常'
  if (effect.direct) return '仅直伤'
  if (effect.anomaly) return '仅异常'
  return '非伤害乘区'
}

export const CHAIN_LABEL: Record<StatChain, string> = {
  direct: '直伤链',
  anomaly: '异常链',
  resource: '资源（非伤害乘区）',
}

export const CHAIN_ORDER: StatChain[] = ['direct', 'anomaly', 'resource']

/** 门面转出：展示层不直连 @/core（判据 exhibition-layer），乘区模型经本视图模型取用。 */
/** 门面：展示层按 zone id 取乘区定义（判据 exhibition-layer：不直连 @/core） */
export function statZoneOf(id: string) {
  return zoneById(id)
}

/**
 * **全乘区总览**（2026-11-20 用户口径：「这个 tab 是为了让用户清楚自己的配装到什么程度了」）。
 *
 * 与矩阵的区别：矩阵只列**有来源的输入列**（加成的构成），总览列的是**每个乘区当前的实际乘数**——
 * 即使某区没有任何 buff 来源，也显示它的基线值（例如未堆穿透时防御乘区仍有一个确定值）。
 * 这样用户能一眼看出「哪些区完全没堆、哪些区已经堆满」。
 */
export interface ZoneOverviewRow {
  zoneId: string
  label: string
  chain: StatChain
  depth: number
  effectText: string
  note: string
  /** 参与本区的属性（面板上有值的），用于下钻 */
  stats: { stat: string; label: string; value: number; display: string }[]
  /** 本区是否有任何已堆叠来源 */
  invested: boolean
  /** 是否为「待归类」区（认不出的字段聚在这里，不猜测归入任何乘区） */
  unmapped: boolean
}

export function buildZoneOverview(
  panel: PanelValues,
  displayValue: (stat: string, value: number) => string,
  labelOf: (stat: string) => string,
): ZoneOverviewRow[] {
  const byZone = new Map<string, { stat: string; value: number }[]>()
  for (const stat of Object.keys(panel)) {
    const raw = getPanelStat(panel, stat)
    if (typeof raw !== 'number' || raw === 0) continue
    if (stat.startsWith('__') || /^(outOfCombat|inCombat)[A-Z]/.test(stat)) continue
    // 技能倍率类（按技能等级成长）不属于「配装属性」，排除出属性表（用户 2026-11-20）
    if (isNonAttributeField(stat)) continue
    const zoneId = zoneOfColumn(stat)
    const list = byZone.get(zoneId) ?? []
    list.push({ stat, value: raw })
    byZone.set(zoneId, list)
  }
  const rows: ZoneOverviewRow[] = []
  for (const zone of STAT_ZONES) {
    const stats = (byZone.get(zone.id) ?? []).sort((a, b) => labelOf(a.stat).localeCompare(labelOf(b.stat)))
    const path = zonePathOf(zone.id)
    rows.push({
      zoneId: zone.id,
      label: zone.label,
      chain: zone.chain,
      depth: Math.max(0, path.length - 1),
      effectText: effectLabel(zone.effect),
      note: zone.note,
      unmapped: zone.id === UNMAPPED_ZONE_ID,
      stats: stats.map(item => ({
        stat: item.stat,
        label: labelOf(item.stat),
        value: item.value,
        display: displayValue(item.stat, item.value),
      })),
      invested: stats.length > 0,
    })
  }
  return rows
}
