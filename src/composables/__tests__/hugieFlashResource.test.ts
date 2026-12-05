import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'

/** 1691 原始缺陷的完整资源管：真实 catalog → 角色配置 → 执行行；不手造能量费用夹具。 */
describe('[1691] 休琪闪能完整资源管', () => {
  it('C0地面强特60闪能，12条逐招回复进入记账表且平A秒回=2', async () => {
    const { catalog } = await setupHarness([
      { agentId: '1691', cinemaLevel: 0, wEngineId: '' },
      { agentId: '1301', cinemaLevel: 0 },
      { agentId: '1121', cinemaLevel: 0 },
    ])
    const { resourceConfig, resourceResult } = useResourceCalc()
    const skills = catalog.getAgentSkills('1691')!
    const gains = skills.categories.flatMap(c => c.moves).flatMap(m => m.rows
      .filter(r => r.id === 'flash_energy_recovery')
      .map(r => ({ moveId: String(m.id), gain: Number(r.values[0]) })))
    expect(gains).toHaveLength(12)
    const cfg = resourceConfig.value!.characters.find(c => c.agentId === '1691')!
    expect(cfg.isFlashUser).toBe(true)
    for (const { moveId, gain } of gains) expect(cfg.energyRecoveryByMoveId[moveId]).toBe(gain)
    expect(cfg.basicAttackRegenPerSec).toBe(2)
    const rows = resourceResult.value!.characters.find(c => c.agentId === '1691')!.executions
    expect(rows.find(r => r.moveId === '1691012')?.energyConsume).toBe(60)
  }, 120_000)

  it('C2地面强特费用改为50，逐招回复不清零', async () => {
    await setupHarness([
      { agentId: '1691', cinemaLevel: 2, wEngineId: '' },
      { agentId: '1301', cinemaLevel: 0 },
      { agentId: '1121', cinemaLevel: 0 },
    ])
    const { resourceConfig, resourceResult } = useResourceCalc()
    const cfg = resourceConfig.value!.characters.find(c => c.agentId === '1691')!
    expect(cfg.energyRecoveryByMoveId['1691001']).toBe(1.44)
    const rows = resourceResult.value!.characters.find(c => c.agentId === '1691')!.executions
    expect(rows.find(r => r.moveId === '1691012')?.energyConsume).toBe(50)
  }, 120_000)
})
