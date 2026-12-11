import type { AgentMechanicSpec } from './types'
import { STARTUP_SPEC_AGENT_IDS } from './startupAgentIds'

export { STARTUP_SPEC_AGENT_IDS }

/**
 * spec 的同步查询表 + 异步装载：启动只预置目录合并/默认行融合必需的角色，其余随角色 ensure。
 * import.meta.glob 在这里只产生动态 loader；完整 JSON 不再经 eager import 进入首屏静态图。
 * 数组本身保持同一引用，stores/config 等既有同步消费者无需改写。
 */
const specLoaders = import.meta.glob('./agents/*.json', { import: 'default' })
const specPaths = Object.keys(specLoaders)
const specPathByAgentId = new Map(specPaths.map(path => [path.slice(path.lastIndexOf('/') + 1, -5), path]))
const loadedByPath = new Map<string, AgentMechanicSpec>()
const pendingByPath = new Map<string, Promise<void>>()

export const agentSpecs: AgentMechanicSpec[] = []

function syncAgentSpecs(): void {
  const ordered = specPaths.flatMap(path => {
    const spec = loadedByPath.get(path)
    return spec ? [spec] : []
  })
  agentSpecs.splice(0, agentSpecs.length, ...ordered)
}

function loadSpecPath(path: string): Promise<void> {
  if (loadedByPath.has(path)) return Promise.resolve()
  const existing = pendingByPath.get(path)
  if (existing) return existing
  const loader = specLoaders[path]
  if (!loader) return Promise.resolve()
  const pending = loader().then(module => {
    loadedByPath.set(path, module as AgentMechanicSpec)
    syncAgentSpecs()
  }).finally(() => {
    pendingByPath.delete(path)
  })
  pendingByPath.set(path, pending)
  return pending
}

export function ensureAgentSpecs(agentIds: Iterable<string | null | undefined>): Promise<void> {
  const paths = [...agentIds].flatMap(agentId => {
    if (!agentId || getAgentSpec(agentId)) return []
    const path = specPathByAgentId.get(agentId)
    return path ? [path] : []
  })
  return Promise.all([...new Set(paths)].map(loadSpecPath)).then(() => undefined)
}

export function ensureAllAgentSpecs(): Promise<void> {
  return Promise.all(specPaths.map(loadSpecPath)).then(() => undefined)
}

export function ensureStartupAgentSpecs(): Promise<void> {
  return ensureAgentSpecs(STARTUP_SPEC_AGENT_IDS)
}

export function getAgentSpec(agentId: string): AgentMechanicSpec | undefined {
  return agentSpecs.find(spec => spec.agentIds.includes(agentId))
}

export function getAgentSpecsByAgentId(): Map<string, AgentMechanicSpec> {
  const map = new Map<string, AgentMechanicSpec>()
  for (const spec of agentSpecs) {
    for (const agentId of spec.agentIds) {
      map.set(agentId, spec)
    }
  }
  return map
}

// 必须在任何同步消费者求值前完成；生产/测试的后续 ensure 共享同一份动态加载缓存。
await ensureStartupAgentSpecs()
