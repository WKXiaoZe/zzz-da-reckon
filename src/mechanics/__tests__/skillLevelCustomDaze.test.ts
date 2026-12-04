import { describe, expect, it } from 'vitest'
import { extractSkillExecutions } from '@/composables/resourceCalc/helpers'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { panelAt } from '@/core/panel'
import { getCinemaSkillLevelBonus, getSkillLevelCoef, getSkillLevelCoefAtLevel } from '@/core/skillLevel'
import { setupHarness } from '@/test/harness'

const CINEMA_LEVEL = 6
const CASES = [
  { agentId: '1091', moveId: '1091029', label: '星见雅/霜月三段' },
  { agentId: '1561', moveId: '1561007', label: '维琳娜/广域气旋#1' },
  { agentId: '1361', moveId: '1361_c4_duanli', label: '扳机/断离' },
] as const

async function probe(agentId: string, moveId: string, skillLevel?: number) {
  const teammate = agentId === '1561' ? '1181' : agentId === '1361' ? '1081' : ''
  const team: Parameters<typeof setupHarness>[0] = [
    { agentId, cinemaLevel: CINEMA_LEVEL, parryCount: 0, dodgeCounterCount: 0 },
    teammate ? { agentId: teammate, cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 } : '',
    '',
  ]
  const { config, catalog } = await setupHarness(team)
  for (const buff of config.globalBuffs) buff.enabled = false
  if (skillLevel === undefined) {
    delete config.team[0].skillLevelsByType
  } else {
    config.team[0].skillLevelsByType = {
      basic: skillLevel,
      dodge: skillLevel,
      special: skillLevel,
      chain: skillLevel,
      ultimate: skillLevel,
      assist: skillLevel,
    }
  }
  const calc = useResourceCalc()
  const resourceResult = calc.resourceResult.value
  const character = resourceResult?.characters.find(row => row.slot === 0 && row.agentId === agentId)
  const execution = character?.executions.find(row => row.moveId === moveId)
  if (!resourceResult || !character || !execution || execution.count <= 0) {
    throw new Error(`缺执行行 ${agentId}/${moveId}`)
  }
  if (execution.damageMultiplier === undefined) throw new Error(`缺 damageMultiplier ${agentId}/${moveId}`)
  const damageBefore = character.executions.map(row => row.damageMultiplier)
  const input = () => extractSkillExecutions(
    0,
    agentId,
    catalog.agentSkillsByAgentMap.get(agentId),
    resourceResult,
    catalog,
    panelAt(calc.panels.value, 0) ?? null,
    config,
  )
  const first = input()
  const second = input()
  expect(second, '同一执行快照重复提取必须幂等').toEqual(first)
  expect(character.executions.map(row => row.damageMultiplier), '失衡提取不得改写 damage 倍率').toEqual(damageBefore)
  const row = first.stunExecs.find(item => item.moveId === moveId)
  if (!row) throw new Error(`缺自定义失衡行 ${agentId}/${moveId}`)
  return {
    baseDaze: row.baseDaze,
    damageMultiplier: execution.damageMultiplier,
    executionSkillLevel: execution.skillLevel,
  }
}

describe.each(CASES)('$label 自定义转换技能等级通道', ({ agentId, moveId }) => {
  it('Lv1/Lv12 baseDaze 同源缩放，旧无显式等级路径零 delta，damage 倍率不变', async () => {
    const lv12 = await probe(agentId, moveId, 12)
    const lv1 = await probe(agentId, moveId, 1)
    const legacy = await probe(agentId, moveId)
    expect(lv12.baseDaze).toBeGreaterThan(0)
    expect(lv1.baseDaze).toBeCloseTo(lv12.baseDaze * getSkillLevelCoefAtLevel(1).dazeCoef, 8)
    const legacyExpected = lv12.baseDaze * getSkillLevelCoef(getCinemaSkillLevelBonus(CINEMA_LEVEL)).dazeCoef
    const legacyDelta = legacy.baseDaze - legacyExpected
    expect(legacyDelta).toBeCloseTo(0, 8)
    expect(lv1.damageMultiplier).toBe(lv12.damageMultiplier)
    expect(legacy.damageMultiplier).toBe(lv12.damageMultiplier)
    console.log(`[skill-level-custom-daze] ${agentId}/${moveId} Lv1=${lv1.baseDaze} Lv12=${lv12.baseDaze} legacyDelta=${legacyDelta} damageMultiplier=${lv12.damageMultiplier}`)
  }, 30_000)
})
