#!/usr/bin/env node
/** 通用逐 moveId / 同状态单发对账。实侧只读日志；虚侧由 Vitest 桥复用公开引擎管线。 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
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

export function collectRealityGroups(raw, options = {}) {
  const agents = new Set((options.agents ?? []).map(String))
  const explicitMoves = options.moves?.length ? new Set(options.moves.map(String)) : null
  const fusionIds = options.fusionIds ?? new Set()
  const groups = new Map()
  const rejected = new Map()
  let scanned = 0
  const reject = (moveId, reason) => {
    const key = `${moveId || 'unknown'}|${reason}`
    rejected.set(key, (rejected.get(key) ?? 0) + 1)
  }
  for (const hit of decodeTable(raw.hits)) {
    const owner = String(hit.damage_owner_id ?? (String(hit.attacker ?? '').match(/^\d{4}$/)?.[0] ?? ''))
    if (!owner || !agents.has(owner)) continue
    const moveId = hit.skill_id == null || hit.skill_id === '' ? '' : String(hit.skill_id)
    if (explicitMoves && !explicitMoves.has(moveId)) continue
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
      n: 0, damage: 0, rowCalls: 0, fullRowMin: Infinity, fullRowMax: -Infinity, sampleTimes: [],
    })
    const group = groups.get(key)
    const damage = number(hit.damage)
    const split = number(hit.hit_split)
    const fullRow = damage / split
    group.n++
    group.damage += damage
    group.rowCalls += split
    group.fullRowMin = Math.min(group.fullRowMin, fullRow)
    group.fullRowMax = Math.max(group.fullRowMax, fullRow)
    if (group.sampleTimes.length < 3) group.sampleTimes.push(hit.time_s ?? null)
  }
  const all = [...groups.values()].map(group => ({
    ...group,
    realPerRowCall: group.damage / group.rowCalls,
    fullRowSpread: group.fullRowMax - group.fullRowMin,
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
  }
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
  const rawPath = findRawLogForPack(packDir, config, replay)
  return { mode: 'pack', battle: config.battle ?? options.pack, dir: dirname(rawPath), packDir, configPath, replayPath, config, replay, rawPath, raw: JSON.parse(readFileSync(rawPath, 'utf8')) }
}

function provenanceFor(source, skillPlans) {
  const labels = []
  if (source.mode === 'battle') labels.push('derived:extractFixture/teamOrder+build', 'unproven:automatic-resource-loop-is-not-real-cast-axis')
  else {
    labels.push('pack:nullPolicy-preserved')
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
    rawPath: source.rawPath,
    dir: source.dir,
    configPath: source.configPath,
    replayPath: source.replayPath,
    agents: [...new Set(groups.map(g => g.agentId))],
    skillPlans,
    groups: groups.map(g => ({ key: g.key, agentId: g.agentId, moveId: g.moveId, state: g.state })),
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

export function mergeEngineGroups(groups, engine) {
  const byKey = new Map((engine.results ?? []).map(result => [result.key, result]))
  return groups.map(group => {
    const result = byKey.get(group.key)
    if (!result) return { ...group, status: 'systematic-open', ratio: null, gap: 'engine-no-row-or-no-result' }
    const ratio = result.status === 'ok' && Number.isFinite(result.enginePerRowCall)
      ? result.enginePerRowCall / group.realPerRowCall : null
    return {
      ...group,
      status: ratio === null ? 'systematic-open' : 'ok',
      ratio,
      enginePerRowCall: result.enginePerRowCall ?? null,
      engineRowId: result.engineRowId ?? null,
      engineState: result.engineState ?? null,
      gap: ratio === null ? (result.gap ?? 'missing-ratio') : null,
      labels: result.labels ?? [],
    }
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
    `- 口径：实侧 Σdamage/Σhit_split；hit 不当 cast；n=命中行数；队总伤不参与单发闭合。`,
    `- 检查：${report.check ? (report.check.ok ? 'PASS' : 'FAIL') : '未启用（--check 仅用于指定真实回归）'}`, '',
    '## 同态组', '',
    '| agent/move | crit | stun | n | rowCalls | 实战/rowCall | 引擎/rowCall | ratio | 状态键 / 缺口 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---|',
  ]
  for (const group of report.groups) {
    lines.push(`| ${group.agentId}/${group.moveId} | ${group.state.crit} | ${group.state.stunned} | ${group.n} | ${fmt(group.rowCalls)} | ${fmt(group.realPerRowCall, 2)} | ${fmt(group.enginePerRowCall, 2)} | ${fmt(group.ratio, 6)} | \`${group.stateKey}\`${group.gap ? `<br>OPEN: ${group.gap}` : ''} |`)
  }
  lines.push('', '## 派生 / 假设标签', '')
  for (const label of report.provenance) lines.push(`- ${label}`)
  if (report.rejected.length) {
    lines.push('', '## 拒绝混入', '', '| moveId | 原因 | 行数 |', '|---|---|---:|')
    for (const row of report.rejected) lines.push(`| ${row.moveId || '—'} | ${row.reason} | ${row.count} |`)
  }
  if (report.check && !report.check.ok) lines.push('', '## 检查失败', ...report.check.failures.map(x => `- ${x}`))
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
  const agents = options.agents.map(String)
  const moves = options.moves?.map(String) ?? []
  const reality = collectRealityGroups(source.raw, { agents, moves, top: options.top, fusionIds: loadFusionCandidateIds(ROOT) })
  if (!reality.groups.length) throw new Error(`没有可审直接伤害组；scanned=${reality.scanned}；rejected=${JSON.stringify(reality.rejected)}`)
  const cinemaByAgent = Object.fromEntries(decodeTable(source.raw.build).map(row => [String(row.agent_id), Number(row.cinema_level ?? 0)]))
  const skillPlans = buildSkillLevelPlan(source.raw, agents, cinemaByAgent)
  const engine = runEngineBridge(source, reality.groups, skillPlans)
  const report = {
    format: FORMAT,
    generatedAt: new Date().toISOString(),
    source: options.battle ?? options.pack,
    mode: source.mode,
    selectedMoves: reality.selectedMoves,
    provenance: provenanceFor(source, skillPlans),
    skillPlans,
    engine: { path: engine.enginePath, buildAlignment: engine.buildAlignment ?? 'unknown', labels: engine.labels ?? [] },
    groups: mergeEngineGroups(reality.groups, engine),
    rejected: reality.rejected,
  }
  if (options.check) report.check = checkRegression(report)
  return report
}

export function parseArgs(argv) {
  const out = { agents: [], moves: [], top: 3, check: false }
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
    else if (arg === '--json') out.json = next()
    else if (arg === '--markdown') out.markdown = next()
    else if (arg === '--help' || arg === '-h') out.help = true
    else throw new Error(`未知参数 ${arg}`)
  }
  if (!out.help && !out.agents.length) throw new Error('--agents 必填（逗号分隔 agentId）')
  if (!Number.isInteger(out.top) || out.top < 1) throw new Error('--top 必须是正整数')
  return out
}

export const USAGE = `node scripts/single-hit-reconcile.mjs --battle <日期/场次> --agents <逗号ID> [--top N | --moves <列表>] [--check] [--json <路径>] [--markdown <路径>]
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
  return report.check && !report.check.ok ? 1 : 0
}
