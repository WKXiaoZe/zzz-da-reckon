/**
 * 卡芙卡（1651）首录判据（2026-11-16，nanoka 3.4.4+20539349）。
 *
 * 覆盖已建模部分：① 核心被动异常精通 +84；② 初始回能 >1.2 每 0.12 → 异常掌控 +10（上限 140）；
 * ③ 即兴宣奏（强特 +15、上限 120）→ 失序回响次数与执行行；④ 影画2 狩猎序曲 精通 +35 / 伤害 +25%（3.4.5 由 40 降）；
 * ⑤ 影画6 宣叙及其掣电固定无视 12% 防御 + 宣叙积蓄效率 +40%（3.4.5 改口径；原「攻击 +200」已删）；⑥ 影画1 终结技回 10 能量（3.4.5 新增）。
 * 未建模项（掣电本体 / 紊乱暴击 / 紊乱特殊失衡易伤 / 影画4·6 剩余）见 spec 1651.json 与 kafka.ts 头注释。
 */
import { describe, expect, it } from 'vitest'
import { emptyPanel } from '@/core/panel'
import { ACTION_COUNT_BOUNDS } from '@/stores/config'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import type { AgentPanelInput, AgentResourceInput, ExtraAnomalyRowsInput } from '@/mechanics/types'
import {
  applyKafkaPanel,
  buildKafkaExecutions,
  KAFKA_C2_AP,
  KAFKA_C2_DMG,
  KAFKA_CHAOS_ECHO_MOVE_ID,
  KAFKA_CORE_AP,
  KAFKA_MASTERY_CAP,
  KAFKA_IMPROV_CAP,
  solveKafkaLoop,
  buildKafkaExtraAnomalyRows,
  kafkaMechanic,
  patchKafkaExecutions,
  kafkaBonusEnergy,
  kafkaC6DefIgnoreAvg,
  kafkaC6DefIgnoreForCast,
  kafkaC6CastBuckets,
} from '@/mechanics/agents/kafka'

const panelOf = (energyRegen: number) => {
  const panel = emptyPanel()
  panel.energyRegen = energyRegen
  return panel
}

describe('1651 卡芙卡 · 即兴宣奏 → 失序回响', () => {
  it('强特每发 +15、上限 120；每 90 点换 1 发失序回响', () => {
    expect(solveKafkaLoop({ exCount: 0 }).chaosEchoCount).toBe(0)
    expect(solveKafkaLoop({ exCount: 3 }).improvisation).toBe(45)
    expect(solveKafkaLoop({ exCount: 3 }).chaosEchoCount).toBe(0)
    expect(solveKafkaLoop({ exCount: 6 }).improvisation).toBe(90)
    expect(solveKafkaLoop({ exCount: 6 }).chaosEchoCount).toBe(1)
    // 上限 120：12 发强特也只按 120 点算（1 发失序回响）
    expect(solveKafkaLoop({ exCount: 12 }).improvisation).toBe(KAFKA_IMPROV_CAP)
    expect(solveKafkaLoop({ exCount: 12 }).chaosEchoCount).toBe(1)
  })

  it('执行行：ex=6 → 一行 1651005、count=1；ex=3 → 不出行（负控）', () => {
    const run = (ex: number) => {
      const executions: any[] = []
      buildKafkaExecutions({ cfg: {} as never, state: { exSpecialCount: ex } as never, executions } as AgentResourceInput)
      return executions
    }
    const rows = run(6)
    expect(rows).toHaveLength(1)
    expect(rows[0].moveId).toBe(KAFKA_CHAOS_ECHO_MOVE_ID)
    expect(rows[0].count).toBe(1)
    expect(run(3)).toHaveLength(0)
  })
})

describe('1651 卡芙卡 · 核心被动面板', () => {
  it('额外能力：感电 +3s 走丽娜同款模块能力（DoT 跳数通道），不写面板', () => {
    expect(kafkaMechanic.teamAnomalyDurationBonus?.({ element: 'electric' } as never)).toBe(3)
    expect(kafkaMechanic.teamAnomalyDurationBonus?.({ element: 'fire' } as never)).toBe(0)
  })

  it('异常精通 +84（满级核心被动）', () => {
    const panel = panelOf(1.2)
    const before = panel.anomalyProficiency
    applyKafkaPanel({ panel, cinemaLevel: 0 } as AgentPanelInput)
    expect(panel.anomalyProficiency - before).toBe(KAFKA_CORE_AP)
  })

  it('初始回能 1.2 不触发；1.32 → +10；1.44 → +20；上限 140', () => {
    const bonus = (regen: number) => {
      const panel = panelOf(regen)
      const before = panel.anomalyMastery
      applyKafkaPanel({ panel, cinemaLevel: 0 } as AgentPanelInput)
      return panel.anomalyMastery - before
    }
    expect(bonus(1.2)).toBe(0)
    expect(bonus(1.31)).toBe(0)
    expect(bonus(1.32)).toBe(10)
    expect(bonus(1.44)).toBe(20)
    // 3.0 回能 = 15 步 = 150 → 封顶 140
    expect(bonus(3.0)).toBe(KAFKA_MASTERY_CAP)
  })

  it('影画2（3.4.5）：异常精通 +35、伤害 +25%；影画0 不触发（负控）', () => {
    const c0 = panelOf(1.2)
    applyKafkaPanel({ panel: c0, cinemaLevel: 0 } as AgentPanelInput)
    const c2 = panelOf(1.2)
    applyKafkaPanel({ panel: c2, cinemaLevel: 2 } as AgentPanelInput)
    expect(c2.anomalyProficiency - c0.anomalyProficiency).toBe(KAFKA_C2_AP)
    expect(c2.dmgBonus - c0.dmgBonus).toBe(KAFKA_C2_DMG)
  })

  it('影画6（3.4.5）：不再给「攻击 +200」，面板与 5 命逐位相同（负控）', () => {
    const c5 = panelOf(1.2)
    applyKafkaPanel({ panel: c5, cinemaLevel: 5 } as AgentPanelInput)
    const c6 = panelOf(1.2)
    applyKafkaPanel({ panel: c6, cinemaLevel: 6 } as AgentPanelInput)
    expect(c6.atk - c5.atk).toBe(0)
  })
})

describe('1651 卡芙卡 · 掣电（局内次数输入，默认空）', () => {
  const panel = () => {
    const p = emptyPanel()
    p.atk = 2000
    p.anomalyProficiency = 1000
    return p
  }
  const input = (count: number, panelOverride = panel()) => ({
    slot: 0,
    panel: panelOverride,
    enemy: { defense: 953, level: 60, stunVuln: 1.5 },
    enemyDamageRes: { electric: 0 },
    stunCoverage: 0,
    anomalyPool: undefined,
    charResult: { kafkaThunderCount: count },
    teamAgentId: () => '1651',
    agentName: () => '卡芙卡',
  }) as unknown as ExtraAnomalyRowsInput

  it('次数 0（默认空）⇒ 不出行；次数 3 ⇒ 一行、count=3、伤害 > 0', () => {
    expect(buildKafkaExtraAnomalyRows(input(0))).toHaveLength(0)
    const groups = buildKafkaExtraAnomalyRows(input(3))
    expect(groups).toHaveLength(1)
    const row = groups[0]!.rows[0]!
    expect(row.count).toBe(3)
    expect(row.type).toBe('掣电')
    expect(row.perDamage).toBeGreaterThan(0)
    expect(row.totalDamage).toBeCloseTo(row.perDamage * 3, 6)
  })

  it('紊乱暴击是独立乘区：disorderCritDmg 35 ⇒ 单次伤害 ×1.35（不折进倍率）', () => {
    const base = buildKafkaExtraAnomalyRows(input(1))[0]!.rows[0]!.perDamage
    const p = panel()
    p.disorderCritDmg = 35
    const crit = buildKafkaExtraAnomalyRows(input(1, p))[0]!.rows[0]!.perDamage
    expect(crit / base).toBeCloseTo(1.35, 6)
  })

  it('紊乱失衡易伤：未失衡时 disorderStunVuln 50 ⇒ ×1.5', () => {
    const base = buildKafkaExtraAnomalyRows(input(1))[0]!.rows[0]!.perDamage
    const p = panel()
    p.disorderStunVuln = 50
    const vuln = buildKafkaExtraAnomalyRows(input(1, p))[0]!.rows[0]!.perDamage
    expect(vuln / base).toBeCloseTo(1.5, 6)
  })

  it('输入声明：characterCountInputs 暴露 thunderTriggerCount（默认空，上限 99）', () => {
    const decl = kafkaMechanic.characterCountInputs?.find(i => i.field === 'thunderTriggerCount')
    expect(decl).toBeTruthy()
    expect(decl!.mode).toBe('autoIfNonPositive')
    expect(ACTION_COUNT_BOUNDS.thunderTriggerCount.max).toBe(99)
  })
})

describe('1651 卡芙卡 · 影画1/4 对掣电的接线', () => {
  const mk = (overrides: Record<string, unknown> = {}) => {
    const p = emptyPanel()
    p.atk = 2000
    p.anomalyProficiency = 1000
    return {
      slot: 0,
      panel: p,
      enemy: { defense: 953, level: 60, stunVuln: 1.5 },
      enemyDamageRes: { electric: 0 },
      stunCoverage: 0,
      cinemaLevel: 0,
      stunCount: 0,
      anomalyPool: undefined,
      charResult: { kafkaThunderCount: 1 },
      teamAgentId: () => '1651',
      agentName: () => '卡芙卡',
      ...overrides,
    } as unknown as ExtraAnomalyRowsInput
  }

  it('影画1：掣电造成伤害无视 10% 抗性 ⇒ 单次伤害上升（0 命不出）', () => {
    const base = buildKafkaExtraAnomalyRows(mk())[0]!.rows[0]!.perDamage
    const withC1 = buildKafkaExtraAnomalyRows(mk({ cinemaLevel: 1 }))[0]!.rows[0]!.perDamage
    expect(withC1).toBeGreaterThan(base)
  })

  it('影画4 紊乱基底：优先取卡芙卡自身感电那条，取不到才回落池均伤', () => {
    const pool = { disorderDamage: { avgDamage: 1000, details: [
      { element: 'electric', applierSlot: 0, events: 2, perEventDamage: 800 },
      { element: 'ether', applierSlot: 1, events: 5, perEventDamage: 2000 },
    ] } }
    const own = buildKafkaExtraAnomalyRows(mk({ cinemaLevel: 4, stunCount: 1, anomalyPool: pool }))[0]!.rows
    expect(own.find(r => r.id === 'kafka-thunderclap-c4')!.perDamage, '800 × 60%（3.4.5）').toBeCloseTo(480, 6)
    const noElectric = { disorderDamage: { avgDamage: 1000, details: [
      { element: 'ether', applierSlot: 0, events: 1, perEventDamage: 2000 },
    ] } }
    const fallback = buildKafkaExtraAnomalyRows(mk({ cinemaLevel: 4, stunCount: 1, anomalyPool: noElectric }))[0]!.rows
    expect(fallback.find(r => r.id === 'kafka-thunderclap-c4')!.perDamage, '回落到池均伤 1000 × 60%（3.4.5）').toBeCloseTo(600, 6)
  })

  it('影画4：每次失衡一次掣电 = 60% × 紊乱均伤；4 命前不出', () => {
    const pool = { disorderDamage: { avgDamage: 1000 } }
    expect(buildKafkaExtraAnomalyRows(mk({ cinemaLevel: 3, stunCount: 3, anomalyPool: pool }))[0]!.rows
      .some(r => r.id === 'kafka-thunderclap-c4')).toBe(false)
    const groups = buildKafkaExtraAnomalyRows(mk({ cinemaLevel: 4, stunCount: 3, anomalyPool: pool }))
    const c4 = groups[0]!.rows.find(r => r.id === 'kafka-thunderclap-c4')!
    expect(c4.count).toBe(3)
    expect(c4.perDamage).toBeCloseTo(600, 6)
  })
})

describe('1651 卡芙卡 · 影画6（平均顶替时序 + 耗能减半按回能入账）', () => {
  it('防御无视（3.4.5）：6 命每发固定 12%、不再叠层 ⇒ 单行不拆；积蓄效率 +40% 同行', () => {
    const executions: any[] = [{ moveId: '1651008', count: 6, actionTime: 1, totalTime: 6, totalComboAlignTime: 0, totalEnergyConsume: 120, totalDecibelRecovery: 60 }]
    patchKafkaExecutions({ cfg: { kafkaCinemaLevel: 6 } as never, state: { ultimateCount: 0, exSpecialCount: 6 } as never, executions } as AgentResourceInput)
    const rows = executions.filter((e: any) => e.moveId === '1651008')
    expect(rows.map((r: any) => r.defIgnore), '各发同值 ⇒ 合并为单行').toEqual([30])
    // 积蓄效率走异常执行行（AnomalySkillExecution.buildUpEfficiencyBonusPct），不是普通执行行
    const anomalyExecs: any[] = [{ moveId: '1651008', baseBuildUp: 97.13 }]
    kafkaMechanic.transformSkillExecutions!({ anomalyExecs, cinemaLevel: 6 } as never)
    expect(anomalyExecs[0].buildUpEfficiencyBonusPct, '宣叙异常积蓄效率 +45%').toBe(45)
    const c5Execs: any[] = [{ moveId: '1651008', baseBuildUp: 97.13 }]
    kafkaMechanic.transformSkillExecutions!({ anomalyExecs: c5Execs, cinemaLevel: 5 } as never)
    expect(c5Execs[0].buildUpEfficiencyBonusPct, '5 命不给').toBeUndefined()
    expect(rows[0].count).toBe(6)
    expect(rows.reduce((s: number, r: any) => s + r.totalTime, 0)).toBeCloseTo(6, 6)
    expect(rows.reduce((s: number, r: any) => s + r.totalEnergyConsume, 0)).toBeCloseTo(120, 6)
    expect(rows.reduce((s: number, r: any) => s + r.totalDecibelRecovery, 0)).toBeCloseTo(60, 6)
  })

  it('防御无视：5 命不给这条（原文只点影画6）', () => {
    const executions: any[] = [{ moveId: '1651008', count: 6, actionTime: 1, totalTime: 6, totalComboAlignTime: 0, totalEnergyConsume: 120 }]
    patchKafkaExecutions({ cfg: { kafkaCinemaLevel: 5 } as never, state: { ultimateCount: 0, exSpecialCount: 6 } as never, executions } as AgentResourceInput)
    expect(executions.every((e: any) => e.defIgnore === undefined)).toBe(true)
  })

  it('防御无视函数（3.4.5）：任何发数都是 12%（旧阶梯 0/15/30/45/60/60 已作废）', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(kafkaC6DefIgnoreForCast)).toEqual([30, 30, 30, 30, 30, 30, 30])
    expect(kafkaC6DefIgnoreAvg(6)).toBe(30)
    expect(kafkaC6DefIgnoreAvg(22)).toBe(30)
    expect(kafkaC6CastBuckets(4).map((b) => b.count), '同值合并成一桶').toEqual([4])
  })

  it('耗能减半：每次终结技最多 6 发、每发退 10 点；无终结技 ⇒ 0', () => {
    const refundOf = (ult: number, ex: number, cinemaLevel = 6) => {
      const cfg: any = { kafkaCinemaLevel: cinemaLevel }
      patchKafkaExecutions({ cfg, state: { ultimateCount: ult, exSpecialCount: ex } as never, executions: [] } as AgentResourceInput)
      return Number(cfg.kafkaExEnergyRefund ?? 0)
    }
    expect(refundOf(0, 20)).toBe(0)
    expect(refundOf(1, 20)).toBe(60)
    expect(refundOf(2, 20)).toBe(120)
    expect(refundOf(2, 8)).toBe(80)
    expect(refundOf(2, 20, 5), '0/5 命不给').toBe(0)
  })

  it('影画1（3.4.5 新增）：每次终结技固定回 10 能量；0 命不给', () => {
    const giftOf = (ult: number, cinemaLevel: number) => {
      const cfg: any = { kafkaCinemaLevel: cinemaLevel }
      patchKafkaExecutions({ cfg, state: { ultimateCount: ult, exSpecialCount: 0 } as never, executions: [] } as AgentResourceInput)
      return kafkaBonusEnergy({ cfg }).find(r => r.key === 'kafkaC1UltEnergy')?.value ?? 0
    }
    expect(giftOf(3, 1)).toBe(30)
    expect(giftOf(3, 0), '0 命不给').toBe(0)
    expect(giftOf(0, 1)).toBe(0)
  })

  it('bonusEnergy 把退还能量报成一行「影画6·强特耗能减半」', () => {
    expect(kafkaBonusEnergy({ cfg: { kafkaExEnergyRefund: 0 } as never })).toEqual([])
    const rows = kafkaBonusEnergy({ cfg: { kafkaExEnergyRefund: 60 } as never })
    expect(rows).toHaveLength(1)
    expect(rows[0]!.value).toBe(60)
    expect(rows[0]!.key).toBe('kafkaC6ExDiscount')
  })
})

describe('1651 卡芙卡 · 极性紊乱（3.4.5 建模）', () => {
  const runEvents = (over: any = {}) => {
    const events: any[] = []
    ;(kafkaMechanic.buildAnomalyEvents as any)({
      cfg: { kafkaCinemaLevel: 0, kafkaBasicCycleSeconds: 1.8, ...over.cfg },
      state: { basicAttackTime: 0, exSpecialCount: 0, ultimateCount: 0, ...over.state },
      events,
      totalTime: 180,
    })
    return events
  }
  it('三条触发源各自成事件，比例与附伤按原文（普攻 1%/230%、失序回响与终结技 25%/28%）', () => {
    const basicOnly = runEvents({ state: { basicAttackTime: 9 } })
    expect(basicOnly).toHaveLength(1)
    expect(basicOnly[0].eventId).toBe('kafka_polar_basic')
    expect(basicOnly[0].count, '9s ÷ 1.8s = 5 轮').toBe(5)
    expect(basicOnly[0].polarDisorderRatio).toBeCloseTo(0.01, 6)
    expect(basicOnly[0].polarDisorderApPct).toBe(230)

    const echo = runEvents({ state: { exSpecialCount: 6 } })
    expect(echo.map((e: any) => e.eventId)).toEqual(['kafka_polar_echo'])
    expect(echo[0].count, '正特 6 发 = 90 即兴宣奏 ⇒ 1 次失序回响').toBe(1)
    expect(echo[0].polarDisorderRatio).toBeCloseTo(0.25, 6)
    expect(echo[0].polarDisorderApPct).toBe(28)

    const ult = runEvents({ state: { ultimateCount: 3 } })
    expect(ult.map((e: any) => e.eventId)).toEqual(['kafka_polar_ult'])
    expect(ult[0].count).toBe(3)
  })
  it('负控：无平A/无强特/无终结技 ⇒ 一条不产（不造数）', () => {
    expect(runEvents()).toEqual([])
  })
  it('边界：平A 不足一轮 ⇒ 0 次（floor）', () => {
    expect(runEvents({ state: { basicAttackTime: 1.7 } })).toEqual([])
  })
})

describe('1651 卡芙卡 · 强特两形态 + 剩余闪能滑块（2026-11-17 用户口径）', () => {
  const exRow = () => ({
    moveId: '1651008',
    moveName: '强化特殊技（EX Special）',
    count: 10,
    actionTime: 1,
    totalTime: 10,
    totalComboAlignTime: 0,
    totalEnergyConsume: 200,
    totalDecibelRecovery: 60,
  })
  const split = (percent: number) => {
    const cfg: any = { exSpecialMoveId: '1651008', kafkaCinemaLevel: 0, kafkaAriaSharePercent: percent }
    const executions: any[] = [exRow()]
    patchKafkaExecutions({ cfg, state: { ultimateCount: 0, exSpecialCount: 10 } as never, executions } as AgentResourceInput)
    return { cfg, executions }
  }

  it('咏叹占比 0 ⇒ 单行宣叙，次数不变（默认口径 = 现有行为）', () => {
    const { cfg, executions } = split(0)
    expect(executions).toHaveLength(1)
    expect(executions[0].moveId).toBe('1651008')
    expect(executions[0].count).toBe(10)
    expect(cfg.kafkaSincereCount).toBe(10)
  })

  it('咏叹占比 50 ⇒ 宣叙/咏叹各 5 发，能量·时间·喧响按次数分摊守恒', () => {
    const { cfg, executions } = split(50)
    const sincere = executions.find((e: any) => e.moveId === '1651008')
    const aria = executions.find((e: any) => e.moveId === '1651009')
    expect(sincere.count).toBe(5)
    expect(aria.count).toBe(5)
    expect(sincere.totalEnergyConsume + aria.totalEnergyConsume).toBeCloseTo(200, 6)
    expect(sincere.totalTime + aria.totalTime).toBeCloseTo(10, 6)
    expect(sincere.totalDecibelRecovery + aria.totalDecibelRecovery).toBeCloseTo(60, 6)
    expect(cfg.kafkaSincereCount, '咏叹不触发掣电').toBe(5)
  })

  it('掣电 EX 支按宣叙次数产行：只有咏叹时不出行，与敌攻支并存', () => {
    const p = emptyPanel()
    p.atk = 2000
    const base = {
      slot: 0,
      panel: p,
      enemy: { defense: 953, level: 60, stunVuln: 1.5 },
      enemyDamageRes: { electric: 0 },
      stunCoverage: 0,
      cinemaLevel: 0,
      stunCount: 0,
      anomalyPool: { disorderDamage: { avgDamage: 1000 } },
      teamAgentId: () => '1651',
      agentName: () => '卡芙卡',
    }
    const rowsOf = (thunder: number, sincere: number) => {
      const groups = buildKafkaExtraAnomalyRows({ ...base, charResult: { kafkaThunderCount: thunder, kafkaSincereCount: sincere } } as unknown as ExtraAnomalyRowsInput)
      return groups.length ? groups[0]!.rows : []
    }
    expect(rowsOf(0, 0), '两支都为 0 ⇒ 不出行').toHaveLength(0)
    const onlyEx = rowsOf(0, 7)
    expect(onlyEx).toHaveLength(1)
    expect(onlyEx[0]!.id).toBe('kafka-thunderclap-ex')
    expect(onlyEx[0]!.count).toBe(7)
    const both = rowsOf(6, 7)
    expect(both.find(r => r.id === 'kafka-thunderclap')!.count).toBe(6)
    expect(both.find(r => r.id === 'kafka-thunderclap-ex')!.count).toBe(7)
  })

  it('滑块只分配形态、不改次数：任何占比下强特总数与能量账守恒', () => {
    for (const pct of [0, 25, 50, 100]) {
      const { executions } = split(pct)
      const total = executions.reduce((s: number, e: any) => s + e.count, 0)
      const energy = executions.reduce((s: number, e: any) => s + e.totalEnergyConsume, 0)
      expect(total, `占比 ${pct}% 时强特总数不变`).toBe(10)
      expect(energy, `占比 ${pct}% 时能量账不变`).toBeCloseTo(200, 6)
    }
  })

  it('滑块进上下界表，缺省 0% = 全宣叙', () => {
    expect(ACTION_COUNT_BOUNDS.kafkaAriaSharePercent).toEqual({ min: 0, max: 100 })
    expect(kafkaMechanic.characterCountInputs?.some(i => i.field === 'kafkaAriaSharePercent')).toBe(true)
    expect(ACTION_COUNT_BOUNDS).not.toHaveProperty('kafkaLeftoverExPercent')
  })
})

describe('卡芙卡极性紊乱与掣电事件边界（B11 对账）', () => {
  it('单属性队普通紊乱次数为 0，极性紊乱仍按完整公式独立结算', async () => {
    await setupHarness([{ agentId: '1651' }])
    const calc = useResourceCalc()
    const kafka = calc.resourceResult.value!.characters.find(c => c.agentId === '1651')!
    const eventCount = (kafka.anomalyEventExecutions ?? [])
      .filter(e => e.eventType === 'polar_disorder')
      .reduce((sum, e) => sum + e.count, 0)
    expect(eventCount, '夹具前提：卡芙卡确实产生了极性紊乱载体事件').toBeGreaterThan(0)
    expect(calc.anomalyPoolResult.value?.disorderCount ?? 0).toBe(0)
    expect(calc.anomalyPoolResult.value?.disorderDamage?.avgDamage ?? 0).toBe(0)
    const rows = calc.damagePoolRows.value.filter(r => r.agentId === '1651' && r.type === '极性紊乱')
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row.perDamage).toBeGreaterThan(0)
      expect(row.formula).toContain('完整紊乱(')
      expect(row.formula).toContain('精通附伤(')
    }
  })

  it('掣电只增伤害行：不改紊乱次数/喧响，也不改薇薇安与星见雅资源结果', async () => {
    const { config } = await setupHarness([{ agentId: '1651' }, { agentId: '1331' }, { agentId: '1091' }])
    const calc = useResourceCalc()
    config.setActionCount(0, 'thunderTriggerCount', 0)
    const beforePool = JSON.stringify(calc.anomalyPoolResult.value)
    const beforeTeammates = JSON.stringify(calc.resourceResult.value!.characters.filter(c => c.agentId !== '1651'))

    config.setActionCount(0, 'thunderTriggerCount', 25)
    const manualThunder = calc.damagePoolRows.value.find(r =>
      r.id.includes('kafka-thunderclap') && !r.id.includes('kafka-thunderclap-ex'))
    expect(manualThunder?.count, '滑块必须真的增加 25 发掣电伤害').toBe(25)
    expect(JSON.stringify(calc.anomalyPoolResult.value), '掣电不是紊乱事件：异常池与喧响逐位不变').toBe(beforePool)
    expect(JSON.stringify(calc.resourceResult.value!.characters.filter(c => c.agentId !== '1651')),
      '薇薇安豆子与星见雅资源账不得被掣电推进').toBe(beforeTeammates)
  })
})
