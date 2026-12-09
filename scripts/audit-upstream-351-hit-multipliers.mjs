#!/usr/bin/env node
/**
 * 上游 3.5.1 replay 的逐击乘区恒等式诊断；不是独立 per-hit evaluator。
 * 只连接同一包内 seq+身份键，不读 config 补逐行缺测，不写 /mnt/f。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { closeTsModules, loadTsModule } from './lib/ts-modules.mjs'

export const DEFAULT_ROOT = '/mnt/f/zzz_upgrade/_reverse_engineering/_scratch/upstream-replay-packs/readiness-all'
export const USAGE = 'node scripts/audit-upstream-351-hit-multipliers.mjs [--root <readiness-all>] [--json]'
export const FP_ABS_TOLERANCE = 1e-9
export const FP_REL_TOLERANCE = 1e-12
export const BUCKET_EDGES = Object.freeze([0, 1e-12, 1e-9, 1e-6, 1e-3, 1])
const STANDARD_ELEMENTS = Object.freeze(['Physical', 'Fire', 'Ice', 'Electric', 'Ether', 'Wind'])
const SAMPLE_LIMIT = 5
const GROUP_LIMIT = 50

const SOURCE_REQUIREMENTS = Object.freeze([
  { file: 'src/core/damageMultipliers.ts', snippets: [
    'const effectiveDef = Math.max(0, enemyDefense * (1 - penRatio / 100) * (1 - enemyDefReduction / 100) - totalPenFlat)',
    'const multiplier = LEVEL_COEFF_60 / (LEVEL_COEFF_60 + effectiveDef)',
    'const effectiveRes = baseResistance - resReduction - resIgnore',
  ] },
  { file: 'src/core/damage.ts', snippets: [
    'const dmgBonusMult = 1 + totalDmgBonus / 100',
    'return { multiplier: 1 + critDmg / 100, label:',
    'const dmgTakenMult = 1 + dmgTaken / 100',
    'const profMult = anomalyProf / 100',
  ] },
  { file: 'src/core/anomalyPool/helpers.ts', snippets: [
    'const afterLevel = afterDef * LEVEL_MULT_60',
  ] },
])

/** 直接恒等式逐字锚定生产源码；锚漂移时拒绝出数。 */
export function verifyFormulaAnchors(root) {
  const checked = []
  const missing = []
  for (const requirement of SOURCE_REQUIREMENTS) {
    const source = readFileSync(join(root, requirement.file), 'utf8')
    for (const snippet of requirement.snippets) {
      if (!source.includes(snippet)) missing.push({ file: requirement.file, snippet })
      else checked.push({ file: requirement.file, snippet })
    }
  }
  if (missing.length) throw new Error('生产公式锚点漂移：' + JSON.stringify(missing))
  return checked
}

export function parseArgs(argv) {
  if (argv.includes('--help') || argv.includes('-h')) return { help: true, root: DEFAULT_ROOT, json: false }
  let root = DEFAULT_ROOT
  let json = false
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--json') json = true
    else if (arg === '--root') {
      const value = argv[++index]
      if (!value || value.startsWith('--')) throw new Error(USAGE)
      root = value
    } else throw new Error(USAGE)
  }
  return { help: false, root: resolve(root), json }
}

const finite = value => typeof value === 'number' && Number.isFinite(value)
const missing = value => value === null || value === undefined
const elementOf = row => String(row.element ?? '').trim().toLowerCase()
const targetOf = row => String(row.target ?? '').trim()
const q = value => String(Number(value.toFixed(9)))
const scalar = value => value && typeof value === 'object' && 'value' in value ? value.value : value

function identityKey(row, kind) {
  if (!Number.isInteger(row.seq)) return null
  const identity = kind === 'defense' ? targetOf(row) : elementOf(row)
  return identity ? String(row.seq) + '|' + identity : null
}

function indexKeys(rows, kind) {
  const map = new Map()
  let invalidIdentityRows = 0
  for (const row of rows) {
    const key = identityKey(row, kind)
    if (key === null) { invalidIdentityRows++; continue }
    const list = map.get(key) ?? []
    list.push(row)
    map.set(key, list)
  }
  return { map, invalidIdentityRows }
}

/** 只接受每侧都唯一的 seq+target/element；禁止数组下标对齐。 */
function joinRows(hits, diagnosticRows, kind) {
  const hitIndex = indexKeys(hits, kind)
  const rowIndex = indexKeys(diagnosticRows, kind)
  const joined = []
  let hitDuplicateKeys = 0
  let diagnosticDuplicateKeys = 0
  let hitRowsInDuplicateKeys = 0
  let diagnosticRowsInDuplicateKeys = 0
  let diagnosticRowsMissingHit = 0
  let hitRowsMissingDiagnostic = 0
  let ambiguousHitRows = 0
  let ambiguousDiagnosticRows = 0
  for (const rows of hitIndex.map.values()) {
    if (rows.length > 1) { hitDuplicateKeys++; hitRowsInDuplicateKeys += rows.length }
  }
  for (const rows of rowIndex.map.values()) {
    if (rows.length > 1) { diagnosticDuplicateKeys++; diagnosticRowsInDuplicateKeys += rows.length }
  }
  for (const [key, rows] of rowIndex.map) {
    const other = hitIndex.map.get(key) ?? []
    if (other.length === 0) diagnosticRowsMissingHit += rows.length
    if (rows.length === 1 && other.length === 1) joined.push({ hit: other[0], row: rows[0] })
    else if (rows.length > 0 && other.length > 0) {
      ambiguousHitRows += other.length
      ambiguousDiagnosticRows += rows.length
    }
  }
  for (const [key, rows] of hitIndex.map) if (!rowIndex.map.has(key)) hitRowsMissingDiagnostic += rows.length
  joined.sort((a, b) => a.hit.seq - b.hit.seq || String(a.hit.target).localeCompare(String(b.hit.target)))
  return {
    kind, joined,
    stats: {
      totalHitRows: hits.length,
      totalDiagnosticRows: diagnosticRows.length,
      joinedRows: joined.length,
      invalidHitIdentityRows: hitIndex.invalidIdentityRows,
      invalidDiagnosticIdentityRows: rowIndex.invalidIdentityRows,
      hitDuplicateKeys,
      diagnosticDuplicateKeys,
      hitRowsInDuplicateKeys,
      diagnosticRowsInDuplicateKeys,
      diagnosticRowsMissingHit,
      hitRowsMissingDiagnostic,
      ambiguousHitRows,
      ambiguousDiagnosticRows,
    },
  }
}

const field = (key, path, get) => ({ key, path, get })
const newCoverage = (totalRows, joinedRows) => ({
  totalRows, joinedRows, unjoinedRows: totalRows - joinedRows,
  finite: 0, missing: 0, invalid: 0, excluded: 0,
})

function newMetricData(spec, totalRows, joinedRows) {
  return {
    ...spec,
    totalRows, joinedRows,
    coverage: Object.fromEntries(spec.fields.map(f => [f.path, newCoverage(totalRows, joinedRows)])),
    evaluatedRows: 0,
    excludedRows: 0,
    exclusionReasons: {},
    values: [],
    relatives: [],
    samples: [],
    groups: new Map(),
  }
}

function increment(object, key, amount = 1) {
  object[key] = (object[key] ?? 0) + amount
}

function attributionFor(name, pair, residual) {
  if (name === 'defense.effectiveDef') return 'effectiveDefDelta=' + q(residual)
  if (name === 'defense.penRatioMultiplier') return 'penRatioPct=' + q(pair.hit.multipliers.pen_ratio_pct)
  if (name === 'defense.multiplierFromEffectiveDef') return 'effectiveDef=' + q(pair.row.effectiveDef)
  if (name === 'defense.multiplierFromInputs') {
    return 'enemyDef=' + q(pair.row.enemyDef) + ';defReduction=' + q(pair.row.defReduction)
      + ';penRatioPct=' + q(pair.hit.multipliers.pen_ratio_pct) + ';flatPen=' + q(pair.hit.multipliers.flat_pen)
  }
  if (name === 'resistance.multiplier') return 'impliedEnemyResDeltaPct=' + q(-100 * residual)
  if (name === 'damageBonus.multiplier') return 'damageBonusDeltaPct=' + q(100 * residual)
  if (name === 'crit.multiplier') return 'critDamageDeltaPct=' + q(100 * residual)
  if (name === 'anomalyProficiency.multiplier') return 'anomalyProficiencyDelta=' + q(100 * residual)
  if (name === 'anomalyLevel.at60') return 'attackerLevel=' + q(pair.hit.attacker_level)
  if (name === 'damageTaken.multiplier') return 'damageTakenDeltaPct=' + q(100 * residual)
  return 'unclassified-residual'
}

function addSample(data, sample) {
  data.samples.push(sample)
  data.samples.sort((a, b) => b.absoluteResidual - a.absoluteResidual || String(a.run).localeCompare(String(b.run)) || a.seq - b.seq)
  if (data.samples.length > SAMPLE_LIMIT) data.samples.length = SAMPLE_LIMIT
}

function addGroup(data, pair, sample, attribution) {
  const element = String(pair.hit.element ?? 'unknown')
  const key = sample.run + '|' + element + '|' + attribution
  const group = data.groups.get(key) ?? {
    run: sample.run, element, attribution, count: 0, residualSum: 0, maxAbs: 0, sample,
  }
  group.count++
  group.residualSum += sample.residual
  if (group.maxAbs < sample.absoluteResidual) { group.maxAbs = sample.absoluteResidual; group.sample = sample }
  data.groups.set(key, group)
}

function observeMetric(data, pairs, run) {
  for (const pair of pairs) {
    const values = {}
    let complete = true
    for (const f of data.fields) {
      const raw = f.get(pair)
      const coverage = data.coverage[f.path]
      if (finite(raw)) { coverage.finite++; values[f.key] = raw }
      else {
        complete = false
        if (missing(raw)) { coverage.missing++; increment(data.exclusionReasons, 'missing:' + f.path) }
        else { coverage.invalid++; increment(data.exclusionReasons, 'invalid:' + f.path) }
      }
    }
    if (!complete) { data.excludedRows++; continue }
    if (data.eligible && !data.eligible(pair, values)) {
      data.excludedRows++
      increment(data.exclusionReasons, data.ineligibleReason ?? 'not-applicable')
      continue
    }
    const result = data.evaluate(pair, values)
    if (!result || !finite(result.observed) || !finite(result.predicted)) {
      data.excludedRows++
      increment(data.exclusionReasons, 'formula-or-observation-nonfinite')
      continue
    }
    const residual = result.observed - result.predicted
    const absoluteResidual = Math.abs(residual)
    const relativeResidual = absoluteResidual / Math.max(1, Math.abs(result.observed), Math.abs(result.predicted))
    const sample = {
      run, seq: pair.hit.seq, field: result.field,
      observed: result.observed, predicted: result.predicted, residual,
      absoluteResidual, relativeResidual,
      target: pair.hit.target ?? null, element: pair.hit.element ?? null,
    }
    data.evaluatedRows++
    data.values.push(residual)
    data.relatives.push(relativeResidual)
    addSample(data, sample)
    const fp = residual !== 0 && (absoluteResidual <= FP_ABS_TOLERANCE || relativeResidual <= FP_REL_TOLERANCE)
    if (residual !== 0 && !fp) addGroup(data, pair, sample, attributionFor(data.name, pair, residual))
  }
  for (const coverage of Object.values(data.coverage)) coverage.excluded = coverage.missing + coverage.invalid
}

function quantile(sorted, probability) {
  if (!sorted.length) return null
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(probability * sorted.length) - 1))]
}

function buckets(values) {
  const counts = BUCKET_EDGES.map(() => 0)
  let above = 0
  for (const value of values) {
    if (value === 0) { counts[0]++; continue }
    let placed = false
    for (let index = 1; index < BUCKET_EDGES.length; index++) {
      if (value <= BUCKET_EDGES[index]) { counts[index]++; placed = true; break }
    }
    if (!placed) above++
  }
  const rows = BUCKET_EDGES.map((edge, index) => ({
    bucket: index === 0 ? 'exact=0' : '(0,' + edge + ']',
    count: counts[index],
  }))
  rows.push({ bucket: '>1', count: above })
  return rows
}

function finalizeMetric(data) {
  const signed = [...data.values].sort((a, b) => a - b)
  const absolute = data.values.map(Math.abs).sort((a, b) => a - b)
  const relative = [...data.relatives].sort((a, b) => a - b)
  let exact = 0
  let floatingTolerance = 0
  let systematicNonZero = 0
  for (const residual of data.values) if (residual === 0) exact++
  for (let index = 0; index < data.values.length; index++) {
    const residual = data.values[index]
    if (residual === 0) continue
    if (Math.abs(residual) <= FP_ABS_TOLERANCE || data.relatives[index] <= FP_REL_TOLERANCE) floatingTolerance++
    else systematicNonZero++
  }
  const groups = [...data.groups.values()].map(group => ({
    ...group, meanResidual: group.residualSum / group.count,
  })).sort((a, b) => b.count - a.count || b.maxAbs - a.maxAbs || a.run.localeCompare(b.run))
  return {
    name: data.name,
    status: data.evaluatedRows > 0 ? 'evaluated' : 'notEvaluated',
    notEvaluatedReason: data.evaluatedRows > 0 ? null : data.notEvaluatedReason,
    formula: data.formula,
    anchor: data.anchor,
    totalRows: data.totalRows,
    joinedRows: data.joinedRows,
    unjoinedRows: data.totalRows - data.joinedRows,
    evaluatedRows: data.evaluatedRows,
    excludedRows: data.excludedRows,
    exclusionReasons: data.exclusionReasons,
    fields: data.coverage,
    residual: {
      count: data.values.length,
      exact,
      nonExact: data.values.length - exact,
      floatingTolerance,
      systematicNonZero,
      medianAbs: quantile(absolute, 0.5),
      p95Abs: quantile(absolute, 0.95),
      p99Abs: quantile(absolute, 0.99),
      maxAbs: absolute.length ? absolute[absolute.length - 1] : null,
      medianSigned: quantile(signed, 0.5),
      relativeP95: quantile(relative, 0.95),
      absoluteBuckets: buckets(absolute),
      relativeBuckets: buckets(relative),
    },
    samples: data.samples,
    attributionGroupCount: groups.length,
    attributionGroups: groups.slice(0, GROUP_LIMIT),
  }
}

function defenseDetail(values, formulas) {
  return formulas.defenseMultiplierDetail(
    values.enemyDef, values.defReduction, values.enemyDefFlatReduction, values.penRatioPct, values.flatPen,
  )
}

function metricSpecs(formulas) {
  return [
    {
      name: 'defense.penRatioMultiplier', join: 'defense',
      formula: 'penRatioMultiplier = 1 - penRatioPct / 100',
      anchor: 'src/core/damageMultipliers.ts#defenseMultiplierDetail：(1 - penRatio / 100)',
      fields: [
        field('observed', 'defRow.penRatioMultiplier', p => p.row.penRatioMultiplier),
        field('penRatioPct', 'hit.multipliers.pen_ratio_pct', p => p.hit.multipliers?.pen_ratio_pct),
      ],
      evaluate: (_p, v) => ({ observed: v.observed, predicted: 1 - v.penRatioPct / 100, field: 'defRow.penRatioMultiplier' }),
    },
    {
      name: 'defense.effectiveDef', join: 'defense',
      formula: 'repository defenseMultiplierDetail(...).effectiveDef；全部五个输入均须实测',
      anchor: 'src/core/damageMultipliers.ts#defenseMultiplierDetail',
      notEvaluatedReason: 'hit.source.upstream.enemy_def_flat_reduction 未采集；禁止把 enemyDefFlatReduction 补 0',
      fields: [
        field('observed', 'defRow.effectiveDef', p => p.row.effectiveDef),
        field('enemyDef', 'defRow.enemyDef', p => p.row.enemyDef),
        field('defReduction', 'defRow.defReduction', p => p.row.defReduction),
        field('enemyDefFlatReduction', 'hit.source.upstream.enemy_def_flat_reduction', p => p.hit.source?.upstream?.enemy_def_flat_reduction),
        field('penRatioPct', 'hit.multipliers.pen_ratio_pct', p => p.hit.multipliers?.pen_ratio_pct),
        field('flatPen', 'hit.multipliers.flat_pen', p => p.hit.multipliers?.flat_pen),
      ],
      evaluate: (_p, v) => ({ observed: v.observed, predicted: defenseDetail(v, formulas).effectiveDef, field: 'defRow.effectiveDef' }),
    },
    {
      name: 'defense.multiplierFromEffectiveDef', join: 'defense',
      formula: 'defMultiplier = LEVEL_COEFF_60 / (LEVEL_COEFF_60 + effectiveDef)',
      anchor: 'src/core/damageMultipliers.ts#defenseMultiplierDetail：const multiplier = LEVEL_COEFF_60 / (LEVEL_COEFF_60 + effectiveDef)',
      fields: [
        field('observed', 'hit.multipliers.def_multiplier', p => p.hit.multipliers?.def_multiplier),
        field('effectiveDef', 'defRow.effectiveDef', p => p.row.effectiveDef),
      ],
      evaluate: (_p, v) => ({ observed: v.observed, predicted: formulas.LEVEL_COEFF_60 / (formulas.LEVEL_COEFF_60 + v.effectiveDef), field: 'hit.multipliers.def_multiplier' }),
    },
    {
      name: 'defense.multiplierFromInputs', join: 'defense',
      formula: 'repository defenseMultiplierDetail(...).multiplier；全部五个输入均须实测',
      anchor: 'src/core/damageMultipliers.ts#defenseMultiplierDetail',
      notEvaluatedReason: 'hit.source.upstream.enemy_def_flat_reduction 未采集；禁止把 enemyDefFlatReduction 补 0',
      fields: [
        field('observed', 'hit.multipliers.def_multiplier', p => p.hit.multipliers?.def_multiplier),
        field('enemyDef', 'defRow.enemyDef', p => p.row.enemyDef),
        field('defReduction', 'defRow.defReduction', p => p.row.defReduction),
        field('enemyDefFlatReduction', 'hit.source.upstream.enemy_def_flat_reduction', p => p.hit.source?.upstream?.enemy_def_flat_reduction),
        field('penRatioPct', 'hit.multipliers.pen_ratio_pct', p => p.hit.multipliers?.pen_ratio_pct),
        field('flatPen', 'hit.multipliers.flat_pen', p => p.hit.multipliers?.flat_pen),
      ],
      evaluate: (_p, v) => ({ observed: v.observed, predicted: defenseDetail(v, formulas).multiplier, field: 'hit.multipliers.def_multiplier' }),
    },
    {
      name: 'resistance.multiplier', join: 'resistance',
      formula: 'repository resistanceMultiplierDetail(enemyResPct, resReduction, resIgnorePct).multiplier；三项均须实测',
      anchor: 'src/core/damageMultipliers.ts#resistanceMultiplierDetail；src/core/damage.ts#calcDirectDamage',
      notEvaluatedReason: 'hit.source.upstream.res_reduction_pct 未采集；禁止把 resReduction 补 0，也不由 resMultiplier 反推',
      fields: [
        field('observed', 'resRow.resMultiplier', p => p.row.resMultiplier),
        field('enemyResPct', 'resRow.enemyResPct', p => p.row.enemyResPct),
        field('resReduction', 'hit.source.upstream.res_reduction_pct', p => p.hit.source?.upstream?.res_reduction_pct),
        field('resIgnorePct', 'hit.source.upstream.res_ignore_pct', p => p.hit.source?.upstream?.res_ignore_pct),
      ],
      evaluate: (_p, v) => ({ observed: v.observed, predicted: formulas.resistanceMultiplierDetail(v.enemyResPct, v.resReduction, v.resIgnorePct).multiplier, field: 'resRow.resMultiplier' }),
    },
    {
      name: 'damageBonus.multiplier', join: 'resistance',
      formula: 'dmgBonusMultiplier = 1 + dmgBonusPct / 100',
      anchor: 'src/core/damage.ts#calcDirectDamage：const dmgBonusMult = 1 + totalDmgBonus / 100',
      fields: [
        field('observed', 'hit.multipliers.dmg_bonus_multiplier', p => p.hit.multipliers?.dmg_bonus_multiplier),
        field('dmgBonusPct', 'hit.source.upstream.dmg_bonus_pct', p => p.hit.source?.upstream?.dmg_bonus_pct),
      ],
      evaluate: (_p, v) => ({ observed: v.observed, predicted: 1 + v.dmgBonusPct / 100, field: 'hit.multipliers.dmg_bonus_multiplier' }),
    },
    {
      name: 'crit.multiplier', join: 'resistance',
      formula: '仅 crit=Yes：critMultiplier = 1 + critDmgPct / 100',
      anchor: 'src/core/damage.ts#calcCritMultiplier：return { multiplier: 1 + critDmg / 100',
      fields: [
        field('observed', 'hit.multipliers.crit_multiplier', p => p.hit.multipliers?.crit_multiplier),
        field('critDmgPct', 'hit.source.upstream.crit_dmg_pct', p => p.hit.source?.upstream?.crit_dmg_pct),
      ],
      eligible: p => p.hit.crit === 'Yes',
      ineligibleReason: 'not-applicable:crit!=Yes（其他伤害族/非暴击倍率不套普通直伤暴击）',
      evaluate: (p, v) => ({ observed: v.observed, predicted: p.hit.crit === 'Yes' ? 1 + v.critDmgPct / 100 : 1, field: 'hit.multipliers.crit_multiplier' }),
    },
    {
      name: 'anomalyProficiency.multiplier', join: 'resistance',
      formula: 'anomalyProficiencyMultiplier = anomalyProficiency / 100',
      anchor: 'src/core/damage.ts#calcAnomalyDamage：const profMult = anomalyProf / 100',
      fields: [
        field('observed', 'hit.multipliers.anomaly_proficiency_multiplier', p => p.hit.multipliers?.anomaly_proficiency_multiplier),
        field('anomalyProficiency', 'hit.source.upstream.anomaly_proficiency', p => p.hit.source?.upstream?.anomaly_proficiency),
      ],
      evaluate: (_p, v) => ({ observed: v.observed, predicted: v.anomalyProficiency / 100, field: 'hit.multipliers.anomaly_proficiency_multiplier' }),
    },
    {
      name: 'anomalyLevel.at60', join: 'resistance',
      formula: 'attackerLevel=60 时 levelMultiplier = LEVEL_MULT_60',
      anchor: 'src/core/anomalyPool/helpers.ts#calcAnomalyMass：const afterLevel = afterDef * LEVEL_MULT_60',
      fields: [
        field('observed', 'hit.multipliers.level_multiplier', p => p.hit.multipliers?.level_multiplier),
        field('attackerLevel', 'hit.attacker_level', p => p.hit.attacker_level),
      ],
      eligible: (_p, v) => v.attackerLevel === 60,
      ineligibleReason: 'not-applicable:attackerLevel!=60',
      evaluate: (_p, v) => ({ observed: v.observed, predicted: formulas.LEVEL_MULT_60, field: 'hit.multipliers.level_multiplier' }),
    },
    {
      name: 'damageTaken.multiplier', join: 'resistance',
      formula: 'damageTakenMultiplier = 1 + enemyDamageTakenPct / 100',
      anchor: 'src/core/damage.ts#calcDirectDamage：const dmgTakenMult = 1 + dmgTaken / 100',
      notEvaluatedReason: 'hit.source.upstream.enemy_damage_taken_pct 缺测；不把 dmg_taken_multiplier=1 反推成 0%',
      fields: [
        field('observed', 'hit.multipliers.dmg_taken_multiplier', p => p.hit.multipliers?.dmg_taken_multiplier),
        field('enemyDamageTakenPct', 'hit.source.upstream.enemy_damage_taken_pct', p => p.hit.source?.upstream?.enemy_damage_taken_pct),
      ],
      evaluate: (_p, v) => ({ observed: v.observed, predicted: 1 + v.enemyDamageTakenPct / 100, field: 'hit.multipliers.dmg_taken_multiplier' }),
    },
  ]
}

function collectPack(input, formulas) {
  const replay = input.replay ?? {}
  const hits = Array.isArray(replay.hits) ? replay.hits : []
  const observed = replay.enemy?.observed ?? {}
  const defRows = Array.isArray(observed.defReductionPerRowFull) ? observed.defReductionPerRowFull : []
  const resRows = Array.isArray(observed.resistancePerRow) ? observed.resistancePerRow : []
  const defense = joinRows(hits, defRows, 'defense')
  const resistance = joinRows(hits, resRows, 'resistance')
  const elementCounts = {}
  for (const hit of hits) if (hit.element) increment(elementCounts, String(hit.element))
  const enemyDefMissingRows = defense.joined.filter(pair => missing(pair.row.enemyDef)).length
  const enemyDefInvalidRows = defense.joined.filter(pair => !missing(pair.row.enemyDef) && !finite(pair.row.enemyDef)).length
  const metrics = metricSpecs(formulas).map(spec => {
    const joined = spec.join === 'defense' ? defense.joined : resistance.joined
    const data = newMetricData(spec, hits.length, joined.length)
    observeMetric(data, joined, input.run)
    return data
  })
  return {
    run: input.run,
    configDefense: scalar(input.config?.EnemyConfig?.defense),
    totalHitRows: hits.length,
    defRows: defRows.length,
    resRows: resRows.length,
    enemyDefMissingRows,
    enemyDefInvalidRows,
    joins: { defense: defense.stats, resistance: resistance.stats },
    elementCounts,
    unobservedElements: STANDARD_ELEMENTS.filter(element => !elementCounts[element]),
    finiteStunMultipliers: hits.filter(hit => finite(hit.multipliers?.stun_multiplier)).length,
    metrics,
  }
}

export function auditPack(input, formulas) {
  const data = collectPack(input, formulas)
  return { ...data, metrics: Object.fromEntries(data.metrics.map(metric => [metric.name, finalizeMetric(metric)])) }
}

function mergeJoin(a, b) {
  for (const [key, value] of Object.entries(b)) if (typeof value === 'number') a[key] = (a[key] ?? 0) + value
  return a
}

function mergeMetricData(target, source) {
  target.totalRows += source.totalRows
  target.joinedRows += source.joinedRows
  target.evaluatedRows += source.evaluatedRows
  target.excludedRows += source.excludedRows
  for (const [key, value] of Object.entries(source.exclusionReasons)) increment(target.exclusionReasons, key, value)
  for (const [path, coverage] of Object.entries(source.coverage)) {
    const into = target.coverage[path]
    for (const [key, value] of Object.entries(coverage)) into[key] += value
  }
  target.values.push(...source.values)
  target.relatives.push(...source.relatives)
  for (const sample of source.samples) addSample(target, sample)
  for (const [key, group] of source.groups) {
    const into = target.groups.get(key) ?? { ...group }
    if (target.groups.has(key)) {
      into.count += group.count
      into.residualSum += group.residualSum
      if (into.maxAbs < group.maxAbs) { into.maxAbs = group.maxAbs; into.sample = group.sample }
    }
    target.groups.set(key, into)
  }
  return target
}

export function discoverReplayPacks(root) {
  const packs = []
  const walk = (directory, depth) => {
    if (depth > 6) return
    const entries = readdirSync(directory, { withFileTypes: true })
    const names = new Set(entries.map(entry => entry.name))
    if (names.has('calculator-config.json') && names.has('calculator-replay.json')) {
      const run = basename(directory) === 'pack' ? basename(dirname(directory)) : basename(directory)
      packs.push({ run, packDir: directory, relativePackDir: relative(root, directory) })
      return
    }
    for (const entry of entries) if (entry.isDirectory()) walk(join(directory, entry.name), depth + 1)
  }
  walk(root, 0)
  packs.sort((a, b) => a.relativePackDir.localeCompare(b.relativePackDir))
  const runs = new Set()
  for (const pack of packs) {
    if (runs.has(pack.run)) throw new Error('包内 run 身份重复：' + pack.run)
    runs.add(pack.run)
  }
  return packs
}

function summarizePack(data) {
  return {
    run: data.run,
    totalHitRows: data.totalHitRows,
    defRows: data.defRows,
    resRows: data.resRows,
    enemyDefMissingRows: data.enemyDefMissingRows,
    enemyDefInvalidRows: data.enemyDefInvalidRows,
    configDefense: data.configDefense ?? null,
    joins: data.joins,
    observedElements: Object.keys(data.elementCounts).sort(),
    unobservedElements: data.unobservedElements,
    finiteStunMultipliers: data.finiteStunMultipliers,
    metrics: Object.fromEntries(data.metrics.map(metric => {
      const result = finalizeMetric(metric)
      return [metric.name, {
        evaluatedRows: result.evaluatedRows,
        excludedRows: result.excludedRows,
        exact: result.residual.exact,
        systematicNonZero: result.residual.systematicNonZero,
        maxAbs: result.residual.maxAbs,
      }]
    })),
  }
}

export function auditDirectory(root, formulas) {
  const discovered = discoverReplayPacks(root)
  const readErrors = []
  const packs = []
  const totals = {
    packCount: discovered.length, hits: 0, defRows: 0, resRows: 0,
    configDefenseNullPacks: 0, configDefenseFinitePacks: 0, configDefenseInvalidPacks: 0,
    enemyDefMissingRows: 0, enemyDefInvalidRows: 0, enemyDefMissingRowsInConfigDefenseNullPacks: 0,
  }
  let joins = { defense: {}, resistance: {} }
  let aggregateMetrics = []
  const elementCounts = {}
  let finiteStunMultipliers = 0
  for (const pack of discovered) {
    try {
      const config = JSON.parse(readFileSync(join(pack.packDir, 'calculator-config.json'), 'utf8'))
      const replay = JSON.parse(readFileSync(join(pack.packDir, 'calculator-replay.json'), 'utf8'))
      const data = collectPack({ run: pack.run, config, replay }, formulas)
      packs.push(summarizePack(data))
      totals.hits += data.totalHitRows
      totals.defRows += data.defRows
      totals.resRows += data.resRows
      totals.enemyDefMissingRows += data.enemyDefMissingRows
      totals.enemyDefInvalidRows += data.enemyDefInvalidRows
      if (data.configDefense === null || data.configDefense === undefined) {
        totals.configDefenseNullPacks++
        totals.enemyDefMissingRowsInConfigDefenseNullPacks += data.enemyDefMissingRows
      }
      else if (finite(data.configDefense)) totals.configDefenseFinitePacks++
      else totals.configDefenseInvalidPacks++
      mergeJoin(joins.defense, data.joins.defense)
      mergeJoin(joins.resistance, data.joins.resistance)
      finiteStunMultipliers += data.finiteStunMultipliers
      for (const [element, count] of Object.entries(data.elementCounts)) increment(elementCounts, element, count)
      if (!aggregateMetrics.length) aggregateMetrics = data.metrics.map(metric => ({
        ...metric,
        coverage: Object.fromEntries(Object.entries(metric.coverage).map(([path, row]) => [path, { ...row }])),
        exclusionReasons: { ...metric.exclusionReasons },
        values: [...metric.values], relatives: [...metric.relatives], samples: [...metric.samples],
        groups: new Map([...metric.groups].map(([key, group]) => [key, { ...group }])),
      }))
      else for (let index = 0; index < aggregateMetrics.length; index++) mergeMetricData(aggregateMetrics[index], data.metrics[index])
    } catch (error) {
      readErrors.push({ run: pack.run, packDir: pack.relativePackDir, error: error instanceof Error ? error.message : String(error) })
    }
  }
  const metrics = Object.fromEntries(aggregateMetrics.map(metric => [metric.name, finalizeMetric(metric)]))
  const notEvaluated = Object.values(metrics).filter(metric => metric.status === 'notEvaluated').map(metric => ({
    name: metric.name, reason: metric.notEvaluatedReason, totalRows: metric.totalRows,
    joinedRows: metric.joinedRows, excludedRows: metric.excludedRows, fields: metric.fields,
  }))
  notEvaluated.push({
    name: 'stun.multiplier',
    reason: '27 包 enemy.stunVuln 均缺静态标量，且逐击倍率不能拆分基础失衡易伤与动态加成；不以 1.5 等默认值预测',
    totalRows: totals.hits, finiteObservedMultiplierRows: finiteStunMultipliers,
  })
  notEvaluated.push({
    name: 'fullDamage',
    reason: '完整伤害还需静态 enemy 标量、逐击结算面板与执行行语义；本脚本不是独立 per-hit evaluator，不用总伤拟合',
    totalRows: totals.hits,
  })
  return {
    schema: 'upstream-351-hit-multipliers/1',
    status: discovered.length > 0 && packs.length === discovered.length && readErrors.length === 0 ? 'done' : 'blocked',
    diagnosticOnly: true,
    independentPerHitEvaluator: false,
    root,
    packCount: discovered.length,
    auditedPackCount: packs.length,
    readErrors,
    totals,
    joins,
    tolerances: {
      residual: 'observed - predicted',
      relative: 'abs(residual) / max(1, abs(observed), abs(predicted))',
      floatingAbs: FP_ABS_TOLERANCE,
      floatingRelative: FP_REL_TOLERANCE,
      floatingRule: 'non-exact AND (abs <= floatingAbs OR relative <= floatingRelative)；不随结果调宽',
      quantile: 'nearest-rank on sorted absolute residuals；medianSigned 另按有符号残差',
      bucketEdges: BUCKET_EDGES,
    },
    metrics,
    notEvaluated,
    resistanceElements: {
      observedRows: elementCounts,
      unobservedByPack: packs.map(pack => ({ run: pack.run, elements: pack.unobservedElements })).filter(row => row.elements.length > 0),
      policy: '未打到元素保持 unknown；不由其他元素或 config null 反推',
    },
    packs,
  }
}

export function formatText(result) {
  const lines = [
    'STATUS: ' + result.status,
    'packs=' + result.auditedPackCount + '/' + result.packCount + ' hits=' + result.totals.hits
      + ' defRows=' + result.totals.defRows + ' resRows=' + result.totals.resRows,
    'joined defense=' + (result.joins.defense.joinedRows ?? 0) + ' resistance=' + (result.joins.resistance.joinedRows ?? 0)
      + ' configDefenseNullPacks=' + result.totals.configDefenseNullPacks,
    '诊断 ≠ 完整放行；本脚本不是独立 per-hit evaluator。',
  ]
  for (const metric of Object.values(result.metrics)) {
    lines.push(metric.name + ': n=' + metric.evaluatedRows + ' excluded=' + metric.excludedRows
      + ' exact=' + metric.residual.exact + ' systematic=' + metric.residual.systematicNonZero
      + ' p95=' + metric.residual.p95Abs + ' p99=' + metric.residual.p99Abs + ' max=' + metric.residual.maxAbs)
  }
  return lines.join('\n')
}

async function main() {
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url))
  try {
    const options = parseArgs(process.argv.slice(2))
    if (options.help) { console.log(USAGE); return }
    verifyFormulaAnchors(repositoryRoot)
    const formulas = await loadTsModule(repositoryRoot, '/src/core/damageMultipliers.ts')
    const result = auditDirectory(options.root, formulas)
    console.log(options.json ? JSON.stringify(result, null, 2) : formatText(result))
    if (result.status !== 'done') process.exitCode = 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    console.error(USAGE)
    process.exitCode = 1
  } finally {
    await closeTsModules()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main()
