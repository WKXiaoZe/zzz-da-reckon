import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { getAgentMechanic } from '@/mechanics/registry'

async function setup(cinemaLevel = 4, wEngineId = '14169') {
  return setupHarness([
    { agentId: '1691', cinemaLevel, wEngineId },
    { agentId: '1301', cinemaLevel: 0 },
    { agentId: '1121', cinemaLevel: 0 },
  ])
}

describe('[1691] 休琪真管线', () => {
  it('注册、25招、占位专武名称与C2/C4/14169执行行生效', async () => {
    const { catalog } = await setup()
    expect(getAgentMechanic('1691')?.id).toBe('agent:hugie')
    const skills = catalog.getAgentSkills('1691')!
    expect(skills.categories.flatMap(c => c.moves)).toHaveLength(25)
    expect(catalog.getWEngine('14169')?.name.zhCN).toBe('...')
    const rr: any = useResourceCalc().resourceResult.value!
    const hugie = rr.characters.find((c: any) => c.agentId === '1691')
    expect(hugie).toBeTruthy()
    const rows = hugie.executions as any[]
    const ground = rows.find(r => r.moveId === '1691012')
    expect(ground).toBeTruthy()
    expect(ground.energyConsume).toBe(50)
    expect(ground.dmgBonus).toBe(15)
    expect(ground.sheerDmgBonus).toBe(24)
    const c4 = rows.find(r => r.moveId === '1691004')
    expect(c4?.count).toBe(9)
    expect(c4?.totalDecibelRecovery).toBe(2430)
    expect(c4?.totalTime).toBe(0)
  }, 120000)

  it('C0无C4附加喧响行，管线可重复计算', async () => {
    await setup(0, '')
    const calc = useResourceCalc()
    const read = () => {
      const rr: any = calc.resourceResult.value!
      const hugie = rr.characters.find((c: any) => c.agentId === '1691')
      return {
        total: calc.teamTotalDamage.value,
        c4: hugie.executions.filter((r: any) => r.moveId === '1691004').length,
      }
    }
    const first = read()
    const second = read()
    expect(second).toEqual(first)
    expect(first.c4).toBe(0)
    expect(Number.isFinite(first.total)).toBe(true)
  }, 120000)
})
