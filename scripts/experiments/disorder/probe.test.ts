import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { disorderRemainingTime } from '@/core/anomalyPool/eventWindows'
import { anomalyTickProfile, planDisorderEvents, simulateTriggerCount } from '@/core/anomalyPool/helpers'

/**
 * Offline survival/count-model probe. No production files are imported by production code.
 * @zc-candidate disorder-hybrid-e0-e4
 * Canonical tracked copy recovered from docs-local/disorder-hybrid-experiments-20261204.
 * Frozen before seeing survival results:
 * - same 16 battles / 35 cells / 211 valid raw Disorder rows as the mean-model probe;
 * - LOBO is primary; exact-team-held-out is secondary (five teams);
 * - global mean is an event-weighted arithmetic mean over training rows only;
 * - Exp oracle uses current valid n_D, Exp predicted-n uses planDisorderEvents only;
 * - global Exp/Weibull fit count likelihood on training scenes only;
 * - Weibull has one shared shape and one shared rate, optimized deterministically;
 * - d_eff = max(d - openingGap / calculatorTriggerCount, 0), C = d_eff (no per-instance tail input);
 * - no real apply/overwrite ages or remaining T are predictor inputs.
 */

const ROOT = '/mnt/f/3.2/Combat Logs'
const OUT = path.resolve(process.env.DISORDER_RESULTS_OUT ?? 'docs-local/disorder-hybrid-experiments-20261204/results.json')
const BASE_MULTIPLIER = 450
const TICK = {
  ice: { multiplier: 7.5, interval: 1 },
  electric: { multiplier: 125, interval: 1 },
  ether: { multiplier: 62.5, interval: 0.5 },
  physical: { multiplier: 7.5, interval: 1 },
  fire: { multiplier: 50, interval: 0.5 },
} as const
type Element = keyof typeof TICK
type Row = Record<string, any>
const MODELS = [
  'current-alpha',
  'current-no-floor',
  'uniform-full',
  'global-mean',
  'exp-oracle-n',
  'exp-predicted-n',
  'exp-global-count',
  'weibull-global-count',
  'exp-no-pooling',
  'exp-partial-pooling',
  'aft-aggregate',
] as const
type Model = typeof MODELS[number]
type Protocol = 'LOBO' | 'TEAM_HELD_OUT'

const SAMPLES = [
  { id: '2026-11-27/Attempt 3', team: '普薇蕾', pair: '普薇', agents: ['1541', '1331', '1581'] },
  { id: '2026-11-27/Battle 29', team: '普薇蕾', pair: '普薇', agents: ['1541', '1331', '1581'] },
  { id: '2026-11-30/Battle 6', team: '普薇蕾', pair: '普薇', agents: ['1541', '1331', '1581'] },
  { id: '2026-12-01/Battle 12', team: '普薇柚', pair: '普薇', agents: ['1541', '1331', '1411'] },
  { id: '2026-12-03/Battle 38', team: '普薇柚', pair: '普薇', agents: ['1541', '1331', '1411'] },
  { id: '2026-12-03/Battle 41', team: '普薇柚', pair: '普薇', agents: ['1541', '1331', '1411'] },
  { id: '2026-11-22/Battle 3', team: '卡薇柚', pair: '卡薇', agents: ['1651', '1331', '1411'] },
  { id: '2026-11-23/Battle 5', team: '卡薇蕾', pair: '卡薇', agents: ['1651', '1331', '1581'] },
  { id: '2026-11-23/Battle 9', team: '卡薇蕾', pair: '卡薇', agents: ['1651', '1331', '1581'] },
  { id: '2026-11-24/Battle 11', team: '卡薇蕾', pair: '卡薇', agents: ['1651', '1331', '1581'] },
  { id: '2026-11-24/Battle 12', team: '卡薇柳', pair: '卡薇', agents: ['1651', '1331', '1221'] },
  { id: '2026-11-25/Battle 15', team: '卡薇蕾', pair: '卡薇', agents: ['1651', '1331', '1581'] },
  { id: '2026-11-27/Battle 36', team: '卡薇蕾', pair: '卡薇', agents: ['1651', '1331', '1581'] },
  { id: '2026-11-30/Battle 1', team: '卡薇蕾', pair: '卡薇', agents: ['1651', '1331', '1581'] },
  { id: '2026-11-30/Battle 2', team: '卡薇蕾', pair: '卡薇', agents: ['1651', '1331', '1581'] },
  { id: '2026-11-30/Battle 7', team: '卡薇蕾', pair: '卡薇', agents: ['1651', '1331', '1581'] },
] as const

type Disorder = {
  seq: number
  element: Element
  rawMultiplier: number
  actualTicks: number
  weight: number
  owner: string | null
}
type ElementInput = { element: Element; totalBuildUp: number; triggerCount: number; applierSlot: number }
type CountObservation = {
  sample: string
  team: string
  pair: string
  element: Element
  n: number
  y: number
  predictedY: number
  invalid: number
  dEff: number
  fitEligible: boolean
}
type Cell = CountObservation & {
  events: number
  actual: number
  actualTickSum: number
  actualZero: number
  disorders: Disorder[]
  elements: ElementInput[]
  openingGap: number
}
type Scene = ReturnType<typeof analyseSample>
type SurvivalPrediction = {
  ticks: number
  pmf?: number[]
  unconditionalTicks: number
  pD: number
  pNatural: number
  pBattle: number
  pZeroConditional: number
  lambda: number | null
  shape: number | null
}
type Prediction = { damage: number; ticks: number; survival?: SurvivalPrediction }
type EvaluatedCell = Omit<Cell, 'disorders' | 'elements'> & {
  actualMeanTicks: number
  predictions: Record<Model, Prediction>
}
type DistributionFit = { lambda: number; shape: number; logLikelihood: number }
type Component = { lambda: number; weight: number }
type HierarchicalFit = { mu: number; sigma: number; logLikelihood: number; sigmaAtBoundary: boolean }
type FoldFit = {
  globalMean: number
  noPooling: Record<string, DistributionFit>
  partialPooling: Record<string, Component[]>
  hierarchical: HierarchicalFit
  exponential: DistributionFit
  weibull: DistributionFit
  countObservations: number
  excludedCountObservations: number
}

function rows(table: any): Row[] {
  const values = table?.values ?? {}
  return (table?.rows ?? []).map((row: any[]) => Object.fromEntries(
    (table?.columns ?? []).map((name: string, i: number) => [
      name,
      row[i] === null || !values[name] ? row[i] : values[name][row[i]],
    ]),
  ))
}
function finite(value: any): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}
function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0)
}
function round(value: number, digits = 6): number {
  if (!Number.isFinite(value)) return value
  const scale = 10 ** digits
  return Math.round(value * scale) / scale
}
function pct(predicted: number, actual: number): number {
  return actual > 0 ? 100 * (predicted / actual - 1) : 0
}
function duration(element: Element): number {
  if (element === 'electric') return 13
  if (element === 'physical') return 12
  return 10
}
function effectiveDuration(element: Element, input: ElementInput, openingGap: number): number {
  return Math.max(0, duration(element) - openingGap / Math.max(1, input.triggerCount))
}
function expectedUniformFloor(mean: number, interval: number): number {
  if (mean <= 0) return 0
  const x = 2 * mean / interval
  const n = Math.floor(x + 1e-12)
  return Math.max(0, n - n * (n + 1) / (2 * x))
}
function multiplier(element: Element, ticks: number): number {
  return BASE_MULTIPLIER + TICK[element].multiplier * ticks
}
function damageFor(cell: Cell, ticks: number): number {
  return sum(cell.disorders.map(x => x.weight * multiplier(cell.element, ticks) / x.rawMultiplier))
}

/** E[N] = sum F(min(d-k*tau,C)); natural end and battle censoring contribute zero. */
function expectedTicks(d: number, tau: number, C: number, F: (x: number) => number): number {
  const M = Math.max(0, Math.floor(d / tau))
  let answer = 0
  for (let k = 1; k <= M; k++) answer += F(Math.max(0, Math.min(d - k * tau, C)))
  return answer
}
function survivalFromF(
  d: number,
  tau: number,
  C: number,
  F: (x: number) => number,
  lambda: number | null,
  shape: number | null,
): SurvivalPrediction {
  const horizon = Math.max(0, Math.min(d, C))
  const pD = F(horizon)
  const unconditionalTicks = expectedTicks(d, tau, C, F)
  const pNatural = C >= d ? 1 - F(d) : 0
  const pBattle = C < d ? 1 - F(C) : 0
  const zeroHorizon = Math.max(0, Math.min(d - tau, C))
  const pZeroConditional = pD > 0 ? Math.max(0, Math.min(1, 1 - F(zeroHorizon) / pD)) : 0
  return {
    ticks: pD > 0 ? unconditionalTicks / pD : 0,
    unconditionalTicks,
    pD,
    pNatural,
    pBattle,
    pZeroConditional,
    lambda,
    shape,
  }
}
function exponentialF(lambda: number): (x: number) => number {
  return (x: number) => x <= 0 ? 0 : -Math.expm1(-lambda * x)
}
function weibullF(lambda: number, shape: number): (x: number) => number {
  return (x: number) => {
    if (x <= 0) return 0
    const logZ = shape * (Math.log(lambda) + Math.log(x))
    if (logZ > 700) return 1
    if (logZ < -745) return 0
    return -Math.expm1(-Math.exp(logZ))
  }
}
function globalSurvival(dEff: number, tau: number, fit: DistributionFit): SurvivalPrediction {
  return survivalFromF(dEff, tau, dEff, weibullF(fit.lambda, fit.shape), fit.lambda, fit.shape)
}
function survivalFromComponents(d: number, tau: number, C: number, components: Component[]): SurvivalPrediction {
  const valid = components.filter(x => Number.isFinite(x.lambda) && x.lambda > 0 && Number.isFinite(x.weight) && x.weight > 0)
  const weight = sum(valid.map(x => x.weight))
  if (!(weight > 0)) throw new Error('black-box distribution has no valid posterior components')
  const normalized = valid.map(x => ({ lambda: x.lambda, weight: x.weight / weight }))
  const horizon = Math.max(0, Math.min(d, C))
  const mixtureF = (x: number) => sum(normalized.map(c => c.weight * exponentialF(c.lambda)(Math.max(0, x))))
  const pD = mixtureF(horizon)
  const M = Math.max(0, Math.floor(d / tau))
  const unconditionalExceedance = Array.from({ length: M + 1 }, (_, k) =>
    k === 0 ? pD : mixtureF(Math.max(0, Math.min(d - k * tau, C))))
  const unconditionalTicks = sum(unconditionalExceedance.slice(1))
  const pmf = Array.from({ length: M + 1 }, (_, n) => {
    if (!(pD > 0)) return n === 0 ? 1 : 0
    const geN = n === 0 ? 1 : unconditionalExceedance[n] / pD
    const geNext = n + 1 > M ? 0 : unconditionalExceedance[n + 1] / pD
    return Math.max(0, geN - geNext)
  })
  const mass = sum(pmf)
  const normalizedPmf = pmf.map(x => x / mass)
  return {
    ticks: sum(normalizedPmf.map((p, n) => p * n)),
    unconditionalTicks,
    pD,
    pNatural: C >= d ? 1 - mixtureF(d) : 0,
    pBattle: C < d ? 1 - mixtureF(C) : 0,
    pZeroConditional: normalizedPmf[0] ?? 1,
    lambda: normalized.length === 1 ? normalized[0].lambda : null,
    shape: 1,
    pmf: normalizedPmf,
  }
}
function momentExponential(dEff: number, tau: number, n: number, y: number): SurvivalPrediction {
  const p = n > 0 ? y / n : 0
  if (!(p > 0)) {
    // lambda -> 0 conditional limit: X | X < d is Uniform(0,d).
    const F = (x: number) => Math.max(0, Math.min(1, x / Math.max(dEff, 1e-12)))
    const conditional = survivalFromF(dEff, tau, dEff, F, 0, 1)
    return {
      ...conditional,
      unconditionalTicks: 0,
      pD: 0,
      pNatural: 1,
      pBattle: 0,
    }
  }
  if (p >= 1) {
    const M = Math.max(0, Math.floor(dEff / tau))
    return {
      ticks: M,
      unconditionalTicks: M,
      pD: 1,
      pNatural: 0,
      pBattle: 0,
      pZeroConditional: M > 0 ? 0 : 1,
      lambda: null,
      shape: 1,
    }
  }
  const lambda = -Math.log1p(-p) / dEff
  return survivalFromF(dEff, tau, dEff, exponentialF(lambda), lambda, 1)
}

function analyseSample(sample: typeof SAMPLES[number]) {
  const file = path.join(ROOT, sample.id, 'combat-log.json')
  const raw = fs.readFileSync(file, 'utf8')
  const json = JSON.parse(raw)
  const hits = rows(json.hits)
  const buffSpans = rows(json.buffSpans)
  const ratioRows = hits.filter(hit => finite(hit.damage) > 0 && finite(hit.disorder_ratio) === 1)
  const disorders: Disorder[] = []
  const invalid: any[] = []
  for (const hit of ratioRows) {
    const element = String(hit.element ?? '').toLowerCase() as Element
    const scaling = finite(hit.scaling_value)
    const base = finite(hit.base_damage)
    if (!TICK[element] || scaling <= 0 || base <= 0) {
      invalid.push({ seq: hit.result_seq, reason: 'missing element/base/scaling', element })
      continue
    }
    const rawMultiplier = 100 * base / scaling
    const exactTicks = (rawMultiplier - BASE_MULTIPLIER) / TICK[element].multiplier
    const actualTicks = Math.round(exactTicks)
    if (actualTicks < 0 || Math.abs(exactTicks - actualTicks) > 0.002) {
      invalid.push({ seq: hit.result_seq, reason: 'non-integer tick', element })
      continue
    }
    disorders.push({
      seq: finite(hit.result_seq),
      element,
      rawMultiplier,
      actualTicks,
      weight: finite(hit.damage_unrounded) || finite(hit.damage),
      owner: hit.damage_owner == null ? null : String(hit.damage_owner),
    })
  }
  const buildup = new Map<Element, number>()
  for (const hit of hits) {
    const element = String(hit.element ?? '').toLowerCase() as Element
    if (TICK[element] && finite(hit.buildup_requested) > 0) {
      buildup.set(element, (buildup.get(element) ?? 0) + finite(hit.buildup_requested))
    }
  }
  for (const disorder of disorders) if (!buildup.has(disorder.element)) buildup.set(disorder.element, 0)
  const elements: ElementInput[] = [...buildup].map(([element, totalBuildUp], applierSlot) => ({
    element,
    totalBuildUp,
    triggerCount: simulateTriggerCount(totalBuildUp, element, 1, 1).triggerCount,
    applierSlot,
  })).filter(x => x.triggerCount > 0)
  const anomalyTimes = hits.filter(hit => hit.ability === 'Anomaly proc').map(hit => finite(hit.time_s)).filter(Boolean)
  const buffTimes = buffSpans.filter(span => /AbnormalBuff/.test(String(span.buff ?? ''))).map(span => finite(span.start_s)).filter(Boolean)
  const openingGapSource = anomalyTimes.length ? 'anomaly-proc' : buffTimes.length ? 'abnormal-buff-fallback' : 'zero-missing'
  const openingGap = anomalyTimes.length ? Math.min(...anomalyTimes) : buffTimes.length ? Math.min(...buffTimes) : 0
  const triggerTotal = sum(elements.map(x => x.triggerCount))
  const triggerMax = Math.max(...elements.map(x => x.triggerCount), 0)
  const disorderCount = Math.max(0, Math.min(triggerTotal - 1, 2 * (triggerTotal - triggerMax)))
  const plan = planDisorderEvents(elements as any, disorderCount)
  const counts: CountObservation[] = elements.map(input => {
    const y = disorders.filter(x => x.element === input.element).length
    const ratioCount = ratioRows.filter(x => String(x.element ?? '').toLowerCase() === input.element).length
    const invalidForElement = Math.max(0, ratioCount - y)
    return {
      ...sample,
      sample: sample.id,
      element: input.element,
      n: input.triggerCount,
      y,
      predictedY: plan.find(x => x.element === input.element)?.events ?? 0,
      invalid: invalidForElement,
      dEff: effectiveDuration(input.element, input, openingGap),
      fitEligible: invalidForElement === 0 && y <= input.triggerCount,
    }
  })
  const cells: Cell[] = []
  for (const element of [...new Set(disorders.map(x => x.element))]) {
    const group = disorders.filter(x => x.element === element)
    const count = counts.find(x => x.element === element)!
    cells.push({
      ...count,
      events: group.length,
      actual: sum(group.map(x => x.weight)),
      actualTickSum: sum(group.map(x => x.actualTicks)),
      actualZero: group.filter(x => x.actualTicks === 0).length,
      disorders: group,
      elements,
      openingGap,
    })
  }
  return {
    ...sample,
    rawSha256: crypto.createHash('sha256').update(raw).digest('hex'),
    version: json.gameVersion,
    durationSeconds: finite(json.durationSeconds),
    ratioRows: ratioRows.length,
    valid: disorders.length,
    invalid,
    ownerCoverage: disorders.filter(x => x.owner).length,
    openingGap,
    openingGapSource,
    predictedDisorderCount: plan.reduce((n, x) => n + x.events, 0),
    actualDisorderCount: disorders.length,
    elements,
    counts,
    cells,
    disorders,
  }
}

/** Strictly training-only count likelihood: y overwrites by d_eff, n-y right-censored. */
function countLogLikelihood(observations: CountObservation[], lambda: number, shape: number): number {
  if (!(lambda > 0) || !(shape > 0)) return -Infinity
  let answer = 0
  for (const obs of observations) {
    const logZ = shape * (Math.log(lambda) + Math.log(obs.dEff))
    const z = logZ > 700 ? Infinity : logZ < -745 ? 0 : Math.exp(logZ)
    const logF = z === 0 ? -Infinity : z === Infinity ? 0 : Math.log(-Math.expm1(-z))
    if ((obs.y > 0 && !Number.isFinite(logF)) || (obs.n - obs.y > 0 && !Number.isFinite(z))) return -Infinity
    answer += obs.y * logF - (obs.n - obs.y) * z
  }
  return answer
}
function maximize(fn: (x: number) => number, low: number, high: number, iterations = 40): { x: number; value: number } {
  const ratio = (Math.sqrt(5) - 1) / 2
  let a = low
  let b = high
  let c = b - ratio * (b - a)
  let d = a + ratio * (b - a)
  let fc = fn(c)
  let fd = fn(d)
  for (let i = 0; i < iterations; i++) {
    if (fc > fd) {
      b = d; d = c; fd = fc; c = b - ratio * (b - a); fc = fn(c)
    } else {
      a = c; c = d; fc = fd; d = a + ratio * (b - a); fd = fn(d)
    }
  }
  const x = (a + b) / 2
  return { x, value: fn(x) }
}
function fitRate(observations: CountObservation[], shape: number): DistributionFit {
  const optimum = maximize(logLambda => countLogLikelihood(observations, Math.exp(logLambda), shape), -12, 4)
  return {
    lambda: Math.exp(optimum.x),
    shape,
    logLikelihood: optimum.value,
  }
}
function fitDistribution(observations: CountObservation[], weibull: boolean): DistributionFit {
  if (!observations.length) return { lambda: 1 / 10, shape: 1, logLikelihood: 0 }
  if (!weibull) return fitRate(observations, 1)
  // One predeclared shape; golden-section optimization is numerical root finding, not a parameter sweep.
  const optimum = maximize(logShape => fitRate(observations, Math.exp(logShape)).logLikelihood, -2, 2, 36)
  return fitRate(observations, Math.exp(optimum.x))
}
const QUANTILE_GRID = Array.from({ length: 41 }, (_, i) => -4 + i * 0.2)
const LOG_QUANTILE_WEIGHT = (() => {
  const raw = QUANTILE_GRID.map(z => -0.5 * z * z)
  const peak = Math.max(...raw)
  const denom = sum(raw.map(x => Math.exp(x - peak)))
  return raw.map(x => x - peak - Math.log(denom))
})()
function groupKey(x: { pair: string; element: Element }): string {
  return x.pair + '|' + x.element
}
function logSumExp(values: number[]): number {
  const peak = Math.max(...values)
  return peak + Math.log(sum(values.map(x => Math.exp(x - peak))))
}
function groupedEligible(observations: CountObservation[]): Map<string, CountObservation[]> {
  const groups = new Map<string, CountObservation[]>()
  for (const obs of observations) {
    const key = groupKey(obs)
    groups.set(key, [...(groups.get(key) ?? []), obs])
  }
  return groups
}
function hierarchicalMarginal(groups: Map<string, CountObservation[]>, mu: number, sigma: number): number {
  let answer = 0
  for (const observations of groups.values()) {
    const terms = QUANTILE_GRID.map((z, i) =>
      countLogLikelihood(observations, Math.exp(mu + sigma * z), 1) + LOG_QUANTILE_WEIGHT[i])
    answer += logSumExp(terms)
  }
  return answer
}
function fitHierarchical(observations: CountObservation[]): HierarchicalFit {
  if (!observations.length) return { mu: Math.log(0.1), sigma: 0.05, logLikelihood: 0, sigmaAtBoundary: true }
  const groups = groupedEligible(observations)
  const outer = maximize(logSigma => {
    const sigma = Math.exp(logSigma)
    const inner = maximize(mu => hierarchicalMarginal(groups, mu, sigma), -8, 2, 32)
    return inner.value
  }, Math.log(0.05), Math.log(2), 28)
  const sigma = Math.exp(outer.x)
  const inner = maximize(mu => hierarchicalMarginal(groups, mu, sigma), -8, 2, 36)
  return {
    mu: inner.x,
    sigma,
    logLikelihood: outer.value,
    sigmaAtBoundary: Math.abs(outer.x - Math.log(0.05)) < 1e-4 || Math.abs(outer.x - Math.log(2)) < 1e-4,
  }
}
function posteriorComponents(observations: CountObservation[], fit: HierarchicalFit): Component[] {
  const terms = QUANTILE_GRID.map((z, i) =>
    countLogLikelihood(observations, Math.exp(fit.mu + fit.sigma * z), 1) + LOG_QUANTILE_WEIGHT[i])
  const norm = logSumExp(terms)
  return QUANTILE_GRID.map((z, i) => ({
    lambda: Math.exp(fit.mu + fit.sigma * z),
    weight: Math.exp(terms[i] - norm),
  }))
}
function fitFold(training: Scene[]): FoldFit {
  const rows = training.flatMap(x => x.disorders)
  const eligible = training.flatMap(x => x.counts).filter(x => x.fitEligible && x.dEff > 0)
  const excluded = training.flatMap(x => x.counts).length - eligible.length
  const exponential = fitDistribution(eligible, false)
  const groups = groupedEligible(eligible)
  const hierarchical = fitHierarchical(eligible)
  const noPooling: Record<string, DistributionFit> = {}
  const partialPooling: Record<string, Component[]> = {}
  for (const [key, observations] of groups) {
    noPooling[key] = fitRate(observations, 1)
    partialPooling[key] = posteriorComponents(observations, hierarchical)
  }
  return {
    globalMean: rows.length ? sum(rows.map(x => x.actualTicks)) / rows.length : 0,
    noPooling,
    partialPooling,
    hierarchical,
    exponential,
    weibull: fitDistribution(eligible, true),
    countObservations: eligible.length,
    excludedCountObservations: excluded,
  }
}
function evaluateCell(cell: Cell, fit: FoldFit, e4Lambda: number): EvaluatedCell {
  const tau = TICK[cell.element].interval
  const mean = disorderRemainingTime(cell.elements as any, cell.element, duration(cell.element), cell.openingGap, false)
  const fullUniform = expectedUniformFloor(cell.dEff / 2, tau)
  const predictions = {} as Record<Model, Prediction>
  const put = (model: Model, ticks: number, survival?: SurvivalPrediction) => {
    const predictedTicks = survival?.ticks ?? ticks
    predictions[model] = { damage: damageFor(cell, predictedTicks), ticks: predictedTicks, ...(survival ? { survival } : {}) }
  }
  put('current-alpha', anomalyTickProfile(cell.element, mean).tickCount)
  put('current-no-floor', mean / tau)
  put('uniform-full', fullUniform)
  put('global-mean', fit.globalMean)
  put('exp-oracle-n', 0, momentExponential(cell.dEff, tau, cell.n, cell.y))
  put('exp-predicted-n', 0, momentExponential(cell.dEff, tau, cell.n, cell.predictedY))
  const exp = globalSurvival(cell.dEff, tau, fit.exponential)
  put('exp-global-count', exp.ticks, exp)
  const weibull = globalSurvival(cell.dEff, tau, fit.weibull)
  put('weibull-global-count', weibull.ticks, weibull)
  const key = groupKey(cell)
  const noFit = fit.noPooling[key] ?? fit.exponential
  const no = survivalFromComponents(cell.dEff, tau, cell.dEff, [{ lambda: noFit.lambda, weight: 1 }])
  put('exp-no-pooling', no.ticks, no)
  const partial = survivalFromComponents(cell.dEff, tau, cell.dEff,
    fit.partialPooling[key] ?? posteriorComponents([], fit.hierarchical))
  put('exp-partial-pooling', partial.ticks, partial)
  if (!(e4Lambda > 0) || !Number.isFinite(e4Lambda)) throw new Error('AFT did not return a valid rate for ' + cell.sample + '|' + cell.element)
  const aft = survivalFromComponents(cell.dEff, tau, cell.dEff, [{ lambda: e4Lambda, weight: 1 }])
  put('aft-aggregate', aft.ticks, aft)
  const { disorders, elements, ...publicCell } = cell
  return { ...publicCell, actualMeanTicks: cell.actualTickSum / cell.events, predictions }
}

function metrics(cells: EvaluatedCell[], model: Model) {
  const actual = sum(cells.map(x => x.actual))
  const predicted = sum(cells.map(x => x.predictions[model].damage))
  const absolute = sum(cells.map(x => Math.abs(x.predictions[model].damage - x.actual)))
  const worst = cells.reduce((best, cell) => {
    const error = Math.abs(pct(cell.predictions[model].damage, cell.actual))
    return !best || error > best.error ? { sample: cell.sample, element: cell.element, error } : best
  }, null as null | { sample: string; element: Element; error: number })
  return {
    model,
    cells: cells.length,
    actualM: round(actual / 1e6),
    predictedM: round(predicted / 1e6),
    signedTotalPct: round(pct(predicted, actual), 3),
    absoluteCellPct: round(100 * absolute / actual, 3),
    maxCellAbsPct: round(worst?.error ?? 0, 3),
    worstCell: worst ? { sample: worst.sample, element: worst.element } : null,
  }
}
function survivalQuality(cells: EvaluatedCell[], model: Model) {
  if (!cells.every(x => x.predictions[model].survival)) return null
  const events = sum(cells.map(x => x.events))
  const actualZero = sum(cells.map(x => x.actualZero))
  const predictedZero = sum(cells.map(x => x.events * x.predictions[model].survival!.pZeroConditional))
  const absoluteZero = sum(cells.map(x => Math.abs(x.events * x.predictions[model].survival!.pZeroConditional - x.actualZero)))
  const n = sum(cells.map(x => x.n))
  const actualResidual = sum(cells.map(x => x.n - x.y))
  const predictedResidual = sum(cells.map(x => x.n * (1 - x.predictions[model].survival!.pD)))
  const absoluteResidual = sum(cells.map(x => Math.abs(x.n * (1 - x.predictions[model].survival!.pD) - (x.n - x.y))))
  return {
    model,
    events,
    actualZero,
    predictedZero: round(predictedZero),
    zeroSignedPctOfActual: actualZero ? round(100 * (predictedZero - actualZero) / actualZero, 3) : null,
    zeroAbsoluteCellPctOfEvents: round(100 * absoluteZero / events, 3),
    applications: n,
    actualNonDisorderResidual: actualResidual,
    predictedNonDisorderResidual: round(predictedResidual),
    residualAbsoluteCellPctOfApplications: round(100 * absoluteResidual / n, 3),
    note: 'Residual mixes natural end, battle censoring, refresh and invalid rows; it is not a pure natural-end label.',
  }
}
const EXP_MODELS = ['exp-global-count', 'exp-no-pooling', 'exp-partial-pooling', 'aft-aggregate'] as const
type ExpModel = typeof EXP_MODELS[number]
type E4Fold = ReturnType<typeof runE4>['protocols'][Protocol][number]
type DistributionRow = {
  sample: string
  team: string
  pair: string
  element: Element
  model: ExpModel
  n: number
  y: number
  eligible: boolean
  jointNll: number
  events: number
  tickNllSum: number
  tickCrpsSum: number
  zeroMass: number
  coverage90: number
  width90Sum: number
}
function crps(pmf: number[], y: number): number {
  const first = sum(pmf.map((p, x) => p * Math.abs(x - y)))
  const second = sum(pmf.map((p, x) => p * sum(pmf.map((q, z) => q * Math.abs(x - z)))))
  return first - 0.5 * second
}
function discreteQuantile(pmf: number[], q: number): number {
  let cumulative = 0
  for (let i = 0; i < pmf.length; i++) {
    cumulative += pmf[i]
    if (cumulative >= q) return i
  }
  return Math.max(0, pmf.length - 1)
}
function componentsFor(model: ExpModel, obs: CountObservation, fit: FoldFit, e4Lambda: number): Component[] {
  if (model === 'exp-global-count') return [{ lambda: fit.exponential.lambda, weight: 1 }]
  if (model === 'exp-no-pooling') return [{ lambda: (fit.noPooling[groupKey(obs)] ?? fit.exponential).lambda, weight: 1 }]
  if (model === 'exp-partial-pooling') return fit.partialPooling[groupKey(obs)] ?? posteriorComponents([], fit.hierarchical)
  return [{ lambda: e4Lambda, weight: 1 }]
}
function distributionRowsFor(obs: CountObservation, cell: Cell | undefined, fit: FoldFit, e4Fold: E4Fold): DistributionRow[] {
  const e4Prediction = e4Fold.predictions.find(x => x.sample === obs.sample && x.element === obs.element)
  if (!e4Prediction) throw new Error('missing AFT prediction for ' + obs.sample + '|' + obs.element)
  const tau = TICK[obs.element].interval
  return EXP_MODELS.map(model => {
    const survival = survivalFromComponents(obs.dEff, tau, obs.dEff,
      componentsFor(model, obs, fit, e4Prediction.lambda))
    const p = Math.min(1 - 1e-15, Math.max(1e-15, survival.pD))
    const jointNll = -obs.y * Math.log(p) - (obs.n - obs.y) * Math.log1p(-p)
    let tickNllSum = 0
    let tickCrpsSum = 0
    let zeroMass = 0
    let coverage90 = 0
    let width90Sum = 0
    const pmf = survival.pmf!
    const low = discreteQuantile(pmf, 0.05)
    const high = discreteQuantile(pmf, 0.95)
    for (const disorder of cell?.disorders ?? []) {
      const mass = pmf[disorder.actualTicks] ?? 0
      if (mass > 0) tickNllSum += -Math.log(mass)
      else zeroMass += 1
      tickCrpsSum += crps(pmf, disorder.actualTicks)
      coverage90 += disorder.actualTicks >= low && disorder.actualTicks <= high ? 1 : 0
      width90Sum += high - low
    }
    return {
      sample: obs.sample,
      team: obs.team,
      pair: obs.pair,
      element: obs.element,
      model,
      n: obs.n,
      y: obs.y,
      eligible: obs.fitEligible && obs.dEff > 0,
      jointNll,
      events: cell?.events ?? 0,
      tickNllSum,
      tickCrpsSum,
      zeroMass,
      coverage90,
      width90Sum,
    }
  })
}
function distributionSummary(rows: DistributionRow[], model: ExpModel) {
  const xs = rows.filter(x => x.model === model)
  const eligible = xs.filter(x => x.eligible)
  const battles = [...new Set(eligible.map(x => x.sample))]
  const battleScores = battles.map(sample => {
    const group = eligible.filter(x => x.sample === sample)
    return {
      sample,
      pair: group[0].pair,
      team: group[0].team,
      n: sum(group.map(x => x.n)),
      nll: sum(group.map(x => x.jointNll)) / sum(group.map(x => x.n)),
    }
  })
  const meanBattle = (pair?: string) => {
    const group = battleScores.filter(x => !pair || x.pair === pair)
    return group.length ? sum(group.map(x => x.nll)) / group.length : null
  }
  const worst = battleScores.reduce((best, x) => !best || x.nll > best.nll ? x : best, null as null | typeof battleScores[number])
  const events = sum(xs.map(x => x.events))
  const zeroMass = sum(xs.map(x => x.zeroMass))
  return {
    model,
    eligibleCells: eligible.length,
    applications: sum(eligible.map(x => x.n)),
    jointRightCensoredNll: {
      estimand: 'mean over battles of per-application fixed-horizon joint event/right-censor NLL',
      overall: round(meanBattle()!, 6),
      普薇: round(meanBattle('普薇')!, 6),
      卡薇: round(meanBattle('卡薇')!, 6),
      microPerApplication: round(sum(eligible.map(x => x.jointNll)) / sum(eligible.map(x => x.n)), 6),
      worstBattle: worst ? { sample: worst.sample, nll: round(worst.nll, 6) } : null,
    },
    completeObservedTick: {
      events,
      crps: round(sum(xs.map(x => x.tickCrpsSum)) / events, 6),
      nll: zeroMass ? null : round(sum(xs.map(x => x.tickNllSum)) / events, 6),
      zeroMassEvents: zeroMass,
      central90Coverage: round(sum(xs.map(x => x.coverage90)) / events, 6),
      central90MeanWidth: round(sum(xs.map(x => x.width90Sum)) / events, 6),
    },
    battleScores,
  }
}
function protocolResult(protocol: Protocol, scenes: Scene[], e4: ReturnType<typeof runE4>) {
  const teams = [...new Set(scenes.map(x => x.team))]
  const folds = protocol === 'LOBO' ? scenes.map(x => x.id) : teams
  const evaluated: EvaluatedCell[] = []
  const distributionRows: DistributionRow[] = []
  const fitAudit: any[] = []
  for (const heldOut of folds) {
    const testing = protocol === 'LOBO' ? scenes.filter(x => x.id === heldOut) : scenes.filter(x => x.team === heldOut)
    const training = protocol === 'LOBO' ? scenes.filter(x => x.id !== heldOut) : scenes.filter(x => x.team !== heldOut)
    const fit = fitFold(training)
    const e4Fold = e4.protocols[protocol].find(x => x.heldOut === heldOut)!
    if (!e4Fold.success) throw new Error('AFT optimizer failed: ' + protocol + '|' + heldOut + '|' + e4Fold.message)
    fitAudit.push({
      heldOut,
      testing: testing.map(x => x.id),
      training: training.map(x => x.id),
      globalMean: round(fit.globalMean, 9),
      exponentialLambda: round(fit.exponential.lambda, 9),
      exponentialLogLikelihood: round(fit.exponential.logLikelihood, 6),
      weibullLambda: round(fit.weibull.lambda, 9),
      weibullShape: round(fit.weibull.shape, 9),
      weibullLogLikelihood: round(fit.weibull.logLikelihood, 6),
      noPooling: Object.fromEntries(Object.entries(fit.noPooling).map(([key, value]) => [key, round(value.lambda, 9)])),
      empiricalBayes: {
        mu: round(fit.hierarchical.mu, 9),
        sigma: round(fit.hierarchical.sigma, 9),
        sigmaAtBoundary: fit.hierarchical.sigmaAtBoundary,
        logLikelihood: round(fit.hierarchical.logLikelihood, 6),
      },
      aft: e4Fold,
      countObservations: fit.countObservations,
      excludedCountObservations: fit.excludedCountObservations,
    })
    for (const scene of testing) {
      for (const cell of scene.cells) {
        const e4Prediction = e4Fold.predictions.find(x => x.sample === cell.sample && x.element === cell.element)!
        evaluated.push(evaluateCell(cell, fit, e4Prediction.lambda))
      }
      for (const obs of scene.counts) {
        const cell = scene.cells.find(x => x.element === obs.element)
        distributionRows.push(...distributionRowsFor(obs, cell, fit, e4Fold))
      }
    }
  }
  const overall = MODELS.map(model => metrics(evaluated, model))
  const pairs = ['普薇', '卡薇'].flatMap(pair => MODELS.map(model => ({
    pair,
    ...metrics(evaluated.filter(x => x.pair === pair), model),
  })))
  const elements = [...new Set(evaluated.map(x => x.pair + '|' + x.element))].flatMap(key => MODELS.map(model => ({
    group: key,
    ...metrics(evaluated.filter(x => x.pair + '|' + x.element === key), model),
  })))
  const quality = MODELS.map(model => survivalQuality(evaluated, model)).filter(Boolean)
  const distribution = EXP_MODELS.map(model => distributionSummary(distributionRows, model))
  const splitManifest = fitAudit.map(x => ({ heldOut: x.heldOut, testing: x.testing, training: x.training }))
  const splitHash = crypto.createHash('sha256').update(JSON.stringify(splitManifest)).digest('hex')
  return { protocol, splitHash, folds: fitAudit, cells: evaluated, distributionRows, overall, pairs, elements, quality, distribution }
}
function e4Row(obs: CountObservation) {
  return {
    sample: obs.sample,
    element: obs.element,
    group: groupKey(obs),
    n: obs.n,
    y: obs.y,
    dEff: obs.dEff,
    duration: duration(obs.element),
  }
}
function runE4(scenes: Scene[]) {
  const protocols = {} as Record<Protocol, any[]>
  for (const protocol of ['LOBO', 'TEAM_HELD_OUT'] as const) {
    const teams = [...new Set(scenes.map(x => x.team))]
    const folds = protocol === 'LOBO' ? scenes.map(x => x.id) : teams
    protocols[protocol] = folds.map(heldOut => {
      const testing = protocol === 'LOBO' ? scenes.filter(x => x.id === heldOut) : scenes.filter(x => x.team === heldOut)
      const training = protocol === 'LOBO' ? scenes.filter(x => x.id !== heldOut) : scenes.filter(x => x.team !== heldOut)
      return {
        heldOut,
        train: training.flatMap(x => x.counts).filter(x => x.fitEligible && x.dEff > 0).map(e4Row),
        test: testing.flatMap(x => x.counts).map(e4Row),
      }
    })
  }
  const script = path.resolve('scripts/experiments/disorder/e4_aft.py')
  const child = spawnSync('python3', [script], {
    input: JSON.stringify({ protocols }),
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  if (child.status !== 0) throw new Error('E4 python failed: ' + child.stderr)
  return JSON.parse(child.stdout) as {
    schema: number
    model: string
    environment: Record<string, unknown>
    protocols: Record<Protocol, Array<{
      heldOut: string
      success: boolean
      message: string
      iterations: number
      objective: number
      coefficients: number[]
      categories: string[]
      featureMean: number[]
      featureScale: number[]
      ridge: number
      trainingRows: number
      predictions: Array<{ sample: string; element: Element; lambda: number }>
    }>>
  }
}

type LifecycleExit = 'natural' | 'overwrite' | 'battle' | 'right-censored'
type CensorReason = 'battle' | 'right-censored'
function firstExit(d: number, C: number, overwrite: number, censorReason: CensorReason) {
  return [
    { time: d, reason: 'natural' as LifecycleExit, priority: 2 },
    { time: overwrite, reason: 'overwrite' as LifecycleExit, priority: 1 },
    { time: C, reason: censorReason as LifecycleExit, priority: 0 },
  ].filter(x => Number.isFinite(x.time) && x.time >= 0).sort((a, b) => a.time - b.time || a.priority - b.priority)[0]
}
function lifecycle(d: number, tau: number, C: number, overwrite = Infinity, censorReason: CensorReason = 'battle') {
  const exit = firstExit(d, C, overwrite, censorReason)
  const scheduledTicks = Array.from({ length: Math.max(0, Math.floor(d / tau)) }, (_, i) => (i + 1) * tau)
  const ticks = scheduledTicks.filter(t => t < exit.time - 1e-12)
  // Derived from the emitted ledger, not a hard-coded zero: an implementation that emits at/after exit fails.
  const postExitTicks = ticks.filter(t => t >= exit.time - 1e-12).length
  const effectiveSeconds = Math.max(0, Math.min(exit.time, C))
  const windowResidual = Math.max(0, C - effectiveSeconds)
  const timeResidual = effectiveSeconds + windowResidual - C
  return {
    exit: exit.reason,
    exitTime: exit.time,
    ticks,
    postExitTicks,
    cancelledScheduledTicks: scheduledTicks.length - ticks.length,
    effectiveSeconds,
    windowResidual,
    timeResidual,
  }
}
/** Independent grid reference: quantize the first-exit clock, then settle the same half-open tick rule. */
function lifecycleFixedStep(d: number, tau: number, C: number, overwrite: number, step: number, censorReason: CensorReason = 'battle') {
  const exit = firstExit(d, C, overwrite, censorReason)
  const gridExit = Math.ceil((exit.time - 1e-12) / step) * step
  const effectiveSeconds = Math.max(0, Math.min(gridExit, C))
  const ticks = Array.from({ length: Math.max(0, Math.floor(d / tau)) }, (_, i) => (i + 1) * tau)
    .filter(t => t < gridExit - 1e-12 && t < C - 1e-12)
  return {
    ticks,
    effectiveSeconds,
    windowResidual: Math.max(0, C - effectiveSeconds),
    postExitTicks: ticks.filter(t => t >= gridExit - 1e-12).length,
  }
}
function runE0() {
  const scenarios = [
    { name: 'zero-tick', actual: lifecycle(0.5, 1, 10), exit: 'natural', ticks: [], effectiveSeconds: 0.5, windowResidual: 9.5 },
    { name: 'immediate-overwrite', actual: lifecycle(10, 1, 10, 0), exit: 'overwrite', ticks: [], effectiveSeconds: 0, windowResidual: 10 },
    { name: 'natural-end', actual: lifecycle(5, 1, 10), exit: 'natural', ticks: [1, 2, 3, 4], effectiveSeconds: 5, windowResidual: 5 },
    { name: 'right-censor', actual: lifecycle(10, 1, 4, Infinity, 'right-censored'), exit: 'right-censored', ticks: [1, 2, 3], effectiveSeconds: 4, windowResidual: 0 },
    { name: 'battle-truncation', actual: lifecycle(10, 1, 2.5), exit: 'battle', ticks: [1, 2], effectiveSeconds: 2.5, windowResidual: 0 },
    { name: 'overwrite', actual: lifecycle(10, 1, 10, 2), exit: 'overwrite', ticks: [1], effectiveSeconds: 2, windowResidual: 8 },
    { name: 'same-time-overwrite-natural', actual: lifecycle(3, 1, 10, 3), exit: 'overwrite', ticks: [1, 2], effectiveSeconds: 3, windowResidual: 7 },
    { name: 'same-time-battle-natural', actual: lifecycle(3, 1, 3), exit: 'battle', ticks: [1, 2], effectiveSeconds: 3, windowResidual: 0 },
    { name: 'same-time-battle-overwrite-natural', actual: lifecycle(3, 1, 3, 3), exit: 'battle', ticks: [1, 2], effectiveSeconds: 3, windowResidual: 0 },
    { name: 'epsilon-before-overwrite', actual: lifecycle(5, 1, 10, 3 - 1e-6), exit: 'overwrite', ticks: [1, 2], effectiveSeconds: 3 - 1e-6, windowResidual: 7 + 1e-6 },
    { name: 'epsilon-at-overwrite', actual: lifecycle(5, 1, 10, 3), exit: 'overwrite', ticks: [1, 2], effectiveSeconds: 3, windowResidual: 7 },
    { name: 'epsilon-after-overwrite', actual: lifecycle(5, 1, 10, 3 + 1e-6), exit: 'overwrite', ticks: [1, 2, 3], effectiveSeconds: 3 + 1e-6, windowResidual: 7 - 1e-6 },
  ]
  const exact = lifecycle(5.03, 1, 9.97, 2.13)
  const fixedStepConvergence = [1, 0.1, 0.01, 0.001].map(step => {
    const approximate = lifecycleFixedStep(5.03, 1, 9.97, 2.13, step)
    return {
      step,
      ticks: approximate.ticks,
      effectiveSeconds: approximate.effectiveSeconds,
      absoluteEffectiveSecondsError: Math.abs(approximate.effectiveSeconds - exact.effectiveSeconds),
      absoluteTickCountError: Math.abs(approximate.ticks.length - exact.ticks.length),
      postExitTicks: approximate.postExitTicks,
    }
  })
  const canonical = lifecycle(3, 1, 3).ticks
  const rawBlackboxTicks = [0, 1, 2, 2, 3, 9, Number.NaN]
  const acceptedTicks = [...new Set(rawBlackboxTicks.filter(x => canonical.includes(x)))].sort((a, b) => a - b)
  let stock = 5
  let generated = 0
  let consumed = 0
  let overflow = 0
  let rejected = 0
  const proposals = [
    { t: 1, delta: 8 },
    { t: 2, delta: -4 },
    { t: 3, delta: -9 },
    { t: 4, delta: 2 },
    { t: 6, delta: 1 },
  ]
  for (const proposal of proposals) {
    if (!(proposal.t >= 0 && proposal.t <= 5)) { rejected++; continue }
    if (proposal.delta >= 0) {
      const accepted = Math.min(proposal.delta, 10 - stock)
      stock += accepted
      generated += proposal.delta
      overflow += proposal.delta - accepted
    } else if (stock + proposal.delta >= 0) {
      stock += proposal.delta
      consumed += -proposal.delta
    } else rejected++
  }
  const resourceResidual = 5 + generated - stock - consumed - overflow
  return {
    semantics: 'test-only deterministic tie rule: battle/right-censor > overwrite > natural > tick; tick strictly before exit',
    unknownSemantics: { refresh: 'semantics_missing: no refresh exit, tick inheritance or same-time ordering is assumed' },
    scenarios,
    fixedStepConvergence: {
      exact: { exit: exact.exit, exitTime: exact.exitTime, ticks: exact.ticks, effectiveSeconds: exact.effectiveSeconds },
      grid: fixedStepConvergence,
    },
    blackbox: {
      rawTicks: rawBlackboxTicks.map(x => Number.isFinite(x) ? x : 'NaN'),
      acceptedTicks,
      rejectedOrProjectedTicks: rawBlackboxTicks.length - acceptedTicks.length,
      resource: { initial: 5, final: stock, generated, consumed, overflow, rejected, residual: resourceResidual },
      hardViolationsAfterWhitebox: acceptedTicks.some(x => x >= 3) || resourceResidual !== 0 ? 1 : 0,
    },
    floorWorkedValues: [0, 0.5, 1, 2].map(x => ({ mean: x, expectedTicks: expectedUniformFloor(x, 1) })),
  }
}
function exponentialJointNll(theta: number, observed: number, event: boolean): number {
  return event ? -Math.log(theta) + theta * observed : theta * observed
}
function expectedDiscreteNll(prediction: number[], truth: number[]): number {
  return -sum(truth.map((p, i) => p * Math.log(prediction[i])))
}
function expectedDiscreteCrps(prediction: number[], truth: number[]): number {
  return sum(truth.map((p, y) => p * crps(prediction, y)))
}
function runE2() {
  const lambda = 0.12
  const C = 8
  const N = 20000
  let events = 0
  let observedSum = 0
  let nllTrue = 0
  let nllHalf = 0
  let nllDouble = 0
  for (let i = 0; i < N; i++) {
    const time = -Math.log1p(-(i + 0.5) / N) / lambda
    const event = time < C
    const observed = Math.min(time, C)
    events += event ? 1 : 0
    observedSum += observed
    nllTrue += exponentialJointNll(lambda, observed, event)
    nllHalf += exponentialJointNll(lambda / 2, observed, event)
    nllDouble += exponentialJointNll(2 * lambda, observed, event)
  }
  const pEvent = -Math.expm1(-lambda * C)
  const expectedNll = (theta: number) => pEvent * (theta / lambda - Math.log(theta))
  const truth = [0.2, 0.3, 0.5]
  const biased = [0.5, 0.3, 0.2]
  const zeroInflated = [0.6, 0.2, 0.2]
  const competing = survivalFromComponents(10, 1, 4, [{ lambda: 0.1, weight: 1 }])
  const fullSupport = survivalFromComponents(10, 1, 10, [{ lambda: 0.1, weight: 1 }])
  const fullPmf = fullSupport.pmf!
  const intervalLow = discreteQuantile(fullPmf, 0.05)
  const intervalHigh = discreteQuantile(fullPmf, 0.95)
  const sameMeanTruth = [0.35, 0.05, 0.2, 0.05, 0.35]
  const sameMeanLight = [0.1, 0.2, 0.4, 0.2, 0.1]
  const sameMeanMultimodal = [0.4, 0.05, 0.1, 0.05, 0.4]
  const meanOf = (pmf: number[]) => sum(pmf.map((p, x) => p * x))
  const varianceOf = (pmf: number[]) => {
    const mean = meanOf(pmf)
    return sum(pmf.map((p, x) => p * (x - mean) ** 2))
  }
  const alternativeScore = (name: string, prediction: number[]) => ({
    name,
    mean: meanOf(prediction),
    variance: varianceOf(prediction),
    nll: expectedDiscreteNll(prediction, sameMeanTruth),
    crps: expectedDiscreteCrps(prediction, sameMeanTruth),
  })
  const correctMeanNll = nllTrue / N
  const censorAsEventMeanNll = correctMeanNll + (1 - events / N) * -Math.log(lambda)
  return {
    label: 'synthetic candidate scoring checks only; not real natural-end truth',
    exponential: {
      lambda,
      horizon: C,
      quantileSamples: N,
      expectedTicksD10LambdaPoint1: expectedTicks(10, 1, 10, exponentialF(0.1)),
      mleLambda: events / observedSum,
      empiricalMeanNll: { true: nllTrue / N, half: nllHalf / N, double: nllDouble / N },
      expectedNll: { true: expectedNll(lambda), half: expectedNll(lambda / 2), double: expectedNll(2 * lambda) },
    },
    discreteProperness: {
      ordinary: {
        trueNll: expectedDiscreteNll(truth, truth),
        biasedNll: expectedDiscreteNll(biased, truth),
        trueCrps: expectedDiscreteCrps(truth, truth),
        biasedCrps: expectedDiscreteCrps(biased, truth),
      },
      zeroInflated: {
        trueNll: expectedDiscreteNll(zeroInflated, zeroInflated),
        biasedNll: expectedDiscreteNll(biased, zeroInflated),
        trueCrps: expectedDiscreteCrps(zeroInflated, zeroInflated),
        biasedCrps: expectedDiscreteCrps(biased, zeroInflated),
      },
    },
    sameMeanDifferentShape: {
      truth: alternativeScore('truth-multimodal', sameMeanTruth),
      alternatives: [alternativeScore('light-tail', sameMeanLight), alternativeScore('different-multimodal', sameMeanMultimodal)],
    },
    censoringAndTruncation: {
      correctMeanNll,
      censorAsEventMeanNll,
      censorAsEventBias: censorAsEventMeanNll - correctMeanNll,
      fullHorizonTicks: fullSupport.unconditionalTicks,
      truncatedTicks: competing.unconditionalTicks,
      truncatedBattleMass: competing.pBattle,
    },
    knownTruthInterval: {
      low: intervalLow,
      high: intervalHigh,
      coverage: sum(fullPmf.slice(intervalLow, intervalHigh + 1)),
      width: intervalHigh - intervalLow,
    },
    competingRiskMass: competing.pD + competing.pNatural + competing.pBattle,
    realResidualLabel: 'semantics_missing: natural end + battle truncation + refresh + invalid rows; excluded from gold natural-end likelihood',
  }
}
type MemoryRow = Disorder & { sample: string; team: string; pair: string }
type MemoryProtocol = 'RANDOM_ROWS' | 'LOBO' | 'TEAM_HELD_OUT'
const MEMORY_MODELS = ['global', 'team', 'battle'] as const
type MemoryModel = typeof MEMORY_MODELS[number]
function memoryRows(scenes: Scene[]): MemoryRow[] {
  return scenes.flatMap(scene => scene.disorders.map(x => ({ ...x, sample: scene.id, team: scene.team, pair: scene.pair })))
}
function hashInt(text: string): number {
  return Number.parseInt(crypto.createHash('sha256').update(text).digest('hex').slice(0, 8), 16)
}
function memoryMetrics(rows: MemoryRow[], predictions: Record<MemoryModel, number[]>, model: MemoryModel, pair?: string) {
  const cells = new Map<string, { actual: number; predicted: number; pair: string; sample: string; element: Element }>()
  rows.forEach((row, i) => {
    if (pair && row.pair !== pair) return
    const key = row.sample + '|' + row.element
    const value = cells.get(key) ?? { actual: 0, predicted: 0, pair: row.pair, sample: row.sample, element: row.element }
    value.actual += row.weight
    value.predicted += row.weight * multiplier(row.element, predictions[model][i]) / row.rawMultiplier
    cells.set(key, value)
  })
  const xs = [...cells.values()]
  const actual = sum(xs.map(x => x.actual))
  const worst = xs.reduce((best, x) => {
    const error = Math.abs(pct(x.predicted, x.actual))
    return !best || error > best.error ? { sample: x.sample, element: x.element, error } : best
  }, null as null | { sample: string; element: Element; error: number })
  const selectedRows = rows.map((row, index) => ({ row, index })).filter(x => !pair || x.row.pair === pair)
  const rowMae = sum(selectedRows.map(x => Math.abs(predictions[model][x.index] - x.row.actualTicks))) / selectedRows.length
  return {
    absoluteCellPct: round(100 * sum(xs.map(x => Math.abs(x.predicted - x.actual))) / actual, 3),
    maxCellAbsPct: round(worst?.error ?? 0, 3),
    worstCell: worst ? { sample: worst.sample, element: worst.element } : null,
    rowMeanAbsoluteTickError: round(rowMae, 6),
  }
}
function runMemoryProtocol(rows: MemoryRow[], protocol: MemoryProtocol) {
  const predictions = Object.fromEntries(MEMORY_MODELS.map(model => [model, Array(rows.length).fill(0)])) as Record<MemoryModel, number[]>
  const foldOf = (row: MemoryRow) => protocol === 'RANDOM_ROWS' ? String(hashInt('e1-v1|' + row.sample + '|' + row.seq) % 5)
    : protocol === 'LOBO' ? row.sample : row.team
  const folds = [...new Set(rows.map(foldOf))]
  let battleOverlap = 0
  let teamOverlap = 0
  for (const fold of folds) {
    const train = rows.filter(x => foldOf(x) !== fold)
    const test = rows.filter(x => foldOf(x) === fold)
    const global = sum(train.map(x => x.actualTicks)) / train.length
    const meanBy = (key: 'sample' | 'team', value: string) => {
      const xs = train.filter(x => x[key] === value)
      return xs.length ? sum(xs.map(x => x.actualTicks)) / xs.length : null
    }
    for (const row of test) {
      const index = rows.indexOf(row)
      const team = meanBy('team', row.team)
      const battle = meanBy('sample', row.sample)
      predictions.global[index] = global
      predictions.team[index] = team ?? global
      predictions.battle[index] = battle ?? team ?? global
      if (train.some(x => x.sample === row.sample)) battleOverlap++
      if (train.some(x => x.team === row.team)) teamOverlap++
    }
  }
  const manifest = rows.map(row => ({ sample: row.sample, seq: row.seq, fold: foldOf(row) }))
  return {
    protocol,
    rows: rows.length,
    battleOverlap,
    teamOverlap,
    splitHash: crypto.createHash('sha256').update(JSON.stringify(manifest)).digest('hex'),
    overall: MEMORY_MODELS.map(model => ({ model, ...memoryMetrics(rows, predictions, model) })),
    pairs: ['普薇', '卡薇'].flatMap(pair => MEMORY_MODELS.map(model => ({ pair, model, ...memoryMetrics(rows, predictions, model, pair) }))),
  }
}
const FORMAL_FEATURES = ['pair', 'element', 'n_apply', 'dEff', 'duration']
const METADATA_ONLY = ['battle_id', 'team_id', 'composition_id']
const FUTURE_FIELDS = ['endedAt_minus_t0', 'actualTicks', 'actualDisorderCount', 'finalResource', 'finalDamage', 'remainingT']
type FeatureSpec = { name: string; visibleAt: 't0' | 'after-t0' | 'final'; metadata?: boolean }
/** Executable schema gate: unknown aliases and non-t0 predictors throw even if their name looks plausible. */
function buildFormalFeatures(specs: FeatureSpec[]): string[] {
  const selected: string[] = []
  for (const spec of specs) {
    if (spec.metadata) {
      if (!METADATA_ONLY.includes(spec.name)) throw new Error('unregistered metadata: ' + spec.name)
      continue
    }
    if (spec.visibleAt !== 't0') throw new Error('future predictor rejected: ' + spec.name + '@' + spec.visibleAt)
    if (!FORMAL_FEATURES.includes(spec.name)) throw new Error('unknown predictor rejected: ' + spec.name)
    selected.push(spec.name)
  }
  return selected
}
function syntheticMemoryRows(): MemoryRow[] {
  const rows: MemoryRow[] = []
  for (let battle = 0; battle < 6; battle++) {
    const sample = 'synthetic/Battle ' + battle
    const team = battle % 2 ? 'synthetic-team-b' : 'synthetic-team-a'
    const pair = battle % 2 ? '卡薇' : '普薇'
    const center = 2 + battle * 2
    for (let j = 0; j < 12; j++) {
      const seq = battle * 100 + j + 1
      const actualTicks = center + (j % 3 - 1)
      rows.push({
        sample, team, pair, seq, element: 'ice', actualTicks,
        rawMultiplier: 450 + TICK.ice.multiplier * actualTicks,
        weight: 1, owner: 'synthetic',
      })
    }
  }
  return rows
}
function runE1(scenes: Scene[]) {
  const realRows = memoryRows(scenes)
  const random = runMemoryProtocol(realRows, 'RANDOM_ROWS')
  const lobo = runMemoryProtocol(realRows, 'LOBO')
  const team = runMemoryProtocol(realRows, 'TEAM_HELD_OUT')
  const baseSpecs: FeatureSpec[] = [
    ...FORMAL_FEATURES.map(name => ({ name, visibleAt: 't0' as const })),
    ...METADATA_ONLY.map(name => ({ name, visibleAt: 't0' as const, metadata: true })),
  ]
  const formalFeatures = buildFormalFeatures(baseSpecs)
  const futureFieldRejections = FUTURE_FIELDS.map(field => {
    const visibleAt = field === 'remainingT' ? 't0' : field.startsWith('final') || field.startsWith('actual') ? 'final' : 'after-t0'
    let rejected = false
    let reason = ''
    try {
      buildFormalFeatures([...baseSpecs, { name: field, visibleAt }])
    } catch (error) {
      rejected = true
      reason = error instanceof Error ? error.message : String(error)
    }
    return { field, visibleAt, rejected, reason }
  })
  const syntheticRows = syntheticMemoryRows()
  const syntheticRandom = runMemoryProtocol(syntheticRows, 'RANDOM_ROWS')
  const syntheticLobo = runMemoryProtocol(syntheticRows, 'LOBO')
  const randomBattleRowMae = syntheticRandom.overall.find(x => x.model === 'battle')!.rowMeanAbsoluteTickError
  const loboBattleRowMae = syntheticLobo.overall.find(x => x.model === 'battle')!.rowMeanAbsoluteTickError
  const syntheticLeakageCanary = {
    label: 'synthetic candidate: known battle-specific signal; not a real-data performance claim',
    battles: 6,
    rows: syntheticRows.length,
    randomBattleOverlap: syntheticRandom.battleOverlap,
    loboBattleOverlap: syntheticLobo.battleOverlap,
    randomBattleRowMae,
    loboBattleRowMae,
    pass: syntheticRandom.battleOverlap > 0 && syntheticLobo.battleOverlap === 0 && randomBattleRowMae < loboBattleRowMae,
  }
  return {
    formalFeatures,
    metadataOnly: METADATA_ONLY,
    rejectedFutureFields: FUTURE_FIELDS,
    futureFieldRejections,
    diagnosticOnly: 'RANDOM_ROWS permits same-battle rows across train/test; never used for fitting or promotion',
    protocols: { RANDOM_ROWS: random, LOBO: lobo, TEAM_HELD_OUT: team },
    syntheticLeakageCanary,
    optimismLoboMinusRandom: MEMORY_MODELS.map(model => ({
      model,
      cellErrorOptimismPercentagePoints: round(lobo.overall.find(x => x.model === model)!.absoluteCellPct
        - random.overall.find(x => x.model === model)!.absoluteCellPct, 3),
      rowMaeOptimismTicks: round(lobo.overall.find(x => x.model === model)!.rowMeanAbsoluteTickError
        - random.overall.find(x => x.model === model)!.rowMeanAbsoluteTickError, 6),
    })),
    realMemoryDiagnostic: 'negative optimism is retained as a negative result; it is not presented as a successful real-data leakage canary',
  }
}
function mulberry32(seed: number): () => number {
  return () => {
    let t = seed += 0x6D2B79F5
    t = Math.imul(t ^ t >>> 15, t | 1)
    t ^= t + Math.imul(t ^ t >>> 7, t | 61)
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
function bootstrapDelta(result: ReturnType<typeof protocolResult>, candidate: ExpModel, incumbent: ExpModel, replicates = 2000) {
  const a = result.distribution.find(x => x.model === candidate)!.battleScores
  const b = result.distribution.find(x => x.model === incumbent)!.battleScores
  const deltas = a.map(x => ({ sample: x.sample, team: x.team, delta: x.nll - b.find(y => y.sample === x.sample)!.nll }))
  const random = mulberry32(hashInt(result.protocol + '|' + candidate + '|' + incumbent))
  const teams = [...new Set(deltas.map(x => x.team))]
  const samples: number[] = []
  for (let r = 0; r < replicates; r++) {
    let selected: typeof deltas = []
    if (result.protocol === 'LOBO') {
      for (let i = 0; i < deltas.length; i++) selected.push(deltas[Math.floor(random() * deltas.length)])
    } else {
      for (let i = 0; i < teams.length; i++) {
        const team = teams[Math.floor(random() * teams.length)]
        selected.push(...deltas.filter(x => x.team === team))
      }
    }
    samples.push(sum(selected.map(x => x.delta)) / selected.length)
  }
  samples.sort((a, b) => a - b)
  return {
    candidate,
    incumbent,
    estimand: 'candidate minus incumbent; negative is better; 2000 deterministic cluster-bootstrap replicates',
    delta: round(sum(deltas.map(x => x.delta)) / deltas.length, 6),
    ci95: [round(samples[Math.floor(0.025 * replicates)], 6), round(samples[Math.floor(0.975 * replicates)], 6)],
    probabilityDeltaBelowZero: round(samples.filter(x => x < 0).length / replicates, 4),
  }
}
function countHardViolations(results: Array<ReturnType<typeof protocolResult>>): number {
  const e0 = runE0()
  let violations = e0.blackbox.hardViolationsAfterWhitebox
  for (const scenario of e0.scenarios) {
    if (scenario.actual.postExitTicks !== 0 || Math.abs(scenario.actual.timeResidual) > 1e-10) violations++
  }
  if (e0.fixedStepConvergence.grid.some(x => x.postExitTicks !== 0)) violations++
  const e1 = runE1(scenes)
  if (!e1.syntheticLeakageCanary.pass || e1.futureFieldRejections.some(x => !x.rejected)) violations++
  for (const result of results) {
    for (const row of result.distributionRows) {
      if (row.eligible && (!Number.isFinite(row.jointNll) || row.y < 0 || row.y > row.n)) violations++
      if (!Number.isFinite(row.tickCrpsSum)) violations++
    }
    for (const fold of result.folds) if (!fold.aft.success) violations++
    for (const cell of result.cells) for (const model of MODELS) {
      const prediction = cell.predictions[model]
      if (!Number.isFinite(prediction.damage) || !Number.isFinite(prediction.ticks) || prediction.ticks < 0) violations++
      const survival = prediction.survival
      if (!survival) continue
      for (const value of [survival.pD, survival.pNatural, survival.pBattle, survival.pZeroConditional]) {
        if (!Number.isFinite(value) || value < -1e-10 || value > 1 + 1e-10) violations++
      }
      if (Math.abs(survival.pD + survival.pNatural + survival.pBattle - 1) > 1e-8) violations++
      if (survival.pmf && (survival.pmf.some(x => !Number.isFinite(x) || x < 0)
        || Math.abs(sum(survival.pmf) - 1) > 1e-8)) violations++
    }
  }
  return violations
}
function promotionGates(lobo: ReturnType<typeof protocolResult>, team: ReturnType<typeof protocolResult>) {
  const comparisons = [lobo, team].flatMap(result => [
    bootstrapDelta(result, 'exp-partial-pooling', 'exp-global-count'),
    bootstrapDelta(result, 'exp-partial-pooling', 'exp-no-pooling'),
    bootstrapDelta(result, 'aft-aggregate', 'exp-global-count'),
    bootstrapDelta(result, 'aft-aggregate', 'exp-no-pooling'),
    bootstrapDelta(result, 'aft-aggregate', 'exp-partial-pooling'),
  ].map(x => ({ protocol: result.protocol, ...x })))
  const wins = (candidate: ExpModel, predecessors: ExpModel[]) => [lobo, team].every(result => {
    const candidateScore = result.distribution.find(x => x.model === candidate)!.jointRightCensoredNll.overall
    return predecessors.every(predecessor => {
      const incumbentScore = result.distribution.find(x => x.model === predecessor)!.jointRightCensoredNll.overall
      const interval = comparisons.find(x => x.protocol === result.protocol && x.candidate === candidate && x.incumbent === predecessor)!
      return candidateScore < incumbentScore && interval.ci95[1] < 0
    })
  })
  const hardViolations = countHardViolations([lobo, team])
  return {
    rule: 'strictly lower joint NLL in BOTH protocols vs every predecessor, paired cluster-bootstrap 95% CI below zero, and zero hard violations',
    hardViolations,
    E3: { candidate: 'exp-partial-pooling', predecessors: ['exp-global-count', 'exp-no-pooling'], pass: hardViolations === 0 && wins('exp-partial-pooling', ['exp-global-count', 'exp-no-pooling']) },
    E4: { candidate: 'aft-aggregate', predecessors: ['exp-global-count', 'exp-no-pooling', 'exp-partial-pooling'], pass: hardViolations === 0 && wins('aft-aggregate', ['exp-global-count', 'exp-no-pooling', 'exp-partial-pooling']) },
    comparisons,
  }
}
const scenes = SAMPLES.map(analyseSample)

describe('disorder hybrid E0-E4 offline experiments', () => {
  it('E0 enforces lifecycle, tie, floor, resource and time conservation', () => {
    const result = runE0()
    for (const scenario of result.scenarios) {
      expect(scenario.actual.exit, scenario.name).toBe(scenario.exit)
      expect(scenario.actual.ticks, scenario.name).toEqual(scenario.ticks)
      expect(scenario.actual.postExitTicks).toBe(0)
      expect(scenario.actual.effectiveSeconds).toBeCloseTo(scenario.effectiveSeconds, 10)
      expect(scenario.actual.windowResidual).toBeCloseTo(scenario.windowResidual, 10)
      expect(scenario.actual.timeResidual).toBeCloseTo(0, 12)
      expect(scenario.actual.cancelledScheduledTicks).toBeGreaterThanOrEqual(0)
    }
    const convergence = result.fixedStepConvergence.grid
    expect(convergence[0].absoluteEffectiveSecondsError).toBeGreaterThan(convergence.at(-1)!.absoluteEffectiveSecondsError)
    expect(convergence.at(-1)!.absoluteEffectiveSecondsError).toBeLessThan(0.002)
    expect(convergence.at(-1)!.ticks).toEqual(result.fixedStepConvergence.exact.ticks)
    expect(convergence.every(x => x.postExitTicks === 0)).toBe(true)
    expect(result.unknownSemantics.refresh).toContain('semantics_missing')
    expect(result.blackbox.acceptedTicks).toEqual([1, 2])
    expect(result.blackbox.resource.residual).toBe(0)
    expect(result.blackbox.hardViolationsAfterWhitebox).toBe(0)
    expect(result.floorWorkedValues.map(x => x.expectedTicks)).toEqual([0, 0, 0.5, 1.5])
    expect(anomalyTickProfile('ice', 0.5).tickCount).toBe(0)
  })

  it('E1 isolates memory canaries and grouped split boundaries', () => {
    const result = runE1(scenes)
    expect(result.protocols.RANDOM_ROWS.battleOverlap).toBeGreaterThan(200)
    expect(result.protocols.LOBO.battleOverlap).toBe(0)
    expect(result.protocols.TEAM_HELD_OUT.teamOverlap).toBe(0)
    expect(result.protocols.LOBO.overall.find(x => x.model === 'global')!.absoluteCellPct).toBe(10.967)
    expect(result.protocols.TEAM_HELD_OUT.overall.find(x => x.model === 'global')!.absoluteCellPct).toBe(11.616)
    expect(result.formalFeatures).not.toContain('team_id')
    expect(result.formalFeatures).not.toContain('battle_id')
    expect(result.futureFieldRejections.every(x => x.rejected)).toBe(true)
    expect(result.syntheticLeakageCanary.randomBattleOverlap).toBeGreaterThan(0)
    expect(result.syntheticLeakageCanary.loboBattleOverlap).toBe(0)
    expect(result.syntheticLeakageCanary.randomBattleRowMae).toBeLessThan(result.syntheticLeakageCanary.loboBattleRowMae)
    expect(result.syntheticLeakageCanary.pass).toBe(true)
  })

  it('E2 verifies known-truth joint NLL, discrete CRPS properness and mass', () => {
    const result = runE2()
    expect(result.exponential.expectedTicksD10LambdaPoint1).toBeCloseTo(3.357467339, 8)
    expect(result.exponential.mleLambda).toBeCloseTo(result.exponential.lambda, 3)
    expect(result.exponential.expectedNll.true).toBeLessThan(result.exponential.expectedNll.half)
    expect(result.exponential.expectedNll.true).toBeLessThan(result.exponential.expectedNll.double)
    for (const scores of Object.values(result.discreteProperness)) {
      expect(scores.trueNll).toBeLessThan(scores.biasedNll)
      expect(scores.trueCrps).toBeLessThan(scores.biasedCrps)
    }
    for(const alternative of result.sameMeanDifferentShape.alternatives) {
      expect(alternative.mean).toBeCloseTo(result.sameMeanDifferentShape.truth.mean, 12)
      expect(alternative.variance).not.toBeCloseTo(result.sameMeanDifferentShape.truth.variance, 12)
      expect(result.sameMeanDifferentShape.truth.nll).toBeLessThan(alternative.nll)
      expect(result.sameMeanDifferentShape.truth.crps).toBeLessThan(alternative.crps)
    }
    expect(result.censoringAndTruncation.censorAsEventBias).toBeGreaterThan(0.8)
    expect(result.censoringAndTruncation.truncatedTicks).toBeLessThan(result.censoringAndTruncation.fullHorizonTicks)
    expect(result.censoringAndTruncation.truncatedBattleMass).toBeGreaterThan(0)
    expect(result.knownTruthInterval.coverage).toBeGreaterThanOrEqual(0.9)
    expect(result.knownTruthInterval.width).toBeGreaterThan(0)
    expect(result.competingRiskMass).toBeCloseTo(1, 12)
    expect(result.realResidualLabel).toContain('semantics_missing')
  })

  it('checks the survival sum, stable exponential closed form and competing-risk mass', () => {
    const d = 10
    const tau = 1
    const lambda = 0.1
    const F = exponentialF(lambda)
    const direct = expectedTicks(d, tau, d, F)
    const M = Math.floor(d / tau)
    let Q = 0
    for (let k = 1; k <= M; k++) Q += Math.exp(-lambda * (d - k * tau))
    expect(direct).toBeCloseTo(M - Q, 12)
    expect(direct).toBeCloseTo(3.357467339, 8)
    const truncated = survivalFromF(d, tau, 4, F, lambda, 1)
    expect(truncated.pD + truncated.pNatural + truncated.pBattle).toBeCloseTo(1, 12)
    expect(expectedTicks(d, tau, 4, F)).toBeLessThan(direct)
    const weibull = survivalFromF(10, 0.5, 10, weibullF(0.08, 1.4), 0.08, 1.4)
    expect(Number.isFinite(weibull.ticks)).toBe(true)
    expect(weibull.pD + weibull.pNatural + weibull.pBattle).toBeCloseTo(1, 12)
  })

  it('reproduces the 35-cell baseline and evaluates frozen LOBO/team-held-out models', () => {
    const cells = scenes.flatMap(x => x.cells)
    expect(scenes).toHaveLength(16)
    expect(sum(scenes.map(x => x.ratioRows))).toBe(219)
    expect(sum(scenes.map(x => x.valid))).toBe(211)
    expect(sum(scenes.map(x => x.ownerCoverage))).toBe(211)
    expect(cells).toHaveLength(35)
    expect(cells.filter(x => x.invalid > 0).map(x => [x.sample, x.element, x.invalid])).toEqual([
      ['2026-11-24/Battle 12', 'electric', 5],
      ['2026-11-24/Battle 12', 'ether', 3],
    ])

    const e4 = runE4(scenes)
    const lobo = protocolResult('LOBO', scenes, e4)
    const team = protocolResult('TEAM_HELD_OUT', scenes, e4)
    const current = lobo.overall.find(x => x.model === 'current-alpha')!
    const noFloor = lobo.overall.find(x => x.model === 'current-no-floor')!
    const uniform = lobo.overall.find(x => x.model === 'uniform-full')!
    expect(current.absoluteCellPct).toBe(18.079)
    expect(noFloor.absoluteCellPct).toBe(15.848)
    expect(uniform.absoluteCellPct).toBe(16.175)
    expect(lobo.pairs.find(x => x.model === 'current-alpha' && x.pair === '普薇')!.absoluteCellPct).toBe(9.075)
    expect(lobo.pairs.find(x => x.model === 'current-alpha' && x.pair === '卡薇')!.absoluteCellPct).toBe(21.302)
    expect(current.maxCellAbsPct).toBe(44.061)
    for (const result of [lobo, team]) {
      for (const fold of result.folds) {
        for (const id of fold.testing) expect(fold.training).not.toContain(id)
      }
      for (const cell of result.cells) {
        for (const model of MODELS) {
          const prediction = cell.predictions[model]
          expect(Number.isFinite(prediction.damage)).toBe(true)
          expect(Number.isFinite(prediction.ticks)).toBe(true)
          if (prediction.survival) expect(prediction.ticks).toBe(prediction.survival.ticks)
        }
      }
    }

    const results = {
      schema: 2,
      experiment: 'E0-E4 offline only; no production integration',
      datasetHash: crypto.createHash('sha256').update(scenes.map(x => x.id + ':' + x.rawSha256).join('\n')).digest('hex'),
      e0: runE0(),
      e1: runE1(scenes),
      e2: runE2(),
      e4Environment: e4.environment,
      promotion: promotionGates(lobo, team),
      frozenProtocol: {
        primary: 'leave-one-battle-out',
        secondary: 'leave-one-exact-team-out (普薇蕾/普薇柚/卡薇柚/卡薇蕾/卡薇柳)',
        globalMean: 'unweighted arithmetic mean of valid Disorder ticks over training rows',
        survivalTarget: 'conditional E[N|D] applied to the same valid raw Disorder rows',
        primaryDistributionScore: 'battle-macro per-application fixed-horizon joint event/right-censor NLL on 34 eligible cells; CRPS only on 211 complete observed Disorder ticks',
        poolingGroup: 'pair|element; no agent/battle/team identifiers as predictors',
        aft: 'exponential AFT; log(n_apply), dEff/duration, pair|element treatment indicators; training-fold scaling/categories; fixed L2=1',
        duration: 'dEff=max(defaultDuration-openingGap/calculatorTriggerCount,0); C=dEff',
        weibull: 'one shared shape and rate; training-only censored count likelihood; fixed golden-section optimizer',
        forbiddenInputs: 'real apply/overwrite ages, remaining T, test-fold tick labels',
        deploymentGate: 'beat current and global mean overall; improve 卡薇; 普薇 abs <= 1.1*current; worst cell <= 44.061%; deployment inputs only',
      },
      sample: {
        battles: scenes.length,
        ratioRows: sum(scenes.map(x => x.ratioRows)),
        validRows: sum(scenes.map(x => x.valid)),
        ownerCoverage: sum(scenes.map(x => x.ownerCoverage)),
        cells: cells.length,
        invalidRows: scenes.flatMap(x => x.invalid),
      },
      baselines: {
        overallAbsoluteCellPct: current.absoluteCellPct,
        普薇AbsoluteCellPct: 9.075,
        卡薇AbsoluteCellPct: 21.302,
        currentNoFloorAbsoluteCellPct: noFloor.absoluteCellPct,
        uniformFullAbsoluteCellPct: uniform.absoluteCellPct,
      },
      scenes: scenes.map(scene => ({
        id: scene.id,
        rawSha256: scene.rawSha256,
        team: scene.team,
        pair: scene.pair,
        version: scene.version,
        durationSeconds: scene.durationSeconds,
        openingGap: scene.openingGap,
        openingGapSource: scene.openingGapSource,
        ratioRows: scene.ratioRows,
        valid: scene.valid,
        predictedDisorderCount: scene.predictedDisorderCount,
        actualDisorderCount: scene.actualDisorderCount,
        counts: scene.counts,
      })),
      protocols: { LOBO: lobo, TEAM_HELD_OUT: team },
    }
    fs.mkdirSync(path.dirname(OUT), { recursive: true })
    fs.writeFileSync(OUT, JSON.stringify(results, null, 2) + '\n')
    console.log('SURVIVAL_BASELINES ' + JSON.stringify(results.baselines))
    console.log('E1_OPTIMISM ' + JSON.stringify(results.e1.optimismLoboMinusRandom))
    console.log('E2_SYNTHETIC ' + JSON.stringify(results.e2))
    console.log('PROMOTION_GATES ' + JSON.stringify(results.promotion))
    for (const result of [lobo, team]) {
      console.log('SURVIVAL_OVERALL ' + result.protocol + ' ' + JSON.stringify(result.overall))
      console.log('SURVIVAL_PAIRS ' + result.protocol + ' ' + JSON.stringify(result.pairs))
      console.log('SURVIVAL_QUALITY ' + result.protocol + ' ' + JSON.stringify(result.quality))
      console.log('DISTRIBUTION_SCORES ' + result.protocol + ' ' + JSON.stringify(result.distribution))
      console.log('SURVIVAL_FITS ' + result.protocol + ' ' + JSON.stringify(result.folds.map(x => ({
        heldOut: x.heldOut,
        globalMean: x.globalMean,
        expLambda: x.exponentialLambda,
        weibullLambda: x.weibullLambda,
        weibullShape: x.weibullShape,
        countObservations: x.countObservations,
        excluded: x.excludedCountObservations,
      }))))
    }
  }, 120000)
})
