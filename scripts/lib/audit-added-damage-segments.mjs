#!/usr/bin/env node
/**
 * added_damage 尾段 / 状态拆段只读审计。
 * 不把 Σhit_split<1、多状态键或 added_damage 本身当作错误。只有 canonical 同 cast
 * 窗内证明尾段与其它段落入不同状态组、当前组只覆盖严格子集、且存在整招
 * result.perDamage（single-hit 桥公开为 enginePerRowCall）时，才判不可比。
 */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { boolState, buildAttackerIdentityResolver, decodeTable, loadSource } from './single-hit-reconcile.mjs'

export const FORMAT = 'added-damage-segments/1'
export const CLASSIFICATIONS = Object.freeze(['no-added', 'added-but-comparable', 'state-split-incomparable', 'insufficient-evidence'])
const EPS = 1e-8
const STATE_FIELDS = ['crit', 'stunned', 'stunMultiplier', 'effectiveDefense', 'defMultiplier', 'damageBonusMultiplier', 'damageTakenMultiplier', 'resistanceMultiplier', 'finalMultiplier', 'critMultiplier']
const finite = value => value !== null && value !== '' && Number.isFinite(Number(value))
const number = value => Number(value)
const close = (a, b) => Math.abs(Number(a) - Number(b)) <= EPS * Math.max(1, Math.abs(Number(a)), Math.abs(Number(b)))
const sum = (rows, field) => rows.reduce((total, row) => total + Number(row[field] ?? 0), 0)
const normalizePath = value => String(value).replaceAll('\\', '/').replace(/^\.\//, '')
const sha256 = value => createHash('sha256').update(value).digest('hex')

function stateOfHit(hit) {
  const crit = boolState(hit.crit ?? hit.crit_raw)
  const stunned = boolState(hit.during_stun)
  if (crit === null || stunned === null) return null
  const required = ['effective_def', 'def_multiplier', 'dmg_bonus_multiplier', 'dmg_taken_multiplier', 'res_multiplier', 'final_multiplier']
  if (required.some(key => !finite(hit[key]))) return null
  if ((stunned && !finite(hit.stun_multiplier)) || (crit && !finite(hit.crit_multiplier))) return null
  return {
    crit, stunned,
    stunMultiplier: stunned ? number(hit.stun_multiplier) : null,
    effectiveDefense: number(hit.effective_def), defMultiplier: number(hit.def_multiplier),
    damageBonusMultiplier: number(hit.dmg_bonus_multiplier), damageTakenMultiplier: number(hit.dmg_taken_multiplier),
    resistanceMultiplier: number(hit.res_multiplier), finalMultiplier: number(hit.final_multiplier),
    critMultiplier: crit ? number(hit.crit_multiplier) : null,
  }
}
function sameState(a, b) { return b && STATE_FIELDS.every(field => a?.[field] === b[field]) }
function directEligible(hit) {
  if (!finite(hit.damage) || number(hit.damage) <= 0 || !finite(hit.hit_split) || number(hit.hit_split) <= 0) return false
  if (hit.anomaly_proficiency_multiplier != null || hit.anomaly_dmg_multiplier != null || hit.level_multiplier != null) return false
  const unsupported = ['sheer_dmg_multiplier', 'sharp_dmg_multiplier', 'laceration_multiplier', 'windswept_taken_multiplier', 'buddy_damage_multiplier']
  return !unsupported.some(key => finite(hit[key]) && Math.abs(number(hit[key]) - 1) > 1e-9) && stateOfHit(hit) !== null
}
function ownerOf(hit, resolveAttacker) {
  return hit.damage_owner_id != null && hit.damage_owner_id !== '' ? String(hit.damage_owner_id) : resolveAttacker(hit.attacker).agentId
}
function locator(hit, officialGroupPath = null) {
  return {
    rawIndex: Number.isInteger(hit.__index) ? hit.__index : null,
    resultSeq: finite(hit.result_seq) ? number(hit.result_seq) : null,
    timeS: finite(hit.time_s) ? number(hit.time_s) : null,
    crit: boolState(hit.crit ?? hit.crit_raw), stunned: boolState(hit.during_stun),
    stateKey: JSON.stringify(stateOfHit(hit)), damage: number(hit.damage), hitSplit: number(hit.hit_split),
    addedDamage: hit.added_damage == null ? null : number(hit.added_damage), officialGroupPath,
  }
}
function validLocator(row) { return Number.isInteger(row.rawIndex) && row.rawIndex >= 0 && Number.isFinite(row.resultSeq) && Number.isFinite(row.timeS) }

function preliminaryWindows(rows) {
  const windows = []
  let current = []
  let split = 0
  const closeWindow = () => { if (current.length) windows.push({ rows: current, splitSum: split }); current = []; split = 0 }
  for (const row of rows) {
    const value = Number(row.hit_split)
    if (current.length && split + value > 1 + EPS) closeWindow()
    current.push(row)
    split += value
    if (Math.abs(split - 1) <= EPS) closeWindow()
  }
  closeWindow()
  return windows
}
const signatureOf = rows => rows.map(row => Number(Number(row.hit_split).toFixed(8))).join(',')
function matchesSignature(rows, start, signature) {
  return start + signature.length <= rows.length && signature.every((value, offset) => close(rows[start + offset].hit_split, value))
}

/** 至少两个同形完整窗才可作 canonical；缺 cast id 时不靠同刻猜 cast。 */
export function buildCanonicalWindows(rows) {
  const ordered = [...rows].sort((a, b) => Number(a.time_s) - Number(b.time_s) || Number(a.result_seq) - Number(b.result_seq) || Number(a.__index) - Number(b.__index))
  const preliminary = preliminaryWindows(ordered)
  const counts = new Map()
  for (const window of preliminary) {
    if (Math.abs(window.splitSum - 1) > EPS) continue
    const key = signatureOf(window.rows)
    const entry = counts.get(key) ?? { key, count: 0, signature: key.split(',').map(Number) }
    entry.count++
    counts.set(key, entry)
  }
  const candidates = [...counts.values()].sort((a, b) => b.count - a.count || b.signature.length - a.signature.length || a.key.localeCompare(b.key))
  const canonical = candidates[0]?.count >= 2 ? candidates[0] : null
  if (!canonical) return {
    signature: null, signatureSupport: candidates[0]?.count ?? 0,
    windows: preliminary.map((window, index) => ({ window: index + 1, canonical: false, splitSum: window.splitSum, rows: window.rows })),
  }
  const windows = []
  let unmatched = []
  const closeUnmatched = () => {
    if (unmatched.length) windows.push({ canonical: false, splitSum: sum(unmatched, 'hit_split'), rows: unmatched })
    unmatched = []
  }
  let index = 0
  while (index < ordered.length) {
    if (matchesSignature(ordered, index, canonical.signature)) {
      closeUnmatched()
      const rows = ordered.slice(index, index + canonical.signature.length)
      windows.push({ canonical: true, splitSum: sum(rows, 'hit_split'), rows })
      index += canonical.signature.length
    } else unmatched.push(ordered[index++])
  }
  closeUnmatched()
  return { signature: canonical.signature, signatureSupport: canonical.count, windows: windows.map((window, windowIndex) => ({ ...window, window: windowIndex + 1 })) }
}

function makeWindowEvidence(window, own, groupByRawIndex) {
  const ownIndices = new Set(own.map(row => row.__index))
  const rows = window.rows.map(row => locator(row, groupByRawIndex.get(row.__index)?.officialJsonPath ?? null))
  const ownRows = rows.filter(row => ownIndices.has(row.rawIndex))
  const complementaryRows = rows.filter(row => !ownIndices.has(row.rawIndex))
  const finalRow = rows.at(-1) ?? null
  const addedTail = finalRow && Number(finalRow.addedDamage) > 0 ? [finalRow] : []
  const ownSplit = sum(ownRows, 'hitSplit')
  const totalSplit = sum(rows, 'hitSplit')
  const stateKeys = [...new Set(rows.map(row => row.stateKey))].sort()
  const crossStateAddedTail = window.canonical && addedTail.length > 0 && stateKeys.length > 1 && complementaryRows.length > 0 && ownSplit < totalSplit - EPS
  return {
    window: window.window, canonical: window.canonical, splitSum: window.splitSum, ownSplit,
    complementarySplit: sum(complementaryRows, 'hitSplit'), stateKeys, ownRows, complementaryRows, addedTailRows: addedTail,
    crossStateAddedTail, fullSingleGroupCoverage: complementaryRows.length === 0 && ownRows.length === rows.length,
  }
}
function groupDamageMismatch(group, rows) {
  return rows.length !== Number(group.n) || !close(sum(rows, 'damage'), Number(group.damage)) || !close(sum(rows, 'hit_split'), Number(group.rowCalls))
}

/** 纯审计入口：只读正式报告与对应 raw，不调用引擎、不重写 single-hit 报告。 */
export function auditSingleHitReport({ report, raw, reportPath = '<memory>', rawPath = '<memory>' }) {
  const decoded = decodeTable(raw.hits).map((hit, index) => ({ ...hit, __index: index }))
  const resolveAttacker = buildAttackerIdentityResolver(raw)
  const groups = report.groups.map((group, index) => ({ ...group, officialJsonPath: '$.groups[' + index + ']' }))
  const evidenceErrors = []
  const moveDiagnostics = []
  const auditedGroups = []
  const moveKeys = [...new Set(groups.map(group => group.agentId + '|' + group.moveId))].sort()
  for (const moveKey of moveKeys) {
    const moveGroups = groups.filter(group => group.agentId + '|' + group.moveId === moveKey)
    const { agentId, moveId } = moveGroups[0]
    const owned = decoded.filter(hit => String(hit.skill_id ?? '') === String(moveId) && String(ownerOf(hit, resolveAttacker) ?? '') === String(agentId))
    const eligible = owned.filter(directEligible)
    const memberships = moveGroups.map(group => ({ group, rows: eligible.filter(hit => sameState(group.state, stateOfHit(hit))) }))
    const groupByRawIndex = new Map()
    for (const membership of memberships) for (const row of membership.rows) {
      if (groupByRawIndex.has(row.__index)) evidenceErrors.push(reportPath + ' ' + membership.group.officialJsonPath + ': rawIndex=' + row.__index + ' 重复入组')
      groupByRawIndex.set(row.__index, membership.group)
    }
    const unmappedRows = eligible.filter(row => !groupByRawIndex.has(row.__index)).map(row => locator(row))
    if (unmappedRows.length) evidenceErrors.push(reportPath + ' ' + moveKey + ': ' + unmappedRows.length + ' 条 eligible raw 未映射到正式状态组')
    const canonical = buildCanonicalWindows(eligible)
    moveDiagnostics.push({
      agentId, moveId, rawRows: owned.length, eligibleRows: eligible.length,
      canonicalSignature: canonical.signature, canonicalSignatureSupport: canonical.signatureSupport,
      canonicalWindows: canonical.windows.filter(window => window.canonical).length,
      noncanonicalWindows: canonical.windows.filter(window => !window.canonical).length, unmappedRows,
    })
    for (const { group, rows } of memberships) {
      const label = reportPath + ' ' + group.officialJsonPath
      const ownRows = rows.map(row => locator(row, group.officialJsonPath))
      const badRows = ownRows.filter(row => !validLocator(row))
      if (badRows.length) evidenceErrors.push(label + ': ' + badRows.length + ' 条 raw 行缺 rawIndex/result_seq/time_s')
      if (groupDamageMismatch(group, rows)) evidenceErrors.push(label + ': raw n/damage/Σhit_split 与正式组不一致')
      const perDamage = Number.isFinite(group.enginePerRowCall) ? Number(group.enginePerRowCall) : null
      if (group.gap === 'engine-direct-row-count=0' && (perDamage !== null || Number.isFinite(group.ratio))) evidenceErrors.push(label + ': direct-row=0 却携带 perDamage/ratio')
      if (Number.isFinite(group.ratio) && perDamage !== null && Number(group.rowCalls) > 0) {
        const recomputed = perDamage / (Number(group.damage) / Number(group.rowCalls))
        if (!close(recomputed, group.ratio)) evidenceErrors.push(label + ': ratio 与 perDamage/(damage/Σhit_split) 不一致')
      }
      const own = new Set(rows.map(row => row.__index))
      const touched = canonical.windows.filter(window => window.rows.some(row => own.has(row.__index)))
      const windows = touched.map(window => makeWindowEvidence(window, rows, groupByRawIndex))
      const addedRows = windows.flatMap(window => [...window.ownRows, ...window.complementaryRows]).filter(row => Number(row.addedDamage) > 0)
      const uniqueAdded = [...new Map(addedRows.map(row => [row.rawIndex, row])).values()]
      const addedCandidate = uniqueAdded.length > 0
      const crossStateTailEvidence = windows.filter(window => window.crossStateAddedTail)
      const noncanonicalWindows = windows.filter(window => !window.canonical || Math.abs(window.splitSum - 1) > EPS)
      const allFullSingleGroup = windows.length > 0 && windows.every(window => window.fullSingleGroupCoverage)
      const reasons = []
      let classification
      if (!rows.length) { classification = 'insufficient-evidence'; reasons.push('no-raw-group-rows') }
      else if (!addedCandidate) { classification = 'no-added'; reasons.push('no-added-in-touched-windows') }
      else if (noncanonicalWindows.length || canonical.signature === null) { classification = 'insufficient-evidence'; reasons.push('noncanonical-or-incomplete-window') }
      else if (perDamage === null || !Number.isFinite(group.ratio)) { classification = 'insufficient-evidence'; reasons.push('missing-finite-result-per-damage') }
      else if (crossStateTailEvidence.length) { classification = 'state-split-incomparable'; reasons.push('same-cast-cross-state-added-tail-and-strict-subset-normalization') }
      else if (allFullSingleGroup) { classification = 'added-but-comparable'; reasons.push('full-canonical-cast-single-state-and-added-in-same-normalization') }
      else { classification = 'insufficient-evidence'; reasons.push('added-present-but-cross-group-normalization-unproven') }
      if (classification === 'state-split-incomparable' && !crossStateTailEvidence.length) evidenceErrors.push(label + ': 不可比分类缺 added 尾段跨状态证据')
      auditedGroups.push({
        reportPath: normalizePath(reportPath), rawPath: normalizePath(rawPath), officialJsonPath: group.officialJsonPath, key: group.key,
        agentId: String(group.agentId), moveId: String(group.moveId), crit: group.state.crit, stunned: group.state.stunned, stateKey: group.stateKey,
        classification, reasons, addedCandidate, status: group.status, gap: group.gap ?? null,
        n: rows.length, damage: sum(rows, 'damage'), hitSplit: sum(rows, 'hit_split'),
        realPerRowCall: rows.length && sum(rows, 'hit_split') > 0 ? sum(rows, 'damage') / sum(rows, 'hit_split') : null,
        resultPerDamageRange: { min: perDamage, max: perDamage }, reportedRatio: Number.isFinite(group.ratio) ? Number(group.ratio) : null,
        frontRows: ownRows.filter(row => !(Number(row.addedDamage) > 0)), ownAddedRows: ownRows.filter(row => Number(row.addedDamage) > 0), addedRows: uniqueAdded,
        windows,
        crossStateTailEvidence: crossStateTailEvidence.map(window => ({ window: window.window, ownSplit: window.ownSplit, totalSplit: window.splitSum, addedTailRows: window.addedTailRows, complementaryRows: window.complementaryRows })),
        moveStateCount: moveGroups.length,
      })
    }
  }
  return {
    reportPath: normalizePath(reportPath), rawPath: normalizePath(rawPath), source: report.source,
    agents: [...new Set(auditedGroups.map(group => group.agentId))].sort(), groupCount: auditedGroups.length,
    addedCandidates: auditedGroups.filter(group => group.addedCandidate).length,
    classificationCounts: Object.fromEntries(CLASSIFICATIONS.map(kind => [kind, auditedGroups.filter(group => group.classification === kind).length])),
    evidenceErrors, moveDiagnostics, groups: auditedGroups,
  }
}

function counterexamples(groups) {
  return {
    partialSplitNotIncomparable: groups.filter(group => group.hitSplit < 1 - EPS && group.classification !== 'state-split-incomparable').length,
    multiStateAddedNotIncomparable: groups.filter(group => group.addedCandidate && group.moveStateCount > 1 && group.classification !== 'state-split-incomparable').length,
    fullSplitSingleStateNotComparable: groups.filter(group => group.addedCandidate && Math.abs(group.hitSplit - 1) <= EPS && group.moveStateCount === 1 && group.classification !== 'added-but-comparable').length,
    addedWithoutFiniteRatio: groups.filter(group => group.addedCandidate && group.resultPerDamageRange.min === null).length,
    directRowZeroExcluded: groups.filter(group => group.gap === 'engine-direct-row-count=0').length,
    noncanonicalAddedCandidates: groups.filter(group => group.addedCandidate && group.reasons.includes('noncanonical-or-incomplete-window')).length,
  }
}
function summarizeAgents(reports) {
  const groups = reports.flatMap(report => report.groups)
  return [...new Set(groups.map(group => group.agentId))].sort().map(agentId => {
    const own = groups.filter(group => group.agentId === agentId)
    return {
      agentId, groups: own.length, addedCandidates: own.filter(group => group.addedCandidate).length,
      incomparable: own.filter(group => group.classification === 'state-split-incomparable').length,
      classificationCounts: Object.fromEntries(CLASSIFICATIONS.map(kind => [kind, own.filter(group => group.classification === kind).length])),
    }
  })
}
function moveSummary(groups, addedOnly) {
  const keys = [...new Set(groups.filter(group => !addedOnly || group.addedCandidate).map(group => group.agentId + '|' + group.moveId))].sort()
  return keys.map(key => {
    const own = groups.filter(group => group.agentId + '|' + group.moveId === key)
    return {
      agentId: own[0].agentId, moveId: own[0].moveId, reports: [...new Set(own.map(group => group.reportPath))].sort(), groups: own.length,
      addedCandidates: own.filter(group => group.addedCandidate).length,
      incomparable: own.filter(group => group.classification === 'state-split-incomparable').length,
      insufficientEvidence: own.filter(group => group.classification === 'insufficient-evidence').length,
      comparable: own.filter(group => group.classification === 'added-but-comparable').length,
    }
  })
}

export function runAddedDamageAudit(options = {}) {
  const root = resolve(options.root ?? '.')
  const reconcileDir = join(root, '.zc/reconcile')
  const reportPaths = readdirSync(reconcileDir).filter(file => file.endsWith('.single-hit.json')).sort().map(file => join(reconcileDir, file))
  const sourceCache = new Map()
  const inputs = []
  const reports = []
  const loadErrors = []
  for (const reportPath of reportPaths) {
    const relativeReport = normalizePath(join('.zc/reconcile', basename(reportPath)))
    const reportText = readFileSync(reportPath, 'utf8')
    const report = JSON.parse(reportText)
    let source
    try {
      const cacheKey = report.mode + '\0' + report.source
      if (!sourceCache.has(cacheKey)) {
        const loaded = loadSource(report.mode === 'battle' ? { battle: report.source } : { pack: resolve(root, report.source) })
        sourceCache.set(cacheKey, { ...loaded, text: readFileSync(loaded.rawPath, 'utf8') })
      }
      source = sourceCache.get(cacheKey)
    } catch (error) {
      loadErrors.push({ reportPath: relativeReport, error: error instanceof Error ? error.message : String(error) })
      continue
    }
    inputs.push({ reportPath: relativeReport, reportSha256: sha256(reportText), rawPath: normalizePath(source.rawPath), rawSha256: sha256(source.text) })
    reports.push(auditSingleHitReport({ report, raw: source.raw, reportPath: relativeReport, rawPath: source.rawPath }))
  }
  const groups = reports.flatMap(report => report.groups)
  const zhaoEvidence = JSON.parse(readFileSync(join(reconcileDir, 'zhao-1341008-attribution.json'), 'utf8'))
  const audit = {
    format: FORMAT,
    scope: {
      reportCount: reportPaths.length, auditedReportCount: reports.length, loadErrors,
      agentsScanned: summarizeAgents(reports).length, groups: groups.length,
      addedCandidates: groups.filter(group => group.addedCandidate).length,
      incomparable: groups.filter(group => group.classification === 'state-split-incomparable').length,
    },
    classificationCounts: Object.fromEntries(CLASSIFICATIONS.map(kind => [kind, groups.filter(group => group.classification === kind).length])),
    counterexampleDefinitions: {
      partialSplitNotIncomparable: 'Σhit_split<1 但未判不可比；部分 hit 天然 rowCalls<1，筛查条件不是充分条件。',
      multiStateAddedNotIncomparable: 'added 候选且同 move 多状态组但未判不可比；多状态键不是充分条件。',
      fullSplitSingleStateNotComparable: 'added 候选、Σhit_split≈1、单状态仍未判可比；缺 perDamage 或 canonical 证据时不晋升。',
      addedWithoutFiniteRatio: 'added 候选但无 finite result.perDamage/ratio；不计算比值。',
      directRowZeroExcluded: 'engine-direct-row-count=0 组；全部禁止凑比值。',
      noncanonicalAddedCandidates: 'added 候选触及非 canonical/不完整窗；保留证据不足。',
    },
    counterexamples: counterexamples(groups), agents: summarizeAgents(reports),
    addedCandidateMoves: moveSummary(groups, true), affectedMoves: moveSummary(groups, false).filter(move => move.incomparable > 0),
    inputs, reports,
  }
  audit.check = checkAddedDamageAudit(audit, zhaoEvidence)
  return audit
}

/** 固定 1341008 机器回归 + 全部行定位/尾段证据门；只读，不随实测改预期。 */
export function checkAddedDamageAudit(audit, zhaoEvidence) {
  const failures = []
  const byIdentity = new Map()
  for (const report of audit.reports) {
    for (const error of report.evidenceErrors) failures.push(error)
    for (const group of report.groups) {
      byIdentity.set(group.reportPath + ' ' + group.officialJsonPath + ' ' + group.key, group)
      if (group.classification === 'state-split-incomparable') {
        if (group.resultPerDamageRange.min === null || group.reportedRatio === null) failures.push(group.reportPath + group.officialJsonPath + ': 不可比组缺 finite perDamage/ratio')
        if (!group.crossStateTailEvidence.length) failures.push(group.reportPath + group.officialJsonPath + ': 不可比组缺同 cast added 尾段证据')
        if (group.windows.some(window => [...window.ownRows, ...window.complementaryRows].some(row => !validLocator(row)))) failures.push(group.reportPath + group.officialJsonPath + ': 不可比组有坏 raw 行定位')
      }
    }
  }
  for (const error of audit.scope.loadErrors) failures.push(error.reportPath + ': ' + error.error)
  const known = []
  for (const scene of zhaoEvidence.scenes ?? []) {
    const officialPath = normalizePath(scene.officialPath)
    const reconcileMarker = '.zc/reconcile/'
    const reportPath = officialPath.includes(reconcileMarker)
      ? officialPath.slice(officialPath.indexOf(reconcileMarker))
      : officialPath
    for (const check of scene.checks ?? []) {
      const group = byIdentity.get(reportPath + ' ' + check.officialJsonPath + ' ' + check.key)
      const expected = check.classification === '状态通道' ? 'state-split-incomparable' : 'not-state-split-incomparable'
      const actual = group?.classification ?? 'missing'
      const pass = expected === 'state-split-incomparable' ? actual === expected : actual !== 'state-split-incomparable'
      if (!pass) failures.push(reportPath + check.officialJsonPath + ': 已知 ' + check.classification + ' 未覆盖，actual=' + actual)
      known.push({ scene: scene.id, reportPath, officialJsonPath: check.officialJsonPath, key: check.key, known: check.classification, expected, actual, pass })
    }
  }
  const stateChannels = known.filter(row => row.known === '状态通道' && row.pass)
  const about1102 = []
  for (const report of audit.reports) {
    if (report.reportPath !== '.zc/reconcile/1341-attempt5.single-hit.json') continue
    for (const group of report.groups) {
      if (group.moveId === '1341008' && group.classification === 'state-split-incomparable' && Number(group.reportedRatio) >= 11 && Number(group.reportedRatio) < 11.1
        && group.crossStateTailEvidence.some(window => window.addedTailRows.some(tail => tail.officialGroupPath !== group.officialJsonPath))) {
        about1102.push({ officialJsonPath: group.officialJsonPath, ratio: group.reportedRatio, key: group.key })
      }
    }
  }
  if (stateChannels.length < 14) failures.push('1341008 已知状态通道覆盖 ' + stateChannels.length + '/14')
  if (about1102.length < 2) failures.push('Attempt5 约 11.02 回归覆盖 ' + about1102.length + '/2')
  return {
    ok: failures.length === 0, marker: 'added-damage-segments-check-14-14-2-2',
    expectedStateChannels: 14, coveredStateChannels: stateChannels.length,
    expectedAbout1102: 2, coveredAbout1102: about1102.length, about1102, known, failures,
  }
}

const fmt = value => Number.isFinite(value) ? Number(value).toFixed(6).replace(/0+$/, '').replace(/\.$/, '') : '—'
const rowLocators = rows => rows.map(row => row.rawIndex + '/' + row.resultSeq + '@' + row.timeS).join('<br>') || '—'

export function renderAddedDamageMarkdown(audit) {
  const s = audit.scope
  const c = audit.classificationCounts
  const lines = [
    '# 通用 added_damage 尾段 / 状态拆段审计', '',
    '**口径：只读现有 single-hit JSON 与对应 raw；不把 added_damage、Σhit_split<1 或多状态键本身当作错误。`enginePerRowCall` 在 single-hit 桥中就是 `result.perDamage`；OPEN / direct-row=0 / 无 raw 组不计算比值。**', '',
    '## 扫描与分类计数', '',
    '| 报告 | 角色 | 组 | added 候选 | no-added | added-but-comparable | state-split-incomparable | insufficient-evidence |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    '| 合计（' + s.auditedReportCount + '/' + s.reportCount + '份） | ' + s.agentsScanned + ' | ' + s.groups + ' | ' + s.addedCandidates + ' | ' + c['no-added'] + ' | ' + c['added-but-comparable'] + ' | ' + c['state-split-incomparable'] + ' | ' + c['insufficient-evidence'] + ' |',
    '', '### 每角色', '', '| agentId | 组 | added 候选 | no-added | comparable | incomparable | insufficient |', '|---|---:|---:|---:|---:|---:|---:|',
  ]
  for (const agent of audit.agents) lines.push('| ' + agent.agentId + ' | ' + agent.groups + ' | ' + agent.addedCandidates + ' | ' + agent.classificationCounts['no-added'] + ' | ' + agent.classificationCounts['added-but-comparable'] + ' | ' + agent.classificationCounts['state-split-incomparable'] + ' | ' + agent.classificationCounts['insufficient-evidence'] + ' |')
  lines.push('', '### added 候选 move（含未受影响）', '', '| agent/move | 报告数 | 组 | added 候选 | comparable | incomparable | insufficient |', '|---|---:|---:|---:|---:|---:|---:|')
  for (const move of audit.addedCandidateMoves) lines.push('| ' + move.agentId + '/' + move.moveId + ' | ' + move.reports.length + ' | ' + move.groups + ' | ' + move.addedCandidates + ' | ' + move.comparable + ' | ' + move.incomparable + ' | ' + move.insufficientEvidence + ' |')
  lines.push('', '## 反例计数：筛查条件不是分类充分条件', '', '| 反例 | 数量 | 口径 |', '|---|---:|---|')
  for (const [key, value] of Object.entries(audit.counterexamples)) lines.push('| ' + key + ' | ' + value + ' | ' + audit.counterexampleDefinitions[key] + ' |')
  lines.push('', '## added 候选逐组证据', '', '完整逐窗、前段/尾段与互补 raw 行见 `.zc/reconcile/added-damage-segments.json`；下表保留每个 added 候选组的定位摘要。', '',
    '| 报告/组 | agent/move | crit/stun | stateKey | 分类 | damage / Σhit_split | result.perDamage范围 | ratio | 前段 rawIndex/result_seq@time_s | added 尾段（所在正式组） | 判据 |',
    '|---|---|---|---|---|---:|---:|---:|---|---|---|')
  for (const report of audit.reports) for (const group of report.groups.filter(group => group.addedCandidate)) {
    const tails = group.windows.flatMap(window => window.addedTailRows)
    lines.push('| ' + group.reportPath + ' ' + group.officialJsonPath + ' | ' + group.agentId + '/' + group.moveId + ' | ' + group.crit + '/' + group.stunned + ' | `' + group.stateKey + '` | ' + group.classification + ' | ' + fmt(group.damage) + ' / ' + fmt(group.hitSplit) + ' | ' + fmt(group.resultPerDamageRange.min) + '…' + fmt(group.resultPerDamageRange.max) + ' | ' + fmt(group.reportedRatio) + ' | ' + rowLocators(group.frontRows) + ' | ' + tails.map(row => row.rawIndex + '/' + row.resultSeq + '@' + row.timeS + ' (' + (row.officialGroupPath ?? '未入正式组') + ')').join('<br>') + ' | ' + group.reasons.join(', ') + ' |')
  }
  lines.push('', '## 1341008 固定回归', '',
    '- 已知 14 状态通道覆盖：**' + audit.check.coveredStateChannels + '/14**；Attempt5 约 11.02 且互补 crit 组含 0.30 added 尾段：**' + audit.check.coveredAbout1102 + '/2**。',
    '- `--check` 同时验证全部 raw 行定位、正式组 n/damage/Σhit_split、finite ratio 复算，以及每个不可比组的同 cast 尾段证据；坏定位或缺尾段证据 exit 1。',
    '- B34 触及 0.52 不完整窗的两组保持 insufficient-evidence，不用其它完整窗把它们晋升成状态通道。', '',
    '## 通用单发器是否需改：证据门槛', '',
    '本审计**不直接得出“通用单发器必须改”**。只有同一 raw canonical cast 窗、尾段跨正式状态组、当前组分母为严格子集、整招 result.perDamage 可复算四者同时成立，才构成改“整招 result ÷ 子集归一化”展示/判读口径的证据。',
    '即使满足，也只先证明现有 ratio 的两侧不可比；生产改动还需另证应采用的逐 cast 输入与尾段 added_damage 归属，不能反拟合 added_damage 或把 ratio 直接除常数。',
    'added-but-comparable 要求所有触及窗均为重复 canonical 完整形态、全部 raw 段落在同一状态组且尾段也进入同一分母；Σhit_split≈1 或单状态本身不够。', '',
    '## 机器检查', '', '```text', 'node scripts/audit-added-damage-segments.mjs --check',
    'ok=' + audit.check.ok + ' stateChannels=' + audit.check.coveredStateChannels + '/14 about1102=' + audit.check.coveredAbout1102 + '/2',
    'agents=' + s.agentsScanned + ' groups=' + s.groups + ' addedCandidates=' + s.addedCandidates + ' incomparable=' + s.incomparable, '```', '')
  if (audit.check.failures.length) lines.push('### 失败', '', ...audit.check.failures.map(failure => '- ' + failure), '')
  return lines.join('\n')
}
