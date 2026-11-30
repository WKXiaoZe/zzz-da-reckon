import { describe, expect, it } from 'vitest'
import { moduleAgentIds, resolveTouchedAgentIds, teammateBuffAgentIds } from '../../../scripts/agent-history-guards.mjs'

describe('agent history guard scope', () => {
  it('maps changed mechanics and numeric agent specs without duplicates', () => {
    const modules = { map: { yixuan: '1411', jane: '1351' }, unresolved: [] }
    expect(resolveTouchedAgentIds([
      'src/mechanics/agents/yixuan.ts',
      'src/specs/agents/1521.json',
      'src/views/TeamComparePage.vue',
      'src/mechanics/agents/yixuan.ts',
    ], modules)).toEqual(['1411', '1521'])
    const realModules = moduleAgentIds()
    expect(realModules.map.yixuan).toMatch(/^\d{4}$/)
    expect(resolveTouchedAgentIds(['src/mechanics/agents/yixuan.ts'], realModules)).toEqual([realModules.map.yixuan])
  })

  it('keeps numeric spec scope even when the file is not on disk', () => {
    expect(resolveTouchedAgentIds(
      ['src/specs/agents/1521.json'],
      { map: {}, unresolved: [] },
      '/tmp/nonexistent-agent-history-root',
    )).toEqual(['1521'])
  })

  it('detects changed top-level teammate buff owners, including removals', () => {
    expect(teammateBuffAgentIds(
      [{ id: '1261', buffs: [{ value: 1 }] }, { id: '1141', buffs: [] }],
      [{ id: '1261', buffs: [{ value: 2 }] }],
    )).toEqual(['1261', '1141'])
    expect(teammateBuffAgentIds(
      [{ id: '1261', buffs: [] }],
      [{ id: '1261', buffs: [] }],
    )).toEqual([])
  })

  it('skips a draft module until it declares an agent ID', () => {
    expect(resolveTouchedAgentIds(
      ['src/mechanics/agents/newRole.ts'],
      { map: {}, unresolved: [] },
      '/tmp/nonexistent-agent-history-root',
    )).toEqual([])
  })
})
