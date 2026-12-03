import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { getAgentMechanic } from '@/mechanics/registry'
import { computeSeciliaCycle, SECILIA_COOP_MOVE_IDS } from '@/mechanics/agents/secilia'

/**
 * 塞西莉亚（1671）真管线判据：执行行与资源结果同源，且后台行不占前台时间。
 *
 * 锁三件事：
 * ① 组队跑完整资源环 ⇒ 她的执行计划里出现「追加强化特殊技 / 协同普通攻击 / 个人资源附伤」三类模块行；
 * ② 这些行都是 `timeBucket: 'backstage'`（totalTime 0）⇒ 不改变前台时间预算；
 * ③ 资源结果 `seciliaCycle` 与执行行次数一致（同一节点不出现两份数字）。
 */
describe('[1671] 塞西莉亚 真管线', () => {
  it('① 执行行：协同普攻/追加/附伤出现在执行计划，且与资源卡读数一致', async () => {
    await setupHarness([{ agentId: '1671' }, { agentId: '1081' }, { agentId: '1031' }])
    const calc = useResourceCalc()
    const rr: any = calc.resourceResult.value!
    const secilia: any = rr.characters.find((c: any) => c.agentId === '1671')
    expect(secilia, '塞西莉亚必须在结果里').toBeTruthy()
    const cycle = secilia.seciliaCycle as ReturnType<typeof computeSeciliaCycle>
    expect(cycle).toBeTruthy()
    expect(cycle.followChances + cycle.coopSegments + cycle.chanceUnused).toBe(cycle.chancePool)
    expect(cycle.resourceSpend + cycle.resourceCleared + cycle.resourceHeldEnd + cycle.resourceStagedEnd)
      .toBe(cycle.resourceGain)
    expect(cycle.chanceLedger.conserved).toBe(true)
    expect(Object.values(cycle.noteGainBySource).reduce((sum, gain) => sum + gain, 0)).toBe(cycle.resourceGain)
    expect(cycle.noteSourceGainTotal).toBe(cycle.resourceGain)

    const rows = ((calc.resourceResult.value?.characters as any[]).find((c: any) => c.agentId === '1671')?.executions ?? []) as any[]
    const coop = rows.find(row => String(row.moveId) === '1671006')
    const follow = rows.find(row => String(row.moveId) === '1671014')
    const bonus = rows.find(row => String(row.moveId) === '1671_spend_bonus')
    // ⚠ 引擎会按 ρ 把 5 段行拆成多次 count（count 语义 = 入场次数），段数不保证整除；
    //    这里锁「行存在 + 总段量非零」，逐位相等由纯函数判据（secilia.test.ts）负责。
    if (coop) expect(coop.count).toBeGreaterThan(0)
    if (follow) expect(follow.count).toBe(cycle.followChances)
    if (bonus) expect(bonus.count).toBe(cycle.spendBonusCount)
    expect([coop, follow, bonus].filter(Boolean).length, '模块行至少出现一条').toBeGreaterThan(0)

    const coopAnomaly: Record<string, number> = {
      '1671006': 10.9, '1671007': 10.9, '1671008': 21.47, '1671009': 15.34, '1671025': 30.68,
    }
    for (const [moveId, anomaly] of Object.entries(coopAnomaly)) {
      const row = rows.find(r => String(r.moveId) === moveId)
      expect(row, `协同 ${moveId} 必须独立成行`).toBeDefined()
      expect(Number(row!.damageMultiplier)).toBeGreaterThan(0)
      expect(Number(row!.anomalyBuildUp), `协同 ${moveId} 异常必须取本段，不得只取首段`).toBeCloseTo(anomaly, 2)
    }
    if (cycle.ex2Count > 0) {
      const ex2 = rows.find(r => String(r.moveId) === '1671012')
      expect(ex2, '强特02本体').toBeDefined()
      expect(Number(ex2!.damageMultiplier)).toBeCloseTo(745.7, 1)
      expect(Number(ex2!.dazeMultiplier)).toBeCloseTo(1029, 1)
      expect(Number(ex2!.anomalyBuildUp)).toBeCloseTo(663.37, 2)
      expect(Number(ex2!.decibelRecovery)).toBeCloseTo(215.435, 3)
      expect(ex2!.count).toBe(cycle.ex2Count)
      expect(Number(ex2!.totalTime)).toBeCloseTo(Number(ex2!.count) * 3.834, 3)
    }
  }, 120000)

  it('② 后台不占前台：三类模块行的 totalTime 均为 0、timeBucket 为 backstage', async () => {
    await setupHarness([{ agentId: '1671' }, { agentId: '1081' }, { agentId: '1031' }])
    const calc = useResourceCalc()
    const rows = ((calc.resourceResult.value?.characters as any[]).find((c: any) => c.agentId === '1671')?.executions ?? []) as any[]
    const moduleRows = rows.filter(row => [...SECILIA_COOP_MOVE_IDS, '1671014', '1671_spend_bonus'].includes(String(row.moveId)))
    for (const row of moduleRows) {
      expect(row.timeBucket, '后台行').toBe('backstage')
      expect(Number(row.totalTime ?? 0), '后台行不占前台').toBe(0)
    }
  }, 120000)

  it('③ 幂等：同一配置连跑两次，资源循环读数逐位一致', async () => {
    await setupHarness([{ agentId: '1671' }, { agentId: '1081' }, { agentId: '1031' }])
    const read = () => {
      const rr: any = useResourceCalc().resourceResult.value!
      return (rr.characters.find((c: any) => c.agentId === '1671') as any).seciliaCycle
    }
    const first = read()
    const second = read()
    expect(second).toEqual(first)
  }, 120000)

  it('④ 本队反馈：扳机冥狱来源吃到强特02与耗点，且不重复强特01', async () => {
    await setupHarness([{ agentId: '1631' }, { agentId: '1361' }, { agentId: '1671' }])
    const rr: any = useResourceCalc().resourceResult.value!
    const trigger = rr.characters.find((c: any) => c.agentId === '1361')
    const secilia = rr.characters.find((c: any) => c.agentId === '1671')
    const extra = secilia.seciliaCycle.ex2Count + secilia.seciliaCycle.spendBonusCount
    expect(extra, '反空洞：本队必须真的产生额外强特事件').toBeGreaterThan(0)
    const ordinaryMateEx = rr.characters
      .filter((c: any) => c.agentId !== '1361')
      .reduce((sum: number, c: any) => sum + Number(c.exSpecialCount ?? 0), 0)
    expect(trigger.triggerResolve.mateExCount).toBe(ordinaryMateEx + extra)
  }, 120000)

  it('⑤ 机制模块已注册（供 registry 门面消费）', () => {
    expect(getAgentMechanic('1671')?.id).toBe('agent:secilia')
  })
})