import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { AgentMechanicModule } from '../types'

const betaModules = import.meta.glob<Record<string, unknown>>('../agents/beta/*.ts')

async function freshRegistry() {
  vi.resetModules()
  const registry = await import('@/mechanics/registry')
  const mechanics = await import('@/mechanics')
  return { registry, mechanics }
}

describe('按需角色机制注册', () => {
  it('全量 ensure 与旧静态入口的模块顺序、agentId 和设置缺省逐位一致', async () => {
    const { registry, mechanics } = await freshRegistry()
    expect(registry.getRegisteredAgentMechanics()).toEqual([])

    await mechanics.ensureAllAgentMechanics()

    const modules = mechanics.getRegisteredAgentMechanics().map((module, order) => ({
      order, id: module.id, agentIds: module.agentIds,
    }))
    const settings = mechanics.getRegisteredMechanicSettings().map(setting => ({
      id: setting.id, default: setting.default,
    }))
    const digest = createHash('sha256').update(JSON.stringify({ modules, settings })).digest('hex')
    expect(modules).toHaveLength(84)
    expect(settings).toHaveLength(191)
    // 同 HEAD 干净对拍：自动发现补齐 7 个完整 beta，模块 77→84、settings 190→191；digest 只锁这次有意增量。
    expect(digest).toBe('4be72f4ad69e0a32d433a3217a31f3dfac40a5905d3e95ad841a495d08f3301a')
  })

  it('只加载请求角色，后续换队仍按 canonical 顺序派发队伍钩子', async () => {
    const { registry, mechanics } = await freshRegistry()
    await mechanics.ensureAgentMechanics(['1041'])
    expect(registry.getRegisteredAgentMechanics().map(module => module.id)).toEqual(['agent:soldier11'])

    await mechanics.ensureAgentMechanics(['1561'])
    expect(registry.getRegisteredAgentMechanics().map(module => module.id)).toEqual(['agent:soldier11', 'agent:velina'])
    expect(mechanics.getRegisteredAgentMechanics().map(module => module.id)).toEqual(['agent:velina', 'agent:soldier11'])
    expect(mechanics.teamMechanicSlots([{ agentId: '1041' }, { agentId: '1561' }]).map(item => item.module.id))
      .toEqual(['agent:velina', 'agent:soldier11'])
  })

  it('共用设置缺省值时先加载静态顺序中的首个拥有者', async () => {
    const { registry, mechanics } = await freshRegistry()
    await mechanics.ensureAgentMechanics(['1601'])
    expect(registry.getRegisteredAgentMechanics().map(module => module.id)).toEqual(['agent:claret', 'agent:sunbringer'])
    expect(registry.getRegisteredMechanicSettings().find(setting => setting.id === 'gash.maimPriorityBias')?.default).toBe(100)
    expect(registry.getRegisteredMechanicSettings().find(setting => setting.id === 'sunbringer.parryComboAlign')?.default).toBe(60)
  })

  it('并发/重复 ensure 不重复注册，空槽与未知 id 保持无模块语义', async () => {
    const { registry, mechanics } = await freshRegistry()
    await Promise.all([
      mechanics.ensureAgentMechanics(['1401', '', null, undefined]),
      mechanics.ensureAgentMechanics(['1401', '9999']),
      mechanics.ensureAgentMechanics(['1401']),
    ])
    expect(registry.getRegisteredAgentMechanics().map(module => module.id)).toEqual(['agent:alice'])
    expect(registry.getAgentMechanic('9999')).toBeUndefined()
  })

  it.each([
    { agentId: '1601v6', moduleIds: ['agent:claret', 'agent:sunbringer', 'agent:1601v6'] },
    { agentId: '1661v5', moduleIds: ['agent:robin', 'agent:1661v5'] },
  ])('ensure $agentId 继承同家族依赖', async ({ agentId, moduleIds }) => {
    const { registry, mechanics } = await freshRegistry()
    await mechanics.ensureAgentMechanics([agentId])
    expect(registry.getRegisteredAgentMechanics().map(module => module.id)).toEqual(moduleIds)
  })

  it.each(Object.keys(betaModules))('ensure 注册磁盘完整模块而非 spec 骨架：%s', async path => {
    const { registry, mechanics } = await freshRegistry()
    const agentId = path.slice(path.lastIndexOf('/') + 1, -3)
    await mechanics.ensureAgentMechanics([agentId])
    const exported = await betaModules[path]!()
    const full = Object.values(exported).find(
      value => !!value && typeof value === 'object'
        && Array.isArray((value as AgentMechanicModule).agentIds)
        && (value as AgentMechanicModule).agentIds.includes(agentId),
    )
    expect(full).toBeDefined()
    expect(registry.getAgentMechanic(agentId)).toBe(full)
  })
})
