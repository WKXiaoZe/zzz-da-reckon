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

const COLLECTION_CONTRACT = {
  status: 'candidate',
  candidate: true,
  syntheticOnly: true,
  productionAvailable: false,
  gameSemanticsConfirmed: false,
  claimBoundary: 'Candidate collection schema only; no production logger or game-mechanics claim.',
  eventKey: ['capture_id', 'result_seq'],
  requiredFields: [
    { name: 'event_id', type: 'non-empty string', nullable: false, candidate: true, meaning: 'Candidate unique event identifier within capture.' },
    { name: 'capture_id', type: 'non-empty string', nullable: false, candidate: true, meaning: 'Candidate capture namespace.' },
    { name: 'result_seq', type: 'positive integer', nullable: false, candidate: true, meaning: 'Candidate deterministic stream sequence.' },
    { name: 'lineage_id', type: 'non-empty string', nullable: false, candidate: true, meaning: 'Candidate target/element/reset-generation identity; semantics are not game-confirmed.' },
    { name: 'element', type: 'non-empty string', nullable: false, candidate: true, meaning: 'Candidate recorded element label; no closed enum is imposed.' },
    { name: 'elapsed_ms', type: 'non-negative integer', nullable: false, candidate: true, meaning: 'Candidate event start timestamp.' },
    { name: 'predecessor_result_seq', type: 'positive integer or null', nullable: true, candidate: true, meaning: 'Direct predecessor sequence; null is mandatory for apply and after reset.' },
    { name: 'tick_event_id', type: 'non-empty string or null', nullable: true, candidate: true, meaning: 'Direct tick event identifier; alternative to tick_phase_ms.' },
    { name: 'tick_phase_ms', type: 'finite number >= 0 or null', nullable: true, candidate: true, meaning: 'Direct phase observation; alternative to tick_event_id.' },
    { name: 'end_reason', type: 'overwrite | natural_end | battle_right_censor | reset', nullable: false, candidate: true, meaning: 'Candidate interval termination/censor label.' },
    { name: 'event_kind', type: 'apply | overwrite', nullable: false, candidate: true, meaning: 'Candidate lifecycle operation.' },
    { name: 'end_elapsed_ms', type: 'non-negative integer >= elapsed_ms', nullable: false, candidate: true, meaning: 'Candidate observed interval end or battle censor time.' },
  ],
  optionalNonLinkFields: [
    { name: 'result_ptr', candidate: true, acceptedAsLink: false, reason: 'Diagnostic pooled address only; never a predecessor substitute.' },
  ],
  deterministicOrder: ['elapsed_ms ascending', 'result_seq ascending', 'event_id ascending'],
  intervalRules: [
    'Every required field must be present, including explicit nulls where allowed.',
    'capture_id/result_seq and event_id must be unique within a capture.',
    'apply requires predecessor_result_seq=null; overwrite requires a direct active predecessor with matching lineage and element.',
    'An overwrite starts exactly at the predecessor end_elapsed_ms; age is current elapsed_ms minus predecessor elapsed_ms.',
    'reset clears the active predecessor; a later overwrite cannot link across it.',
    'natural_end is observed completion; battle_right_censor is right-censored and must be the last record.',
    'Each record needs a direct tick_event_id or finite tick_phase_ms; result_ptr and nearest-neighbour timing are forbidden fallbacks.',
    'Any invalid record rejects the whole synthetic scenario; no partial recovery is promoted.',
  ],
  futureRealDataGate: {
    pooled: 0.95,
    perBattle: 0.95,
    requires: ['direct predecessor', 'direct tick phase or tick event id'],
    goldenCanChangeRealGate: false,
  },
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
const COLLECTION_CONTRACT_SHA256 = sha256(canonical(COLLECTION_CONTRACT))
const CONTRACT_END_REASONS = new Set(['overwrite', 'natural_end', 'battle_right_censor', 'reset'])
function collectionEvent(overrides = {}) {
  return {
    event_id: 'event-1', capture_id: 'capture-synthetic', result_seq: 1,
    lineage_id: 'lineage-a', element: 'electric', elapsed_ms: 1000,
    predecessor_result_seq: null, tick_event_id: 'tick-1', tick_phase_ms: 250,
    end_reason: 'natural_end', event_kind: 'apply', end_elapsed_ms: 2000,
    ...overrides,
  }
}
function validateCollectionScenario(records) {
  const errors = []
  const error = (code, event_id = null) => errors.push({ code, event_id })
  if (!Array.isArray(records) || records.length === 0) {
    error('EMPTY_SCENARIO')
    return { accepted: false, errors, derived: null }
  }
  const required = COLLECTION_CONTRACT.requiredFields.map(x => x.name)
  for (const event of records) {
    for (const field of required) if (!Object.hasOwn(event, field)) error('MISSING_REQUIRED_FIELD', event.event_id ?? null)
    for (const field of ['event_id', 'capture_id', 'lineage_id', 'element']) {
      if (typeof event[field] !== 'string' || event[field].length === 0) error('INVALID_' + field.toUpperCase(), event.event_id ?? null)
    }
    if (!Number.isInteger(event.result_seq) || event.result_seq <= 0) error('INVALID_RESULT_SEQ', event.event_id ?? null)
    if (!Number.isInteger(event.elapsed_ms) || event.elapsed_ms < 0) error('INVALID_ELAPSED_MS', event.event_id ?? null)
    if (!Number.isInteger(event.end_elapsed_ms) || event.end_elapsed_ms < 0) error('INVALID_END_ELAPSED_MS', event.event_id ?? null)
    if (Number.isFinite(event.elapsed_ms) && Number.isFinite(event.end_elapsed_ms) && event.end_elapsed_ms < event.elapsed_ms) error('INVALID_INTERVAL', event.event_id ?? null)
    if (!['apply', 'overwrite'].includes(event.event_kind)) error('INVALID_EVENT_KIND', event.event_id ?? null)
    if (!CONTRACT_END_REASONS.has(event.end_reason)) error('INVALID_END_REASON', event.event_id ?? null)
    if (event.predecessor_result_seq !== null && (!Number.isInteger(event.predecessor_result_seq) || event.predecessor_result_seq <= 0)) error('INVALID_PREDECESSOR_SEQ', event.event_id ?? null)
    if (event.tick_event_id !== null && (typeof event.tick_event_id !== 'string' || event.tick_event_id.length === 0)) error('INVALID_TICK_EVENT_ID', event.event_id ?? null)
    if (event.tick_phase_ms !== null && (!Number.isFinite(event.tick_phase_ms) || event.tick_phase_ms < 0)) error('INVALID_TICK_PHASE', event.event_id ?? null)
  }
  const ordered = records.slice().sort((a, b) =>
    (Number(a.elapsed_ms) - Number(b.elapsed_ms)) ||
    (Number(a.result_seq) - Number(b.result_seq)) ||
    String(a.event_id).localeCompare(String(b.event_id)))
  const eventKeys = new Set()
  const eventIds = new Set()
  const byCaptureSeq = new Map()
  for (const event of ordered) {
    const key = String(event.capture_id) + '/' + String(event.result_seq)
    if (eventKeys.has(key)) error('DUPLICATE_EVENT_KEY', event.event_id ?? null)
    eventKeys.add(key)
    const eventIdKey = String(event.capture_id) + '/' + String(event.event_id)
    if (eventIds.has(eventIdKey)) error('DUPLICATE_EVENT_ID', event.event_id ?? null)
    eventIds.add(eventIdKey)
    if (!byCaptureSeq.has(key)) byCaptureSeq.set(key, event)
  }
  const active = new Map()
  const agesMs = []
  const durationsMs = []
  const censoredMs = []
  const resetLineages = []
  const tickSources = []
  for (let index = 0; index < ordered.length; index++) {
    const event = ordered[index]
    const lineageKey = String(event.lineage_id) + '/' + String(event.element)
    let predecessor = null
    if (event.predecessor_result_seq !== null && event.predecessor_result_seq !== undefined) {
      predecessor = byCaptureSeq.get(String(event.capture_id) + '/' + String(event.predecessor_result_seq)) ?? null
    }
    if (event.event_kind === 'apply' && event.predecessor_result_seq !== null) error('APPLY_HAS_PREDECESSOR', event.event_id)
    if (event.event_kind === 'overwrite') {
      if (event.predecessor_result_seq === null || event.predecessor_result_seq === undefined) {
        error('MISSING_PREDECESSOR', event.event_id)
      } else if (!predecessor) {
        error('UNKNOWN_PREDECESSOR', event.event_id)
      } else if (predecessor.lineage_id !== event.lineage_id || predecessor.element !== event.element) {
        error('PREDECESSOR_LINEAGE_MISMATCH', event.event_id)
      } else if (active.get(lineageKey) !== predecessor) {
        error(predecessor.end_reason === 'reset' ? 'CROSS_RESET_LINK' : 'STALE_PREDECESSOR', event.event_id)
      } else if (predecessor.end_elapsed_ms !== event.elapsed_ms) {
        error('OVERWRITE_START_MISMATCH', event.event_id)
      }
      if (predecessor && Number.isFinite(event.elapsed_ms) && Number.isFinite(predecessor.elapsed_ms)) agesMs.push(event.elapsed_ms - predecessor.elapsed_ms)
    }
    if (event.tick_event_id !== null && event.tick_event_id !== undefined) tickSources.push('event')
    else if (event.tick_phase_ms !== null && event.tick_phase_ms !== undefined) tickSources.push('phase')
    else error('MISSING_TICK_LINK', event.event_id)
    if (event.end_reason === 'battle_right_censor') {
      if (index !== ordered.length - 1) error('CENSOR_NOT_LAST', event.event_id)
      if (Number.isFinite(event.end_elapsed_ms) && Number.isFinite(event.elapsed_ms)) censoredMs.push(event.end_elapsed_ms - event.elapsed_ms)
    }
    if (event.end_reason === 'reset') resetLineages.push(event.lineage_id)
    if (Number.isFinite(event.end_elapsed_ms) && Number.isFinite(event.elapsed_ms)) durationsMs.push(event.end_elapsed_ms - event.elapsed_ms)
    active.set(lineageKey, event)
    if (['reset', 'natural_end', 'battle_right_censor'].includes(event.end_reason)) active.delete(lineageKey)
  }
  if (errors.length) return { accepted: false, errors, derived: null }
  return {
    accepted: true, errors: [],
    derived: {
      orderedEventIds: ordered.map(x => x.event_id), agesMs, durationsMs, censoredMs, resetLineages, tickSources,
      failClosed: true, inferredLinksUsed: 0,
    },
  }
}
const VALID_COLLECTION_SCENARIOS = [
  { id: 'overwrite_age', records: [
    collectionEvent({ event_id: 'apply-1', result_seq: 1, end_elapsed_ms: 2500, end_reason: 'overwrite' }),
    collectionEvent({ event_id: 'overwrite-2', result_seq: 2, event_kind: 'overwrite', elapsed_ms: 2500, end_elapsed_ms: 4000, predecessor_result_seq: 1, tick_event_id: 'tick-2', tick_phase_ms: 500 }),
  ], expect: { agesMs: [1500], durationsMs: [1500, 1500], orderedEventIds: ['apply-1', 'overwrite-2'] } },
  { id: 'natural_end', records: [collectionEvent({ end_elapsed_ms: 4000 })], expect: { agesMs: [], durationsMs: [3000] } },
  { id: 'battle_right_censor', records: [collectionEvent({ end_elapsed_ms: 5000, end_reason: 'battle_right_censor' })], expect: { censoredMs: [4000] } },
  { id: 'reset_generation', records: [
    collectionEvent({ event_id: 'old-apply', result_seq: 1, lineage_id: 'lineage-old', end_elapsed_ms: 2000, end_reason: 'reset' }),
    collectionEvent({ event_id: 'new-apply', result_seq: 2, lineage_id: 'lineage-new', elapsed_ms: 2000, end_elapsed_ms: 3500 }),
  ], expect: { resetLineages: ['lineage-old'], agesMs: [], orderedEventIds: ['old-apply', 'new-apply'] } },
  { id: 'same_tick_order', records: [
    collectionEvent({ event_id: 'same-2', result_seq: 2, lineage_id: 'lineage-b', end_elapsed_ms: 3000 }),
    collectionEvent({ event_id: 'same-1', result_seq: 1, lineage_id: 'lineage-a', end_elapsed_ms: 2500 }),
  ], expect: { orderedEventIds: ['same-1', 'same-2'] } },
  { id: 'tick_phase_only', records: [collectionEvent({ tick_event_id: null, tick_phase_ms: 375 })], expect: { tickSources: ['phase'] } },
  { id: 'tick_event_only', records: [collectionEvent({ tick_phase_ms: null })], expect: { tickSources: ['event'] } },
]
const INVALID_COLLECTION_SCENARIOS = [
  { id: 'missing_predecessor', expected: 'MISSING_PREDECESSOR', records: [collectionEvent({ event_kind: 'overwrite' })] },
  { id: 'cross_reset_link', expected: 'CROSS_RESET_LINK', records: [
    collectionEvent({ event_id: 'old-apply', result_seq: 1, end_elapsed_ms: 2000, end_reason: 'reset' }),
    collectionEvent({ event_id: 'bad-overwrite', result_seq: 2, event_kind: 'overwrite', predecessor_result_seq: 1, elapsed_ms: 2000, end_elapsed_ms: 3500 }),
  ] },
  { id: 'duplicate_event_key', expected: 'DUPLICATE_EVENT_KEY', records: [
    collectionEvent({ event_id: 'key-1', result_seq: 1 }),
    collectionEvent({ event_id: 'key-2', result_seq: 1, lineage_id: 'lineage-b' }),
  ] },
  { id: 'pointer_or_nearest_fallback', expected: 'MISSING_PREDECESSOR', records: [collectionEvent({ event_kind: 'overwrite', result_ptr: '0xpooled', nearest_event_id: 'not-a-link' })] },
  { id: 'missing_tick_link', expected: 'MISSING_TICK_LINK', records: [collectionEvent({ tick_event_id: null, tick_phase_ms: null })] },
  { id: 'duplicate_event_id', expected: 'DUPLICATE_EVENT_ID', records: [
    collectionEvent({ event_id: 'duplicate-id', result_seq: 1 }),
    collectionEvent({ event_id: 'duplicate-id', result_seq: 2, lineage_id: 'lineage-b' }),
  ] },
  { id: 'overwrite_start_mismatch', expected: 'OVERWRITE_START_MISMATCH', records: [
    collectionEvent({ event_id: 'apply-1', result_seq: 1, end_elapsed_ms: 2000, end_reason: 'overwrite' }),
    collectionEvent({ event_id: 'overwrite-2', result_seq: 2, event_kind: 'overwrite', predecessor_result_seq: 1, elapsed_ms: 2500, end_elapsed_ms: 4000 }),
  ] },
  { id: 'censor_not_last', expected: 'CENSOR_NOT_LAST', records: [
    collectionEvent({ event_id: 'censored', result_seq: 1, end_elapsed_ms: 2000, end_reason: 'battle_right_censor' }),
    collectionEvent({ event_id: 'later', result_seq: 2, lineage_id: 'lineage-b', elapsed_ms: 3000, end_elapsed_ms: 4000 }),
  ] },
  { id: 'invalid_interval', expected: 'INVALID_INTERVAL', records: [collectionEvent({ elapsed_ms: 1000, end_elapsed_ms: 500 })] },
]
function runCollectionGolden(realH2Pass) {
  const checks = []
  const check = (id, pass) => checks.push({ id, pass: pass === true })
  const valid = VALID_COLLECTION_SCENARIOS.map(scenario => {
    const result = validateCollectionScenario(scenario.records)
    check('valid/' + scenario.id + '/accepted', result.accepted)
    for (const [key, expected] of Object.entries(scenario.expect)) {
      check('valid/' + scenario.id + '/' + key, canonical(result.derived?.[key]) === canonical(expected))
    }
    return { id: scenario.id, accepted: result.accepted, errors: result.errors, derived: result.derived }
  })
  const rejected = INVALID_COLLECTION_SCENARIOS.map(scenario => {
    const result = validateCollectionScenario(scenario.records)
    check('negative/' + scenario.id + '/rejected', !result.accepted)
    check('negative/' + scenario.id + '/expected_error', result.errors.some(x => x.code === scenario.expected))
    check('negative/' + scenario.id + '/fail_closed', result.derived === null)
    return { id: scenario.id, accepted: result.accepted, expected: scenario.expected, errors: result.errors, derived: result.derived }
  })
  check('contract/independent_hash', COLLECTION_CONTRACT_SHA256 !== RULES_SHA256)
  check('contract/golden_cannot_change_real_gate', COLLECTION_CONTRACT.futureRealDataGate.goldenCanChangeRealGate === false)
  check('real_data/H2_remains_FAIL', realH2Pass === false)
  const passedAssertions = checks.filter(x => x.pass).length
  return {
    status: passedAssertions === checks.length ? 'PASS' : 'FAIL',
    syntheticOnly: true, contractSha256: COLLECTION_CONTRACT_SHA256,
    validScenarios: valid.length, rejectedScenarios: rejected.length,
    assertions: checks.length, passedAssertions, failedAssertions: checks.length - passedAssertions,
    valid, rejected, checks,
    realDataClaim: 'No real logger field or game semantic is validated; existing H2 remains FAIL.',
  }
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
const collectionGolden = runCollectionGolden(h2Pass)
const result = {
  schemaVersion: 1,
  experiment: 'Falsifiable observability audit of Disorder event time, apply/overwrite predecessor, and tick phase',
  status: collectionGolden.status !== 'PASS' ? 'blocked' : diagnosticOnly ? 'diagnostic-only' : 'ready',
  protocol: {
    twoStageFrozen: true,
    diagnosticCompletedBeforeValidation: true,
    rulesSha256: RULES_SHA256,
    rulesCanonicalJson: canonical(FROZEN_RULES),
    collectionContractSha256: COLLECTION_CONTRACT_SHA256,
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
  collectionContract: COLLECTION_CONTRACT,
  collectionContractGolden: collectionGolden,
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
    collectionContractGolden: collectionGolden.status,
    goldenChangesRealDataGate: false,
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
  collectionContractGolden: collectionGolden.status,
  collectionGoldenAssertions: collectionGolden.passedAssertions + '/' + collectionGolden.assertions,
}, null, 2))
if (collectionGolden.status !== 'PASS') process.exitCode = 1
