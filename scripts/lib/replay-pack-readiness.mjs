#!/usr/bin/env node
/**
 * @zc-candidate replay-pack-readiness
 * 批量只读 replay pack readiness；不写包、不导入 store、不补未知值。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'

export const FORMAT = 'replay-pack-readiness/1'
export const UNAVAILABLE = 'unavailable'
export const USAGE = [
  '用法: node scripts/replay-pack-readiness.mjs [--root <扫描目录>] [--check] [--json]',
  '默认递归发现 .zc/replay-*/**/pack/calculator-config.json，逐个读取同目录 calculator-replay.json。',
  '--check 只验证已知停止门，不要求所有包可导入；门全部符合时 exit 0。',
].join('\n')

const SOURCES = ['derived', 'modeled', 'observed']
const OLD_ROOTS = ['replay-pack-probe', 'replay-p0-association/after', 'replay-p0-followup/after']
const OLD_BATTLES = ['B27', 'B42', 'B35', 'B32']
const B41_SUFFIX = 'replay-pvy-b41/pack/calculator-config.json'
const B43_SUFFIX = 'replay-p0-followup/after/B43/pack/calculator-config.json'
const X72_B41_SUFFIX = 'replay-final-x51/B41/pack/calculator-config.json'
const X72_B41_BATTLE = '2026-12-03 Battle 41'
const X72_B41_PROXIES = [
  { id: 'ex-Vivian-1', label: 'EX1', start: 65.917, hitSeqs: [812, 814, 816, 817, 819, 820, 821, 822, 824] },
  { id: 'ex-Vivian-2', label: 'EX2', start: 77.903, hitSeqs: [968, 970, 972, 977, 979, 980, 981, 982, 984] },
]
const X51_BATTLES = [
  {
    battle: 'B41',
    suffix: 'replay-final-x51/B41/pack/calculator-config.json',
    hits: 2456,
    totalDamage: 271269657,
    actions: 182,
    casts: 178,
    openGaps: 25,
    proxies: ['ex-Vivian-1', 'ex-Vivian-2', 'ex-Vivian-3', 'ex-Vivian-6'],
  },
  {
    battle: 'B38',
    suffix: 'replay-final-x51/B38/pack/calculator-config.json',
    hits: 2441,
    totalDamage: 260398886,
    actions: 172,
    casts: 166,
    openGaps: 26,
    proxies: null,
  },
]

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function posix(value) {
  return String(value).replaceAll('\\', '/')
}

function canonicalPath(value) {
  return posix(value).replace(/^EnemyConfig\./, 'enemy.')
}

function isBodySizePath(value) {
  const path = canonicalPath(value)
  return path === 'enemy.bodySize' || path === 'bodySize'
}

function bodySizeGap(row) {
  if (!isRecord(row)) return false
  return isBodySizePath(row.field ?? row.path ?? '') || String(row.message ?? '').includes('enemy.bodySize')
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function readJson(path, optional = false) {
  if (!existsSync(path)) return { value: undefined, error: optional ? null : 'missing: ' + path }
  try {
    return { value: JSON.parse(readFileSync(path, 'utf8')), error: null }
  } catch (error) {
    return { value: undefined, error: errorMessage(error) }
  }
}

/** 只进入扫描根下名字为 replay-* 的目录，随后递归找 pack/calculator-config.json。 */
export function discoverReplayPacks(root) {
  const found = []
  const walkReplay = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const path = join(dir, entry.name)
      if (entry.name === 'pack') {
        const config = join(path, 'calculator-config.json')
        if (existsSync(config)) found.push(config)
      } else {
        walkReplay(path)
      }
    }
  }
  if (!existsSync(root)) return []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith('replay-')) walkReplay(join(root, entry.name))
  }
  return found.sort()
}

function normalizeProvenancePath(path) {
  const text = posix(path)
  if (text.startsWith('EnemyConfig.')) return 'enemy.' + text.slice('EnemyConfig.'.length)
  return text
}

/** 原始包装值和公开 meta.provenance 只做清单；adapter 结果也只从公开字段合并。 */
function collectProvenance(config, replay, adapterResult) {
  const entries = { derived: [], modeled: [], observed: [] }
  const present = { derived: false, modeled: false, observed: isRecord(config) }
  const byKey = new Map()
  const add = (source, path, details = {}) => {
    if (!SOURCES.includes(source)) return
    present[source] = true
    const normalized = normalizeProvenancePath(path)
    const key = source + '|' + normalized
    const affectedRows = typeof details.affectedRows === 'number' ? details.affectedRows : null
    const assumption = typeof details.assumption === 'string' ? details.assumption : null
    if (byKey.has(key)) {
      const existing = byKey.get(key)
      if (existing.affectedRows === null) existing.affectedRows = affectedRows
      if (existing.assumption === null) existing.assumption = assumption
      return
    }
    const entry = { path: normalized, affectedRows, assumption }
    byKey.set(key, entry)
    entries[source].push(entry)
  }
  const walk = (value, path) => {
    if (Array.isArray(value)) {
      value.forEach((row, index) => walk(row, path + '[' + index + ']'))
      return
    }
    if (!isRecord(value)) return
    if ('value' in value && SOURCES.includes(value.source)) {
      add(value.source, path, value)
      return
    }
    for (const [key, child] of Object.entries(value)) walk(child, path ? path + '.' + key : key)
  }
  if (isRecord(config)) {
    walk(config.EnemyConfig, 'enemy')
    walk(config.GlobalBuffRow, 'globalBuffs')
    walk(config.CharacterConfig, 'CharacterConfig')
  }
  for (const source of ['derived', 'modeled']) {
    const paths = replay?.meta?.provenance?.[source]
    if (!Array.isArray(paths)) continue
    present[source] = true
    for (const path of paths) add(source, path)
  }
  if (Array.isArray(adapterResult?.provenance)) {
    for (const row of adapterResult.provenance) {
      const path = String(row.path)
      const qualified = path.startsWith('team[') || path.startsWith('globalBuffs') || path.startsWith('enemy.') ? path : 'enemy.' + path
      add(row.source, qualified, row)
    }
  }
  return Object.fromEntries(SOURCES.map(source => [
    source,
    present[source] ? entries[source].sort((a, b) => a.path.localeCompare(b.path)) : null,
  ]))
}

function bodySizeEvidence(config, replay, rejectPaths) {
  const raw = config?.EnemyConfig?.bodySize
  const wrapped = isRecord(raw) && 'value' in raw && typeof raw.source === 'string'
  const openGaps = Array.isArray(replay?.openGaps) ? replay.openGaps.filter(bodySizeGap) : []
  const sources = new Set()
  if (wrapped && SOURCES.includes(raw.source)) sources.add(raw.source)
  for (const source of ['derived', 'modeled']) {
    const paths = replay?.meta?.provenance?.[source]
    if (Array.isArray(paths) && paths.some(isBodySizePath)) sources.add(source)
  }
  if (rejectPaths.some(isBodySizePath)) sources.add('modeled')
  const reject = Array.isArray(config?.nullPolicy?.rejectOnModeled) ? config.nullPolicy.rejectOnModeled : []
  if (!wrapped && raw !== null && raw !== undefined && reject.some(isBodySizePath)) sources.add('modeled')
  if (openGaps.some(gap => String(gap.kind ?? '').includes('modeled') || String(gap.message ?? '').startsWith('modeled '))) {
    sources.add('modeled')
  }
  const source = sources.size === 0 ? UNAVAILABLE : sources.size === 1 ? [...sources][0] : 'conflict'
  const modeledGap = openGaps.find(gap => String(gap.kind ?? '').includes('modeled'))
  return {
    value: wrapped ? raw.value ?? null : raw ?? null,
    source,
    affectedRows: typeof raw?.affectedRows === 'number'
      ? raw.affectedRows
      : typeof modeledGap?.affectedRows === 'number' ? modeledGap.affectedRows : null,
    openGaps,
  }
}

function rawOwnerEvidence(replay) {
  const summary = replay?.summary
  if (!isRecord(summary) || !isRecord(summary.byOwner)) {
    return {
      status: UNAVAILABLE,
      totalDamage: typeof summary?.totalDamage === 'number' ? summary.totalDamage : null,
      hits: null,
      damage: null,
      owners: null,
    }
  }
  return {
    status: 'observed',
    totalDamage: typeof summary.totalDamage === 'number' ? summary.totalDamage : null,
    hits: null,
    damage: null,
    owners: Object.entries(summary.byOwner).map(([owner, row]) => ({
      owner,
      hits: isRecord(row) && typeof row.hits === 'number' ? row.hits : null,
      damage: isRecord(row) && typeof row.damage === 'number' ? row.damage : null,
    })),
  }
}

function ownerEvidence(replay, adapterResult) {
  const fallback = rawOwnerEvidence(replay)
  const summary = adapterResult?.observedOwnerSummary
  if (!isRecord(summary)) return fallback
  return {
    status: summary.status === 'observed' ? 'observed' : UNAVAILABLE,
    totalDamage: typeof summary.totalDamage === 'number' ? summary.totalDamage : null,
    hits: typeof summary.hits === 'number' ? summary.hits : null,
    damage: typeof summary.damage === 'number' ? summary.damage : null,
    owners: summary.status === 'observed' && Array.isArray(adapterResult.observedOwnerRows)
      ? adapterResult.observedOwnerRows.map(row => ({
        owner: String(row.owner),
        hits: typeof row.hits === 'number' ? row.hits : null,
        damage: typeof row.damage === 'number' ? row.damage : null,
      }))
      : fallback.owners,
  }
}

function replayCountEvidence(replay) {
  const actions = Array.isArray(replay?.axis?.actionInstances) ? replay.axis.actionInstances : null
  const byOwner = isRecord(replay?.summary?.byOwner) ? Object.values(replay.summary.byOwner) : null
  let hits = Array.isArray(replay?.hits) ? replay.hits.length : null
  if (hits === null && byOwner && byOwner.every(row => isRecord(row) && typeof row.hits === 'number')) {
    hits = byOwner.reduce((sum, row) => sum + row.hits, 0)
  }
  return {
    hits,
    totalDamage: typeof replay?.summary?.totalDamage === 'number' ? replay.summary.totalDamage : null,
    actions: actions ? actions.length : null,
    casts: actions ? actions.filter(row => row?.countUnit === 'castInstance').length : null,
    openGaps: Array.isArray(replay?.openGaps) ? replay.openGaps.length : null,
  }
}

/** 仅核包内 team/config/actions 的 agentId Join；raw teamOrder 由独立审计核对，不在此伪造。 */
function packSlotAlignmentEvidence(config, replay) {
  const configTeam = Array.isArray(config?.CharacterConfig) ? config.CharacterConfig : null
  const replayTeam = Array.isArray(replay?.team) ? replay.team : null
  const actions = Array.isArray(replay?.axis?.actionInstances) ? replay.axis.actionInstances : null
  if (!configTeam || !replayTeam || !actions) {
    return { status: UNAVAILABLE, checked: null, mismatches: null, proxies: null }
  }
  const mismatches = []
  const expected = new Map()
  for (const row of replayTeam) {
    const agentId = String(row?.agentId)
    if (expected.has(agentId)) mismatches.push('replay.team duplicate agentId=' + agentId)
    expected.set(agentId, row?.slot)
  }
  const configSeen = new Set()
  for (const row of configTeam) {
    const agentId = String(row?.agentId)
    if (configSeen.has(agentId)) mismatches.push('CharacterConfig duplicate agentId=' + agentId)
    configSeen.add(agentId)
    if (!expected.has(agentId)) mismatches.push('CharacterConfig agentId=' + agentId + ' missing from replay.team')
    else if (expected.get(agentId) !== row?.slot) mismatches.push('CharacterConfig agentId=' + agentId + ' slot mismatch')
  }
  for (const agentId of expected.keys()) {
    if (!configSeen.has(agentId)) mismatches.push('replay.team agentId=' + agentId + ' missing from CharacterConfig')
  }
  let checked = replayTeam.length + configTeam.length
  for (const row of actions) {
    if (row?.identityStatus !== 'resolved') continue
    checked += 1
    const agentId = String(row?.agentId)
    if (!expected.has(agentId)) mismatches.push(String(row?.instanceId) + ' agentId=' + agentId + ' missing from replay.team')
    else if (expected.get(agentId) !== row?.slot) mismatches.push(String(row?.instanceId) + ' slot mismatch')
  }
  const proxies = actions.filter(row => String(row?.instanceId ?? '').startsWith('ex-Vivian-')).map(row => ({
    instanceId: String(row.instanceId),
    agentId: String(row.agentId),
    slot: typeof row.slot === 'number' ? row.slot : null,
  }))
  return { status: 'observed', checked, mismatches, proxies }
}

function presence(value) {
  return value !== null && value !== undefined && (typeof value !== 'string' || value.trim().length > 0)
}

/** absent、字面 null 与非空值分列；缺列不能被改写成“全 null 已交付”。 */
function linkFieldEvidence(rows, key) {
  if (!Array.isArray(rows)) return { rows: null, absent: null, null: null, nonNull: null }
  return {
    rows: rows.length,
    absent: rows.filter(row => !isRecord(row) || !Object.hasOwn(row, key)).length,
    null: rows.filter(row => isRecord(row) && Object.hasOwn(row, key) && row[key] === null).length,
    nonNull: rows.filter(row => isRecord(row) && presence(row[key])).length,
  }
}

function timestamp(value) {
  if (!presence(value)) return null
  const parsed = Date.parse(String(value))
  return Number.isFinite(parsed) ? parsed : null
}

function x72SaveHeadEvidence(save) {
  const alignment = save?.source?.evidence
  if (!isRecord(alignment)) return null
  const before = isRecord(alignment.before) ? alignment.before : null
  const after = isRecord(alignment.after) ? alignment.after : null
  const beforePath = presence(before?.path) ? posix(before.path).replace(/\/+$/, '').toLowerCase() : null
  const afterPath = presence(after?.path) ? posix(after.path).replace(/\/+$/, '').toLowerCase() : null
  const times = [timestamp(before?.mtime), timestamp(alignment.captureStart), timestamp(alignment.captureEnd), timestamp(after?.mtime)]
  return {
    status: presence(alignment.status) ? String(alignment.status) : UNAVAILABLE,
    consistentWithBattle: typeof alignment.consistentWithBattle === 'boolean' ? alignment.consistentWithBattle : null,
    beforePresent: before !== null,
    afterPresent: after !== null,
    beforeSha256Present: presence(before?.sha256),
    afterSha256Present: presence(after?.sha256),
    pathsDistinct: beforePath && afterPath ? beforePath !== afterPath : null,
    mtimeOrderValid: times.every(value => value !== null) ? times[0] < times[1] && times[1] < times[2] && times[2] < times[3] : null,
  }
}

function x72ProxyEvidence(replay, spec) {
  const actions = Array.isArray(replay?.axis?.actionInstances) ? replay.axis.actionInstances : null
  const action = actions?.find(row => row?.instanceId === spec.id)
  const hits = Array.isArray(replay?.hits) ? replay.hits : null
  const hitSeqs = Array.isArray(action?.hitSeqs) ? [...action.hitSeqs] : null
  const linked = hitSeqs && hits ? hitSeqs.map(seq => hits.find(row => row?.seq === seq)).filter(Boolean) : null
  const missingHitSeqs = hitSeqs && hits ? hitSeqs.filter(seq => !hits.some(row => row?.seq === seq)) : null
  const unique = key => linked ? [...new Set(linked.map(row => presence(row?.[key]) ? String(row[key]) : UNAVAILABLE))].sort() : null
  return {
    instanceId: spec.id,
    present: isRecord(action),
    countUnit: presence(action?.countUnit) ? String(action.countUnit) : null,
    start_s: typeof action?.start_s === 'number' ? action.start_s : null,
    resourceSpend_s: typeof action?.resourceSpend_s === 'number' ? action.resourceSpend_s : null,
    startBasis: presence(action?.startBasis) ? String(action.startBasis) : null,
    castMoveId: action?.castMoveId,
    castMoveIdBasis: presence(action?.castMoveIdBasis) ? String(action.castMoveIdBasis) : null,
    castStart_s: action?.castStart_s,
    castEnd_s: action?.castEnd_s,
    fullActionBounds: typeof action?.fullActionBounds === 'boolean' ? action.fullActionBounds : null,
    moveId: presence(action?.moveId) ? String(action.moveId) : null,
    moveIdBasis: presence(action?.moveIdBasis) ? String(action.moveIdBasis) : null,
    moveIdRole: presence(action?.moveIdRole) ? String(action.moveIdRole) : null,
    agentId: presence(action?.agentId) ? String(action.agentId) : null,
    slot: typeof action?.slot === 'number' ? action.slot : null,
    hitSeqs,
    linkedHits: linked?.length ?? null,
    missingHitSeqs,
    parentHitSeq: linkFieldEvidence(linked, 'parent_hit_seq'),
    castInstanceId: linkFieldEvidence(linked, 'cast_instance_id'),
    linkedMoveIds: unique('moveId'),
    linkedSkillIds: unique('skill_id'),
    linkedOwnerIds: unique('damage_owner_id'),
  }
}

/** X72 只整理包内已有载荷；raw 的显式映射/template/observed bodySize 不在此补造。 */
function x72Evidence(replay, save) {
  return {
    battle: presence(replay?.meta?.battle) ? String(replay.meta.battle) : null,
    saveHeads: x72SaveHeadEvidence(save),
    proxies: Object.fromEntries(X72_B41_PROXIES.map(spec => [spec.id, x72ProxyEvidence(replay, spec)])),
  }
}

function modeledRejectionPaths(error) {
  if (!Array.isArray(error?.issues)) return []
  return error.issues.filter(issue => issue?.source === 'modeled').map(issue => canonicalPath(issue.path))
}

function withoutBodySizeRejection(config) {
  const policy = isRecord(config.nullPolicy) ? config.nullPolicy : {}
  const reject = Array.isArray(policy.rejectOnModeled) ? policy.rejectOnModeled : []
  return {
    ...config,
    nullPolicy: { ...policy, rejectOnModeled: reject.filter(path => !isBodySizePath(path)) },
  }
}

function runStrict(config, replay, adapterApi) {
  let result = null
  let stage = 'adapt'
  let enemyPresetBinding = null
  try {
    const bound = adapterApi.bindRunReplayEnemyPreset(config, replay)
    enemyPresetBinding = bound.binding
    result = adapterApi.adaptRunReplay(bound.config, replay)
    stage = 'assert'
    adapterApi.assertRunReplayCalculatorReady(result)
    return { result, error: null, stage: 'complete', rejectionPaths: [], enemyPresetBinding }
  } catch (error) {
    return { result, error: errorMessage(error), stage, rejectionPaths: modeledRejectionPaths(error), enemyPresetBinding }
  }
}

/** 单个包的严格结果与“仅移除 bodySize 具名拒绝”的诊断结果分列。 */
export function inspectReplayPack(configPath, options) {
  const packDir = dirname(configPath)
  const configRead = readJson(configPath)
  const replayRead = readJson(join(packDir, 'calculator-replay.json'))
  const saveRead = readJson(join(packDir, 'loadout-snapshot.json'), true)
  const readErrors = [configRead.error, replayRead.error, saveRead.error].filter(Boolean)
  const config = configRead.value
  const replay = replayRead.value
  const team = Array.isArray(config?.CharacterConfig) ? config.CharacterConfig : null
  let strict = { result: null, error: null, stage: 'not-run', rejectionPaths: [], enemyPresetBinding: null }
  let diagnostic = { attempted: false, result: null, error: null, stage: 'not-run', enemyPresetBinding: null }
  if (isRecord(config)) {
    strict = runStrict(config, replay, options.adapterApi)
    if (strict.rejectionPaths.some(isBodySizePath)) {
      const relaxed = runStrict(withoutBodySizeRejection(config), replay, options.adapterApi)
      diagnostic = { attempted: true, ...relaxed }
    }
  } else {
    strict.error = 'calculator-config.json 不是对象，无法调用 adapter'
  }
  const adapterResult = strict.result ?? diagnostic.result
  const actionAssociations = Array.isArray(replay?.axis?.actionInstances)
    ? options.adapterApi.summarizeReplayActionAssociations(replay)
    : null
  return {
    path: posix(relative(options.baseDir, configPath)),
    teamIds: team ? team.map(member => typeof member?.agentId === 'string' || typeof member?.agentId === 'number' ? String(member.agentId) : UNAVAILABLE) : null,
    team: team ? team.map(member => ({ agentId: typeof member?.agentId === 'string' || typeof member?.agentId === 'number' ? String(member.agentId) : null, slot: typeof member?.slot === 'number' ? member.slot : null })) : null,
    readErrors,
    strictError: strict.error,
    strictStage: strict.stage,
    strictRejectionPaths: strict.rejectionPaths,
    enemyPresetBinding: strict.enemyPresetBinding ?? diagnostic.enemyPresetBinding,
    diagnostic: {
      attempted: diagnostic.attempted,
      adjustment: diagnostic.attempted ? 'diagnostic-only: remove nullPolicy.rejectOnModeled=bodySize; no slot edits' : null,
      error: diagnostic.error,
      stage: diagnostic.stage,
    },
    inputGaps: Array.isArray(adapterResult?.inputGaps) ? [...adapterResult.inputGaps] : null,
    actionAssociations,
    replayCounts: replayCountEvidence(replay),
    packSlotAlignment: packSlotAlignmentEvidence(config, replay),
    saveEvidence: isRecord(saveRead.value?.source?.evidence) ? saveRead.value.source.evidence : null,
    owner: ownerEvidence(replay, adapterResult),
    provenance: collectProvenance(config, replay, adapterResult),
    bodySize: bodySizeEvidence(config, replay, strict.rejectionPaths),
    x72: posix(configPath).replace(/^\.zc\//, '').endsWith(X72_B41_SUFFIX)
      ? x72Evidence(replay, saveRead.value)
      : null,
  }
}

function x51BattleForPath(path) {
  const normalized = posix(path).replace(/^\.zc\//, '')
  return X51_BATTLES.find(row => normalized === row.suffix) ?? null
}

function oldBattleForPath(path) {
  const normalized = posix(path).replace(/^\.zc\//, '')
  for (const root of OLD_ROOTS) {
    for (const battle of OLD_BATTLES) {
      if (normalized === root + '/' + battle + '/pack/calculator-config.json') return { root, battle }
    }
  }
  return null
}

function gate(key, path, state, reason) {
  return { key, path, state, reason }
}

function x72ScopePass(row, battle) {
  return row.x72?.battle === battle
}

function x72ProxyLinkPass(proxy, spec) {
  return proxy?.present === true
    && JSON.stringify(proxy.hitSeqs) === JSON.stringify(spec.hitSeqs)
    && proxy.linkedHits === spec.hitSeqs.length
    && Array.isArray(proxy.missingHitSeqs) && proxy.missingHitSeqs.length === 0
}

function addX72B41Gates(row, gates) {
  const scope = x72ScopePass(row, X72_B41_BATTLE)
  const save = row.x72?.saveHeads
  const supplied = save?.status === 'bracketed-identical' && save.consistentWithBattle === true
  const headsPass = scope && supplied
    && save.beforePresent === true && save.afterPresent === true
    && save.pathsDistinct === true && save.mtimeOrderValid === true
  gates.push(gate('X72.B41.saveHeads', row.path, headsPass ? 'passed' : 'blocked',
    headsPass
      ? 'supplied loadout 双头路径不同且 before<captureStart<captureEnd<after；bracketed-identical 仅属 supplied 证据'
      : 'X72 B41 supplied 双头路径/严格时间链必须可核；缺头或改 proven/observed 状态须显式复核'))
  const shaPass = scope && supplied && save.beforeSha256Present === false && save.afterSha256Present === false
  gates.push(gate('X72.B41.saveSha', row.path, shaPass ? 'passed' : 'blocked',
    shaPass
      ? 'before/after 各自 sha256 均 absent；selected save 顶层 SHA 与 bracketed-identical 不代替双头 SHA'
      : 'X72 B41 双头 SHA 必须保持 absent；填 per-head SHA 或改 proven/observed 状态须显式复核'))
  for (const spec of X72_B41_PROXIES) {
    const proxy = row.x72?.proxies?.[spec.id]
    const prefix = 'X72.B41.' + spec.label + '.'
    const linked = x72ProxyLinkPass(proxy, spec)
    const timePass = scope && proxy?.present === true
      && proxy.start_s === spec.start && proxy.resourceSpend_s === spec.start
      && proxy.countUnit === 'resourceSpend' && proxy.startBasis === 'resource-spend'
    gates.push(gate(prefix + 'proxyTime', row.path, timePass ? 'passed' : 'blocked',
      timePass
        ? spec.id + ' start/resourceSpend=' + spec.start + ' 仅为 resourceSpend 代理时间'
        : spec.id + ' 必须保留 resourceSpend 代理时间；原生 cast/exact 时间不得替代'))

    const parent = proxy?.parentHitSeq
    const parentPass = scope && linked && parent?.rows === spec.hitSeqs.length
      && parent.nonNull === 0 && parent.absent + parent.null === spec.hitSeqs.length
    gates.push(gate(prefix + 'parentHitSeq', row.path, parentPass ? 'passed' : 'blocked',
      parentPass
        ? spec.id + ' 九个 linked hits 无有效 parent_hit_seq（absent=' + parent.absent + ', null=' + parent.null + '）'
        : spec.id + ' parent_hit_seq 必须保持 absent/null；任何非空或冒充 observed parent 均阻断'))

    const cast = proxy?.castInstanceId
    const castPass = scope && linked && proxy?.countUnit === 'resourceSpend'
      && proxy.castMoveId === null && proxy.castMoveIdBasis === 'unavailable-no-reader-cast'
      && proxy.castStart_s === null && proxy.castEnd_s === null && proxy.fullActionBounds === false
      && cast?.rows === spec.hitSeqs.length && cast.nonNull === 0 && cast.absent + cast.null === spec.hitSeqs.length
    gates.push(gate(prefix + 'castIdentity', row.path, castPass ? 'passed' : 'blocked',
      castPass
        ? spec.id + ' 无原生 cast 时间/实例，castMoveId=null；resourceSpend 代理未升级 castInstance'
        : spec.id + ' 不得由代理或派生字段升级真实 cast；castMoveId/实例/时间/fullActionBounds 各自保持缺口'))

    const movePass = scope && linked && proxy?.moveId === '1331010'
      && proxy.moveIdBasis === 'linked-positive-hit-majority'
      && proxy.moveIdRole === 'linked-hit-candidate-not-cast-id'
      && proxy.castMoveId === null && proxy.fullActionBounds === false
      && JSON.stringify(proxy.linkedMoveIds) === JSON.stringify(['1331010'])
      && JSON.stringify(proxy.linkedSkillIds) === JSON.stringify(['1331010'])
      && JSON.stringify(proxy.linkedOwnerIds) === JSON.stringify(['1331'])
    gates.push(gate(prefix + 'moveIdCandidate', row.path, movePass ? 'passed' : 'blocked',
      movePass
        ? spec.id + ' 1331010 仅是 linked-hit candidate；owner/skill_id 佐证未升级 reader-cast/exact moveId'
        : spec.id + ' 1331010 必须保留 hit-candidate 限定；reader-cast/exact/castMoveId 冒充均阻断'))
  }
}

/** 已知门是“应当仍存在的阻塞/已升级的断言”，不是 readiness 全绿声明。 */
export function evaluateKnownStopGates(rows, options = {}) {
  const gates = []
  for (const row of rows) {
    const normalized = posix(row.path).replace(/^\.zc\//, '')
    if (normalized === B41_SUFFIX) {
      const bodyPass = row.strictRejectionPaths.some(isBodySizePath) && row.bodySize.source === 'modeled'
      gates.push(gate('B41.bodySize', row.path, bodyPass ? 'passed' : 'blocked',
        bodyPass ? 'bodySize 仍按 modeled 被严格拒绝' : 'B41 必须仍有 modeled bodySize 严格拒绝'))
      const slotError = String(row.diagnostic.error ?? '')
      const slotPass = row.diagnostic.attempted && /slot=/.test(slotError) && /冲突|mismatch/i.test(slotError)
      gates.push(gate('B41.slotConflict', row.path, slotPass ? 'passed' : 'blocked',
        slotPass ? '仅具名放行 bodySize 后仍暴露 slot 冲突：' + slotError : 'B41 必须在诊断中继续暴露 slot 冲突，禁止改槽绕过'))
    }
    const x51 = x51BattleForPath(row.path)
    if (x51) {
      const prefix = 'X51.' + x51.battle
      const bodyPass = row.strictRejectionPaths.some(isBodySizePath)
        && row.bodySize.source === 'modeled'
        && row.bodySize.value === 'large'
        && row.bodySize.affectedRows === x51.hits
      gates.push(gate(prefix + '.bodySize', row.path, bodyPass ? 'passed' : 'blocked',
        bodyPass ? 'x51 新包 bodySize=large/modeled 仍按 ' + x51.hits + ' hits 严格拒绝' : 'x51 新包必须保留 large/modeled bodySize 严格拒绝与 affectedRows=hits'))

      const alignment = row.packSlotAlignment
      const associations = row.actionAssociations
      const proxyPass = !x51.proxies || (alignment.proxies?.length === x51.proxies.length
        && x51.proxies.every(id => alignment.proxies?.some(row => row.instanceId === id && row.agentId === '1331' && row.slot === 1)))
      const teamPass = row.diagnostic.attempted
        && row.diagnostic.stage === 'complete'
        && row.diagnostic.error === null
        && alignment.status === 'observed'
        && alignment.checked === 6 + x51.actions
        && alignment.mismatches?.length === 0
        && JSON.stringify(row.teamIds) === JSON.stringify(['1541', '1331', '1411'])
        && associations?.resolved === x51.actions
        && proxyPass
      gates.push(gate(prefix + '.teamOrder', row.path, teamPass ? 'passed' : 'blocked',
        teamPass
          ? 'x51 新包包内 team/config/' + x51.actions + ' actions 已按 agentId 对齐，bodySize-only 诊断无 slot 冲突'
          : 'x51 新包必须包内 slot 对齐、bodySize-only 诊断 complete 且无 slot 冲突；raw 对齐另由独立审计核对'))

      const savePass = row.saveEvidence?.status === 'bracketed-identical' && row.saveEvidence?.consistentWithBattle === true
      gates.push(gate(prefix + '.save', row.path, savePass ? 'passed' : 'blocked',
        savePass
          ? 'x51 ' + x51.battle + ' save=bracketed-identical / consistentWithBattle=true' + (x51.battle === 'B38' ? '（新存档证据，非 teamOrder 补丁效果）' : '')
          : 'x51 ' + x51.battle + ' 必须有 bracketed-identical 且 consistentWithBattle=true 的新 save 证据'))

      const counts = row.replayCounts
      const countsPass = counts.hits === x51.hits
        && counts.totalDamage === x51.totalDamage
        && counts.actions === x51.actions
        && counts.casts === x51.casts
        && counts.openGaps === x51.openGaps
        && associations?.total === x51.actions
        && associations?.resolved === x51.actions
        && associations?.countUnitExplicit === x51.actions
        && associations?.timeBasisExplicit === x51.actions
        && associations?.castMoveIdPresent === x51.casts
        && associations?.fullActionBounds === x51.casts
      gates.push(gate(prefix + '.counts', row.path, countsPass ? 'passed' : 'blocked',
        countsPass
          ? 'hits=' + x51.hits + ' totalDamage=' + x51.totalDamage + ' actions=' + x51.actions + ' casts=' + x51.casts + ' openGaps=' + x51.openGaps
          : 'x51 ' + x51.battle + ' hits/总伤/action/cast/openGaps 或关联计数不符合实包'))
    }
    if (normalized === B43_SUFFIX) {
      const modeledGap = row.bodySize.openGaps.some(gap => String(gap.kind ?? '').includes('modeled'))
      const pass = row.bodySize.source === 'derived'
        && !row.strictRejectionPaths.some(isBodySizePath)
        && !modeledGap
      gates.push(gate('B43.derivedBodySize', row.path, pass ? 'passed' : 'blocked',
        pass ? 'followup B43 bodySize=derived，未再作为 modeled 拒绝' : 'followup B43 必须是 derived，且不得再出现 modeled bodySize 拒绝/openGap'))
    }
    if (normalized === X72_B41_SUFFIX) addX72B41Gates(row, gates)
    const old = oldBattleForPath(row.path)
    if (old) {
      const hasGap = row.bodySize.openGaps.length > 0
      const pass = row.bodySize.source === 'modeled' || hasGap
      const key = 'oldBodySize:' + old.root + '/' + old.battle
      gates.push(gate(key, row.path, pass ? 'passed' : 'blocked',
        pass ? '旧场仍有 modeled bodySize 或对应 openGap' : '旧 ' + old.battle + ' 缺 modeled bodySize 与对应 openGap'))
    }
  }
  if (options.requireAll) {
    const required = [
      'B41.bodySize',
      'B41.slotConflict',
      'B43.derivedBodySize',
      ...['saveHeads', 'saveSha'].map(suffix => 'X72.B41.' + suffix),
      ...X72_B41_PROXIES.flatMap(spec => ['proxyTime', 'parentHitSeq', 'castIdentity', 'moveIdCandidate'].map(suffix => 'X72.B41.' + spec.label + '.' + suffix)),
      ...X51_BATTLES.flatMap(row => ['bodySize', 'teamOrder', 'save', 'counts'].map(gate => 'X51.' + row.battle + '.' + gate)),
      ...OLD_ROOTS.flatMap(root => OLD_BATTLES.map(battle => 'oldBodySize:' + root + '/' + battle)),
    ]
    for (const key of required) {
      if (!gates.some(row => row.key === key)) gates.push(gate(key, null, 'blocked', '未发现必须核对的已知包'))
    }
  }
  return gates.sort((a, b) => a.key.localeCompare(b.key))
}

export function createReplayPackReadinessReport(options) {
  const root = resolve(options.root)
  const baseDir = resolve(options.baseDir ?? (basename(root) === '.zc' ? dirname(root) : root))
  const paths = discoverReplayPacks(root)
  const rows = paths.map(path => inspectReplayPack(path, { baseDir, adapterApi: options.adapterApi }))
  const report = { format: FORMAT, root: posix(root), packCount: rows.length, packs: rows, check: null }
  if (options.check) {
    const gates = evaluateKnownStopGates(rows, { requireAll: options.requireAllKnownGates !== false })
    const failed = gates.filter(row => row.state !== 'passed').length
    report.check = {
      ok: failed === 0,
      checked: gates.length,
      passed: gates.length - failed,
      failed,
      gates,
      scope: 'known stop gates only; importability is not required',
    }
  }
  return report
}

function text(value) {
  return String(value).replaceAll('|', '\\|').replaceAll('\n', '<br>')
}

function unavailable(value) {
  return value === null || value === undefined ? UNAVAILABLE : String(value)
}

function list(value, formatter = String) {
  if (value === null || value === undefined) return UNAVAILABLE
  if (value.length === 0) return '0'
  return value.map(formatter).join('<br>')
}

function strictCell(row) {
  const strict = row.strictStage === 'not-run' ? UNAVAILABLE : row.strictError ?? 'none'
  if (!row.diagnostic.attempted) return strict
  return strict + '<br>diagnostic(bodySize-only): ' + (row.diagnostic.error ?? 'none')
}

function associationCell(value) {
  if (!value) return UNAVAILABLE
  return [
    'resolved=' + value.resolved + '/' + value.total,
    'unresolved=' + value.unresolved,
    'castMoveId=' + value.castMoveIdPresent + '/' + value.total,
    'fullActionBounds=' + value.fullActionBounds + '/' + value.total,
    'countUnit=' + value.countUnitExplicit + '/' + value.total,
    'timeBasis=' + value.timeBasisExplicit + '/' + value.total,
  ].join('<br>')
}

function saveCell(value) {
  if (!value) return UNAVAILABLE
  return [
    'status=' + unavailable(value.status),
    'consistentWithBattle=' + unavailable(value.consistentWithBattle),
    'reason=' + unavailable(value.reason),
  ].join('<br>')
}

function ownerCell(value) {
  const owners = value.owners === null ? UNAVAILABLE : value.owners.length === 0 ? '0' : value.owners.map(row =>
    row.owner + '(hits=' + unavailable(row.hits) + ',damage=' + unavailable(row.damage) + ')').join('<br>')
  return [
    'status=' + value.status,
    'hits=' + unavailable(value.hits),
    'damage=' + unavailable(value.damage),
    'totalDamage=' + unavailable(value.totalDamage),
    owners,
  ].join('<br>')
}

function provenanceCell(value) {
  return list(value, row => row.path + '(affectedRows=' + unavailable(row.affectedRows) + ')')
}

export function formatReplayPackReadinessMarkdown(report) {
  const lines = [
    '# Replay pack readiness（只读批量报告）',
    '',
    '- format: ' + FORMAT,
    '- discovered packs: **' + report.packCount + '**',
    '- unavailable = 字段缺失或 adapter 未返回；不把未知写成 0。',
    '- diagnostic(bodySize-only) 只移除 bodySize 的具名 modeled 拒绝，用于暴露后续门；不修改 slot、不导入 store。',
    '',
    '| path | team IDs | strictError | inputGaps | actionAssociations | save证据 | owner可用性 | derived | modeled | observed | bodySize |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const row of report.packs) {
    const cells = [
      row.path,
      list(row.teamIds),
      strictCell(row),
      list(row.inputGaps),
      associationCell(row.actionAssociations),
      saveCell(row.saveEvidence),
      ownerCell(row.owner),
      provenanceCell(row.provenance.derived),
      provenanceCell(row.provenance.modeled),
      provenanceCell(row.provenance.observed),
      'source=' + row.bodySize.source + '<br>value=' + unavailable(row.bodySize.value) + '<br>affectedRows=' + unavailable(row.bodySize.affectedRows) + '<br>openGaps=' + row.bodySize.openGaps.length,
    ]
    lines.push('| ' + cells.map(cell => text(cell)).join(' | ') + ' |')
    if (row.readErrors.length) {
      const cells = ['↳ readErrors', row.readErrors.join('<br>'), ...Array(9).fill('')]
      lines.push('| ' + cells.map(cell => text(cell)).join(' | ') + ' |')
    }
  }
  if (report.check) {
    lines.push('', '## 已知停止门检查', '')
    for (const row of report.check.gates) {
      lines.push('- **' + row.state.toUpperCase() + '** ' + row.key + ' — ' + row.reason + (row.path ? ' (' + row.path + ')' : ''))
    }
    lines.push('', '--- check output ---')
    lines.push('checked=' + report.check.checked + ' passed=' + report.check.passed + ' failed=' + report.check.failed)
    lines.push('result=' + (report.check.ok ? 'PASS' : 'FAIL') + ' scope=known-stop-gates-only importability=not-required')
  }
  return lines.join('\n')
}

export function parseReplayPackReadinessArgs(argv) {
  const options = { root: '.zc', check: false, json: false }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--check') options.check = true
    else if (arg === '--json') options.json = true
    else if (arg === '--root') {
      const value = argv[++index]
      if (!value) throw new Error('--root 需要目录')
      options.root = value
    } else throw new Error('未知参数: ' + arg + '\n' + USAGE)
  }
  return options
}

export function mainReplayPackReadiness(argv, options) {
  const args = parseReplayPackReadinessArgs(argv)
  const root = resolve(options.cwd ?? process.cwd(), args.root)
  const report = createReplayPackReadinessReport({
    root,
    baseDir: basename(root) === '.zc' ? dirname(root) : root,
    adapterApi: options.adapterApi,
    check: args.check,
    requireAllKnownGates: true,
  })
  const output = args.json ? JSON.stringify(report, null, 2) : formatReplayPackReadinessMarkdown(report)
  ;(options.write ?? (value => console.log(value)))(output)
  return args.check && !report.check.ok ? 1 : 0
}
