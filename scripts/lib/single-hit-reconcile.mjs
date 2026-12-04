#!/usr/bin/env node
/** 通用逐 moveId / 同状态单发对账。实侧只读日志；虚侧由 Vitest 桥复用公开引擎管线。 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const FORMAT = 'single-hit-reconcile/1'
export const CHECK_EXPECTED = 0.9989
export const CHECK_TOLERANCE = 0.002
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const ENGINE_BEGIN = '---SINGLE-HIT-RECONCILE-JSON---'
const ENGINE_END = '---SINGLE-HIT-RECONCILE-END---'

export function decodeTable(table) {
  if (!table) return []
  if (Array.isArray(table)) return table
  const columns = Array.isArray(table.columns) ? table.columns : []
  return (table.rows ?? []).map(row => Object.fromEntries(columns.map((column, index) => {
    const dictionary = table.values?.[column]
    // 0 是合法字典下标；只有 undefined 才是缺列/缺值。
    const encoded = row?.[index]
    return [column, dictionary !== undefined && dictionary !== null ? dictionary[encoded] : encoded]
  })))
}

export function boolState(value) {
  if (value === true || value === 1 || /^(yes|true|1)$/i.test(String(value ?? ''))) return true
  if (value === false || value === 0 || /^(no|false|0)$/i.test(String(value ?? ''))) return false
  return null
}

const finite = value => value !== null && value !== '' && Number.isFinite(Number(value))
const number = value => Number(value)

export function parseBuildSkills(value, gameOrder = []) {
  const result = {}
  const text = String(value ?? '')
  if (text.includes('=')) {
    for (const part of text.split(',')) {
      const match = /^\s*([A-Za-z][\w-]*)\s*=\s*(\d+(?:\.\d+)?)\s*$/.exec(part)
      if (match) result[match[1]] = Number(match[2])
    }
    return result
  }
  const levels = text.split(';').map(part => Number(part.trim()))
  if (!gameOrder.length || levels.length !== gameOrder.length || levels.some(level => !Number.isFinite(level))) return result
  gameOrder.forEach((key, index) => { result[key] = levels[index] })
  return result
}

function buildSkillGameOrder(raw) {
  const description = String(raw.buildFields?.skills ?? '')
  const match = /game order\s+([A-Za-z]+(?:;[A-Za-z]+)*)/.exec(description)
  return match ? match[1].split(';') : []
}

/** actual = build 总等级；base = 扣除 C3/C5 后、Lv12 表应缩放到的等级。 */
export function buildSkillLevelPlan(raw, agentIds, cinemaByAgent = {}) {
  const selected = new Set(agentIds.map(String))
  const plans = {}
  const gameOrder = buildSkillGameOrder(raw)
  for (const row of decodeTable(raw.build)) {
    const agentId = String(row.agent_id ?? '')
    if (!selected.has(agentId)) continue
    const cinema = Number(cinemaByAgent[agentId] ?? row.cinema_level ?? 0)
    const cinemaBonus = cinema >= 5 ? 4 : cinema >= 3 ? 2 : 0
    const skills = parseBuildSkills(row.skills, gameOrder)
    plans[agentId] = {
      agentId, cinemaLevel: cinema, cinemaBonus, actual: skills,
      // 存档记录基础技能等级；C3/C5 加成仍由引擎 skillLevelBonus 单源另加。
      base: { ...skills },
      labels: Object.keys(skills).length
        ? ['observed:build.skills', 'derived:base=build.skills+cinemaBonus-by-engine', 'derived:damage-row-linear-level-scaling', 'unproven:resource-and-daze-axis-not-rescaled']
        : ['unproven:build.skills-missing'],
    }
  }
  return plans
}

export function loadFusionCandidateIds(root = ROOT) {
  const path = join(root, 'scripts/lib/derived-move-fusions.json')
  if (!existsSync(path)) return new Set()
  const derived = JSON.parse(readFileSync(path, 'utf8'))
  const ids = new Set()
  for (const group of [...(derived.explicitSumGroups ?? []), ...(derived.uniqueExplicitSumGroups ?? [])]) {
    for (const term of group.terms ?? []) if (term.moveId != null) ids.add(String(term.moveId))
  }
  for (const candidate of derived.entryCandidates ?? []) {
    for (const id of [...(candidate.memberIds ?? []), ...(candidate.damageActionIds ?? [])]) ids.add(String(id))
  }
  return ids
}

function stateOfHit(hit) {
  const crit = boolState(hit.crit ?? hit.crit_raw)
  const stunned = boolState(hit.during_stun)
  if (crit === null) return { error: 'null-state:crit' }
  if (stunned === null) return { error: 'null-state:during_stun' }
  const required = ['effective_def', 'def_multiplier', 'dmg_bonus_multiplier', 'dmg_taken_multiplier', 'res_multiplier', 'final_multiplier']
  for (const key of required) if (!finite(hit[key])) return { error: `null-state:${key}` }
  if (stunned && !finite(hit.stun_multiplier)) return { error: 'null-state:stun_multiplier' }
  if (crit && !finite(hit.crit_multiplier)) return { error: 'null-state:crit_multiplier' }
  const state = {
    crit,
    stunned,
    stunMultiplier: stunned ? number(hit.stun_multiplier) : null,
    effectiveDefense: number(hit.effective_def),
    defMultiplier: number(hit.def_multiplier),
    damageBonusMultiplier: number(hit.dmg_bonus_multiplier),
    damageTakenMultiplier: number(hit.dmg_taken_multiplier),
    resistanceMultiplier: number(hit.res_multiplier),
    finalMultiplier: number(hit.final_multiplier),
    critMultiplier: crit ? number(hit.crit_multiplier) : null,
  }
  return { state, stateKey: JSON.stringify(state) }
}

function specialMultiplierReason(hit) {
  const unsupported = ['sheer_dmg_multiplier', 'sharp_dmg_multiplier', 'laceration_multiplier', 'windswept_taken_multiplier', 'buddy_damage_multiplier']
  for (const key of unsupported) if (finite(hit[key]) && Math.abs(number(hit[key]) - 1) > 1e-9) return `unsupported-direct-multiplier:${key}`
  return null
}

const normalizeMember = value => String(value ?? '').trim().toLowerCase()

/** 仅接受 raw attacker 与 build/teamOrder member 的精确唯一映射；skill_id 前缀不参与定主。 */
export function buildAttackerIdentityResolver(raw) {
  const aliases = new Map()
  const addTable = (table, source) => {
    const byAlias = new Map()
    for (const row of decodeTable(table)) {
      const alias = normalizeMember(row.member)
      const agentId = row.agent_id == null || row.agent_id === '' ? '' : String(row.agent_id)
      if (!alias || !agentId) continue
      if (byAlias.has(alias)) byAlias.set(alias, { agentId: null, reason: `duplicate-member:${source}` })
      else byAlias.set(alias, { agentId, reason: null })
    }
    for (const [alias, value] of byAlias) {
      if (!aliases.has(alias)) { aliases.set(alias, value); continue }
      const previous = aliases.get(alias)
      if (previous.agentId !== value.agentId) aliases.set(alias, { agentId: null, reason: 'conflicting-member-alias' })
    }
  }
  addTable(raw.build, 'build')
  addTable(raw.teamOrder, 'teamOrder')
  return attacker => {
    const value = aliases.get(normalizeMember(attacker))
    if (!value) return { agentId: null, error: 'unmatched-attacker-member' }
    if (!value.agentId) return { agentId: null, error: `ambiguous-attacker-member:${value.reason}` }
    return { agentId: value.agentId, identityBasis: 'observed:attacker-member', error: null }
  }
}

const OPEN_RAW_COLUMNS = ['atk', 'during_stun', 'stun_multiplier', 'effective_def', 'def_multiplier', 'res_multiplier', 'crit_multiplier', 'crit_rate_pct', 'dmg_bonus_multiplier', 'dmg_taken_multiplier', 'final_multiplier', 'skill_id', 'damage_owner_id', 'attacker', 'hit_split', 'added_damage', 'damage', 'crit', 'castMoveId', 'fullActionBounds']

export function collectRealityGroups(raw, options = {}) {
  const agents = new Set((options.agents ?? []).map(String))
  const explicitMoves = options.moves?.length ? new Set(options.moves.map(String)) : null
  const fusionIds = options.fusionIds ?? new Set()
  const groups = new Map()
  const liveAtkByGroup = new Map()
  const rejected = new Map()
  const resolveAttacker = buildAttackerIdentityResolver(raw)
  const hits = decodeTable(raw.hits)
  let scanned = 0
  let ownerIdPresent = 0
  let legacyOwnerNull = 0
  let attackerMemberResolved = 0
  const reject = (moveId, reason) => {
    const key = `${moveId || 'unknown'}|${reason}`
    rejected.set(key, (rejected.get(key) ?? 0) + 1)
  }
  for (const hit of hits) {
    const moveId = hit.skill_id == null || hit.skill_id === '' ? '' : String(hit.skill_id)
    const hasObservedOwner = hit.damage_owner_id !== null && hit.damage_owner_id !== undefined && hit.damage_owner_id !== ''
    if (hasObservedOwner) ownerIdPresent++
    else legacyOwnerNull++
    const fallback = hasObservedOwner ? null : resolveAttacker(hit.attacker)
    if (fallback?.agentId) attackerMemberResolved++
    const owner = hasObservedOwner ? String(hit.damage_owner_id) : (fallback?.agentId ?? '')
    if (!owner) {
      if (fallback?.error) reject(moveId, fallback.error)
      continue
    }
    if (!agents.has(owner)) continue
    if (explicitMoves && !explicitMoves.has(moveId)) continue
    const identityBasis = hasObservedOwner ? 'observed:damage_owner_id' : fallback.identityBasis
    scanned++
    if (!moveId) { reject(moveId, 'null-skill_id'); continue }
    if (!finite(hit.damage) || number(hit.damage) <= 0) { reject(moveId, 'non-positive-damage'); continue }
    if (!finite(hit.hit_split) || number(hit.hit_split) <= 0) { reject(moveId, 'null-or-zero-hit_split'); continue }
    if (hit.anomaly_proficiency_multiplier != null || hit.anomaly_dmg_multiplier != null || hit.level_multiplier != null) {
      reject(moveId, 'anomaly-or-abloom'); continue
    }
    if (fusionIds.has(moveId)) { reject(moveId, 'unreviewed-fusion-candidate'); continue }
    const specialReason = specialMultiplierReason(hit)
    if (specialReason) { reject(moveId, specialReason); continue }
    const resolved = stateOfHit(hit)
    if (resolved.error) { reject(moveId, resolved.error); continue }
    const key = `${owner}|${moveId}|${resolved.stateKey}`
    if (!groups.has(key)) groups.set(key, {
      key, agentId: owner, moveId, state: resolved.state, stateKey: resolved.stateKey,
      identityBases: [], identityWarnings: [], rawNonempty: {},
      n: 0, damage: 0, rowCalls: 0, fullRowMin: Infinity, fullRowMax: -Infinity, sampleTimes: [],
    })
    const group = groups.get(key)
    if (owner === '1171' && moveId === '1171017') {
      if (!liveAtkByGroup.has(key)) liveAtkByGroup.set(key, { rows: 0, missingRows: 0, values: new Set() })
      const evidence = liveAtkByGroup.get(key)
      evidence.rows++
      if (finite(hit.atk)) evidence.values.add(number(hit.atk))
      else evidence.missingRows++
    }
    if (!group.identityBases.includes(identityBasis)) group.identityBases.push(identityBasis)
    const skillOwnerPrefix = /^\d{4}/.exec(moveId)?.[0]
    if (skillOwnerPrefix && skillOwnerPrefix !== owner) {
      const warning = `skill-prefix-mismatch:${skillOwnerPrefix}≠${owner}`
      if (!group.identityWarnings.includes(warning)) group.identityWarnings.push(warning)
    }
    const damage = number(hit.damage)
    const split = number(hit.hit_split)
    const fullRow = damage / split
    group.n++
    for (const column of OPEN_RAW_COLUMNS) {
      const value = hit[column]
      if (value !== null && value !== undefined && value !== '') group.rawNonempty[column] = (group.rawNonempty[column] ?? 0) + 1
    }
    group.damage += damage
    group.rowCalls += split
    group.fullRowMin = Math.min(group.fullRowMin, fullRow)
    group.fullRowMax = Math.max(group.fullRowMax, fullRow)
    if (group.sampleTimes.length < 3) group.sampleTimes.push(hit.time_s ?? null)
  }
  const all = [...groups.values()].map(group => ({
    ...group,
    ...(liveAtkByGroup.has(group.key) ? {
      rawLiveAtk: {
        source: 'raw.hits.atk',
        rows: liveAtkByGroup.get(group.key).rows,
        missingRows: liveAtkByGroup.get(group.key).missingRows,
        uniqueValues: [...liveAtkByGroup.get(group.key).values].sort((a, b) => a - b),
      },
    } : {}),
    realPerRowCall: group.damage / group.rowCalls,
    fullRowSpread: group.fullRowMax - group.fullRowMin,
    identityBasis: group.identityBases.length === 1 ? group.identityBases[0] : `mixed:${group.identityBases.join('+')}`,
  }))
  const totals = new Map()
  for (const group of all) {
    const key = `${group.agentId}|${group.moveId}`
    totals.set(key, (totals.get(key) ?? 0) + group.damage)
  }
  let selected = all
  if (!explicitMoves) {
    const top = Math.max(1, Number(options.top ?? 3))
    const allowed = new Set()
    for (const agentId of agents) {
      const moves = [...new Set(all.filter(g => g.agentId === agentId).map(g => g.moveId))]
      moves.sort((a, b) => (totals.get(`${agentId}|${b}`) ?? 0) - (totals.get(`${agentId}|${a}`) ?? 0) || a.localeCompare(b))
      for (const moveId of moves.slice(0, top)) allowed.add(`${agentId}|${moveId}`)
    }
    selected = all.filter(group => allowed.has(`${group.agentId}|${group.moveId}`))
  }
  selected.sort((a, b) => a.agentId.localeCompare(b.agentId) || a.moveId.localeCompare(b.moveId) || b.damage - a.damage)
  return {
    groups: selected,
    selectedMoves: [...new Set(selected.map(g => `${g.agentId}/${g.moveId}`))],
    rejected: [...rejected].map(([key, count]) => {
      const split = key.indexOf('|')
      return { moveId: key.slice(0, split), reason: key.slice(split + 1), count }
    }),
    scanned,
    identityGate: {
      candidates: scanned,
      hitCount: hits.length,
      ownerIdPresent,
      legacyOwnerNull,
      attackerMemberResolved,
      rejected: [...rejected]
        .filter(([key]) => /(?:unmatched|ambiguous)-attacker-member/.test(key))
        .map(([key, count]) => ({ reason: key.slice(key.indexOf('|') + 1), count })),
    },
  }
}

export function noAuditableGroupsMessage(reality) {
  if (reality.scanned === 0 && reality.identityGate?.legacyOwnerNull > 0) {
    return `legacy-owner-null: damage_owner_id 缺失，且选定 agent 的 raw attacker 未能经 build.member/teamOrder.member 精确唯一映射；需要唯一 member→agent_id，不得用 skill_id 前缀或名字联想。identityGate=${JSON.stringify(reality.identityGate)}；rejected=${JSON.stringify(reality.rejected)}`
  }
  return `没有可审直接伤害组；identityGate=${JSON.stringify(reality.identityGate)}；rejected=${JSON.stringify(reality.rejected)}`
}

function findRawLogForPack(packDir, config, replay) {
  const candidates = [
    join(packDir, 'combat-log.json'),
    join(packDir, '..', 'combat-log.json'),
    join(packDir, '..', '..', 'combat-log.json'),
    config?.source?.combatLog,
    replay?.input?.log ? resolve(packDir, replay.input.log) : null,
  ].filter(Boolean)
  for (const candidate of candidates) if (existsSync(candidate)) return resolve(candidate)
  throw new Error(`--pack 找不到实侧 combat-log.json；已查 ${candidates.join(', ')}。请使用含原始日志的 pack/战斗目录，不改用总伤猜单发。`)
}

function sourceFilesRawForPack(packDir, sourceFiles) {
  if (!Array.isArray(sourceFiles)) throw new Error('--pack sourceFiles-format-unsupported: replay.meta.sourceFiles 必须是 [{path,sha256,...}] 数组')
  const entries = sourceFiles.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`--pack sourceFiles-format-unsupported: sourceFiles[${index}] 不是对象`)
    if (typeof entry.path !== 'string' || !entry.path.trim()) throw new Error(`--pack sourceFiles-missing-path: sourceFiles[${index}].path 为空`)
    return { ...entry, resolvedPath: resolve(packDir, entry.path), index }
  })
  const matches = entries.filter(entry => basename(entry.resolvedPath) === 'combat-log.json')
  if (!matches.length) throw new Error('--pack sourceFiles-missing-path: replay.meta.sourceFiles 未提供 combat-log.json')
  if (matches.length !== 1) throw new Error(`--pack sourceFiles-ambiguous: combat-log.json 有 ${matches.length} 个候选：${matches.map(entry => entry.resolvedPath).join(', ')}`)
  const selected = matches[0]
  if (typeof selected.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(selected.sha256)) throw new Error(`--pack sourceFiles-format-unsupported: ${selected.resolvedPath} 缺有效 SHA-256`)
  if (!existsSync(selected.resolvedPath)) throw new Error(`--pack sourceFiles-missing-file: ${selected.resolvedPath}`)
  const rawBuffer = readFileSync(selected.resolvedPath)
  const actualSha256 = createHash('sha256').update(rawBuffer).digest('hex')
  const expectedSha256 = selected.sha256.toLowerCase()
  if (actualSha256 !== expectedSha256) throw new Error(`--pack sourceFiles-sha256-mismatch: ${selected.resolvedPath} expected=${expectedSha256} actual=${actualSha256}`)
  return {
    rawPath: selected.resolvedPath,
    rawBuffer,
    rawSource: {
      kind: 'replay.meta.sourceFiles', sourceFilesIndex: selected.index,
      path: selected.resolvedPath, bytes: rawBuffer.length,
      expectedSha256, actualSha256, verified: true,
    },
  }
}

export function loadSource(options) {
  if (Boolean(options.battle) === Boolean(options.pack)) throw new Error('--battle 与 --pack 必须且只能给一个')
  if (options.battle) {
    const base = process.env.COMBAT_SAVE_DIR || '/mnt/f/3.2/Combat Logs'
    const dir = resolve(base, options.battle)
    const rawPath = join(dir, 'combat-log.json')
    if (!existsSync(rawPath)) throw new Error(`战斗日志不存在: ${rawPath}`)
    return { mode: 'battle', battle: options.battle, dir, rawPath, raw: JSON.parse(readFileSync(rawPath, 'utf8')) }
  }
  const input = resolve(options.pack)
  const packDir = existsSync(join(input, 'pack', 'calculator-config.json')) ? join(input, 'pack') : input
  const configPath = join(packDir, 'calculator-config.json')
  const replayPath = join(packDir, 'calculator-replay.json')
  if (!existsSync(configPath) || !existsSync(replayPath)) throw new Error(`--pack 需要 calculator-config.json + calculator-replay.json: ${packDir}`)
  const config = JSON.parse(readFileSync(configPath, 'utf8'))
  const replay = JSON.parse(readFileSync(replayPath, 'utf8'))
  const hasSourceFiles = Object.prototype.hasOwnProperty.call(replay.meta ?? {}, 'sourceFiles')
  const selected = hasSourceFiles
    ? sourceFilesRawForPack(packDir, replay.meta.sourceFiles)
    : { rawPath: findRawLogForPack(packDir, config, replay), rawBuffer: null, rawSource: null }
  const rawBuffer = selected.rawBuffer ?? readFileSync(selected.rawPath)
  let raw
  try { raw = JSON.parse(rawBuffer.toString('utf8')) } catch (error) {
    if (hasSourceFiles) throw new Error(`--pack sourceFiles-format-unsupported: ${selected.rawPath} 不是有效 combat-log JSON：${error instanceof Error ? error.message : String(error)}`)
    throw error
  }
  return { mode: 'pack', battle: config.battle ?? options.pack, dir: dirname(selected.rawPath), packDir, configPath, replayPath, config, replay, rawPath: selected.rawPath, rawSource: selected.rawSource, raw }
}

function provenanceFor(source, skillPlans) {
  const labels = []
  if (source.mode === 'battle') labels.push('derived:extractFixture/teamOrder+build', 'unproven:automatic-resource-loop-is-not-real-cast-axis')
  else {
    labels.push('pack:nullPolicy-preserved')
    if (source.rawSource?.kind === 'replay.meta.sourceFiles') labels.push(`observed:pack.sourceFiles.sha256=${source.rawSource.actualSha256}`)
    for (const value of source.config?.nullPolicy?.rejectOnModeled ?? []) labels.push(`modeled:pack.${value}`)
    for (const warning of source.replay?.missing?.warnings ?? []) labels.push(`unproven:${warning}`)
  }
  for (const plan of Object.values(skillPlans)) for (const label of plan.labels) labels.push(`${plan.agentId}:${label}`)
  return [...new Set(labels)]
}

export function runEngineBridge(source, groups, skillPlans) {
  const requestPath = join(ROOT, '.zc', `single-hit-reconcile-request-${process.pid}-${Date.now()}.json`)
  const request = {
    format: FORMAT,
    mode: source.mode,
    battle: source.battle,
    rawPath: source.rawPath,
    dir: source.dir,
    configPath: source.configPath,
    replayPath: source.replayPath,
    agents: [...new Set(groups.map(g => g.agentId))],
    skillPlans,
    groups: groups.map(g => ({ key: g.key, agentId: g.agentId, moveId: g.moveId, state: g.state, n: g.n, rowCalls: g.rowCalls, realPerRowCall: g.realPerRowCall, ...(g.rawLiveAtk ? { rawLiveAtk: g.rawLiveAtk } : {}) })),
  }
  try {
    writeFileSync(requestPath, JSON.stringify(request))
    const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
    const child = spawnSync(npx, ['vitest', 'run', 'src/scripts/__tests__/singleHitReconcile.test.ts', '--maxWorkers=1'], {
      cwd: ROOT,
      env: { ...process.env, SINGLE_HIT_RECONCILE_ENGINE: 'run', SINGLE_HIT_RECONCILE_REQUEST: requestPath },
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    })
    const output = `${child.stdout ?? ''}
${child.stderr ?? ''}`
    const begin = output.indexOf(ENGINE_BEGIN)
    const end = output.indexOf(ENGINE_END)
    if (child.status !== 0 || begin < 0 || end < 0) {
      throw new Error(`引擎桥失败(exit=${child.status ?? child.error?.message})；${output.split('\n').slice(-35).join('\n')}`)
    }
    return JSON.parse(output.slice(begin + ENGINE_BEGIN.length, end).trim())
  } finally {
    try { unlinkSync(requestPath) } catch { /* 临时请求文件不存在不影响结果 */ }
  }
}

const OPEN_KINDS = new Set(['missing-seam', 'state-mismatch', 'missing-field', 'engine-gap', 'state-split-incomparable'])

function rawEvidenceFor(group, columns) {
  const scope = 'hits[agentId=' + group.agentId + ';moveId=' + group.moveId + ';stateKey=' + group.stateKey + ']'
  return columns.map(column => ({
    scope,
    columns: [column],
    nonempty: group.rawNonempty?.[column] ?? 0,
    total: group.n,
  }))
}

function openEvidenceFor(group, result) {
  const gap = String(result.gap ?? '')
  let kind = 'missing-field'
  let missing = []
  let reason = ''
  let rawColumns = []
  if (gap.startsWith('state-split-incomparable')) {
    kind = 'state-split-incomparable'
    missing = ['comparable.same-cast-strict-subset-normalization']
    reason = '同 cast 前段、另一状态互补行与 0.30 added 尾段的归一基准不同，原 ratio 仅作诊断，禁止作为普通 finite 闭合'
    rawColumns = ['skill_id', 'hit_split', 'added_damage']
  } else if (gap.startsWith('missing-seam:live-atk')) {
    kind = 'missing-seam'
    missing = ['diagnostic.livePanel.atk']
    reason = '同组 raw hits.atk 必须唯一且完整，才能经克隆诊断 panel 重算；缺值或非同态不得拟合'
    rawColumns = ['atk']
  } else if (gap.startsWith('state-mismatch:')) {
    kind = 'state-mismatch'
    const fields = gap.slice('state-mismatch:'.length).split('；')[0].split(',').map(x => x.trim()).filter(Boolean)
    missing = fields.map(field => 'engine.sameState.' + field)
    reason = '实战与引擎在这些字段上不同态，不能用队总或拟合系数猜同态：' + fields.join(', ')
    const map = {
      effective_def: ['effective_def'], def_multiplier: ['def_multiplier'], res_multiplier: ['res_multiplier'],
      crit_multiplier: ['crit_multiplier'], dmg_bonus_multiplier: ['dmg_bonus_multiplier'],
      'non-stun stunAppliedMult≠stunAlwaysMult': ['during_stun', 'stun_multiplier'],
      'critRate≠0': ['crit', 'crit_rate_pct'],
      stun_override: ['during_stun'], stun_multiplier: ['stun_multiplier'],
    }
    rawColumns = [...new Set(fields.flatMap(field => map[field] ?? []))]
  } else if (gap.startsWith('missing-seam:enemy-counterfactual')) {
    kind = 'missing-seam'
    missing = ['engine.enemyContext.defense/damageResistances', 'engine.sameState.effective_def/def_multiplier/res_multiplier']
    reason = '逐组敌人反事实缺少可校准的 raw 字段或非退化防御/抗性基数，不能后乘池行或猜同态'
    rawColumns = ['effective_def', 'def_multiplier', 'res_multiplier']
  } else if (gap.startsWith('missing-seam:per-instance-stun-execution-units')) {
    kind = 'missing-seam'
    missing = ['engine.adjustedResourceResult.executions[moveId].units']
    reason = '逐实例 stun 需要目标 moveId 的执行单位来构造行级 override，当前执行计划无法提供'
    rawColumns = ['skill_id', 'during_stun', 'stun_multiplier']
  } else if (gap.startsWith('missing-seam:per-instance-stunned')) {
    kind = 'missing-seam'
    missing = ['engine.execution.stunned=true', 'engine.execution.stunMultiplier']
    reason = '引擎只有聚合 stunCoverage，缺逐实例失衡执行输入，不能把覆盖率当作每 hit 同态'
    rawColumns = ['during_stun', 'stun_multiplier']
  } else if (gap.startsWith('missing-seam:axis')) {
    kind = 'missing-seam'
    missing = ['engine.execution.axisOutBlock', 'engine.execution.castIdentity']
    reason = '真轴行需要显式轴外执行块与 cast 身份，noAxisVulnShare 在轴模式无效'
    rawColumns = ['during_stun', 'stun_multiplier', 'castMoveId', 'fullActionBounds']
  } else if (gap.startsWith('missing-seam:dmg_taken/final_multiplier')) {
    kind = 'missing-seam'
    missing = ['engine.enemyDamageTaken', 'engine.finalMultiplier']
    reason = '日志存在特殊承伤或最终乘区，但引擎没有逐组同态输入通道'
    rawColumns = ['dmg_taken_multiplier', 'final_multiplier']
  } else if (gap.startsWith('missing-seam:引擎 formula')) {
    kind = 'missing-field'
    missing = ['engine.formula.defense', 'engine.formula.damageBonus', 'engine.formula.resistance']
    reason = '引擎行缺少可核对的状态证据，不能证明防御、增伤、抗性与实战同态'
    rawColumns = ['effective_def', 'def_multiplier', 'dmg_bonus_multiplier', 'res_multiplier']
  } else if (gap.startsWith('engine-direct-row-count=') || gap === 'engine-no-row-or-no-result' || gap === 'missing-engine-slot' || gap === 'missing-damage-panel' || gap === 'engine-row-lost-after-panel-rebuild') {
    kind = 'engine-gap'
    missing = ['engine.damagePoolRows.direct[agentId/moveId]', 'engine.bridge.result']
    reason = '实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害'
    rawColumns = ['skill_id', 'damage_owner_id', 'attacker']
  }
  const rowMatch = /^engine-direct-row-count=(\d+)$/.exec(gap)
  let rowCount = rowMatch ? Number(rowMatch[1]) : (result.engineRowId ? 1 : 0)
  let resultCount = result.engineRowId ? 1 : 0
  const engine = { rowCount, resultCount }
  if (gap === 'engine-row-lost-after-panel-rebuild') {
    rowCount = 0
    resultCount = 0
    engine.rowCount = 0
    engine.resultCount = 0
    engine.baseRowCount = 1
  }
  return {
    kind, missing, reason, rawColumns,
    rawEvidence: rawEvidenceFor(group, rawColumns),
    real: { n: group.n, rowCalls: group.rowCalls },
    engine,
  }
}

function segmentRowEvidence(row, window) {
  return {
    rawIndex: Number(row.rawIndex), resultSeq: Number(row.resultSeq), timeS: Number(row.timeS),
    officialGroupPath: String(row.officialGroupPath ?? ''), crit: row.crit, stunned: row.stunned,
    damage: row.damage == null ? null : Number(row.damage), hitSplit: Number(row.hitSplit),
    addedDamage: row.addedDamage == null ? null : Number(row.addedDamage),
    ...(window === undefined ? {} : { window: Number(window) }),
  }
}

/** 只消费 added-damage-segments 已证明的状态拆段证据；insufficient/no-added 一律不晋升。 */
export function applySegmentComparability(report, source, suppliedEvidence = null) {
  const evidencePath = join(ROOT, '.zc/reconcile/added-damage-segments.json')
  const evidence = suppliedEvidence ?? (existsSync(evidencePath) ? JSON.parse(readFileSync(evidencePath, 'utf8')) : null)
  if (!evidence || !source?.rawPath) return report
  const matched = evidence.reports?.find(item => item.groups?.some(group => resolve(group.rawPath ?? '') === resolve(source.rawPath)))
  if (!matched) return report
  if (evidence.format !== 'added-damage-segments/1' || evidence.check?.ok !== true) throw new Error('added-damage-segments 机检证据无效，禁止按普通 finite 放行')
  let incomparable = 0
  const groups = report.groups.map(group => {
    const candidate = matched.groups.find(item => item.key === group.key)
    if (!candidate || candidate.classification !== 'state-split-incomparable') return group
    if (!Number.isFinite(group.ratio) || group.status !== 'ok') throw new Error('state-split 证据对应的普通 finite 已漂移：' + group.key)
    if (candidate.reasons?.[0] !== 'same-cast-cross-state-added-tail-and-strict-subset-normalization'
      || !candidate.frontRows?.length || !candidate.crossStateTailEvidence?.length) {
      throw new Error('state-split 证据缺前段或跨状态尾段：' + group.key)
    }
    const windows = new Set(candidate.crossStateTailEvidence.map(item => item.window))
    const otherStateAddedTailRows = []
    const seen = new Set()
    for (const other of matched.groups) for (const window of other.crossStateTailEvidence ?? []) {
      if (!windows.has(window.window)) continue
      for (const row of window.addedTailRows ?? []) {
        if (row.officialGroupPath === candidate.officialJsonPath || Math.abs(Number(row.hitSplit) - 0.3) > 1e-9 || !Number.isFinite(Number(row.addedDamage))) continue
        const key = [window.window, row.rawIndex, row.resultSeq, row.officialGroupPath].join('|')
        if (seen.has(key)) continue
        seen.add(key)
        otherStateAddedTailRows.push(segmentRowEvidence(row, window.window))
      }
    }
    const crossStateTailEvidence = candidate.crossStateTailEvidence.map(window => ({
      window: Number(window.window), ownSplit: window.ownSplit, totalSplit: window.totalSplit,
      complementaryRows: (window.complementaryRows ?? []).map(row => segmentRowEvidence(row)),
      addedTailRows: (window.addedTailRows ?? []).map(row => segmentRowEvidence(row)),
    }))
    const evidenceGroup = { ...group, rawNonempty: { skill_id: group.n, hit_split: group.n, added_damage: candidate.ownAddedRows?.length ?? 0 } }
    const openEvidence = openEvidenceFor(evidenceGroup, { ...group, gap: 'state-split-incomparable' })
    openEvidence.segmentEvidence = {
      classification: candidate.classification,
      evidencePath: '.zc/reconcile/added-damage-segments.json ' + matched.reportPath + ' ' + candidate.officialJsonPath,
      officialJsonPath: candidate.officialJsonPath,
      rawPath: candidate.rawPath,
      canonicalWindows: [...windows],
      moveStateCount: candidate.moveStateCount,
      normalization: {
        real: 'Σdamage/Σhit_split（当前组前段或同状态段）',
        engine: 'result.perDamage（同引擎融合整段）',
        rule: 'strict-subset normalization：同窗口前段/另一状态互补行与0.30 added尾段不得混作同一rowCall基准；原比值仅诊断，不作闭合',
        tailHitSplit: 0.3,
      },
      frontRows: candidate.frontRows.map(row => segmentRowEvidence(row)),
      crossStateTailEvidence,
      otherStateAddedTailRows,
    }
    incomparable++
    return {
      ...group,
      status: 'systematic-open', comparable: false,
      diagnosticRatio: group.ratio, ratio: null,
      gap: 'state-split-incomparable:same-cast-cross-state-added-tail',
      labels: [...(group.labels ?? []), 'derived:state-split-incomparable-diagnosticRatio-only'],
      openEvidence,
    }
  })
  if (incomparable === 0) return report
  return {
    ...report,
    groups,
    segmentGate: {
      format: 'single-hit-segment-gate/1',
      evidenceFormat: evidence.format,
      evidenceMarker: evidence.check.marker,
      sourceReportPath: matched.reportPath,
      incomparable,
      insufficientEvidence: matched.groups.filter(item => item.classification === 'insufficient-evidence').length,
      promotedInsufficientEvidence: 0,
      evidenceInsufficientTotal: evidence.classificationCounts?.['insufficient-evidence'] ?? null,
    },
  }
}

export function checkOpenEvidence(report) {
  const failures = []
  const kindCounts = {}
  const openGroups = report.groups.filter(group => group.status !== 'ok')
  for (const group of openGroups) {
    const label = group.key || (group.agentId + '/' + group.moveId)
    const evidence = group.openEvidence
    const fail = message => failures.push(label + ': ' + message)
    if (!evidence || typeof evidence !== 'object') { fail('缺 openEvidence'); continue }
    if (!OPEN_KINDS.has(evidence.kind)) fail('坏 kind=' + String(evidence.kind))
    else kindCounts[evidence.kind] = (kindCounts[evidence.kind] ?? 0) + 1
    if (!Array.isArray(evidence.missing) || !evidence.missing.length || evidence.missing.some(x => typeof x !== 'string' || !x.trim())) fail('missing 为空或不完整')
    if (typeof evidence.reason !== 'string' || evidence.reason.trim().length < 8) fail('reason 缺失或过于模糊')
    if (!Array.isArray(evidence.rawColumns) || !evidence.rawColumns.length) fail('rawColumns 为空')
    if (!Array.isArray(evidence.rawEvidence)) fail('rawEvidence 不是数组')
    for (const column of evidence.rawColumns ?? []) {
      const entry = evidence.rawEvidence?.find(item => Array.isArray(item.columns) && item.columns.includes(column))
      if (!entry) { fail('rawEvidence 缺列 ' + column); continue }
      if (typeof entry.scope !== 'string' || !entry.scope) fail(column + ' 缺 scope')
      if (!Number.isInteger(entry.nonempty) || !Number.isInteger(entry.total) || entry.total !== group.n || entry.nonempty < 0 || entry.nonempty > entry.total) {
        fail(column + ' 缺 0/N 计数或计数不等于组 n')
      }
    }
    if (evidence.kind === 'state-split-incomparable') {
      const segment = evidence.segmentEvidence
      if (group.comparable !== false || group.ratio !== null || !Number.isFinite(group.diagnosticRatio)) fail('comparable=false / ratio=null / diagnosticRatio 不完整')
      if (!segment || segment.classification !== 'state-split-incomparable') { fail('缺 segmentEvidence'); continue }
      if (segment.normalization?.tailHitSplit !== 0.3 || typeof segment.normalization?.rule !== 'string' || !segment.normalization.rule.includes('strict-subset')) fail('缺归一基准说明')
      if (!Array.isArray(segment.frontRows) || !segment.frontRows.length) fail('缺前段 raw 行')
      if (!Array.isArray(segment.crossStateTailEvidence) || !segment.crossStateTailEvidence.length) fail('缺跨状态窗口证据')
      const validLocator = row => Number.isInteger(row.rawIndex) && Number.isInteger(row.resultSeq) && Number.isFinite(row.timeS) && typeof row.officialGroupPath === 'string' && row.officialGroupPath
      for (const row of segment.frontRows ?? []) if (!validLocator(row)) fail('前段 raw 行定位不完整')
      for (const window of segment.crossStateTailEvidence ?? []) {
        if (!window.complementaryRows?.some(row => validLocator(row) && row.officialGroupPath !== segment.officialJsonPath)) fail('窗口缺另一状态组互补行')
        if (!window.addedTailRows?.some(row => validLocator(row) && Math.abs(row.hitSplit - 0.3) <= 1e-9 && Number.isFinite(row.addedDamage))) fail('窗口缺 0.30 added 尾段')
      }
    }
    if (evidence.kind === 'engine-gap') {
      if (!Number.isInteger(evidence.real?.n) || evidence.real.n !== group.n) fail('engine-gap 缺 real n')
      if (!Number.isInteger(evidence.engine?.rowCount) || evidence.engine.rowCount < 0 || !Number.isInteger(evidence.engine?.resultCount) || evidence.engine.resultCount < 0) fail('engine-gap 缺 engine row/result 计数')
    }
  }
  return { ok: failures.length === 0, checked: openGroups.length, kindCounts, failures }
}
export function mergeEngineGroups(groups, engine) {
  const byKey = new Map((engine.results ?? []).map(result => [result.key, result]))
  return groups.map(group => {
    const result = byKey.get(group.key) ?? { status: 'systematic-open', gap: 'engine-no-row-or-no-result' }
    const ratio = result.status === 'ok' && Number.isFinite(result.enginePerRowCall)
      ? result.enginePerRowCall / group.realPerRowCall : null
    const { rawNonempty, rawLiveAtk, ...publicGroup } = group
    const merged = {
      ...publicGroup,
      status: ratio === null ? 'systematic-open' : 'ok',
      ratio,
      enginePerRowCall: result.enginePerRowCall ?? null,
      engineRowId: result.engineRowId ?? null,
      engineState: result.engineState ?? null,
      gap: ratio === null ? (result.gap ?? 'missing-ratio') : null,
      labels: result.labels ?? [],
    }
    if (result.enemyCounterfactual) merged.enemyCounterfactual = result.enemyCounterfactual
    if (result.liveAtkCounterfactual) merged.liveAtkCounterfactual = result.liveAtkCounterfactual
    if (ratio === null) merged.openEvidence = openEvidenceFor(group, result)
    return merged
  })
}

export function checkRegression(report, expected = CHECK_EXPECTED, tolerance = CHECK_TOLERANCE) {
  const failures = []
  const checked = []
  for (const move of report.selectedMoves) {
    const candidates = report.groups.filter(g => `${g.agentId}/${g.moveId}` === move && !g.state.crit && !g.state.stunned)
    const closable = candidates.filter(g => g.status === 'ok' && Number.isFinite(g.ratio))
    if (!closable.length) {
      failures.push(`${move}: 无非失衡未暴击闭合组 (${candidates.map(g => g.gap).filter(Boolean).join('; ') || '无实侧组'})`)
      continue
    }
    for (const group of closable) {
      checked.push({ move, key: group.key, ratio: group.ratio })
      if (Math.abs(group.ratio - expected) > tolerance) failures.push(`${move}: ratio=${group.ratio} 超出 ${expected}±${tolerance}`)
    }
  }
  return { ok: failures.length === 0 && checked.length > 0, expected, tolerance, checked, failures }
}

const fmt = (value, digits = 6) => Number.isFinite(value) ? Number(value).toFixed(digits) : '—'
export function renderMarkdown(report) {
  const lines = [
    '# 逐 moveId 同状态单发对账', '',
    `- 输入：\`${report.source}\`（${report.mode}）`,
    `- 选择：${report.selectedMoves.join(', ') || '无'}`,
    `- identityGate：候选 ${report.identityGate?.candidates ?? 0}；ownerId ${report.identityGate?.ownerIdPresent ?? 0}；legacy-owner-null ${report.identityGate?.legacyOwnerNull ?? 0}；attacker-member 解析 ${report.identityGate?.attackerMemberResolved ?? 0}`,
    `- 口径：实侧 Σdamage/Σhit_split；hit 不当 cast；n=命中行数；队总伤不参与单发闭合。`,
    ...(report.segmentGate ? [`- 状态拆段门：comparable=false ${report.segmentGate.incomparable}；insufficient 保持 ${report.segmentGate.insufficientEvidence}（晋升 0）；原 ratio 仅 diagnosticRatio。`] : []),
    `- 检查：${report.check ? (report.check.ok ? 'PASS' : 'FAIL') : '未启用（--check 仅用于指定真实回归）'}`,
    `- OPEN 证据门：${report.checkOpen ? (report.checkOpen.ok ? `PASS(${report.checkOpen.checked})` : 'FAIL') : '未启用'}`, '',
    '## 同态组', '',
    '| agent/move | identityBasis | crit | stun | n | rowCalls | 实战/rowCall | 引擎/rowCall | ratio | 状态键 / 缺口 |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---|',
  ]
  for (const group of report.groups) {
    const evidence = group.openEvidence
    const raw = evidence?.rawEvidence?.map(item => `${item.columns.join('+')}=${item.nonempty}/${item.total}`).join(', ')
    const open = evidence ? `<br>OPEN kind=${evidence.kind}; missing=${evidence.missing.join(', ')}; reason=${evidence.reason}; raw=${raw}` : ''
    const enemy = group.enemyCounterfactual ? `<br>enemyOverride=\`${JSON.stringify(group.enemyCounterfactual)}\`` : ''
    const segment = evidence?.segmentEvidence
    const segmentText = segment ? `<br>segment front=${segment.frontRows.map(row => `raw${row.rawIndex}/seq${row.resultSeq}@${row.timeS}`).join(',')}; paired0.30added=${segment.crossStateTailEvidence.flatMap(window => window.addedTailRows).map(row => `raw${row.rawIndex}/seq${row.resultSeq}@${row.timeS}(${row.officialGroupPath})`).join(',')}; otherStateFront=${segment.crossStateTailEvidence.flatMap(window => window.complementaryRows).map(row => `raw${row.rawIndex}/seq${row.resultSeq}@${row.timeS}(${row.officialGroupPath})`).join(',')}; normalization=${segment.normalization.rule}` : ''
    const diagnostic = Number.isFinite(group.diagnosticRatio) ? `<br>comparable=false; diagnosticRatio=${fmt(group.diagnosticRatio)}` : ''
    lines.push(`| ${group.agentId}/${group.moveId} | ${group.identityBasis} | ${group.state.crit} | ${group.state.stunned} | ${group.n} | ${fmt(group.rowCalls)} | ${fmt(group.realPerRowCall, 2)} | ${fmt(group.enginePerRowCall, 2)} | ${fmt(group.ratio, 6)} | \`${group.stateKey}\`${enemy}${open}${segmentText}${diagnostic}${group.gap ? `<br>gap: ${group.gap}` : ''} |`)
  }
  lines.push('', '## 派生 / 假设标签', '')
  for (const label of report.provenance) lines.push(`- ${label}`)
  if (report.rejected.length) {
    lines.push('', '## 拒绝混入', '', '| moveId | 原因 | 行数 |', '|---|---|---:|')
    for (const row of report.rejected) lines.push(`| ${row.moveId || '—'} | ${row.reason} | ${row.count} |`)
  }
  if (report.check && !report.check.ok) lines.push('', '## 检查失败', ...report.check.failures.map(x => `- ${x}`))
  if (report.checkOpen && !report.checkOpen.ok) lines.push('', '## OPEN 证据门失败', ...report.checkOpen.failures.map(x => `- ${x}`))
  lines.push('')
  return lines.join('\n')
}

function writeAtomic(path, content) {
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.tmp-${process.pid}`
  writeFileSync(temp, content)
  renameSync(temp, path)
}

export function reconcile(options) {
  const source = loadSource(options)
  if (source.rawSource?.kind === 'replay.meta.sourceFiles') console.log(`SOURCE_FILES_SHA256 ${JSON.stringify(source.rawSource)}`)
  const agents = options.agents.map(String)
  const moves = options.moves?.map(String) ?? []
  const reality = collectRealityGroups(source.raw, { agents, moves, top: options.top, fusionIds: loadFusionCandidateIds(ROOT) })
  if (!reality.groups.length) throw new Error(noAuditableGroupsMessage(reality))
  const cinemaByAgent = Object.fromEntries(decodeTable(source.raw.build).map(row => [String(row.agent_id), Number(row.cinema_level ?? 0)]))
  const skillPlans = buildSkillLevelPlan(source.raw, agents, cinemaByAgent)
  const engine = runEngineBridge(source, reality.groups, skillPlans)
  const report = {
    format: FORMAT,
    generatedAt: new Date().toISOString(),
    source: options.battle ?? options.pack,
    mode: source.mode,
    ...(source.rawSource ? { rawSource: source.rawSource } : {}),
    selectedMoves: reality.selectedMoves,
    identityGate: reality.identityGate,
    provenance: provenanceFor(source, skillPlans),
    skillPlans,
    engine: { path: engine.enginePath, buildAlignment: engine.buildAlignment ?? 'unknown', labels: engine.labels ?? [] },
    groups: mergeEngineGroups(reality.groups, engine),
    rejected: reality.rejected,
  }
  const gated = applySegmentComparability(report, source)
  Object.assign(report, gated)
  if (options.check) report.check = checkRegression(report)
  if (options.checkOpen) report.checkOpen = checkOpenEvidence(report)
  return report
}

export function parseArgs(argv) {
  const out = { agents: [], moves: [], top: 3, check: false, checkOpen: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} 缺参数`)
      return argv[++i]
    }
    if (arg === '--battle') out.battle = next()
    else if (arg === '--pack') out.pack = next()
    else if (arg === '--agents') out.agents = next().split(',').map(x => x.trim()).filter(Boolean)
    else if (arg === '--moves') out.moves = next().split(',').map(x => x.trim()).filter(Boolean)
    else if (arg === '--top') out.top = Number(next())
    else if (arg === '--check') out.check = true
    else if (arg === '--check-open') out.checkOpen = true
    else if (arg === '--json') out.json = next()
    else if (arg === '--markdown') out.markdown = next()
    else if (arg === '--help' || arg === '-h') out.help = true
    else throw new Error(`未知参数 ${arg}`)
  }
  if (!out.help && !out.agents.length) throw new Error('--agents 必填（逗号分隔 agentId）')
  if (!Number.isInteger(out.top) || out.top < 1) throw new Error('--top 必须是正整数')
  return out
}

export const USAGE = `node scripts/single-hit-reconcile.mjs --battle <日期/场次> --agents <逗号ID> [--top N | --moves <列表>] [--check] [--check-open] [--json <路径>] [--markdown <路径>]
node scripts/single-hit-reconcile.mjs --pack <路径> --agents <逗号ID> [--top N | --moves <列表>]`

export function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv)
  if (options.help) { console.log(USAGE); return 0 }
  const report = reconcile(options)
  const slug = String(options.battle ?? options.pack).replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-|-$/g, '')
  const jsonPath = resolve(options.json ?? join(ROOT, '.zc/reconcile', `${slug}.single-hit.json`))
  const markdownPath = resolve(options.markdown ?? join(ROOT, '.zc/reconcile', `${slug}.single-hit.md`))
  writeAtomic(jsonPath, JSON.stringify(report, null, 2) + '\n')
  writeAtomic(markdownPath, renderMarkdown(report))
  console.log(`JSON ${jsonPath}`)
  console.log(`MARKDOWN ${markdownPath}`)
  console.log(renderMarkdown(report))
  return (report.check && !report.check.ok) || (report.checkOpen && !report.checkOpen.ok) ? 1 : 0
}
