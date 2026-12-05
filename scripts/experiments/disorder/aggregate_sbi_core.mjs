// @zc-candidate disorder-aggregate-sbi
import crypto from 'node:crypto'

export const SBI_CONFIG = Object.freeze({
  candidate: 'disorder-aggregate-sbi',
  seed: 20261205,
  knownTruthLambda: 0.073,
  sigma: 0.5,
  prior: Object.freeze({ median: 0.073, logSd: 1, min: 0.005, max: 0.5 }),
  priorParticles: 4096,
  acceptedParticles: 128,
  datasetsPerBatch: 256,
  centralInterval: Object.freeze([0.05, 0.95]),
  sbcBins: 10,
  sbcKsMax: 0.12,
  sbcChiSquarePMin: 0.01,
  knownTruthMedianAbsoluteRelativeErrorMax: 0.20,
  knownTruthCoverage: Object.freeze([0.84, 0.96]),
  quadrature: Object.freeze({ min: -4, max: 4, step: 0.2 }),
})

export const TAU = Object.freeze({ ice: 1, electric: 1, ether: 0.5, physical: 1, fire: 0.5 })

// Frozen before any synthetic gate is evaluated: four elements, repeated cells,
// low-horizon fire cells supply zero-event cases, and X >= dEff is right-censored.
export const SYNTHETIC_CELLS = Object.freeze([
  Object.freeze({ id: 'synthetic-ice-a', team: 'synthetic', pair: 'synthetic', element: 'ice', n: 12, dEff: 10, fitEligible: true }),
  Object.freeze({ id: 'synthetic-ice-b', team: 'synthetic', pair: 'synthetic', element: 'ice', n: 10, dEff: 7, fitEligible: true }),
  Object.freeze({ id: 'synthetic-electric-a', team: 'synthetic', pair: 'synthetic', element: 'electric', n: 12, dEff: 12, fitEligible: true }),
  Object.freeze({ id: 'synthetic-electric-b', team: 'synthetic', pair: 'synthetic', element: 'electric', n: 8, dEff: 6, fitEligible: true }),
  Object.freeze({ id: 'synthetic-ether-a', team: 'synthetic', pair: 'synthetic', element: 'ether', n: 12, dEff: 10, fitEligible: true }),
  Object.freeze({ id: 'synthetic-ether-b', team: 'synthetic', pair: 'synthetic', element: 'ether', n: 10, dEff: 5, fitEligible: true }),
  Object.freeze({ id: 'synthetic-fire-a', team: 'synthetic', pair: 'synthetic', element: 'fire', n: 8, dEff: 3, fitEligible: true }),
  Object.freeze({ id: 'synthetic-fire-b', team: 'synthetic', pair: 'synthetic', element: 'fire', n: 6, dEff: 2, fitEligible: true }),
])

export const NORMAL_QUANTILE_GRID = Object.freeze(Array.from({ length: 41 }, (_, i) => -4 + i * 0.2))
export const NORMAL_QUANTILE_WEIGHT = Object.freeze((() => {
  const raw = NORMAL_QUANTILE_GRID.map(z => Math.exp(-0.5 * z * z))
  const total = sum(raw)
  return raw.map(x => x / total)
})())

export function sum(values) {
  return values.reduce((a, b) => a + b, 0)
}

export function mean(values) {
  return values.length ? sum(values) / values.length : NaN
}

export function variance(values) {
  if (!values.length) return NaN
  const m = mean(values)
  return mean(values.map(x => (x - m) ** 2))
}

export function quantile(values, q) {
  if (!values.length) throw new Error('quantile of empty sample')
  const sorted = [...values].sort((a, b) => a - b)
  const position = Math.max(0, Math.min(1, q)) * (sorted.length - 1)
  const low = Math.floor(position)
  const high = Math.ceil(position)
  return sorted[low] + (position - low) * (sorted[high] - sorted[low])
}

export function weightedQuantile(values, weights, q) {
  if (values.length !== weights.length || !values.length) throw new Error('invalid weighted quantile input')
  const pairs = values.map((value, i) => ({ value, weight: weights[i] })).sort((a, b) => a.value - b.value)
  const total = sum(pairs.map(x => x.weight))
  if (!(total > 0) || pairs.some(x => !Number.isFinite(x.value) || !(x.weight >= 0))) throw new Error('invalid weighted quantile weights')
  const target = Math.max(0, Math.min(1, q)) * total
  let cumulative = 0
  for (const pair of pairs) {
    cumulative += pair.weight
    if (cumulative >= target) return pair.value
  }
  return pairs[pairs.length - 1].value
}

export function hashSeed(label) {
  return Number.parseInt(crypto.createHash('sha256').update(String(label)).digest('hex').slice(0, 8), 16)
}

export function mulberry32(seed) {
  let state = seed >>> 0
  return () => {
    let t = state = (state + 0x6D2B79F5) >>> 0
    t = Math.imul(t ^ t >>> 15, t | 1)
    t ^= t + Math.imul(t ^ t >>> 7, t | 61)
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

export function randomFor(label) {
  return mulberry32(hashSeed(SBI_CONFIG.seed + '|' + label))
}

export function standardNormal(rng) {
  const u = 1 - rng()
  const v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

export function samplePrior(rng, config = SBI_CONFIG) {
  const { median, logSd, min, max } = config.prior
  const center = Math.log(median)
  const low = Math.log(min)
  const high = Math.log(max)
  for (let attempt = 0; attempt < 10000; attempt++) {
    const logLambda = center + logSd * standardNormal(rng)
    if (logLambda >= low && logLambda <= high) return Math.exp(logLambda)
  }
  throw new Error('truncated log-lambda prior rejection sampler did not converge')
}

function validateCell(cell) {
  if (!Number.isInteger(cell.n) || cell.n < 0) throw new Error('cell n must be a nonnegative integer')
  if (!Number.isFinite(cell.dEff) || cell.dEff < 0) throw new Error('cell dEff must be nonnegative')
  if (!(TAU[cell.element] > 0)) throw new Error('unknown synthetic element ' + cell.element)
}

export function simulateDataset(cells, lambda, sigma, rng) {
  if (!(lambda > 0) || !(sigma >= 0)) throw new Error('invalid simulator parameters')
  return cells.map(cell => {
    validateCell(cell)
    const z = standardNormal(rng)
    const lambdaCell = lambda * Math.exp(-sigma * sigma / 2 + sigma * z)
    const tau = TAU[cell.element]
    let y = 0
    let actualTickSum = 0
    for (let application = 0; application < cell.n; application++) {
      const X = -Math.log1p(-rng()) / lambdaCell
      if (X < cell.dEff) {
        y++
        actualTickSum += Math.max(0, Math.floor((cell.dEff - X) / tau))
      }
    }
    return {
      id: cell.id,
      team: cell.team,
      pair: cell.pair,
      element: cell.element,
      n: cell.n,
      y,
      dEff: cell.dEff,
      fitEligible: cell.fitEligible,
      events: y,
      actualTickSum,
      rightCensored: cell.n - y,
    }
  })
}

export function summarizeByElement(cells) {
  const summaries = new Map()
  for (const cell of cells) {
    if (cell.fitEligible === false || !(cell.dEff > 0)) continue
    const current = summaries.get(cell.element) ?? { element: cell.element, Y: 0, T: 0 }
    current.Y += cell.y
    current.T += cell.actualTickSum
    summaries.set(cell.element, current)
  }
  return [...summaries.values()]
}

export function abcDistance(simulatedSummary, observedSummary) {
  const observed = new Map(observedSummary.map(x => [x.element, x]))
  const simulated = new Map(simulatedSummary.map(x => [x.element, x]))
  const elements = [...new Set([...observed.keys(), ...simulated.keys()])].sort()
  return sum(elements.map(element => {
    const obs = observed.get(element) ?? { Y: 0, T: 0 }
    const sim = simulated.get(element) ?? { Y: 0, T: 0 }
    return (sim.Y - obs.Y) ** 2 / (obs.Y + 1) + (sim.T - obs.T) ** 2 / (obs.T + 1)
  }))
}

export function rejectionAbc(observedCells, rng, config = SBI_CONFIG) {
  const observedSummary = summarizeByElement(observedCells)
  const particles = []
  for (let index = 0; index < config.priorParticles; index++) {
    const lambda = samplePrior(rng, config)
    const simulatedCells = simulateDataset(observedCells, lambda, config.sigma, rng)
    const distance = abcDistance(summarizeByElement(simulatedCells), observedSummary)
    if (!Number.isFinite(distance)) throw new Error('non-finite ABC distance')
    particles.push({ index, lambda, distance })
  }
  particles.sort((a, b) => a.distance - b.distance || a.index - b.index)
  const accepted = particles.slice(0, config.acceptedParticles)
  return {
    accepted,
    acceptedLambdas: accepted.map(x => x.lambda),
    maxAcceptedDistance: accepted[accepted.length - 1].distance,
    minRejectedDistance: particles[config.acceptedParticles].distance,
    observedSummary,
  }
}

export function posteriorComponents(lambdas, sigma = SBI_CONFIG.sigma) {
  if (!lambdas.length) throw new Error('empty posterior')
  return lambdas.flatMap(lambda => NORMAL_QUANTILE_GRID.map((z, i) => ({
    lambda: lambda * Math.exp(-sigma * sigma / 2 + sigma * z),
    weight: NORMAL_QUANTILE_WEIGHT[i] / lambdas.length,
  })))
}

export function survivalFromComponents(d, tau, C, components) {
  const normalized = normalizedComponents(components)
  const exponentialF = lambda => x => x <= 0 ? 0 : -Math.expm1(-lambda * x)
  const mixtureF = x => sum(normalized.map(c => c.weight * exponentialF(c.lambda)(Math.max(0, x))))
  const horizon = Math.max(0, Math.min(d, C))
  const pD = mixtureF(horizon)
  const M = Math.max(0, Math.floor(d / tau))
  const unconditionalExceedance = Array.from({ length: M + 1 }, (_, k) =>
    k === 0 ? pD : mixtureF(Math.max(0, Math.min(d - k * tau, C))))
  const unconditionalTicks = sum(unconditionalExceedance.slice(1))
  const rawPmf = Array.from({ length: M + 1 }, (_, n) => {
    if (!(pD > 0)) return n === 0 ? 1 : 0
    const geN = n === 0 ? 1 : unconditionalExceedance[n] / pD
    const geNext = n + 1 > M ? 0 : unconditionalExceedance[n + 1] / pD
    return geN - geNext
  })
  const rawMass = sum(rawPmf)
  const rawMassError = Math.abs(rawMass - 1)
  const clippedPmfEntries = rawPmf.filter(x => !Number.isFinite(x) || x < 0).length
  const cleaned = rawPmf.map(x => Math.max(0, x))
  const cleanMass = sum(cleaned)
  const normalizedPmf = cleaned.map(x => x / cleanMass)
  const hardViolations = clippedPmfEntries + (rawMassError > 1e-8 ? 1 : 0)
  return {
    rawMassError,
    clippedPmfEntries,
    droppedComponents: 0,
    hardViolations,
    ticks: sum(normalizedPmf.map((p, n) => p * n)),
    unconditionalTicks,
    pD,
    pNatural: C >= d ? 1 - mixtureF(d) : 0,
    pBattle: C < d ? 1 - mixtureF(C) : 0,
    pZeroConditional: normalizedPmf[0] ?? 1,
    pmf: normalizedPmf,
  }
}

// Single-event posterior predictive only. For y>1 observations sharing one
// lambda_cell, use cellJointEvent*/cellTotalPmf below: mixing pD or convolving
// an already-mixed PMF would incorrectly make the within-cell rates independent.
export function posteriorPredictive(cell, lambdas, sigma = SBI_CONFIG.sigma) {
  return survivalFromComponents(cell.dEff, TAU[cell.element], cell.dEff, posteriorComponents(lambdas, sigma))
}

// Frozen training-posterior shared-component forecast: outer y/n never updates
// these weights. outer y only selects the convolution order in cellTotalPmf.
export function trainingPosteriorSharedComponents(lambdas, sigma = SBI_CONFIG.sigma) {
  return posteriorComponents(lambdas, sigma)
}

function normalizedComponents(components) {
  if (!Array.isArray(components) || !components.length) throw new Error('hard violation: empty raw components')
  const invalid = components.filter(x => !Number.isFinite(x.lambda) || !(x.lambda > 0)
    || !Number.isFinite(x.weight) || !(x.weight >= 0)).length
  if (invalid) throw new Error('hard violation: every raw component must have finite lambda>0 and finite weight>=0')
  const total = sum(components.map(x => x.weight))
  if (!Number.isFinite(total) || !(total > 0)) throw new Error('hard violation: raw component weights have no positive finite mass')
  return components.map(x => ({ lambda: x.lambda, weight: x.weight / total }))
}

export function cellJointEventLogProbability(cell, components) {
  const { n, y, dEff } = cell
  if (!Number.isInteger(n) || !Number.isInteger(y) || n < 0 || y < 0 || y > n || !(dEff >= 0)) {
    throw new Error('invalid shared-cell event observation')
  }
  const terms = normalizedComponents(components).map(component => {
    const p = -Math.expm1(-component.lambda * dEff)
    const eventTerm = y === 0 ? 0 : p > 0 ? y * Math.log(p) : -Infinity
    const censorTerm = n === y ? 0 : p < 1 ? (n - y) * Math.log1p(-p) : -Infinity
    return Math.log(component.weight) + eventTerm + censorTerm
  })
  return logSumExp(terms)
}

export function cellJointEventProbability(cell, components) {
  return Math.exp(cellJointEventLogProbability(cell, components))
}

export function cellJointEventNll(cell, components) {
  return -cellJointEventLogProbability(cell, components)
}

export function convolvePmf(left, right) {
  const result = Array.from({ length: left.length + right.length - 1 }, () => 0)
  for (let i = 0; i < left.length; i++) {
    for (let j = 0; j < right.length; j++) result[i + j] += left[i] * right[j]
  }
  return result
}

export function cellTotalDistribution(cell, components) {
  const { y, dEff, element } = cell
  if (!Number.isInteger(y) || y < 0) throw new Error('invalid shared-cell event count')
  const normalized = normalizedComponents(components)
  if (y === 0) return { pmf: [1], rawMassError: 0, clippedPmfEntries: 0, droppedComponents: 0, hardViolations: 0 }
  const tau = TAU[element]
  if (!(tau > 0)) throw new Error('unknown synthetic element ' + element)
  const maxTicks = y * Math.max(0, Math.floor(dEff / tau))
  const mixed = Array.from({ length: maxTicks + 1 }, () => 0)
  let hardViolations = 0
  let componentRawMassError = 0
  let clippedPmfEntries = 0
  for (const component of normalized) {
    const single = survivalFromComponents(dEff, tau, dEff, [{ lambda: component.lambda, weight: 1 }])
    hardViolations += single.hardViolations
    componentRawMassError = Math.max(componentRawMassError, single.rawMassError)
    clippedPmfEntries += single.clippedPmfEntries
    let total = [1]
    for (let event = 0; event < y; event++) total = convolvePmf(total, single.pmf)
    for (let tick = 0; tick < total.length; tick++) mixed[tick] += component.weight * total[tick]
  }
  const rawMass = sum(mixed)
  const rawMassError = Math.abs(rawMass - 1)
  const mixedClipped = mixed.filter(x => !Number.isFinite(x) || x < 0).length
  clippedPmfEntries += mixedClipped
  hardViolations += mixedClipped + (rawMassError > 1e-8 ? 1 : 0)
  const cleaned = mixed.map(x => Math.max(0, x))
  const cleanMass = sum(cleaned)
  return {
    pmf: cleaned.map(x => x / cleanMass),
    rawMassError: Math.max(rawMassError, componentRawMassError),
    clippedPmfEntries,
    droppedComponents: 0,
    hardViolations,
  }
}

export function cellTotalPmf(cell, components) {
  return cellTotalDistribution(cell, components).pmf
}

export function eventProbability(lambda, sigma, dEff) {
  return sum(NORMAL_QUANTILE_GRID.map((z, i) => {
    const lambdaCell = lambda * Math.exp(-sigma * sigma / 2 + sigma * z)
    return NORMAL_QUANTILE_WEIGHT[i] * -Math.expm1(-lambdaCell * dEff)
  }))
}

export function crps(pmf, y) {
  const first = sum(pmf.map((p, x) => p * Math.abs(x - y)))
  const second = sum(pmf.map((p, x) => p * sum(pmf.map((q, z) => q * Math.abs(x - z)))))
  return first - 0.5 * second
}

export function expectedDiscreteNll(prediction, truth) {
  return sum(truth.map((p, y) => {
    if (p === 0) return 0
    const mass = prediction[y] ?? 0
    return mass > 0 ? -p * Math.log(mass) : Infinity
  }))
}

export function expectedDiscreteCrps(prediction, truth) {
  return sum(truth.map((p, y) => p * crps(prediction, y)))
}

export function discreteQuantile(pmf, q) {
  let cumulative = 0
  for (let i = 0; i < pmf.length; i++) {
    cumulative += pmf[i]
    if (cumulative >= q) return i
  }
  return Math.max(0, pmf.length - 1)
}

export function makeSameMeanWrongShape(pmf, epsilon = 0.25) {
  const M = pmf.length - 1
  if (!(M > 0)) throw new Error('same-mean alternative needs nondegenerate support')
  const mu = sum(pmf.map((p, x) => p * x))
  const extreme = Array.from({ length: M + 1 }, (_, x) => x === 0 ? 1 - mu / M : x === M ? mu / M : 0)
  const alternative = pmf.map((p, x) => (1 - epsilon) * p + epsilon * extreme[x])
  const rawMassError = Math.abs(sum(alternative) - 1)
  const invalid = alternative.some(x => !Number.isFinite(x) || x < 0)
  if (invalid || rawMassError > 1e-8) throw new Error('hard violation: invalid raw same-mean PMF')
  const mass = sum(alternative)
  return alternative.map(x => x / mass)
}

export function logSumExp(values) {
  if (!values.length) throw new Error('logSumExp of empty input')
  const peak = Math.max(...values)
  if (peak === -Infinity) return -Infinity
  return peak + Math.log(sum(values.map(x => Math.exp(x - peak))))
}

function logGamma(x) {
  const coefficients = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012,
    9.9843695780195716e-6, 1.5056327351493116e-7,
  ]
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x)
  let a = 0.99999999999980993
  const z = x - 1
  for (let i = 0; i < coefficients.length; i++) a += coefficients[i] / (z + i + 1)
  const t = z + coefficients.length - 0.5
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a)
}

// Regularized upper incomplete gamma Q(a,x), Numerical Recipes series/CF.
function gammaQ(a, x) {
  if (x < 0 || !(a > 0)) throw new Error('invalid gammaQ input')
  if (x === 0) return 1
  const gln = logGamma(a)
  if (x < a + 1) {
    let ap = a
    let term = 1 / a
    let total = term
    for (let n = 1; n <= 1000; n++) {
      ap++
      term *= x / ap
      total += term
      if (Math.abs(term) <= Math.abs(total) * 3e-14) break
    }
    return Math.max(0, Math.min(1, 1 - total * Math.exp(-x + a * Math.log(x) - gln)))
  }
  const fpmin = 1e-300
  let b = x + 1 - a
  let c = 1 / fpmin
  let d = 1 / Math.max(fpmin, b)
  let h = d
  for (let i = 1; i <= 1000; i++) {
    const an = -i * (i - a)
    b += 2
    d = an * d + b
    if (Math.abs(d) < fpmin) d = fpmin
    c = b + an / c
    if (Math.abs(c) < fpmin) c = fpmin
    d = 1 / d
    const delta = d * c
    h *= delta
    if (Math.abs(delta - 1) < 3e-14) break
  }
  return Math.max(0, Math.min(1, Math.exp(-x + a * Math.log(x) - gln) * h))
}

export function chiSquarePValue(statistic, degreesOfFreedom) {
  if (statistic < 0 || !(degreesOfFreedom > 0)) throw new Error('invalid chi-square input')
  return gammaQ(degreesOfFreedom / 2, statistic / 2)
}
