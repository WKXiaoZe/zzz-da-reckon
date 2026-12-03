#!/usr/bin/env node
/**
 * Replay 覆盖快照生成器：inventory + catalog + 正式报告声明 → coverage.md。
 *
 * 默认写文件；--check 只读，内容漂移时 exit 1。快照 deliberately 不含生成时间，
 * 否则每次 check 都会制造伪漂移。测试直接喂合成 inventory，不读本机日志。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { listBattleInventory } from './reconcile-reality.mjs'

const SCRIPT = fileURLToPath(import.meta.url)
const ROOT = resolve(dirname(SCRIPT), '..')
const DOC = join(ROOT, 'docs/replay-reports/coverage.md')
const REPORT_DIR = join(ROOT, 'docs/replay-reports')
const CATALOG = join(ROOT, 'public/static/catalog.json')

// 已查证的日志身份，不按相似名字猜测；Secilia 的随机后缀由 resolveLogId 特判。
const LOG_ALIASES = {
  'Astra Yao': '1311',
  Cissia: '1521',
  Lucia: '1451',
  Norma: '1571',
  Sunna: '1491',
  Yanagi: '1221',
}

const PRIORITY_TEAMS = [
  { priority: '1', ids: ['1601', '1621', '1661'], first: '2026-11-28/Battle 42', note: '' },
  { priority: '2', ids: ['1211', '1601', '1621'], first: '2026-11-23/Battle 8', note: '' },
  { priority: '3', ids: ['1391', '1451', '1471'], first: '2026-11-27/Battle 35', note: '' },
  { priority: '4', ids: ['1431', '1481', '1491'], first: '2026-11-27/Battle 28', note: '' },
  { priority: '5', ids: ['1371', '1391', '1451'], first: '2026-11-27/Battle 32', note: '' },
  { priority: '备选', ids: ['1211', '1591', '1621'], first: '2026-11-28/Battle 34', note: 'B5 只有局部实测' },
  { priority: '备选', ids: ['1331', '1541', '1581'], first: '2026-11-27/Battle 29', note: '旧版；不要与 3.5.0 Battle 6 混算' },
]

function normalizeName(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim()
}

function nameMap(agents) {
  const map = new Map()
  for (const agent of agents) {
    map.set(normalizeName(agent.name.zhCN), agent.id)
    map.set(normalizeName(agent.name.en), agent.id)
  }
  for (const [name, id] of Object.entries(LOG_ALIASES)) map.set(normalizeName(name), id)
  return map
}

function resolveLogId(value, byName, catalogIds) {
  const raw = String(value ?? '').trim()
  if (/^Secilia(?:\s|$)/i.test(raw) && catalogIds.has('1671')) return '1671'
  const id = byName.get(normalizeName(raw))
  return id && catalogIds.has(id) ? id : null
}

function isKnownNonAgent(value) {
  const raw = String(value ?? '').trim()
  return /^Ariel$/i.test(raw)
    || /^Bangboo(?:_|\s|$)/i.test(raw)
    || /^Sobek(?:\s|$)/i.test(raw)
    || /^Monster_/i.test(raw)
    || /^Girtablullu(?:\s|$)/i.test(raw)
}

function idsInFormalSurface(text, agents) {
  const ids = new Set()
  const catalogIds = new Set(agents.map(agent => agent.id))
  for (const match of String(text).matchAll(/(?<![0-9])[0-9]{4}(?![0-9])/g)) {
    if (catalogIds.has(match[0])) ids.add(match[0])
  }
  for (const agent of agents) {
    // 单字名（本/照）不能做松散子串匹配，否则“主样本/实战对照”会误报；显式 ID 仍由上方处理。
    if (agent.name.zhCN && [...agent.name.zhCN].length > 1 && String(text).includes(agent.name.zhCN)) ids.add(agent.id)
    if (agent.name.en) {
      const escaped = String(agent.name.en).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      if (new RegExp('(?<![a-z])' + escaped + '(?![a-z])', 'i').test(String(text))) ids.add(agent.id)
    }
  }
  return ids
}

/** 正式报告的唯一入口是 README 索引；目录里的未索引诊断稿不自动晋升。 */
export function indexedReportFiles(indexText) {
  const files = new Set()
  for (const match of String(indexText).matchAll(/\]\(([^)]+\.md)(?:#[^)]*)?\)/g)) {
    const file = match[1].replace(/^\.\//, '')
    if (file === 'coverage.md' || file.includes('/')) continue
    files.add(file)
  }
  return [...files].sort()
}

/** 只读报告标题、文件名和开篇队伍/主样本声明；正文诊断包不算正式点名。 */
export function extractFormalCoverage(reports, agents) {
  const byAgent = new Map(agents.map(agent => [agent.id, []]))
  const formalReports = reports.map(report => {
    const title = report.text.match(/^# .+$/m)?.[0] ?? ''
    const opening = report.text.split(/^##\s/m)[0]
    const declarations = opening.split(/\r?\n/).filter(line => /队伍|主样本/.test(line)).join('\n')
    const ids = new Set()
    for (const surface of [report.file, title, declarations]) {
      for (const id of idsInFormalSurface(surface, agents)) ids.add(id)
    }
    const agentIds = [...ids].sort()
    if (!agentIds.length) throw new Error('正式报告未在标题/文件名/开篇声明中点名角色：' + report.file)
    for (const id of agentIds) byAgent.get(id).push(report.file)
    return { file: report.file, agentIds }
  })
  const formalAgentIds = [...byAgent.entries()].filter(([, files]) => files.length).map(([id]) => id).sort()
  return { reportCount: reports.length, formalAgentIds, formalReports, reportsByAgent: byAgent }
}

function battleInfo(battle, agents, byName, catalogIds) {
  const buildIds = new Set((battle.build?.agents ?? []).map(row => String(row.agentId)).filter(id => catalogIds.has(id)))
  const startingIds = new Set()
  for (const name of new Set(battle.startingMembers ?? [])) {
    const id = resolveLogId(name, byName, catalogIds)
    if (id) startingIds.add(id)
  }
  // build.agent_id 是配装身份主证；startingStats 只补“这场见过谁”的存在性。
  const presentIds = new Set([...buildIds, ...startingIds])
  const rows = Number(battle.build?.rows ?? 0)
  const restoredRows = Number(battle.build?.restoredRows ?? 0)
  const unmatched = battle.build?.unmatchedStartingMembers ?? []
  const blockingUnmatched = unmatched.filter(name => !isKnownNonAgent(name))
  const everyStartingAgentBuilt = [...startingIds].every(id => buildIds.has(id))
  const complete = rows > 0
    && restoredRows === rows
    && buildIds.size === rows
    && startingIds.size === rows
    && everyStartingAgentBuilt
    && blockingUnmatched.length === 0
    && Number(battle.build?.discsRows ?? 0) === rows * 6
    && Number(battle.build?.substatRows ?? 0) === rows * 24
  const aligned = complete && battle.build?.alignment === 'observed' && battle.clock?.usableForTime === true
  const unproven = complete && !aligned
  return { battle, buildIds, startingIds, presentIds, blockingUnmatched, rows, restoredRows, complete, aligned, unproven }
}

function evidenceRank(info) {
  if (info.aligned) return 5
  if (info.unproven) return 4
  if (info.restoredRows > 0 && info.battle.build?.alignment === 'observed' && info.battle.clock?.usableForTime) return 3
  if (info.restoredRows > 0) return 2
  return 1
}

function compareBest(a, b) {
  return evidenceRank(b) - evidenceRank(a)
    || Number(b.battle.clock?.usableForTime) - Number(a.battle.clock?.usableForTime)
    || b.restoredRows - a.restoredRows
    || b.battle.id.localeCompare(a.battle.id, 'en', { numeric: true })
}

function bestSample(row) {
  if (!row.best) return '—'
  const kind = row.best.aligned ? 'aligned' : row.best.unproven ? 'unproven' : row.best.restoredRows ? '整队不完整' : '仅存在性'
  return row.best.battle.id + '（' + kind + '）'
}

function feasibility(row) {
  if (row.alignedCount) return '可选场；不等于已闭合'
  if (!row.logCount) return '不可：无实测日志'
  if (row.unprovenCount) return '仅诊断；不作同配装单发'
  return '不可：缺完整整队实测'
}

function blockedReason(row) {
  if (!row.logCount) return '无 combat-log；data/recordings 只有倍率契约，不是实测伤害'
  if (row.alignedCount) return '—'
  const best = row.best
  if (best && !best.buildIds.has(row.agentId)) return '只有 startingStats 存在性；缺完整整队 build'
  if (best?.unproven) {
    const reasons = []
    if (best.battle.build?.alignment !== 'observed') reasons.push('build 当局对齐=' + (best.battle.build?.alignment || 'unspecified'))
    if (!best.battle.clock?.usableForTime) reasons.push('时钟=' + (best.battle.clock?.mode || best.battle.clock?.invalid || 'missing'))
    return '完整 build 但未满足 aligned：' + reasons.join('；')
  }
  if (best?.restoredRows) {
    const missing = best.blockingUnmatched.length ? '；未匹配=' + best.blockingUnmatched.join('/') : ''
    return '整队 build 不完整（' + best.restoredRows + '/' + best.rows + missing + '）'
  }
  return '只有 startingStats 存在性；缺完整整队 build'
}

export function buildCoverageModel({ inventory, agents, reports }) {
  const catalogIds = new Set(agents.map(agent => agent.id))
  const byName = nameMap(agents)
  const infos = inventory.map(battle => battleInfo(battle, agents, byName, catalogIds))
  const formal = extractFormalCoverage(reports, agents)
  const formalIds = new Set(formal.formalAgentIds)
  const rows = agents.slice().sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })).map(agent => {
    const logs = infos.filter(info => info.presentIds.has(agent.id)).sort(compareBest)
    const row = {
      agentId: agent.id,
      name: agent.name.zhCN,
      formalReports: formal.reportsByAgent.get(agent.id).slice().sort(),
      logCount: logs.length,
      alignedCount: logs.filter(info => info.aligned).length,
      unprovenCount: logs.filter(info => info.unproven).length,
      best: logs[0] ?? null,
    }
    row.bestSample = bestSample(row)
    row.singleHit = feasibility(row)
    row.blockedReason = blockedReason(row)
    return row
  })
  const unformal = rows.filter(row => !formalIds.has(row.agentId))
  const unformalCounts = {
    aligned: unformal.filter(row => row.alignedCount > 0).length,
    unproven: unformal.filter(row => !row.alignedCount && row.unprovenCount > 0).length,
    partial: unformal.filter(row => !row.alignedCount && !row.unprovenCount && row.logCount > 0).length,
    none: unformal.filter(row => !row.logCount).length,
  }
  const versions = Object.entries(inventory.reduce((acc, battle) => {
    const version = String(battle.gameVersion || 'unknown').replace(/^CNBetaWin/, '')
    acc[version] = (acc[version] || 0) + 1
    return acc
  }, {})).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([version, count]) => ({ version, count }))
  const priorityTeams = PRIORITY_TEAMS.map(team => {
    const samples = infos.filter(info => info.complete && info.battle.clock?.usableForTime
      && String(info.battle.gameVersion).includes('3.4.5')
      && team.ids.every(id => info.buildIds.has(id)))
    return { ...team, names: team.ids.map(id => agents.find(agent => agent.id === id)?.name.zhCN || id), count: samples.length }
  })
  return {
    inventoryCount: inventory.length,
    catalogCount: agents.length,
    completeBattleCount: infos.filter(info => info.complete).length,
    alignedBattleCount: infos.filter(info => info.aligned).length,
    unprovenBattleCount: infos.filter(info => info.unproven).length,
    usableClockCount: infos.filter(info => info.battle.clock?.usableForTime).length,
    versions,
    formalReportCount: formal.reportCount,
    formalAgentIds: formal.formalAgentIds,
    formalReports: formal.formalReports,
    unformalCounts,
    agents: rows,
    priorityTeams,
  }
}

export function renderCoverageMarkdown(model) {
  const out = []
  out.push('# 其他队伍日志覆盖与下一步', '')
  out.push('> 本文件由 `scripts/reconcile-coverage.mjs` 生成，请勿手改。默认/`--write` 更新；`--check` 只读并在漂移时 exit 1。')
  out.push('> 快照不写生成时间：相同 inventory、catalog 与正式报告声明必须逐字节复现。')
  out.push('> 版本：' + model.versions.map(row => row.version + '=' + row.count).join('、') + '。跨版本不直接比绝对值。', '')
  out.push('## 输入可用性总览', '')
  out.push('- 当前 inventory=' + model.inventoryCount + ' 场，catalog=' + model.catalogCount + ' 名角色；完整整队 build ' + model.completeBattleCount + ' 场，其中 aligned=' + model.alignedBattleCount + '、unproven=' + model.unprovenBattleCount + '。')
  out.push('- ' + model.usableClockCount + ' 场有时钟可用于时间归一；missing、invalid 或 wall 不进入 aligned。')
  out.push('- 正式报告取 README 索引链接（coverage 不算，未索引诊断稿不算），当前 ' + model.formalReportCount + ' 份、正式点名 ' + model.formalAgentIds.length + ' 人；未正式点名 ' + (model.catalogCount - model.formalAgentIds.length) + ' 人。')
  const c = model.unformalCounts
  out.push('- 未正式点名角色：aligned 完整样本 ' + c.aligned + ' 人；完整 build 但 unproven ' + c.unproven + ' 人；只有缺整队 build 日志 ' + c.partial + ' 人；无日志 ' + c.none + ' 人。')
  out.push('- aligned = 完整整队 build + observed alignment + 可用非 wall 时钟；unproven = 完整整队 build 但未同时满足 aligned。完整整队按实际编队人数判定，不写死三人。')
  out.push('- 身份优先取 build.agent_id；startingStats 仅补日志存在性。正式点名只读报告标题、文件名和开篇队伍/主样本声明，正文提及或 .zc 诊断包不晋升为正式报告覆盖。')
  out.push('- **无日志不得写成可完成虚实单发；data/recordings 只有倍率契约，不是实测伤害。** 可选样本也不等于单发/次数/端到端已闭合。', '')
  out.push('## 优先接续：保留同版优先队伍', '')
  out.push('以下保留原优先顺序与原计数口径：3.4.5 内完整整队 build + 可用非 wall 时钟；其中 unproven 只能作假设夹具，不当作当局配装已证实。新增日志会重算数量。', '')
  out.push('| 优先级 | 队伍 | 可用样本 | 建议首场 |', '|---|---|---:|---|')
  for (const team of model.priorityTeams) {
    const first = team.first + (team.note ? '（' + team.note + '）' : '')
    out.push('| ' + team.priority + ' | ' + team.names.join('/') + ' | ' + team.count + ' | ' + first + ' |')
  }
  out.push('', '下一步按“样本→单发→次数/排轴→端到端”四层接续，不再只跑总伤。', '')
  out.push('## 全角色样本可用性矩阵', '')
  out.push('“单发可行性”只回答输入是否允许做同配装虚实对照，不覆盖各正式报告已经写明的四层结论。最佳样本按 aligned → unproven → 局部 build → 仅存在性选择。', '')
  out.push('| agentId | 名字 | 正式点名 | 日志场数 | aligned完整场数 | unproven完整场数 | 最佳样本 | 单发可行性 | blocked原因 |')
  out.push('|---|---|---|---:|---:|---:|---|---|---|')
  for (const row of model.agents) {
    const reports = row.formalReports.length ? row.formalReports.map(file => '[' + file + '](' + file + ')').join('<br>') : '—'
    out.push('| ' + [row.agentId, row.name, reports, row.logCount, row.alignedCount, row.unprovenCount, row.bestSample, row.singleHit, row.blockedReason].join(' | ') + ' |')
  }
  out.push('', '## 接续边界', '')
  out.push('- 有 build 三表不等于整队完整；整队完整也不等于配装属于当局。unproven/unavailable 只能作假设夹具或诊断。')
  out.push('- 旧场保留作同版结构证据；不同版本、敌人、打桩/增益条件不横比绝对值。异常/紊乱队还需 owner、异常身份与剩余时间等专项证据。')
  out.push('- 正式报告状态与逐场结论以报告自身及 README 索引为准；本矩阵只负责输入可用性和覆盖防漂移。')
  return out.join('\n') + '\n'
}

function loadInputs() {
  const catalog = JSON.parse(readFileSync(CATALOG, 'utf8'))
  const index = readFileSync(join(REPORT_DIR, 'README.md'), 'utf8')
  const reports = indexedReportFiles(index).map(file => ({ file, text: readFileSync(join(REPORT_DIR, file), 'utf8') }))
  return { inventory: listBattleInventory(), agents: catalog.agents, reports }
}

function firstDifference(expected, actual) {
  const a = expected.split('\n'), b = actual.split('\n')
  const i = a.findIndex((line, index) => line !== b[index])
  if (i >= 0) return '第 ' + (i + 1) + ' 行不同：磁盘=' + JSON.stringify(a[i]) + '；生成=' + JSON.stringify(b[i])
  return '仅文件尾或行数不同'
}

function main() {
  const args = process.argv.slice(2)
  if (args.some(arg => arg !== '--write' && arg !== '--check') || (args.includes('--write') && args.includes('--check'))) {
    console.error('用法：node scripts/reconcile-coverage.mjs [--write|--check]（默认 --write）')
    process.exitCode = 2
    return
  }
  const check = args.includes('--check')
  const model = buildCoverageModel(loadInputs())
  const actual = renderCoverageMarkdown(model)
  if (check) {
    const expected = readFileSync(DOC, 'utf8')
    if (expected !== actual) {
      console.error('coverage.md 已漂移；运行 node scripts/reconcile-coverage.mjs --write 更新。')
      console.error(firstDifference(expected, actual))
      process.exitCode = 1
      return
    }
    console.log('coverage.md 无漂移 · inventory=' + model.inventoryCount + ' · catalog=' + model.catalogCount + ' · 正式报告=' + model.formalReportCount + ' · 正式点名=' + model.formalAgentIds.length)
    return
  }
  writeFileSync(DOC, actual, 'utf8')
  console.log('已更新 docs/replay-reports/coverage.md · inventory=' + model.inventoryCount + ' · catalog=' + model.catalogCount + ' · 正式报告=' + model.formalReportCount + ' · 正式点名=' + model.formalAgentIds.length)
  console.log('未正式点名 ' + (model.catalogCount - model.formalAgentIds.length) + '：aligned=' + model.unformalCounts.aligned + ' · unproven=' + model.unformalCounts.unproven + ' · 缺整队=' + model.unformalCounts.partial + ' · 无日志=' + model.unformalCounts.none)
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT) main()
