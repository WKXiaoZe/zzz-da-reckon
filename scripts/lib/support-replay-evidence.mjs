/**
 * 青衣 / 扳机 / 耀嘉音的实战证据翻译。
 * 只归并日志已有字段；observed 与 derived 分列，缺失不补零、after-only 不冒充当局夹证。
 */

export function decodeSupportTable(table) {
  if (!table || !Array.isArray(table.columns) || !Array.isArray(table.rows)) return []
  return table.rows.map(row => Object.fromEntries(table.columns.map((column, index) => {
    const values = table.values?.[column]
    const cell = row[index]
    return [column, Array.isArray(values) && values.length > 0 ? values[cell] : cell]
  })))
}

function timeOf(row) {
  return Number(row.time_s ?? row.start_s ?? 0)
}
function byTime(rows) {
  return [...rows].sort((a, b) => timeOf(a) - timeOf(b))
}
function involvesMove(row, moveId) {
  return String(row.skill_id) === moveId || String(row.other_skills ?? '').includes(moveId)
}
function saveView(candidate, buildSha) {
  if (!candidate) return null
  return {
    path: candidate.path,
    sha256: candidate.sha256,
    observedAt: new Date(candidate.mtimeMs).toISOString(),
    matchesBuild: candidate.sha256 === buildSha,
  }
}

// @fact engine:replay/存档夹证 口径: 前后最近存档都与buildSource同哈希才bracketed_identical；仅战后同哈希为after_only且consistentWithBattle=false | 据 buildSource+本地备份@2026-12-03 | 验 src/scripts/__tests__/supportReplayEvidence.test.ts#存档夹证 | 锚 scripts/lib/support-replay-evidence.mjs#deriveBuildEvidence | 信 确认
// ⟳复核: 采集端提供可信存档事件时间或新的夹证状态时重对 | 到期 2027-06-30
export function deriveBuildEvidence(log, saveCandidates = []) {
  const members = decodeSupportTable(log.build)
  const discs = decodeSupportTable(log.buildDiscs)
  const subs = decodeSupportTable(log.buildDiscSubs)
  const source = log.buildSource ?? {}
  const buildSha = String(source.sha256 ?? '')
  const start = Date.parse(source.alignment?.captureStart ?? '')
  const end = Date.parse(source.alignment?.captureEnd ?? '')
  const candidates = saveCandidates
    .filter(row => Number.isFinite(row.mtimeMs) && row.sha256)
    .sort((a, b) => a.mtimeMs - b.mtimeMs)
  const beforeRows = Number.isFinite(start) ? candidates.filter(row => row.mtimeMs <= start) : []
  const afterRows = Number.isFinite(end) ? candidates.filter(row => row.mtimeMs >= end) : []
  const before = beforeRows.at(-1) ?? null
  const after = afterRows[0] ?? null
  const beforeMatch = before?.sha256 === buildSha
  const afterMatch = after?.sha256 === buildSha
  const originalProven = source.alignment?.consistentWithBattle === true && String(source.alignment?.status ?? '').includes('bracket')
  const status = originalProven || (beforeMatch && afterMatch) ? 'bracketed-identical' : afterMatch ? 'after_only' : beforeMatch ? 'before_only' : 'unproven'
  return {
    restoredMembers: members.length,
    discRows: discs.length,
    discSubRows: subs.length,
    contentState: members.length > 0 && discs.length === members.length * 6 && subs.length === members.length * 24 ? 'restored' : 'partial',
    sourceSha256: buildSha || null,
    alignment: {
      status,
      consistentWithBattle: status === 'bracketed-identical',
      before: saveView(before, buildSha),
      after: saveView(after, buildSha),
      reason: status === 'bracketed-identical' ? 'identical save snapshots bracket the battle' : status === 'after_only' ? 'only the nearest after-battle save matches buildSource' : status === 'before_only' ? 'only the nearest before-battle save matches buildSource' : 'no identical save snapshots bracket the battle',
    },
  }
}

export function deriveQingyiReplayEvidence(log) {
  const build = decodeSupportTable(log.build).find(row => row.member === 'Qingyi' || String(row.agent_id) === '1251')
  const cinemaLevel = build && Number.isFinite(Number(build.cinema_level)) ? Number(build.cinema_level) : null
  const c4Eligible = cinemaLevel === null ? null : cinemaLevel >= 4
  const resources = decodeSupportTable(log.resourceEvents).filter(row => row.member === 'Qingyi')
  const shields = decodeSupportTable(log.buffSpans).filter(row => row.holder === 'Qingyi' && String(row.buff).startsWith('HPShieldModifier'))
  const spiritSpans = decodeSupportTable(log.buffSpans).filter(row => row.holder === 'Qingyi' && String(row.buff).includes('Modifier_SpiritEnhance'))
  const spiritSpends = resources.filter(row => row.resource === 'QingYi_Spirit' && Number(row.change) < 0)
  const energy = resources.filter(row => row.resource === 'Energy' && Number(row.change) === 5)
  const matched = energy.map(event => {
    const shield = shields.find(row => Math.abs(Number(row.start_s) - Number(event.time_s)) <= 0.002)
    return { time_s: Number(event.time_s), change: 5, shieldMatched: Boolean(shield) }
  })
  return {
    cinemaLevel,
    c4Eligible,
    spiritSpendCount: spiritSpends.length,
    spiritSpendTimes: spiritSpends.map(row => Number(row.time_s)),
    spiritSpanCount: spiritSpans.length,
    shieldEventCount: shields.length,
    shieldEventTimes: shields.map(row => Number(row.start_s)),
    c4EnergyEventCount: c4Eligible === false ? 0 : energy.length,
    c4EnergyTotal: c4Eligible === false ? 0 : energy.length * 5,
    c4ShieldMatchedCount: c4Eligible === false ? 0 : matched.filter(row => row.shieldMatched).length,
    c4UnmatchedEnergyTimes: c4Eligible === false ? [] : matched.filter(row => !row.shieldMatched).map(row => row.time_s),
  }
}

function paidCastGroups(events, casts, moveId) {
  const used = new Set()
  const groups = events.map(event => {
    const t = Number(event.time_s)
    const matches = casts.map((row, index) => ({ row, index })).filter(({ row, index }) => {
      const rt = Number(row.time_s)
      return !used.has(index) && rt >= t - 0.1 && rt <= t + 0.7
    })
    for (const { index } of matches) used.add(index)
    return {
      time_s: t,
      castCount: matches.length,
      castTimes: matches.map(({ row }) => Number(row.time_s)),
      fusedCastCount: matches.filter(({ row }) => String(row.skill_id) !== moveId).length,
    }
  })
  return { groups, unassignedCastTimes: casts.filter((_, index) => !used.has(index)).map(row => Number(row.time_s)) }
}

// @fact engine:replay/辅助事件归并 口径: 扳机绝意负事件是付费触发账；skill_id与other_skills合并才是cast参与账，免费额度由自身强特×4+终结×6推导，cast缺失不补满 | 据 原文+Battle40@2026-12-03 | 验 src/scripts/__tests__/supportReplayEvidence.test.ts#辅助实战锚 | 锚 scripts/lib/support-replay-evidence.mjs#deriveTriggerReplayEvidence | 信 确认
// ⟳复核: 采集端提供显式trigger/cast父子ID或发现other_skills语义漂移时重对 | 到期 2027-06-30
export function deriveTriggerReplayEvidence(log) {
  const build = decodeSupportTable(log.build).find(row => row.member === 'Trigger' || String(row.agent_id) === '1361')
  const cinemaLevel = build && Number.isFinite(Number(build.cinema_level)) ? Number(build.cinema_level) : null
  const c6Eligible = cinemaLevel === null ? null : cinemaLevel >= 6
  const allCasts = decodeSupportTable(log.casts).filter(row => row.member === 'Trigger')
  const resources = decodeSupportTable(log.resourceEvents).filter(row => row.member === 'Trigger' && row.resource === 'Trigger_Spirit')
  const normalPaid = byTime(resources.filter(row => Number(row.change) === -3))
  const hellPaid = byTime(resources.filter(row => Number(row.change) === -5))
  const normalCasts = byTime(allCasts.filter(row => involvesMove(row, '1361008')))
  const hellCasts = byTime(allCasts.filter(row => involvesMove(row, '1361020')))
  const freeCasts = allCasts.filter(row => involvesMove(row, '1361021'))
  const ownExCount = allCasts.filter(row => String(row.skill_id) === '1361010').length
  const ownUltimateCount = allCasts.filter(row => String(row.skill_id) === '1361014').length
  const freeGranted = ownExCount * 4 + ownUltimateCount * 6
  const spiritSpent = -resources.filter(row => Number(row.change) < 0).reduce((sum, row) => sum + Number(row.change), 0)
  const normal = paidCastGroups(normalPaid, normalCasts, '1361008')
  return {
    cinemaLevel,
    c6Eligible,
    spiritSpent,
    c6ShotCount: c6Eligible === false ? 0 : 5 + Math.floor(spiritSpent / 25),
    paidNormalCount: normalPaid.length,
    normalCastInvolvements: normalCasts.length,
    expectedNormalShotCasts: normalPaid.length * 2,
    missingNormalShotCasts: normalPaid.length * 2 - normalCasts.length,
    unmatchedPaidNormalTimes: normal.groups.filter(row => row.castCount === 0).map(row => row.time_s),
    unassignedNormalCastTimes: normal.unassignedCastTimes,
    paidHellCount: hellPaid.length,
    hellCastInvolvements: hellCasts.length,
    missingHellCasts: hellPaid.length - hellCasts.length,
    hellTimingAssociation: 'unresolved_variable_delay',
    ownExCount,
    ownUltimateCount,
    freeGranted,
    freeCastInvolvements: freeCasts.length,
    expectedFreeShotCasts: freeGranted * 2,
    missingFreeShotCasts: freeGranted * 2 - freeCasts.length,
    normalGroups: normal.groups,
    castAccounting: 'observed casts include primary skill_id and fused other_skills; missing casts are not synthesized',
  }
}

export function deriveYaojiayinReplayEvidence(log) {
  const paid = byTime(decodeSupportTable(log.resourceEvents).filter(row => row.member === 'Astra Yao' && row.resource === 'Energy' && Number(row.change) === -25))
  const build = decodeSupportTable(log.build).find(row => row.member === 'Astra Yao' || String(row.agent_id) === '1311')
  const cinemaLevel = build && Number.isFinite(Number(build.cinema_level)) ? Number(build.cinema_level) : null
  const c6Eligible = cinemaLevel === null ? null : cinemaLevel >= 6
  if (c6Eligible === false) {
    return { cinemaLevel, c6Eligible, paidEventCount: paid.length, selectedEventCount: 0, capriccioHitCount: 0, matchedEventCount: 0, unmatchedHitTimes: [], selectedEvents: [], cooldownSeconds: 10, initialWaitSeconds: 0 }
  }
  const selected = []
  let last = -Infinity
  for (const row of paid) {
    const t = Number(row.time_s)
    if (t + 1e-9 >= last + 10) {
      selected.push(t)
      last = t
    }
  }
  const hits = byTime(decodeSupportTable(log.hits).filter(row => String(row.skill_id) === '1311004' && (String(row.damage_owner_id) === '1311' || row.attacker === 'Astra Yao')))
  const used = new Set()
  const selectedEvents = selected.map(t => {
    const index = hits.findIndex((row, i) => !used.has(i) && Number(row.time_s) >= t - 0.05 && Number(row.time_s) <= t + 3)
    if (index >= 0) used.add(index)
    const hit = index >= 0 ? hits[index] : null
    return { paidTime: t, hitTime: hit ? Number(hit.time_s) : null, hitDelay: hit ? Number(hit.time_s) - t : null }
  })
  return {
    cinemaLevel,
    c6Eligible,
    paidEventCount: paid.length,
    selectedEventCount: selected.length,
    capriccioHitCount: hits.length,
    matchedEventCount: selectedEvents.filter(row => row.hitTime !== null).length,
    unmatchedHitTimes: hits.filter((_, index) => !used.has(index)).map(row => Number(row.time_s)),
    selectedEvents,
    cooldownSeconds: 10,
    initialWaitSeconds: 0,
  }
}

export function deriveSupportReplayEvidence(log, saveCandidates = []) {
  return {
    format: 'support-replay-evidence/1',
    build: deriveBuildEvidence(log, saveCandidates),
    qingyi: deriveQingyiReplayEvidence(log),
    trigger: deriveTriggerReplayEvidence(log),
    yaojiayin: deriveYaojiayinReplayEvidence(log),
  }
}
