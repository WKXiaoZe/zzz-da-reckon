// @zc-candidate disorder-bidirectional-calibration
// Preregistered §4 pilot: nested element discrepancy and prediction-time acquisition.
// Sole data input: saved hybrid results.json. Never reads holdout, raw logs, or production source.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const INPUT_PATH = 'docs-local/disorder-hybrid-experiments-20261204/results.json'
const OUTPUT_PATH = 'docs-local/disorder-bidirectional-calibration-20261205/pilot-results.json'
const WEIGHT_GRID = Object.freeze(Array.from({ length: 21 }, (_, i) => i / 20))
const KAPPA_GRID = Object.freeze([0, 4, 16, 64, Infinity])
const TICK_INTERVAL = Object.freeze({ ice: 1, ether: 0.5, electric: 1, physical: 1 })
const EPS = 1e-12

const sourceText = readFileSync(INPUT_PATH, 'utf8')
const saved = JSON.parse(sourceText)
const cells = saved.protocols.LOBO.cells
const countCells = saved.scenes.flatMap(scene => scene.counts)
const battleIds = saved.scenes.map(scene => scene.id)
const battleById = new Map(saved.scenes.map(scene => [scene.id, scene]))
const cellKey = cell => cell.id + '|' + cell.element

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function sorted(values) {
  return [...values].sort(compareText)
}

function serializeKappa(kappa) {
  return Number.isFinite(kappa) ? kappa : 'Infinity'
}

// Frozen from algorithm_options.mjs. In particular, zero-event eligible Exp cells
// remain right-censored observations; no outer-test value is accepted by this fit.
function fitBase(trainingIds, expCells = countCells) {
  const ids = trainingIds instanceof Set ? trainingIds : new Set(trainingIds)
  const meanRows = cells.filter(cell => ids.has(cell.id))
  const expRows = expCells.filter(cell => ids.has(cell.id) && cell.fitEligible)
  const tickSum = meanRows.reduce((sum, cell) => sum + cell.actualTickSum, 0)
  const events = meanRows.reduce((sum, cell) => sum + cell.events, 0)
  assert(events > 0, 'global mean requires at least one observed tick')
  assert(expRows.length > 0, 'Exp fit requires at least one eligible count cell')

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
  assert(tau > 0 && cell.dEff > 0 && lambda > 0, 'invalid Exp input: ' + cellKey(cell))
  const survival = x => -Math.expm1(-lambda * x)
  let sum = 0
  for (let k = 1; k * tau < cell.dEff; k += 1) sum += survival(cell.dEff - k * tau)
  return sum / survival(cell.dEff)
}

function tickCapacity(cell) {
  const tau = TICK_INTERVAL[cell.element]
  let capacity = 0
  for (let k = 1; k * tau < cell.dEff; k += 1) capacity += 1
  assert(capacity === Math.max(0, Math.ceil(cell.dEff / tau) - 1),
    'tick-capacity formula mismatch: ' + cellKey(cell))
  return capacity
}

function damageSlope(cell) {
  const alpha = cell.predictions['current-alpha']
  const noFloor = cell.predictions['current-no-floor']
  const denominator = noFloor.ticks - alpha.ticks
  assert(Math.abs(denominator) > 1e-9, 'degenerate damage/tick anchors: ' + cellKey(cell))
  return (noFloor.damage - alpha.damage) / denominator
}

function damageAtTicks(cell, ticks) {
  const alpha = cell.predictions['current-alpha']
  return alpha.damage + damageSlope(cell) * (ticks - alpha.ticks)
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
    assert(subset.length > 0, 'metrics require a non-empty subset')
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

function absoluteCellPct(rows, damageKey = 'damage') {
  return rows.reduce((sum, row) => sum + Math.abs(row[damageKey] - row.cell.actual), 0)
    / rows.reduce((sum, row) => sum + row.cell.actual, 0) * 100
}

function mixtureAbsoluteCellPct(rows, expWeight) {
  return absoluteCellPct(rows.map(row => mixRow(row, expWeight)))
}

function chooseWeight(rows) {
  const grid = WEIGHT_GRID.map(expWeight => ({
    expWeight,
    absoluteCellPct: mixtureAbsoluteCellPct(rows, expWeight),
  }))
  let best = grid[0]
  for (const candidate of grid.slice(1)) {
    const delta = candidate.absoluteCellPct - best.absoluteCellPct
    if (delta < -EPS || (Math.abs(delta) <= EPS
      && Math.abs(candidate.expWeight - 0.5) < Math.abs(best.expWeight - 0.5) - EPS)) best = candidate
  }
  return { ...best, grid }
}

function chooseKappa(grid) {
  let best = grid[0]
  for (const candidate of grid.slice(1)) {
    const delta = candidate.absoluteCellPct - best.absoluteCellPct
    if (delta < -EPS || (Math.abs(delta) <= EPS && candidate.kappa > best.kappa)) best = candidate
  }
  return { ...best, grid }
}

// Residual sufficient statistics use only training cells. The expectation predictions
// are from the same training-only base fit; zero-event cells have zero weight.
function fitResidual(trainingIds, baseFit) {
  const ids = trainingIds instanceof Set ? trainingIds : new Set(trainingIds)
  const byElement = new Map()
  for (const cell of cells.filter(row => ids.has(row.id))) {
    const residual = cell.actualMeanTicks - expectedExpTicks(cell, baseFit.lambda)
    const weight = cell.events
    assert(Number.isFinite(residual) && Number.isFinite(weight) && weight >= 0,
      'invalid training residual: ' + cellKey(cell))
    if (!byElement.has(cell.element)) {
      byElement.set(cell.element, {
        element: cell.element,
        trainingCells: 0,
        sumEvents: 0,
        weightedResidualSum: 0,
        weightedResidualSquareSum: 0,
      })
    }
    const stats = byElement.get(cell.element)
    stats.trainingCells += 1
    stats.sumEvents += weight
    stats.weightedResidualSum += weight * residual
    stats.weightedResidualSquareSum += weight * residual * residual
  }
  return byElement
}

function emptyResidualStats(element) {
  return {
    element,
    trainingCells: 0,
    sumEvents: 0,
    weightedResidualSum: 0,
    weightedResidualSquareSum: 0,
  }
}

function residualParameters(residualFit, element, kappa) {
  const stats = residualFit.get(element) ?? emptyResidualStats(element)
  const denominator = stats.sumEvents + kappa
  const delta = denominator > 0 && Number.isFinite(denominator)
    ? stats.weightedResidualSum / denominator
    : 0
  const weightedSquare = stats.sumEvents > 0
    ? Math.max(0, stats.weightedResidualSquareSum
      - 2 * delta * stats.weightedResidualSum + stats.sumEvents * delta * delta)
    : 0
  const weightedResidualVariance = stats.sumEvents > 0 ? weightedSquare / stats.sumEvents : 0
  const residualSE = denominator > 0 && Number.isFinite(denominator)
    ? Math.sqrt(weightedResidualVariance / denominator)
    : 0
  assert(Number.isFinite(delta) && Number.isFinite(weightedResidualVariance) && Number.isFinite(residualSE),
    'non-finite residual parameter: ' + element)
  return {
    element,
    trainingCells: stats.trainingCells,
    sumEvents: stats.sumEvents,
    delta,
    weightedResidualVariance,
    residualSE,
  }
}

function residualRow(row, residualFit, kappa) {
  const parameters = residualParameters(residualFit, row.cell.element, kappa)
  const unclippedTicks = row.expTicks + parameters.delta
  const capacity = tickCapacity(row.cell)
  const ticks = Math.min(capacity, Math.max(0, unclippedTicks))
  const clipLower = unclippedTicks < 0
  const clipUpper = unclippedTicks > capacity
  assert(Number.isFinite(unclippedTicks) && Number.isFinite(ticks), 'non-finite residual prediction')
  assert(ticks >= 0 && ticks <= capacity, 'clip bounds violated: ' + cellKey(row.cell))
  assert(!clipLower || ticks === 0, 'lower clip not conserved: ' + cellKey(row.cell))
  assert(!clipUpper || ticks === capacity, 'upper clip not conserved: ' + cellKey(row.cell))
  assert(clipLower || clipUpper || ticks === unclippedTicks, 'unclipped value changed')
  return {
    cell: row.cell,
    damage: damageAtTicks(row.cell, ticks),
    ticks,
    unclippedTicks,
    capacity,
    delta: parameters.delta,
    clipLower,
    clipUpper,
  }
}

function countClips(rows) {
  const lower = rows.filter(row => row.clipLower).length
  const upper = rows.filter(row => row.clipUpper).length
  const result = { lower, upper, total: lower + upper, cells: rows.length }
  assert(result.total <= result.cells, 'clip count exceeds cell count')
  return result
}

function validateFold(protocolName, fold) {
  const trainSet = new Set(fold.training)
  const testSet = new Set(fold.testing)
  assert(fold.training.length === trainSet.size, 'duplicate outer training id: ' + fold.heldOut)
  assert(fold.testing.length === testSet.size, 'duplicate outer testing id: ' + fold.heldOut)
  assert(fold.training.every(id => battleById.has(id)), 'unknown outer training id: ' + fold.heldOut)
  assert(fold.testing.every(id => battleById.has(id)), 'unknown outer testing id: ' + fold.heldOut)
  assert(fold.testing.every(id => !trainSet.has(id)), 'outer battle leakage: ' + fold.heldOut)
  const expectedTesting = protocolName === 'LOBO'
    ? [fold.heldOut]
    : battleIds.filter(id => battleById.get(id).team === fold.heldOut)
  assert(sorted(fold.testing).join('\n') === sorted(expectedTesting).join('\n'),
    protocolName + ': incorrect outer test battles: ' + fold.heldOut)
  const expectedTraining = battleIds.filter(id => !testSet.has(id))
  assert(sorted(fold.training).join('\n') === sorted(expectedTraining).join('\n'),
    protocolName + ': outer train is not the test complement: ' + fold.heldOut)
  if (protocolName === 'TEAM_HELD_OUT') {
    assert(fold.training.every(id => battleById.get(id).team !== fold.heldOut),
      'outer team leakage: ' + fold.heldOut)
    assert(fold.testing.every(id => battleById.get(id).team === fold.heldOut),
      'outer test team mismatch: ' + fold.heldOut)
  }
}

function innerSelections(protocolName, fold, evaluationCells) {
  const mixtureOof = []
  const residualOof = new Map(KAPPA_GRID.map(kappa => [kappa, []]))
  for (const innerHeldOut of fold.training) {
    const innerTraining = fold.training.filter(id => id !== innerHeldOut)
    assert(!innerTraining.includes(innerHeldOut), 'inner battle leakage: ' + innerHeldOut)
    if (protocolName === 'TEAM_HELD_OUT') {
      assert(innerTraining.every(id => battleById.get(id).team !== fold.heldOut),
        'inner fit reintroduced outer team: ' + fold.heldOut)
    }
    const innerCells = evaluationCells.filter(cell => cell.id === innerHeldOut)
    const expectedCells = cells.filter(cell => cell.id === innerHeldOut)
    assert(innerCells.length > 0
      && sorted(innerCells.map(cellKey)).join('\n') === sorted(expectedCells.map(cellKey)).join('\n'),
    'missing inner cells: ' + innerHeldOut)
    const baseFit = fitBase(innerTraining)
    const residualFit = fitResidual(innerTraining, baseFit)
    const rows = innerCells.map(cell => ({ cell, ...basePredictions(cell, baseFit) }))
    mixtureOof.push(...rows)
    for (const kappa of KAPPA_GRID) {
      residualOof.get(kappa).push(...rows.map(row => residualRow(row, residualFit, kappa)))
    }
  }
  const weight = chooseWeight(mixtureOof)
  const kappaGrid = KAPPA_GRID.map(kappa => ({
    kappa,
    absoluteCellPct: absoluteCellPct(residualOof.get(kappa)),
  }))
  const kappa = chooseKappa(kappaGrid)
  return { weight, kappa, innerOofCells: mixtureOof.length }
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
  assert(maxLambdaError < 5e-9, protocolName + ': saved fold lambda mismatch ' + maxLambdaError)
  assert(maxTickError < 1e-6, protocolName + ': saved base tick mismatch ' + maxTickError)
  assert(maxDamageError < 0.05, protocolName + ': saved base damage mismatch ' + maxDamageError)
  return { checkedCells, maxLambdaError, maxTickError, maxDamageError }
}

function verifySavedMetrics(protocol, modelRows) {
  const checks = []
  for (const [model, key] of [['global-mean', 'meanDamage'], ['exp-global-count', 'expDamage']]) {
    const rows = modelRows.flatMap(fold => fold.rows)
    const computed = metrics(rows, key)
    const expected = protocol.overall.find(row => row.model === model)
    assert(expected, 'missing saved overall metrics: ' + model)
    const absError = Math.abs(computed.overall.absoluteCellPct - expected.absoluteCellPct)
    const worstError = Math.abs(computed.overall.maxCellAbsPct - expected.maxCellAbsPct)
    assert(absError <= 0.0011 && worstError <= 0.0011,
      protocol.protocol + '/' + model + ': metric reproduction failed ' + absError + '/' + worstError)
    checks.push({ model, absoluteCellPctError: absError, maxCellAbsPctError: worstError })
  }
  return checks
}

function verifyLegacyMetrics(protocol, allRows) {
  const checks = []
  for (const model of ['current-alpha', 'current-no-floor']) {
    const computed = metrics(allRows.map(row => ({
      cell: row.cell,
      damage: row.cell.predictions[model].damage,
    })))
    const expected = protocol.overall.find(row => row.model === model)
    const absError = Math.abs(computed.overall.absoluteCellPct - expected.absoluteCellPct)
    const worstError = Math.abs(computed.overall.maxCellAbsPct - expected.maxCellAbsPct)
    assert(absError <= 0.0011 && worstError <= 0.0011,
      protocol.protocol + '/' + model + ': saved legacy metric mismatch')
    checks.push({ model, absoluteCellPctError: absError, maxCellAbsPctError: worstError })
  }
  return checks
}

function visibleCell(cell) {
  return {
    id: cell.id,
    element: cell.element,
    dEff: cell.dEff,
    predictions: {
      'current-alpha': {
        damage: cell.predictions['current-alpha'].damage,
        ticks: cell.predictions['current-alpha'].ticks,
      },
      'current-no-floor': {
        damage: cell.predictions['current-no-floor'].damage,
        ticks: cell.predictions['current-no-floor'].ticks,
      },
    },
  }
}

function buildAcquisition(contexts) {
  const ranking = []
  for (const context of contexts) {
    const { fold, baseFit, residualFit, selectedKappa, rows, residualRows } = context
    assert(fold.testing.length === 1 && rows.every(row => row.cell.id === fold.heldOut),
      'LOBO acquisition requires one complete held-out battle')
    // Construct a label-free view. Neither actual nor outer errors are reachable below.
    const predictionVisibleCells = rows.map(row => visibleCell(row.cell))
    for (const cell of predictionVisibleCells) {
      assert(!('actual' in cell) && !('actualTickSum' in cell) && !('actualMeanTicks' in cell),
        'actual label leaked into acquisition input')
    }
    const cellScores = predictionVisibleCells.map(cell => {
      const base = basePredictions(cell, baseFit)
      const parameters = residualParameters(residualFit, cell.element, selectedKappa)
      const denominator = Math.max(Math.abs(cell.predictions['current-no-floor'].damage), 1)
      const disagreement = Math.abs(base.meanDamage - base.expDamage) / denominator
      const damageSE = Math.abs(damageSlope(cell)) * parameters.residualSE / denominator
      const score = disagreement + damageSE
      assert([disagreement, damageSE, score].every(Number.isFinite), 'non-finite acquisition score')
      return {
        element: cell.element,
        disagreement,
        residualSE: parameters.residualSE,
        damageSE,
        score,
        delta: parameters.delta,
        meanTicks: base.meanTicks,
        expTicks: base.expTicks,
        meanDamage: base.meanDamage,
        expDamage: base.expDamage,
        currentNoFloorDamage: cell.predictions['current-no-floor'].damage,
      }
    })
    const score = Math.max(...cellScores.map(cell => cell.score))
    ranking.push({ battleId: fold.heldOut, score, cells: cellScores, residualRows })
  }

  ranking.sort((a, b) => b.score - a.score || compareText(a.battleId, b.battleId))
  ranking.forEach((row, index) => { row.rank = index + 1 })
  const top5 = ranking.slice(0, 5).map(row => {
    const maxCell = row.cells.reduce((a, b) => a.score >= b.score ? a : b)
    return {
      rank: row.rank,
      battleId: row.battleId,
      score: row.score,
      maxElement: maxCell.element,
      disagreement: maxCell.disagreement,
      damageSE: maxCell.damageSE,
    }
  })
  const publicRanking = ranking.map(row => ({
    rank: row.rank,
    battleId: row.battleId,
    score: row.score,
    cells: row.cells,
  }))
  const frozenRanking = JSON.stringify(publicRanking)
  const frozenTop5 = JSON.stringify(top5)

  // Labels are touched only here, after ranking and top5 have been frozen.
  const retrospectiveDiagnostics = ranking.map(row => {
    const expRows = row.residualRows.map(residual => ({
      cell: residual.cell,
      damage: damageAtTicks(residual.cell, expectedExpTicks(residual.cell,
        contexts.find(context => context.fold.heldOut === row.battleId).baseFit.lambda)),
    }))
    return {
      battleId: row.battleId,
      residual: metrics(row.residualRows).overall,
      Exp: metrics(expRows).overall,
    }
  })
  assert(JSON.stringify(publicRanking) === frozenRanking && JSON.stringify(top5) === frozenTop5,
    'actual diagnostics mutated frozen acquisition ranking')
  assert(ranking.length === battleIds.length && top5.length === 5,
    'incomplete LOBO acquisition ranking')
  return {
    protocol: 'LOBO',
    interpretation: 'Retrospective proxy for the next raw-log audit; not mutual information or new-experiment effect evidence.',
    actualErrorUsedForRanking: false,
    rankingFrozenBeforeActualDiagnostics: true,
    visibleInputFields: [
      'battle id', 'element', 'dEff', 'current-alpha ticks/damage', 'current-no-floor ticks/damage',
      'outer-training mean/Exp fit', 'outer-training residual statistics and inner-selected kappa',
    ],
    formula: {
      disagreement: 'abs(meanDamage-expDamage)/max(abs(current-no-floor.damage),1)',
      weightedResidualVariance: 'sum(events*(r-delta)^2)/sum(events); zero when sum(events)=0',
      residualSE: 'sqrt(weightedResidualVariance/(sum(events)+kappa)); zero for empty data or kappa=Infinity',
      damageSE: 'abs(dDamage/dTicks)*residualSE/max(abs(current-no-floor.damage),1)',
      cellScore: 'disagreement+damageSE',
      battleScore: 'maximum cell score; descending score, ties by ascending battle id',
    },
    top5,
    ranking: publicRanking,
    retrospectiveDiagnostics,
  }
}

function evaluateProtocol(protocol) {
  const evaluationCells = protocol.cells
  assert(sorted(evaluationCells.map(cellKey)).join('\n') === sorted(cells.map(cellKey)).join('\n'),
    protocol.protocol + ': scoring-cell universe differs')
  assert(new Set(evaluationCells.map(cellKey)).size === evaluationCells.length,
    protocol.protocol + ': duplicate evaluation cells')

  const outerRows = new Map()
  const foldDetails = []
  const contexts = []
  const allRows = []
  const allNestedRows = []
  const allResidualRows = []
  const testedBattles = []
  const clipTotal = { lower: 0, upper: 0, total: 0, cells: 0 }

  for (const fold of protocol.folds) {
    validateFold(protocol.protocol, fold)
    testedBattles.push(...fold.testing)
    const selections = innerSelections(protocol.protocol, fold, evaluationCells)
    const testCells = evaluationCells.filter(cell => fold.testing.includes(cell.id))
    const expectedCells = cells.filter(cell => fold.testing.includes(cell.id))
    assert(testCells.length > 0
      && sorted(testCells.map(cellKey)).join('\n') === sorted(expectedCells.map(cellKey)).join('\n'),
    'missing outer test cells: ' + fold.heldOut)

    const baseFit = fitBase(fold.training)
    const residualFit = fitResidual(fold.training, baseFit)
    const rows = testCells.map(cell => ({ cell, ...basePredictions(cell, baseFit) }))
    const nestedRows = rows.map(row => mixRow(row, selections.weight.expWeight))
    const residualRows = rows.map(row => residualRow(row, residualFit, selections.kappa.kappa))
    for (const row of [...rows, ...nestedRows, ...residualRows]) {
      const values = [row.meanTicks, row.expTicks, row.meanDamage, row.expDamage, row.ticks, row.damage]
        .filter(value => value !== undefined)
      assert(values.every(Number.isFinite), 'non-finite outer prediction: ' + fold.heldOut)
    }
    const foldClips = countClips(residualRows)
    for (const key of Object.keys(clipTotal)) clipTotal[key] += foldClips[key]

    outerRows.set(fold.heldOut, rows)
    allRows.push(...rows)
    allNestedRows.push(...nestedRows)
    allResidualRows.push(...residualRows)
    contexts.push({
      fold,
      baseFit,
      residualFit,
      selectedKappa: selections.kappa.kappa,
      rows,
      residualRows,
    })

    const outerMeanRows = rows.map(row => ({ cell: row.cell, damage: row.meanDamage, ticks: row.meanTicks }))
    const outerExpRows = rows.map(row => ({ cell: row.cell, damage: row.expDamage, ticks: row.expTicks }))
    const outerMean = metrics(outerMeanRows)
    const outerExp = metrics(outerExpRows)
    const outerNested = metrics(nestedRows)
    const outerResidual = metrics(residualRows)
    foldDetails.push({
      heldOut: fold.heldOut,
      trainingBattles: fold.training.length,
      testingBattles: fold.testing.length,
      testingCells: testCells.length,
      innerOofCells: selections.innerOofCells,
      selectedMeanWeight: 1 - selections.weight.expWeight,
      selectedExpWeight: selections.weight.expWeight,
      innerMixtureAbsoluteCellPct: selections.weight.absoluteCellPct,
      innerWeightGrid: selections.weight.grid,
      selectedKappa: serializeKappa(selections.kappa.kappa),
      innerResidualAbsoluteCellPct: selections.kappa.absoluteCellPct,
      innerKappaGrid: selections.kappa.grid.map(row => ({
        kappa: serializeKappa(row.kappa),
        absoluteCellPct: row.absoluteCellPct,
      })),
      outerBaseFit: baseFit,
      elementResidual: Object.keys(TICK_INTERVAL).map(element => ({
        ...residualParameters(residualFit, element, selections.kappa.kappa),
        delta: residualParameters(residualFit, element, selections.kappa.kappa).delta,
      })),
      clipCounts: foldClips,
      outerMean,
      outerExp,
      outerMixture: outerNested,
      outerResidual,
      residualMinusExpAbsoluteCellPct: outerResidual.overall.absoluteCellPct - outerExp.overall.absoluteCellPct,
      residualMinusMixtureAbsoluteCellPct: outerResidual.overall.absoluteCellPct - outerNested.overall.absoluteCellPct,
    })
  }

  assert(sorted(testedBattles).join('\n') === sorted(battleIds).join('\n'),
    protocol.protocol + ': outer test battles are not a complete partition')
  const actualOuterKeys = allRows.map(row => cellKey(row.cell))
  const expectedOuterKeys = cells.map(cell => cellKey(cell))
  assert(sorted(actualOuterKeys).join('\n') === sorted(expectedOuterKeys).join('\n'),
    protocol.protocol + ': outer test cells are not complete and unique: ' + JSON.stringify({
      actualCount: actualOuterKeys.length,
      expectedCount: expectedOuterKeys.length,
      missing: expectedOuterKeys.filter(key => !actualOuterKeys.includes(key)),
      extra: actualOuterKeys.filter(key => !expectedOuterKeys.includes(key)),
      duplicates: actualOuterKeys.filter((key, index) => actualOuterKeys.indexOf(key) !== index),
    }))
  assert(clipTotal.lower + clipTotal.upper === clipTotal.total
    && clipTotal.cells === allResidualRows.length, protocol.protocol + ': clip totals not conserved')

  const orderedRows = protocol.folds.map(fold => ({ heldOut: fold.heldOut, rows: outerRows.get(fold.heldOut) }))
  const reproduction = verifySavedBases(protocol.protocol, protocol.folds, outerRows)
  const metricChecks = verifySavedMetrics(protocol, orderedRows)
  const legacyMetricChecks = verifyLegacyMetrics(protocol, allRows)
  const legacyRows = allRows.map(row => ({
    cell: row.cell,
    damage: row.cell.predictions['current-alpha'].damage,
    ticks: row.cell.predictions['current-alpha'].ticks,
  }))
  const continuousRows = allRows.map(row => ({
    cell: row.cell,
    damage: row.cell.predictions['current-no-floor'].damage,
    ticks: row.cell.predictions['current-no-floor'].ticks,
  }))
  const meanRows = allRows.map(row => ({ cell: row.cell, damage: row.meanDamage, ticks: row.meanTicks }))
  const expRows = allRows.map(row => ({ cell: row.cell, damage: row.expDamage, ticks: row.expTicks }))
  const models = {
    legacy: { sourceModel: 'current-alpha', ...metrics(legacyRows) },
    continuous: { sourceModel: 'current-no-floor', ...metrics(continuousRows) },
    mean: { sourceModel: 'global-mean', ...metrics(meanRows) },
    Exp: { sourceModel: 'exp-global-count', ...metrics(expRows) },
    mixture: { sourceModel: 'nested-selected', ...metrics(allNestedRows) },
    residual: { sourceModel: 'element-residual', ...metrics(allResidualRows) },
  }
  const comparison = {}
  for (const baseline of ['mean', 'Exp', 'mixture']) {
    comparison[baseline] = {
      residualMinusBaselineAbsoluteCellPct: models.residual.overall.absoluteCellPct
        - models[baseline].overall.absoluteCellPct,
      residualMinusBaselineWorstCellAbsPct: models.residual.overall.maxCellAbsPct
        - models[baseline].overall.maxCellAbsPct,
      improvesAbsoluteCellPct: models.residual.overall.absoluteCellPct < models[baseline].overall.absoluteCellPct,
      improvesWorstCellAbsPct: models.residual.overall.maxCellAbsPct < models[baseline].overall.maxCellAbsPct,
    }
  }

  const result = {
    protocol: protocol.protocol,
    splitHash: protocol.splitHash,
    outerFoldCount: protocol.folds.length,
    outerFolds: foldDetails,
    clipCounts: clipTotal,
    models,
    residualComparison: comparison,
    reproduction: {
      ...reproduction,
      metricChecks,
      legacyMetricChecks,
      tolerances: {
        maxLambdaErrorExclusive: 5e-9,
        maxTickErrorExclusive: 1e-6,
        maxDamageErrorExclusive: 0.05,
        absoluteCellPctErrorInclusive: 0.0011,
        maxCellAbsPctErrorInclusive: 0.0011,
      },
    },
  }
  if (protocol.protocol === 'LOBO') result.acquisition = buildAcquisition(contexts)
  return result
}

assert(saved.schema === 2, 'unexpected saved-result schema')
assert(battleIds.length === 16 && cells.length === 35, 'unexpected saved sample size')
assert(new Set(battleIds).size === battleIds.length, 'duplicate battle ids')
assert(new Set(cells.map(cellKey)).size === cells.length, 'duplicate scoring cells')
assert(saved.protocols.LOBO.folds.length === 16, 'LOBO requires 16 outer folds')
assert(saved.protocols.TEAM_HELD_OUT.folds.length === 5, 'TEAM_HELD_OUT requires 5 outer folds')
assert(saved.protocols.LOBO.folds.length + saved.protocols.TEAM_HELD_OUT.folds.length >= 21,
  'at least 16+5 outer folds required')

const protocols = {}
for (const name of ['LOBO', 'TEAM_HELD_OUT']) protocols[name] = evaluateProtocol(saved.protocols[name])

const output = {
  STATUS: 'done',
  HOLDOUT_NOT_CONSUMED: true,
  schema: 1,
  experiment: 'Preregistered nested element discrepancy plus prediction-visible retrospective acquisition; offline candidate only',
  preregistration: 'docs-local/disorder-bidirectional-calibration-20261205/guidance.md §4',
  sourceResults: INPUT_PATH,
  sourceSha256: createHash('sha256').update(sourceText).digest('hex'),
  datasetHash: saved.datasetHash,
  splitHashes: Object.fromEntries(Object.entries(protocols).map(([name, protocol]) => [name, protocol.splitHash])),
  sample: { battles: saved.sample.battles, cells: saved.sample.cells },
  definition: {
    baselines: 'legacy/current-alpha and continuous/current-no-floor are same-fold saved predictions; global mean and Exp are refit on outer training only',
    residual: 'r=actualMeanTicks-expTicks; delta_e=sum(events*r)/(sum(events)+kappa); predTicks=clip(expTicks+delta_e,0,M)',
    capacity: 'M=#{integer k>=1: k*tau_element<dEff}',
    kappaGrid: KAPPA_GRID.map(serializeKappa),
    kappaSelection: 'minimum inner-LOBO actual-weighted absoluteCellPct; ties within 1e-12 choose larger kappa',
    mixtureWeightGrid: WEIGHT_GRID,
    mixtureSelection: 'independent inner-LOBO minimum absoluteCellPct; ties within 1e-12 choose Exp weight nearest 0.5',
    damage: 'affine interpolation through current-alpha/current-no-floor anchors',
    tickIntervalsSeconds: TICK_INTERVAL,
    infinityJsonEncoding: 'The string Infinity denotes numeric Infinity; it is the zero-residual Exp fallback.',
  },
  leakageDefenses: [
    'Only the declared saved results.json is read; no holdout, raw log, production source, or E0-E4 rerun.',
    'Every inner and outer base/residual fit excludes its corresponding held-out battle.',
    'TEAM_HELD_OUT excludes the held-out team from the complete outer train and every inner fit/selection.',
    'Mixture weight and residual kappa are selected independently on inner OOF predictions only.',
    'Outer-test labels are used only for final metrics and post-freeze retrospective diagnostics.',
    'Acquisition receives a freshly constructed label-free view and cannot read actual/actualTickSum/actualMeanTicks.',
  ],
  protocols,
  promotion: {
    evaluated: false,
    pass: false,
    externalImprovementClaim: false,
    reason: 'Sixteen saved battles only; negative results are retained and independent holdout confirmation was not consumed.',
  },
}

const outputText = JSON.stringify(output, null, 2) + '\n'
mkdirSync(dirname(OUTPUT_PATH), { recursive: true })
writeFileSync(OUTPUT_PATH, outputText)
const outputSha256 = createHash('sha256').update(outputText).digest('hex')

for (const [name, protocol] of Object.entries(protocols)) {
  console.log(name + ' split=' + protocol.splitHash)
  for (const model of ['legacy', 'continuous', 'mean', 'Exp', 'mixture', 'residual']) {
    const overall = protocol.models[model].overall
    console.log('  ' + model + ' abs=' + overall.absoluteCellPct.toFixed(6)
      + ' worst=' + overall.maxCellAbsPct.toFixed(6)
      + ' signed=' + overall.signedTotalPct.toFixed(6))
  }
  console.log('  clips=' + JSON.stringify(protocol.clipCounts))
  console.log('  folds=' + protocol.outerFolds.map(fold => fold.heldOut + ':kappa='
    + fold.selectedKappa + ',expWeight=' + fold.selectedExpWeight.toFixed(2)).join(' | '))
  console.log('  reproduction maxLambdaError=' + protocol.reproduction.maxLambdaError.toExponential(3)
    + ' maxTickError=' + protocol.reproduction.maxTickError.toExponential(3)
    + ' maxDamageError=' + protocol.reproduction.maxDamageError.toExponential(3))
}
console.log('LOBO acquisition top5=' + protocols.LOBO.acquisition.top5
  .map(row => row.rank + ':' + row.battleId + ':' + row.score.toFixed(6)).join(' | '))
console.log('inputSha256=' + output.sourceSha256)
console.log('outputSha256=' + outputSha256)
console.log('wrote ' + OUTPUT_PATH)
