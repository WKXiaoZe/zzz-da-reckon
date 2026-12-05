import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  CAPTURE_SCHEMA,
  MANIFEST_SCHEMA,
  extractExpectedEvents,
  validateCapture,
  validateManifest,
  scanExisting,
} from './observability_capture.mjs'

const SCRIPT = path.resolve('scripts/experiments/disorder/observability_capture.mjs')
const SOURCE_SHA256 = 'a'.repeat(64)

function combatLog(count) {
  const columns = [
    'capture_id', 'result_seq', 'skill_id', 'client_name', 'ability',
    'damage', 'disorder_ratio', 'element', 'scaling_value', 'base_damage',
  ]
  const rows = []
  for (let index = 0; index < count; index += 1) {
    rows.push(['capture', 1000 + index, 'anomaly', 'Anomaly proc', 'Anomaly proc', 1, null, 'electric', 1000, 100])
    rows.push(['capture', 2000 + index, 'disorder', 'Disorder', 'Disorder', 1, 1, 'electric', 1000, 8250])
  }
  return { gameVersion: 'test-game', hits: { columns, values: {}, rows }, buffSpans: { columns: ['last_tick_s'], values: {}, rows: [] } }
}

function capture(id, count, observed = count) {
  const events = []
  for (let index = 0; index < count; index += 1) {
    const present = index < observed
    events.push({
      capture_id: 'capture',
      result_seq: 2000 + index,
      predecessor_result_seq: present ? 1000 + index : null,
      last_tick_event_id: present ? 'tick-' + index : null,
      next_tick_event_id: null,
      tick_phase_ms: null,
      id_uniqueness_scope: 'capture',
    })
  }
  return {
    schema: CAPTURE_SCHEMA,
    battle: id,
    gameVersion: 'test-game',
    captureMode: 'runtime-direct',
    loggerBuild: 'test-logger',
    sourceSha256: SOURCE_SHA256,
    events,
  }
}

function fixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'disorder-capture-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const counts = options.counts ?? [20, 20]
  const observed = options.observed ?? counts
  const samples = counts.map((count, index) => {
    const id = 'battle-' + index
    const combat = combatLog(count)
    const rows = capture(id, count, observed[index]).events.slice(0, options.captureRows?.[index] ?? count)
    const cap = { ...capture(id, count, observed[index]), events: rows }
    fs.writeFileSync(path.join(dir, 'combat-' + index + '.json'), JSON.stringify(combat))
    fs.writeFileSync(path.join(dir, 'capture-' + index + '.json'), JSON.stringify(cap))
    const replay = Buffer.from('{"replay":"fixed-' + index + '"}\n')
    fs.writeFileSync(path.join(dir, 'replay-' + index + '.json'), replay)
    return { id, combatLog: 'combat-' + index + '.json', capture: 'capture-' + index + '.json', replay: 'replay-' + index + '.json', replayBytes: replay }
  })
  const manifest = {
    schema: MANIFEST_SCHEMA,
    evidenceClass: options.evidenceClass ?? 'independent-real',
    holdoutConsumed: options.holdoutConsumed ?? false,
    selectionFrozenBeforeCapture: options.selectionFrozenBeforeCapture ?? true,
    samples: samples.map(({ replayBytes, ...sample }) => sample),
  }
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n')
  fs.writeFileSync(path.join(dir, 'manifest.json'), manifestBytes)
  return { dir, manifest, manifestBytes, manifestPath: path.join(dir, 'manifest.json'), samples }
}

function validate(fixture) {
  return validateManifest(fixture.manifest, fixture.manifestBytes, fixture.manifestPath)
}

test('two real battles pass at the exact pooled and per-battle 95 percent boundary', t => {
  const f = fixture(t, { observed: [19, 19] })
  const result = validate(f)
  assert.equal(result.status, 'PASS')
  assert.equal(result.eventLevelFitAuthorized, true)
  assert.equal(result.newIndependentRealBattles, 2)
  assert.equal(result.pooled.predecessor.observed, 38)
  assert.equal(result.pooled.total, 40)
  assert.equal(result.pooled.predecessor.coverage, 0.95)
  assert.equal(result.pooled.tick.pass, true)
  assert.equal(result.pooled.joint.pass, true)
  assert.ok(result.battles.every(battle => battle.pass && battle.predecessor.coverage === 0.95))
  assert.ok(result.battles.every(battle => battle.inputs.replay.bitwiseUnchanged))
})

test('18/20 fails even when the other battle is fully observed', t => {
  const f = fixture(t, { observed: [18, 20] })
  const result = validate(f)
  assert.equal(result.status, 'FAIL')
  assert.equal(result.eventLevelFitAuthorized, false)
  assert.equal(result.battles[0].pass, false)
  assert.equal(result.battles[0].predecessor.coverage, 0.9)
  assert.equal(result.pooled.predecessor.coverage, 0.95)
  assert.equal(result.pooled.pass, false, 'pooled coverage cannot rescue a failed battle')
  assert.match(result.fallback, /aggregate\/distribution\/SBI/)
})

test('missing capture rows reduce coverage instead of disappearing from the denominator', t => {
  const f = fixture(t, { observed: [20, 20], captureRows: [18, 20] })
  const result = validate(f)
  assert.equal(result.battles[0].missingRows, 2)
  assert.equal(result.battles[0].predecessor.observed, 18)
  assert.equal(result.battles[0].predecessor.missing, 2)
  assert.equal(result.status, 'FAIL')
})

test('synthetic, holdout-consuming, or unfrozen evidence cannot authorize fitting', t => {
  for (const options of [
    { evidenceClass: 'synthetic' },
    { holdoutConsumed: true },
    { selectionFrozenBeforeCapture: false },
  ]) {
    const f = fixture(t, { counts: [7, 7], ...options })
    const result = validate(f)
    assert.equal(result.status, 'FAIL')
    assert.equal(result.coverageStatus, 'PASS')
    assert.equal(result.eventLevelFitAuthorized, false)
    assert.equal(result.newIndependentRealBattles, 0)
    assert.match(result.fallback, /collect two eligible independent real battles/)
  }
})

test('real coverage without two replay byte checks cannot authorize fitting', t => {
  const f = fixture(t, { observed: [19, 19] })
  delete f.manifest.samples[0].replay
  f.manifestBytes = Buffer.from(JSON.stringify(f.manifest))
  const result = validate(f)
  assert.equal(result.coverageStatus, 'PASS')
  assert.equal(result.replayVerified, false)
  assert.equal(result.status, 'FAIL')
  assert.equal(result.eventLevelFitAuthorized, false)
  assert.match(result.fallback, /replay-verification/)
})

test('zero valid Disorder rows fail closed', t => {
  const f = fixture(t, { counts: [0, 7], observed: [0, 7] })
  const result = validate(f)
  assert.equal(result.battles[0].total, 0)
  assert.equal(result.battles[0].predecessor.coverage, null)
  assert.equal(result.battles[0].pass, false)
  assert.equal(result.eventLevelFitAuthorized, false)
})

test('invalid direct references and schemas are rejected', t => {
  const mutations = [
    ['schema', row => { delete row.tick_phase_ms }],
    ['duplicate', (row, cap) => { cap.events.push(structuredClone(row)) }],
    ['dangling-predecessor', row => { row.predecessor_result_seq = 999999 }],
    ['self-link', row => { row.predecessor_result_seq = row.result_seq }],
    ['id-scope', row => { row.id_uniqueness_scope = 'process' }],
    ['not-direct', (row, cap) => { cap.captureMode = 'derived-nearest' }],
    ['extra-event', (row, cap) => { cap.events.push({ ...structuredClone(row), result_seq: 777777 }) }],
    ['dangling-predecessor', row => { row.predecessor_result_seq = 2001 }],
    ['schema', row => { row.last_tick_event_id = '' }],
    ['schema', row => { row.tick_phase_ms = -1 }],
    ['schema', row => { row.tick_phase_ms = '125' }],
    ['provenance', (row, cap) => { cap.sourceSha256 = 'not-a-sha' }],
  ]
  for (const [code, mutate] of mutations) {
    const f = fixture(t, { counts: [7, 7] })
    const cap = JSON.parse(fs.readFileSync(path.join(f.dir, 'capture-0.json'), 'utf8'))
    const combat = JSON.parse(fs.readFileSync(path.join(f.dir, 'combat-0.json'), 'utf8'))
    mutate(cap.events[0], cap)
    assert.throws(
      () => validateCapture(cap, extractExpectedEvents(combat), { id: 'battle-0', gameVersion: 'test-game' }),
      error => error.code === code,
      code,
    )
  }
})

test('tick can be established by either direct event id or direct phase, not by an empty row', t => {
  const f = fixture(t, { counts: [7, 7] })
  const cap = JSON.parse(fs.readFileSync(path.join(f.dir, 'capture-0.json'), 'utf8'))
  const combat = JSON.parse(fs.readFileSync(path.join(f.dir, 'combat-0.json'), 'utf8'))
  cap.events[0].last_tick_event_id = null
  cap.events[0].tick_phase_ms = 125.5
  cap.events[1].last_tick_event_id = null
  const result = validateCapture(cap, extractExpectedEvents(combat), { id: 'battle-0', gameVersion: 'test-game' })
  assert.equal(result.tick.observed, 6)
  assert.equal(result.joint.observed, 6)
  assert.equal(result.pass, false)
})

test('CLI returns 0 for eligible PASS, 1 for coverage FAIL, and 2 for invalid input', t => {
  const passing = fixture(t, { observed: [19, 19] })
  const passRun = spawnSync(process.execPath, [SCRIPT, 'validate', '--manifest', path.join(passing.dir, 'manifest.json'), '--output', path.join(passing.dir, 'result.json')], { encoding: 'utf8' })
  assert.equal(passRun.status, 0, passRun.stderr)
  assert.equal(JSON.parse(fs.readFileSync(path.join(passing.dir, 'result.json'), 'utf8')).eventLevelFitAuthorized, true)

  const failing = fixture(t, { observed: [18, 20] })
  const failRun = spawnSync(process.execPath, [SCRIPT, 'validate', '--manifest', path.join(failing.dir, 'manifest.json'), '--output', path.join(failing.dir, 'result.json')], { encoding: 'utf8' })
  assert.equal(failRun.status, 1, failRun.stderr)
  assert.equal(JSON.parse(fs.readFileSync(path.join(failing.dir, 'result.json'), 'utf8')).status, 'FAIL')

  const invalid = fixture(t)
  const capPath = path.join(invalid.dir, 'capture-0.json')
  const cap = JSON.parse(fs.readFileSync(capPath, 'utf8'))
  delete cap.events[0].predecessor_result_seq
  fs.writeFileSync(capPath, JSON.stringify(cap))
  const invalidRun = spawnSync(process.execPath, [SCRIPT, 'validate', '--manifest', path.join(invalid.dir, 'manifest.json'), '--output', path.join(invalid.dir, 'result.json')], { encoding: 'utf8' })
  assert.equal(invalidRun.status, 2)
  assert.equal(JSON.parse(fs.readFileSync(path.join(invalid.dir, 'result.json'), 'utf8')).eventLevelFitAuthorized, false)

  const synthetic = fixture(t, { evidenceClass: 'synthetic', observed: [19, 19] })
  const syntheticRun = spawnSync(process.execPath, [SCRIPT, 'validate', '--manifest', path.join(synthetic.dir, 'manifest.json'), '--output', path.join(synthetic.dir, 'result.json')], { encoding: 'utf8' })
  assert.equal(syntheticRun.status, 1, syntheticRun.stderr)
  const syntheticResult = JSON.parse(fs.readFileSync(path.join(synthetic.dir, 'result.json'), 'utf8'))
  assert.equal(syntheticResult.coverageStatus, 'PASS')
  assert.equal(syntheticResult.status, 'FAIL')
})

test('existing raw scan reports declared direct columns without deriving links', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'disorder-raw-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = path.join(root, 'battle-a')
  fs.mkdirSync(path.join(dir, 'recalc-pack'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'combat-log.json'), JSON.stringify({ hits: { columns: ['result_seq'] }, buffSpans: { columns: ['last_tick_s'] } }))
  for (const name of ['state.tsv', 'events.tsv', 'hits.tsv', 'damage-result-a.tsv']) fs.writeFileSync(path.join(dir, name), 'elapsed_ms\torder\n')
  fs.writeFileSync(path.join(dir, 'damage-result-a.tsv'), '# schema=test\nseq\torder\n')
  fs.writeFileSync(path.join(dir, 'per-hit-log.csv'), 'capture_id,seq,result_ptr\n')
  fs.writeFileSync(path.join(dir, 'combat-log-countdown-per-hit.json'), '{"join_key":"row order","hits":0}')
  fs.writeFileSync(path.join(dir, 'combat-log-clock.json'), '{"clock":"countdown-estimated"}')
  fs.writeFileSync(path.join(dir, 'recalc-pack/meta.json'), JSON.stringify({ known_gaps: ['异常实例 ID 不可得'] }))
  fs.writeFileSync(path.join(dir, 'recalc-pack/hits.json'), '{"columns":["seq","order"],"values":{},"rows":[]}')
  fs.writeFileSync(path.join(dir, 'recalc-pack/events.json'), '{"columns":["order","name"],"values":{},"rows":[]}')
  const audit = {
    schemaVersion: 1,
    partitions: { diagnostic: ['battle-a'], validation: [], secondary: [] },
    battles: { diagnostic: [{ id: 'battle-a' }], validation: [], secondary: [] },
    eventLevelModelDataBasis: 'FAIL',
  }
  const bytes = Buffer.from(JSON.stringify(audit))
  const result = scanExisting(audit, bytes, root)
  assert.equal(result.status, 'NO_DECLARED_DIRECT_FIELDS')
  assert.equal(result.summary.battles, 1)
  assert.equal(result.summary.filesScanned, 11)
  assert.equal(result.summary.directCandidateColumns, 0)
  assert.equal(result.battles[0].files.find(file => file.path === 'damage-result-a.tsv').columns, 2)
  assert.equal(result.summary.derivationImplemented, false)
  assert.equal(result.newIndependentRealBattles, 0)
  assert.equal(result.legacyH2, 'FAIL')
  assert.deepEqual(result.battles[0].files.find(file => file.path === 'recalc-pack/meta.json').knownGaps, ['异常实例 ID 不可得'])
})
