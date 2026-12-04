import type { AgentMechanicSpec } from './types'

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

// 同步消费者的启动依赖：catalog 合并全部 teamBuffs；defaultRowFusionRules 合并全部 rowFusions。
// specs/__tests__/ensure.test.ts 逐文件读取源 JSON，断言此清单不漏也不多。
export const STARTUP_SPEC_AGENT_IDS = [
  '1061',
  '1091',
  '1101',
  '1111',
  '1151',
  '1171',
  '1181',
  '1211',
  '1271',
  '1281',
  '1331',
  '1351',
  '1381',
  '1391',
  '1401',
  '1471',
  '1501',
  '1511',
  '1541',
  '1551',
  '1561',
  '1601',
  '1601v1',
  '1601v2',
  '1601v3',
  '1601v4',
  '1601v5',
  '1611',
  '1621',
  '1641',
  '1651',
  '1651v1',
  '1661',
  '1661v1',
  '1661v2',
  '1661v3',
  '1661v4',
] as const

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
