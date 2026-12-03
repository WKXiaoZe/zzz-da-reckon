#!/usr/bin/env node
/**
 * @zc-candidate missing-log-targets
 * 29 名无日志角色的标准夹具单发期望值；actual 永远为空，不进入正式对账统计。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const FORMAT = 'missing-log-targets/1'
export const ROLE_IDS = Object.freeze([
  '1011', '1021', '1031', '1041', '1051', '1061', '1071', '1081', '1091', '1101',
  '1111', '1121', '1131', '1151', '1161', '1181', '1201', '1241', '1271', '1281',
  '1291', '1301', '1321', '1351', '1381', '1421', '1441', '1461', '1531',
])

/* 只选首段普攻、明确的强化特殊技与终结技直伤；多段逐招审核，不选 DoT/异常 tick。 */
export const ROLE_MOVE_CANDIDATES = Object.freeze({
  '1011': ['1011001', '1011011'], '1021': ['1021001', '1021012'], '1031': ['1031001', '1031304', '1031305'],
  '1041': ['1041001', '1041017'], '1051': ['1051001', '1051016'], '1061': ['1061001', '1061018'],
  '1071': ['1071001', '1071013', '1071019'], '1081': ['1081002', '1081019'], '1091': ['1091001', '1091018'],
  '1101': ['1101001', '1101401', '1101402'], '1111': ['1111001', '1111017'], '1121': ['1121001', '1121008', '1121015'],
  '1131': ['1131001', '1131019'], '1151': ['1151001', '1151012', '1151017'], '1161': ['1161001', '1161019'],
  '1181': ['1181001', '1181010'], '1201': ['1201001', '1201014'], '1241': ['1241001', '1241023'],
  '1271': ['1271001', '1271008', '1271014'], '1281': ['1281001', '1281014'], '1291': ['1291001', '1291009', '1291018'],
  '1301': ['1301001', '1301015', '1301016'], '1321': ['1321001', '1321016'], '1351': ['1351001', '1351012'],
  '1381': ['1381001', '1381015'], '1421': ['1421001', '1421006', '1421013'], '1441': ['1441001', '1441019'],
  '1461': ['1461001', '1461015'], '1531': ['1531001', '1531016'],
})

export const STANDARD_PROFILE = Object.freeze({
  id: 'standard-prefab-v1', status: 'assumed/standard', observed: false,
  enemy: { fixture: 'BASELINE_ENEMY', status: 'assumed/standard', observed: false },
  panel: { fixture: 'recommendedBuild+productionBasicWeights', status: 'assumed/standard', observed: false },
  team: { fixture: 'solo-target-slot0-empty-slot1-slot2-C0-potential6', status: 'assumed/standard', observed: false },
  skillLevels: { fixture: 'catalog-default-Lv12', level: 12, status: 'assumed/standard', observed: false },
  timeWindow: {
    fixture: 'BASELINE_ENEMY.battleTime+non-axis+noAxisVulnShare=0',
    crit: 'engine-panel-expected', status: 'assumed/standard', observed: false,
  },
})

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const ENGINE_BEGIN = '---MISSING-LOG-TARGETS-JSON---'
const ENGINE_END = '---MISSING-LOG-TARGETS-END---'
export const JSON_PATH = join(ROOT, '.zc/reconcile/missing-log-targets.json')
export const MARKDOWN_PATH = join(ROOT, 'docs/replay-reports/missing-log-targets.md')
export const USAGE = [
  'node scripts/prepare-missing-log-targets.mjs --write',
  'node scripts/prepare-missing-log-targets.mjs --check',
  '--write 经公开 Vitest 引擎桥重建 JSON+Markdown；--check 重算并检查不变量与漂移。',
].join('\n')

export function roleRequests() {
  return ROLE_IDS.map(agentId => ({ agentId, moveIds: [...ROLE_MOVE_CANDIDATES[agentId]] }))
}

export function runEngineBridge(roles = roleRequests()) {
  const requestPath = join(ROOT, '.zc', 'missing-log-targets-request-' + process.pid + '-' + Date.now() + '.json')
  try {
    writeFileSync(requestPath, JSON.stringify({ format: FORMAT, roles }))
    const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
    const child = spawnSync(npx, ['vitest', 'run', 'src/scripts/__tests__/prepareMissingLogTargets.test.ts', '--maxWorkers=1'], {
      cwd: ROOT,
      env: { ...process.env, MISSING_LOG_TARGETS_ENGINE: 'run', MISSING_LOG_TARGETS_REQUEST: requestPath },
      encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    })
    const output = String(child.stdout ?? '') + '\n' + String(child.stderr ?? '')
    const begin = output.indexOf(ENGINE_BEGIN)
    const end = output.indexOf(ENGINE_END)
    if (child.status !== 0 || begin < 0 || end < 0) {
      throw new Error('引擎桥失败(exit=' + String(child.status ?? child.error?.message) + ')；' + output.split('\n').slice(-35).join('\n'))
    }
    return JSON.parse(output.slice(begin + ENGINE_BEGIN.length, end).trim())
  } finally {
    try { unlinkSync(requestPath) } catch { }
  }
}

function errorMessage(error) { return error instanceof Error ? error.message : String(error) }
function fallbackEngine(error) {
  const reason = 'engine-bridge:' + errorMessage(error)
  return {
    enginePath: 'setupHarness/store→useResourceCalc→damagePoolRows（调用失败）', fixtures: [],
    results: roleRequests().flatMap(role => role.moveIds.map(moveId => ({ agentId: role.agentId, moveId, status: 'blocked', gap: reason }))),
  }
}

export function createManifest(engine, generatedAt = new Date().toISOString()) {
  const results = Array.isArray(engine.results) ? engine.results : []
  const fixtures = new Map((engine.fixtures ?? []).map(row => [String(row.agentId), row]))
  const roles = roleRequests().map(request => {
    const candidates = request.moveIds.map(moveId => {
      const result = results.find(row => String(row.agentId) === request.agentId && String(row.moveId) === moveId)
      return result ?? { agentId: request.agentId, moveId, status: 'blocked', gap: 'engine-no-result' }
    })
    const expectedTargets = candidates.filter(row => row.status === 'ok').slice(0, 3).map(row => ({
      moveId: String(row.moveId), expectedDamage: Number(row.expectedDamage),
      expectedDamageSource: 'engine:damagePoolRows[].perDamage',
      engineRowId: String(row.engineRowId), engineRowName: String(row.engineRowName ?? ''),
      engineFormula: String(row.engineFormula ?? ''), actual: null,
      reconcileStatus: 'missing-real-log', evidenceStatus: 'assumed/standard', observed: false,
    }))
    const candidateRejections = candidates.filter(row => row.status !== 'ok').map(row => ({
      moveId: String(row.moveId), reason: String(row.gap ?? 'engine-not-ok'),
    }))
    const blockedReason = expectedTargets.length ? null
      : '没有可审直接伤害引擎行：' + (candidateRejections.map(row => row.moveId + '=' + row.reason).join('；') || '无候选')
    return {
      agentId: request.agentId, status: expectedTargets.length ? 'ready' : 'blocked',
      reconcileStatus: 'missing-real-log', actual: null,
      evidenceStatus: 'assumed/standard', observed: false, assumptionProfile: STANDARD_PROFILE.id,
      standardFixture: fixtures.get(request.agentId) ?? { agentId: request.agentId, status: 'assumed/standard', observed: false },
      candidateMoveIds: request.moveIds, expectedTargets, candidateRejections, blockedReason,
    }
  })
  const engineSucceeded = roles.filter(role => role.expectedTargets.length > 0).length
  return {
    format: FORMAT, generatedAt,
    scope: {
      kind: 'prefab-no-real-log', actual: null, reconcileStatus: 'missing-real-log',
      excludedFromFormal19: true, excludedFromAlignedStatistics: true,
      note: '标准假设虚侧期望值；不是实测、不是虚实闭合、不是 aligned 样本。',
    },
    assumptionProfiles: { [STANDARD_PROFILE.id]: STANDARD_PROFILE },
    engine: {
      path: String(engine.enginePath ?? ''), expectedValueField: 'damagePoolRows[].perDamage', handwrittenDamageFormula: false,
    },
    summary: {
      roles: roles.length, engineSucceeded, blocked: roles.length - engineSucceeded,
      expectedTargets: roles.reduce((sum, role) => sum + role.expectedTargets.length, 0),
    },
    roles,
  }
}

export function validateManifest(manifest) {
  const errors = []
  if (manifest?.format !== FORMAT) errors.push('format')
  const roles = Array.isArray(manifest?.roles) ? manifest.roles : []
  if (roles.length !== ROLE_IDS.length) errors.push('roles 必须恰29')
  if (roles.map(role => String(role.agentId)).join(',') !== ROLE_IDS.join(',')) errors.push('roles 顺序/名单不符')
  for (const role of roles) {
    const label = String(role.agentId)
    if (role.actual !== null || role.reconcileStatus !== 'missing-real-log') errors.push(label + ': actual/reconcileStatus')
    if (!Array.isArray(role.expectedTargets)) errors.push(label + ': expectedTargets 非数组')
    if ((role.expectedTargets?.length ?? 0) < 1 && !role.blockedReason) errors.push(label + ': 缺 expectedTargets/blockedReason')
    if ((role.expectedTargets?.length ?? 0) > 3) errors.push(label + ': 超过3招')
    if (!Array.isArray(role.candidateMoveIds) || role.candidateMoveIds.length < 1 || role.candidateMoveIds.length > 3) errors.push(label + ': 候选必须1-3')
    for (const target of role.expectedTargets ?? []) {
      if (target.actual !== null || target.reconcileStatus !== 'missing-real-log') errors.push(label + '/' + target.moveId + ': actual/reconcileStatus')
      if (!Number.isFinite(target.expectedDamage) || target.expectedDamage <= 0) errors.push(label + '/' + target.moveId + ': expectedDamage')
      if (target.expectedDamageSource !== 'engine:damagePoolRows[].perDamage') errors.push(label + '/' + target.moveId + ': 非引擎来源')
      if (!role.candidateMoveIds?.includes(String(target.moveId))) errors.push(label + '/' + target.moveId + ': 非候选')
    }
  }
  const visit = (value, path) => {
    if (!value || typeof value !== 'object') return
    if (value.observed === true || value.evidenceStatus === 'observed') errors.push(path + ': standard 不得为 observed')
    if (String(value.status ?? '').includes('observed')) errors.push(path + ': status 不得为 observed')
    for (const [key, child] of Object.entries(value)) visit(child, path + '.' + key)
  }
  visit(manifest?.assumptionProfiles, 'assumptionProfiles')
  visit(roles, 'roles')
  if (manifest?.scope?.excludedFromFormal19 !== true || manifest?.scope?.excludedFromAlignedStatistics !== true) errors.push('必须排除正式19/aligned统计')
  if (manifest?.engine?.handwrittenDamageFormula !== false) errors.push('禁止手写伤害公式')
  return errors
}

const display = value => Number.isFinite(value) ? Number(value).toFixed(2) : '—'
function gapLayerMarkdown(manifest) {
  const blockedIds = manifest.roles.filter(role => role.status === 'blocked').map(role => role.agentId)
  const blockedText = blockedIds.length
    ? blockedIds.join('/') + ' 则是“当前直伤候选均无引擎 direct row”的执行行/映射缺口叠加无日志数据缺口，即使补日志也需先解决 direct-row=0'
    : '当前没有角色级 direct-row blocked'
  return '- 缺口分层：' + manifest.summary.engineSucceeded + ' 名 ready 角色在当前预制招式上只有实战日志数据缺口（不代表其全部招式已建模）；'
    + blockedText + '。此结论不扩大为“整个角色完全未建模”，最终由direct-row三分类工具判定是应产未产、本无独立direct还是moveId映射错。'
}
export function renderMarkdown(manifest) {
  const lines = [
    '# 29名无日志角色：引擎单发期望值预制', '',
    '> **仅虚侧标准假设，不是实测闭合。** 所有 actual=null、reconcileStatus=missing-real-log；BASELINE_ENEMY、推荐配装、单人队、Lv12、180秒时间窗均为 assumed/standard。不得进入正式19人或 aligned 统计。', '',
    '- 引擎：' + manifest.engine.path,
    '- 期望值字段：damagePoolRows[].perDamage；没有手写伤害公式。',
    '- 覆盖：' + manifest.summary.roles + ' 人；引擎成功 ' + manifest.summary.engineSucceeded + '；BLOCKED ' + manifest.summary.blocked + '；期望招 ' + manifest.summary.expectedTargets + '。',
    gapLayerMarkdown(manifest), '',
    '| agentId | 状态 | moveId → 引擎期望值 | actual | blocked/候选缺口 |',
    '|---|---|---|---|---|',
  ]
  for (const role of manifest.roles) {
    const targets = role.expectedTargets.map(row => row.moveId + ' → ' + display(row.expectedDamage)).join('<br>') || '—'
    const gaps = [role.blockedReason, ...role.candidateRejections.map(row => row.moveId + ': ' + row.reason)].filter(Boolean).join('<br>') || '—'
    lines.push('| ' + role.agentId + ' | ' + role.status + ' | ' + targets + ' | null | ' + gaps + ' |')
  }
  lines.push('', '## 声明假设', '',
    '- 敌人：BASELINE_ENEMY（assumed/standard，observed=false）。',
    '- 面板与配装：推荐配装 + productionBasicWeights（assumed/standard，observed=false）。',
    '- 队伍：目标角色单独在 slot0，C0、potential6，其余槽为空（assumed/standard，observed=false）。',
    '- 技能等级：catalog 默认 Lv12（assumed/standard，observed=false）。',
    '- 时间窗：BASELINE_ENEMY.battleTime=180 秒，非轴、noAxisVulnShare=0；暴击按引擎面板期望（assumed/standard，observed=false）。',
    '- 只接受唯一直伤行；轴行、非唯一行、非正有限值与失衡窗未排除者一律 blocked，不拿 DoT/异常 tick 补位。', '')
  return lines.join('\n')
}

function stableManifest(manifest) {
  const { generatedAt, ...stable } = manifest
  return JSON.stringify(stable, null, 2) + '\n'
}
function writeAtomic(path, content) {
  mkdirSync(dirname(path), { recursive: true })
  const temp = path + '.tmp-' + process.pid
  writeFileSync(temp, content)
  renameSync(temp, path)
}

export function parseArgs(argv) {
  if (argv.includes('--help') || argv.includes('-h')) return { help: true }
  const write = argv.includes('--write')
  const check = argv.includes('--check')
  if (write === check) throw new Error('必须且只能给 --write 或 --check')
  if (argv.some(arg => !['--write', '--check'].includes(arg))) throw new Error('未知参数')
  return { help: false, write, check }
}

export function mainPrepareMissingLogTargets(argv, options = {}) {
  const args = parseArgs(argv)
  const write = options.write ?? console.log
  if (args.help) { write(USAGE); return 0 }
  let engine
  try { engine = (options.engineRunner ?? runEngineBridge)() }
  catch (error) {
    if (options.engineRunner) throw error
    engine = fallbackEngine(error)
  }
  const manifest = createManifest(engine)
  const errors = validateManifest(manifest)
  if (errors.length) throw new Error('生成结果机器判据失败：' + errors.join('；'))
  const markdown = renderMarkdown(manifest)
  if (args.write) {
    writeAtomic(JSON_PATH, JSON.stringify(manifest, null, 2) + '\n')
    writeAtomic(MARKDOWN_PATH, markdown)
    write('JSON ' + JSON_PATH)
    write('MARKDOWN ' + MARKDOWN_PATH)
  } else {
    if (!existsSync(JSON_PATH) || !existsSync(MARKDOWN_PATH)) throw new Error('--check 前先用 --write 生成清单')
    const disk = JSON.parse(readFileSync(JSON_PATH, 'utf8'))
    const diskErrors = validateManifest(disk)
    if (diskErrors.length) throw new Error('盘上清单机器判据失败：' + diskErrors.join('；'))
    if (stableManifest(disk) !== stableManifest(manifest)) throw new Error('JSON 与当前引擎/名单漂移；请检查归因后重跑 --write')
    if (readFileSync(MARKDOWN_PATH, 'utf8') !== markdown) throw new Error('Markdown 与当前生成器漂移；请重跑 --write')
    write('CHECK PASS 名单/actual/null/standard/manifest漂移')
  }
  write('SUMMARY roles=' + manifest.summary.roles + ' engineSucceeded=' + manifest.summary.engineSucceeded + ' BLOCKED=' + manifest.summary.blocked + ' expectedTargets=' + manifest.summary.expectedTargets)
  write('OUTPUT actual=null reconcileStatus=missing-real-log formal19=excluded aligned=excluded')
  return 0
}
