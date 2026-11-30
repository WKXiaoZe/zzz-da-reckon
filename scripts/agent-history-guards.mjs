#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveModuleAgentId } from './zc.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function changedPaths(root = ROOT) {
  const tracked = execFileSync('git', ['diff', '--name-only', 'HEAD'], { cwd: root, encoding: 'utf8' })
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  return [...new Set((tracked + '\n' + untracked).split(/\r?\n/).filter(Boolean))]
}

export function moduleAgentIds(root = ROOT) {
  const directory = join(root, 'src/mechanics/agents')
  const map = {}
  const unresolved = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile() && entry.name.endsWith('.ts')) {
        const rel = relative(directory, path).replace(/\\/g, '/')
        const id = resolveModuleAgentId(readFileSync(path, 'utf8'))
        if (id) map[rel.replace(/\.ts$/, '')] = id
        else unresolved.push('src/mechanics/agents/' + rel)
      }
    }
  }
  if (existsSync(directory)) walk(directory)
  return { map, unresolved }
}

export function resolveTouchedAgentIds(paths, modules, root = ROOT) {
  const ids = new Set()
  const unresolved = new Set(modules.unresolved)
  for (const path of paths) {
    const module = path.match(/^src\/mechanics\/agents\/(.+)\.ts$/)
    if (module) {
      const key = module[1]
      let id = modules.map[key]
      if (!id && !existsSync(join(root, path))) {
        try {
          id = resolveModuleAgentId(execFileSync('git', ['show', 'HEAD:' + path], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) ?? undefined
        } catch {}
      }
      if (id) ids.add(id)
      // 已存在但未声明 agentIds：纯工具模块或 beta 草案；不是「角色改动」，跳过。
      // 解析失败但文件也不存在（改名/删除）同样跳过：没有可运行的角色。
      // catalog 过滤再兜底（beta 冻结副本可能声明非 catalog ID）。
      continue
    }
    const spec = path.match(/^src\/specs\/agents\/(\d{4})\.json$/)
    if (spec) ids.add(spec[1])
  }
  return [...ids].sort()
}

export function teammateBuffAgentIds(before, after) {
  const beforeById = new Map(before.map(entry => [String(entry.id), JSON.stringify(entry)]))
  const afterById = new Map(after.map(entry => [String(entry.id), JSON.stringify(entry)]))
  const ids = new Set()
  for (const id of new Set([...beforeById.keys(), ...afterById.keys()])) {
    if (beforeById.get(id) !== afterById.get(id) && /^\d{4}$/.test(id)) ids.add(id)
  }
  return [...ids]
}

function changedTeammateBuffIds(root, changed, ids) {
  const path = 'public/static/teammate-buffs.json'
  if (!changed.includes(path)) return
  let before = []
  try {
    before = JSON.parse(execFileSync('git', ['show', 'HEAD:' + path], { cwd: root, encoding: 'utf8' }))
  } catch {}
  const fullPath = join(root, path)
  const after = existsSync(fullPath) ? JSON.parse(readFileSync(fullPath, 'utf8')) : []
  for (const id of teammateBuffAgentIds(before, after)) ids.add(id)
}

export function catalogAgentIds(root = ROOT) {
  try {
    const catalog = JSON.parse(readFileSync(join(root, 'public/static/catalog.json'), 'utf8'))
    return new Set((catalog.agents ?? []).map(agent => String(agent.id)))
  } catch {
    return null
  }
}

export function changedAgentIds(root = ROOT) {
  const paths = changedPaths(root)
  const catalog = catalogAgentIds(root)
  const ids = new Set(resolveTouchedAgentIds(paths, moduleAgentIds(root), root))
  changedTeammateBuffIds(root, paths, ids)
  return [...ids].filter(id => catalog === null || catalog.size === 0 || catalog.has(id)).sort()
}

export function main(argv = process.argv.slice(2)) {
  const full = argv.includes('--all')
  const diagnostics = argv.includes('--diagnostics')
  const label = diagnostics ? 'Agent idempotency / fast-path diagnostic' : 'Agent history-independence guard'
  let ids
  try {
    ids = full ? [] : changedAgentIds(ROOT)
  } catch (error) {
    console.error('agent-history-guards: ' + (error instanceof Error ? error.message : String(error)))
    return 2
  }
  if (!full && ids.length === 0) {
    console.log('No changed role module/spec/buff IDs; ' + label + ' skipped.')
    return 0
  }
  if (full) console.log(label + ': all catalog roles.')
  else console.log(label + ' agents: ' + ids.join(', '))
  const env = { ...process.env, AGENT_GUARD_AGENT_IDS: JSON.stringify(ids) }
  if (full) env.AGENT_GUARD_FULL = '1'
  const testFile = diagnostics ? 'allAgentsGuards.test.ts' : 'agentHistoryGuards.test.ts'
  try {
    execFileSync('npx', ['vitest', 'run', 'src/core/__tests__/' + testFile], { cwd: ROOT, env, stdio: 'inherit' })
    return 0
  } catch (error) {
    return typeof error.status === 'number' && error.status !== 0 ? error.status : 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main())
