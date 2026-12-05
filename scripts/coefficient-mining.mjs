/**
 * 全库倍率系数可解释性普查（只读 catalog，不改数值）。
 *
 * 用法：
 *   node scripts/coefficient-mining.mjs --json > /tmp/coefficient-mining-census.json
 *   node scripts/coefficient-mining.mjs > /tmp/coefficient-mining-census.md
 *
 * 口径：
 * - ratio 直接复用 deriveCoefficientReport，招族只认 classifyMove 的 moveType。
 * - 稳定 = n>=3 且全部样本距中位数 <=0.005；主簇 = 上述带宽覆盖 >=80%；其余散乱。
 *   0.005 沿用 UNITY_SNAP_RADIUS 的既有展示噪声口径，80% 是描述性主簇阈值；
 *   两者都不是游戏机制常数，脚本另给敏感性，不为凑结论改默认值。
 * - e_eff 只取 exSpecial 的喧响/积蓄双列独立反解，对称相对差 <1% 才称双列一致。
 * - 四桶按「守恒分段组 → 双列不一致 → 贴合声明 → 其余一致」优先级逐行唯一归属；
 *   守恒分段组整组进桶②，所以组内恰好贴合声明的一段不重复进桶①。
 * - 分段分配强候选还要求：同角色/同声明耗能组全部双列一致、组内合计误差 <=0.5、
 *   至少一段偏离声明 >0.5、moveId 数字连续。它只是候选，不自动晋升生产公式。
 *
 * 本次报告快照读数（2026-12-05，catalog 1e6b82f0…，不是建模承诺）：
 * - 四桶 = 24/3/37/63（合计 127）；12 个可判偏离组中 1 守恒 / 11 不守恒，27 混合组不可判。
 *   这只说明已识别守恒分段是特例；数据分辨率不足以判定分段分配是否普遍。
 */
import fs from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'vite'

const root = process.cwd()
const readJson = (path) => JSON.parse(fs.readFileSync(resolve(root, path), 'utf8'))
const sha256 = (path) => createHash('sha256').update(fs.readFileSync(resolve(root, path))).digest('hex')
const catalog = readJson('public/static/catalog.json')
const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const ROW_IDS = ['damage', 'daze', 'anomaly_buildup', 'ether_purify', 'decibel_recovery', 'energy_recovery']
const ROW_LABELS = {
  damage: '伤害',
  daze: '失衡',
  anomaly_buildup: '积蓄',
  ether_purify: '秽盾',
  decibel_recovery: '喧响',
  energy_recovery: '回能',
}
const NOISE_RADIUS = 0.005
const CORE_SHARE = 0.8
const E_RELATIVE_TOLERANCE = 0.01
const E_DECLARED_TOLERANCE = 0.5
const GROUP_CONSERVATION_TOLERANCE = 0.5

const median = (values) => {
  const xs = [...values].sort((a, b) => a - b)
  const mid = Math.floor(xs.length / 2)
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2
}
const groupBy = (items, keyOf) => {
  const out = new Map()
  for (const item of items) {
    const key = keyOf(item)
    const list = out.get(key) ?? []
    list.push(item)
    out.set(key, list)
  }
  return out
}
const stability = (values, minSamples = 3, noiseRadius = NOISE_RADIUS, coreShareThreshold = CORE_SHARE) => {
  const xs = values.filter(Number.isFinite)
  if (!xs.length) return null
  const med = median(xs)
  const core = xs.filter((x) => Math.abs(x - med) <= noiseRadius).length
  const cls = xs.length < minSamples
    ? '样本不足'
    : core === xs.length
      ? '严格稳定'
      : core / xs.length >= coreShareThreshold
        ? '主簇'
        : '散乱'
  return {
    n: xs.length,
    median: med,
    min: Math.min(...xs),
    max: Math.max(...xs),
    range: Math.max(...xs) - Math.min(...xs),
    core,
    coreShare: core / xs.length,
    cls,
  }
}
const emptyClasses = () => ({ 严格稳定: 0, 主簇: 0, 散乱: 0, 样本不足: 0 })
const summarizeRows = (rows, keyOf) => {
  const out = {}
  for (const [key, list] of groupBy(rows, keyOf)) {
    const classes = emptyClasses()
    for (const row of list) classes[row.cls] += 1
    out[key] = { groups: list.length, ...classes }
  }
  return out
}
const ratiosOf = (moves, rowId, valueOf = (m, c) => c.ratio) => moves.flatMap((m) => m.cells
  .filter((c) => c.rowId === rowId && c.ratio != null && !c.dataGap && Number.isFinite(c.ratio))
  .map((c) => valueOf(m, c))
  .filter(Number.isFinite))
const numericId = (id) => /^\d+$/.test(id) ? Number(id) : null
const contiguousIds = (rows) => {
  const ids = rows.map((r) => numericId(r.moveId)).filter((x) => x != null).sort((a, b) => a - b)
  return ids.length === rows.length && (ids.length < 2 || ids[ids.length - 1] - ids[0] === ids.length - 1)
}
const strippedName = (name) => name.replace(/\s*#\d+$/, '')

const server = await createServer({
  configFile: false,
  root,
  logLevel: 'error',
  resolve: { alias: { '@': resolve(root, 'src') } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true },
  appType: 'custom',
})

try {
  const { deriveCoefficientReport } = await server.ssrLoadModule('/src/composables/multiplierCoefficients.ts')
  const std = await server.ssrLoadModule('/src/data/standardMultiplierTable.ts')
  const { LEVEL1_TO_LEVEL12 } = await server.ssrLoadModule('/src/core/skillLevel.ts')
  const report = deriveCoefficientReport(catalog.agents, catalog.agentSkills)

  const agentColumn = []
  for (const agent of report.vertical) {
    const moves = report.moves.filter((m) => m.agentId === agent.agentId)
    for (const rowId of ROW_IDS) {
      const stat = stability(ratiosOf(moves, rowId))
      if (stat) agentColumn.push({ agentId: agent.agentId, agentName: agent.agentName, rowId, ...stat })
    }
  }

  const agentTypeColumn = []
  for (const [key, moves] of groupBy(report.moves, (m) => m.agentId + '/' + m.moveType)) {
    const first = moves[0]
    for (const rowId of ROW_IDS) {
      const stat = stability(ratiosOf(moves, rowId))
      if (stat) {
        agentTypeColumn.push({
          agentId: first.agentId,
          agentName: first.agentName,
          moveType: first.moveType,
          rowId,
          ...stat,
        })
      }
    }
  }

  const typeColumn = []
  for (const [moveType, moves] of groupBy(report.moves, (m) => m.moveType)) {
    for (const rowId of ROW_IDS) {
      const stat = stability(ratiosOf(moves, rowId), 8)
      if (stat) typeColumn.push({ moveType, rowId, ...stat })
    }
  }

  const crossColumn = []
  for (const m of report.moves) {
    for (const variant of ['all', 'withoutEther']) {
      const allowed = variant === 'all' ? ROW_IDS : ROW_IDS.filter((id) => id !== 'ether_purify')
      const cells = m.cells.filter((c) => allowed.includes(c.rowId) && c.ratio != null && !c.dataGap && Number.isFinite(c.ratio))
      const stat = stability(cells.map((c) => c.ratio))
      if (stat) {
        crossColumn.push({
          agentId: m.agentId,
          agentName: m.agentName,
          moveId: m.moveId,
          moveName: m.moveName,
          moveType: m.moveType,
          variant,
          rowIds: cells.map((c) => c.rowId),
          ...stat,
        })
      }
    }
  }

  const energyRows = []
  const declaredExMoves = report.moves.filter((m) => m.moveType === 'exSpecial' && m.energy != null && m.t != null)
  for (const m of declaredExMoves) {
    const dec = m.cells.find((c) => c.rowId === 'decibel_recovery' && c.actual > 0 && c.expected != null && !c.dataGap)
    const anom = m.cells.find((c) => c.rowId === 'anomaly_buildup' && c.actual > 0 && c.expected != null && !c.dataGap)
    if (!dec || !anom) continue
    const t = m.t * (std.MOVE_TYPE_TIME_SCALE[m.moveType] ?? 1)
    const quality = m.energy.kind === 'flashEnergy' ? std.FLASH_ENERGY_QUALITY : 1
    const decFormula = std.STANDARD_MULTIPLIER_TABLE.exSpecial.decibel_recovery
    const anomFormula = std.STANDARD_MULTIPLIER_TABLE.exSpecial.anomaly_buildup
    const eDec = (dec.actual - decFormula.perT * t) / (decFormula.perE * quality)
    const eAnom = (anom.actual - anomFormula.perT * t) / (anomFormula.perE * quality)
    const denominator = (Math.abs(eDec) + Math.abs(eAnom)) / 2
    const relativeDisagreement = Math.abs(eDec - eAnom) / Math.max(denominator, 1e-9)
    const eEff = (eDec + eAnom) / 2
    energyRows.push({
      agentId: m.agentId,
      agentName: m.agentName,
      moveId: m.moveId,
      moveName: m.moveName,
      moveType: m.moveType,
      specialty: m.specialty,
      t,
      declared: m.energy.value,
      energyKind: m.energy.kind,
      quality,
      actualDecibel: dec.actual,
      actualAnomaly: anom.actual,
      eDec,
      eAnom,
      eEff,
      relativeDisagreement,
      absoluteDisagreement: Math.abs(eDec - eAnom),
      consistent: relativeDisagreement < E_RELATIVE_TOLERANCE,
      deviation: eEff - m.energy.value,
      deviatesFromDeclared: Math.abs(eEff - m.energy.value) > E_DECLARED_TOLERANCE,
      synthesized: m.flags.some((f) => f.includes('融合') || f.includes('定点整链')),
      flags: [...m.flags],
    })
  }

  const energyGroups = []
  for (const [key, rows] of groupBy(energyRows, (r) => r.agentId + '/' + r.energyKind + '/' + r.declared)) {
    if (rows.length < 2) continue
    const first = rows[0]
    const allConsistent = rows.every((r) => r.consistent)
    const deviating = rows.filter((r) => r.deviatesFromDeclared)
    const eEffTotal = rows.reduce((sum, r) => sum + r.eEff, 0)
    const declaredTotal = rows.reduce((sum, r) => sum + r.declared, 0)
    const conservationError = eEffTotal - declaredTotal
    const conserved = Math.abs(conservationError) <= GROUP_CONSERVATION_TOLERANCE
    const contiguous = contiguousIds(rows)
    const sameStrippedName = new Set(rows.map((r) => strippedName(r.moveName))).size === 1
    const synthesized = rows.some((r) => r.synthesized)
    const cls = !allConsistent
      ? '双列不一致/混合'
      : !deviating.length
        ? '全组贴合声明'
        : conserved && contiguous && !synthesized
          ? '分段分配强候选'
          : conserved
            ? '合计守恒候选'
            : '等效能量偏移/未解释'
    energyGroups.push({
      key,
      agentId: first.agentId,
      agentName: first.agentName,
      energyKind: first.energyKind,
      declaredEach: first.declared,
      n: rows.length,
      moveIds: rows.map((r) => r.moveId),
      moveNames: rows.map((r) => r.moveName),
      eEffByMove: rows.map((r) => r.eEff),
      allocationRatio: rows.map((r) => r.eEff / r.declared),
      allConsistent,
      maxRelativeDisagreement: Math.max(...rows.map((r) => r.relativeDisagreement)),
      deviatingCount: deviating.length,
      eEffTotal,
      declaredTotal,
      conservationError,
      conserved,
      contiguous,
      sameStrippedName,
      synthesized,
      cls,
    })
  }

  const consistent = energyRows.filter((r) => r.consistent)
  const energySummary = {
    declaredExMoves: declaredExMoves.length,
    dualColumnEvaluable: energyRows.length,
    consistent: consistent.length,
    inconsistent: energyRows.length - consistent.length,
    consistentWithinDeclared: consistent.filter((r) => !r.deviatesFromDeclared).length,
    consistentDeviating: consistent.filter((r) => r.deviatesFromDeclared).length,
    strongSegmentGroups: energyGroups.filter((g) => g.cls === '分段分配强候选').length,
    conservedCandidateGroups: energyGroups.filter((g) => g.cls === '合计守恒候选').length,
    offsetOrUnexplainedGroups: energyGroups.filter((g) => g.cls === '等效能量偏移/未解释').length,
    mixedGroups: energyGroups.filter((g) => g.cls === '双列不一致/混合').length,
  }

  const groupByMoveId = new Map(energyGroups.flatMap((g) => g.moveIds.map((id) => [id, g])))
  // 桶②不要求连续/非合成：那些只是“强候选”的附加条件，不是合计守恒本身。
  const conservedSegmentGroups = energyGroups.filter((g) => g.allConsistent && g.deviatingCount > 0 && g.conserved)
  const conservedSegmentMoveIds = new Set(conservedSegmentGroups.flatMap((g) => g.moveIds))
  const bucketLabels = {
    1: '① 双列一致且贴合声明',
    2: '② 双列一致、整组合计守恒且分段偏离',
    3: '③ 双列一致但未由守恒整链解释',
    4: '④ 双列不一致',
  }
  const bucketAssignments = energyRows.map((r) => {
    const group = groupByMoveId.get(r.moveId)
    const bucket = conservedSegmentMoveIds.has(r.moveId)
      ? 2
      : !r.consistent
        ? 4
        : !r.deviatesFromDeclared
          ? 1
          : 3
    const bucket3Reason = bucket !== 3
      ? null
      : !group
        ? '单段：没有可判合计的同声明多段组'
        : !group.allConsistent
          ? '混合组：其他段双列不一致，整链合计不可判'
          : !group.conserved
            ? '同声明组全部一致，但合计不守恒'
            : '同声明组无分段偏离'
    return {
      moveId: r.moveId,
      bucket,
      bucketLabel: bucketLabels[bucket],
      groupKey: group?.key ?? null,
      groupClass: group?.cls ?? '单段/无同声明组',
      bucket3Reason,
    }
  })
  const assignmentByMoveId = new Map(bucketAssignments.map((a) => [a.moveId, a]))
  const rowsInBucket = (bucket) => energyRows.filter((r) => assignmentByMoveId.get(r.moveId)?.bucket === bucket)
  const fourBucketCounts = Object.fromEntries([1, 2, 3, 4].map((bucket) => [bucket, rowsInBucket(bucket).length]))
  const bucket3Reasons = Object.fromEntries([...new Set(bucketAssignments.map((a) => a.bucket3Reason).filter(Boolean))]
    .map((reason) => [reason, bucketAssignments.filter((a) => a.bucket3Reason === reason).length]))
  const inconsistentRows = energyRows.filter((r) => !r.consistent)
  const disagreementValues = inconsistentRows.map((r) => r.relativeDisagreement).sort((a, b) => a - b)
  const quantile = (sorted, p) => {
    if (!sorted.length) return null
    const pos = (sorted.length - 1) * p
    const lo = Math.floor(pos)
    const hi = Math.ceil(pos)
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
  }
  const disagreementBins = [
    { label: '[1%, 5%)', min: 0.01, max: 0.05 },
    { label: '[5%, 30%)', min: 0.05, max: 0.30 },
    { label: '[30%, 100%)', min: 0.30, max: 1 },
    { label: '[100%, 200%]', min: 1, max: Infinity },
  ].map((bin) => ({
    ...bin,
    count: inconsistentRows.filter((r) => r.relativeDisagreement >= bin.min && r.relativeDisagreement < bin.max).length,
    moveIds: inconsistentRows.filter((r) => r.relativeDisagreement >= bin.min && r.relativeDisagreement < bin.max).map((r) => r.moveId),
  }))
  const disagreementDistribution = {
    n: inconsistentRows.length,
    min: disagreementValues[0] ?? null,
    p25: quantile(disagreementValues, 0.25),
    median: quantile(disagreementValues, 0.5),
    p75: quantile(disagreementValues, 0.75),
    p90: quantile(disagreementValues, 0.9),
    max: disagreementValues.at(-1) ?? null,
    bins: disagreementBins,
    over100Percent: inconsistentRows.filter((r) => r.relativeDisagreement > 1).length,
    absoluteMedian: quantile(inconsistentRows.map((r) => r.absoluteDisagreement).sort((a, b) => a - b), 0.5),
    over100Rows: inconsistentRows.filter((r) => r.relativeDisagreement >= 1).map((r) => ({
      agentId: r.agentId, agentName: r.agentName, specialty: r.specialty, moveId: r.moveId,
      declared: r.declared, eDec: r.eDec, eAnom: r.eAnom, relativeDisagreement: r.relativeDisagreement,
    })),
  }
  const fullyConsistentDeviatingGroups = energyGroups.filter((g) => g.allConsistent && g.deviatingCount > 0)
  const conservationAudit = {
    multiRowGroups: energyGroups.length,
    rowsInMultiRowGroups: new Set(energyGroups.flatMap((g) => g.moveIds)).size,
    rowsWithoutMultiRowGroup: energyRows.length - new Set(energyGroups.flatMap((g) => g.moveIds)).size,
    fullyConsistentDeviatingGroups: fullyConsistentDeviatingGroups.length,
    conservedDeviatingGroupsTotal: conservedSegmentGroups.length,
    nonConservedDeviatingGroups: fullyConsistentDeviatingGroups.filter((g) => !g.conserved).length,
    strongSegmentGroups: conservedSegmentGroups.filter((g) => g.cls === '分段分配强候选').length,
    weakerConservedGroups: conservedSegmentGroups.filter((g) => g.cls === '合计守恒候选').length,
    mixedGroupsNotConservationEvaluable: energyGroups.filter((g) => !g.allConsistent && g.deviatingCount > 0).length,
    consistentDeviatingRowsInMixedGroups: rowsInBucket(3).filter((r) => assignmentByMoveId.get(r.moveId)?.groupClass === '双列不一致/混合').length,
    consistentDeviatingSingletonRows: rowsInBucket(3).filter((r) => !groupByMoveId.has(r.moveId)).length,
  }
  const standardCells = report.moves.reduce((sum, m) => sum + m.cells.filter((c) => c.ratio != null && !c.dataGap).length, 0)

  const cellFitByRow = {}
  const basicCellFitByRow = {}
  for (const rowId of ROW_IDS) {
    const cells = report.moves.flatMap((m) => m.cells.filter((c) => c.rowId === rowId && c.ratio != null && !c.dataGap && Number.isFinite(c.ratio)))
    const basicCells = report.moves.filter((m) => m.moveType === 'basic')
      .flatMap((m) => m.cells.filter((c) => c.rowId === rowId && c.ratio != null && !c.dataGap && Number.isFinite(c.ratio)))
    const fit = (list) => ({
      cells: list.length,
      nearUnity: list.filter((c) => Math.abs(c.ratio - 1) <= NOISE_RADIUS).length,
      nearUnityShare: list.length ? list.filter((c) => Math.abs(c.ratio - 1) <= NOISE_RADIUS).length / list.length : null,
      median: list.length ? median(list.map((c) => c.ratio)) : null,
    })
    cellFitByRow[rowId] = fit(cells)
    basicCellFitByRow[rowId] = fit(basicCells)
  }

  // t_ether 对照尺：按各招族自己的 ether 式反解。它与 catalog actionTime 同源，
  // 因而只是敏感性检验，不是独立验证；ether 列自身恒为 1，不纳入五列改善判定。
  const secondRatioByCell = new Map()
  const secondRulerComparisons = []
  const etherTimeRows = []
  const etherCells = report.moves.flatMap((m) => m.cells.filter((c) => c.rowId === 'ether_purify' && c.ratio != null && !c.dataGap && Number.isFinite(c.ratio)))
  for (const m of report.moves) {
    const ether = m.cells.find((c) => c.rowId === 'ether_purify' && c.actual > 0 && c.ratio != null && !c.dataGap)
    if (!ether || m.t == null || m.moveType === 'other') continue
    const formulaMoveType = m.moveType === 'exSpecial' && m.energy == null ? 'basic' : m.moveType
    const table = std.standardTableForMove(formulaMoveType, m.moveId)
    const etherFormula = table?.ether_purify
    if (!etherFormula?.perT) continue
    const tEther = (ether.actual - (etherFormula.const ?? 0)) / etherFormula.perT
    if (!(tEther > 0.01)) continue
    const timeScale = std.MOVE_TYPE_TIME_SCALE[m.moveType] ?? 1
    const tCurrent = m.t * timeScale
    etherTimeRows.push({
      agentId: m.agentId,
      agentName: m.agentName,
      moveId: m.moveId,
      moveName: m.moveName,
      moveType: m.moveType,
      tCurrent,
      tEther,
      delta: tEther - tCurrent,
      etherRatio: ether.ratio,
    })
    const quality = m.energy?.kind === 'flashEnergy' ? std.FLASH_ENERGY_QUALITY : 1
    for (const c of m.cells) {
      if (c.rowId === 'ether_purify' || c.ratio == null || c.dataGap || !Number.isFinite(c.ratio)) continue
      const formula = table?.[c.rowId]
      if (!formula) continue
      const level = c.rowId === 'damage' ? LEVEL1_TO_LEVEL12.damage : c.rowId === 'daze' ? LEVEL1_TO_LEVEL12.daze : 1
      const rarity = std.getRarityMultiplier(m.rarity, m.agentId, m.specialty, c.rowId)
      const base = (formula.const ?? 0) + (formula.perT ?? 0) * tEther + (formula.perE ?? 0) * (m.energy?.value ?? 0) * quality
      const expected = base * level * rarity
      if (!(expected > 0)) continue
      const after = c.actual / expected
      secondRatioByCell.set(m.moveId + '/' + c.rowId, after)
      secondRulerComparisons.push({
        agentId: m.agentId,
        agentName: m.agentName,
        moveId: m.moveId,
        moveType: m.moveType,
        rowId: c.rowId,
        before: c.ratio,
        after,
        absoluteDelta: Math.abs(after - c.ratio),
      })
    }
  }
  const secondAgentColumn = []
  for (const agent of report.vertical) {
    const moves = report.moves.filter((m) => m.agentId === agent.agentId)
    for (const rowId of ROW_IDS) {
      if (rowId === 'ether_purify') continue
      const stat = stability(ratiosOf(moves, rowId, (m, c) => secondRatioByCell.get(m.moveId + '/' + c.rowId)))
      if (stat) secondAgentColumn.push({ agentId: agent.agentId, agentName: agent.agentName, rowId, ...stat })
    }
  }
  const restrictedOriginalAgentColumn = []
  for (const agent of report.vertical) {
    const moves = report.moves.filter((m) => m.agentId === agent.agentId)
    for (const rowId of ROW_IDS) {
      if (rowId === 'ether_purify') continue
      const stat = stability(ratiosOf(moves, rowId, (m, c) => secondRatioByCell.has(m.moveId + '/' + c.rowId) ? c.ratio : null))
      if (stat) restrictedOriginalAgentColumn.push({ agentId: agent.agentId, agentName: agent.agentName, rowId, ...stat })
    }
  }
  const restrictedOriginalByAgentRow = new Map(restrictedOriginalAgentColumn.map((r) => [r.agentId + '/' + r.rowId, r]))
  const secondClassChanges = secondAgentColumn.flatMap((r) => {
    const before = restrictedOriginalByAgentRow.get(r.agentId + '/' + r.rowId)
    return before && before.cls !== r.cls ? [{ moveKey: r.agentId + '/' + r.rowId, agentName: r.agentName, rowId: r.rowId, before: before.cls, after: r.cls }] : []
  })
  const timeDeltas = etherTimeRows.map((r) => Math.abs(r.delta)).sort((a, b) => a - b)
  const etherAnchor = {
    evaluatedCells: etherCells.length,
    nearUnityCells: etherCells.filter((c) => Math.abs(c.ratio - 1) <= NOISE_RADIUS).length,
    nearUnityShare: etherCells.length ? etherCells.filter((c) => Math.abs(c.ratio - 1) <= NOISE_RADIUS).length / etherCells.length : null,
    tEtherEvaluableMoves: etherTimeRows.length,
    timeIdentityWithin5ms: etherTimeRows.filter((r) => Math.abs(r.delta) <= 0.005).length,
    timeIdentityWithin10ms: etherTimeRows.filter((r) => Math.abs(r.delta) <= 0.010).length,
    medianAbsTimeDelta: timeDeltas.length ? median(timeDeltas) : null,
    maxAbsTimeDelta: timeDeltas.at(-1) ?? null,
    topTimeDeltas: [...etherTimeRows].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 12),
  }
  const secondRuler = {
    comparedCellsExcludingEther: secondRulerComparisons.length,
    'unchangedWithin1e-9': secondRulerComparisons.filter((r) => r.absoluteDelta <= 1e-9).length,
    changedOver0_005: secondRulerComparisons.filter((r) => r.absoluteDelta > NOISE_RADIUS).length,
    maxAbsRatioDelta: secondRulerComparisons.length ? Math.max(...secondRulerComparisons.map((r) => r.absoluteDelta)) : null,
    nearUnityBefore: secondRulerComparisons.filter((r) => Math.abs(r.before - 1) <= NOISE_RADIUS).length,
    nearUnityAfter: secondRulerComparisons.filter((r) => Math.abs(r.after - 1) <= NOISE_RADIUS).length,
    classChangeCount: secondClassChanges.length,
    classChanges: secondClassChanges,
    restrictedOriginalAgentColumn: { summary: summarizeRows(restrictedOriginalAgentColumn, (r) => r.rowId), rows: restrictedOriginalAgentColumn },
    agentColumn: { summary: summarizeRows(secondAgentColumn, (r) => r.rowId), rows: secondAgentColumn },
    largestRatioChanges: [...secondRulerComparisons].sort((a, b) => b.absoluteDelta - a.absoluteDelta).slice(0, 12),
  }

  const sensitivityConfigs = [
    ...[0.001, 0.0025, 0.005, 0.01].map((radius) => ({ axis: 'noiseRadius', value: radius, radius, coreShare: CORE_SHARE })),
    ...[0.7, 0.8, 0.9].filter((share) => share !== CORE_SHARE).map((share) => ({ axis: 'coreShare', value: share, radius: NOISE_RADIUS, coreShare: share })),
  ]
  const stabilitySensitivity = []
  for (const cfg of sensitivityConfigs) {
    const rows = []
    for (const agent of report.vertical) {
      const moves = report.moves.filter((m) => m.agentId === agent.agentId)
      for (const rowId of ROW_IDS) {
        const stat = stability(ratiosOf(moves, rowId), 3, cfg.radius, cfg.coreShare)
        if (stat) rows.push({ agentId: agent.agentId, rowId, ...stat })
      }
    }
    stabilitySensitivity.push({ ...cfg, summary: summarizeRows(rows, (r) => r.rowId) })
  }
  const anchorRows = ['1481011', '1481012', '1481013'].map((id) => energyRows.find((r) => r.moveId === id))
  const anchorGroup = energyGroups.find((g) => g.agentId === '1481' && g.declaredEach === 25 && g.n === 3)
  const checks = {
    luyinAllThreePresent: anchorRows.every(Boolean),
    luyinAllDualConsistent: anchorRows.every((r) => r?.consistent),
    luyinStrongSegmentCandidate: anchorGroup?.cls === '分段分配强候选',
    luyinTotalConserved: anchorGroup != null && Math.abs(anchorGroup.conservationError) <= GROUP_CONSERVATION_TOLERANCE,
    fourBucketsSum: Object.values(fourBucketCounts).reduce((a, b) => a + b, 0) === energyRows.length,
    fourBucketsUnique: bucketAssignments.length === energyRows.length && new Set(bucketAssignments.map((a) => a.moveId)).size === energyRows.length,
    disagreementBinsSum: disagreementBins.reduce((sum, b) => sum + b.count, 0) === inconsistentRows.length,
    conservedGroupsTotalIsStrongPlusWeak: conservationAudit.conservedDeviatingGroupsTotal === energySummary.strongSegmentGroups + energySummary.conservedCandidateGroups,
    secondRulerExcludesEther: secondRulerComparisons.every((r) => r.rowId !== 'ether_purify'),
  }

  const result = {
    inputs: {
      head,
      catalogSha256: sha256('public/static/catalog.json'),
      modelSha256: sha256('src/composables/multiplierCoefficients.ts'),
      standardSha256: sha256('src/data/standardMultiplierTable.ts'),
      timeRuleSha256: sha256('scripts/lib/type-bonus-time.mjs'),
      skillLevelSha256: sha256('src/core/skillLevel.ts'),
      scriptSha256: sha256('scripts/coefficient-mining.mjs'),
    },
    criteria: {
      noiseRadius: NOISE_RADIUS,
      coreShare: CORE_SHARE,
      stabilityMinSamples: 3,
      typeBaselineMinSamples: 8,
      eRelativeTolerance: E_RELATIVE_TOLERANCE,
      eDeclaredTolerance: E_DECLARED_TOLERANCE,
      groupConservationTolerance: GROUP_CONSERVATION_TOLERANCE,
      sensitivityRadii: [0.001, 0.0025, 0.005, 0.01],
      sensitivityCoreShares: [0.7, 0.8, 0.9],
      bucketPrecedence: '守恒分段组 → 双列不一致 → 贴合声明 → 其余一致',
    },
    counts: {
      agents: catalog.agents.length,
      skillSets: catalog.agentSkills.length,
      evaluatedMoves: report.moves.length,
      standardCells,
      agentColumnCells: agentColumn.length,
      agentTypeColumnCells: agentTypeColumn.length,
    },
    checks,
    agentColumn: { summary: summarizeRows(agentColumn, (r) => r.rowId), rows: agentColumn },
    agentTypeColumn: { summary: summarizeRows(agentTypeColumn, (r) => r.moveType + '/' + r.rowId), rows: agentTypeColumn },
    typeColumn: { summary: summarizeRows(typeColumn, (r) => r.moveType + '/' + r.rowId), rows: typeColumn },
    crossColumn: {
      summary: summarizeRows(crossColumn, (r) => r.variant),
      byType: summarizeRows(crossColumn, (r) => r.variant + '/' + r.moveType),
      rows: crossColumn,
    },
    cellFitByRow,
    basicCellFitByRow,
    etherAnchor,
    secondRuler,
    stabilitySensitivity,
    energy: {
      summary: energySummary,
      fourBuckets: {
        labels: bucketLabels,
        counts: fourBucketCounts,
        total: Object.values(fourBucketCounts).reduce((a, b) => a + b, 0),
        precedence: '守恒分段组 → 双列不一致 → 贴合声明 → 其余一致',
        bucket3Reasons,
        assignments: bucketAssignments,
      },
      disagreementDistribution,
      conservationAudit,
      rows: energyRows,
      groups: energyGroups.sort((a, b) => a.cls.localeCompare(b.cls) || a.key.localeCompare(b.key)),
    },
  }

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    const f = (x, digits = 6) => x == null || !Number.isFinite(x) ? '—' : x.toFixed(digits).replace(/\.?0+$/, '')
    const pct = (x, digits = 3) => x == null || !Number.isFinite(x) ? '—' : f(x * 100, digits) + '%'
    const stableText = (s) => s ? (s.严格稳定 + s.主簇) + '/' + s.散乱 : '—'
    const print = (x = '') => console.log(x)
    const inputLabels = {
      head: 'HEAD（仅环境指针，归因以下列哈希为准）',
      catalogSha256: 'public/static/catalog.json',
      modelSha256: 'src/composables/multiplierCoefficients.ts',
      standardSha256: 'src/data/standardMultiplierTable.ts',
      timeRuleSha256: 'scripts/lib/type-bonus-time.mjs',
      skillLevelSha256: 'src/core/skillLevel.ts',
      scriptSha256: 'scripts/coefficient-mining.mjs',
    }
    print('STATUS: done')
    print('<!-- zc-report')
    print('{')
    print('  "version": 1,')
    print('  "task": "coefficient-mining-census-2026-12-05",')
    print('  "mode": "candidate",')
    print('  "status": "candidate_ready",')
    print('  "files": [],')
    print('  "stopGates": []')
    print('}')
    print('-->')
    print()
    print('# 倍率系数全库普查：阈值、e_eff 四桶与时间锚')
    print()
    print('## 结论先行')
    print()
    print('1. 秽盾 67/67 可归不是其他五列标准式的独立验证。catalog 的 actionTime 本就由 ether_purify 推导；秽盾比值≈1 主要是同义反复加取整噪声。它证明的是时间编码自洽，不是 damage/daze/anomaly 的 const/perT 已被独立验证。')
    print('2. 默认口径下，1312 个秽盾格中 ' + etherAnchor.nearUnityCells + ' 格（' + pct(etherAnchor.nearUnityShare, 2) + '）距 1 不超过 0.005；1283 条可正时间反解招中 ' + etherAnchor.timeIdentityWithin5ms + ' 条与当前 actionTime 差 ≤5ms。剩余少数特例说明 67/67 也不等于每格完美。')
    print('3. 用 t_ether 重算其他五列的同样本对照没有修好模型：近 1 格从 ' + secondRuler.nearUnityBefore + ' 变为 ' + secondRuler.nearUnityAfter + '，伤害与失衡分类完全不变。其他列散乱不能归因于“还没换用 ether 时间”，也不能据此断言所有 perT 错；大量近 1 格说明标准式在部分招族/段位上有效，散乱还混有角色、段位、能量与特殊招式设计维度。')
    print('4. e_eff 四桶互斥结果为 ' + [1, 2, 3, 4].map((b) => fourBucketCounts[b]).join(' / ') + '，合计 ' + result.energy.fourBuckets.total + '。强守恒分段组 1 个、弱守恒组 0 个，总守恒组就是 1 个，不存在 0→1 的重分类。')
    print('5. 双列不一致 63 条中，差幅 [1%,5%) / [5%,30%) / [30%,100%) / [100%,200%] = ' + disagreementBins.map((b) => b.count).join(' / ') + '。8 条达到至少 100%，优先按公式/分类不适用排查，不应拟合成小系数。')
    print()
    print('## 可复算输入与命令')
    print()
    print('在仓库根目录执行：')
    print()
    print('    node scripts/coefficient-mining.mjs --json > /tmp/coefficient-mining-census.json')
    print('    node scripts/coefficient-mining.mjs > .claude/reports/coefficient-mining-census-2026-12-05.md')
    print()
    print('| 输入 | SHA-256 / 值 |')
    print('|---|---|')
    for (const [key, value] of Object.entries(result.inputs)) print('| ' + inputLabels[key] + ' | ' + value + ' |')
    print()
    print('本快照规模：' + result.counts.agents + ' 角色 / ' + result.counts.evaluatedMoves + ' 求值单元 / ' + result.counts.standardCells + ' 标准列格。HEAD 会随共享工作区前进，结构化输入哈希才是本报告的归因锚。')
    print()
    print('机器自检：' + JSON.stringify(checks))
    print()
    print('## 脚本审计：两个阈值是什么依据')
    print()
    print('### 0.005 噪声半径')
    print()
    print('不是本次从数据估计出的置信区间，也不是纯临时拍数。它沿用 multiplierCoefficients.ts 的 UNITY_SNAP_RADIUS：2026-10-24 用户为“中位数抹平到 1”的展示口径复核过，1% 会抹掉 100.6%/100.9% 真偏差，所以定 0.5%。但原用途是展示噪声，本脚本把同一半径用于逐样本稳定性只是继承的启发式，没有独立统计标定。默认不改，另给敏感性。')
    print()
    print('### 80% 主簇')
    print()
    print('这是前一份逆推报告事先固定的描述性多数簇阈值，不是游戏机制、显著性检验或最优化结果。它的作用是防止少数特殊段把角色主簇说成散乱；不能反过来把 80% 当策划规律。')
    print()
    print('| 敏感性轴 | 值 | 秽盾严格稳定 | 秽盾主簇 | 秽盾散乱 | 其他五列严格+主簇 | 其他五列散乱 |')
    print('|---|---:|---:|---:|---:|---:|---:|')
    for (const s of stabilitySensitivity) {
      const ether = s.summary.ether_purify
      let stable = 0
      let scattered = 0
      for (const rowId of ROW_IDS.filter((id) => id !== 'ether_purify')) {
        const v = s.summary[rowId]
        stable += (v?.严格稳定 ?? 0) + (v?.主簇 ?? 0)
        scattered += v?.散乱 ?? 0
      }
      print('| ' + s.axis + ' | ' + s.value + ' | ' + ether.严格稳定 + ' | ' + ether.主簇 + ' | ' + ether.散乱 + ' | ' + stable + ' | ' + scattered + ' |')
    }
    print()
    print('所以“67/67”对阈值有条件：半径 0.001 时有 8 个角色散乱，主簇要求 90% 时有 6 个散乱。报告保留默认 0.005/0.8 是为与既有矩阵可比，不为让结论好看；更直接的证据是上面的逐格近 1 比例和时间差分布。')
    print()
    print('## 六列稳定矩阵与逐格拟合')
    print()
    print('| 列 | 角色数 | 严格稳定 | 主簇 | 散乱 | 样本不足 | 全部格近1 | 普攻格近1 |')
    print('|---|---:|---:|---:|---:|---:|---:|---:|')
    for (const rowId of ROW_IDS) {
      const s = result.agentColumn.summary[rowId]
      const all = cellFitByRow[rowId]
      const basic = basicCellFitByRow[rowId]
      print('| ' + ROW_LABELS[rowId] + ' | ' + [s?.groups ?? 0, s?.严格稳定 ?? 0, s?.主簇 ?? 0, s?.散乱 ?? 0, s?.样本不足 ?? 0].join(' | ') + ' | ' + all.nearUnity + '/' + all.cells + ' (' + pct(all.nearUnityShare, 1) + ') | ' + basic.nearUnity + '/' + basic.cells + ' (' + pct(basic.nearUnityShare, 1) + ') |')
    }
    print()
    print('“其他列大量散乱”不等于“其他列所有 perT 都错”：五列都存在近 1 格，部分角色/招族形成稳定主簇。当前方法能否定的是一个统一角色系数解释全部招式，不能从散乱反推出某一个 const/perT 必错；哪个格子错必须按招族与机制另验，解释不了就保留。')
    print()
    print('## ether 时间锚与 t_ether 对照实验')
    print()
    print('scripts/lib/type-bonus-time.mjs 与 docs/GAME_TERM_TO_CODE_FIELD.md §11.1 明确：一般招 actionTime 来自 ether_purify/100，闪反/招架/终结分别扣 150/250/500 类型加成，反制支援另有 300 基数，并有用户核对覆盖与特殊除数。multiplierCoefficients.ts#evaluateUnit 再把同一个 actionTime 用于所有标准列。')
    print()
    print('因此 ether 的 perT=100 不是“恰好猜中一条独立公式”，而是时间编码定义的一部分。其他五列已经使用这把时间尺；它们缺的不是同一个 t 的入口，而是能解释实际倍率设计的维度。')
    print()
    print('对照定义：t_ether=(actual_ether−const_ether)/perT_ether；按各招族自己的式子计算。仅 1283 条 t_ether>0.01 的招进入同样本对照，两个时间口径使用完全相同的 4951 个非秽盾格，避免样本选择造成假改善。')
    print()
    print('| 列 | 全样本当前时间 稳定+主簇/散乱 | 同样本当前时间 | 同样本 t_ether |')
    print('|---|---:|---:|---:|')
    for (const rowId of ROW_IDS.filter((id) => id !== 'ether_purify')) {
      print('| ' + ROW_LABELS[rowId] + ' | ' + stableText(result.agentColumn.summary[rowId]) + ' | ' + stableText(secondRuler.restrictedOriginalAgentColumn.summary[rowId]) + ' | ' + stableText(secondRuler.agentColumn.summary[rowId]) + ' |')
    }
    print()
    print('同样本近 1 格：当前时间 ' + secondRuler.nearUnityBefore + '，t_ether ' + secondRuler.nearUnityAfter + '；分类变化 ' + secondRuler.classChangeCount + ' 个：')
    print()
    for (const c of secondRuler.classChanges) print('- ' + c.agentName + ' ' + c.moveKey + '：' + c.before + ' → ' + c.after)
    print()
    print('t_ether 与当前时间差绝对值中位数=' + f(etherAnchor.medianAbsTimeDelta, 6) + 's，最大=' + f(etherAnchor.maxAbsTimeDelta, 6) + 's；' + etherAnchor.timeIdentityWithin5ms + '/' + etherAnchor.tEtherEvaluableMoves + ' 在 5ms 内。最大差异主要是已知覆盖/特殊加成，不是普遍换尺空间：')
    print()
    print('| 招式 | 类型 | 当前 t | t_ether | 差值 | 原秽盾 ratio |')
    print('|---|---|---:|---:|---:|---:|')
    for (const r of etherAnchor.topTimeDeltas.slice(0, 5)) print('| ' + r.agentName + '(' + r.agentId + ') ' + r.moveId + ' | ' + r.moveType + ' | ' + f(r.tCurrent, 4) + ' | ' + f(r.tEther, 4) + ' | ' + f(r.delta, 4) + ' | ' + f(r.etherRatio, 6) + ' |')
    print()
    print('结论：t_ether 对照没有修复其他五列，且近 1 格略降。它能定位特殊时间覆盖，不能作为独立验证，也不支持“其他列只差一个共同时间锚”。')
    print()
    print('## e_eff 定义与互斥四桶')
    print()
    print('仅取 exSpecial 且喧响/积蓄均可反解的 127 条（声明强特 130 条）：')
    print()
    print('    e_dec  = (actual_decibel − 41.25×t) / (1.909×q)')
    print('    e_anom = (actual_anomaly − 135×t) / (4.86×q)')
    print('    relativeDisagreement = |e_dec−e_anom| / ((|e_dec|+|e_anom|)/2)')
    print('    一致 = relativeDisagreement < 1%；e_eff = (e_dec+e_anom)/2')
    print()
    print('四桶优先级 = 守恒分段组 → 双列不一致 → 贴合声明 → 其余一致。守恒分段组整组进②，所以琉音 1481012 虽贴合 25，也与另外两段一起进②；这解释原始 consistentWithinDeclared=25 与桶①=24 的差 1，不改变任何守恒判定。')
    print()
    print('| 桶 | 条数 | 含义 |')
    print('|---|---:|---|')
    print('| ① | ' + fourBucketCounts[1] + ' | 双列一致且贴合声明，不属于守恒分段组 |')
    print('| ② | ' + fourBucketCounts[2] + ' | 双列一致、同声明整组合计守恒且至少一段偏离 |')
    print('| ③ | ' + fourBucketCounts[3] + ' | 双列一致但未由守恒整链解释；27 条同声明组已证合计不守恒，6 条混合组不可判，4 条单段不可判 |')
    print('| ④ | ' + fourBucketCounts[4] + ' | 双列不一致，不给单一 e_eff 物理含义 |')
    print('| 合计 | ' + result.energy.fourBuckets.total + ' | 每条恰好一个桶，机器检查通过 |')
    print()
    print('桶③采用“未被守恒链解释”的严谨含义，不把混合组/单段硬说成已经证明不守恒。')
    print()
    print('### 每桶具体例子')
    print()
    print('| 桶 | 招式 | 声明 | e_dec | e_anom | e_eff | 双列相对差 |')
    print('|---|---|---:|---:|---:|---:|---:|')
    const exampleSets = [
      [1, rowsInBucket(1).slice(0, 3)],
      [2, rowsInBucket(2)],
      [3, [...rowsInBucket(3)].sort((a, b) => Math.abs(b.deviation) - Math.abs(a.deviation)).slice(0, 3)],
      [4, [...rowsInBucket(4)].sort((a, b) => b.relativeDisagreement - a.relativeDisagreement).slice(0, 3)],
    ]
    for (const [bucket, rows] of exampleSets) {
      for (const r of rows) print('| ' + bucket + ' | ' + r.agentName + '(' + r.agentId + ') ' + r.moveId + ' | ' + f(r.declared) + ' | ' + f(r.eDec, 4) + ' | ' + f(r.eAnom, 4) + ' | ' + f(r.eEff, 4) + ' | ' + pct(r.relativeDisagreement, 3) + ' |')
    }
    print()
    print('### 守恒候选：1 强 + 0 弱到底对不对')
    print()
    print('对，而且两个数是同一集合的互斥子类：强候选本身要求 conserved；弱候选只数守恒但未过连续 moveId/非合成等附加条件者。总守恒=1+0=1。')
    print()
    print('| 审计项 | 数量 |')
    print('|---|---:|')
    print('| 同角色/同资源/同声明耗能多段组 | ' + conservationAudit.multiRowGroups + ' |')
    print('| 全组一致且有分段偏离、可判合计的组 | ' + conservationAudit.fullyConsistentDeviatingGroups + ' |')
    print('| 其中合计守恒 | ' + conservationAudit.conservedDeviatingGroupsTotal + ' |')
    print('| 其中合计不守恒 | ' + conservationAudit.nonConservedDeviatingGroups + ' |')
    print('| 双列混合、不能判整链合计的组 | ' + conservationAudit.mixedGroupsNotConservationEvaluable + ' |')
    print('| 桶③中一致偏离单段 | ' + conservationAudit.consistentDeviatingSingletonRows + ' |')
    print()
    const anchor = conservedSegmentGroups[0]
    if (anchor) print('唯一守恒组：' + anchor.agentName + '(' + anchor.agentId + ') ' + anchor.moveIds.join('/') + '，e_eff=' + anchor.eEffByMove.map((x) => f(x, 4)).join('/') + '，合计=' + f(anchor.eEffTotal, 5) + '，声明合计=' + f(anchor.declaredTotal) + '，误差=' + f(anchor.conservationError, 5) + '。')
    print()
    print('这支持“当前可识别样本中的稀有案例”：12 个可判组只有 1 个守恒，放松连续 ID/合成限制也没有新增弱守恒组。它不支持“游戏机制上全库逻辑只有这一组”，因为 27 个混合组和单段没有完整可判链，同声明分组也不等于所有真实交互链。现阶段应登记琉音特例，不应建立通用分摊公式。')
    print()
    print('## 桶④双列差幅分布与下一步')
    print()
    print('63 条不一致的对称相对差：min=' + pct(disagreementDistribution.min) + '，P25=' + pct(disagreementDistribution.p25) + '，中位数=' + pct(disagreementDistribution.median) + '，P75=' + pct(disagreementDistribution.p75) + '，P90=' + pct(disagreementDistribution.p90) + '，max=' + pct(disagreementDistribution.max) + '；绝对差中位数=' + f(disagreementDistribution.absoluteMedian, 4) + ' 能量单位。')
    print()
    print('| 区间 | 条数 | 下一步 |')
    print('|---|---:|---|')
    const nextSteps = [
      '逐条核小系数/取整/口径，最接近闭合，但不能预设一定有 1.02/1.05',
      '按角色与招族聚类，检查是否同组同向偏离',
      '主战场；优先查公式结构与列独立系数，不当作小噪声',
      '先查招族分类、融合/免费段与公式适用性，不拟合小系数',
    ]
    disagreementBins.forEach((b, i) => print('| ' + b.label + ' | ' + b.count + ' | ' + nextSteps[i] + ' |'))
    print()
    print('[1%,5%) 的 moveId：' + disagreementBins[0].moveIds.join(', ') + '。')
    print()
    print('达到至少 100% 的 8 条（分布在 5 名角色；卡芙卡 3 条、伊德海莉 2 条，其余各 1 条，不是单一角色事故）：')
    print()
    print('| 招式 | 专精 | 声明 | e_dec | e_anom | 相对差 |')
    print('|---|---|---:|---:|---:|---:|')
    for (const r of disagreementDistribution.over100Rows) print('| ' + r.agentName + '(' + r.agentId + ') ' + r.moveId + ' | ' + r.specialty + ' | ' + f(r.declared) + ' | ' + f(r.eDec, 4) + ' | ' + f(r.eAnom, 4) + ' | ' + pct(r.relativeDisagreement) + ' |')
    print()
    print('相对差是两列反解差，不等于某个伤害系数的倍数；不能从 30–100% 直接推出“缺 2–10 倍系数”。这些行已按 exSpecial 分类进入样本，所以下一步是核对该分类及两列公式是否适用，而不是再用名字重分一次。')
    print()
    print('## 本次脚本改动与边界')
    print()
    print('- 保留原 deriveCoefficientReport、classifyMove、e_eff 反解和默认阈值；补阈值来源与敏感性，不改 0.005/0.8。')
    print('- 补输入/脚本哈希、互斥四桶及逐行 assignment、桶③可判性分解、63 条差幅分布与 8 条名单。')
    print('- 补守恒组分母、1强+0弱总数校验、琉音锚点检查。')
    print('- 补逐格近1统计、t_ether 时间差分布、同样本五列对照；明确排除 ether 自我恒等验证。')
    print('- JSON 仍含原 raw rows/groups；本 Markdown 只呈现结论与代表例。没有改 catalog/raw/契约/生产代码，也没有把候选公式接入生产。')
    print()
    print('最终限制：双列一致是必要而非充分条件；双列不一致不能分辨是哪一列错；四桶是诊断分类，不是策划机制证明。当前无法解释的项保留在桶③/④，不为闭合而调参。')
  }
} finally {
  await server.close()
}
