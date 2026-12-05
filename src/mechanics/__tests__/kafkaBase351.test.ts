import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { emptyPanel } from '@/core/panel'
import { computePanelPhases } from '@/composables/resourceCalc/panelPhases'
import { setupHarness } from '@/test/harness'
import type { AgentPanelInput, AgentResourceInput, ExtraAnomalyRowsInput } from '@/mechanics/types'
import {
  applyKafkaPanel,
  buildKafkaExtraAnomalyRows,
  KAFKA_C1_THUNDER_RES_IGNORE,
  KAFKA_C6_DEF_IGNORE_PER,
  KAFKA_C6_SINCERE_BUILDUP_BONUS,
  KAFKA_CORE_AP,
  kafkaC6DefIgnoreAvg,
  kafkaC6DefIgnoreForCast,
  kafkaMechanic,
  patchKafkaExecutions,
} from '@/mechanics/agents/kafka'

function thunderRow(cinemaLevel: number) {
  const panel = emptyPanel()
  panel.atk = 2000
  panel.anomalyProficiency = 1000
  return buildKafkaExtraAnomalyRows({
    slot: 0, panel, cinemaLevel,
    enemy: { defense: 953, level: 60, stunVuln: 1.5 },
    enemyDamageRes: { electric: 0.2 }, stunCoverage: 0,
    anomalyPool: undefined, charResult: { kafkaThunderCount: 1, kafkaSincereCount: 0 },
    teamAgentId: () => '1651', agentName: () => '卡芙卡',
  } as unknown as ExtraAnomalyRowsInput)[0]!.rows[0]!
}

describe('1651 卡芙卡 · base 3.5.1+21067791', () => {
  it('3.5.1 核心被动：Lv.7 异常精通 +90、紊乱特殊失衡易伤 +35%', async () => {
    const panel = emptyPanel()
    panel.energyRegen = 1.2
    const before = panel.anomalyProficiency
    applyKafkaPanel({ panel, cinemaLevel: 0 } as AgentPanelInput)
    expect(KAFKA_CORE_AP).toBe(90)
    expect(panel.anomalyProficiency - before).toBe(90)

    const result = await setupHarness([{ agentId: '1651', cinemaLevel: 0 }])
    const panel0 = computePanelPhases(0, result.config, result.catalog)!.inCombat
    expect(panel0.disorderStunVuln).toBe(35)
  })

  it('3.5.1 影画1：掣电无视 15% 抗性', () => {
    expect(KAFKA_C1_THUNDER_RES_IGNORE).toBe(15)
    expect(thunderRow(1).perDamage).toBeGreaterThan(thunderRow(0).perDamage)
  })

  it('3.5.1 影画6：固定无视 30% 防御、宣叙积蓄效率 +45%', () => {
    expect(KAFKA_C6_DEF_IGNORE_PER).toBe(30)
    expect(kafkaC6DefIgnoreForCast(0)).toBe(30)
    expect(kafkaC6DefIgnoreAvg(6)).toBe(30)
    expect(KAFKA_C6_SINCERE_BUILDUP_BONUS).toBe(45)
    const executions = [{ moveId: '1651008', count: 1 }] as any[]
    patchKafkaExecutions({ cfg: { kafkaCinemaLevel: 6 }, state: { ultimateCount: 0, exSpecialCount: 1 }, executions } as AgentResourceInput)
    expect(executions[0].defIgnore).toBe(30)
    const anomalyExecs = [{ moveId: '1651008', baseBuildUp: 97.13 }] as any[]
    kafkaMechanic.transformSkillExecutions!({ anomalyExecs, cinemaLevel: 6 } as never)
    expect(anomalyExecs[0].buildUpEfficiencyBonusPct).toBe(45)
    const c5 = [{ moveId: '1651008', baseBuildUp: 97.13 }] as any[]
    kafkaMechanic.transformSkillExecutions!({ anomalyExecs: c5, cinemaLevel: 5 } as never)
    expect(c5[0].buildUpEfficiencyBonusPct ?? 0).toBe(0)
  })

  it('3.5.1 四处普攻回能与最新 DTO Lv12 一致', () => {
    const expected = new Map([
      ['1651001', 1.801], ['1651002', 1.559], ['1651003', 3.362], ['1651004', 7.559],
    ])
    const catalog = JSON.parse(readFileSync('public/static/catalog.json', 'utf8'))
    const skills = catalog.agentSkills.find((x: any) => String(x.id) === '1651')
    const actual = new Map<string, number>()
    for (const category of skills.categories) for (const move of category.moves) {
      for (const row of move.rows ?? []) if (row.id === 'energy_recovery') actual.set(move.id, row.values[0])
    }
    expect([...expected.values()].reduce((sum, value) => sum + value, 0)).toBeCloseTo(14.281, 6)
    const raw = JSON.parse(readFileSync('data/raw/gachabase/1651.json', 'utf8'))
    expect(raw.build).toEqual({ version: '3.5.1', designRevision: 21067791 })
    for (const [moveId, value] of expected) {
      expect(actual.get(moveId), moveId).toBe(value)
      const dto = raw.skill_data.find((x: any) => String(x.id) === moveId)
      expect((dto.energy_gain_base + dto.energy_gain_step * 11) / 10000, moveId).toBe(value)
    }
  })
})
