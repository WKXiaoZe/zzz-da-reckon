#!/usr/bin/env node
// @zc-candidate disorder-observability-capture
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const CAPTURE_SCHEMA = 'disorder-observability/1'
export const MANIFEST_SCHEMA = 'disorder-observability-manifest/1'
export const RESULT_SCHEMA = 'disorder-observability-results/1'
export const COVERAGE_THRESHOLD_PERCENT = 95

const SCRIPT_PATH = fileURLToPath(import.meta.url)
const TICK = Object.freeze({
  ice: 7.5,
  electric: 125,
  ether: 62.5,
  physical: 7.5,
  fire: 50,
})
const EVENT_FIELDS = Object.freeze([
  'capture_id',
  'result_seq',
  'predecessor_result_seq',
  'last_tick_event_id',
  'next_tick_event_id',
  'tick_phase_ms',
  'id_uniqueness_scope',
])
const CAPTURE_FIELDS = Object.freeze([
  'schema',
  'battle',
  'gameVersion',
  'captureMode',
  'loggerBuild',
  'sourceSha256',
  'events',
])
const DIRECT_PATTERNS = Object.freeze({
  predecessor: [
    /^predecessor_result_(seq|ptr)$/,
    /^predecessor_(event|instance)_id$/,
    /^victim_(result_seq|result_ptr|event_id|instance_id)$/,
  ],
  tick: [
    /^(last|next)_tick_(event_id|result_seq|result_ptr)$/,
    /^tick_(event_id|phase_s|phase_ms|phase_ticks)$/,
  ],
})

export class CaptureError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'CaptureError'
    this.code = code
  }
}

function fail(code, message) {
  throw new CaptureError(code, message)
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function present(value) {
  return value !== null && value !== undefined && value !== ''
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function readBytes(file) {
  return fs.readFileSync(file)
}

function decodeRows(table) {
  const values = table?.values ?? {}
  return (table?.rows ?? []).map(row => Object.fromEntries(
    (table?.columns ?? []).map((name, index) => [
      name,
      row[index] === null || !values[name] ? row[index] : values[name][row[index]],
    ]),
  ))
}

function eventKey(captureId, resultSeq) {
  return String(captureId) + '\u0000' + String(resultSeq)
}

function assertExactFields(value, fields, label) {
  if (!isObject(value)) fail('schema', label + ' must be an object')
  const expected = [...fields].sort()
  const actual = Object.keys(value).sort()
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail('schema', label + ' fields mismatch: expected ' + expected.join(',') + '; got ' + actual.join(','))
  }
}

function optionalNullableId(value, label) {
  if (value === null) return
  if (typeof value !== 'string' || value.length === 0) {
    fail('schema', label + ' must be null or a non-empty opaque id')
  }
}

function optionalResultSeq(value, label) {
  if (value === null) return
  if (!Number.isSafeInteger(value) || value < 0) {
    fail('schema', label + ' must be null or a non-negative safe integer')
  }
}

export function extractExpectedEvents(combatLog) {
  const hits = decodeRows(combatLog?.hits)
  const events = new Map()
  const anomalyReferenceCounts = new Map()
  for (const hit of hits) {
    if (present(hit.capture_id) && present(hit.result_seq) && Number.isSafeInteger(Number(hit.result_seq)) && hit.skill_id === 'anomaly') {
      const key = eventKey(hit.capture_id, hit.result_seq)
      anomalyReferenceCounts.set(key, (anomalyReferenceCounts.get(key) ?? 0) + 1)
    }
    if (!(Number(hit.damage) > 0 && Number(hit.disorder_ratio) === 1)) continue
    const element = String(hit.element ?? '').toLowerCase()
    const scaling = Number(hit.scaling_value)
    const base = Number(hit.base_damage)
    if (!TICK[element] || !(scaling > 0) || !(base > 0)) continue
    const exactTicks = (100 * base / scaling - 450) / TICK[element]
    const actualTicks = Math.round(exactTicks)
    if (actualTicks < 0 || Math.abs(exactTicks - actualTicks) > 0.002) continue
    if (!present(hit.capture_id) || !present(hit.result_seq) || !Number.isSafeInteger(Number(hit.result_seq)) || Number(hit.result_seq) < 0) {
      fail('raw-key', 'valid Disorder row lacks a usable capture_id/result_seq')
    }
    const key = eventKey(hit.capture_id, hit.result_seq)
    if (events.has(key)) fail('raw-key', 'duplicate valid Disorder event key ' + key)
    events.set(key, {
      capture_id: String(hit.capture_id),
      result_seq: Number(hit.result_seq),
    })
  }
  return { events, anomalyReferenceCounts }
}

function emptyCoverage() {
  return { observed: 0, missing: 0, coverage: null, pass: false }
}

function finalizeCoverage(coverage, total) {
  coverage.missing = total - coverage.observed
  coverage.coverage = total ? coverage.observed / total : null
  coverage.pass = total > 0 && coverage.observed * 100 >= total * COVERAGE_THRESHOLD_PERCENT
}

export function validateCapture(capture, expected, identity) {
  assertExactFields(capture, CAPTURE_FIELDS, 'capture')
  if (capture.schema !== CAPTURE_SCHEMA) fail('schema', 'unsupported capture schema')
  if (capture.captureMode !== 'runtime-direct') fail('not-direct', 'captureMode must be runtime-direct')
  if (capture.battle !== identity.id) fail('battle', 'capture battle does not match manifest sample')
  if (capture.gameVersion !== identity.gameVersion) fail('version', 'capture gameVersion does not match combat-log')
  if (typeof capture.loggerBuild !== 'string' || !capture.loggerBuild) fail('provenance', 'loggerBuild is required')
  if (typeof capture.sourceSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(capture.sourceSha256)) {
    fail('provenance', 'sourceSha256 must be a lowercase SHA-256')
  }
  if (!Array.isArray(capture.events)) fail('schema', 'events must be an array')

  const rowsByKey = new Map()
  for (const [index, row] of capture.events.entries()) {
    const label = 'events[' + index + ']'
    assertExactFields(row, EVENT_FIELDS, label)
    if (!present(row.capture_id)) fail('schema', label + '.capture_id is required')
    if (!Number.isSafeInteger(row.result_seq) || row.result_seq < 0) {
      fail('schema', label + '.result_seq must be a non-negative safe integer')
    }
    if (row.id_uniqueness_scope !== 'capture') {
      fail('id-scope', label + '.id_uniqueness_scope must be capture')
    }
    optionalResultSeq(row.predecessor_result_seq, label + '.predecessor_result_seq')
    optionalNullableId(row.last_tick_event_id, label + '.last_tick_event_id')
    optionalNullableId(row.next_tick_event_id, label + '.next_tick_event_id')
    if (row.tick_phase_ms !== null && (typeof row.tick_phase_ms !== 'number' || !Number.isFinite(row.tick_phase_ms) || row.tick_phase_ms < 0)) {
      fail('schema', label + '.tick_phase_ms must be null or a finite non-negative number')
    }
    const key = eventKey(row.capture_id, row.result_seq)
    if (rowsByKey.has(key)) fail('duplicate', 'duplicate capture event key ' + key)
    if (!expected.events.has(key)) fail('extra-event', 'capture event is not an expected valid Disorder row: ' + key)
    if (row.predecessor_result_seq !== null) {
      if (Number(row.predecessor_result_seq) === row.result_seq) fail('self-link', 'predecessor self-link at ' + key)
      const predecessorKey = eventKey(row.capture_id, row.predecessor_result_seq)
      if (expected.anomalyReferenceCounts.get(predecessorKey) !== 1) {
        fail('dangling-predecessor', 'predecessor must resolve to exactly one same-capture skill_id=anomaly row at ' + key)
      }
    }
    rowsByKey.set(key, row)
  }

  const predecessor = emptyCoverage()
  const tick = emptyCoverage()
  const joint = emptyCoverage()
  let missingRows = 0
  for (const key of expected.events.keys()) {
    const row = rowsByKey.get(key)
    if (!row) {
      missingRows += 1
      continue
    }
    const hasPredecessor = row.predecessor_result_seq !== null
    const hasTick = row.last_tick_event_id !== null || row.next_tick_event_id !== null || row.tick_phase_ms !== null
    if (hasPredecessor) predecessor.observed += 1
    if (hasTick) tick.observed += 1
    if (hasPredecessor && hasTick) joint.observed += 1
  }
  const total = expected.events.size
  for (const coverage of [predecessor, tick, joint]) finalizeCoverage(coverage, total)
  return {
    id: identity.id,
    total,
    captureRows: rowsByKey.size,
    missingRows,
    predecessor,
    tick,
    joint,
    pass: total > 0 && predecessor.pass && tick.pass && joint.pass,
  }
}

function pooledCoverage(battles) {
  const total = battles.reduce((sum, battle) => sum + battle.total, 0)
  const result = { total, predecessor: emptyCoverage(), tick: emptyCoverage(), joint: emptyCoverage(), pass: false }
  for (const field of ['predecessor', 'tick', 'joint']) {
    result[field].observed = battles.reduce((sum, battle) => sum + battle[field].observed, 0)
    finalizeCoverage(result[field], total)
  }
  result.pass = battles.length === 2 && battles.every(battle => battle.pass) &&
    result.predecessor.pass && result.tick.pass && result.joint.pass
  return result
}

function resolveManifestPath(manifestDir, value, label) {
  if (typeof value !== 'string' || !value) fail('manifest', label + ' must be a non-empty path')
  return path.resolve(manifestDir, value)
}

export function validateManifest(manifest, manifestBytes, manifestPath, scriptPath = SCRIPT_PATH) {
  if (!isObject(manifest) || manifest.schema !== MANIFEST_SCHEMA || !Array.isArray(manifest.samples)) {
    fail('manifest', 'manifest must use ' + MANIFEST_SCHEMA + ' and contain samples')
  }
  const manifestFields = ['evidenceClass', 'holdoutConsumed', 'samples', 'schema', 'selectionFrozenBeforeCapture']
  if (Object.keys(manifest).sort().join(',') !== manifestFields.join(',')) fail('manifest', 'manifest fields mismatch')
  if (!['independent-real', 'synthetic'].includes(manifest.evidenceClass)) fail('manifest', 'evidenceClass must be independent-real or synthetic')
  if (typeof manifest.holdoutConsumed !== 'boolean' || typeof manifest.selectionFrozenBeforeCapture !== 'boolean') fail('manifest', 'holdoutConsumed and selectionFrozenBeforeCapture must be boolean')
  if (manifest.samples.length !== 2) fail('manifest', 'exactly two independent diagnostic samples are required')
  if (typeof manifestPath !== 'string' || !manifestPath) fail('manifest', 'manifestPath is required')
  const manifestDir = path.dirname(manifestPath)
  const ids = new Set()
  const battles = []
  for (const [index, sample] of manifest.samples.entries()) {
    const label = 'samples[' + index + ']'
    if (!isObject(sample)) fail('manifest', label + ' must be an object')
    const allowed = ['id', 'combatLog', 'capture', 'replay']
    for (const key of Object.keys(sample)) if (!allowed.includes(key)) fail('manifest', label + ' has unknown field ' + key)
    if (typeof sample.id !== 'string' || !sample.id || ids.has(sample.id)) fail('manifest', label + '.id must be non-empty and unique')
    ids.add(sample.id)
    const combatLogPath = resolveManifestPath(manifestDir, sample.combatLog, label + '.combatLog')
    const capturePath = resolveManifestPath(manifestDir, sample.capture, label + '.capture')
    const replayPath = sample.replay === undefined ? null : resolveManifestPath(manifestDir, sample.replay, label + '.replay')
    const combatBytes = readBytes(combatLogPath)
    const captureBytes = readBytes(capturePath)
    const replayBefore = replayPath ? readBytes(replayPath) : null
    const combatLog = JSON.parse(combatBytes.toString('utf8'))
    const capture = JSON.parse(captureBytes.toString('utf8'))
    const expected = extractExpectedEvents(combatLog)
    const battle = validateCapture(capture, expected, { id: sample.id, gameVersion: combatLog.gameVersion })
    battle.inputs = {
      combatLog: { path: combatLogPath, sha256: sha256(combatBytes) },
      capture: { path: capturePath, sha256: sha256(captureBytes) },
      replay: replayPath ? { path: replayPath, sha256Before: sha256(replayBefore) } : null,
    }
    if (replayPath) {
      const replayAfter = readBytes(replayPath)
      battle.inputs.replay.sha256After = sha256(replayAfter)
      battle.inputs.replay.bitwiseUnchanged = replayBefore.equals(replayAfter)
      if (!battle.inputs.replay.bitwiseUnchanged) fail('replay-mutated', 'replay bytes changed during validation')
    }
    battles.push(battle)
  }
  const pooled = pooledCoverage(battles)
  const independentReal = manifest.evidenceClass === 'independent-real' && !manifest.holdoutConsumed && manifest.selectionFrozenBeforeCapture
  const replayVerified = battles.every(battle => battle.inputs.replay?.bitwiseUnchanged === true)
  const eventLevelFitAuthorized = pooled.pass && independentReal && replayVerified
  return {
    schema: RESULT_SCHEMA,
    status: eventLevelFitAuthorized ? 'PASS' : 'FAIL',
    coverageStatus: pooled.pass ? 'PASS' : 'FAIL',
    eventLevelFitAuthorized,
    fallback: eventLevelFitAuthorized ? null : pooled.pass ? 'synthetic, selection, or replay-verification gate failed; collect two eligible independent real battles with verified replay bytes' : 'aggregate/distribution/SBI; do not fit event-level model',
    thresholdPercent: COVERAGE_THRESHOLD_PERCENT,
    evidenceClass: manifest.evidenceClass,
    holdoutConsumed: manifest.holdoutConsumed,
    selectionFrozenBeforeCapture: manifest.selectionFrozenBeforeCapture,
    replayVerified,
    newIndependentRealBattles: independentReal ? 2 : 0,
    legacyH2: 'UNCHANGED; this tool never rewrites the 16-battle audit',
    manifestSha256: sha256(manifestBytes),
    scriptSha256: sha256(readBytes(scriptPath)),
    battles,
    pooled,
  }
}

function readHeader(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const chunks = []
    let total = 0
    while (total < 1024 * 1024) {
      const buffer = Buffer.alloc(Math.min(8192, 1024 * 1024 - total))
      const count = fs.readSync(fd, buffer, 0, buffer.length, null)
      if (!count) break
      const chunk = buffer.subarray(0, count)
      const newline = chunk.indexOf(10)
      chunks.push(newline >= 0 ? chunk.subarray(0, newline) : chunk)
      total += count
      if (newline >= 0) break
    }
    return Buffer.concat(chunks).toString('utf8').replace(/\r$/, '')
  } finally {
    fs.closeSync(fd)
  }
}

function readDamageResultHeader(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const buffer = Buffer.alloc(65536)
    const count = fs.readSync(fd, buffer, 0, buffer.length, 0)
    const lines = buffer.subarray(0, count).toString('utf8').split(/\r?\n/)
    const header = lines.find(line => line && !line.startsWith('#'))
    if (!header) fail('raw-schema', 'damage-result has no non-comment header: ' + file)
    return header
  } finally {
    fs.closeSync(fd)
  }
}

function jsonColumnsFromPrefix(file) {
  const prefix = readHeader(file)
  const match = /^\{"columns":(\[.*?\]),"/.exec(prefix)
  if (!match) return []
  try {
    return JSON.parse(match[1])
  } catch {
    return []
  }
}

function directColumns(columns) {
  const found = []
  for (const column of columns) {
    for (const [kind, patterns] of Object.entries(DIRECT_PATTERNS)) {
      if (patterns.some(pattern => pattern.test(column))) found.push({ kind, column })
    }
  }
  return found
}

export function scanExisting(activeAudit, activeAuditBytes, rawRoot, scriptPath = SCRIPT_PATH) {
  if (activeAudit?.schemaVersion !== 1 || !activeAudit.partitions || !activeAudit.battles) {
    fail('audit-schema', 'scan-existing requires the frozen active_log_audit result')
  }
  const samples = []
  for (const partition of ['diagnostic', 'validation', 'secondary']) {
    const ids = activeAudit.partitions[partition]
    const rows = activeAudit.battles[partition]
    if (!Array.isArray(ids) || !Array.isArray(rows) || ids.length !== rows.length || rows.some((row, index) => row.id !== ids[index])) {
      fail('audit-schema', 'frozen partition order mismatch: ' + partition)
    }
    samples.push(...rows.map(row => ({ id: row.id, partition })))
  }
  const battles = []
  let filesScanned = 0
  let filesMissing = 0
  let directCandidateColumns = 0
  for (const sample of samples) {
    const dir = path.join(rawRoot, sample.id)
    const names = fs.readdirSync(dir)
    const damageResult = names.filter(name => /^damage-result-.*\.tsv$/.test(name)).sort()
    const relativeFiles = [
      'combat-log.json',
      'state.tsv',
      'events.tsv',
      'hits.tsv',
      'per-hit-log.csv',
      'combat-log-countdown-per-hit.json',
      'combat-log-clock.json',
      ...damageResult,
      'recalc-pack/meta.json',
      'recalc-pack/hits.json',
      'recalc-pack/events.json',
    ]
    const files = []
    const battleCandidates = []
    for (const relative of relativeFiles) {
      const file = path.join(dir, relative)
      if (!fs.existsSync(file)) {
        filesMissing += 1
        files.push({ path: relative, present: false })
        continue
      }
      filesScanned += 1
      let columns = []
      let knownGaps = []
      if (relative === 'combat-log.json') {
        const raw = readBytes(file)
        const json = JSON.parse(raw.toString('utf8'))
        columns = [...(json.hits?.columns ?? []), ...(json.buffSpans?.columns ?? [])]
        files.push({ path: relative, present: true, bytes: raw.length, sha256: sha256(raw), columns: columns.length })
      } else if (relative === 'per-hit-log.csv') {
        columns = readHeader(file).split(',')
        files.push({ path: relative, present: true, columns: columns.length })
      } else if (relative === 'combat-log-countdown-per-hit.json' || relative === 'combat-log-clock.json') {
        const raw = readBytes(file)
        columns = Object.keys(JSON.parse(raw.toString('utf8')))
        files.push({ path: relative, present: true, bytes: raw.length, sha256: sha256(raw), columns: columns.length })
      } else if (relative === 'recalc-pack/meta.json') {
        const raw = readBytes(file)
        const json = JSON.parse(raw.toString('utf8'))
        knownGaps = json.known_gaps ?? []
        files.push({ path: relative, present: true, bytes: raw.length, sha256: sha256(raw), knownGaps })
      } else if (relative.endsWith('.json')) {
        columns = jsonColumnsFromPrefix(file)
        files.push({ path: relative, present: true, columns: columns.length })
      } else {
        columns = relative.startsWith('damage-result-') ? readDamageResultHeader(file).split('\t') : readHeader(file).split('\t')
        files.push({ path: relative, present: true, columns: columns.length })
      }
      const candidates = directColumns(columns)
      directCandidateColumns += candidates.length
      battleCandidates.push(...candidates.map(candidate => ({ file: relative, ...candidate })))
    }
    battles.push({
      id: sample.id,
      partition: sample.partition,
      directCandidates: battleCandidates,
      aggregateOnly: ['buffSpans.last_tick_s', 'state/order temporal proximity', 'result_ptr pointer equality'],
      files,
    })
  }
  return {
    schema: 'existing-raw-capture-audit/1',
    status: directCandidateColumns === 0 ? 'NO_DECLARED_DIRECT_FIELDS' : 'REVIEW_REQUIRED',
    newIndependentRealBattles: 0,
    runtimeCapture: 'PENDING_COLLECTION',
    rawRoot,
    activeAuditSha256: sha256(activeAuditBytes),
    scriptSha256: sha256(readBytes(scriptPath)),
    legacyH2: activeAudit.eventLevelModelDataBasis,
    summary: {
      battles: battles.length,
      filesScanned,
      filesMissing,
      directCandidateColumns,
      derivationImplemented: false,
      reason: 'No declared direct predecessor/tick link columns; temporal/pointer candidates remain excluded.',
    },
    battles,
  }
}

function parseFlags(args) {
  const result = {}
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index]
    const value = args[index + 1]
    if (!key.startsWith('--') || value === undefined) fail('cli', 'flags must be --name value pairs')
    result[key.slice(2)] = value
  }
  return result
}

function writeResult(output, result) {
  const target = path.resolve(output)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n')
  return target
}

function main() {
  const [command, ...rest] = process.argv.slice(2)
  const flags = parseFlags(rest)
  if (!flags.output) fail('cli', '--output is required')
  try {
    if (command === 'validate') {
      if (!flags.manifest) fail('cli', 'validate requires --manifest')
      const manifestPath = path.resolve(flags.manifest)
      const manifestBytes = readBytes(manifestPath)
      const manifest = JSON.parse(manifestBytes.toString('utf8'))
      const result = validateManifest(manifest, manifestBytes, manifestPath)
      const output = writeResult(flags.output, result)
      console.log(JSON.stringify({ output, status: result.status, pooled: result.pooled }))
      process.exitCode = result.eventLevelFitAuthorized ? 0 : 1
      return
    }
    if (command === 'scan-existing') {
      if (!flags['audit-results']) fail('cli', 'scan-existing requires --audit-results')
      const auditPath = path.resolve(flags['audit-results'])
      const auditBytes = readBytes(auditPath)
      const result = scanExisting(
        JSON.parse(auditBytes.toString('utf8')),
        auditBytes,
        path.resolve(flags['raw-root'] ?? '/mnt/f/3.2/Combat Logs'),
      )
      const output = writeResult(flags.output, result)
      console.log(JSON.stringify({ output, status: result.status, summary: result.summary }))
      process.exitCode = result.status === 'NO_DECLARED_DIRECT_FIELDS' ? 0 : 1
      return
    }
    fail('cli', 'usage: observability_capture.mjs validate|scan-existing --output <path> [options]')
  } catch (error) {
    const result = {
      schema: RESULT_SCHEMA,
      status: 'FAIL',
      eventLevelFitAuthorized: false,
      fallback: 'aggregate/distribution/SBI; do not fit event-level model',
      error: { code: error instanceof CaptureError ? error.code : 'exception', message: String(error?.message ?? error) },
    }
    const output = writeResult(flags.output, result)
    console.error(JSON.stringify({ output, ...result.error }))
    process.exitCode = 2
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH) main()
