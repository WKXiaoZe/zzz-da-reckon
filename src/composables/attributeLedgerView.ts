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
import { zoneOfStat, type AttributeLedger, type DiscContributionLike, type StatFormula } from '@/core/attributeLedger'
import { STAT_META, type FormulaZone } from '@/utils/statMeta'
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
  zone: FormulaZone | 'all'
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
    if (query.zone !== 'all' && zoneOfStat(row.stat) !== query.zone) return false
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
