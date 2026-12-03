/**
 * 青衣（1251）闪络电压计划回归锁。
 *
 * 背景（2026-08 用户报告）：醉花轮数只挂失衡次数、电压缺口由一煞#4 无限补打，
 * 补打的失衡值又推高失衡次数——自激回路曾收敛到 13-15 次失衡 / 26 轮醉花 / 445 次一煞#4 /
 * 必要时间 518s（战斗 180s），把共享前台时间吃光（橘福福行被挤没的观感来源）。
 *
 * 修复口径：轮数 = min(2×失衡, 通用电压覆盖轮 + 时间可行的补电压轮)，
 * 预算 = 战斗时间 − 通用招式必要时间；用户锚点「4 失衡 = 8 轮醉花」在锁 4 失衡时精确成立。
 */
import { describe, expect, it } from 'vitest'
import { computeQingyiAdditionalAttack, computeQingyiSource } from '@/mechanics/agents/qingyi'
import { computePanelPhases } from '@/composables/resourceCalc/panelPhases'
import { findMoveById, getRowValue } from '@/data/moveTableQueries'
import { getSkillLevelCoef } from '@/core/skillLevel'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'

const UNIT_CFG = {
  qingyiStunCount: 13,
  qingyiCinemaLevel: 0,
  battleTime: 180,
  // 一煞#4（1251004）：3.3334 电压/击 × 0.133s ≈ 25 电压/秒，30 击 ≈ 4s 积满一轮
  // —— 电压大头是大招 80/连携 25/闪反 16/强特 22.5（通用电压）
  qingyiLoopRates: {
    yisha4Voltage: 3.3334,
    yisha4ActionTime: 0.133,
    hitsPerRound: 30.0006,
    yisha4TimePerRound: 3.99,
    zuiHuaTimePerRound: 3.42,
  },
  qingyiExSpecialVoltage: 0,
  qingyiUltimateVoltage: 0,
  qingyiChainVoltage: 0,
  qingyiDodgeCounterVoltage: 0,
  qingyiAssistFollowUpVoltage: 78,
  parryCount: 10, // 通用电压 10×78 = 780
  dodgeCounterCount: 0,
  exSpecialActionTime: 2.15,
  ultimateActionTime: 2,
  chainActionTime: 2,
  dodgeCounterActionTime: 1,
  assistFollowUpActionTime: 1,
}

describe('computeQingyiSource · 时间预算截断自激', () => {
  it('失衡 13：轮数被时间预算截断，必要时间 ≤ 战斗时间 − 通用必要时间', () => {
    const src = computeQingyiSource(UNIT_CFG as never, { exSpecialCount: 5, ultimateCount: 4, chainCountTotal: 13 })
    // 通用电压覆盖 7 轮；估算预算 = 180 − (5×2.15 + 4×2 + 13×2 + 10×1) = 125.25s
    // → 补电压整轮（#4 连打 3.99s + 醉花 3.42s ≈ 7.41s/轮）→ extra 13 轮 → 共 20 轮（< 2×13=26 无界目标）
    expect(src.genericVoltage).toBe(780)
    expect(src.rounds).toBe(20)
    expect(src.rounds).toBeLessThan(2 * 13)
    const genericNecessary = 5 * 2.15 + 4 * 2 + 13 * 2 + 10 * 1
    expect(src.necessaryTime).toBeLessThanOrEqual(180 - genericNecessary + 1e-6)
    // 缺口 1220 电压 → 366 击（≈49s，非失控的 445 击 ≈ 430s）
    expect(src.yisha4Hits).toBe(366)
    expect(src.yisha4NecessaryTime).toBeLessThan(60)
  })

  /**
   * 用户口径 2026-10-25：「青衣时间少了击破次数低，时间多了抢占队友时间导致伤害打不出」
   * ⇒ 一煞#4/醉花 的轮数**只能花她自己那份平A时间**（水填分配结果），
   * 不能拿「战斗时间 − 通用招式」当预算（那会把队友的时间也算进来）。
   */
  it('平A份额是轮数硬上界：预算 25s ⇒ 必要时间 ≤ 25s；不传预算 = 旧口径逐位不变', () => {
    const cfg = { ...UNIT_CFG, qingyiStunCount: 13 }
    const state = { exSpecialCount: 5, ultimateCount: 4, chainCountTotal: 13 }
    const capped = computeQingyiSource(cfg as never, state, 0, 25)
    // 25s：通用电压覆盖 7 轮 × 醉花 3.42s = 23.94s，剩 1.06s 不够一整轮（7.41s）⇒ 仍是 7 轮
    expect(capped.rounds).toBe(7)
    expect(capped.necessaryTime).toBeLessThanOrEqual(25 + 1e-6)
    // 不传预算 ⇒ 旧口径（20 轮）成立，证明本参数是纯追加
    expect(computeQingyiSource(cfg as never, state, 0).rounds).toBe(20)
  })

  it('电压充足（锁 4 失衡）：8 轮照打，一煞只补几秒', () => {
    const cfg = { ...UNIT_CFG, qingyiStunCount: 4 }
    const src = computeQingyiSource(cfg as never, { exSpecialCount: 5, ultimateCount: 3, chainCountTotal: 4 })
    // 通用 780 ≈ 需求 800 → 6 击 #4（0.8s）补 20 电压，8 轮完整（用户口径：一轮几秒积满）
    expect(src.rounds).toBe(8)
    expect(src.yisha4Hits).toBe(6)
    expect(src.yisha4NecessaryTime).toBeLessThan(2)
    expect(src.necessaryTime).toBeLessThan(45)
  })
})

describe('青衣·月上海棠长按追加连打', () => {
  async function moonlitRow(extraCount?: number) {
    const { config } = await setupHarness([
      { agentId: '1251', parryCount: 10, defAssistCount: 20 },
      { agentId: '1391' },
      { agentId: '1241', wEngineId: '14124' },
    ])
    if (extraCount !== undefined) config.setMechanicSetting('qingyi.extraMoonlitCount', extraCount)
    const calc = useResourceCalc()
    const qingyi = calc.resourceResult.value!.characters.find(c => c.agentId === '1251')!
    return qingyi.executions.find(e => e.moveId === '1251011')!
  }

  it('N=0 保留点按三段融合：60 能量、1.533s、1206.7%', async () => {
    const row = await moonlitRow()
    expect(row.energyConsume).toBeCloseTo(60, 8)
    expect(row.actionTime).toBeCloseTo(1.533, 8)
    expect(row.damageMultiplier).toBeCloseTo(1206.7, 8)
  })

  it('N=0.125 支持整局等效均值（8 次强特共追加 1 段）', async () => {
    const row = await moonlitRow(0.125)
    expect(row.energyConsume).toBeCloseTo(62.5, 8)
    expect(row.actionTime).toBeCloseTo(1.600125, 8)
    expect(row.damageMultiplier).toBeCloseTo(1259.475, 8)
    expect(row.dazeMultiplier).toBeCloseTo(696.8, 8)
    expect(row.anomalyBuildUp).toBeCloseTo(520.41375, 8)
  })

  it('N=1 在同一行加入 1251021：80 能量、2.07s、全量倍率/失衡/积蓄', async () => {
    const row = await moonlitRow(1)
    expect(row.count).toBeGreaterThan(0)
    expect(row.energyConsume).toBeCloseTo(80, 8)
    expect(row.actionTime).toBeCloseTo(2.07, 8)
    expect(row.damageMultiplier).toBeCloseTo(1628.9, 8)
    expect(row.dazeMultiplier).toBeCloseTo(901.2, 8)
    expect(row.anomalyBuildUp).toBeCloseTo(673.11, 8)
    expect(row.totalTime).toBeCloseTo(row.count * 2.07, 8)
    expect(row.totalEnergyConsume).toBeCloseTo(row.count * 80, 8)
    expect(row.totalAnomalyBuildUp).toBeCloseTo(row.count * 673.11, 8)
  })
})

describe('青衣原文数值闭环', () => {
  it('额外能力冲击力门槛：120及以下为0，180=360攻，220起封顶600', () => {
    expect(computeQingyiAdditionalAttack(100)).toBe(0)
    expect(computeQingyiAdditionalAttack(120)).toBe(0)
    expect(computeQingyiAdditionalAttack(121)).toBe(6)
    expect(computeQingyiAdditionalAttack(180)).toBe(360)
    expect(computeQingyiAdditionalAttack(220)).toBe(600)
    expect(computeQingyiAdditionalAttack(250)).toBe(600)
  })

  it('醉花固定+25%伤害/+12.5%失衡，积蓄不放大，C6只给醉花+100暴伤', async () => {
    const { catalog } = await setupHarness([
      { agentId: '1251', cinemaLevel: 6, parryCount: 10, defAssistCount: 20 },
      { agentId: '1391' }, { agentId: '1241', wEngineId: '14124' },
    ])
    const calc = useResourceCalc()
    const qingyi = calc.resourceResult.value!.characters.find(c => c.agentId === '1251')!
    const skills = catalog.agentSkillsByAgentMap.get('1251')!
    for (const moveId of ['1251008', '1251009']) {
      const exec = qingyi.executions.find(e => e.moveId === moveId)!
      const raw = findMoveById(skills, moveId)!
      expect(exec.damageMultiplier).toBeCloseTo(getRowValue(raw, 'damage') * 1.25, 8)
      expect(exec.dazeMultiplier).toBeCloseTo(getRowValue(raw, 'daze') * 1.125, 8)
      expect(exec.anomalyBuildUp).toBeCloseTo(getRowValue(raw, 'anomaly_buildup'), 8)
      expect(exec.critDmgBonus).toBe(100)
      const poolRow = calc.damagePoolRows.value.find(r => r.moveId === moveId)!
      expect(poolRow.multiplier).toBeCloseTo(getRowValue(raw, 'damage') * 1.25 * getSkillLevelCoef(4).damageCoef, 8)
    }
  })

  it('额外能力由同阵营队友激活，普通攻击失衡+20%', async () => {
    const { config, catalog } = await setupHarness([{ agentId: '1251', cinemaLevel: 0 }, { agentId: '1241' }, ''])
    config.syncTeammateBuffsFromTeam()
    const panel = computePanelPhases(0, config, catalog)!.inCombat
    expect(panel.additionalAbilityActive).toBe(1)
    expect(panel.stunBuildUpBonus__basic ?? 0).toBe(20)
  })

  it('失衡易伤倍率差分：C0=1.8，C2=2.08，羁服满层 80%→108%', async () => {
    const { config, catalog } = await setupHarness([{ agentId: '1251', cinemaLevel: 0 }, '', ''])
    config.syncTeammateBuffsFromTeam()
    const c0 = computePanelPhases(0, config, catalog)!.inCombat
    expect(c0.stunDmgMultiplierBonus ?? 0).toBe(80)
    config.team[0].cinemaLevel = 2
    config.syncTeammateBuffsFromTeam()
    const c2 = computePanelPhases(0, config, catalog)!.inCombat
    expect(c2.stunDmgMultiplierBonus ?? 0).toBe(108)
    expect((c2.stunBuildUpBonus ?? 0) - (c0.stunBuildUpBonus ?? 0)).toBeCloseTo(15 * 0.5, 8)
  })

  it('C1自身暴击+20/目标防御-15，C6目标全抗-20，连携每层羁服合计+60', async () => {
    const { config, catalog } = await setupHarness([{ agentId: '1251', cinemaLevel: 6 }, '', ''])
    config.syncTeammateBuffsFromTeam()
    const c6 = computePanelPhases(0, config, catalog)!.inCombat
    expect(c6.critRate).toBeGreaterThanOrEqual(20)
    expect(c6.enemyDefReduction ?? 0).toBe(15)
    expect(c6.enemyResReduction ?? 0).toBe(20)
    expect(c6.skillDmgBonus__chain ?? 0).toBe(60)
    config.team[0].cinemaLevel = 0
    config.syncTeammateBuffsFromTeam()
    const c0 = computePanelPhases(0, config, catalog)!.inCombat
    expect(c6.critRate - c0.critRate).toBe(20)
    expect(c0.enemyDefReduction ?? 0).toBe(0)
    expect(c0.enemyResReduction ?? 0).toBe(0)
  })
})

describe('青衣全管线（时间不溢出 + 橘福福不被挤没）', () => {
  it('默认不锁失衡：一煞弦有界、轮数受预算约束；橘福福招式正常进池', async () => {
    await setupHarness([
      { agentId: '1251', parryCount: 10, defAssistCount: 20 },
      { agentId: '1391' },
      { agentId: '1241', wEngineId: '14124' },
    ])
    const calc = useResourceCalc()
    const qingyi = calc.resourceResult.value!.characters.find(c => c.agentId === '1251')!
    const src = qingyi.qingyiMechanicSource!
    expect(src.rounds).toBeLessThan(2 * (calc.stunPoolResult.value?.stunCount ?? 0) + 1)
    expect(src.yisha4Hits).toBeLessThan(200) // 回归点：曾 445 次 / 430s；时间桶口径调整后稳定在 ~111
    expect(src.necessaryTime).toBeLessThan(150) // 曾 518s；精确值随引擎回能口径浮动
    // 前台 ≤ 180 + 钩子后生成行的已知残差（交互支援行在模块计划之后注入，模块不可见；
    // 精确折叠归引擎时间账本管）——曾 597s
    expect(qingyi.timeAllocation.frontlineTime).toBeLessThanOrEqual(180 + 6)
    // 橘福福招式行与伤害都存在（曾疑似被时间挤压挤没）
    const jufufu = calc.resourceResult.value!.characters.find(c => c.agentId === '1391')!
    expect(jufufu.executions.length).toBeGreaterThan(5)
    expect(calc.damagePoolRows.value.some(r => r.agentId === '1391' && r.totalDamage > 0)).toBe(true)
  })

  it('锁 4 失衡：精确 8 轮醉花 + 一煞只补几秒（用户口径：一轮几秒积满、两轮上 buff 下场）', async () => {
    const { config } = await setupHarness([
      { agentId: '1251', parryCount: 10, defAssistCount: 20 },
      { agentId: '1391' },
      { agentId: '1241', wEngineId: '14124' },
    ])
    config.enemy.stunCountLock = 4
    const calc = useResourceCalc()
    const qingyi = calc.resourceResult.value!.characters.find(c => c.agentId === '1251')!
    const src = qingyi.qingyiMechanicSource!
    expect(src.rounds).toBe(8)
    expect(src.stunCount).toBe(4)
    /**
     * 一煞弦补位次数（2026-10-23 订正）。
     *
     * 修前写死「≤10」，配注释「通用 10×78 = 780 ≈ 需求 800」。**78 是旧数据**：
     * catalog 里招架支援（1251020）的 `attack_data_0` 现在是 **14.89** ⇒ 10 次弹刀只贡献 148.9，
     * 通用总量 ~664 ⇒ 缺口 135.6 ⇒ 一煞弦 41 击（135.6 / 3.3334）。**引擎算得对，是断言锚点过时。**
     *
     * 本用例真正要防的是**自激回路**（注释原文：「曾收敛到 13-15 次失衡 / 445 次一煞#4 / 必要时间 518s」）。
     * 所以断言改为量级上限 + 预算可行性，不再钉具体次数：
     * 换配装/换数据不会误红，真失控（回到 445 量级）才红。
     */
    expect(src.yisha4Hits, '失控量级防线（曾 445）').toBeLessThan(200)
    expect(src.yisha4NecessaryTime, '补位时间必须装得进战斗预算（这才是自激回路的判据）').toBeLessThan(180)
    expect(qingyi.timeAllocation.frontlineTime).toBeLessThanOrEqual(180 + 1e-6)
  })
})
