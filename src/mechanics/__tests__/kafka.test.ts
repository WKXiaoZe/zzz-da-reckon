/**
 * 卡芙卡（1651）首录判据（2026-11-16，nanoka 3.4.4+20539349）。
 *
 * 覆盖已建模部分：① 核心被动异常精通 +84；② 初始回能 >1.2 每 0.12 → 异常掌控 +10（上限 140）；
 * ③ 即兴宣奏（强特 +15、上限 120）→ 失序回响次数与执行行；④ 影画2 狩猎序曲 精通 +40 / 伤害 +25%；
 * ⑤ 影画6 失序回响后攻击 +200。
 * 未建模项（掣电本体 / 紊乱暴击 / 紊乱特殊失衡易伤 / 影画4·6 剩余）见 spec 1651.json 与 kafka.ts 头注释。
 */
import { describe, expect, it } from 'vitest'
import { emptyPanel } from '@/core/panel'
import { ACTION_COUNT_BOUNDS } from '@/stores/config'
import type { AgentPanelInput, AgentResourceInput, ExtraAnomalyRowsInput } from '@/mechanics/types'
import {
  applyKafkaPanel,
  buildKafkaExecutions,
  KAFKA_C2_AP,
  KAFKA_C2_DMG,
  KAFKA_C6_ATK,
  KAFKA_CHAOS_ECHO_MOVE_ID,
  KAFKA_CORE_AP,
  KAFKA_MASTERY_CAP,
  KAFKA_IMPROV_CAP,
  solveKafkaLoop,
  buildKafkaExtraAnomalyRows,
  kafkaMechanic,
  patchKafkaExecutions,
  kafkaBonusEnergy,
  KAFKA_C6_DEF_IGNORE_AVG,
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

  it('影画2：异常精通 +40、伤害 +25%；影画0 不触发（负控）', () => {
    const c0 = panelOf(1.2)
    applyKafkaPanel({ panel: c0, cinemaLevel: 0 } as AgentPanelInput)
    const c2 = panelOf(1.2)
    applyKafkaPanel({ panel: c2, cinemaLevel: 2 } as AgentPanelInput)
    expect(c2.anomalyProficiency - c0.anomalyProficiency).toBe(KAFKA_C2_AP)
    expect(c2.dmgBonus - c0.dmgBonus).toBe(KAFKA_C2_DMG)
  })

  it('影画6：攻击 +200（只有 6 命给）', () => {
    const c5 = panelOf(1.2)
    applyKafkaPanel({ panel: c5, cinemaLevel: 5 } as AgentPanelInput)
    const c6 = panelOf(1.2)
    applyKafkaPanel({ panel: c6, cinemaLevel: 6 } as AgentPanelInput)
    expect(c6.atk - c5.atk).toBe(KAFKA_C6_ATK)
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

  it('影画4：每次失衡一次掣电 = 50% × 紊乱均伤；4 命前不出', () => {
    const pool = { disorderDamage: { avgDamage: 1000 } }
    expect(buildKafkaExtraAnomalyRows(mk({ cinemaLevel: 3, stunCount: 3, anomalyPool: pool }))[0]!.rows
      .some(r => r.id === 'kafka-thunderclap-c4')).toBe(false)
    const groups = buildKafkaExtraAnomalyRows(mk({ cinemaLevel: 4, stunCount: 3, anomalyPool: pool }))
    const c4 = groups[0]!.rows.find(r => r.id === 'kafka-thunderclap-c4')!
    expect(c4.count).toBe(3)
    expect(c4.perDamage).toBeCloseTo(500, 6)
  })
})

describe('1651 卡芙卡 · 影画6（平均顶替时序 + 耗能减半按回能入账）', () => {
  it('防御无视：6 命给宣叙行与掣电行 +35%（平均），5 命不给', () => {
    const run = (cinemaLevel: number) => {
      const executions: any[] = [{ moveId: '1651008', count: 1 }, { moveId: '1651019', count: 1 }, { moveId: '1651009', count: 1 }]
      patchKafkaExecutions({ cfg: { kafkaCinemaLevel: cinemaLevel } as never, state: { ultimateCount: 0, exSpecialCount: 0 } as never, executions } as AgentResourceInput)
      return executions
    }
    const c5 = run(5)
    expect(c5.every((e: any) => e.defIgnore === undefined)).toBe(true)
    const c6 = run(6)
    expect(c6[0].defIgnore).toBe(KAFKA_C6_DEF_IGNORE_AVG)
    expect(c6[1].defIgnore).toBe(KAFKA_C6_DEF_IGNORE_AVG)
    expect(c6[2].defIgnore, '咏叹不吃这条（原文只点宣叙）').toBeUndefined()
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

  it('bonusEnergy 把退还能量报成一行「影画6·强特耗能减半」', () => {
    expect(kafkaBonusEnergy({ cfg: { kafkaExEnergyRefund: 0 } as never })).toEqual([])
    const rows = kafkaBonusEnergy({ cfg: { kafkaExEnergyRefund: 60 } as never })
    expect(rows).toHaveLength(1)
    expect(rows[0]!.value).toBe(60)
    expect(rows[0]!.key).toBe('kafkaC6ExDiscount')
  })
})
