#!/usr/bin/env node
// @zc-candidate disorder-bidirectional-calibration
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const ROOT = '/mnt/f/3.2/Combat Logs'
const OUT = path.resolve('docs-local/disorder-bidirectional-calibration-20261205/active-log-audit-results.json')
const SCRIPT_PATH = fileURLToPath(import.meta.url)
const TICK = {
  ice: { multiplier: 7.5 },
  electric: { multiplier: 125 },
  ether: { multiplier: 62.5 },
  physical: { multiplier: 7.5 },
  fire: { multiplier: 50 },
}
const SAMPLES = [
  { id: '2026-11-27/Attempt 3', team: '普薇蕾', partition: 'secondary' },
  { id: '2026-11-27/Battle 29', team: '普薇蕾', partition: 'secondary' },
  { id: '2026-11-30/Battle 6', team: '普薇蕾', partition: 'secondary' },
  { id: '2026-12-01/Battle 12', team: '普薇柚', partition: 'secondary' },
  { id: '2026-12-03/Battle 38', team: '普薇柚', partition: 'secondary' },
  { id: '2026-12-03/Battle 41', team: '普薇柚', partition: 'secondary' },
  { id: '2026-11-22/Battle 3', team: '卡薇柚', partition: 'secondary' },
  { id: '2026-11-23/Battle 5', team: '卡薇蕾', partition: 'validation' },
  { id: '2026-11-23/Battle 9', team: '卡薇蕾', partition: 'diagnostic' },
  { id: '2026-11-24/Battle 11', team: '卡薇蕾', partition: 'diagnostic' },
  { id: '2026-11-24/Battle 12', team: '卡薇柳', partition: 'secondary' },
  { id: '2026-11-25/Battle 15', team: '卡薇蕾', partition: 'validation' },
  { id: '2026-11-27/Battle 36', team: '卡薇蕾', partition: 'validation' },
  { id: '2026-11-30/Battle 1', team: '卡薇蕾', partition: 'validation' },
  { id: '2026-11-30/Battle 2', team: '卡薇蕾', partition: 'validation' },
  { id: '2026-11-30/Battle 7', team: '卡薇蕾', partition: 'validation' },
]
const DIAGNOSTIC = SAMPLES.filter(x => x.partition === 'diagnostic')
const VALIDATION = SAMPLES.filter(x => x.partition === 'validation')
const SECONDARY = SAMPLES.filter(x => x.partition === 'secondary')

// Frozen after inspecting only Battle 11/Battle 9. The runtime assertion below
// must pass before the validation or secondary file lists are even mapped.
const FROZEN_RULES = {
  version: 1,
  selection: {
    source: 'docs-local/disorder-bidirectional-calibration-20261205/pilot-results.json LOBO acquisition',
    actualErrorUsedForRanking: false,
    diagnostic: DIAGNOSTIC.map(x => x.id),
    validation: VALIDATION.map(x => x.id),
    secondary: SECONDARY.map(x => x.id),
  },
  validDisorder: {
    rowFilter: 'damage > 0 && disorder_ratio === 1',
    supportedElements: Object.keys(TICK).sort(),
    rawMultiplier: '100 * base_damage / scaling_value',
    exactTicks: '(rawMultiplier - 450) / elementMultiplier',
    acceptance: 'base_damage > 0 && scaling_value > 0 && rounded ticks >= 0 && abs(exactTicks-roundedTicks) <= 0.002',
  },
  observed: [
    'hits.elapsed_ms is the direct raw-capture event timestamp',
    '(capture_id,result_seq) is the event key only when unique within hits',
    'capture_id, result_seq, result_order, hit_order and result_ptr field presence is audited separately',
  ],
  derivedExact: [
    'time_s is stored but logger documentation defines it as derived from elapsed_ms and clock zero; countdown-estimated is not a directly read game timer',
    'actualTicks is derived from base_damage/scaling_value using the frozen probe formula',
  ],
  inferredNotAccepted: [
    'same-time or nearest Anomaly proc rows',
    'AbnormalBuff name/start_s/end_s/last_tick_s joins without an event key',
    'result_ptr joins because logger documentation says the address is pooled and reused, never a unique hit id',
    'enemy_debuffs name matching and temporal proximity',
  ],
  simulatorOnlyWithoutDirectLink: ['apply/overwrite predecessor identity', 'tick phase'],
  directLinks: {
    predecessorReferenceColumn: '/^(predecessor|apply|overwrite)_([a-z0-9]+_)*result_(seq|ptr)$/',
    tickReferenceColumn: '/^tick_([a-z0-9]+_)*result_(seq|ptr)$/',
    tickPhaseColumn: '/^(tick_phase_(s|ms|ticks)|previous_tick_s|next_tick_s)$/',
    resolution: 'non-null explicit reference; same capture_id; exactly one other hits row with the referenced result_seq/result_ptr; reference target must have skill_id=anomaly; no self link',
    tickResolution: 'a finite direct tick phase/time column or one uniquely resolved tick reference',
    buffSpans: 'start_s/end_s/last_tick_s are never direct Disorder links because buffSpans has no capture_id/result_seq/result_ptr key and refreshes within 50 ms are merged',
  },
  thresholds: {
    H1: {
      pooled: 1,
      perBattle: 1,
      rationale: 'All 14 diagnostic valid rows have raw elapsed_ms and a unique capture/sequence key; event-time recovery admits no missing rows.',
    },
    H2: {
      pooled: 0.95,
      perBattle: 0.95,
      rationale: 'Allow at most 5% instrumentation loss, but require both predecessor and tick-phase direct links; nearest-neighbour substitution is forbidden.',
    },
    emptyBattlePolicy: 'a diagnostic/validation battle with zero valid Disorder rows fails the applicable gate',
    secondaryPolicy: 'diagnostic generalization only; never changes PASS/FAIL',
  },
  expectedDiagnostic: {
    rawSha256: {
      '2026-11-24/Battle 11': '6e8a5c3443c4e5658272545bd4ab6ce594e985bd47e1d95b235aef7dd2d9f6de',
      '2026-11-23/Battle 9': 'e7837ad287037405a97ce59d60a509f7ef5ab025ad0e083b2184a50d8fb53d95',
    },
    validByBattle: {
      '2026-11-24/Battle 11': 9,
      '2026-11-23/Battle 9': 5,
    },
    h1Numerator: 14,
    h1Denominator: 14,
    predecessorNumerator: 0,
    tickPhaseNumerator: 0,
  },
  holdout: { read: false, ids: [], policy: 'Only the 16 existing pilot logs are named; no directory discovery and no future holdout.' },
}

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}'
  }
  return JSON.stringify(value)
}
function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}
const RULES_SHA256 = sha256(canonical(FROZEN_RULES))
const args = process.argv.slice(2)
const diagnosticOnly = args.includes('--diagnostic-only')
function argValue(flag) {
  const i = args.indexOf(flag)
  return i >= 0 ? args[i + 1] : null
}
const suppliedRulesHash = argValue('--rules-hash')
const diagnosticResultsSha = argValue('--diagnostic-sha')
if (!diagnosticOnly && suppliedRulesHash !== RULES_SHA256) {
  throw new Error('Full run requires --rules-hash ' + RULES_SHA256 + '; run --diagnostic-only first')
}
if (!diagnosticOnly && !/^[0-9a-f]{64}$/.test(diagnosticResultsSha ?? '')) {
  throw new Error('Full run requires --diagnostic-sha from the completed diagnostic-only JSON')
}

function rows(table) {
  const values = table?.values ?? {}
  return (table?.rows ?? []).map(row => Object.fromEntries(
    (table?.columns ?? []).map((name, i) => [
      name,
      row[i] === null || !values[name] ? row[i] : values[name][row[i]],
    ]),
  ))
}
function present(value) {
  return value !== null && value !== undefined && value !== ''
}
function finite(value) {
  return present(value) && Number.isFinite(Number(value))
}
function ratio(n, d) {
  return d ? n / d : null
}
function round(value, digits = 9) {
  if (!Number.isFinite(value)) return null
  const scale = 10 ** digits
  return Math.round(value * scale) / scale
}
function isAnomalyProc(hit) {
  return hit.client_name === 'Anomaly proc' || hit.ability === 'Anomaly proc'
}
function resolveReference(hit, column, hits) {
  if (!present(hit[column])) return { candidates: 0, direct: false }
  const target = column.endsWith('_seq') ? 'result_seq' : 'result_ptr'
  const candidates = hits.filter(other =>
    other !== hit &&
    other.capture_id === hit.capture_id &&
    present(other[target]) &&
    String(other[target]) === String(hit[column]) &&
    other.skill_id === 'anomaly'
  )
  return { candidates: candidates.length, direct: candidates.length === 1 }
}

function auditBattle(sample) {
  const file = path.join(ROOT, sample.id, 'combat-log.json')
  const raw = fs.readFileSync(file, 'utf8')
  const json = JSON.parse(raw)
  const hits = rows(json.hits)
  const buffSpans = rows(json.buffSpans)
  const ratioRows = hits.filter(hit => Number(hit.damage) > 0 && Number(hit.disorder_ratio) === 1)
  const valid = []
  const invalid = []
  for (const hit of ratioRows) {
    const element = String(hit.element ?? '').toLowerCase()
    const scaling = Number(hit.scaling_value)
    const base = Number(hit.base_damage)
    if (!TICK[element] || !(scaling > 0) || !(base > 0)) {
      invalid.push({ capture_id: hit.capture_id ?? null, result_seq: hit.result_seq ?? null, reason: 'missing element/base/scaling', element })
      continue
    }
    const rawMultiplier = 100 * base / scaling
    const exactTicks = (rawMultiplier - 450) / TICK[element].multiplier
    const actualTicks = Math.round(exactTicks)
    const tickResidual = Math.abs(exactTicks - actualTicks)
    if (actualTicks < 0 || tickResidual > 0.002) {
      invalid.push({ capture_id: hit.capture_id ?? null, result_seq: hit.result_seq ?? null, reason: 'non-integer tick', element, exactTicks: round(exactTicks) })
      continue
    }
    valid.push({ hit, element, rawMultiplier, exactTicks, actualTicks, tickResidual })
  }
  const keyCounts = new Map()
  for (const hit of hits) {
    if (!present(hit.capture_id) || !present(hit.result_seq)) continue
    const key = String(hit.capture_id) + '\u0000' + String(hit.result_seq)
    keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1)
  }
  const hitColumns = json.hits?.columns ?? []
  const buffColumns = json.buffSpans?.columns ?? []
  const predecessorReferenceColumns = hitColumns.filter(name => /^(predecessor|apply|overwrite)_([a-z0-9]+_)*result_(seq|ptr)$/.test(name)).sort()
  const tickReferenceColumns = hitColumns.filter(name => /^tick_([a-z0-9]+_)*result_(seq|ptr)$/.test(name)).sort()
  const tickPhaseColumns = hitColumns.filter(name => /^(tick_phase_(s|ms|ticks)|previous_tick_s|next_tick_s)$/.test(name)).sort()
  const buffSpanEventKeyColumns = buffColumns.filter(name => ['capture_id', 'result_seq', 'result_ptr'].includes(name)).sort()
  const events = valid.map(entry => {
    const { hit } = entry
    const key = String(hit.capture_id) + '\u0000' + String(hit.result_seq)
    const uniqueEventKey = present(hit.capture_id) && present(hit.result_seq) && keyCounts.get(key) === 1
    const rawTimeObserved = finite(hit.elapsed_ms)
    const predecessorCandidates = {}
    let predecessorDirect = false
    for (const column of predecessorReferenceColumns) {
      const resolved = resolveReference(hit, column, hits)
      predecessorCandidates[column] = resolved.candidates
      if (resolved.direct) predecessorDirect = true
    }
    const tickCandidates = {}
    let tickPhaseDirect = tickPhaseColumns.some(column => finite(hit[column]))
    for (const column of tickReferenceColumns) {
      const resolved = resolveReference(hit, column, hits)
      tickCandidates[column] = resolved.candidates
      if (resolved.direct) tickPhaseDirect = true
    }
    const sameTimeAnomalyProc = hits.filter(other =>
      other !== hit && isAnomalyProc(other) && finite(hit.time_s) && other.time_s === hit.time_s
    )
    const abnormalDetachAtEvent = buffSpans.filter(span =>
      /AbnormalBuff/.test(String(span.buff ?? '')) &&
      span.end_s_source === 'detach' && finite(hit.time_s) && span.end_s === hit.time_s
    )
    return {
      capture_id: hit.capture_id ?? null,
      result_seq: hit.result_seq ?? null,
      result_order: hit.result_order ?? null,
      hit_order: hit.hit_order ?? null,
      result_ptr: hit.result_ptr ?? null,
      element: entry.element,
      damage: Number(hit.damage),
      observed: {
        elapsed_ms: finite(hit.elapsed_ms) ? Number(hit.elapsed_ms) : null,
        uniqueEventKey,
      },
      derived_exact: {
        time_s: finite(hit.time_s) ? Number(hit.time_s) : null,
        rawMultiplier: round(entry.rawMultiplier),
        actualTicks: entry.actualTicks,
        absoluteTickResidual: round(entry.tickResidual),
      },
      h1: rawTimeObserved && uniqueEventKey,
      directLinks: {
        predecessor: predecessorDirect,
        predecessorCandidates,
        tickPhase: tickPhaseDirect,
        tickCandidates,
        joint: predecessorDirect && tickPhaseDirect,
      },
      inferredNotAccepted: {
        sameTimeAnomalyProcSeqs: sameTimeAnomalyProc.map(x => x.result_seq).sort((a, b) => Number(a) - Number(b)),
        abnormalDetachAtEvent: abnormalDetachAtEvent.map(x => ({ buff: x.buff, start_s: x.start_s, end_s: x.end_s })),
        sameResultPtrOtherRows: hits.filter(other => other !== hit && present(hit.result_ptr) && other.result_ptr === hit.result_ptr).length,
        sameResultSeqOtherRows: hits.filter(other => other !== hit && present(hit.result_seq) && other.capture_id === hit.capture_id && other.result_seq === hit.result_seq).length,
      },
    }
  }).sort((a, b) => Number(a.elapsed_ms ?? a.observed.elapsed_ms) - Number(b.elapsed_ms ?? b.observed.elapsed_ms) || Number(a.result_seq) - Number(b.result_seq))
  const coverageFields = ['time_s', 'elapsed_ms', 'capture_id', 'result_seq', 'result_order', 'hit_order', 'result_ptr', 'disorder_tag', 'mechanism_id', 'mechanism_trigger_index', 'amplify_table_owner']
  const fieldCoverage = {}
  for (const field of coverageFields) {
    const n = valid.filter(entry => present(entry.hit[field])).length
    fieldCoverage[field] = { n, d: valid.length, ratio: ratio(n, valid.length) }
  }
  const schemaMaterial = {
    hitColumns,
    buffColumns,
    elapsed_ms: json.fields?.elapsed_ms ?? null,
    time_s: json.fields?.time_s ?? null,
    result_ptr: json.fields?.result_ptr ?? null,
    buffSpansAbout: json.buffSpansAbout ?? null,
    buffSpanFields: json.buffSpanFields ?? null,
  }
  return {
    id: sample.id,
    team: sample.team,
    partition: sample.partition,
    rawSha256: sha256(raw),
    schemaSha256: sha256(canonical(schemaMaterial)),
    gameVersion: json.gameVersion ?? null,
    clock: json.clock ?? null,
    counts: {
      hits: hits.length,
      buffSpans: buffSpans.length,
      ratioRows: ratioRows.length,
      validDisorders: valid.length,
      invalidDisorders: invalid.length,
      anomalyProcRows: hits.filter(isAnomalyProc).length,
      anomalyProcByAbilityOnly: hits.filter(hit => hit.ability === 'Anomaly proc').length,
      abnormalBuffSpans: buffSpans.filter(span => /AbnormalBuff/.test(String(span.buff ?? ''))).length,
    },
    fieldCoverage,
    linkSchema: {
      predecessorReferenceColumns,
      tickReferenceColumns,
      tickPhaseColumns,
      buffSpanEventKeyColumns,
      directPredecessorRows: events.filter(event => event.directLinks.predecessor).length,
      directTickPhaseRows: events.filter(event => event.directLinks.tickPhase).length,
      directJointRows: events.filter(event => event.directLinks.joint).length,
    },
    invalidDisorders: invalid,
    events,
    diagnosticSchemaEvidence: sample.partition === 'diagnostic' ? {
      elapsed_ms: json.fields?.elapsed_ms ?? null,
      time_s: json.fields?.time_s ?? null,
      result_ptr: json.fields?.result_ptr ?? null,
      buffSpanLastTick: json.buffSpanFields?.last_tick_s ?? null,
      buffSpanRefreshes: json.buffSpanFields?.refreshes ?? null,
    } : null,
  }
}

function summarize(battles) {
  const events = battles.flatMap(battle => battle.events)
  const count = predicate => events.filter(predicate).length
  const fieldCoverage = {}
  for (const field of ['time_s', 'elapsed_ms', 'capture_id', 'result_seq', 'result_order', 'hit_order', 'result_ptr', 'disorder_tag', 'mechanism_id', 'mechanism_trigger_index', 'amplify_table_owner']) {
    const n = battles.reduce((sum, battle) => sum + battle.fieldCoverage[field].n, 0)
    const d = battles.reduce((sum, battle) => sum + battle.fieldCoverage[field].d, 0)
    fieldCoverage[field] = { n, d, ratio: ratio(n, d) }
  }
  const h1n = count(event => event.h1)
  const predecessorN = count(event => event.directLinks.predecessor)
  const tickN = count(event => event.directLinks.tickPhase)
  const jointN = count(event => event.directLinks.joint)
  return {
    battles: battles.length,
    battlesWithValidDisorders: battles.filter(battle => battle.events.length > 0).length,
    ratioRows: battles.reduce((sum, battle) => sum + battle.counts.ratioRows, 0),
    validDisorders: events.length,
    invalidDisorders: battles.reduce((sum, battle) => sum + battle.counts.invalidDisorders, 0),
    anomalyProcRows: battles.reduce((sum, battle) => sum + battle.counts.anomalyProcRows, 0),
    abnormalBuffSpans: battles.reduce((sum, battle) => sum + battle.counts.abnormalBuffSpans, 0),
    fieldCoverage,
    H1: { n: h1n, d: events.length, ratio: ratio(h1n, events.length) },
    predecessor: { n: predecessorN, d: events.length, ratio: ratio(predecessorN, events.length) },
    tickPhase: { n: tickN, d: events.length, ratio: ratio(tickN, events.length) },
    joint: { n: jointN, d: events.length, ratio: ratio(jointN, events.length) },
    inferredDiagnostics: {
      eventsWithSameTimeAnomalyProc: count(event => event.inferredNotAccepted.sameTimeAnomalyProcSeqs.length > 0),
      eventsWithAbnormalDetachAtEvent: count(event => event.inferredNotAccepted.abnormalDetachAtEvent.length > 0),
      eventsWithReusedResultPtr: count(event => event.inferredNotAccepted.sameResultPtrOtherRows > 0),
      eventsWithDuplicateCaptureSeq: count(event => event.inferredNotAccepted.sameResultSeqOtherRows > 0),
    },
  }
}
function gate(battles, hypothesis) {
  const summary = summarize(battles)
  const threshold = FROZEN_RULES.thresholds[hypothesis]
  const metrics = hypothesis === 'H1' ? ['H1'] : ['predecessor', 'tickPhase', 'joint']
  const perBattle = battles.map(battle => {
    const s = summarize([battle])
    const checks = Object.fromEntries(metrics.map(metric => [metric, {
      ratio: s[metric].ratio,
      pass: battle.events.length > 0 && s[metric].ratio >= threshold.perBattle,
    }]))
    return { id: battle.id, validDisorders: battle.events.length, checks, pass: Object.values(checks).every(x => x.pass) }
  })
  const pooled = Object.fromEntries(metrics.map(metric => [metric, {
    n: summary[metric].n,
    d: summary[metric].d,
    ratio: summary[metric].ratio,
    threshold: threshold.pooled,
    pass: summary.validDisorders > 0 && summary[metric].ratio >= threshold.pooled,
  }]))
  return {
    threshold,
    pooled,
    perBattle,
    pass: battles.length > 0 && Object.values(pooled).every(x => x.pass) && perBattle.every(x => x.pass),
  }
}
function assertDiagnostic(battles) {
  const expected = FROZEN_RULES.expectedDiagnostic
  for (const battle of battles) {
    if (battle.rawSha256 !== expected.rawSha256[battle.id]) throw new Error('Diagnostic raw SHA changed: ' + battle.id)
    if (battle.events.length !== expected.validByBattle[battle.id]) throw new Error('Diagnostic valid-row count changed: ' + battle.id)
  }
  const s = summarize(battles)
  if (s.H1.n !== expected.h1Numerator || s.H1.d !== expected.h1Denominator) {
    throw new Error('Frozen H1 diagnostic expectation failed: ' + s.H1.n + '/' + s.H1.d)
  }
  if (s.predecessor.n !== expected.predecessorNumerator || s.tickPhase.n !== expected.tickPhaseNumerator) {
    throw new Error('Frozen H2 diagnostic expectation changed; do not open validation with altered semantics')
  }
}

const diagnosticBattles = DIAGNOSTIC.map(auditBattle)
assertDiagnostic(diagnosticBattles)
const validationBattles = diagnosticOnly ? [] : VALIDATION.map(auditBattle)
const secondaryBattles = diagnosticOnly ? [] : SECONDARY.map(auditBattle)
const diagnosticSummary = summarize(diagnosticBattles)
const validationSummary = summarize(validationBattles)
const secondarySummary = summarize(secondaryBattles)
const h1DiagnosticGate = gate(diagnosticBattles, 'H1')
const h2DiagnosticGate = gate(diagnosticBattles, 'H2')
const h1ValidationGate = diagnosticOnly ? null : gate(validationBattles, 'H1')
const h2ValidationGate = diagnosticOnly ? null : gate(validationBattles, 'H2')
const h1Pass = diagnosticOnly ? null : h1DiagnosticGate.pass && h1ValidationGate.pass
const h2Pass = diagnosticOnly ? false : h2DiagnosticGate.pass && h2ValidationGate.pass
const result = {
  schemaVersion: 1,
  experiment: 'Falsifiable observability audit of Disorder event time, apply/overwrite predecessor, and tick phase',
  status: diagnosticOnly ? 'diagnostic-only' : 'ready',
  protocol: {
    twoStageFrozen: true,
    diagnosticCompletedBeforeValidation: true,
    rulesSha256: RULES_SHA256,
    rulesCanonicalJson: canonical(FROZEN_RULES),
    diagnosticOnlyResultsSha256: diagnosticOnly ? null : diagnosticResultsSha,
    validationContaminated: false,
    contaminationPolicy: 'Any semantic bug fix after opening validation marks validation contaminated and requires a new candidate; none was made.',
    scriptSha256: sha256(fs.readFileSync(SCRIPT_PATH)),
    deterministic: 'Node built-ins only; fixed sample order; canonical rule hash; no clock/random/directory discovery; UTF-8 JSON with two-space indent and LF.',
  },
  acquisition: {
    protocol: 'LOBO',
    actualErrorUsedForRanking: false,
    rankingFrozenBeforeActualDiagnostics: true,
    top2: [
      { rank: 1, id: '2026-11-24/Battle 11', score: 0.4690581028214747, maxElement: 'electric' },
      { rank: 2, id: '2026-11-23/Battle 9', score: 0.37662995330613386, maxElement: 'electric' },
    ],
  },
  partitions: {
    diagnostic: DIAGNOSTIC.map(x => x.id),
    validation: VALIDATION.map(x => x.id),
    secondary: SECONDARY.map(x => x.id),
  },
  holdout: FROZEN_RULES.holdout,
  categories: {
    observed: FROZEN_RULES.observed,
    derived_exact: FROZEN_RULES.derivedExact,
    inferred: FROZEN_RULES.inferredNotAccepted,
    simulator_only: FROZEN_RULES.simulatorOnlyWithoutDirectLink,
  },
  summaries: {
    diagnostic: diagnosticSummary,
    validation: validationSummary,
    secondary: secondarySummary,
  },
  hypotheses: {
    H1: {
      statement: 'Every valid Disorder row has a directly observed raw capture timestamp and a unique capture/sequence event key.',
      diagnostic: h1DiagnosticGate,
      validation: h1ValidationGate,
      status: diagnosticOnly ? 'PENDING_VALIDATION' : h1Pass ? 'PASS' : 'FAIL',
      limitation: 'time_s is derived_exact, not a directly read game timer; H1 does not establish tick phase.',
    },
    H2: {
      statement: 'At least 95% of valid Disorder rows have unambiguous direct predecessor AND tick-phase links, pooled and per battle.',
      diagnostic: h2DiagnosticGate,
      validation: h2ValidationGate,
      status: h2Pass ? 'PASS' : 'FAIL',
      limitation: 'Temporal, name, or pointer-reuse similarities are reported as inferred diagnostics and never increase H2 coverage.',
    },
  },
  eventLevelModelDataBasis: diagnosticOnly ? 'PENDING_VALIDATION' : h1Pass && h2Pass ? 'PASS' : 'FAIL',
  battles: {
    diagnostic: diagnosticBattles,
    validation: validationBattles,
    secondary: secondaryBattles,
  },
  decision: diagnosticOnly ? {
    next: 'Freeze this diagnostic JSON SHA, then run full validation with the identical rules hash.',
    stopGate: 'No full-run decision yet.',
  } : {
    supportsEventLevelDiscrepancyModel: h1Pass && h2Pass,
    nextExecutableExperiment: 'New logging candidate only: capture per-target anomaly apply/overwrite event ids, predecessor result_seq, and last/next tick event id or phase; inspect two new diagnostic captures, freeze a new link contract, then validate on new independent captures.',
    stopGate: 'If the new logger still cannot provide unique predecessor and tick-phase links at the frozen 95% gate, stop event-level discrepancy fitting from combat logs; retain aggregate/distributional or SBI models and do not use nearest-neighbour imputation or future holdout to rescue it.',
  },
}
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify({
  status: result.status,
  out: OUT,
  rulesSha256: RULES_SHA256,
  diagnostic: { H1: diagnosticSummary.H1, predecessor: diagnosticSummary.predecessor, tickPhase: diagnosticSummary.tickPhase },
  validation: diagnosticOnly ? null : { H1: validationSummary.H1, predecessor: validationSummary.predecessor, tickPhase: validationSummary.tickPhase },
  secondary: diagnosticOnly ? null : { H1: secondarySummary.H1, predecessor: secondarySummary.predecessor, tickPhase: secondarySummary.tickPhase },
  H1: result.hypotheses.H1.status,
  H2: result.hypotheses.H2.status,
  eventLevelModelDataBasis: result.eventLevelModelDataBasis,
}, null, 2))
