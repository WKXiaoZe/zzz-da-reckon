// @zc-candidate disorder-algorithm-options
// Offline nested mean/Exp stacking. Input is saved E0–E4 JSON only; never reads raw logs.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const INPUT_PATH = 'docs-local/disorder-hybrid-experiments-20261204/results.json'
const OUTPUT_PATH = 'docs-local/disorder-algorithm-options-20261205/nested-results.json'
const WEIGHT_GRID = Object.freeze(Array.from({ length: 21 }, (_, i) => i / 20))
const TICK_INTERVAL = Object.freeze({ ice: 1, ether: 0.5, electric: 1, physical: 1 })
const EPS = 1e-12

const sourceText = readFileSync(INPUT_PATH, 'utf8')
const saved = JSON.parse(sourceText)
const cells = saved.protocols.LOBO.cells
const countCells = saved.scenes.flatMap(scene => scene.counts)
const battleIds = saved.scenes.map(scene => scene.id)
const cellKey = cell => `${cell.id}|${cell.element}`

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function fitBase(trainingIds, expCells = countCells) {
  const ids = trainingIds instanceof Set ? trainingIds : new Set(trainingIds)
  const meanRows = cells.filter(cell => ids.has(cell.id))
  const expRows = expCells.filter(cell => ids.has(cell.id) && cell.fitEligible)
  const tickSum = meanRows.reduce((sum, cell) => sum + cell.actualTickSum, 0)
  const events = meanRows.reduce((sum, cell) => sum + cell.events, 0)
  assert(events > 0, 'global mean requires at least one observed tick')
  assert(expRows.length > 0, 'Exp fit requires at least one eligible count cell')

  // Saved E1 likelihood: y events at F(dEff), n-y right-censored at dEff.
  // Zero-event count cells are valid censored observations and must remain included.
  const score = lambda => expRows.reduce((sum, cell) => {
    const d = cell.dEff
    return sum + cell.y * d / Math.expm1(lambda * d) - (cell.n - cell.y) * d
  }, 0)
  const logLikelihood = lambda => expRows.reduce((sum, cell) => (
    sum + cell.y * Math.log(-Math.expm1(-lambda * cell.dEff))
      - (cell.n - cell.y) * lambda * cell.dEff
  ), 0)

  let lo = 1e-12
  let hi = 1
  while (score(hi) > 0) {
    hi *= 2
    assert(hi <= 1024, 'could not bracket Exp MLE')
  }
  for (let i = 0; i < 100; i += 1) {
    const mid = (lo + hi) / 2
    if (score(mid) > 0) lo = mid
    else hi = mid
  }
  const lambda = (lo + hi) / 2
  return {
    meanTicks: tickSum / events,
    lambda,
    meanTickSum: tickSum,
    meanEvents: events,
    expCells: expRows.length,
    expApplications: expRows.reduce((sum, cell) => sum + cell.n, 0),
    expLogLikelihood: logLikelihood(lambda),
  }
}

function expectedExpTicks(cell, lambda) {
  const tau = TICK_INTERVAL[cell.element]
  assert(tau > 0 && cell.dEff > 0 && lambda > 0, `invalid Exp input: ${cellKey(cell)}`)
  const survival = x => -Math.expm1(-lambda * x)
  let sum = 0
  for (let k = 1; k * tau < cell.dEff; k += 1) sum += survival(cell.dEff - k * tau)
  return sum / survival(cell.dEff)
}

function damageAtTicks(cell, ticks) {
  const alpha = cell.predictions['current-alpha']
  const noFloor = cell.predictions['current-no-floor']
  const denominator = noFloor.ticks - alpha.ticks
  assert(Math.abs(denominator) > 1e-9, `degenerate damage/tick anchors: ${cellKey(cell)}`)
  const slope = (noFloor.damage - alpha.damage) / denominator
  return alpha.damage + slope * (ticks - alpha.ticks)
}

function basePredictions(cell, fit) {
  const meanTicks = fit.meanTicks
  const expTicks = expectedExpTicks(cell, fit.lambda)
  return {
    meanTicks,
    expTicks,
    meanDamage: damageAtTicks(cell, meanTicks),
    expDamage: damageAtTicks(cell, expTicks),
  }
}

function predictTrainingCells(trainingIds, evaluationCells, expCells = countCells) {
  const fit = fitBase(trainingIds, expCells)
  return evaluationCells.map(cell => ({ cell, ...basePredictions(cell, fit) }))
}

function mixRow(row, expWeight) {
  return {
    cell: row.cell,
    damage: (1 - expWeight) * row.meanDamage + expWeight * row.expDamage,
    ticks: (1 - expWeight) * row.meanTicks + expWeight * row.expTicks,
  }
}

function metrics(rows, damageKey = 'damage') {
  assert(rows.length > 0, 'metrics require rows')
  const summarize = subset => {
    const percentages = subset.map(row => ({
      row,
      pct: Math.abs(row[damageKey] - row.cell.actual) / row.cell.actual * 100,
    }))
    const worst = percentages.reduce((a, b) => a.pct >= b.pct ? a : b)
    const actual = subset.reduce((sum, row) => sum + row.cell.actual, 0)
    const predicted = subset.reduce((sum, row) => sum + row[damageKey], 0)
    return {
      cells: subset.length,
      actualM: actual / 1e6,
      predictedM: predicted / 1e6,
      signedTotalPct: (predicted / actual - 1) * 100,
      absoluteCellPct: percentages.reduce((sum, row) => sum + row.pct * row.row.cell.actual, 0) / actual,
      maxCellAbsPct: worst.pct,
      worstCell: { sample: worst.row.cell.id, element: worst.row.cell.element },
    }
  }
  return {
    overall: summarize(rows),
    pairs: ['普薇', '卡薇'].flatMap(pair => {
      const subset = rows.filter(row => row.cell.pair === pair)
      return subset.length > 0 ? [{ pair, ...summarize(subset) }] : []
    }),
  }
}

function absoluteCellPct(rows, expWeight) {
  const mixed = rows.map(row => mixRow(row, expWeight))
  return mixed.reduce((sum, row) => sum + Math.abs(row.damage - row.cell.actual), 0)
    / mixed.reduce((sum, row) => sum + row.cell.actual, 0) * 100
}

function chooseWeight(rows) {
  const grid = WEIGHT_GRID.map(expWeight => ({ expWeight, absoluteCellPct: absoluteCellPct(rows, expWeight) }))
  let best = grid[0]
  for (const candidate of grid.slice(1)) {
    const delta = candidate.absoluteCellPct - best.absoluteCellPct
    if (delta < -EPS || (Math.abs(delta) <= EPS
      && Math.abs(candidate.expWeight - 0.5) < Math.abs(best.expWeight - 0.5) - EPS)) best = candidate
  }
  return { ...best, grid }
}

function innerLoboOof(outerTrainingIds, evaluationCells) {
  return outerTrainingIds.flatMap(innerHeldOut => {
    const innerTraining = outerTrainingIds.filter(id => id !== innerHeldOut)
    const innerCells = evaluationCells.filter(cell => cell.id === innerHeldOut)
    assert(innerCells.length > 0, `missing inner cells: ${innerHeldOut}`)
    return predictTrainingCells(innerTraining, innerCells)
  })
}

function outerPredictions(fold, evaluationCells) {
  const testCells = evaluationCells.filter(cell => fold.testing.includes(cell.id))
  assert(testCells.length > 0, `missing outer cells: ${fold.heldOut}`)
  return predictTrainingCells(fold.training, testCells)
}

function verifySavedBases(protocolName, folds, outerRows) {
  let maxLambdaError = 0
  let maxTickError = 0
  let maxDamageError = 0
  let checkedCells = 0
  for (const fold of folds) {
    const fit = fitBase(fold.training)
    maxLambdaError = Math.max(maxLambdaError, Math.abs(fit.lambda - fold.exponentialLambda))
    for (const row of outerRows.get(fold.heldOut)) {
      const savedMean = row.cell.predictions['global-mean']
      const savedExp = row.cell.predictions['exp-global-count']
      maxTickError = Math.max(maxTickError,
        Math.abs(row.meanTicks - savedMean.ticks), Math.abs(row.expTicks - savedExp.ticks))
      maxDamageError = Math.max(maxDamageError,
        Math.abs(row.meanDamage - savedMean.damage), Math.abs(row.expDamage - savedExp.damage))
      checkedCells += 1
    }
  }
  // Saved folds contain approximate-optimizer lambdas printed to 9 decimals; the
  // strict prediction and metric checks below bound their practical effect.
  assert(maxLambdaError < 5e-9, `${protocolName}: saved fold lambda mismatch ${maxLambdaError}`)
  assert(maxTickError < 1e-6, `${protocolName}: saved base tick mismatch ${maxTickError}`)
  assert(maxDamageError < 0.05, `${protocolName}: saved base damage mismatch ${maxDamageError}`)
  return { checkedCells, maxLambdaError, maxTickError, maxDamageError }
}

function verifySavedMetrics(protocol, modelRows) {
  const checks = []
  for (const [model, key] of [['global-mean', 'meanDamage'], ['exp-global-count', 'expDamage']]) {
    const rows = modelRows.flatMap(fold => fold.rows)
    const computed = metrics(rows, key)
    const expected = protocol.overall.find(row => row.model === model)
    assert(expected, `missing saved overall metrics: ${model}`)
    const absError = Math.abs(computed.overall.absoluteCellPct - expected.absoluteCellPct)
    const worstError = Math.abs(computed.overall.maxCellAbsPct - expected.maxCellAbsPct)
    assert(absError <= 0.0011 && worstError <= 0.0011,
      `${protocol.protocol}/${model}: metric reproduction failed ${absError}/${worstError}`)
    checks.push({ model, absoluteCellPctError: absError, maxCellAbsPctError: worstError })
  }
  return checks
}

function evaluateProtocol(protocol) {
  const evaluationCells = protocol.cells
  const outerRows = new Map()
  const foldDetails = []
  for (const fold of protocol.folds) {
    const trainSet = new Set(fold.training)
    assert(fold.training.length === trainSet.size, `duplicate outer training id: ${fold.heldOut}`)
    assert(fold.testing.every(id => !trainSet.has(id)), `outer leakage: ${fold.heldOut}`)
    assert(fold.training.every(id => battleIds.includes(id)), `unknown outer training id: ${fold.heldOut}`)

    const innerOof = innerLoboOof(fold.training, evaluationCells)
    const selected = chooseWeight(innerOof)
    const rows = outerPredictions(fold, evaluationCells)
    outerRows.set(fold.heldOut, rows)
    const nestedRows = rows.map(row => mixRow(row, selected.expWeight))
    const outerMetrics = metrics(nestedRows)
    foldDetails.push({
      heldOut: fold.heldOut,
      trainingBattles: fold.training.length,
      testingBattles: fold.testing.length,
      innerOofCells: innerOof.length,
      selectedMeanWeight: 1 - selected.expWeight,
      selectedExpWeight: selected.expWeight,
      innerAbsoluteCellPct: selected.absoluteCellPct,
      innerWeightGrid: selected.grid,
      outerBaseFit: fitBase(fold.training),
      outerNested: outerMetrics,
    })
  }

  const reproduction = verifySavedBases(protocol.protocol, protocol.folds, outerRows)
  const orderedRows = protocol.folds.map(fold => ({ heldOut: fold.heldOut, rows: outerRows.get(fold.heldOut) }))
  const metricChecks = verifySavedMetrics(protocol, orderedRows)
  const allRows = orderedRows.flatMap(fold => fold.rows)
  const modelMetrics = {}
  for (const [model, rows] of [
    ['global-mean', allRows.map(row => ({ cell: row.cell, damage: row.meanDamage, ticks: row.meanTicks }))],
    ['exp-global-count', allRows.map(row => ({ cell: row.cell, damage: row.expDamage, ticks: row.expTicks }))],
    ['fixed-50-50-descriptive', allRows.map(row => mixRow(row, 0.5))],
    ['nested-selected', foldDetails.flatMap(fold => {
      const weight = fold.selectedExpWeight
      return outerRows.get(fold.heldOut).map(row => mixRow(row, weight))
    })],
  ]) modelMetrics[model] = metrics(rows)

  return {
    protocol: protocol.protocol,
    splitHash: protocol.splitHash,
    outerFolds: foldDetails,
    models: modelMetrics,
    reproduction: { ...reproduction, metricChecks },
  }
}

assert(saved.schema === 2, 'unexpected saved-result schema')
assert(battleIds.length === 16 && cells.length === 35, 'unexpected saved sample size')
assert(new Set(cells.map(cellKey)).size === cells.length, 'duplicate scoring cells')
for (const protocol of Object.values(saved.protocols)) {
  assert(protocol.cells.map(cellKey).sort().join('\n') === cells.map(cellKey).sort().join('\n'),
    `${protocol.protocol}: scoring-cell universe differs`)
}

const protocols = {}
for (const name of ['LOBO', 'TEAM_HELD_OUT']) protocols[name] = evaluateProtocol(saved.protocols[name])

// Full-fit weight is selected only from full-data LOBO OOF predictions. Its refit metrics
// are descriptive in-sample diagnostics, never independent accuracy or promotion evidence.
const fullOof = innerLoboOof(battleIds, cells)
const fullWeight = chooseWeight(fullOof)
const fullBaseFit = fitBase(battleIds, cells)
const fullRows = predictTrainingCells(battleIds, cells, cells)
const fullMixed = fullRows.map(row => mixRow(row, fullWeight.expWeight))
assert(Math.abs(fullBaseFit.meanTicks - 1808 / 211) < 1e-12, 'full-fit mean anchor changed')
assert(Math.abs(fullBaseFit.lambda - 0.07300744007825746) < 1e-8, 'full-fit Exp anchor changed')

const output = {
  schema: 1,
  experiment: 'nested mean/Exp non-negative convex stacking; offline candidate only',
  sourceResults: INPUT_PATH,
  sourceSha256: createHash('sha256').update(sourceText).digest('hex'),
  datasetHash: saved.datasetHash,
  sample: saved.sample,
  definition: {
    weight: 'prediction = (1-w) * global-mean + w * exp-global-count; damage and ticks are mixed separately',
    grid: WEIGHT_GRID,
    selection: 'minimum inner-LOBO absoluteCellPct (sum absolute cell error / sum actual); ties within 1e-12 choose w nearest 0.5',
    outerBase: 'mean and Exp are refit using every outer-training battle after inner weight selection',
    fixed50: 'fixed w=0.5 is a descriptive control, not a selected model',
    tickIntervalsSeconds: TICK_INTERVAL,
    fullFit: 'full-data LOBO OOF selects w; final base refits all data; full-fit metrics are not independent evidence',
  },
  leakageDefenses: [
    'No RANDOM_ROWS fit or selection.',
    'Every inner held-out battle and every outer test battle is excluded from its corresponding base fit.',
    'Only inner OOF training cells select an outer weight; outer labels never participate in selection.',
    'TEAM_HELD_OUT keeps the exact team outside both inner fitting and weight selection.',
    'Only saved results.json is consumed; no E0–E4 rerun and no raw-log access.',
  ],
  protocols,
  fullFit: {
    label: 'full-fit',
    independentEvidence: false,
    selectedMeanWeight: 1 - fullWeight.expWeight,
    selectedExpWeight: fullWeight.expWeight,
    oofSelectionAbsoluteCellPct: fullWeight.absoluteCellPct,
    oofWeightGrid: fullWeight.grid,
    base: fullBaseFit,
    descriptiveRefitMetrics: metrics(fullMixed),
  },
  promotion: {
    evaluated: false,
    pass: false,
    auto: false,
    reason: 'Candidate research only; no promotion or auto gate was run or passed.',
  },
}

mkdirSync(dirname(OUTPUT_PATH), { recursive: true })
writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2) + '\n')

for (const [name, protocol] of Object.entries(protocols)) {
  const nested = protocol.models['nested-selected'].overall
  const fixed = protocol.models['fixed-50-50-descriptive'].overall
  console.log(`${name} split=${protocol.splitHash}`)
  console.log(`  nested abs=${nested.absoluteCellPct.toFixed(3)} worst=${nested.maxCellAbsPct.toFixed(3)}`)
  console.log(`  fixed50 abs=${fixed.absoluteCellPct.toFixed(3)} worst=${fixed.maxCellAbsPct.toFixed(3)} (descriptive)`)
  console.log(`  outer weights=${protocol.outerFolds.map(fold => `${fold.heldOut}:${fold.selectedExpWeight.toFixed(2)}`).join(', ')}`)
  console.log(`  reproduction maxTickError=${protocol.reproduction.maxTickError.toExponential(3)} maxDamageError=${protocol.reproduction.maxDamageError.toExponential(3)}`)
}
console.log(`full-fit expWeight=${fullWeight.expWeight.toFixed(2)} meanTicks=${fullBaseFit.meanTicks} lambda=${fullBaseFit.lambda} (not independent evidence)`)
console.log(`wrote ${OUTPUT_PATH}`)
