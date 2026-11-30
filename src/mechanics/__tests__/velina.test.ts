import { describe, expect, it } from 'vitest'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { simulateVelinaCorrosionState, velinaMechanic } from '@/mechanics/agents/velina'
import { requireAgentAttributeConversion, specConversionAmount } from '@/specs/runtime'
import { setupHarness } from '@/test/harness'

/** 维琳娜（风）+ 格莉丝（电异常，触发额外能力 + 提供非风异常触发 → 乱流） */
async function setup(cinemaLevel = 0) {
  const result = await setupHarness([
    { agentId: '1561', cinemaLevel, parryCount: 0, dodgeCounterCount: 0 },
    { agentId: '1181', cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 },
  ])
  for (const buff of result.config.globalBuffs) buff.enabled = false
  return result
}

describe('维琳娜（1561）风蚀状态机', () => {
  it('2点风蚀消耗→广域气旋 + 强化乱流（boosted=广域），0/1点→微域', () => {
    const c0 = simulateVelinaCorrosionState(6, 3, false, false)
    expect(c0.broadCycloneCount).toBe(2) // 6次乱流：微域、微域、广域、微域、微域、广域
    expect(c0.microCycloneCount).toBe(4)
    expect(c0.boostedTurbulenceCount).toBe(c0.broadCycloneCount)
    expect(c0.cinema6RefundCount).toBe(0)
    expect(c0.finalCorrosion).toBe(0)
  })

  it('影画6：消耗2风蚀返还1点，返还参与后续循环（多换广域）', () => {
    const c0 = simulateVelinaCorrosionState(12, 6, false, false)
    const c6 = simulateVelinaCorrosionState(12, 6, false, true)
    expect(c6.cinema6RefundCount).toBeGreaterThan(0)
    // 6命返还让风蚀更快攒满 → 广域气旋不少于 0 命
    expect(c6.broadCycloneCount).toBeGreaterThanOrEqual(c0.broadCycloneCount)
    expect(c6.boostedTurbulenceCount).toBe(c6.broadCycloneCount)
  })

  it('影画2：风化获得风蚀按期望摊入（2/3 利用率）', () => {
    const c2 = simulateVelinaCorrosionState(6, 6, true, false)
    expect(c2.c2WindGainExpected).toBeCloseTo(6 * (2 / 3), 6)
  })
})

describe('维琳娜风蚀替换广域执行行', () => {
  it('风蚀广域 #1/#2 进入直接伤害，#1 进入失衡且异常注入不重复', async () => {
    await setup(2)
    const calc = useResourceCalc()
    const anomalyPool = calc.anomalyPoolResult.value
    const corrosion = anomalyPool?.corrosionSource
    const velina = calc.resourceResult.value?.characters.find(c => c.agentId === '1561')
    const floriaCount = velina?.velinaFloriaSource?.broadCycloneCount ?? 0
    const corrosionCount = corrosion?.broadCycloneCount ?? 0
    expect(corrosionCount).toBeGreaterThan(0)
    const totalBroadCount = floriaCount + corrosionCount
    const derivedCount = (velina?.executions ?? [])
      .filter(e => e.postAnomalyDerived)
      .reduce((sum, e) => sum + e.count, 0)
    expect(derivedCount, '派发器统一给风蚀派生行盖章').toBeCloseTo(corrosionCount * 12, 6)

    for (const [moveId, hitsPerCyclone] of [['1561007', 10], ['1561020', 2]] as const) {
      const executionCount = (velina?.executions ?? [])
        .filter(e => e.moveId === moveId)
        .reduce((sum, e) => sum + e.count, 0)
      const damageCount = calc.damagePoolRows.value
        .filter(r => r.moveId === moveId)
        .reduce((sum, r) => sum + r.count, 0)
      expect(executionCount, `${moveId} 执行行`).toBeCloseTo(totalBroadCount * hitsPerCyclone, 6)
      expect(damageCount, `${moveId} 直接伤害行`).toBeCloseTo(totalBroadCount * hitsPerCyclone, 6)
    }
    const broadStunCount = (calc.stunPoolResult.value?.contributions ?? [])
      .filter(c => c.moveId === '1561007')
      .reduce((sum, c) => sum + c.count, 0)
    const coloredStunCount = (calc.stunPoolResult.value?.contributions ?? [])
      .filter(c => c.moveId === '1561020')
      .reduce((sum, c) => sum + c.count, 0)
    expect(broadStunCount, '#1 catalog daze=124.3%，必须进入失衡池').toBeCloseTo(totalBroadCount * 10, 6)
    expect(coloredStunCount, '#2 catalog daze=0%，不得虚增失衡').toBe(0)

    const wind = anomalyPool?.perElement.find(p => p.element === 'wind')
    const ordinaryBuildUpCount = (wind?.contributions ?? [])
      .filter(c => c.moveId === '1561007')
      .reduce((sum, c) => sum + c.count, 0)
    const injectedBuildUpCount = (wind?.contributions ?? [])
      .filter(c => c.moveId === 'velina_corrosion_broad')
      .reduce((sum, c) => sum + c.count, 0)
    expect(ordinaryBuildUpCount, '补充执行行不得再次进入本次异常池').toBeCloseTo(floriaCount * 10, 6)
    expect(injectedBuildUpCount, '风蚀 #1 积蓄仍由预构建注入独占').toBeCloseTo(corrosionCount * 10, 6)
  })
})

describe('维琳娜风化伤害与命座', () => {
  it('风化本体伤害行存在（1250% 单次）', async () => {
    await setup(0)
    const calc = useResourceCalc()
    const windRows = calc.damagePoolRows.value.filter(r => r.type === '风化')
    expect(windRows.length).toBeGreaterThan(0)
    for (const row of windRows) {
      expect(row.totalDamage).toBeGreaterThan(0)
      expect(row.element).toBe('wind')
    }
  })

  it('影画6：再次施加风化增伤（6命风化伤害 > 0命）', async () => {
    const windTotal = async (cinema: number) => {
      await setup(cinema)
      const calc = useResourceCalc()
      return calc.damagePoolRows.value
        .filter(r => r.type === '风化')
        .reduce((sum, r) => sum + (r.totalDamage ?? 0), 0)
    }
    const d0 = await windTotal(0)
    const d6 = await windTotal(6)
    // 6命：对风化状态敌人再次施加风化按剩余时长增伤（每1s+2.5%，最多40%）
    expect(d6).toBeGreaterThan(d0)
  })

  it('影画1：全队风化伤害无视20%风抗（1命风化伤害 > 0命）', async () => {
    const windTotal = async (cinema: number) => {
      await setup(cinema)
      const calc = useResourceCalc()
      return calc.damagePoolRows.value
        .filter(r => r.element === 'wind' && (r.type === '风化' || r.type === '异放'))
        .reduce((sum, r) => sum + (r.totalDamage ?? 0), 0)
    }
    const d0 = await windTotal(0)
    const d1 = await windTotal(1)
    // 1命：panel.enemyWindResReduction +20 → 风属性伤害提升
    expect(d1).toBeGreaterThan(d0)
  })
})

describe('维琳娜滑块生效差分（防守卫冻结，SOP §3.5）', () => {
  it('velina.cinema2CorrosionRate → 影画2风触侵蚀差分（c2WindGainExpected 随比率线性）', () => {
    const base = { turbulence: 6, windTriggers: 9, cinema6: false } as const
    const full = simulateVelinaCorrosionState(base.turbulence, base.windTriggers, true, base.cinema6, 1)
    const half = simulateVelinaCorrosionState(base.turbulence, base.windTriggers, true, base.cinema6, 0.5)
    const off = simulateVelinaCorrosionState(base.turbulence, base.windTriggers, true, base.cinema6, 0)
    expect(full.c2WindGainExpected).toBeCloseTo(9, 5)
    expect(half.c2WindGainExpected).toBeCloseTo(4.5, 5)
    expect(off.c2WindGainExpected).toBe(0)
    expect(full.c2WindGainExpected).toBeGreaterThan(off.c2WindGainExpected)
  })
})

// CC-36b 2026-09-27：两条命座规则从 core / 编排层迁入模块后，由这里锁住数值（perf 语料里 1 命只在 c6 档与 6 命同时出现，分不开）。
describe('维琳娜 CC-36b：乱流抗性无视面板字段 / 风化事件加成能力', () => {
  const panelAfter = (cinemaLevel: number) => {
    const panel: Record<string, number> = {}
    velinaMechanic.applyPanel!({ slot: 0, agent: { damageElement: 'wind' }, cinemaLevel, team: [], panel } as never)
    return panel
  }
  it('1 命起写 turbulenceResIgnore = 20，0 命为 0', () => {
    expect(panelAfter(0).turbulenceResIgnore).toBe(0)
    expect(panelAfter(1).turbulenceResIgnore).toBe(20)
    expect(panelAfter(6).turbulenceResIgnore).toBe(20)
  })
  it('6 命 windAnomalyBonus：平均剩余时长 × 2.5%/s（上限 40），文案逐字', () => {
    const bonus = velinaMechanic.windAnomalyBonus!({ panel: { velinaCinema6: 1 } as never, triggerCount: 2 })
    // 平均剩余 = 30 × (2−1)/2 / 2 = 7.5s → 18.75%
    expect(bonus?.pct).toBeCloseTo(18.75, 10)
    expect(bonus?.note).toBe(' · 6命风化期望+18.8%（平均剩余7.5s）')
  })
  it('非 6 命 / 触发 ≤1 次 / 无面板 → null', () => {
    expect(velinaMechanic.windAnomalyBonus!({ panel: { velinaCinema6: 0 } as never, triggerCount: 5 })).toBeNull()
    expect(velinaMechanic.windAnomalyBonus!({ panel: { velinaCinema6: 1 } as never, triggerCount: 1 })).toBeNull()
    expect(velinaMechanic.windAnomalyBonus!({ panel: undefined, triggerCount: 5 })).toBeNull()
  })
})

describe('维琳娜·初始能量自动回复转模（分段口径锁定）', () => {
  const mastery = requireAgentAttributeConversion('1561', 'velina_regen_to_mastery')
  const dmg = requireAgentAttributeConversion('1561', 'velina_regen_to_dmg')
  it('≤1.2/s 不转；1.2~2.88 按 0.01 步进线性；≥2.88 满额', () => {
    expect(specConversionAmount(mastery, 1.0)).toBe(0)
    expect(specConversionAmount(mastery, 1.2)).toBe(0)
    expect(specConversionAmount(mastery, 1.21)).toBeCloseTo(0.5, 10)
    expect(specConversionAmount(mastery, 1.5)).toBeCloseTo(15, 10)
    expect(specConversionAmount(mastery, 2.0)).toBeCloseTo(40, 10)
    expect(specConversionAmount(mastery, 2.16)).toBeCloseTo(48, 10)
    expect(specConversionAmount(mastery, 2.87)).toBeCloseTo(83.5, 10)
    expect(specConversionAmount(mastery, 2.88)).toBeCloseTo(84, 10)
    expect(specConversionAmount(mastery, 3.5)).toBeCloseTo(84, 10)
  })
  it('伤害那条同形：上限 35 在 2.87 附近吃满', () => {
    expect(specConversionAmount(dmg, 1.2)).toBe(0)
    expect(specConversionAmount(dmg, 2.0)).toBeCloseTo(16.8, 10)
    expect(specConversionAmount(dmg, 2.87)).toBeCloseTo(35, 10)
    expect(specConversionAmount(dmg, 3.0)).toBeCloseTo(35, 10)
  })
})

/**
 * 风华盈袖「风/赋彩属性异常积蓄抗性 −7%（额外能力 −14%）」**必须落在抗性区、且全场生效**（2026-11-28）。
 *
 * 修前它是 `velinaBuildUpMultiplier` 里的 `(1 + 14/100)`，乘进 `baseBuildUp` ⇒ 只有维琳娜自己那几条积蓄行吃到，
 * 队友（菲欧妮）的火异常积蓄完全吃不到；而原文写的是「目标异常积蓄抗性降低」= 敌人身上的 debuff。
 *
 * 判据两部分：① 面板字段写进**每个槽位**（不是只写自己）；② `calcPerHitBuildUp` 真的消费它（同 base 下 34% 减抗 = ×1.34）。
 * 实测锚：B43 逐击 z = anomaly_buildup/(base×mastery×bm) 恒为 1.14（风）/ 1.34（火，含自由蓝调 20），
 * 且 201/201 落在 `Velina_WindRegion_ResistDown_Wind` 时间窗内 ⇒ 该 debuff 真实且全场生效。
 */

/**
 * 风华盈袖「风/赋彩属性异常积蓄抗性 −7%（额外能力 −14%）」**必须落在抗性区、且全场生效**（2026-11-28）。
 *
 * 修前它是 `velinaBuildUpMultiplier` 里的 `(1 + 14/100)`，乘进 `baseBuildUp` ⇒ 只有维琳娜自己那几条积蓄行吃到，
 * 队友（菲欧妮）的火异常积蓄完全吃不到；而原文写的是「目标异常积蓄抗性降低」= 敌人身上的 debuff。
 *
 * 实测锚（B43）：逐击 z = anomaly_buildup/(base×mastery×bm) 恒为 1.14（风）/ 1.34（火，含自由蓝调 20），
 * 且 201/201 落在 `Velina_WindRegion_ResistDown_Wind` 时间窗内 ⇒ 该 debuff 真实且全场生效。
 */

/**
 * 风华盈袖「风/赋彩属性异常积蓄抗性 −7%（额外能力 −14%）」**必须落在抗性区、且全场生效**（2026-11-28）。
 *
 * 修前它是 `velinaBuildUpMultiplier` 里的 `(1 + 14/100)`，乘进 `baseBuildUp` ⇒ 只有维琳娜自己那几条积蓄行吃到，
 * 队友（菲欧妮）的火异常积蓄完全吃不到；而原文写的是「目标异常积蓄抗性降低」= 敌人身上的 debuff。
 *
 * 实测锚（B43）：逐击 z = anomaly_buildup/(base×mastery×bm) 恒为 1.14（风）/ 1.34（火，含自由蓝调 20），
 * 且 201/201 落在 `Velina_WindRegion_ResistDown_Wind` 时间窗内 ⇒ 该 debuff 真实且全场生效。
 *
 * 队伍 = 菲维丹（维琳娜 + 菲欧妮火 ⇒ 赋彩属性 = 火），这样才有「队友属性」可验。
 */

/**
 * 风华盈袖「风/赋彩属性异常积蓄抗性 −7%（额外能力 −14%）」**必须落在抗性区、且全场生效**（2026-11-28）。
 *
 * 修前它是 `velinaBuildUpMultiplier` 里的 `(1 + 14/100)`，乘进 `baseBuildUp` ⇒ 只有维琳娜自己那几条积蓄行吃到，
 * 队友（菲欧妮）的火异常积蓄完全吃不到；而原文写的是「目标异常积蓄抗性降低」= 敌人身上的 debuff。
 *
 * 实测锚（B43，见 docs/COMBAT_RECONCILE.md §2.4）：逐击 z = anomaly_buildup/(base×mastery×bm)
 * 恒为 1.14（风）/ 1.34（火，含自由蓝调 20），且 201/201 落在 `Velina_WindRegion_ResistDown_Wind` 时间窗内。
 *
 * 本文件只锁**结构**（字段落点 + 抗性区消费 + base 不被污染），不锚具体日志数字——那依赖配装与额外能力门控，
 * 由 `.zc/perf/verifyFix.probe.test.ts` 这类探针在真实夹具上验。
 */
describe('风华盈袖·异常积蓄抗性 debuff（敌方状态，全场生效）', () => {
  const TEAM = [
    { agentId: '1641', cinemaLevel: 2, parryCount: 0, dodgeCounterCount: 0 },
    { agentId: '1561', cinemaLevel: 2, parryCount: 0, dodgeCounterCount: 0 },
    { agentId: '1581', cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 },
  ]
  async function fiw() {
    const r = await setupHarness(TEAM)
    for (const buff of r.config.globalBuffs) buff.enabled = false
    return r
  }

  it('风 −14 落在**每个槽位**的面板上（敌方状态，不是只写自己）', async () => {
    await fiw()
    const withField = useResourceCalc().panels.value.filter(p => p && p.enemyWindAnomalyResReduction === 14)
    expect(withField.length, '三个槽位都应拿到风 −14').toBe(3)
  })

  it('抗性区真的消费它：同 base 下多 14% 减抗 = ×1.14（证明不是乘进 baseBuildUp）', async () => {
    await fiw()
    const { calcPerHitBuildUp } = await import('@/core/anomalyPool/helpers')
    const panel = useResourceCalc().panels.value.find(p => p && p.enemyWindAnomalyResReduction === 14)!
    const withDebuff = calcPerHitBuildUp(100, panel, 0, 'wind')
    const noDebuff = calcPerHitBuildUp(100, { ...panel, enemyWindAnomalyResReduction: 0 } as never, 0, 'wind')
    expect(withDebuff / noDebuff).toBeCloseTo(1.14, 6)
  })

  it('广域气旋 +15% 走效率区加算：base 保持 catalog 原值 45（不被 +15% 污染）', async () => {
    await fiw()
    const apr = useResourceCalc().anomalyPoolResult.value
    if (!apr) return
    const wind = apr.perElement.find(p => p.element === 'wind')
    if (!wind) return
    const broad = wind.contributions.find(c => String(c.moveId).includes('1561007'))
    if (!broad) return
    // 修前是 45 × 1.15 = 51.75；修后必须是 45，+15% 走效率区
    expect(broad.baseBuildUp, 'base 必须是 catalog 原值 45，不含 +15%').toBeCloseTo(45, 6)
  })
})

