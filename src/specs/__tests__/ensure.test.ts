import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

async function freshSpecRegistry() {
  vi.resetModules()
  return import('@/specs/registry')
}

describe('spec 按需注册', () => {
  it('启动子集精确覆盖 teamBuffs + rowFusions 的同步消费者', async () => {
    const registry = await freshSpecRegistry()
    const dir = new URL('../agents/', import.meta.url)
    const expected = readdirSync(dir).filter(file => file.endsWith('.json')).flatMap(file => {
      const spec = JSON.parse(readFileSync(new URL(file, dir), 'utf8'))
      return (spec.teamBuffs?.length ?? 0) > 0 || (spec.rowFusions?.length ?? 0) > 0
        ? [file.slice(0, -5)] : []
    }).sort()
    expect([...registry.STARTUP_SPEC_AGENT_IDS].sort()).toEqual(expected)
    expect(registry.agentSpecs).toHaveLength(expected.length)
  })

  it('晚加载 spec 立即可查，并使可调项缓存失效重建', async () => {
    const registry = await freshSpecRegistry()
    const { specAdjustableRate } = await import('@/specs/resources')
    const startupRate = '1091.miyabi_frost_fall.miyabi_disorder_frost_fall_gain.rate'
    const lateRate = '1021.nekomata_purr.nekomata_frontline_gain.rate'
    expect(specAdjustableRate({}, startupRate)).toBe(1)
    expect(registry.getAgentSpec('1021')).toBeUndefined()
    expect(() => specAdjustableRate({}, lateRate)).toThrow('[specAdjustableRate]')

    await registry.ensureAgentSpecs(['1261', '1021'])

    expect(registry.getAgentSpec('1261')?.id).toBe('agent:1261')
    expect(registry.getAgentSpec('1021')?.id).toBe('agent:1021')
    expect(specAdjustableRate({}, lateRate)).toBe(1)
  })
})
