import { describe, expect, it } from 'vitest'
import { computePanelPhases } from '@/composables/resourceCalc/panelPhases'
import { useResourceCalc } from '@/composables/useResourceCalc'
import {
  KOLEDA_ADDITIONAL_CHAIN_MAX_STACKS,
  KOLEDA_ADDITIONAL_CHAIN_PER_STACK,
  KOLEDA_C1_STUN,
  KOLEDA_C2_CD_SECONDS,
  KOLEDA_C2_ENERGY,
  KOLEDA_C4_DMG_PER_CHARGE,
  KOLEDA_C6_EXPLOSION_MULT,
  KOLEDA_CORE_STUN,
  computeKoledaC2Energy,
  computeKoledaCycle,
  koledaMechanic,
} from '@/mechanics/agents/koleda'
import { setupHarness } from '@/test/harness'
import { axisTableDirectMove } from '@/composables/resourceCalc/axisTableDirect'

async function setup(mateId = '1121', cinemaLevel = 0) {
  const result = await setupHarness([
    { agentId: '1101', cinemaLevel, parryCount: 0, dodgeCounterCount: 0 },
    { agentId: mateId, cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 },
  ])
  for (const buff of result.config.globalBuffs) buff.enabled = false
  return result
}

function cycle(overrides: Partial<Parameters<typeof computeKoledaCycle>[0]> = {}) {
  return computeKoledaCycle({
    cinemaLevel: 6,
    additionalActive: true,
    chainStunCoverage: 1,
    c1Coverage: 1,
    c4ChargeStacks: 2,
    exSpecialCount: 3,
    chainCount: 2,
    ultimateCount: 1,
    ...overrides,
  })
}

describe('珂蕾妲（1101）总量', () => {
  it('额外能力连携增伤=35%×2层按覆盖率，未激活为0', () => {
    expect(cycle({ additionalActive: true }).additionalChainDmg).toBe(
      KOLEDA_ADDITIONAL_CHAIN_PER_STACK * KOLEDA_ADDITIONAL_CHAIN_MAX_STACKS)
    expect(cycle({ additionalActive: true, chainStunCoverage: 0.5 }).additionalChainDmg).toBe(35)
    expect(cycle({ additionalActive: false }).additionalChainDmg).toBe(0)
  })

  it('影画1衔接失衡与影画4充能增伤按命座/滑块门控', () => {
    expect(cycle({ cinemaLevel: 1 }).c1StunBonus).toBe(KOLEDA_C1_STUN)
    expect(cycle({ cinemaLevel: 0 }).c1StunBonus).toBe(0)
    expect(cycle({ cinemaLevel: 4, c4ChargeStacks: 2 }).c4DmgBonus).toBe(KOLEDA_C4_DMG_PER_CHARGE * 2)
    expect(cycle({ cinemaLevel: 4, c4ChargeStacks: 1 }).c4DmgBonus).toBe(KOLEDA_C4_DMG_PER_CHARGE)
    expect(cycle({ cinemaLevel: 3 }).c4DmgBonus).toBe(0)
  })

  it('影画2按实际强特次数与45秒机会上限回能，低命座和零强特为0', () => {
    expect(KOLEDA_C2_CD_SECONDS).toBe(45)
    expect(computeKoledaC2Energy({ cinemaLevel: 1, battleTime: 180, exSpecialCount: 10 })).toBe(0)
    expect(computeKoledaC2Energy({ cinemaLevel: 2, battleTime: 180, exSpecialCount: 0 })).toBe(0)
    expect(computeKoledaC2Energy({ cinemaLevel: 2, battleTime: 180, exSpecialCount: 2 })).toBe(2 * KOLEDA_C2_ENERGY)
    expect(computeKoledaC2Energy({ cinemaLevel: 2, battleTime: 180, exSpecialCount: 10 })).toBe(4 * KOLEDA_C2_ENERGY)
  })

  it('影画6爆炸次数=强特+连携+终结次数之和', () => {
    expect(cycle({ cinemaLevel: 6, exSpecialCount: 3, chainCount: 2, ultimateCount: 1 }).c6ExplosionCount).toBe(6)
    expect(cycle({ cinemaLevel: 5, exSpecialCount: 3 }).c6ExplosionCount).toBe(0)
  })
})

describe('珂蕾妲生产能量管线', () => {
  it('影画2回能从C1的0变为非零bonusEntries，并受180秒4次上限约束', async () => {
    const { config } = await setup('1121', 1)
    const calc = useResourceCalc()
    const read = () => {
      const row = calc.resourceResult.value!.characters.find(c => c.agentId === '1101')!
      return {
        bonus: row.energySource.bonusEntries.find(e => e.key === 'koledaC2EnergyGift')?.value ?? 0,
        cycle: row.koledaCycle?.c2Energy ?? 0,
      }
    }
    expect(read()).toEqual({ bonus: 0, cycle: 0 })
    config.team[0].cinemaLevel = 2
    const c2 = read()
    expect(c2.bonus).toBeGreaterThan(0)
    expect(c2.bonus).toBeLessThanOrEqual(4 * KOLEDA_C2_ENERGY)
    expect(c2.cycle).toBe(c2.bonus)
  })
})

describe('珂蕾妲执行行与定向结算', () => {
  const cfgWith = (cinema: number, extra: Record<string, unknown> = {}) => ({
    exSpecialMoveId: '1101105',
    chainMoveId: '1101301',
    ultimateMoveId: '1101401',
    koledaCinemaLevel: cinema,
    panel: { additionalAbilityActive: 1 },
    ...extra,
  })

  it.each([
    [0, 1, 0], [1.99, 1, 0], [2, 1, 1], [6, 1, 1], [6, 0, 0],
  ])('平A池 %s 秒、%s份升温资格仅能兑现 %s 套', (pool, charges, casts) => {
    const executions = [{ moveId: 'basic_attack', count: 0, totalTime: pool, totalEnergyRecovery: pool * 3, totalDecibelRecovery: pool * 2 }]
    koledaMechanic.buildExecutions!({
      cfg: cfgWith(0, { koledaFurnaceBasicSeconds: 2 }),
      state: { exSpecialCount: charges, ultimateCount: 0, chainCountTotal: 0 },
      executions,
    } as unknown as Parameters<NonNullable<typeof koledaMechanic.buildExecutions>>[0])
    const used = casts * 2
    const normal = executions.find(row => row.moveId === 'basic_attack')!
    const enhanced = executions.find(row => row.moveId === '1101005')
    expect(enhanced?.count ?? 0).toBe(casts)
    expect(enhanced?.totalTime ?? 0).toBe(used)
    expect(normal.totalTime).toBeCloseTo(pool - used)
    expect(normal.totalEnergyRecovery).toBeCloseTo((pool - used) * 3)
    expect(normal.totalDecibelRecovery).toBeCloseTo((pool - used) * 2)
  })

  it('核心被动强特失衡+60%并叠加影画1，特殊技只吃影画1', () => {
    const ex: any = { moveId: '1101105', category: 'special' }
    const special: any = { moveId: '1101101', category: 'special' }
    koledaMechanic.patchExecutions!({
      cfg: cfgWith(1),
      state: { exSpecialCount: 1, ultimateCount: 0, chainCountTotal: 0 },
      executions: [ex, special],
    } as any)
    expect(ex.stunBuildUpBonus).toBe(KOLEDA_CORE_STUN + KOLEDA_C1_STUN)
    expect(special.stunBuildUpBonus).toBe(KOLEDA_C1_STUN)
  })

  it('连携吃额外能力增伤与影画4，终结只吃影画4', () => {
    const chain: any = { moveId: '1101301', category: 'chain' }
    const ult: any = { moveId: '1101401', category: 'chain' }
    koledaMechanic.patchExecutions!({
      cfg: cfgWith(4),
      state: { exSpecialCount: 0, ultimateCount: 1, chainCountTotal: 1 },
      executions: [chain, ult],
    } as any)
    expect(chain.dmgBonus).toBe(70 + KOLEDA_C4_DMG_PER_CHARGE * 2)
    expect(ult.dmgBonus).toBe(KOLEDA_C4_DMG_PER_CHARGE * 2)
  })

  it('影画6生成360%火伤合成行，低命座不生成', () => {
    const execs: any[] = []
    koledaMechanic.buildExecutions!({
      cfg: cfgWith(6),
      state: { exSpecialCount: 3, ultimateCount: 1, chainCountTotal: 2 },
      executions: execs,
    } as any)
    const boom = execs.find(e => e.moveId === '1101_c6_saturation_explosion')
    expect(boom.count).toBe(6)
    expect(boom.damageMultiplier).toBe(KOLEDA_C6_EXPLOSION_MULT)
    expect(boom.element).toBe('fire')

    const execs0: any[] = []
    koledaMechanic.buildExecutions!({
      cfg: cfgWith(5),
      state: { exSpecialCount: 3, ultimateCount: 1, chainCountTotal: 2 },
      executions: execs0,
    } as any)
    expect(execs0.find(e => e.moveId === '1101_c6_saturation_explosion')).toBeUndefined()
  })
})

describe('珂蕾妲完整计算链', () => {
  it('额外能力由同阵营/命破队友激活，异阵营击破队友不激活', async () => {
    for (const mateId of ['1121', '1441']) {
      const { catalog, config } = await setup(mateId)
      expect((computePanelPhases(0, config, catalog)!.inCombat as any).additionalAbilityActive).toBe(1)
    }
    const neg = await setup('1141')
    expect((computePanelPhases(0, neg.config, neg.catalog)!.inCombat as any).additionalAbilityActive ?? 0).toBe(0)
  })

  it('资源池写入珂蕾妲循环', async () => {
    await setup('1121', 6)
    const calc = useResourceCalc()
    const koleda = calc.resourceResult.value!.characters.find(row => row.agentId === '1101')!
    expect(koleda.koledaCycle).toBeTruthy()
  })

  it('有强特但平A时间为零：不发免费强化普攻，也不能从技能表补一发', async () => {
    const { config, catalog } = await setup('1441', 6)
    config.setActionCount(0, 'basicAttackTimeWeight', 0)
    const calc = useResourceCalc()
    const c = calc.resourceResult.value!.characters.find(c => c.slot === 0)!
    expect(c.executedExSpecialCount).toBeGreaterThan(0)
    expect(c.timeAllocation.basicAttackTime).toBe(0)
    expect(c.executions.some(e => e.moveId === '1101005')).toBe(false)
    expect(axisTableDirectMove(c.agentId, catalog.getAgentSkills(c.agentId), '1101005', new Set())).toBeNull()
  })

  it('强化普攻（熔炉升温）进入执行计划：一段+二段融合 = 1133.3%（无本）/ 一段+协同二段 = 1325.4%（本在队，CC-405）', async () => {
    // 无本：原融合口径 322.5 + 810.8
    await setup('1441', 0)
    let calc = useResourceCalc()
    await new Promise(r => setTimeout(r, 50))
    let koleda = calc.resourceResult.value!.characters.find(row => row.agentId === '1101')!
    let enh = koleda.executions.find(e => e.moveId === '1101005')
    expect(enh).toBeTruthy()
    expect(enh!.count).toBeGreaterThan(0)
    expect(enh!.damageMultiplier).toBeCloseTo(322.5 + 810.8, 3)
    // 本在队：二段换协同二段 1101007（data/moveVariants.ts）322.5 + 1002.9
    await setup('1121', 0)
    calc = useResourceCalc()
    await new Promise(r => setTimeout(r, 50))
    koleda = calc.resourceResult.value!.characters.find(row => row.agentId === '1101')!
    enh = koleda.executions.find(e => e.moveId === '1101005')
    expect(enh!.damageMultiplier).toBeCloseTo(322.5 + 1002.9, 3)
  })
})

describe('珂蕾妲滑块生效差分（防守卫冻结，SOP §3.5：改滑块→结果确实变）', () => {
  const base = {
    cinemaLevel: 6, additionalActive: true, chainStunCoverage: 1,
    c1Coverage: 1, c4ChargeStacks: 2, exSpecialCount: 3, chainCount: 2, ultimateCount: 1,
  }

  it('koleda.chainStunCoverage → 额外能力连携增伤差分（按覆盖率缩放）', () => {
    const on = computeKoledaCycle({ ...base, chainStunCoverage: 1 })
    const half = computeKoledaCycle({ ...base, chainStunCoverage: 0.5 })
    const off = computeKoledaCycle({ ...base, chainStunCoverage: 0 })
    expect(on.additionalChainDmg).toBe(KOLEDA_ADDITIONAL_CHAIN_PER_STACK * KOLEDA_ADDITIONAL_CHAIN_MAX_STACKS)
    expect(half.additionalChainDmg).toBeCloseTo(on.additionalChainDmg * 0.5, 5)
    expect(off.additionalChainDmg).toBe(0)
  })

  it('koleda.c1Coverage → 影画1失衡值差分（+15 × 覆盖率）', () => {
    const on = computeKoledaCycle({ ...base, c1Coverage: 1 })
    const off = computeKoledaCycle({ ...base, c1Coverage: 0 })
    expect(on.c1StunBonus - off.c1StunBonus).toBe(KOLEDA_C1_STUN)
    expect(off.c1StunBonus).toBe(0)
  })

  it('koleda.c4ChargeStacks → 影画4增伤差分（每层 +18，封顶 2 层）', () => {
    const on = computeKoledaCycle({ ...base, c4ChargeStacks: 2 })
    const one = computeKoledaCycle({ ...base, c4ChargeStacks: 1 })
    const off = computeKoledaCycle({ ...base, c4ChargeStacks: 0 })
    expect(on.c4DmgBonus).toBe(2 * KOLEDA_C4_DMG_PER_CHARGE)
    expect(one.c4DmgBonus).toBe(KOLEDA_C4_DMG_PER_CHARGE)
    expect(off.c4DmgBonus).toBe(0)
  })
})

describe('珂蕾妲潜能觉醒：爆破作业（定稿 2026-09，spec teamBuffs 承载）', () => {
  // 定稿文本（nanoka live 3.2 == 测试服 3.3.2 一致）：锋御 锐暴伤害 II..VI = 4/6/8/10/12%、
  // 非锋御 暴击伤害 = 11/17/23/29/35%；默认潜能 VI 满档。旧 (Test1) 占位猜测已废。
  // 分流由伤害 profile 天然实现：sharpCritDmg 只对锋御锐化伤害生效、critDmg 对锋御无效。
  async function matePanel(withKoleda: boolean) {
    const result = await setupHarness(
      withKoleda
        ? [
            { agentId: '1101', cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 },
            { agentId: '1011', cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 },
          ]
        : [
            { agentId: '1121', cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 },
            { agentId: '1011', cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 },
          ],
    )
    for (const buff of result.config.globalBuffs) buff.enabled = false
    return computePanelPhases(1, result.config, result.catalog)!.inCombat as any
  }

  it('队友面板差分：锐暴 +12（sharpCritDmg）与 暴伤 +35（critDmg），基线不带则无', async () => {
    const withK = await matePanel(true)
    const without = await matePanel(false)
    expect((withK.sharpCritDmg ?? 0) - (without.sharpCritDmg ?? 0)).toBe(12)
    expect((withK.critDmg ?? 0) - (without.critDmg ?? 0)).toBe(35)
  })
})
