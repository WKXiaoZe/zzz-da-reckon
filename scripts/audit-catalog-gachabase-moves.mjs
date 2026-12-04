#!/usr/bin/env node
/** catalog ↔ gachabase 全库逐 moveId/字段只读对拍；从不写 catalog 或 raw。 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { auditGachabaseAgent, hasStrictIssues } from './lib/gachabase-move-rows.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const json = args.includes('--json')
const strict = args.includes('--strict')
const agentAt = args.indexOf('--agent')
const only = agentAt >= 0 ? args[agentAt + 1] : undefined
if (agentAt >= 0 && !only) {
  console.error('--agent 需要四位 agentId')
  process.exit(2)
}

try {
  const catalog = JSON.parse(readFileSync(join(root, 'public/static/catalog.json'), 'utf8'))
  const agents = catalog.agents.filter(agent => !agent.isTeammateOnly && (!only || String(agent.id) === only))
  if (only && !agents.length) throw new Error('catalog 未找到角色 ' + only)
  const issues = []
  const byType = {}
  const byField = {}
  let compared = 0
  let moveCount = 0
  let cachedAgents = 0
  for (const agent of agents) {
    const agentId = String(agent.id)
    const file = join(root, 'data/raw/gachabase', agentId + '.json')
    if (!existsSync(file)) {
      issues.push({ agentId, moveId: '', type: 'missing-cache' })
      continue
    }
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    const skills = (catalog.agentSkills ?? []).find(item => String(item.agentId) === agentId)
    const result = auditGachabaseAgent({ agentId, skills, gachabase: raw })
    cachedAgents++
    compared += result.compared
    moveCount += result.moveCount
    issues.push(...result.issues)
  }
  for (const issue of issues) {
    byType[issue.type] = (byType[issue.type] ?? 0) + 1
    if (issue.field) byField[issue.field] = (byField[issue.field] ?? 0) + 1
  }
  issues.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), 'en', { numeric: true }))
  const summary = { agents: agents.length, cachedAgents, moves: moveCount, compared, issues: issues.length, byType, byField }
  if (json) {
    console.log(JSON.stringify({ summary, issues }, null, 2))
  } else {
    console.log('catalog ↔ gachabase 只读对拍：' + JSON.stringify(summary))
    for (const issue of issues.slice(0, 80)) console.log(JSON.stringify(issue))
    if (issues.length > 80) console.log('… 其余 ' + (issues.length - 80) + ' 条用 --json 查看')
    console.log('默认 report-only；--strict 仅把 missing-row/unequal/magnitude-suspect 作为失败。')
  }
  if (strict && hasStrictIssues(issues)) process.exitCode = 1
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(2)
}
