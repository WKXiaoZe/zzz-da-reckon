#!/usr/bin/env node
// @zc-candidate same-fixture-hit-eligibility-bridge
/** 四人同夹具逐击资格门；不接入 CLI，不用队总伤或全局系数反推单发机制。 */
import {
  buildSkillLevelPlan,
  collectRealityGroups,
  decodeTable,
  loadFusionCandidateIds,
  mergeEngineGroups,
  runEngineBridge,
} from './single-hit-reconcile.mjs'

export const FORMAT = 'four-agent-hit-prediction/1'
const CLASSES = ['observed', 'derived', 'approximate', 'unresolved']
const finite = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
const number = value => Number(value)
const canonicalBattle = value => String(value ?? '').replaceAll('/', ' ').replace(/\s+/g, ' ').trim()
const canonicalPath = value => String(value ?? '').replace(/^EnemyConfig\./, 'enemy.')
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const shaPattern = /^[a-f0-9]{64}$/i

function evidenceWalk(value, prefix, visit) {
  if (!isRecord(value)) return
  if ('value' in value && typeof value.source === 'string') {
    visit(prefix, value)
    return
  }
  for (const [key, child] of Object.entries(value)) {
    if (isRecord(child)) evidenceWalk(child, prefix ? prefix + '.' + key : key, visit)
  }
}

function skillPlansFor(input) {
  const targetAgentId = String(input.targetAgentId)
  const cinemaByAgent = Object.fromEntries(decodeTable(input.raw?.build).map(row => [String(row.agent_id), Number(row.cinema_level ?? 0)]))
  const direct = buildSkillLevelPlan(input.raw ?? {}, [targetAgentId], cinemaByAgent)
  if (direct[targetAgentId] && !planMissing(direct[targetAgentId])) return direct
  const character = input.config?.CharacterConfig?.find(row => String(row?.agentId) === targetAgentId)
  const skills = character?.skillLevelsByType
  if (!isRecord(skills)) return direct
  const text = Object.entries(skills).filter(([, level]) => finite(level)).map(([key, level]) => key + '=' + Number(level)).join(',')
  if (!text) return direct
  return buildSkillLevelPlan({ build: [{ agent_id: targetAgentId, cinema_level: character.cinemaLevel ?? 0, skills: text }] }, [targetAgentId])
}

function planMissing(plan) {
  return !plan || !Object.keys(plan.actual ?? {}).length || (plan.labels ?? []).some(label => String(label).includes('build.skills-missing'))
}

// @fact engine:replay/四人同夹具逐击资格 口径: 日志SHA/场次、完整队伍bracketed-identical、damage_owner_id、strict adapter及enemy/openGaps均通过才eligible；否则predictedDamage=null且unknown不补0 | 据 四人逐击伤验采集协议@2026-12-03 | 验 src/scripts/__tests__/fourAgentHitPrediction.test.ts | 锚 scripts/lib/four-agent-hit-prediction.mjs#evaluateFourAgentHitEligibility | 信 确认
// ⟳复核: decoder提供完整owner/敌人实测字段与独立同夹具留出时重跑资格门 | 到期 2027-06-30
/** 纯函数：只消费调用方给出的日志、恢复 manifest 项和真实 strict-adapter readiness。 */
export function evaluateFourAgentHitEligibility(input) {
  const targetAgentId = String(input.targetAgentId ?? '')
  const evidence = { observed: [], derived: [], approximate: [], unresolved: [] }
  const failedGates = []
  const gateIds = new Set()
  const evidenceIds = new Set()
  const note = (classification, id, path, details = {}) => {
    const dedupe = classification + '|' + id
    if (evidenceIds.has(dedupe)) return
    evidenceIds.add(dedupe)
    evidence[classification].push({ id, path, ...details })
  }
  const stop = (id, category, reason, path = null, classification = 'unresolved', details = {}) => {
    if (!gateIds.has(id)) {
      gateIds.add(id)
      failedGates.push({ id, category, path, reason })
    }
    note(classification, id, path, { reason, ...details })
  }
  const battle = input.battle ?? input.raw?.battle ?? input.replay?.meta?.battle ?? null
  const logSha256 = input.logSha256 ?? null
  if (!canonicalBattle(battle) || canonicalBattle(battle) !== canonicalBattle(input.raw?.battle)
    || canonicalBattle(battle) !== canonicalBattle(input.replay?.meta?.battle)) {
    stop('log.battle', 'observation', '场次缺失或 raw/replay/输入不一致', 'battle')
  } else note('observed', 'log.battle', 'battle', { value: battle })
  const sourceLogs = (input.replay?.meta?.sourceFiles ?? []).filter(row => String(row?.path ?? '').endsWith('combat-log.json'))
  if (!shaPattern.test(String(logSha256)) || sourceLogs.length !== 1 || String(sourceLogs[0]?.sha256 ?? '').toLowerCase() !== String(logSha256).toLowerCase()) {
    stop('log.sha256', 'observation', '必须且只能有一个 replay combat-log SHA，并与输入日志 SHA-256 相同', 'replay.meta.sourceFiles')
  } else note('observed', 'log.sha256', 'replay.meta.sourceFiles', { value: logSha256, sourcePath: sourceLogs[0].path ?? null })

  const recovery = input.recovery
  const alignment = recovery?.buildAlignment ?? {}
  const expected = [...new Set((recovery?.expectedRosterAgentIds ?? []).map(String))]
  if (recovery?.observed !== true || recovery?.status !== 'restored'
    || alignment.status !== 'bracketed-identical' || alignment.consistentWithBattle !== true) {
    stop('build.bracketed', 'environment', '恢复 build 必须为 observed restored + bracketed-identical', 'recovery.buildAlignment')
  } else note('observed', 'build.bracketed', 'recovery.buildAlignment', { status: alignment.status })
  if (!expected.length || !expected.includes(targetAgentId)) {
    stop('build.targetRoster', 'environment', '目标角色不在完整预期阵容', 'recovery.expectedRosterAgentIds')
  }
  const configTeam = Array.isArray(input.config?.CharacterConfig) ? input.config.CharacterConfig : []
  const configIds = configTeam.map(row => String(row?.agentId ?? ''))
  const configSlots = configTeam.map(row => row?.slot)
  const exactConfigTeam = expected.length === configIds.length && expected.every(id => configIds.includes(id))
    && new Set(configIds).size === configIds.length && configSlots.every(slot => Number.isInteger(slot) && slot >= 0)
    && new Set(configSlots).size === configSlots.length
  if (!exactConfigTeam) {
    stop('build.fullTeamIdentity', 'environment', 'config 队伍必须与预期阵容逐一同 ID、同人数且槽位唯一', 'calculator-config.CharacterConfig')
  } else note('observed', 'build.fullTeamIdentity', 'calculator-config.CharacterConfig', { agentIds: configIds, slots: configSlots })
  for (const agentId of expected) {
    const restored = (recovery?.team ?? []).find(row => String(row?.agentId) === agentId)
    if (!restored || restored.complete !== true || restored.rawObserved?.present !== true) {
      stop('build.member:' + agentId, 'environment', '恢复队员缺 complete 或 rawObserved.present 证据', 'recovery.team')
    }
  }
  const plans = skillPlansFor(input)
  if (planMissing(plans[targetAgentId])) {
    stop('build.skillLevels', 'environment', '目标角色实际技能等级缺失，禁止默认 Lv12 或补 0', 'raw.build/config.skillLevelsByType')
  } else note('derived', 'build.skillLevels', 'raw.build/config.skillLevelsByType', { agentId: targetAgentId, actual: plans[targetAgentId].actual })

  const hits = decodeTable(input.raw?.hits)
  const ownedHits = hits.filter(hit => String(hit?.damage_owner_id ?? '') === targetAgentId)
  const identity = recovery?.singleHitIdentityGate ?? {}
  if (identity.status !== 'passed' || identity.noAttackerNameFallback !== true || recovery?.hits?.singleHitUsable !== true
    || identity.damageOwnerIdAllNull === true || !ownedHits.length
    || Number(identity.targetOwnerIdRows ?? 0) !== ownedHits.length) {
    stop('singleHitIdentity.owner', 'observation', '只接受目标 damage_owner_id；attacker/skill 前缀不得替代 owner，且 manifest/raw 行数须一致', 'raw.hits.damage_owner_id')
  } else note('observed', 'singleHitIdentity.owner', 'raw.hits.damage_owner_id', { targetOwnerIdRows: ownedHits.length, fallback: false })
  const invalidSplit = ownedHits.filter(hit => !finite(hit.hit_split) || number(hit.hit_split) <= 0).length
  const missingMove = ownedHits.filter(hit => hit.skill_id === null || hit.skill_id === undefined || hit.skill_id === '').length
  const missingElement = ownedHits.filter(hit => !String(hit.element ?? '').trim()).length
  if (invalidSplit) stop('hits.hitSplit', 'observation', '目标 hit_split 缺失或非正数：' + invalidSplit, 'raw.hits.hit_split')
  if (missingMove) stop('hits.skillId', 'observation', '目标 skill_id 缺失：' + missingMove, 'raw.hits.skill_id')
  if (missingElement) stop('hits.element', 'environment', '目标 element 缺失，无法核对对应敌人抗性：' + missingElement, 'raw.hits.element')

  const readiness = input.readiness
  if (!readiness || readiness.strictStage !== 'complete' || readiness.strictError !== null || (readiness.readErrors ?? []).length) {
    stop('strictAdapter', 'implementation', 'strict adapt + assertRunReplayCalculatorReady 必须完整通过；诊断性放宽不算', 'readiness.strictStage')
  } else note('observed', 'strictAdapter', 'readiness.strictStage', { value: 'complete' })
  for (const path of readiness?.strictRejectionPaths ?? []) {
    stop('strictAdapter.reject:' + canonicalPath(path), 'environment', 'strict adapter 拒绝 modeled 字段', 'nullPolicy.rejectOnModeled')
  }
  for (const path of input.config?.nullPolicy?.rejectOnModeled ?? []) {
    note('observed', 'nullPolicy:' + canonicalPath(path), 'nullPolicy.rejectOnModeled', { value: path })
  }
  for (const gap of readiness?.inputGaps ?? []) {
    if (String(gap).startsWith('skillLevels/skillLevelsByType')) {
      note('derived', 'adapter.skillLevels', 'readiness.inputGaps', { reason: gap, handling: 'buildSkillLevelPlan applies explicit actual levels' })
    } else stop('adapter.inputGap:' + String(gap), 'environment', String(gap), 'readiness.inputGaps')
  }

  const seenSources = new Set()
  const source = (path, row) => {
    const normalized = canonicalPath(path)
    const dedupe = normalized + '|' + row.source
    if (seenSources.has(dedupe)) return
    seenSources.add(dedupe)
    const details = { source: row.source, value: row.value ?? null, affectedRows: row.affectedRows ?? null, assumption: row.assumption ?? null }
    if (row.source === 'observed' || row.source === 'derived') {
      note(row.source, 'enemy:' + normalized + ':' + row.source, normalized, details)
    } else if (row.source === 'modeled') {
      stop('enemy.modeled:' + normalized, 'environment', '敌人字段是 modeled，不是同夹具 observed/derived 证据', normalized, 'approximate', details)
    } else {
      stop('enemy.unresolved:' + normalized, 'environment', '敌人字段来源为 ' + String(row.source) + '，不是可直接验收的同夹具证据', normalized, 'unresolved', details)
    }
  }
  for (const classification of ['observed', 'derived']) {
    for (const row of readiness?.provenance?.[classification] ?? []) source(row.path, { ...row, source: classification })
  }
  for (const row of readiness?.provenance?.modeled ?? []) source(row.path, { ...row, source: 'modeled' })
  evidenceWalk(input.config?.EnemyConfig, 'enemy', source)
  evidenceWalk(input.replay?.enemy, 'enemy', source)
  const sourceRows = new Map()
  const collectSource = (path, row) => {
    const normalized = canonicalPath(path)
    if (!sourceRows.has(normalized)) sourceRows.set(normalized, [])
    sourceRows.get(normalized).push(row)
  }
  evidenceWalk(input.config?.EnemyConfig, 'enemy', collectSource)
  evidenceWalk(input.replay?.enemy, 'enemy', collectSource)
  for (const classification of ['observed', 'derived']) {
    for (const row of readiness?.provenance?.[classification] ?? []) collectSource(row.path, { ...row, source: classification })
  }
  const requireEnvironment = (path, allowDerived = true) => {
    const rows = sourceRows.get(path) ?? []
    const pass = rows.some(row => row.source === 'observed' || (allowDerived && row.source === 'derived'))
    if (!pass) stop('enemy.required:' + path, 'environment', '缺少同夹具 ' + (allowDerived ? 'observed/derived' : 'observed') + ' 证据', path)
  }
  requireEnvironment('enemy.kind', false)
  requireEnvironment('enemy.defense')
  requireEnvironment('enemy.bodySize')
  for (const element of [...new Set(ownedHits.map(hit => String(hit.element ?? '').trim().toLowerCase()).filter(Boolean))]) {
    requireEnvironment('enemy.damageResistances.' + element)
  }
  for (const [index, gap] of (input.replay?.openGaps ?? []).entries()) {
    const kind = String(gap?.kind ?? 'unknown')
    const message = String(gap?.message ?? gap?.reason ?? '未说明的 openGap')
    const path = String(gap?.field ?? gap?.path ?? 'replay.openGaps[' + index + ']')
    stop('openGaps[' + index + ']:' + kind, kind === 'modeled' ? 'environment' : 'observation', message, path,
      kind === 'modeled' ? 'approximate' : 'unresolved', { kind, affectedRows: gap?.affectedRows ?? null })
  }
  const eligible = failedGates.length === 0
  return {
    format: FORMAT,
    targetAgentId,
    battle,
    logSha256,
    eligible,
    predictedDamage: null,
    failedGates,
    evidence: Object.fromEntries(CLASSES.map(key => [key, evidence[key]])),
    observedHitCount: ownedHits.length,
    residualPolicy: 'observed - predicted per hit; final and unrounded never mixed',
  }
}

function finalObservation(hit) {
  if (finite(hit.damage_final)) return { value: number(hit.damage_final), basis: 'damage_final' }
  if (finite(hit.damage)) return { value: number(hit.damage), basis: 'damage' }
  return { value: null, basis: null }
}

function distribution(values) {
  if (!values.length) return { count: 0, min: null, p25: null, median: null, p75: null, max: null, mean: null }
  const sorted = [...values].sort((a, b) => a - b)
  const quantile = q => {
    const position = (sorted.length - 1) * q
    const low = Math.floor(position)
    const high = Math.ceil(position)
    return sorted[low] + (sorted[high] - sorted[low]) * (position - low)
  }
  return {
    count: sorted.length,
    min: sorted[0], p25: quantile(0.25), median: quantile(0.5), p75: quantile(0.75), max: sorted.at(-1),
    mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
  }
}

// @fact engine:replay/逐击残差与量化 口径: residual=observed-predicted；damage_final/damage只配engine final，damage_unrounded不与之混算；median/max按同move有效final残差，舍入分布只比observed final-unrounded | 据 四人逐击伤验协议@2026-12-04 | 验 src/scripts/__tests__/fourAgentHitPrediction.test.ts | 锚 scripts/lib/four-agent-hit-prediction.mjs#summarizeFourAgentHitPredictions | 信 确认
// ⟳复核: 既有engine bridge暴露unrounded predictedDamage时新增独立unrounded残差列且保留final列 | 到期 2027-06-30
export function summarizeFourAgentHitPredictions(rows) {
  const moveIds = [...new Set(rows.map(row => String(row.moveId ?? 'unknown')))].sort()
  const summarize = selected => {
    const residuals = selected.map(row => row.residual?.final).filter(finite).map(number)
    const absolute = residuals.map(Math.abs)
    const roundingValues = selected.map(row => row.rounding?.observedDelta).filter(finite).map(number)
    const comparable = selected.filter(row => finite(row.observed?.final) && finite(row.observed?.unrounded))
    return {
      hitCount: selected.length,
      predictedHitCount: selected.filter(row => finite(row.predicted?.final)).length,
      residualFinal: {
        count: residuals.length,
        medianAbsolute: absolute.length ? distribution(absolute).median : null,
        maxAbsolute: absolute.length ? Math.max(...absolute) : null,
      },
      residualUnrounded: { count: null, medianAbsolute: null, maxAbsolute: null },
      observedRounding: {
        ...distribution(roundingValues),
        integerMatchCount: comparable.filter(row => Math.round(number(row.observed.unrounded)) === number(row.observed.final)).length,
        integerMismatchCount: comparable.filter(row => Math.round(number(row.observed.unrounded)) !== number(row.observed.final)).length,
      },
    }
  }
  return {
    moves: moveIds.map(moveId => ({ moveId, ...summarize(rows.filter(row => String(row.moveId ?? 'unknown') === moveId)) })),
    overall: summarize(rows),
  }
}

/** eligible 后才调用既有 Vitest bridge；可注入同一函数签名做确定性单发测试。 */
export function predictFourAgentHits(input, dependencies = {}) {
  const eligibility = evaluateFourAgentHitEligibility(input)
  if (!eligibility.eligible) {
    return { format: FORMAT, eligible: false, predictedDamage: null, eligibility, engine: null, hits: [], moves: [], rounding: null }
  }
  const targetAgentId = String(input.targetAgentId)
  const fusionIds = dependencies.fusionIds ?? loadFusionCandidateIds()
  const ownedHits = decodeTable(input.raw.hits).filter(hit => String(hit?.damage_owner_id ?? '') === targetAgentId)
  const reality = collectRealityGroups({ ...input.raw, hits: ownedHits }, {
    agents: [targetAgentId], moves: input.moves ?? [], top: input.top ?? 3, fusionIds,
  })
  if (!reality.groups.length) {
    const reason = 'eligible 输入没有经过 singleHitIdentity/同状态审计的直伤组；不调用 engine'
    return { format: FORMAT, eligible: false, predictedDamage: null, eligibility: { ...eligibility, eligible: false, failedGates: [...eligibility.failedGates, { id: 'singleHitIdentity.auditableGroups', category: 'observation', path: 'raw.hits', reason }] }, engine: null, hits: [], moves: [], rounding: null }
  }
  const skillPlans = skillPlansFor(input)
  const bridge = dependencies.runEngineBridge ?? runEngineBridge
  const engine = bridge(input.source, reality.groups, skillPlans)
  const merged = mergeEngineGroups(reality.groups, engine)
  const byKey = new Map(merged.map(group => [group.key, group]))
  const rows = ownedHits.map((hit, index) => {
    const ownGroup = collectRealityGroups({ hits: [hit] }, { agents: [targetAgentId], fusionIds }).groups[0]
    const group = ownGroup ? byKey.get(ownGroup.key) : null
    const observedFinal = finalObservation(hit)
    const observedUnrounded = finite(hit.damage_unrounded) ? number(hit.damage_unrounded) : null
    const predictedFinal = group?.status === 'ok' && finite(group.enginePerRowCall) && finite(hit.hit_split)
      ? number(group.enginePerRowCall) * number(hit.hit_split) : null
    const residualFinal = observedFinal.value !== null && predictedFinal !== null ? observedFinal.value - predictedFinal : null
    return {
      index,
      timeSeconds: finite(hit.time_s) ? number(hit.time_s) : null,
      agentId: targetAgentId,
      moveId: hit.skill_id === null || hit.skill_id === undefined || hit.skill_id === '' ? null : String(hit.skill_id),
      groupKey: ownGroup?.key ?? null,
      status: group?.status ?? 'systematic-open',
      gap: group?.gap ?? 'hit-not-in-auditable-group',
      observed: { final: observedFinal.value, finalBasis: observedFinal.basis, unrounded: observedUnrounded },
      predicted: { final: predictedFinal, unrounded: null, basis: predictedFinal === null ? null : 'enginePerRowCall * hit_split' },
      predictedDamage: predictedFinal,
      residual: { final: residualFinal, unrounded: null },
      rounding: {
        observedDelta: observedFinal.value !== null && observedUnrounded !== null ? observedFinal.value - observedUnrounded : null,
        predictedDelta: null,
      },
    }
  })
  const summary = summarizeFourAgentHitPredictions(rows)
  return {
    format: FORMAT,
    eligible: true,
    predictedDamage: null,
    eligibility,
    engine: { path: engine.enginePath ?? null, buildAlignment: engine.buildAlignment ?? null, labels: engine.labels ?? [] },
    rejected: reality.rejected,
    hits: rows,
    moves: summary.moves,
    rounding: summary.overall.observedRounding,
  }
}
