#!/usr/bin/env node
// @zc-candidate holdout-move-residual-evidence
/**
 * Four-agent replay discovery and frozen residual accounting.
 * build presence and five-source event presence are deliberately separate.
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import * as supportEvidence from './lib/support-replay-evidence.mjs'
import { pathToFileURL } from 'node:url'
import {
  decodeSupportTable,
  deriveSupportReplayEvidence,
} from './lib/support-replay-evidence.mjs'

const AGENTS = Object.freeze({
  '1251': { name: 'Qingyi' },
  '1311': { name: 'Astra Yao' },
  '1361': { name: 'Trigger' },
  '1671': { name: 'Secilia' },
})
const AGENT_IDS = Object.keys(AGENTS)
const SECILIA_CAST_MOVE_IDS = new Set([
  '1671011', '1671012', '1671014',
  '1671006', '1671007', '1671008', '1671009', '1671025',
])
const SECILIA_HIT_MOVE_IDS = new Set(SECILIA_CAST_MOVE_IDS)
const SECILIA_COOP_MOVE_IDS = ['1671006', '1671007', '1671008', '1671009', '1671025']
const SKILL_TOKEN_RE = /(?<!\d)\d{7}(?!\d)/g

function tableAvailable(log, key) {
  return Boolean(log?.[key] && Array.isArray(log[key].columns) && Array.isArray(log[key].rows))
}
function rows(log, key) {
  return tableAvailable(log, key) ? decodeSupportTable(log[key]) : []
}
function aliasMatch(value, agentId) {
  const text = String(value ?? '').trim().toLowerCase()
  const alias = AGENTS[agentId].name.toLowerCase()
  return text === alias || text.startsWith(alias + ' ') || text.startsWith(alias + '(')
}
function skillTokens(value) {
  if (Array.isArray(value)) return [...new Set(value.flatMap(skillTokens))]
  if (typeof value === 'number') {
    const text = String(value)
    return /^\d{7}$/.test(text) ? [text] : []
  }
  if (typeof value !== 'string') return []
  return [...new Set(value.match(SKILL_TOKEN_RE) ?? [])]
}
function primarySkillId(row) {
  return skillTokens(row?.skill_id)[0] ?? null
}
function fusedSkillIds(row) {
  return skillTokens(row?.other_skills)
}
function castMoveBelongs(agentId, moveId) {
  if (!moveId || !moveId.startsWith(agentId)) return false
  return agentId !== '1671' || SECILIA_CAST_MOVE_IDS.has(moveId)
}
function castMoveEvidence(row, agentId) {
  const primary = primarySkillId(row)
  const fused = fusedSkillIds(row)
  const ids = []
  if (castMoveBelongs(agentId, primary)) ids.push(primary)
  for (const moveId of fused) {
    if (castMoveBelongs(agentId, moveId) && !ids.includes(moveId)) ids.push(moveId)
  }
  return { primary: castMoveBelongs(agentId, primary) ? primary : null, fused: fused.filter(id => castMoveBelongs(agentId, id)), ids }
}
function seciliaHitEntities(hitRows) {
  const entities = new Set()
  for (const row of hitRows) {
    const moveId = primarySkillId(row)
    const attacker = String(row?.attacker ?? '')
    const knownMove = Boolean(moveId && SECILIA_HIT_MOVE_IDS.has(moveId))
    const tagged = String(row?.attack_tags ?? '').toLowerCase().includes('secilia')
    if (attacker && (String(row?.damage_owner_id ?? '') === '1671' || knownMove || tagged || aliasMatch(attacker, '1671'))) {
      entities.add(attacker)
    }
  }
  return entities
}
function hitBelongs(row, agentId, seciliaEntities = new Set()) {
  const owner = String(row?.damage_owner_id ?? '')
  if (owner === agentId) return true
  const attacker = aliasMatch(row?.attacker, agentId)
  const moveId = primarySkillId(row)
  const prefixed = Boolean(moveId?.startsWith(agentId))
  if (agentId === '1671') {
    if (moveId && SECILIA_HIT_MOVE_IDS.has(moveId)) return true
    const tagged = String(row?.attack_tags ?? '').toLowerCase().includes('secilia')
    if (tagged || attacker) return prefixed
    const entity = String(row?.attacker ?? '')
    return prefixed && Boolean(entity) && seciliaEntities.has(entity)
  }
  return attacker || prefixed
}
function sourceEvidence(inputRows, predicate, identifiers) {
  const matched = inputRows.filter(predicate)
  return { count: matched.length, identifiers: identifiers(matched) }
}
function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort()
}

// @fact engine:replay/四人五源角色发现 口径: build/casts/resourceEvents/hits/buffSpans取并集；buildListed与事件存在分列，casts member不定身份，缺表不补0 | 据 主代理盘点修正@2026-12-03 | 验 src/scripts/__tests__/fourAgentFidelity.test.ts#four-agent discovery | 锚 scripts/replay-four-agent-fidelity.mjs#discover | 信 确认
// ⟳复核: decoder提供统一entity→agent映射或casts身份字段变化时重对 | 到期 2027-06-30
/** Discover target agents from build/casts/resources/hits/buffSpans, never from build alone. */
export function discover(log) {
  const build = rows(log, 'build')
  const casts = rows(log, 'casts')
  const resources = rows(log, 'resourceEvents')
  const hits = rows(log, 'hits')
  const seciliaEntities = seciliaHitEntities(hits)
  const buffs = rows(log, 'buffSpans')
  const agents = {}
  for (const agentId of AGENT_IDS) {
    const sources = {
      build: sourceEvidence(build, row => String(row.agent_id ?? '') === agentId || aliasMatch(row.member, agentId),
        matched => uniqueSorted(matched.map(row => String(row.agent_id ?? row.member ?? '')))),
      casts: sourceEvidence(casts, row => castMoveEvidence(row, agentId).ids.length > 0,
        matched => uniqueSorted(matched.flatMap(row => castMoveEvidence(row, agentId).ids))),
      resourceEvents: sourceEvidence(resources, row => aliasMatch(row.member, agentId),
        matched => uniqueSorted(matched.map(row => String(row.member ?? '')))),
      hits: sourceEvidence(hits, row => hitBelongs(row, agentId, seciliaEntities),
        matched => uniqueSorted(matched.flatMap(row => [primarySkillId(row), String(row.damage_owner_id ?? ''), String(row.attacker ?? '')]))),
      buffSpans: sourceEvidence(buffs, row => aliasMatch(row.holder, agentId),
        matched => uniqueSorted(matched.map(row => String(row.holder ?? '')))),
    }
    const present = Object.values(sources).some(source => source.count > 0)
    const buildListed = sources.build.count > 0
    agents[agentId] = {
      name: AGENTS[agentId].name,
      present,
      buildListed,
      eventPresence: Object.entries(sources).filter(([key]) => key !== 'build').some(([, source]) => source.count > 0),
      evidenceOnly: present && !buildListed,
      sources,
    }
  }
  const presentAgents = AGENT_IDS.filter(id => agents[id].present)
  const missingFromBuild = presentAgents.filter(id => !agents[id].buildListed)
  return {
    format: 'four-agent-discovery/1',
    identityPolicy: 'build agent_id/member; casts bounded skill tokens only; resource member, hit owner/attacker/skill, buff holder; Secilia known move or entity cross-check',
    agents,
    buildIntegrity: {
      scope: 'four-target-agents',
      status: missingFromBuild.length > 0 ? 'partial-event-roster' : presentAgents.length > 0 ? 'event-roster-covered' : 'unknown',
      missingFromBuild,
      note: 'This is target-agent evidence coverage, not proof that the game roster was complete.',
    },
  }
}

function finiteNumber(value) {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}
function observedHitDamage(row) {
  for (const key of ['damage_unrounded', 'damage_final', 'damage']) {
    const value = finiteNumber(row?.[key])
    if (value !== null) return { value, basis: key }
  }
  return { value: null, basis: null }
}
function emptyMove(moveId) {
  return {
    skillId: moveId,
    castCount: 0,
    fusedCastInvolvementCount: 0,
    castInvolvementCount: 0,
    hitCount: 0,
    observedDamage: null,
    damageObservationCount: 0,
    missingDamageHitCount: 0,
    observedDamageBasis: [],
  }
}

/** Cast rows, fused cast involvements, hit rows and observed hit damage remain distinct. */
export function collectMoveDistribution(log, agentId, presence) {
  const castsAvailable = tableAvailable(log, 'casts')
  const hitsAvailable = tableAvailable(log, 'hits')
  if (!presence?.present) {
    return { status: 'unavailable', castsAvailable, hitsAvailable, castRows: null, hitRows: null, observedDamage: null, moves: null }
  }
  const castRows = rows(log, 'casts').filter(row => castMoveEvidence(row, agentId).ids.length > 0)
  const allHits = rows(log, 'hits')
  const seciliaEntities = seciliaHitEntities(allHits)
  const hitRows = allHits.filter(row => hitBelongs(row, agentId, seciliaEntities))
  const moves = new Map()
  const getMove = moveId => {
    const key = moveId ?? 'unknown'
    if (!moves.has(key)) moves.set(key, emptyMove(moveId))
    return moves.get(key)
  }
  for (const row of castRows) {
    const evidence = castMoveEvidence(row, agentId)
    const involved = new Set()
    if (evidence.primary) {
      getMove(evidence.primary).castCount += 1
      involved.add(evidence.primary)
    }
    for (const moveId of evidence.fused) {
      const move = getMove(moveId)
      move.fusedCastInvolvementCount += 1
      involved.add(moveId)
    }
    for (const moveId of involved) getMove(moveId).castInvolvementCount += 1
  }
  let totalDamage = null
  const totalBasis = new Set()
  for (const row of hitRows) {
    const move = getMove(primarySkillId(row))
    move.hitCount += 1
    const damage = observedHitDamage(row)
    if (damage.value === null) {
      move.missingDamageHitCount += 1
      continue
    }
    move.damageObservationCount += 1
    move.observedDamage = (move.observedDamage ?? 0) + damage.value
    if (!move.observedDamageBasis.includes(damage.basis)) move.observedDamageBasis.push(damage.basis)
    totalDamage = (totalDamage ?? 0) + damage.value
    totalBasis.add(damage.basis)
  }
  const outputMoves = [...moves.values()].sort((a, b) => String(a.skillId).localeCompare(String(b.skillId)))
  if (!castsAvailable) {
    for (const move of outputMoves) {
      move.castCount = null
      move.fusedCastInvolvementCount = null
      move.castInvolvementCount = null
    }
  }
  if (!hitsAvailable) {
    for (const move of outputMoves) {
      move.hitCount = null
      move.observedDamage = null
      move.damageObservationCount = null
      move.missingDamageHitCount = null
      move.observedDamageBasis = []
    }
  }
  return {
    status: 'observed',
    castsAvailable,
    hitsAvailable,
    castRows: castsAvailable ? castRows.length : null,
    hitRows: hitsAvailable ? hitRows.length : null,
    observedDamage: hitsAvailable ? totalDamage : null,
    observedDamageBasis: [...totalBasis].sort(),
    damageSemantics: 'damage_unrounded, then damage_final, then damage; null when no hit has numeric damage',
    moves: outputMoves,
  }
}
function moveAt(distribution, moveId) {
  return distribution.moves?.find(row => row.skillId === moveId) ?? null
}
function castInvolvement(distribution, moveId) {
  return moveAt(distribution, moveId)?.castInvolvementCount ?? (distribution.castsAvailable ? 0 : null)
}
function primaryCastCount(distribution, moveId) {
  return moveAt(distribution, moveId)?.castCount ?? (distribution.castsAvailable ? 0 : null)
}
function hitCount(distribution, moveId) {
  return moveAt(distribution, moveId)?.hitCount ?? (distribution.hitsAvailable ? 0 : null)
}
function residual(observed, predicted) {
  return observed === null || predicted === null ? null : observed - predicted
}
function mechanism(id, kind, observed, predicted, classification, formula, errorSource, falsificationCondition, extra = {}) {
  return {
    id, kind, observed, predicted, residual: residual(observed, predicted), classification,
    predictionFormula: formula, errorSource, falsificationCondition, ...extra,
  }
}
function absentMechanisms(agentId) {
  return [mechanism(
    agentId + '.evidence', 'unresolved', null, null, 'observation',
    'five-source discovery', 'No target-agent evidence in this log; this says nothing about other logs.',
    'Any bounded build/cast/resource/hit/buff evidence for this agent.',
  )]
}

/** Frozen C6 rule: first paid event immediately, then a strict 10 second gate. */
export function predictAstraC6PaidTimes(times, cinemaLevel) {
  if (!Number.isFinite(Number(cinemaLevel)) || Number(cinemaLevel) < 6) return []
  const selected = []
  let last = -Infinity
  for (const value of [...times].map(Number).filter(Number.isFinite).sort((a, b) => a - b)) {
    if (value + 1e-9 >= last + 10) {
      selected.push(value)
      last = value
    }
  }
  return selected
}
function resourceSummary(resourceRows) {
  const result = {}
  for (const name of ['Energy', 'Decibels', 'Note', 'BackUp_Note']) {
    const selected = resourceRows.filter(row => String(row.resource) === name)
    const balances = selected.map(row => finiteNumber(row.balance_after)).filter(value => value !== null)
    const changes = selected.map(row => finiteNumber(row.change)).filter(value => value !== null)
    result[name] = selected.length === 0 ? null : {
      rowCount: selected.length,
      positiveTotal: changes.length > 0 ? changes.filter(value => value > 0).reduce((sum, value) => sum + value, 0) : null,
      negativeTotal: changes.length > 0 ? changes.filter(value => value < 0).reduce((sum, value) => sum + value, 0) : null,
      minBalanceAfter: balances.length > 0 ? Math.min(...balances) : null,
      maxBalanceAfter: balances.length > 0 ? Math.max(...balances) : null,
    }
  }
  return result
}

function qingyiMechanisms(support, distribution, present) {
  if (!present) return absentMechanisms('1251')
  const cinema = support.qingyi.cinemaLevel
  const eligible = support.qingyi.c4Eligible
  const unknownCinema = cinema === null
  const observed = unknownCinema ? null : support.qingyi.c4EnergyEventCount
  const predicted = eligible === false ? 0 : null
  return [
    mechanism('1251.c4EnergyEvents', eligible === false ? 'exact' : 'approximate', observed, predicted, 'environment',
      eligible === false ? 'C4 absent => 0' : 'production opportunityCap × effectiveRefreshCoverage × 5 energy; no independent per-event prediction',
      'Old-shield existence and exact enter/exit Flashvolt state are not independently observed; coverage is a per-battle approximation.',
      'Explicit C4 shield-refresh events contradict the matched energy events or a same-fixture state replay.',
      { observedEnergy: unknownCinema ? null : support.qingyi.c4EnergyTotal, shieldMatchedCount: unknownCinema ? null : support.qingyi.c4ShieldMatchedCount }),
    mechanism('1251.voltageSpends', 'approximate', support.qingyi.spiritSpendCount, null, 'observation',
      'production two Zuihua rounds per stun with loop/coverage approximation', 'Stun count and allocation loop are not a same-fixture timeline prediction.',
      'A complete same-fixture stun/Flashvolt timeline contradicts the aggregate spend accounting.',
      { spiritSpanCount: support.qingyi.spiritSpanCount, castRows: distribution.castRows }),
  ]
}
function triggerMechanisms(log, support, distribution, present, parentLineage) {
  if (!present) return absentMechanisms('1361')
  const resources = rows(log, 'resourceEvents').filter(row => aliasMatch(row.member, '1361') && String(row.resource) === 'Trigger_Spirit')
  const paidNormal = tableAvailable(log, 'resourceEvents') ? resources.filter(row => Number(row.change) === -3).length : null
  const paidHell = tableAvailable(log, 'resourceEvents') ? resources.filter(row => Number(row.change) === -5).length : null
  const ownEx = primaryCastCount(distribution, '1361010')
  const ownUltimate = primaryCastCount(distribution, '1361014')
  const normalObserved = castInvolvement(distribution, '1361008')
  const hellObserved = castInvolvement(distribution, '1361020')
  const freeObserved = castInvolvement(distribution, '1361021')
  const normalPredicted = paidNormal === null ? null : paidNormal * 2
  const hellPredicted = paidHell
  const freePredicted = ownEx === null || ownUltimate === null ? null : ownEx * 4 * 2 + ownUltimate * 6 * 2
  const spent = resources.length > 0 ? -resources.filter(row => Number(row.change) < 0).reduce((sum, row) => sum + Number(row.change), 0) : null
  const cinema = support.trigger.cinemaLevel
  const c6Predicted = cinema === null ? null : cinema >= 6 && spent !== null ? 5 + Math.floor(spent / 25) : cinema < 6 ? 0 : null
  const countClass = observed => observed === null ? 'observation' : 'mechanic'
  return [
    mechanism('1361.normalCastInvolvements', 'derived', normalObserved, normalPredicted, countClass(normalObserved),
      'count(Trigger_Spirit change=-3) × 2', 'Cast participation combines primary skill_id and bounded other_skills tokens; missing casts are not synthesized.',
      'Residual != 0 freezes a discrepancy; observation and mechanic remain candidates without parent IDs.',
      { candidateClassifications: ['observation', 'mechanic'], paidEvents: paidNormal }),
    mechanism('1361.hellCastInvolvements', 'derived', hellObserved, hellPredicted, countClass(hellObserved),
      'count(Trigger_Spirit change=-5) × 1', 'Hell timing has variable delay; count residual alone cannot separate logger loss from mechanism error.',
      'Residual != 0; explicit trigger/cast parent IDs are required for timing closure.',
      { candidateClassifications: ['observation', 'clock', 'mechanic'], paidEvents: paidHell, timing: 'unresolved_variable_delay' }),
    mechanism('1361.freeCastInvolvements', 'derived', freeObserved, freePredicted, countClass(freeObserved),
      'primaryCast(1361010) × 4 × 2 + primaryCast(1361014) × 6 × 2', 'Free grants derive only from own primary EX/ultimate casts; missing 1361021 participation stays a residual.',
      'Residual != 0; no post-hoc multiplier adjustment is allowed.',
      { candidateClassifications: ['observation', 'mechanic'], ownEx, ownUltimate }),
    mechanism('1361.explicitParentLineage', parentLineage?.classification === 'exact' ? 'exact' : 'unresolved', null, null, parentLineage ? 'observation' : 'implementation',
      'stable trigger_event_id/cast_event_id + parent_trigger_id + same owner_entity; time proximity remains approximate',
      parentLineage ? 'Exact linked counts are separate from raw cast involvements; missing/duplicate/orphan keys keep linked totals and residuals null.' : 'The lineage decoder export is unavailable at this revision.',
      'Any exact total produced from time_s, hit_split, missing keys, duplicate keys or owner mismatch falsifies this ledger.',
      { normal: parentLineage?.normal ?? null, hell: parentLineage?.hell ?? null, free: parentLineage?.free ?? null, candidateClassifications: ['observation', 'implementation'] }),
    mechanism('1361.c6ArmorPiercingShots', 'unresolved', null, c6Predicted, 'observation',
      cinema >= 6 ? '5 + floor(total negative Trigger_Spirit / 25)' : 'C6 absent => 0',
      '1361_c6_armor_piercing is a production synthetic row, not an observed log skill_id; inventory overflow and 0.2s CD are approximated.',
      'A real bullet event stream with initial inventory and spend/gain parent IDs.',
      { spiritSpent: spent, productionDerivedCount: support.trigger.c6ShotCount }),
  ]
}
function astraMechanisms(log, support, distribution, present) {
  if (!present) return absentMechanisms('1311')
  const cinema = support.yaojiayin.cinemaLevel
  const paidTimes = rows(log, 'resourceEvents')
    .filter(row => aliasMatch(row.member, '1311') && String(row.resource) === 'Energy' && Number(row.change) === -25)
    .map(row => Number(row.time_s)).filter(Number.isFinite)
  const predictedTimes = predictAstraC6PaidTimes(paidTimes, cinema)
  const predicted = cinema === null ? null : predictedTimes.length
  const observed = cinema === null ? null : cinema >= 6 ? support.yaojiayin.capriccioHitCount : 0
  const rawHits = hitCount(distribution, '1311004')
  return [
    mechanism('1311.c6CapriccioHits', cinema < 6 ? 'exact' : 'derived', observed, predicted, cinema < 6 ? 'mechanic' : 'clock',
      cinema < 6 ? 'C3/C4/C5 have no C6 capriccio => 0' : 'first -25 paid event immediately; then t >= lastSelected + 10s',
      cinema < 6 ? 'C6 eligibility is exact; ordinary 1311004 hits are reported separately and are not C6 evidence.' : 'Paid events are a proxy for precise-support opportunities; animation delay and hit association remain separate.',
      cinema < 6 ? 'An independently C6-attributed hit at C3 would falsify eligibility; ordinary 1311004 does not.' : 'First event not selected, sub-10s repeat, >=10s eligible event skipped, or hit-count residual.',
      { paidEventCount: tableAvailable(log, 'resourceEvents') ? paidTimes.length : null, predictedPaidTimes: cinema >= 6 ? predictedTimes : [], matchedHitCount: cinema >= 6 ? support.yaojiayin.matchedEventCount : 0 }),
    mechanism('1311.raw1311004Hits', 'unresolved', rawHits, null, 'observation',
      'raw move distribution only; no C6 attribution at C3', 'skill_id=1311004 alone does not prove C6 provenance.',
      'A mechanism_id/owner branch that independently identifies C6 provenance.',
      { note: 'This row prevents the C3 zero-C6 prediction from erasing ordinary observed hits.' }),
  ]
}
function attachedMarker(row, marker) {
  return String(row?.attached_this_tick ?? '').split(';').map(value => value.trim()).includes(marker)
}

/**
 * Approximate Note-source diagnostic: +2 groups carrying both EX01 and NoteAdd
 * modifiers are candidates only, never stable source/parent linkage. Same-time
 * Note+/BackUp- rows are internal restores. Other positive writes stay unknown.
 */
function seciliaNoteSourceEvidence(log, resources) {
  if (!tableAvailable(log, 'resourceEvents')) {
    return { status: 'unresolved', reason: 'resourceEvents table missing', externalPositiveTotal: null }
  }
  const numericRows = resources.filter(row => ['Note', 'BackUp_Note'].includes(String(row.resource)) && finiteNumber(row.change) !== null)
  const backUpNegative = resources.filter(row => row.resource === 'BackUp_Note' && Number(row.change) < 0)
  const external = []
  let restoreExcludedPositiveTotal = 0
  for (const row of numericRows.filter(row => Number(row.change) > 0)) {
    const isRestore = row.resource === 'Note' && backUpNegative.some(other =>
      Math.abs(Number(other.time_s) - Number(row.time_s)) <= 1e-9
      && Number(other.change) === -Number(row.change))
    if (isRestore) restoreExcludedPositiveTotal += Number(row.change)
    else external.push(row)
  }
  const groups = new Map()
  for (const row of external) {
    const key = String(row.resource) + '@' + String(row.time_s)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  const ex1Groups = []
  const unattributedRows = []
  for (const grouped of groups.values()) {
    const amount = grouped.reduce((sum, row) => sum + Number(row.change), 0)
    const hasEx = grouped.some(row => attachedMarker(row, 'Secilia_ExSp_EnhancedActive_Modifier'))
    const hasNoteAdd = grouped.some(row => attachedMarker(row, 'Secilia_UniqueSkill_NoteAddModifier'))
    if (amount === 2 && hasEx && hasNoteAdd) {
      ex1Groups.push({
        time_s: finiteNumber(grouped[0].time_s), resource: String(grouped[0].resource), amount,
        rowCount: grouped.length, evidence: 'Secilia_ExSp_EnhancedActive_Modifier + Secilia_UniqueSkill_NoteAddModifier',
      })
    } else unattributedRows.push(...grouped)
  }
  const externalPositiveTotal = numericRows.length > 0
    ? external.reduce((sum, row) => sum + Number(row.change), 0)
    : null
  const ex1Observed = ex1Groups.length > 0
    ? ex1Groups.reduce((sum, row) => sum + row.amount, 0)
    : null
  const unattributedPositiveTotal = externalPositiveTotal === null
    ? null
    : unattributedRows.reduce((sum, row) => sum + Number(row.change), 0)
  const markerCoverageComplete = external.length > 0 && unattributedRows.length === 0 && ex1Groups.length > 0
  return {
    status: ex1Groups.length > 0 ? 'approximate' : 'unresolved',
    scope: 'positive Note/BackUp_Note writes; same-time Note+/BackUp- restores excluded; no total-based allocation',
    externalPositiveTotal,
    restoreExcludedPositiveTotal: numericRows.length > 0 ? restoreExcludedPositiveTotal : null,
    markerCoverageComplete,
    ex1: {
      observed: ex1Observed,
      predicted: null,
      residual: null,
      classification: 'approximate',
      basis: 'attached modifiers are diagnostic only; stable resource_source_event_id is required for exact source closure',
      sourceGroupCount: ex1Groups.length,
      groups: ex1Groups,
    },
    unattributedPositiveTotal,
    unattributedRowCount: numericRows.length > 0 ? unattributedRows.length : null,
    unattributedTimes: [...new Set(unattributedRows.map(row => finiteNumber(row.time_s)).filter(value => value !== null))].sort((a, b) => a - b),
    limits: 'Paired EX01/NoteAdd modifier groups are approximate candidates, not exact provenance; all source predictions/residuals stay null without stable IDs.',
  }
}

function seciliaMechanisms(log, support, distribution, present) {
  if (!present) return absentMechanisms('1671')
  const rawEx = castInvolvement(distribution, '1671011')
  const rawFollow = castInvolvement(distribution, '1671014')
  const castObservationMissing = !distribution.castsAvailable
    || ((distribution.hitRows ?? 0) > 0 && distribution.castRows === 0)
  const ex = castObservationMissing ? null : rawEx
  const follow = castObservationMissing ? null : rawFollow
  const coopRawHitRows = SECILIA_COOP_MOVE_IDS.map(id => hitCount(distribution, id))
  const predictedChances = castObservationMissing || ex === null ? null : ex * 2
  const opportunity = support.secilia.opportunityPool
  const observedChances = castObservationMissing ? null : opportunity.derived.chancePoolConsumed
  const resources = rows(log, 'resourceEvents').filter(row => aliasMatch(row.member, '1671'))
  const summary = resourceSummary(resources)
  const maxNote = summary.Note?.maxBalanceAfter ?? null
  const notePositive = summary.Note?.positiveTotal ?? null
  const noteSources = seciliaNoteSourceEvidence(log, resources)
  const segmentEvidence = support.secilia.segmentEvidence ?? null
  return [
    mechanism('1671.cooperativeChances', castObservationMissing ? 'unresolved' : 'approximate', observedChances, predictedChances, 'observation',
      'predicted full=2 × EX01 cast involvement; observed=1671014 + explicit coop segment casts; raw hit rows are not segments; hit-proven agent with zero related casts => all null',
      'Full consumption is approximate; a negative observed-predicted residual can be unused chances. Raw hit rows never substitute for missing casts or segment counts.',
      'Only explicit consumption > 2 × EX01 (residual > 0) falsifies the source; raw hit rows and missing casts cannot falsify the mechanic.',
      { candidateClassifications: ['observation', 'mechanic'], castObservation: castObservationMissing ? 'missing' : 'available', observedCastRows: distribution.castRows, rawExCastInvolvements: rawEx, rawFollowCastInvolvements: rawFollow, exCastInvolvements: ex, followCastInvolvements: follow, coopRawHitRows: Object.fromEntries(SECILIA_COOP_MOVE_IDS.map((id, index) => [id, coopRawHitRows[index]])), rawCoopCastInvolvements: opportunity.observed.coopByMoveId, provableCoopSegmentGroups: segmentEvidence?.segments?.provableSegmentGroups ?? null, explicitOpportunityLineage: segmentEvidence?.opportunity ?? null, supportGrantedMinusConsumed: opportunity.derived.signedResidual, residualMeaning: 'observed-predicted; null without explicit casts; negative values allow unused chances, positive values falsify the source' }),
    mechanism('1671.noteActiveBalanceModel', 'derived', maxNote, 6, 'observation',
      'max(Note.balance_after) <= 6; residual=max-6; overflow to BackUp_Note is separate',
      'B9/B10 show Note reaching 6 then BackUp_Note writes. Six is derived from overflow behavior, not a directly observed hard MaxNote; attacker_stats and MaxNote are unobserved.',
      'residual > 0 falsifies the derived active-Note cap or field mapping; true hard cap >6 remains unknown and BackUp_Note is excluded.',
      { candidateClassifications: ['observation', 'mechanic'], residualMeaning: '<=0 satisfies the derived active-Note bound, not an exact hard-cap observation', calibration: 'B9/B10 Note max=6; BackUp_Note max=1/4; production cap=5 falsified before holdout' }),
    mechanism('1671.noteSourceAttribution', 'unresolved', notePositive, null, 'observation',
      'paired EX01/NoteAdd modifier groups are approximate diagnostics only; exact source closure requires stable resource_source_event_id; other sources need explicit evidence',
      'Unmarked positive writes and BackUp_Note semantics stay unresolved; same-time dual-pool restores are excluded; raw hit rows are not segment counts.',
      'Only a stable-ID source ledger can be checked exactly; modifier candidates and unattributed writes prohibit total-based closure.',
      { seciliaResources: summary, noteSourceLedger: noteSources, explicitResourceSources: segmentEvidence?.resources ?? null }),
  ]
}

function summarizeHitPrediction(prediction) {
  const hits = Array.isArray(prediction?.hits) ? prediction.hits : null
  const observedFinalHitCount = hits === null ? null
    : hits.filter(row => finiteNumber(row?.observed?.final) !== null).length
  const predictedHitCount = hits === null ? null
    : hits.filter(row => finiteNumber(row?.predicted?.final) !== null).length
  const accepted = prediction?.eligible === true && hits !== null && hits.length > 0
    && observedFinalHitCount === hits.length && predictedHitCount === hits.length
  return {
    eligible: prediction?.eligible === true,
    accepted,
    observedHitCount: hits?.length ?? null,
    observedFinalHitCount,
    predictedHitCount,
    predictedDamage: accepted
      ? hits.reduce((sum, row) => sum + Number(row.predicted.final), 0)
      : null,
    failedGates: (prediction?.eligibility?.failedGates ?? []).map(row => row.id),
    reason: accepted
      ? 'Eligible same-fixture owned hits all have numeric per-hit predictions; their sum is derived, never a global-fit coefficient.'
      : 'Missing fixture, eligibility, owned hits, or any numeric observed/predicted per-hit value keeps predictedDamage null.',
  }
}

// @fact engine:replay/四人残差与伤害门 口径: residual=observed-predicted；缺观测为null，Secilia只报raw hit rows不当段数/cast；无同夹具逐击预测时predictedDamage=null，非bracketed存档禁伤验 | 据 主代理预审与留出纪律@2026-12-03 | 验 src/scripts/__tests__/fourAgentFidelity.test.ts#four-agent fidelity | 锚 scripts/replay-four-agent-fidelity.mjs#analyzeFourAgentFidelity | 信 确认
// ⟳复核: 采集显式coop段账/父子ID或同夹具引擎预测接入时重对 | 到期 2027-06-30
export function analyzeFourAgentFidelity(log, options = {}) {
  const support = deriveSupportReplayEvidence(log, options.saveCandidates ?? [])
  const triggerParentLineage = typeof supportEvidence.deriveTriggerCastParentEvidence === 'function'
    ? supportEvidence.deriveTriggerCastParentEvidence(log)
    : null
  const discovery = discover(log)
  const agents = {}
  for (const agentId of AGENT_IDS) {
    const presence = discovery.agents[agentId]
    const moveDistribution = collectMoveDistribution(log, agentId, presence)
    const hitPrediction = presence.present ? options.hitPredictions?.[agentId] ?? null : null
    const hitPredictionGate = summarizeHitPrediction(hitPrediction)
    let mechanisms
    if (agentId === '1251') mechanisms = qingyiMechanisms(support, moveDistribution, presence.present)
    else if (agentId === '1361') mechanisms = triggerMechanisms(log, support, moveDistribution, presence.present, triggerParentLineage)
    else if (agentId === '1311') mechanisms = astraMechanisms(log, support, moveDistribution, presence.present)
    else mechanisms = seciliaMechanisms(log, support, moveDistribution, presence.present)
    if (presence.present) {
      const buildStatus = support.build.alignment.status
      const predictedDamage = hitPredictionGate.predictedDamage
      mechanisms.push(mechanism(agentId + '.observedDamage', hitPredictionGate.accepted ? 'derived' : 'unresolved', moveDistribution.observedDamage, predictedDamage,
        hitPredictionGate.accepted ? 'implementation' : buildStatus === 'bracketed-identical' ? 'implementation' : 'environment',
        hitPredictionGate.accepted
          ? 'sum of eligible same-fixture per-hit predicted.final values; individual hit rows remain authoritative'
          : 'no fully eligible same-fixture per-hit prediction set => predictedDamage=null',
        hitPredictionGate.reason,
        'Provide an eligible engine prediction for every owned hit from the exact same fixture; missing hits or values prohibit acceptance.',
        { predictedDamage, hitPredictionGate, candidateClassifications: ['environment', 'implementation'] }))
    }
    agents[agentId] = { ...presence, moveDistribution, hitPrediction, hitPredictionGate, mechanisms }
  }
  const presentAgentIds = AGENT_IDS.filter(agentId => discovery.agents[agentId].present)
  const damageAllowed = presentAgentIds.length > 0
    && presentAgentIds.every(agentId => agents[agentId].hitPredictionGate.accepted)
  return {
    format: 'four-agent-fidelity/1',
    source: options.source ?? null,
    predictionFreeze: 'docs/replay-reports/four-agent-fidelity.md (Trigger/Astra and Secilia frozen sections)',
    residualConvention: 'observed - predicted; null means unknown, never zero-filled',
    build: support.build,
    discovery,
    damageAcceptance: {
      allowed: damageAllowed,
      predictedDamage: null,
      perAgent: Object.fromEntries(presentAgentIds.map(agentId => [agentId, agents[agentId].hitPredictionGate])),
      reason: damageAllowed
        ? 'Every present target agent has a fully eligible per-hit prediction set; no team-total residual is used for acceptance.'
        : 'At least one present target lacks a fully eligible per-hit prediction set; after_only/unproven builds and missing hit values keep acceptance closed.',
    },
    agents,
  }
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}
function saveCandidate(path) {
  return { path, sha256: sha256(path), mtimeMs: statSync(path).mtimeMs }
}
function collectSaveCandidates(root) {
  const files = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.startsWith('USD_')) files.push(join(root, entry.name))
  }
  const backupDir = join(root, 'backups')
  try {
    for (const entry of readdirSync(backupDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.startsWith('USD_') && entry.name.endsWith('.bin')) files.push(join(backupDir, entry.name))
    }
  } catch { /* Current saves remain usable when backups do not exist. */ }
  return files.map(saveCandidate)
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (invoked) {
  const args = process.argv.slice(2)
  const input = args[0]
  if (!input) {
    console.error('usage: node scripts/replay-four-agent-fidelity.mjs <combat-log.json> [--save-dir dir] [--hit-fixture per-agent-inputs.json]')
    process.exit(2)
  }
  const saveDirIndex = args.indexOf('--save-dir')
  const saveDir = saveDirIndex >= 0 ? args[saveDirIndex + 1] : process.env.COMBAT_SAVE_DIR || '/mnt/f/3.2/remielle/Persistent/LocalStorage'
  let saveCandidates = []
  try { saveCandidates = collectSaveCandidates(saveDir) } catch { /* Mechanism evidence survives missing saves. */ }
  const source = resolve(input)
  const log = JSON.parse(readFileSync(source, 'utf8'))
  const hitPredictions = {}
  const hitFixtureIndex = args.indexOf('--hit-fixture')
  if (hitFixtureIndex >= 0) {
    const hitFixturePath = args[hitFixtureIndex + 1]
    if (!hitFixturePath) {
      console.error('--hit-fixture requires a per-agent JSON input path')
      process.exit(2)
    }
    const fixture = JSON.parse(readFileSync(resolve(hitFixturePath), 'utf8'))
    let predictor = null
    let importError = null
    try {
      ;({ predictFourAgentHits: predictor } = await import('./lib/four-agent-hit-prediction.mjs'))
    } catch (error) {
      importError = error
    }
    for (const agentId of AGENT_IDS) {
      const fixtureInput = fixture[agentId]
      if (!fixtureInput) continue
      if (!predictor) {
        hitPredictions[agentId] = {
          eligible: false, predictedDamage: null, hits: [],
          eligibility: { failedGates: [{ id: 'implementation.hitPredictorImport', category: 'implementation', reason: String(importError?.message ?? importError) }] },
        }
        continue
      }
      const { dependencies, ...inputFields } = fixtureInput
      try {
        hitPredictions[agentId] = predictor({
          ...inputFields,
          targetAgentId: agentId,
          battle: inputFields.battle ?? log.battle ?? null,
          logSha256: inputFields.logSha256 ?? sha256(source),
          raw: log,
        }, dependencies ?? {})
      } catch (error) {
        hitPredictions[agentId] = {
          eligible: false, predictedDamage: null, hits: [],
          eligibility: { failedGates: [{ id: 'implementation.hitPredictor', category: 'implementation', reason: String(error?.message ?? error) }] },
        }
      }
    }
  }
  const result = analyzeFourAgentFidelity(log, { saveCandidates, source, hitPredictions })
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
}
