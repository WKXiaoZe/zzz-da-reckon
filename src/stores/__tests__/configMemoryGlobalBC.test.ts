import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useMemoryStore } from '@/stores/memory'

const RINA = '1211'
const LYCAON = '1141'

describe('schema v4 · B 类角色面板全局记忆', () => {
  it('主词条与手动副词条只按 agentId 写全局层；optimizer.* 不复制成角色字段', async () => {
    const { config } = await setupHarness([{ agentId: RINA }, '', ''])
    const memory = useMemoryStore()
    config.setMainStat(0, 4, 'defPct')
    config.setSubStatAllocation(0, { critRate: 3, atkPct: 2 })
    expect(memory.file.global.agentPanels).toEqual({})

    memory.recording = true
    config.setMainStat(0, 4, 'defPct')
    config.setSubStatAllocation(0, { critRate: 3, atkPct: 2 })
    config.setMechanicSetting('optimizer.substatCap', 17)

    expect(memory.file.global.agentPanels[RINA]).toEqual({
      mainStats: config.team[0].driveDisc.mainStats,
      subStatAllocation: { critRate: 3, atkPct: 2 },
      subStatAllocationManual: true,
    })
    expect(memory.file.teams).toEqual({})
    expect(memory.file.global.agentPanels[RINA]).not.toHaveProperty('optimizer.substatCap')
  })

  it('换人不自动套旧面板；显式载入才恢复同 agentId 的主词条与手动分配', async () => {
    const { config } = await setupHarness([{ agentId: RINA }, '', ''], { recommendedBuild: true })
    const memory = useMemoryStore()
    memory.recording = true
    config.setMainStat(0, 4, 'defPct')
    config.setSubStatAllocation(0, { critRate: 3, atkPct: 2 })
    const saved = memory.exportText()

    config.setAgent(0, LYCAON)
    expect(config.team[0].driveDisc.mainStats?.[4]).not.toBe('defPct')
    expect(config.team[0].driveDisc.subStatAllocation).not.toEqual({ critRate: 3, atkPct: 2 })
    config.applyMemoryReset()
    expect(config.team[0].driveDisc.mainStats?.[4]).not.toBe('defPct')

    config.setAgent(0, RINA)
    expect(config.team[0].driveDisc.mainStats?.[4]).not.toBe('defPct')
    expect(memory.importText(saved)).toBe(true)
    config.applyMemoryReset()
    expect(config.team[0].driveDisc.mainStats?.[4]).toBe('defPct')
    expect(config.team[0].driveDisc.subStatAllocation).toEqual({ critRate: 3, atkPct: 2 })
    expect(config.subStatAllocationManual[0]).toBe(true)
  })
})

describe('schema v4 · C 类敌人全局记忆', () => {
  it('切 Boss 用新预设而非旧 enemy；显式导入可恢复敌人与抗性', async () => {
    const { config } = await setupHarness([{ agentId: RINA }, '', ''])
    const memory = useMemoryStore()
    memory.recording = true
    config.setEnemy({ hp: 123456, battleTime: 200 })
    config.setResistance('damage', 'fire', 0.2)
    const saved = memory.exportText()
    expect(memory.file.global.enemy).toMatchObject({ hp: 123456, battleTime: 200 })
    expect(memory.file.teams).toEqual({})

    const tables = {
      damageResistances: { ...config.enemy.damageResistances },
      stunResistances: { ...config.enemy.stunResistances },
      anomalyResistances: { ...config.enemy.anomalyResistances },
    }
    config.applyBossPreset(
      { id: 'new-boss' },
      { phaseId: 'new-phase', hp: 987654, stunValue: 20000, defense: 1000, level: 70, bossAnomalyCoeff: 1.1, ...tables },
      { stunVuln: 1.5, stunTime: 10 },
      { battleTime: 180, shieldCount: 0, energyShield: 0 },
    )
    expect(config.enemy.hp).toBe(987654)
    expect(config.enemy.battleTime).toBe(180)

    expect(memory.importText(saved)).toBe(true)
    config.applyMemoryReset()
    expect(config.enemy.hp).toBe(123456)
    expect(config.enemy.battleTime).toBe(200)
    expect(config.enemy.damageResistances.fire).toBe(0.2)
  })
})
