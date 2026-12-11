import { beforeAll, describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { computePanelPhases } from '@/composables/resourceCalc/panelPhases'
import { buildAttributeLedger, type AttributeLedger, type DiscContributionLike } from '@/core/attributeLedger'
import type { PanelValues } from '@/types/catalog'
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
  zoneOfColumn,
  buildZoneTree,
  flattenZoneTree,
  buildZoneOverview,
  attributeLabel,
  displayStats,
  formatAttributeValue,
  effectLabel,
  UNMAPPED_ZONE_ID,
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
      zone: zoneOfColumn(first.key),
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
    const drilled = drillContributions(rows, target.key, { originKey: target.originKey })
    expect(drilled.length).toBeGreaterThan(0)
    expect(drilled.every(row => row.stat === 'atk' && row.originKey === target.originKey)).toBe(true)
    expect(drillContributions(rows, 'atk').length).toBeGreaterThanOrEqual(drilled.length)
    // 表头列是输入键 atkPct；点表头也要能下钻到同一条逻辑属性。
    const byColumnKey = drillContributions(rows, 'atkPct')
    expect(byColumnKey.length).toBeGreaterThan(0)
    expect(byColumnKey.every(row => row.stat === 'atk' && row.key === 'atkPct')).toBe(true)
    expect(logicalStatOf('atkPct', ledger)).toBe('atk')
    // 矩阵格按真实列键和来源实例展开。
    const pctRow = rows.find(row => row.key === 'atkPct')!
    const cellDrill = drillContributions(rows, 'atkPct', { originKey: pctRow.originKey })
    expect(cellDrill.length).toBeGreaterThan(0)
    expect(cellDrill.every(row => row.key === 'atkPct' && row.originKey === pctRow.originKey)).toBe(true)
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
  /**
   * 2026-11-20 用户口径：「这个 tab 是为了让用户清楚自己的配装到什么程度了」。
   * 总览必须能显示**未堆叠**的区（否则用户看不到「还差什么」），且资源区不许被算成伤害乘区。
   */
  it('总览：未堆叠的区也要出现，资源区标为非伤害乘区', async () => {
    const { config, catalog } = await setupHarness([
      { agentId: '1581', parryCount: 0, dodgeCounterCount: 0 },
      { agentId: '1331', parryCount: 0, dodgeCounterCount: 0 },
      { agentId: '1221', parryCount: 0, dodgeCounterCount: 0 },
    ], { recommendedBuild: true })
    for (const buff of config.globalBuffs) buff.enabled = false
    const phases = computePanelPhases(0, config, catalog)!
    const rows = buildZoneOverview(
      phases.inCombat,
      (stat, value) => formatAttributeValue(stat, value),
      attributeLabel,
    )
    expect(rows.length).toBeGreaterThan(10)
    // 反空洞：至少一个区有投入，否则「未堆叠」断言会在空数据上假绿
    expect(rows.some(row => row.invested)).toBe(true)
    // 必须存在未堆叠的区（用户要看的「还没堆什么」）
    expect(rows.filter(row => !row.invested).length).toBeGreaterThan(0)
    // 资源区一律非伤害乘区
    const resource = rows.filter(row => row.chain === 'resource')
    expect(resource.length).toBeGreaterThan(0)
    for (const row of resource) expect(row.effectText).toBe('非伤害乘区')
    // 直伤链与异常链必须各自成组（抗性/易伤不合并）
    const ids = rows.map(row => row.zoneId)
    expect(ids).toContain('resistance')
    expect(ids).toContain('vulnerability')
    expect(ids.indexOf('resistance')).not.toBe(ids.indexOf('vulnerability'))
  })


  /**
   * 2026-11-20 用户口径：分区要能安放**所有**列键，不能留「未登记乘区」。
   * 这一条抓的是真实缺陷：atkPct/atkFlat/hpFlat/defFlat 这些词条列键漏登记，
   * 页面上会整段掉进「未登记乘区」，看起来像分类不全。
   */
  it('分区完整：加成层所有列键都能落到一个已登记的乘区', () => {
    const rows = layerContributions(ledger, 'bonus', discContributions)
    const keys = [...new Set(rows.map(row => row.key))]
    expect(keys.length).toBeGreaterThan(0)
    const unmapped = keys.filter(key => zoneOfColumn(key) === UNMAPPED_ZONE_ID)
    expect(unmapped, '以下列键没有乘区归属，会掉进「未登记乘区」').toEqual([])
  })

  it('父子从属：异常子区必须挂在异常增伤父区下，且与父区同链', () => {
    const tree = buildZoneTree(['anomalyDmgBonus', 'windAnomalyDmgBonus', 'disorderDamageBonus', 'anomalyDmg'])
    const flat = flattenZoneTree(tree)
    const parent = flat.find(node => node.id === 'anomalyDmg')!
    expect(parent).toBeTruthy()
    expect(parent.chain).toBe('anomaly')
    const childIds = parent.children.map(child => child.id)
    expect(childIds).toContain('anomalyDmg.wind')
    // 紊乱是并列的独立异常事件，不是异常增伤的子区（用户 2026-11-20）
    expect(childIds).not.toContain('anomalyDmg.disorder')
    expect(childIds).not.toContain('disorder')
    for (const child of parent.children) expect(child.chain).toBe('anomaly')
  })

  it('分面按格拆卡：同名提供者不同槽位/内容不混进同一张卡', () => {
    const seed = layerContributions(ledger, 'bonus', discContributions)[0]!
    const rows = [
      { ...seed, key: 'critDmg', stat: 'critDmg', provider: '队友', originKey: 'teammate|队友|1', content: '队友 buff' as const, slotKey: '队友:1' },
      { ...seed, key: 'critDmg', stat: 'critDmg', provider: '队友', originKey: 'teammate|队友|2', content: '队友 buff' as const, slotKey: '队友:2' },
    ]
    const mixed = [
      { ...rows[0]!, entryId: 'slot1-buff', amount: 12.5 },
      { ...rows[1]!, entryId: 'slot2-buff', amount: 27.5 },
      { ...rows[0]!, entryId: 'slot1-cinema', content: '影画' as const, amount: 3 },
      { ...rows[0]!, entryId: 'slot1-critRate', key: 'critRate', stat: 'critRate' },
    ]
    const originKey = mixed[0]!.originKey
    const ids = (found: ReturnType<typeof drillContributions>) => found.map(row => row.entryId)
    expect(ids(drillContributions(mixed, 'critDmg', { originKey }))).toEqual(['slot1-buff', 'slot1-cinema'])
    expect(ids(drillContributions(mixed, 'critDmg', { originKey, content: '队友 buff' }))).toEqual(['slot1-buff'])
    expect(ids(drillContributions(mixed, 'critDmg', { originKey: mixed[1]!.originKey, content: '队友 buff' }))).toEqual(['slot2-buff'])
    expect(ids(drillContributions(mixed, 'critDmg'))).toEqual(['slot1-buff', 'slot2-buff', 'slot1-cinema'])
    const facets = buildContentFacets(rows, ['critDmg'])
    expect(facets.map(facet => facet.rows.length)).toEqual([1, 1])
    expect(new Set(facets.map(facet => facet.key)).size).toBe(2)
  })

  it('父区筛选包含子区，但不把同链的紊乱带进异常增伤', () => {
    const seed = layerContributions(ledger, 'bonus', discContributions)[0]!
    const rows = ['windAnomalyDmgBonus', 'disorderDamageBonus'].map(key => ({ ...seed, key, stat: key }))
    const filtered = queryContributions(rows, { ...EMPTY_LEDGER_QUERY, zone: 'anomalyDmg' })
    expect(filtered.map(row => row.key)).toEqual(['windAnomalyDmgBonus'])
  })

  it('矩阵按分区重排数据列，不能让同一区的列隔着另一条链', () => {
    const seed = layerContributions(ledger, 'bonus', discContributions)[0]!
    const keys = ['atkPct', 'energyRegen', 'atkFlat', 'futureDmg', 'enemyFireAnomalyResReduction']
    const rows = keys.map(key => ({ ...seed, key, entryId: key }))
    expect(buildLayerMatrix(rows, keys).columns).toEqual([
      'atkPct', 'atkFlat', 'enemyFireAnomalyResReduction', 'energyRegen', 'futureDmg',
    ])
  })

  it('总览列出真正的未知与负数，排除内部档位且保留零值的已知属性', async () => {
    const { config, catalog } = await setupHarness([{ agentId: '1581' }])
    const panel = computePanelPhases(0, config, catalog)!.inCombat
    // 未知新字段（未登记 STAT_META）必须进「待归类」；负值是真实读数，0 值也要保留
    const unknown = { ...panel, futureDmg: -5, finalDmgBonus: 0 } as unknown as PanelValues
    const rows = buildZoneOverview(unknown, formatAttributeValue, attributeLabel)
    expect(rows.find(row => row.zoneId === UNMAPPED_ZONE_ID)?.stats).toEqual([
      expect.objectContaining({ stat: 'futureDmg', value: -5 }),
    ])
    const stats = rows.flatMap(row => row.stats.map(item => item.stat))
    expect(stats).not.toContain('slot')
    expect(stats).not.toContain('potentialLevel')
    expect(stats).toContain('finalDmgBonus')
  })

  /**
   * 2026-11-20 实测缺口：加成层原先只放行公式表里的 13 个核心属性，配装真正在堆的
   * 减抗 / 易伤 / 异常时长等贡献被静默丢掉；团队时长（简 +5s 物理）又只走「通用规则臂」，
   * 不经过 buff 采集 ⇒ 属性账里根本看不到它。这条钉住「它必须在账上、且落在异常时长区」。
   */
  it('加成层包含公式表之外的属性，团队异常时长也要入账', async () => {
    const { config, catalog } = await setupHarness([{ agentId: '1561' }, { agentId: '1261' }, ''])
    for (const buff of config.globalBuffs) buff.enabled = false
    const phases = computePanelPhases(1, config, catalog)!
    const scoped = buildAttributeLedger(
      phases.buffs, phases, phases.effectCoverageMap, phases.teamPanelContributions, phases.discContributions,
    )
    const rows = layerContributions(scoped, 'bonus', phases.discContributions)
    const duration = rows.filter(row => row.key === 'physicalAnomalyDurationBonusSeconds')
    expect(duration.length, '简的物理异常 +5s 必须出现在加成层').toBeGreaterThan(0)
    expect(duration.every(row => zoneOfColumn(row.key) === 'anomalyDuration')).toBe(true)
    expect(duration.some(row => row.provider.includes('简'))).toBe(true)
    // 反空洞：公式表之外的普通属性（减抗/易伤一类）也必须能进账
    expect(rows.some(row => !['base', 'crit', 'dmgBonus'].includes(zoneOfColumn(row.key)))).toBe(true)
  })

  /**
   * 同一类缺口的最终层面：`最终` 是引擎真实面板，页面承诺它「可逐格解释」。
   * 若只放行公式表里的 13 个属性，元素异常时长等真实读数在最终层就看不见（2026-11-20 实测）。
   */
  it('最终层包含面板上所有真实属性，且不泄漏内部字段', async () => {
    // 必须用**真的带元素异常时长**的队伍（简在队 = 物理 +5s），否则「公式表外属性」为空、判据无从谈起
    const { config, catalog } = await setupHarness([{ agentId: '1561' }, { agentId: '1261' }, ''])
    for (const buff of config.globalBuffs) buff.enabled = false
    const phases = computePanelPhases(1, config, catalog)!
    const scoped = buildAttributeLedger(
      phases.buffs, phases, phases.effectCoverageMap, phases.teamPanelContributions, phases.discContributions,
    )
    const formulaKeys = new Set(displayStats(scoped).map(formula => formula.stat))
    const finalKeys = [...scoped.final.totals.keys()]
    // 相位前缀键（`outOfCombatAtkPct`）是累加器中间列，本来就不该出现在展示列里
    const outsideFormula = finalKeys.filter(key => !formulaKeys.has(key) && !/^(outOfCombat|inCombat)[A-Z]/.test(key))
    expect(outsideFormula).toContain('physicalAnomalyDurationBonusSeconds')
    const keys = layerStatKeys(scoped, 'final')
    for (const key of outsideFormula) expect(keys).toContain(key)
    expect(keys).not.toContain('slot')
    expect(keys.some(key => /^(outOfCombat|inCombat)[A-Z]/.test(key))).toBe(false)
    const rows = layerContributions(scoped, 'final')
    expect(rows.length).toBeGreaterThan(0)
    expect(new Set(rows.map(row => row.key)).size).toBe(rows.length)
  })

  it('资源链单独成树，且明确不是伤害乘区', () => {
    const tree = buildZoneTree(['energyRegen', 'anomalyBuildUpEfficiency', 'atk'])
    const flat = flattenZoneTree(tree)
    const resource = flat.filter(node => node.chain === 'resource')
    expect(resource.length).toBeGreaterThan(0)
    for (const node of resource) {
      expect(node.effect).toEqual({ direct: false, anomaly: false })
      expect(effectLabel(node.effect)).toBe('非伤害乘区')
    }
  })
})
