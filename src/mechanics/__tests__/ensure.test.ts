import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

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
    expect(modules).toHaveLength(76)
    expect(settings).toHaveLength(190)
    // 由改造前静态 index 经 Vite SSR 实测冻结，不是从 ensure 清单重算的期望。
    expect(digest).toBe('126b0d180cee9fa788e7729543934079171bee44cd94ffd136dfc2df8541328b')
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
})
