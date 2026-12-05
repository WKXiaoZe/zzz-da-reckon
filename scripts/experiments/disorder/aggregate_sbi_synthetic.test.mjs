// @zc-candidate disorder-aggregate-sbi
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  SBI_CONFIG,
  SYNTHETIC_CELLS,
  abcDistance,
  cellJointEventNll,
  cellJointEventProbability,
  cellTotalDistribution,
  cellTotalPmf,
  chiSquarePValue,
  convolvePmf,
  crps,
  eventProbability,
  expectedDiscreteCrps,
  expectedDiscreteNll,
  logSumExp,
  makeSameMeanWrongShape,
  mean,
  posteriorComponents,
  posteriorPredictive,
  quantile,
  randomFor,
  rejectionAbc,
  samplePrior,
  simulateDataset,
  sum,
  survivalFromComponents,
  trainingPosteriorSharedComponents,
  variance,
  weightedQuantile,
} from './aggregate_sbi_core.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../../..')
const OUT = path.join(ROOT, 'docs-local/disorder-aggregate-sbi-20261205/synthetic-results.json')
const GUIDANCE = path.join(ROOT, 'docs-local/disorder-aggregate-sbi-20261205/guidance.md')
const CORE = path.join(HERE, 'aggregate_sbi_core.mjs')
const serialize = value => JSON.stringify(value, null, 2) + '\n'
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex')

function runBatch(kind) {
  const rows = []
  let firstPredictive = null
  let zeroEventDatasets = 0
  for (let dataset = 0; dataset < SBI_CONFIG.datasetsPerBatch; dataset++) {
    const lambdaTrue = kind === 'known-truth'
      ? SBI_CONFIG.knownTruthLambda
      : samplePrior(randomFor('sbc-truth-' + dataset))
    const observed = simulateDataset(SYNTHETIC_CELLS, lambdaTrue, SBI_CONFIG.sigma, randomFor(kind + '-observed-' + dataset))
    const fit = rejectionAbc(observed, randomFor(kind + '-abc-' + dataset))
    const q05 = quantile(fit.acceptedLambdas, SBI_CONFIG.centralInterval[0])
    const q95 = quantile(fit.acceptedLambdas, SBI_CONFIG.centralInterval[1])
    const posteriorMedian = quantile(fit.acceptedLambdas, 0.5)
    const zeroEventCells = observed.filter(x => x.y === 0).length
    if (zeroEventCells > 0) zeroEventDatasets++
    const base = {
      dataset,
      lambdaTrue,
      posteriorMedian,
      q05,
      q95,
      relativeError: posteriorMedian / lambdaTrue - 1,
      covered90: lambdaTrue >= q05 && lambdaTrue <= q95,
      width90: q95 - q05,
      posteriorLogVariance: variance(fit.acceptedLambdas.map(Math.log)),
      maxAcceptedDistance: fit.maxAcceptedDistance,
      zeroEventCells,
      rightCensoredApplications: sum(observed.map(x => x.rightCensored)),
      observedEvents: sum(observed.map(x => x.y)),
      observedTickSum: sum(observed.map(x => x.actualTickSum)),
    }
    if (kind === 'sbc') {
      const less = fit.acceptedLambdas.filter(x => x < lambdaTrue).length
      const equal = fit.acceptedLambdas.filter(x => x === lambdaTrue).length
      const rank = less + Math.floor(randomFor('sbc-tie-' + dataset)() * (equal + 1))
      rows.push({ ...base, rank, uniformRank: (rank + 0.5) / (SBI_CONFIG.acceptedParticles + 1) })
    } else {
      rows.push(base)
    }
    if (dataset === 0) firstPredictive = posteriorPredictive({ dEff: 10, element: 'ice' }, fit.acceptedLambdas)
  }
  return {
    rows,
    firstPredictive,
    totals: {
      datasets: rows.length,
      zeroEventDatasets,
      zeroEventCells: sum(rows.map(x => x.zeroEventCells)),
      rightCensoredApplications: sum(rows.map(x => x.rightCensoredApplications)),
      observedEvents: sum(rows.map(x => x.observedEvents)),
      observedTickSum: sum(rows.map(x => x.observedTickSum)),
    },
  }
}

const priorReferenceDraws = 32768
const priorReferenceRng = randomFor('prior-reference')
const priorReference = Array.from({ length: priorReferenceDraws }, () => samplePrior(priorReferenceRng))
const priorQ05 = quantile(priorReference, 0.05)
const priorQ95 = quantile(priorReference, 0.95)
const priorCentral90Width = priorQ95 - priorQ05
const priorLogVariance = variance(priorReference.map(Math.log))

const knownBatch = runBatch('known-truth')
const knownMedianRelativeError = quantile(knownBatch.rows.map(x => x.relativeError), 0.5)
const knownCoverage = mean(knownBatch.rows.map(x => x.covered90 ? 1 : 0))
const knownMeanWidth = mean(knownBatch.rows.map(x => x.width90))
const knownPosteriorLogVariance = mean(knownBatch.rows.map(x => x.posteriorLogVariance))
const knownMedianAbsoluteRelativeError = quantile(knownBatch.rows.map(x => Math.abs(x.relativeError)), 0.5)
const knownTruth = {
  lambda: SBI_CONFIG.knownTruthLambda,
  sigma: SBI_CONFIG.sigma,
  datasets: knownBatch.rows.length,
  cellsPerDataset: SYNTHETIC_CELLS.length,
  elements: [...new Set(SYNTHETIC_CELLS.map(x => x.element))],
  posteriorMedianRelativeError: {
    median: knownMedianRelativeError,
    mean: mean(knownBatch.rows.map(x => x.relativeError)),
    medianAbsolute: knownMedianAbsoluteRelativeError,
    maxAbsolute: Math.max(...knownBatch.rows.map(x => Math.abs(x.relativeError))),
  },
  central90: {
    coverage: knownCoverage,
    meanWidth: knownMeanWidth,
    medianWidth: quantile(knownBatch.rows.map(x => x.width90), 0.5),
    meanRelativeWidth: mean(knownBatch.rows.map(x => x.width90 / x.lambdaTrue)),
  },
  shrinkage: {
    priorReferenceDraws,
    priorMedian: quantile(priorReference, 0.5),
    priorCentral90: [priorQ05, priorQ95],
    priorCentral90Width,
    posteriorMeanCentral90Width: knownMeanWidth,
    central90WidthRatio: knownMeanWidth / priorCentral90Width,
    priorLogVariance,
    posteriorMeanLogVariance: knownPosteriorLogVariance,
    logVarianceRatio: knownPosteriorLogVariance / priorLogVariance,
  },
  censoring: knownBatch.totals,
  pass: knownMedianAbsoluteRelativeError <= SBI_CONFIG.knownTruthMedianAbsoluteRelativeErrorMax
    && knownCoverage >= SBI_CONFIG.knownTruthCoverage[0]
    && knownCoverage <= SBI_CONFIG.knownTruthCoverage[1],
  datasetsDetail: knownBatch.rows,
}

const sbcBatch = runBatch('sbc')
const sbcUniforms = sbcBatch.rows.map(x => x.uniformRank).sort((a, b) => a - b)
const rankHistogram = Array.from({ length: SBI_CONFIG.sbcBins }, () => 0)
for (const u of sbcUniforms) rankHistogram[Math.min(SBI_CONFIG.sbcBins - 1, Math.floor(u * SBI_CONFIG.sbcBins))]++
const rankMultiplicities = Array.from({ length: SBI_CONFIG.sbcBins }, () => 0)
for (let rank = 0; rank <= SBI_CONFIG.acceptedParticles; rank++) {
  const u = (rank + 0.5) / (SBI_CONFIG.acceptedParticles + 1)
  rankMultiplicities[Math.min(SBI_CONFIG.sbcBins - 1, Math.floor(u * SBI_CONFIG.sbcBins))]++
}
const histogramExpected = rankMultiplicities.map(x => sbcUniforms.length * x / (SBI_CONFIG.acceptedParticles + 1))
const chiSquareStatistic = sum(rankHistogram.map((x, i) => (x - histogramExpected[i]) ** 2 / histogramExpected[i]))
const chiSquareP = chiSquarePValue(chiSquareStatistic, SBI_CONFIG.sbcBins - 1)
const legacyExpectedPerBin = sbcUniforms.length / SBI_CONFIG.sbcBins
const legacyChiSquareStatistic = sum(rankHistogram.map(x => (x - legacyExpectedPerBin) ** 2 / legacyExpectedPerBin))
const legacyChiSquareP = chiSquarePValue(legacyChiSquareStatistic, SBI_CONFIG.sbcBins - 1)
let legacyKs = 0
for (let i = 0; i < sbcUniforms.length; i++) {
  legacyKs = Math.max(legacyKs, (i + 1) / sbcUniforms.length - sbcUniforms[i], sbcUniforms[i] - i / sbcUniforms.length)
}
const sortedRanks = sbcBatch.rows.map(x => x.rank).sort((a, b) => a - b)
let ksEcdfMaxDeviation = 0
for (let rank = 0; rank <= SBI_CONFIG.acceptedParticles; rank++) {
  const empirical = sortedRanks.filter(x => x <= rank).length / sortedRanks.length
  const expected = (rank + 1) / (SBI_CONFIG.acceptedParticles + 1)
  ksEcdfMaxDeviation = Math.max(ksEcdfMaxDeviation, Math.abs(empirical - expected))
}
let cumulativeObserved = 0
let cumulativeExpected = 0
const ecdfAtBinEdges = rankHistogram.map((count, i) => {
  cumulativeObserved += count
  cumulativeExpected += histogramExpected[i]
  return {
    edge: (i + 1) / SBI_CONFIG.sbcBins,
    empirical: cumulativeObserved / sbcUniforms.length,
    expected: cumulativeExpected / sbcUniforms.length,
    deviation: (cumulativeObserved - cumulativeExpected) / sbcUniforms.length,
  }
})
const sbc = {
  datasets: sbcBatch.rows.length,
  truth: 'lambda_true independently drawn from the same truncated lognormal prior; observed data and ABC particles independently seeded',
  rankDefinition: 'R=sum_s 1(lambda_s<lambda_true), fixed-seed randomized ties; discrete uniform support 0..128; U=(R+0.5)/129 is only the discrete histogram plotting position',
  rankHistogram,
  histogramExpected,
  rankMultiplicities,
  histogramEdges: Array.from({ length: SBI_CONFIG.sbcBins + 1 }, (_, i) => i / SBI_CONFIG.sbcBins),
  ksEcdfMaxDeviation,
  chiSquare: { statistic: chiSquareStatistic, degreesOfFreedom: SBI_CONFIG.sbcBins - 1, pValue: chiSquareP, null: 'discrete uniform R on 0..128, exact 10-bin rank multiplicities' },
  auditCorrection: {
    scope: 'same frozen datasets, R, U and histogram; corrected only the discrete-uniform null and ECDF calculation',
    before: { chiSquareStatistic: legacyChiSquareStatistic, chiSquareP: legacyChiSquareP, continuousApproximationKs: legacyKs },
    after: { chiSquareStatistic, chiSquareP, ksEcdfMaxDeviation },
  },
  ecdfAtBinEdges,
  censoring: sbcBatch.totals,
  pass: ksEcdfMaxDeviation <= SBI_CONFIG.sbcKsMax && chiSquareP >= SBI_CONFIG.sbcChiSquarePMin,
  ranks: sbcBatch.rows.map(x => ({ dataset: x.dataset, lambdaTrue: x.lambdaTrue, R: x.rank, U: x.uniformRank })),
}

function runNonIdentifiability() {
  const dEff = 10
  const n = 64
  const baseLambda = SBI_CONFIG.knownTruthLambda
  const baseSigma = SBI_CONFIG.sigma
  const targetProbability = eventProbability(baseLambda, baseSigma, dEff)
  const y = Math.round(n * targetProbability)
  const logLikelihood = p => y * Math.log(p) + (n - y) * Math.log1p(-p)
  const pairedRidge = [0.05, 0.25, 0.5, 1, 2].map(sigma => {
    let low = Math.log(SBI_CONFIG.prior.min)
    let high = Math.log(SBI_CONFIG.prior.max)
    const pLow = eventProbability(Math.exp(low), sigma, dEff)
    const pHigh = eventProbability(Math.exp(high), sigma, dEff)
    if (!(pLow <= targetProbability && targetProbability <= pHigh)) throw new Error('paired ridge leaves frozen lambda range')
    for (let iteration = 0; iteration < 80; iteration++) {
      const middle = (low + high) / 2
      if (eventProbability(Math.exp(middle), sigma, dEff) < targetProbability) low = middle
      else high = middle
    }
    const lambda = Math.exp((low + high) / 2)
    const probability = eventProbability(lambda, sigma, dEff)
    return {
      sigma,
      lambda,
      logLambda: Math.log(lambda),
      eventProbability: probability,
      effectiveCellRate: -Math.log1p(-probability) / dEff,
      logLikelihood: logLikelihood(probability),
    }
  })
  const ridgeProbability = pairedRidge[0].eventProbability
  const ridgeRate = pairedRidge[0].effectiveCellRate
  const ridgeLikelihood = pairedRidge[0].logLikelihood
  const ridge = {
    maxEventProbabilityDeviation: Math.max(...pairedRidge.map(x => Math.abs(x.eventProbability - ridgeProbability))),
    maxEffectiveCellRateDeviation: Math.max(...pairedRidge.map(x => Math.abs(x.effectiveCellRate - ridgeRate))),
    maxLogLikelihoodDeviation: Math.max(...pairedRidge.map(x => Math.abs(x.logLikelihood - ridgeLikelihood))),
    logLambdaRange: Math.max(...pairedRidge.map(x => x.logLambda)) - Math.min(...pairedRidge.map(x => x.logLambda)),
    pairs: pairedRidge,
  }

  // Variant-only diagnostic prior: lambda keeps the frozen prior; sigma is uniform
  // on the pre-existing E3 optimizer range [0.05,2]. It never tunes the candidate.
  const logLambdas = Array.from({ length: 241 }, (_, i) => Math.log(SBI_CONFIG.prior.min)
    + i * (Math.log(SBI_CONFIG.prior.max) - Math.log(SBI_CONFIG.prior.min)) / 240)
  const sigmas = Array.from({ length: 80 }, (_, i) => 0.05 + i * (2 - 0.05) / 79)
  const lambdaLogPrior = logLambdas.map(x => -0.5 * ((x - Math.log(SBI_CONFIG.prior.median)) / SBI_CONFIG.prior.logSd) ** 2)
  const lambdaPriorNorm = logSumExp(lambdaLogPrior)
  const lambdaPriorWeights = lambdaLogPrior.map(x => Math.exp(x - lambdaPriorNorm))
  const sigmaPriorWeights = sigmas.map(() => 1 / sigmas.length)
  const combinations = []
  const logPosterior = []
  for (let i = 0; i < logLambdas.length; i++) {
    for (let j = 0; j < sigmas.length; j++) {
      const lambda = Math.exp(logLambdas[i])
      const sigma = sigmas[j]
      const probability = eventProbability(lambda, sigma, dEff)
      combinations.push({ i, j, lambda, sigma, probability, effectiveCellRate: -Math.log1p(-probability) / dEff })
      logPosterior.push(lambdaLogPrior[i] - lambdaPriorNorm - Math.log(sigmas.length) + logLikelihood(probability))
    }
  }
  const posteriorNorm = logSumExp(logPosterior)
  const posteriorWeights = logPosterior.map(x => Math.exp(x - posteriorNorm))
  const priorWeights = combinations.map(x => lambdaPriorWeights[x.i] * sigmaPriorWeights[x.j])
  const posteriorLambdaWeights = logLambdas.map(() => 0)
  const posteriorSigmaWeights = sigmas.map(() => 0)
  for (let k = 0; k < combinations.length; k++) {
    posteriorLambdaWeights[combinations[k].i] += posteriorWeights[k]
    posteriorSigmaWeights[combinations[k].j] += posteriorWeights[k]
  }
  const sigmaPriorWidth = weightedQuantile(sigmas, sigmaPriorWeights, 0.95) - weightedQuantile(sigmas, sigmaPriorWeights, 0.05)
  const sigmaPosteriorWidth = weightedQuantile(sigmas, posteriorSigmaWeights, 0.95) - weightedQuantile(sigmas, posteriorSigmaWeights, 0.05)
  const logLambdaPriorWidth = weightedQuantile(logLambdas, lambdaPriorWeights, 0.95) - weightedQuantile(logLambdas, lambdaPriorWeights, 0.05)
  const logLambdaPosteriorWidth = weightedQuantile(logLambdas, posteriorLambdaWeights, 0.95) - weightedQuantile(logLambdas, posteriorLambdaWeights, 0.05)
  const rates = combinations.map(x => x.effectiveCellRate)
  const ratePriorWidth = weightedQuantile(rates, priorWeights, 0.95) - weightedQuantile(rates, priorWeights, 0.05)
  const ratePosteriorWidth = weightedQuantile(rates, posteriorWeights, 0.95) - weightedQuantile(rates, posteriorWeights, 0.05)
  const sigmaWidthRatio = sigmaPosteriorWidth / sigmaPriorWidth
  const effectiveRateWidthRatio = ratePosteriorWidth / ratePriorWidth
  const pass = ridge.logLambdaRange >= 0.2
    && ridge.maxEventProbabilityDeviation <= 1e-10
    && ridge.maxEffectiveCellRateDeviation <= 1e-10
    && ridge.maxLogLikelihoodDeviation <= 1e-8
    && sigmaWidthRatio >= 0.8
    && effectiveRateWidthRatio < sigmaWidthRatio
  return {
    design: { cells: 1, pooledSummaries: 1, summary: 'event count y out of n; tick sum deliberately excluded', n, y, dEff },
    variantPrior: { lambda: SBI_CONFIG.prior, sigma: 'uniform [0.05,2], variant only', grid: { logLambdaPoints: 241, sigmaPoints: 80 } },
    pairedRidge: ridge,
    posteriorContraction: {
      sigmaPriorCentral90Width: sigmaPriorWidth,
      sigmaPosteriorCentral90Width: sigmaPosteriorWidth,
      sigmaWidthRatio,
      logLambdaPriorCentral90Width: logLambdaPriorWidth,
      logLambdaPosteriorCentral90Width: logLambdaPosteriorWidth,
      logLambdaWidthRatio: logLambdaPosteriorWidth / logLambdaPriorWidth,
      effectiveCellRatePriorCentral90Width: ratePriorWidth,
      effectiveCellRatePosteriorCentral90Width: ratePosteriorWidth,
      effectiveCellRateWidthRatio: effectiveRateWidthRatio,
    },
    conclusion: 'One pooled event-count likelihood is constant along the paired ridge: it constrains effective cell rate, not lambda and sigma separately. SBC passage does not establish real-world parameter identifiability. The main candidate keeps sigma=0.5 fixed and never selects real-sample parameters from this variant.',
    pass,
  }
}
const nonIdentifiability = runNonIdentifiability()

const truthComponents = trainingPosteriorSharedComponents([SBI_CONFIG.knownTruthLambda])
const halfComponents = trainingPosteriorSharedComponents([SBI_CONFIG.knownTruthLambda / 2])
const doubleComponents = trainingPosteriorSharedComponents([SBI_CONFIG.knownTruthLambda * 2])
const truthSurvival = survivalFromComponents(10, 1, 10, truthComponents)
const halfSurvival = survivalFromComponents(10, 1, 10, halfComponents)
const doubleSurvival = survivalFromComponents(10, 1, 10, doubleComponents)
const sameMeanWrongShape = makeSameMeanWrongShape(truthSurvival.pmf)
const sharedCellComponents = [{ lambda: 0.05, weight: 0.25 }, { lambda: 0.2, weight: 0.75 }]
const sharedCellTotalDistribution = cellTotalDistribution({ y: 2, dEff: 4, element: 'ice' }, sharedCellComponents)
const sharedCellTotal = sharedCellTotalDistribution.pmf
const rawAuditRows = []
const auditDistribution = (model, distribution) => rawAuditRows.push({
  model,
  rawMassError: distribution.rawMassError ?? 0,
  clippedPmfEntries: distribution.clippedPmfEntries ?? 0,
  droppedComponents: distribution.droppedComponents ?? 0,
  hardViolations: distribution.hardViolations ?? 0,
})
for (const [model, distribution] of [
  ['singleTruth', truthSurvival],
  ['singleHalfRate', halfSurvival],
  ['singleDoubleRate', doubleSurvival],
  ['knownTruthAbcPosterior', knownBatch.firstPredictive],
  ['sbcAbcPosterior', sbcBatch.firstPredictive],
  ['sharedCellTotalExample', sharedCellTotalDistribution],
]) auditDistribution(model, distribution)
const pmfByModel = {
  knownTruth: truthSurvival.pmf,
  sameMeanWrongShape,
  halfRate: halfSurvival.pmf,
  doubleRate: doubleSurvival.pmf,
  knownTruthAbcPosterior: knownBatch.firstPredictive.pmf,
  sbcAbcPosterior: sbcBatch.firstPredictive.pmf,
  sharedCellTotal,
}
const moments = pmf => {
  const m = sum(pmf.map((p, x) => p * x))
  return { mean: m, variance: sum(pmf.map((p, x) => p * (x - m) ** 2)) }
}
const scorePair = (prediction, truth) => ({
  expectedNll: expectedDiscreteNll(prediction, truth),
  expectedCrps: expectedDiscreteCrps(prediction, truth),
})
const alternativeRow = (model, prediction, truth) => {
  const truthScores = scorePair(truth, truth)
  const scores = scorePair(prediction, truth)
  return {
    model,
    ...moments(prediction),
    ...scores,
    nllDeltaFromTruth: scores.expectedNll - truthScores.expectedNll,
    crpsDeltaFromTruth: scores.expectedCrps - truthScores.expectedCrps,
    truthWins: scores.expectedNll > truthScores.expectedNll && scores.expectedCrps > truthScores.expectedCrps,
  }
}
const singleEventTruth = {
  lambda: SBI_CONFIG.knownTruthLambda,
  sigma: SBI_CONFIG.sigma,
  dEff: 10,
  tau: 1,
  ...moments(truthSurvival.pmf),
  ...scorePair(truthSurvival.pmf, truthSurvival.pmf),
}
const propernessAlternatives = [
  alternativeRow('sameMeanWrongShape', sameMeanWrongShape, truthSurvival.pmf),
  alternativeRow('halfRate', halfSurvival.pmf, truthSurvival.pmf),
  alternativeRow('doubleRate', doubleSurvival.pmf, truthSurvival.pmf),
]
const singleEventPass = propernessAlternatives.every(x => x.truthWins)

const sharedJointN = 6
const sharedJointDEff = 10
const binomialCoefficient = (n, y) => {
  let result = 1
  for (let i = 1; i <= y; i++) result = result * (n - y + i) / i
  return result
}
const jointModel = (model, components) => {
  const kernel = Array.from({ length: sharedJointN + 1 }, (_, y) =>
    cellJointEventProbability({ n: sharedJointN, y, dEff: sharedJointDEff }, components))
  const rawCountPmf = kernel.map((q, y) => binomialCoefficient(sharedJointN, y) * q)
  const rawMassError = Math.abs(sum(rawCountPmf) - 1)
  const clippedPmfEntries = rawCountPmf.filter(x => !Number.isFinite(x) || x < 0).length
  const hardViolations = clippedPmfEntries + (rawMassError > 1e-8 ? 1 : 0)
  const countPmf = rawCountPmf.map(x => Math.max(0, x) / sum(rawCountPmf))
  const result = { model, kernel, countPmf, rawMassError, clippedPmfEntries, droppedComponents: 0, hardViolations }
  pmfByModel['sharedJoint' + model] = countPmf
  auditDistribution('sharedJoint' + model, result)
  return result
}
const jointTruth = jointModel('Truth', truthComponents)
const jointHalf = jointModel('HalfRate', halfComponents)
const jointDouble = jointModel('DoubleRate', doubleComponents)
const jointSameMeanCount = makeSameMeanWrongShape(jointTruth.countPmf)
const jointSameMean = {
  model: 'SameMeanWrongShape',
  countPmf: jointSameMeanCount,
  kernel: jointSameMeanCount.map((p, y) => p / binomialCoefficient(sharedJointN, y)),
}
pmfByModel.sharedJointSameMeanWrongShape = jointSameMeanCount
const jointScore = model => ({
  expectedNll: sum(jointTruth.countPmf.map((p, y) => p > 0 ? -p * Math.log(model.kernel[y]) : 0)),
  expectedCrps: expectedDiscreteCrps(model.countPmf, jointTruth.countPmf),
})
const jointTruthScores = jointScore(jointTruth)
const jointAlternatives = [jointSameMean, jointHalf, jointDouble].map(model => {
  const scores = jointScore(model)
  return {
    model: model.model,
    ...moments(model.countPmf),
    ...scores,
    nllDeltaFromTruth: scores.expectedNll - jointTruthScores.expectedNll,
    crpsDeltaFromTruth: scores.expectedCrps - jointTruthScores.expectedCrps,
    truthWins: scores.expectedNll > jointTruthScores.expectedNll && scores.expectedCrps > jointTruthScores.expectedCrps,
  }
})
const jointObservationCases = [0, 1, 3].map(y => ({
  y,
  rightCensoredApplications: sharedJointN - y,
  truthJointNll: cellJointEventNll({ n: sharedJointN, y, dEff: sharedJointDEff }, truthComponents),
  halfRateJointNll: cellJointEventNll({ n: sharedJointN, y, dEff: sharedJointDEff }, halfComponents),
  doubleRateJointNll: cellJointEventNll({ n: sharedJointN, y, dEff: sharedJointDEff }, doubleComponents),
}))
const sharedJointPass = jointAlternatives.every(x => x.truthWins)

const sharedTotalCases = [0, 1, 3].map(y => {
  const truth = cellTotalDistribution({ y, dEff: 6, element: 'ice' }, truthComponents)
  const half = cellTotalDistribution({ y, dEff: 6, element: 'ice' }, halfComponents)
  const double = cellTotalDistribution({ y, dEff: 6, element: 'ice' }, doubleComponents)
  auditDistribution('sharedTotalY' + y + 'Truth', truth)
  auditDistribution('sharedTotalY' + y + 'HalfRate', half)
  auditDistribution('sharedTotalY' + y + 'DoubleRate', double)
  const sameMean = y === 0 ? [1] : makeSameMeanWrongShape(truth.pmf)
  pmfByModel['sharedTotalY' + y + 'Truth'] = truth.pmf
  pmfByModel['sharedTotalY' + y + 'SameMeanWrongShape'] = sameMean
  pmfByModel['sharedTotalY' + y + 'HalfRate'] = half.pmf
  pmfByModel['sharedTotalY' + y + 'DoubleRate'] = double.pmf
  const truthScores = scorePair(truth.pmf, truth.pmf)
  const alternatives = [
    { model: 'sameMeanWrongShape', pmf: sameMean },
    { model: 'halfRate', pmf: half.pmf },
    { model: 'doubleRate', pmf: double.pmf },
  ].map(model => {
    const scores = scorePair(model.pmf, truth.pmf)
    return {
      model: model.model,
      ...moments(model.pmf),
      ...scores,
      nllDeltaFromTruth: scores.expectedNll - truthScores.expectedNll,
      crpsDeltaFromTruth: scores.expectedCrps - truthScores.expectedCrps,
      truthWins: y === 0 ? null : scores.expectedNll > truthScores.expectedNll && scores.expectedCrps > truthScores.expectedCrps,
    }
  })
  const degenerate = y === 0
  return {
    y,
    degenerate,
    maxObservedTotalSupport: truth.pmf.length - 1,
    truth: { ...moments(truth.pmf), ...truthScores },
    alternatives,
    pass: degenerate
      ? alternatives.every(x => x.expectedNll === 0 && x.expectedCrps === 0)
      : alternatives.every(x => x.truthWins),
  }
})
const sharedTotalPass = sharedTotalCases.every(x => x.pass)
const zeroMassTruthPmf = sharedTotalCases.find(x => x.y === 3)
const observedOutsideSupport = zeroMassTruthPmf.maxObservedTotalSupport + 1
const zeroMassProbability = zeroMassTruthPmf ? (pmfByModel.sharedTotalY3Truth[observedOutsideSupport] ?? 0) : 1
const zeroMassProbe = {
  y: 3,
  observedTotal: observedOutsideSupport,
  maxObservedTotalSupport: zeroMassTruthPmf.maxObservedTotalSupport,
  zeroMass: zeroMassProbability === 0 ? 1 : 0,
  nll: zeroMassProbability === 0 ? null : -Math.log(zeroMassProbability),
  crps: crps(pmfByModel.sharedTotalY3Truth, observedOutsideSupport),
  pass: zeroMassProbability === 0,
}

const pmfChecks = Object.entries(pmfByModel).map(([model, pmf]) => {
  const mass = sum(pmf)
  const minimumMass = Math.min(...pmf)
  const nonFinite = pmf.filter(x => !Number.isFinite(x)).length
  const massError = Math.abs(mass - 1)
  const hardViolations = (nonFinite > 0 || minimumMass < 0 || massError > 1e-8) ? 1 : 0
  return { model, support: pmf.length, mass, massError, minimumMass, nonFinite, hardViolations }
})
const survivalIdentityChecks = [
  { model: 'knownTruthAbcPosterior', error: Math.abs(knownBatch.firstPredictive.pD + knownBatch.firstPredictive.pNatural + knownBatch.firstPredictive.pBattle - 1) },
  { model: 'sbcAbcPosterior', error: Math.abs(sbcBatch.firstPredictive.pD + sbcBatch.firstPredictive.pNatural + sbcBatch.firstPredictive.pBattle - 1) },
]
const rawHardViolations = sum(rawAuditRows.map(x => x.hardViolations))
const hardViolations = sum(pmfChecks.map(x => x.hardViolations)) + rawHardViolations
  + survivalIdentityChecks.filter(x => x.error > 1e-8).length
const properness = {
  scoreTargets: 'single-event, shared-cell joint Y, and conditional shared-cell total are separate targets; cell-total scores are never compared with complete-tick scores',
  singleEvent: { truth: singleEventTruth, alternatives: propernessAlternatives, pass: singleEventPass },
  sharedCellJoint: {
    n: sharedJointN,
    dEff: sharedJointDEff,
    truth: { ...moments(jointTruth.countPmf), ...jointTruthScores },
    alternatives: jointAlternatives,
    observationCases: jointObservationCases,
    pass: sharedJointPass,
  },
  sharedCellTotal: {
    dEff: 6,
    forecast: 'training-posterior shared-component; outer y only fixes convolution order and never updates weights',
    cases: sharedTotalCases,
    pass: sharedTotalPass,
  },
  zeroMassProbe,
  pass: singleEventPass && sharedJointPass && sharedTotalPass && zeroMassProbe.pass && hardViolations === 0,
}
const conservation = {
  pmfsChecked: pmfChecks.length,
  maxMassError: Math.max(...pmfChecks.map(x => x.massError)),
  minimumMass: Math.min(...pmfChecks.map(x => x.minimumMass)),
  nonFiniteMasses: sum(pmfChecks.map(x => x.nonFinite)),
  maxSurvivalIdentityError: Math.max(...survivalIdentityChecks.map(x => x.error)),
  maxRawMassError: Math.max(...rawAuditRows.map(x => x.rawMassError)),
  droppedComponents: sum(rawAuditRows.map(x => x.droppedComponents)),
  clippedPmfEntries: sum(rawAuditRows.map(x => x.clippedPmfEntries)),
  rawHardViolations,
  hardViolations,
  checks: pmfChecks,
  rawAuditRows,
  survivalIdentityChecks,
}

const gates = {
  knownTruth: { pass: knownTruth.pass, rule: 'median(abs(lambda_hat/lambda_true-1))<=0.20 and lambda_true posterior central-90 coverage in [0.84,0.96]' },
  sbc: { pass: sbc.pass, rule: 'KS<=0.12 and chi-square df=9 p>=0.01' },
  nonIdentifiability: { pass: nonIdentifiability.pass, rule: 'exact paired ridge plus sigma central-90 width ratio>=0.8 and greater than effective-rate contraction ratio' },
  properness: { pass: properness.pass, rule: 'truth strictly wins nondegenerate single/shared joint/total expected NLL+CRPS; y=0 total delta_0 conservation; out-of-support zeroMass fail-closed; raw PMF mass errors<=1e-8 and hardViolations=0' },
}
const allGatesPass = Object.values(gates).every(x => x.pass)
const sourceSha256 = {
  guidance: sha256(fs.readFileSync(GUIDANCE)),
  core: sha256(fs.readFileSync(CORE)),
  syntheticTest: sha256(fs.readFileSync(fileURLToPath(import.meta.url))),
}
const payload = {
  schema: 1,
  candidate: SBI_CONFIG.candidate,
  experiment: 'aggregate rejection-ABC synthetic known-truth/SBC/non-identifiability/properness gates only',
  status: allGatesPass ? 'PASS_SYNTHETIC' : 'STOP_SBI',
  realSampleAllowed: allGatesPass,
  decision: allGatesPass ? 'ALLOW_REAL' : 'STOP_SBI',
  config: SBI_CONFIG,
  syntheticDesign: {
    cells: SYNTHETIC_CELLS,
    simulator: 'z~N(0,1); lambda_cell=lambda*exp(-sigma^2/2+sigma*z); X~Exp(lambda_cell); event iff X<dEff; K=max(0,floor((dEff-X)/tau_element)); X>=dEff is right-censored',
    summary: 'per element (sum y,sum actualTickSum)',
    distance: 'sum_elements (simY-Y)^2/(Y+1)+(simT-T)^2/(T+1)',
    posterior: '4096 frozen-prior particles, 128 smallest distances, equal weights; independent fixed/prior truth and SBC batches',
    sharedCellLikelihood: 'mix_c weight_c*p_c^y*(1-p_c)^(n-y); cell-total PMF mixes per-component y-fold convolutions; never mixes pD/PMF first',
    forecast: 'training-posterior shared-component forecast; outer y only fixes convolution order and never updates training weights',
  },
  knownTruth,
  sbc,
  nonIdentifiability,
  properness,
  conservation,
  gates,
  dataBoundary: {
    syntheticOnly: true,
    realResultsRead: false,
    holdoutConsumed: false,
    productionRawReplayRuntimeTouched: false,
    realSamplePermission: 'This four-gate synthetic result is the sole permission basis; no real experiment was run by this worker.',
  },
  reproducibility: {
    seed: SBI_CONFIG.seed,
    rng: 'SHA-256(seed|label) first 32 bits -> mulberry32; Box-Muller normal; independent labelled streams',
    byteDeterministic: true,
    sourceSha256,
    inputSha256: sha256(JSON.stringify(sourceSha256)),
    configSha256: sha256(JSON.stringify(SBI_CONFIG)),
    payloadHashDefinition: 'SHA-256 of this JSON payload with reproducibility.payloadSha256 omitted, serialized as JSON.stringify(payload,null,2)+LF',
  },
}
payload.reproducibility.payloadSha256 = (() => {
  const copy = { ...payload, reproducibility: { ...payload.reproducibility } }
  delete copy.reproducibility.payloadSha256
  return sha256(serialize(copy))
})()
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, serialize(payload))
const outputBytes = fs.readFileSync(OUT)
const outputSha256 = sha256(outputBytes)

console.log('KNOWN_TRUTH ' + JSON.stringify({ medianRelativeError: knownTruth.posteriorMedianRelativeError.median, medianAbsoluteRelativeError: knownTruth.posteriorMedianRelativeError.medianAbsolute, coverage90: knownTruth.central90.coverage, meanWidth90: knownTruth.central90.meanWidth, widthRatio: knownTruth.shrinkage.central90WidthRatio, logVarianceRatio: knownTruth.shrinkage.logVarianceRatio, censoring: knownTruth.censoring, pass: knownTruth.pass }))
console.log('SBC ' + JSON.stringify({ histogram: sbc.rankHistogram, histogramExpected: sbc.histogramExpected, ksEcdfMaxDeviation: sbc.ksEcdfMaxDeviation, chiSquareP: sbc.chiSquare.pValue, auditCorrection: sbc.auditCorrection, pass: sbc.pass }))
console.log('NON_IDENTIFIABILITY ' + JSON.stringify({ ridge: nonIdentifiability.pairedRidge, contraction: nonIdentifiability.posteriorContraction, pass: nonIdentifiability.pass }))
console.log('PROPERNESS ' + JSON.stringify({ singleEvent: properness.singleEvent, sharedJoint: properness.sharedCellJoint, sharedTotal: properness.sharedCellTotal, zeroMassProbe: properness.zeroMassProbe, hardViolations: conservation.hardViolations, pass: properness.pass }))
console.log('SYNTHETIC_GATES ' + JSON.stringify({ gates, decision: payload.decision, realSampleAllowed: payload.realSampleAllowed }))
console.log('SYNTHETIC_INPUT_SHA256 ' + payload.reproducibility.inputSha256)
console.log('SYNTHETIC_PAYLOAD_SHA256 ' + payload.reproducibility.payloadSha256)
console.log('SYNTHETIC_OUTPUT_SHA256 ' + outputSha256)

test('frozen simulator, ABC distance, and synthetic censoring design', () => {
  assert.equal(SBI_CONFIG.priorParticles, 4096)
  assert.equal(SBI_CONFIG.acceptedParticles, 128)
  assert.equal(SBI_CONFIG.sigma, 0.5)
  assert.equal(SBI_CONFIG.knownTruthLambda, 0.073)
  assert.ok(SYNTHETIC_CELLS.length > 1)
  assert.ok(new Set(SYNTHETIC_CELLS.map(x => x.element)).size > 1)
  assert.ok(knownTruth.censoring.zeroEventCells > 0)
  assert.ok(knownTruth.censoring.rightCensoredApplications > 0)
  const observed = [{ element: 'ice', Y: 2, T: 3 }, { element: 'fire', Y: 0, T: 0 }]
  const simulated = [{ element: 'ice', Y: 1, T: 5 }, { element: 'fire', Y: 0, T: 0 }]
  assert.equal(abcDistance(simulated, observed), 1 / 3 + 4 / 4)
})

test('shared-cell joint likelihood and total PMF mix after component calculations', () => {
  const components = sharedCellComponents
  const cell = { n: 3, y: 2, dEff: 8, element: 'ice' }
  const probabilities = components.map(x => -Math.expm1(-x.lambda * cell.dEff))
  const expected = sum(components.map((x, i) => x.weight * probabilities[i] ** cell.y * (1 - probabilities[i]) ** (cell.n - cell.y)))
  assert.ok(Math.abs(cellJointEventProbability(cell, components) - expected) <= 1e-15)
  assert.ok(Math.abs(cellJointEventNll(cell, components) + Math.log(expected)) <= 1e-12)
  const mixedP = sum(components.map((x, i) => x.weight * probabilities[i]))
  const wrongNaive = mixedP ** cell.y * (1 - mixedP) ** (cell.n - cell.y)
  assert.ok(Math.abs(expected - wrongNaive) > 1e-8)
  const single = cellJointEventProbability(cell, [{ lambda: components[0].lambda, weight: 1 }])
  assert.ok(Math.abs(single - probabilities[0] ** cell.y * (1 - probabilities[0]) ** (cell.n - cell.y)) <= 1e-15)

  const totalCell = { y: 2, dEff: 4, element: 'ice' }
  const singlePmfs = components.map(x => survivalFromComponents(4, 1, 4, [{ lambda: x.lambda, weight: 1 }]).pmf)
  const convolutions = singlePmfs.map(pmf => convolvePmf(pmf, pmf))
  const expectedTotal = Array.from({ length: 9 }, (_, i) => sum(components.map((x, j) => x.weight * convolutions[j][i])))
  const actualTotal = cellTotalPmf(totalCell, components)
  assert.equal(actualTotal.length, expectedTotal.length)
  for (let i = 0; i < actualTotal.length; i++) assert.ok(Math.abs(actualTotal[i] - expectedTotal[i]) <= 1e-12)
  const mixedSingle = survivalFromComponents(4, 1, 4, components).pmf
  const wrongConvolvedMixture = convolvePmf(mixedSingle, mixedSingle)
  assert.ok(Math.max(...actualTotal.map((x, i) => Math.abs(x - wrongConvolvedMixture[i]))) > 1e-8)
})

test('PMF conservation and properness gold standard', () => {
  assert.equal(conservation.hardViolations, 0)
  assert.ok(conservation.maxMassError <= 1e-8)
  assert.ok(conservation.minimumMass >= 0)
  assert.equal(conservation.nonFiniteMasses, 0)
  assert.equal(conservation.droppedComponents, 0)
  assert.equal(conservation.clippedPmfEntries, 0)
  assert.ok(conservation.maxRawMassError <= 1e-8)
  const single = properness.singleEvent
  const sameMean = single.alternatives.find(x => x.model === 'sameMeanWrongShape')
  assert.ok(Math.abs(sameMean.mean - single.truth.mean) <= 1e-12)
  assert.ok(Math.abs(sameMean.variance - single.truth.variance) > 1e-8)
  for (const alternative of single.alternatives) {
    assert.ok(alternative.expectedNll > single.truth.expectedNll, alternative.model + ' single NLL')
    assert.ok(alternative.expectedCrps > single.truth.expectedCrps, alternative.model + ' single CRPS')
  }
  for (const alternative of properness.sharedCellJoint.alternatives) assert.equal(alternative.truthWins, true)
  assert.deepEqual(properness.sharedCellJoint.observationCases.map(x => x.y), [0, 1, 3])
  assert.ok(properness.sharedCellJoint.observationCases.every(x => x.rightCensoredApplications > 0))
  assert.deepEqual(properness.sharedCellTotal.cases.map(x => x.y), [0, 1, 3])
  assert.equal(properness.sharedCellTotal.cases[0].degenerate, true)
  for (const testCase of properness.sharedCellTotal.cases.slice(1)) {
    for (const alternative of testCase.alternatives) assert.equal(alternative.truthWins, true)
  }
  assert.equal(properness.zeroMassProbe.zeroMass, 1)
  assert.equal(properness.zeroMassProbe.nll, null)
  assert.ok(Number.isFinite(properness.zeroMassProbe.crps))
  assert.throws(() => survivalFromComponents(4, 1, 4, [{ lambda: NaN, weight: 1 }]), /hard violation/)
  assert.throws(() => cellJointEventProbability({ n: 2, y: 1, dEff: 4 }, [{ lambda: 0.1, weight: -1 }]), /hard violation/)
  assert.equal(properness.pass, true)
})

test('known-truth recovery and prior-to-posterior contraction gate', () => {
  assert.ok(knownTruth.datasets >= 256)
  assert.ok(Number.isFinite(knownTruth.posteriorMedianRelativeError.median))
  assert.ok(knownTruth.shrinkage.central90WidthRatio < 1)
  assert.ok(knownTruth.shrinkage.logVarianceRatio < 1)
  assert.ok(knownTruth.posteriorMedianRelativeError.medianAbsolute <= 0.20)
  assert.ok(knownTruth.central90.coverage >= 0.84 && knownTruth.central90.coverage <= 0.96)
  assert.equal(knownTruth.pass, true)
})

test('SBC rank histogram, KS, chi-square, and ECDF gate', () => {
  assert.ok(sbc.datasets >= 256)
  assert.equal(sum(sbc.rankHistogram), sbc.datasets)
  assert.equal(sbc.ranks.length, sbc.datasets)
  assert.ok(sbc.ranks.every(x => Number.isInteger(x.R) && x.R >= 0 && x.R <= 128))
  assert.ok(sbc.ranks.every(x => Math.abs(x.U - (x.R + 0.5) / 129) <= 1e-15))
  assert.equal(sum(sbc.rankMultiplicities), 129)
  assert.ok(Math.abs(sbc.auditCorrection.before.chiSquareStatistic - 23.609375) <= 1e-12)
  assert.ok(Math.abs(sbc.auditCorrection.before.chiSquareP - 0.004963533705554183) <= 1e-15)
  assert.ok(Math.abs(sbc.auditCorrection.before.continuousApproximationKs - 0.11418968023255816) <= 1e-15)
  assert.ok(Math.abs(chiSquarePValue(2, 2) - Math.exp(-1)) < 1e-12)
  assert.ok(sbc.ksEcdfMaxDeviation <= 0.12)
  assert.ok(sbc.chiSquare.pValue >= 0.01)
  assert.equal(sbc.pass, true)
})

test('single pooled summary leaves lambda/sigma paired ridge unidentified', () => {
  assert.ok(nonIdentifiability.pairedRidge.logLambdaRange >= 0.2)
  assert.ok(nonIdentifiability.pairedRidge.maxEventProbabilityDeviation <= 1e-10)
  assert.ok(nonIdentifiability.pairedRidge.maxEffectiveCellRateDeviation <= 1e-10)
  assert.ok(nonIdentifiability.pairedRidge.maxLogLikelihoodDeviation <= 1e-8)
  assert.ok(nonIdentifiability.posteriorContraction.sigmaWidthRatio >= 0.8)
  assert.ok(nonIdentifiability.posteriorContraction.effectiveCellRateWidthRatio < nonIdentifiability.posteriorContraction.sigmaWidthRatio)
  assert.equal(nonIdentifiability.pass, true)
})

test('output hashes, status, and real-sample permission are internally consistent', () => {
  const raw = fs.readFileSync(OUT, 'utf8')
  assert.equal(raw, serialize(payload))
  const restored = JSON.parse(raw)
  const restoredHash = restored.reproducibility.payloadSha256
  delete restored.reproducibility.payloadSha256
  assert.equal(sha256(serialize(restored)), restoredHash)
  assert.equal(restored.reproducibility.inputSha256, payload.reproducibility.inputSha256)
  assert.equal(restored.realSampleAllowed, allGatesPass)
  assert.equal(restored.decision, allGatesPass ? 'ALLOW_REAL' : 'STOP_SBI')
  assert.equal(restored.dataBoundary.realResultsRead, false)
  assert.equal(restored.dataBoundary.holdoutConsumed, false)
})
