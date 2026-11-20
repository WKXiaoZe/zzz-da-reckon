import { beforeAll, describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { computePanelPhases } from '@/composables/resourceCalc/panelPhases'
import { buildAttributeLedger, zoneOfStat, type AttributeLedger, type DiscContributionLike } from '@/core/attributeLedger'
import {
  attributeSummary,
  buildContentFacets,
  buildLayerMatrix,
  drillContributions,
  layerContributions,
  layerStatKeys,
  logicalStatOf,
  matrixMarkdown,
  queryContributions,
  EMPTY_LEDGER_QUERY,
} from '@/composables/attributeLedgerView'

let ledger: AttributeLedger
let discContributions: readonly DiscContributionLike[] = []

beforeAll(async () => {
  const { config, catalog } = await setupHarness([
    { agentId: '1581', parryCount: 0, dodgeCounterCount: 0 },
    { agentId: '1331', parryCount: 0, dodgeCounterCount: 0 },
    { agentId: '1221', parryCount: 0, dodgeCounterCount: 0 },
  ], { recommendedBuild: true })
  for (const buff of config.globalBuffs) buff.enabled = false
  const phases = computePanelPhases(0, config, catalog)!
  discContributions = phases.discContributions
  ledger = buildAttributeLedger(
    phases.buffs,
    phases,
    phases.effectCoverageMap,
    phases.teamPanelContributions,
    phases.discContributions,
  )
})

describe('属性贡献页：三层统一视图模型', () => {
  it('基础/最终是快照，加成同时包含局外与局内输入', () => {
    const base = layerContributions(ledger, 'base')
    const bonus = layerContributions(ledger, 'bonus', discContributions)
    const final = layerContributions(ledger, 'final')
    expect(base.length).toBeGreaterThan(0)
    expect(final.length).toBeGreaterThan(0)
    expect(bonus.length).toBeGreaterThan(0)
    expect(base.every(row => row.phase === 'snapshot')).toBe(true)
    expect(final.every(row => row.phase === 'snapshot')).toBe(true)
    expect(new Set(bonus.map(row => row.phase))).toEqual(new Set(['outOfCombat', 'inCombat']))
    expect(new Set(bonus.map(row => row.entryId)).size).toBe(bonus.length)
  })

  it('隐藏内部累加字段；乘算属性只展示大小词条，避免攻击增量重复入账', () => {
    const keys = layerStatKeys(ledger, 'bonus')
    expect(keys).toContain('atkPct')
    expect(keys).toContain('atkFlat')
    expect(keys).not.toContain('atk')
    expect(keys.some(key => /^(outOfCombat|inCombat)[A-Z]/.test(key))).toBe(false)
    expect(keys).not.toContain('slot')
    const attackRows = layerContributions(ledger, 'bonus', discContributions).filter(row => row.stat === 'atk')
    expect(attackRows.length).toBeGreaterThan(0)
    expect(attackRows.every(row => row.key === 'atkPct' || row.key === 'atkFlat')).toBe(true)
  })

  it('筛选后的矩阵与内容分面消费同一批行，不重不漏', () => {
    const rows = layerContributions(ledger, 'bonus', discContributions)
    const first = rows[0]!
    const filtered = queryContributions(rows, {
      ...EMPTY_LEDGER_QUERY,
      providers: [first.provider],
      contents: [first.content],
      zone: zoneOfStat(first.stat),
      search: first.provider,
    })
    expect(filtered.length).toBeGreaterThan(0)
    const orderedKeys = layerStatKeys(ledger, 'bonus')
    const matrix = buildLayerMatrix(filtered, orderedKeys)
    const matrixEntries = matrix.rows.flatMap(row => [...row.cells.values()])
      .reduce((sum, cell) => sum + cell.entries.length, 0)
    const facets = buildContentFacets(filtered, orderedKeys)
    expect(matrixEntries).toBe(filtered.length)
    expect(facets.reduce((sum, facet) => sum + facet.rows.length, 0)).toBe(filtered.length)
    expect(facets).toHaveLength(1)
    expect(facets[0]!.kind).toBe(first.content)
  })

  it('逐条词条按 slotKey 分面，不把主副词条误归为套装 4pc', () => {
    const rows = layerContributions(ledger, 'bonus', discContributions)
    const main = rows.find(row => row.slotKey.startsWith('主词条:'))
    const sub = rows.find(row => row.slotKey.startsWith('副词条:'))
    expect(main?.content).toBe('主词条')
    expect(sub?.content).toBe('副词条')
    // 逐条上报的提供者也叫「驱动盘词条」；旧聚合行的特征是局内相位 + 空 slotKey。
    expect(rows.some(row => row.provider === '驱动盘词条' && row.phase === 'inCombat' && !row.slotKey)).toBe(false)
    expect(rows.filter(row => row.content === '套装 4pc').every(row => !row.slotKey.startsWith('主词条:'))).toBe(true)
  })

  it('点击矩阵格可按属性与提供者下钻，而不是只切换一个外观页签', () => {
    const rows = layerContributions(ledger, 'bonus', discContributions)
    const target = rows.find(row => row.stat === 'atk')!
    const drilled = drillContributions(rows, target.stat, target.originKey)
    expect(drilled.length).toBeGreaterThan(0)
    expect(drilled.every(row => row.stat === 'atk' && row.originKey === target.originKey)).toBe(true)
    expect(drillContributions(rows, 'atk').length).toBeGreaterThanOrEqual(drilled.length)
    // 表头列是输入键 atkPct；点表头也要能下钻到同一条逻辑属性。
    const byColumnKey = drillContributions(rows, 'atkPct')
    expect(byColumnKey.length).toBeGreaterThan(0)
    expect(byColumnKey.every(row => row.stat === 'atk' && row.key === 'atkPct')).toBe(true)
    expect(logicalStatOf('atkPct', ledger)).toBe('atk')
    // 页面格内下钻传的是（该格提供者显示名, 列键）——必须能命中，否则抽屉永远 0 条。
    const pctRow = rows.find(row => row.key === 'atkPct')!
    const cellDrill = drillContributions(rows, 'atkPct', pctRow.provider)
    expect(cellDrill.length).toBeGreaterThan(0)
    expect(cellDrill.every(row => row.key === 'atkPct' && row.provider === pctRow.provider)).toBe(true)
    expect(logicalStatOf('critRate', ledger)).toBe('critRate')
  })

  /**
   * 2026-11-20 实机抓到：页面默认选 0 号槽，但默认队伍 0 号槽是空的；
   * 面板族按位置压缩 ⇒ 空槽取不到面板 ⇒ 三层摘要静默全 0（页面看起来「没有数据」）。
   * 判据：面板阶段必须能按「真实有角色的槽」取到；取不到时应显式 null，而不是编一个 0 面板。
   */
  it('空槽不能当成有面板：默认槽位必须落在真实角色上', async () => {
    const { config, catalog } = await setupHarness([
      { agentId: '', parryCount: 0, dodgeCounterCount: 0 },
      { agentId: '1581', parryCount: 0, dodgeCounterCount: 0 },
      { agentId: '1331', parryCount: 0, dodgeCounterCount: 0 },
    ], { recommendedBuild: true })
    for (const buff of config.globalBuffs) buff.enabled = false
    expect(computePanelPhases(0, config, catalog)).toBeNull()
    expect(computePanelPhases(1, config, catalog)).not.toBeNull()
  })

  it('三层摘要可手算：基础 + 净加成 = 最终', () => {
    const summary = attributeSummary(ledger, 'atk')!
    expect(summary.base).toBeGreaterThan(0)
    expect(summary.final).toBeGreaterThan(summary.base)
    expect(summary.base + summary.net).toBeCloseTo(summary.final, 9)
    expect(summary.outOfCombat).toBe(summary.formula.outTotal)
  })

  it('导出只包含当前筛选后的矩阵', () => {
    const rows = layerContributions(ledger, 'bonus', discContributions)
    const target = rows[0]!
    const filtered = queryContributions(rows, {
      ...EMPTY_LEDGER_QUERY,
      providers: [target.provider],
    })
    const matrix = buildLayerMatrix(filtered, layerStatKeys(ledger, 'bonus'))
    const markdown = matrixMarkdown(matrix, matrix.columns)
    expect(markdown).toContain(target.provider)
    for (const provider of new Set(rows.map(row => row.provider))) {
      if (provider !== target.provider) expect(markdown).not.toContain(provider)
    }
  })
})
