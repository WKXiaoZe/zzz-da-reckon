/**
 * 青衣 / 扳机 / 耀嘉音 / 塞西莉亚的实战证据翻译。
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

function hasSupportTable(table) {
  return Boolean(table && Array.isArray(table.columns) && Array.isArray(table.rows))
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function signedResidual(expected, observed) {
  return expected === null || observed === null ? null : expected - observed
}

function cooldownReplay(rows, cooldownSeconds) {
  const selected = []
  const suppressed = []
  let unresolvedTimeCount = 0
  let last = -Infinity
  for (const row of byTime(rows)) {
    const time = numberOrNull(row.time_s ?? row.start_s)
    if (time === null) {
      unresolvedTimeCount += 1
      continue
    }
    if (time + 1e-9 >= last + cooldownSeconds) {
      selected.push({ row, time })
      last = time
    } else {
      suppressed.push({ row, time })
    }
  }
  return { selected, suppressed, unresolvedTimeCount }
}

function evidenceMeta(classification, limits, falsification) {
  return { classification, limits, falsification }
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

// @fact engine:replay/青衣C4事件账 口径: Energy+5与同刻HPShieldModifier是实观候选；首次可选后续10s重放与1+floor((duration-1e-9)/10)机会上限分列，残差不用覆盖率回填 | 据 原文/talent/4+Battle35@2026-12-03·复核@2026-12-03 | 验 src/scripts/__tests__/supportReplayEvidence.test.ts#青衣C4事件与CD分账 | 锚 scripts/lib/support-replay-evidence.mjs#deriveQingyiReplayEvidence | 信 确认
// ⟳复核: 采集端给出旧护盾存续/闪络切换或直接C4机制字段后，重核候选归属与10s上限 | 到期 2027-06-30
export function deriveQingyiReplayEvidence(log) {
  const build = decodeSupportTable(log.build).find(row => row.member === 'Qingyi' || String(row.agent_id) === '1251')
  const cinemaLevel = build && Number.isFinite(Number(build.cinema_level)) ? Number(build.cinema_level) : null
  const c4Eligible = cinemaLevel === null ? null : cinemaLevel >= 4
  const hasResources = hasSupportTable(log.resourceEvents)
  const hasBuffs = hasSupportTable(log.buffSpans)
  const hasC4Tables = hasResources && hasBuffs
  const resources = decodeSupportTable(log.resourceEvents).filter(row => row.member === 'Qingyi')
  const shields = decodeSupportTable(log.buffSpans).filter(row => row.holder === 'Qingyi' && String(row.buff).startsWith('HPShieldModifier'))
  const spiritSpans = decodeSupportTable(log.buffSpans).filter(row => row.holder === 'Qingyi' && String(row.buff).includes('Modifier_SpiritEnhance'))
  const spiritSpends = resources.filter(row => row.resource === 'QingYi_Spirit' && Number(row.change) < 0)
  const energy = resources.filter(row => row.resource === 'Energy' && Number(row.change) === 5)
  const matched = energy.map(event => {
    const shield = shields.find(row => Math.abs(Number(row.start_s) - Number(event.time_s)) <= 0.002)
    return { time_s: Number(event.time_s), change: 5, shieldMatched: Boolean(shield) }
  })
  const observedPairs = matched.filter(row => row.shieldMatched)
  const replay = c4Eligible === null || !hasC4Tables ? null : cooldownReplay(observedPairs, 10)
  const durationSeconds = numberOrNull(log.durationSeconds)
  const opportunityCap = c4Eligible === false ? 0 : c4Eligible === true && durationSeconds !== null
    ? 1 + Math.floor(Math.max(0, durationSeconds - 1e-9) / 10)
    : null
  const c4EnergyEventCount = !hasResources ? null : c4Eligible === false ? 0 : energy.length
  const c4ShieldMatchedCount = !hasC4Tables ? null : c4Eligible === false ? 0 : observedPairs.length
  const c4Status = c4Eligible === null || !hasC4Tables || (c4Eligible === true && durationSeconds === null) ? 'unresolved' : 'derived'
  return {
    cinemaLevel,
    c4Eligible,
    spiritSpendCount: hasResources ? spiritSpends.length : null,
    spiritSpendTimes: hasResources ? spiritSpends.map(row => Number(row.time_s)) : null,
    spiritSpanCount: hasBuffs ? spiritSpans.length : null,
    shieldEventCount: hasBuffs ? shields.length : null,
    shieldEventTimes: hasBuffs ? shields.map(row => Number(row.start_s)) : null,
    c4EnergyEventCount,
    c4EnergyTotal: c4EnergyEventCount === null ? null : c4EnergyEventCount * 5,
    c4ShieldMatchedCount,
    c4UnmatchedEnergyTimes: !hasC4Tables ? null : c4Eligible === false ? [] : matched.filter(row => !row.shieldMatched).map(row => row.time_s),
    c4Ledger: {
      status: c4Status,
      observed: {
        energyPlus5Count: hasResources ? energy.length : null,
        energyPlus5Total: hasResources ? energy.length * 5 : null,
        shieldMatchedCount: hasC4Tables ? observedPairs.length : null,
        shieldMatchedTimes: hasC4Tables ? observedPairs.map(row => row.time_s) : null,
      },
      derived: {
        durationSeconds,
        opportunityCap,
        cooldownSelectedCount: replay ? replay.selected.length : null,
        cooldownSelectedTimes: replay ? replay.selected.map(row => row.time) : null,
        cooldownSuppressedTimes: replay ? replay.suppressed.map(row => row.time) : null,
        unresolvedTimeCount: replay ? replay.unresolvedTimeCount : null,
        observedMinusOpportunity: signedResidual(c4ShieldMatchedCount, opportunityCap),
      },
    },
    classification: 'derived',
    limits: [
      'Energy+5与同刻护盾是exact事件互证，不单独证明旧护盾有效刷新；缺失表为null。',
      '机会上限只由durationSeconds与10s推导；实观候选不反推全局覆盖率。',
      '10s重放只分配已观测候选，被压缩事件保留为suppressed，不删除。',
    ],
    falsification: [
      '同版本出现可独立归属C4且距上一C4不足10s的选中事件，则CD状态机证伪。',
      'durationSeconds或事件时间与日志原表不一致，则实现证伪；observedMinusOpportunity本身不是机制误差。',
    ],
    mechanisms: {
      observation: evidenceMeta(hasC4Tables ? 'exact' : 'unresolved', ['只归并原日志Energy+5与同刻HPShieldModifier。'], ['解码后时点或次数与原表不符即证伪。']),
      cooldown: evidenceMeta(c4Status === 'derived' ? 'derived' : 'unresolved', ['未知命座/时长/事件表时不输出0；机会上限不等于实观。'], ['首个候选未选、10s内重复选或满10s未选即证伪。']),
    },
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

// @fact engine:replay/辅助事件归并 口径: 扳机绝意负事件预测cast参与；skill_id与other_skills合并为实观，免费额度由自身强特×4+终结×6推导；三类signedResidual=预测-实观且缺表为null | 据 原文+Battle40@2026-12-03·复核@2026-12-03 | 验 src/scripts/__tests__/supportReplayEvidence.test.ts#扳机未知与缺表反例 | 锚 scripts/lib/support-replay-evidence.mjs#deriveTriggerReplayEvidence | 信 确认
// ⟳复核: 采集端提供显式trigger/cast父子ID、免费额度事件或发现other_skills语义漂移时重对 | 到期 2027-06-30
export function deriveTriggerReplayEvidence(log) {
  const build = decodeSupportTable(log.build).find(row => row.member === 'Trigger' || String(row.agent_id) === '1361')
  const cinemaLevel = build && Number.isFinite(Number(build.cinema_level)) ? Number(build.cinema_level) : null
  const c6Eligible = cinemaLevel === null ? null : cinemaLevel >= 6
  const hasCasts = hasSupportTable(log.casts)
  const hasResources = hasSupportTable(log.resourceEvents)
  const allCasts = decodeSupportTable(log.casts).filter(row => row.member === 'Trigger')
  const resources = decodeSupportTable(log.resourceEvents).filter(row => row.member === 'Trigger' && row.resource === 'Trigger_Spirit')
  const normalPaid = byTime(resources.filter(row => Number(row.change) === -3))
  const hellPaid = byTime(resources.filter(row => Number(row.change) === -5))
  const normalCasts = byTime(allCasts.filter(row => involvesMove(row, '1361008')))
  const hellCasts = byTime(allCasts.filter(row => involvesMove(row, '1361020')))
  const freeCasts = allCasts.filter(row => involvesMove(row, '1361021'))
  const ownExCount = hasCasts ? allCasts.filter(row => String(row.skill_id) === '1361010').length : null
  const ownUltimateCount = hasCasts ? allCasts.filter(row => String(row.skill_id) === '1361014').length : null
  const freeGranted = hasCasts ? ownExCount * 4 + ownUltimateCount * 6 : null
  const spiritSpent = hasResources ? -resources.filter(row => Number(row.change) < 0).reduce((sum, row) => sum + Number(row.change), 0) : null
  const normal = hasCasts ? paidCastGroups(normalPaid, normalCasts, '1361008') : { groups: null, unassignedCastTimes: null }
  const paidNormalCount = hasResources ? normalPaid.length : null
  const paidHellCount = hasResources ? hellPaid.length : null
  const normalCastInvolvements = hasCasts ? normalCasts.length : null
  const hellCastInvolvements = hasCasts ? hellCasts.length : null
  const freeCastInvolvements = hasCasts ? freeCasts.length : null
  const expectedNormalShotCasts = paidNormalCount === null ? null : paidNormalCount * 2
  const expectedFreeShotCasts = freeGranted === null ? null : freeGranted * 2
  const missingNormalShotCasts = hasCasts ? signedResidual(expectedNormalShotCasts, normalCastInvolvements) : null
  const missingHellCasts = hasCasts ? signedResidual(paidHellCount, hellCastInvolvements) : null
  const missingFreeShotCasts = signedResidual(expectedFreeShotCasts, freeCastInvolvements)
  const ledgerStatus = hasCasts && hasResources ? 'derived' : 'unresolved'
  const ledger = (predicted, observed, residual, extra = {}) => ({
    status: ledgerStatus,
    predictedCastInvolvements: predicted,
    observedCastInvolvements: observed,
    signedResidual: residual,
    ...extra,
  })
  return {
    cinemaLevel,
    c6Eligible,
    spiritSpent,
    c6ShotCount: c6Eligible === false ? 0 : c6Eligible === true && spiritSpent !== null ? 5 + Math.floor(spiritSpent / 25) : null,
    paidNormalCount,
    normalCastInvolvements,
    expectedNormalShotCasts,
    missingNormalShotCasts,
    unmatchedPaidNormalTimes: hasCasts && hasResources ? normal.groups.filter(row => row.castCount === 0).map(row => row.time_s) : null,
    unassignedNormalCastTimes: normal.unassignedCastTimes,
    paidHellCount,
    hellCastInvolvements,
    missingHellCasts,
    hellTimingAssociation: 'unresolved_variable_delay',
    ownExCount,
    ownUltimateCount,
    freeGranted,
    freeCastInvolvements,
    expectedFreeShotCasts,
    missingFreeShotCasts,
    normalGroups: normal.groups,
    castAccounting: hasCasts ? 'observed casts include primary skill_id and fused other_skills; missing casts are not synthesized' : 'unresolved_casts_table_missing',
    castTableStatus: hasCasts ? 'observed' : 'unresolved',
    resourceTableStatus: hasResources ? 'observed' : 'unresolved',
    castLedgers: {
      normal: ledger(expectedNormalShotCasts, normalCastInvolvements, missingNormalShotCasts),
      hell: ledger(paidHellCount, hellCastInvolvements, missingHellCasts, { timingAssociation: 'unresolved_variable_delay' }),
      free: ledger(expectedFreeShotCasts, freeCastInvolvements, missingFreeShotCasts, { granted: freeGranted }),
    },
    classification: 'derived',
    limits: [
      '绝意-3/-5分别预测2/1次cast参与；预测与实观分列，signedResidual可为负，不截断。',
      '免费额度只由自身1361010×4与1361014×6推导；1361021实观不回填额度。',
      'casts或resourceEvents缺表时相关观测量与残差为null；未知命座不赠送C6基础5次。',
      '冥狱逐次父子时点仍unresolved_variable_delay。',
    ],
    falsification: [
      '同一付费事件的已确认父子cast数持续偏离2/1，且排除采集缺失，则对应预测式证伪。',
      '未知命座输出数值C6次数，或缺casts表输出0实观/0残差，则实现证伪。',
    ],
    mechanisms: {
      paid: evidenceMeta(ledgerStatus === 'derived' ? 'derived' : 'unresolved', ['付费事件与cast参与是两种计数。'], ['signedResidual被截成非负数即证伪。']),
      free: evidenceMeta(hasCasts ? 'derived' : 'unresolved', ['免费额度是derived，cast参与是exact实观。'], ['免费额度与实观互相回填即证伪。']),
      c6: evidenceMeta(c6Eligible === null || !hasResources ? 'unresolved' : 'derived', ['只有明确C6且绝意账存在时才计算5+floor(spent/25)。'], ['未知命座默认5次即证伪。']),
    },
  }
}

// @fact engine:replay/耀嘉音C6状态账 口径: C3不解锁C6；明确C6时首个-25付费可选、后续满10s再选并匹配其后最多3s的1311004；未知命座的旧字段仅条件重放，新账实观归属与派生选择为null | 据 原文+Battle35/Battle40@2026-12-03·复核@2026-12-03 | 验 src/scripts/__tests__/supportReplayEvidence.test.ts#耀嘉音C3不制造C6候选 | 锚 scripts/lib/support-replay-evidence.mjs#deriveYaojiayinReplayEvidence | 信 确认
// ⟳复核: 采集端提供随想曲独立机制ID或C6专属事件后，替换skill_id候选关联 | 到期 2027-06-30
export function deriveYaojiayinReplayEvidence(log) {
  const hasResources = hasSupportTable(log.resourceEvents)
  const hasHits = hasSupportTable(log.hits)
  const paid = byTime(decodeSupportTable(log.resourceEvents).filter(row => row.member === 'Astra Yao' && row.resource === 'Energy' && Number(row.change) === -25))
  const build = decodeSupportTable(log.build).find(row => row.member === 'Astra Yao' || String(row.agent_id) === '1311')
  const cinemaLevel = build && Number.isFinite(Number(build.cinema_level)) ? Number(build.cinema_level) : null
  const c3Eligible = cinemaLevel === null ? null : cinemaLevel >= 3
  const c6Eligible = cinemaLevel === null ? null : cinemaLevel >= 6
  const replay = cooldownReplay(paid, 10)
  // 旧selected*字段在未知命座时保留“若C6”的条件重放；c6Ledger不把条件结果冒充实观归属。
  const selected = c6Eligible === false ? [] : replay.selected.map(row => row.time)
  const hits = byTime(decodeSupportTable(log.hits).filter(row => String(row.skill_id) === '1311004' && (String(row.damage_owner_id) === '1311' || row.attacker === 'Astra Yao')))
  const used = new Set()
  const selectedEvents = selected.map(t => {
    const index = hits.findIndex((row, i) => !used.has(i) && Number(row.time_s) >= t - 0.05 && Number(row.time_s) <= t + 3)
    if (index >= 0) used.add(index)
    const hit = index >= 0 ? hits[index] : null
    return { paidTime: t, hitTime: hit ? Number(hit.time_s) : null, hitDelay: hit ? Number(hit.time_s) - t : null }
  })
  const paidEventCount = hasResources ? paid.length : null
  const selectedEventCount = !hasResources ? null : c6Eligible === false ? 0 : selected.length
  const capriccioHitCount = !hasHits ? null : c6Eligible === false ? 0 : hits.length
  const matchedEventCount = !hasResources || !hasHits ? null : c6Eligible === false ? 0 : selectedEvents.filter(row => row.hitTime !== null).length
  const c6ReplayStatus = c6Eligible === null || !hasResources || !hasHits ? 'unresolved' : c6Eligible === false ? 'ineligible' : 'derived'
  const c6SelectedCount = c6Eligible === null || !hasResources ? null : selected.length
  const c6AttributedHitCount = c6Eligible === null || !hasHits ? null : c6Eligible === false ? 0 : hits.length
  return {
    cinemaLevel,
    c3Eligible,
    c6Eligible,
    paidEventCount,
    selectedEventCount,
    capriccioHitCount,
    matchedEventCount,
    unmatchedHitTimes: !hasResources || !hasHits ? null : c6Eligible === false ? [] : hits.filter((_, index) => !used.has(index)).map(row => Number(row.time_s)),
    selectedEvents: !hasResources || !hasHits ? null : selectedEvents,
    cooldownSeconds: 10,
    initialWaitSeconds: 0,
    c6ReplayStatus,
    c6Ledger: {
      status: c6ReplayStatus,
      observed: {
        rawPaidEventCount: paidEventCount,
        raw1311004HitCount: hasHits ? hits.length : null,
        c6AttributedHitCount,
      },
      derived: {
        selectedEventCount: c6SelectedCount,
        selectedTimes: c6SelectedCount === null ? null : selected,
        matchedEventCount: c6Eligible === null ? null : matchedEventCount,
        suppressedPaidTimes: c6Eligible === null || !hasResources ? null : replay.suppressed.map(row => row.time),
      },
    },
    classification: 'derived',
    limits: [
      'C3/C6资格由build精确门控；C3不产生C6候选，未知命座的新C6账为null。',
      '旧selected*在未知命座时仅为兼容性条件重放，不能当作C6实观。',
      '1311004只是随想曲候选；最多3s关联不证明逐事件父子ID。',
      '缺resourceEvents/hits时对应观测与关联为null。',
    ],
    falsification: [
      'C3日志出现可独立证明属于C6的随想曲，则命座门控证伪；普通1311004本身不是证据。',
      '首付费未选、10s内重复选、满10s未选或命中关联超出3s，则状态机/关联证伪。',
    ],
    mechanisms: {
      cinemaGate: evidenceMeta(cinemaLevel === null ? 'unresolved' : 'exact', ['只读build.cinema_level，不把未知当C0或C6。'], ['C3被选为C6或未知命座出现数值C6归属即证伪。']),
      cooldown: evidenceMeta(c6ReplayStatus === 'derived' ? 'derived' : 'unresolved', ['首次0等待，后续10s；旧条件重放不等于实观。'], ['同一付费序列不满足首次与10s选择规则即证伪。']),
    },
  }
}

const SECILIA_AGENT_ID = '1671'
const SECILIA_EX_MOVE_ID = '1671011'
const SECILIA_EX2_MOVE_ID = '1671012'
const SECILIA_FOLLOW_MOVE_ID = '1671014'
const SECILIA_COOP_MOVE_IDS = ['1671006', '1671007', '1671008', '1671009', '1671025']
const SECILIA_CAST_MOVE_IDS = [SECILIA_EX_MOVE_ID, SECILIA_EX2_MOVE_ID, SECILIA_FOLLOW_MOVE_ID, ...SECILIA_COOP_MOVE_IDS]
const SECILIA_HIT_MOVE_ID = /^1671\d{3}$/

function exactMoveTokens(row) {
  return [String(row.skill_id ?? ''), ...String(row.other_skills ?? '').split(/[^0-9]+/).filter(Boolean)]
}

function involvesExactMove(row, moveId) {
  return exactMoveTokens(row).includes(moveId)
}

function involvesSeciliaCast(row) {
  return SECILIA_CAST_MOVE_IDS.some(moveId => involvesExactMove(row, moveId))
}

function isSeciliaEventMember(value, buildMember = null) {
  return /^Secilia(?:$|\s|\()/.test(String(value ?? '')) || (buildMember !== null && value === buildMember)
}

// @fact engine:replay/1671事件身份 口径: build.agent_id=1671只给build成员名；build漏人时hits.skill_id须/^1671\d{3}$/，实体名须^Secilia(?:$|\s|\()（含精确成员名，不含相似前缀）；casts只认EX/EX2/FOLLOW/五个COOP精确七位ID分词且member不作身份 | 据 Battle9/Battle10多表实测@2026-11-30·复核@2026-12-03 | 验 src/scripts/__tests__/supportReplayEvidence.test.ts#1671缺build身份反例 | 锚 scripts/lib/support-replay-evidence.mjs#deriveSeciliaReplayIdentity | 信 确认
// ⟳复核: 采集端提供稳定entity↔agent映射或casts覆盖后台entity后，替换名称前缀候选并复核覆盖 | 到期 2027-06-30
export function deriveSeciliaReplayIdentity(log) {
  const buildRow = decodeSupportTable(log.build).find(row => String(row.agent_id) === SECILIA_AGENT_ID)
  const buildMember = buildRow?.member ?? null
  const hasHits = hasSupportTable(log.hits)
  const hasResources = hasSupportTable(log.resourceEvents)
  const hasBuffs = hasSupportTable(log.buffSpans)
  const hasCasts = hasSupportTable(log.casts)
  const hits = decodeSupportTable(log.hits).filter(row => SECILIA_HIT_MOVE_ID.test(String(row.skill_id ?? "")))
  const resources = decodeSupportTable(log.resourceEvents).filter(row => isSeciliaEventMember(row.member, buildMember))
  const buffs = decodeSupportTable(log.buffSpans).filter(row => isSeciliaEventMember(row.holder, buildMember))
  const casts = decodeSupportTable(log.casts).filter(involvesSeciliaCast)
  const eventMembers = [...new Set([...resources.map(row => row.member), ...buffs.map(row => row.holder)].filter(Boolean))].sort()
  const sources = [
    buildRow ? 'build' : null,
    hasHits && hits.length > 0 ? 'hits' : null,
    hasResources && resources.length > 0 ? 'resourceEvents' : null,
    hasBuffs && buffs.length > 0 ? 'buffSpans' : null,
    hasCasts && casts.length > 0 ? 'casts' : null,
  ].filter(Boolean)
  const status = sources.length > 0 ? 'observed' : 'unresolved'
  return {
    agentId: SECILIA_AGENT_ID,
    status,
    member: buildMember,
    buildObserved: Boolean(buildRow),
    eventMembers,
    sources,
    hitEventCount: hasHits ? hits.length : null,
    resourceEventCount: hasResources ? resources.length : null,
    buffSpanCount: hasBuffs ? buffs.length : null,
    castEventCount: hasCasts ? casts.length : null,
    classification: status === 'observed' ? 'exact' : 'unresolved',
    limits: [
      'build缺人只表示build缺口，不表示未出场；无任一多表事件时仍为unresolved而非absent。',
      '资源/buff成员名保留日志实体后缀；casts.member不参与1671身份判断。',
      'hits可证明1671事件存在，但不得补成cast。',
    ],
    falsification: [
      'build为空但1671 hits或Secilia*资源/buff存在时返回absent/unresolved，则实现证伪。',
      '把非1671 cast仅因member含Secilia而归入，则实现证伪。',
    ],
  }
}

// @fact engine:replay/1671余额重放 口径: Note/BackUp_Note以首行balance_after-change推导期初，其后独立累加change；signedObservedMinusReplay=末行实观余额-重放余额，首行只是锚不作独立验证 | 据 Battle9/Battle10 balance_after@2026-11-30·复核@2026-12-03 | 验 src/scripts/__tests__/supportReplayEvidence.test.ts#1671余额反例 | 锚 scripts/lib/support-replay-evidence.mjs#replaySeciliaBalance | 信 确认
// ⟳复核: 出现缺balance_after、重复键或显式期初资源快照后，分段重放并保留未知段 | 到期 2027-06-30
function replaySeciliaBalance(rows, observable = true) {
  if (!observable) {
    return {
      status: 'unresolved',
      observed: { eventCount: null, gain: null, spend: null, finalBalance: null, maxBalance: null },
      derived: { openingBalance: null, expectedFinalBalance: null, balanceMismatchCount: null, signedObservedMinusReplay: null },
    }
  }
  const ordered = byTime(rows)
  const changes = ordered.map(row => numberOrNull(row.change))
  const balances = ordered.map(row => numberOrNull(row.balance_after))
  const allChanges = changes.every(value => value !== null)
  const allBalances = balances.every(value => value !== null)
  const complete = ordered.length > 0 && allChanges && allBalances
  let openingBalance = null
  let expectedFinalBalance = null
  let balanceMismatchCount = null
  let signedObservedMinusReplay = null
  if (complete) {
    openingBalance = balances[0] - changes[0]
    let running = openingBalance
    balanceMismatchCount = 0
    for (let index = 0; index < ordered.length; index += 1) {
      running += changes[index]
      if (balances[index] !== running) balanceMismatchCount += 1
    }
    expectedFinalBalance = running
    signedObservedMinusReplay = balances.at(-1) - running
  }
  return {
    status: ordered.length === 0 ? 'observed_empty' : complete ? 'derived' : 'unresolved',
    observed: {
      eventCount: ordered.length,
      gain: allChanges ? changes.filter(value => value > 0).reduce((sum, value) => sum + value, 0) : null,
      spend: allChanges ? -changes.filter(value => value < 0).reduce((sum, value) => sum + value, 0) : null,
      finalBalance: ordered.length > 0 ? balances.at(-1) : null,
      maxBalance: ordered.length > 0 && allBalances ? Math.max(...balances) : null,
    },
    derived: {
      openingBalance,
      expectedFinalBalance,
      balanceMismatchCount,
      signedObservedMinusReplay,
    },
  }
}

// @fact engine:replay/1671机会与暂存账 口径: 仅存在精确目标cast时，1671011每次给2机会，1671014与协同五段1671006/07/08/09/25各耗1，signedResidual=获得-消耗；在场但相关cast=0全账unresolved/null。1671012只记副歌入口；Note到6后转BackUp仅给derived候选6，hardCap仍null | 据 src/mechanics/agents/secilia.ts#computeSeciliaCycle+Battle9/Battle10@2026-12-03 | 验 src/scripts/__tests__/supportReplayEvidence.test.ts#1671机会池与上限反例 | 锚 scripts/lib/support-replay-evidence.mjs#deriveSeciliaReplayEvidence | 信 确认
// ⟳复核: casts覆盖后台entity、出现Note>6/MaxNote直接观测或前奏5/8s原文与事件锚齐全时重核 | 到期 2027-06-30
export function deriveSeciliaReplayEvidence(log) {
  const identity = deriveSeciliaReplayIdentity(log)
  const hasCasts = hasSupportTable(log.casts)
  const hasResources = hasSupportTable(log.resourceEvents)
  const canObserveResources = hasResources && identity.status === 'observed'
  const relevantCasts = decodeSupportTable(log.casts).filter(involvesSeciliaCast)
  const castObservation = !hasCasts ? 'table_missing'
    : relevantCasts.length > 0 ? 'observed'
      : identity.status === 'observed' ? 'missing_for_present_agent' : 'unresolved'
  const canDeriveOpportunity = castObservation === 'observed'
  const countCasts = moveId => canDeriveOpportunity ? relevantCasts.filter(row => involvesExactMove(row, moveId)).length : null
  const exCastCount = countCasts(SECILIA_EX_MOVE_ID)
  const ex2CastCount = countCasts(SECILIA_EX2_MOVE_ID)
  const followCastCount = countCasts(SECILIA_FOLLOW_MOVE_ID)
  const coopByMoveId = Object.fromEntries(SECILIA_COOP_MOVE_IDS.map(moveId => [moveId, countCasts(moveId)]))
  const coopSegmentCastCount = canDeriveOpportunity ? Object.values(coopByMoveId).reduce((sum, value) => sum + value, 0) : null
  const chancePoolGranted = exCastCount === null ? null : exCastCount * 2
  const chancePoolConsumed = followCastCount === null || coopSegmentCastCount === null ? null : followCastCount + coopSegmentCastCount
  const chancePoolResidual = signedResidual(chancePoolGranted, chancePoolConsumed)
  const resources = decodeSupportTable(log.resourceEvents).filter(row => isSeciliaEventMember(row.member, identity.member))
  const noteRows = resources.filter(row => row.resource === 'Note')
  const backUpRows = resources.filter(row => row.resource === 'BackUp_Note')
  const note = replaySeciliaBalance(noteRows, canObserveResources)
  const backUpNote = replaySeciliaBalance(backUpRows, canObserveResources)
  const usedNotes = new Set()
  const restorePairs = []
  if (canObserveResources) {
    for (const backUp of byTime(backUpRows).filter(row => Number(row.change) < 0)) {
      const index = noteRows.findIndex((noteRow, noteIndex) => !usedNotes.has(noteIndex)
        && Number(noteRow.change) === -Number(backUp.change)
        && Math.abs(Number(noteRow.time_s) - Number(backUp.time_s)) <= 0.002)
      if (index >= 0) {
        usedNotes.add(index)
        restorePairs.push({ time_s: Number(backUp.time_s), amount: -Number(backUp.change) })
      }
    }
  }
  const firstBackUpGain = canObserveResources ? byTime(backUpRows).find(row => Number(row.change) > 0) : null
  const noteBeforeFirstStaging = firstBackUpGain
    ? byTime(noteRows).filter(row => Number(row.time_s) <= Number(firstBackUpGain.time_s) + 1e-9).at(-1)
    : null
  const heldCapCandidate = noteBeforeFirstStaging ? numberOrNull(noteBeforeFirstStaging.balance_after) : null
  const opportunityStatus = canDeriveOpportunity ? 'derived' : 'unresolved'
  const resourceStatus = canObserveResources ? 'derived' : 'unresolved'
  return {
    identity,
    opportunityPool: {
      status: canDeriveOpportunity ? 'observed' : 'unresolved',
      castObservation,
      observed: {
        exCastCount,
        ex2CastCount,
        followCastCount,
        coopSegmentCastCount,
        coopByMoveId,
      },
      derived: {
        chancePoolGranted,
        chancePoolConsumed,
        signedResidual: chancePoolResidual,
      },
    },
    resourceState: {
      status: canObserveResources ? 'observed' : 'unresolved',
      note,
      backUpNote,
      derived: {
        stagedToHeldRestoreCount: canObserveResources ? restorePairs.length : null,
        stagedToHeldRestoreAmount: canObserveResources ? restorePairs.reduce((sum, row) => sum + row.amount, 0) : null,
        heldCapCandidate,
        hardCap: null,
      },
    },
    preludeTiming: {
      classification: 'unresolved',
      fiveSecondSource: null,
      eightSecondSource: null,
      limits: ['casts与Coop_StateWindow不提供前奏5s/8s来源，不能从副歌或协同段数反推。'],
      falsification: ['只有带版本原文与逐事件锚同时证明5s/8s来源时才可解除unresolved。'],
    },
    classification: 'derived',
    limits: [
      '机会池只读精确目标casts；在场但相关cast为0时observed/derived/residual全null，hits不得补cast。',
      'Note/BackUp_Note余额与restore配对分列observed/derived；首行余额是重放锚，不是独立验证。',
      'heldCapCandidate由首次Note后转BackUp前的Note余额推导；B9/B10为6，不是实测硬上限，>6未关闭。',
      'attacker_stats全null时不输出MaxNote实观；前奏5s/8s来源始终保留unresolved。',
    ],
    falsification: [
      '同版本直接观测Note>6或MaxNote≠6，则“6为硬上限”被证伪；本decoder从未声明该硬上限。',
      'casts缺表或在场但相关cast为0时计数/残差为0、用hits补cast、或截断负残差，均证伪实现。',
      '后续同一余额重放出现非零signedObservedMinusReplay，应先查事件缺失/排序，不得改余额迎合。',
    ],
    mechanisms: {
      identity: evidenceMeta(identity.classification, identity.limits, identity.falsification),
      opportunityPool: evidenceMeta(opportunityStatus, ['1671012不赠机会；五段逐段耗1。', '缺表或在场但相关cast为0时全部相关量为null。'], ['负signedResidual被截零、相关cast为0仍派生或1671012赠机会即证伪。']),
      resourceReplay: evidenceMeta(resourceStatus, ['缺change/balance_after时重放为unresolved。'], ['完整行序列重放公式与测试反例不符即证伪。']),
      heldCap: evidenceMeta(heldCapCandidate === null ? 'unresolved' : 'derived', ['候选不等于硬上限；观测max只证明至少达到该余额。'], ['Note>6或直接MaxNote观测可否定6硬上限。']),
      preludeTiming: evidenceMeta('unresolved', ['5s/8s来源未知，不填0或猜测时长。'], ['无原文与事件锚却输出确定来源即证伪。']),
    },
  }
}

export function deriveSupportReplayEvidence(log, saveCandidates = []) {
  return {
    format: 'support-replay-evidence/1',
    build: deriveBuildEvidence(log, saveCandidates),
    qingyi: deriveQingyiReplayEvidence(log),
    trigger: deriveTriggerReplayEvidence(log),
    yaojiayin: deriveYaojiayinReplayEvidence(log),
    secilia: deriveSeciliaReplayEvidence(log),
  }
}
