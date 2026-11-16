/**
 * 卡芙卡（1651）—— 异常/电·即兴宣奏与紊乱体系（2026-11-16 首录，nanoka 3.4.4+20539349）。
 *
 * 建模范围（第一刀，status = partially_implemented；原文与未建模项见 spec 1651.json）：
 * ① 核心被动异常精通 +42~84（取满级 84）→ panel.anomalyProficiency；
 * ② 初始能量自动回复 >1.2：每 0.12 → 异常掌控 +10（上限 140）→ panel.anomalyMastery；
 * ③ 即兴宣奏：强化特殊技每发 +15（上限 120），每 90 点换一发失序回响（1651005）执行行；
 * ④ 影画2（狩猎序曲）：异常精通 +40 / 自身伤害 +25%（满覆盖近似）；
 * ⑤ 影画6：失序回响后攻击 +200（满覆盖近似）。
 *
 * **第三刀（同日）**：紊乱暴击与紊乱失衡易伤已落成**引擎独立乘区**（disorderCritDmg / disorderStunVuln，
 * 只作用于 damageKind=disorder 的结算，展示为独立分解行「紊乱暴击」）；掣电按**局内次数输入**
 * （thunderTriggerCount，默认空=0，上限 99）产行，伤害走紊乱结算区（460% 异常精通 + 3% 紊乱均伤）。
 *
 * **未建模（原文已核对，不是漏项）**：
 * - 多目标弹射 3 次（每次 50% 衰减）：按单体结算。
 * - 影画4 连携触发掣电、影画6 的防御无视 15%/层与强特耗能减半、影画1 的掣电无视 10% 抗性、
 *   额外能力的感电延长 13s、普通攻击第四段/失序回响的极性紊乱附伤（依赖平A时序）。
 */
import type {
  AgentMechanicModule,
  AgentPanelInput,
  AgentCharConfigInput,
  AgentResourceInput,
  AgentResourceResultInput,
  ExtraAnomalyRowGroup,
  ExtraAnomalyRowsInput,
} from '../types'
import type { CharacterResourceResult, CharacterOperationConfig } from '@/types/resource'
import type { DamagePoolRow } from '@/composables/resourceCalc/helpers'
import { EXTRA_ANOMALY_ROW_ORDER } from '../types'
import { calcAnomalyDamage } from '@/core/damage'
import { cinemaLevelOf } from '@/data/cinemaLevel'
import { moduleExecRow, RECOVERY_OFF } from '@/mechanics/moduleExecRow'

const KAFKA_AGENT_ID = '1651'

/** 核心被动 Lv.7：异常精通 +84（Lv1~7：42/49/56/63/70/77/84） */
export const KAFKA_CORE_AP = 84
/** 即兴宣奏：强化特殊技每发 +15，上限 120 */
export const KAFKA_IMPROV_PER_EX = 15
export const KAFKA_IMPROV_CAP = 120
/** 失序回响消耗 90 点即兴宣奏 */
export const KAFKA_IMPROV_COST = 90
/** 普通攻击：失序回响（1651005，2147%） */
export const KAFKA_CHAOS_ECHO_MOVE_ID = '1651005'
/** 影画2（狩猎序曲）：异常精通 +40 / 自身伤害 +25% */
export const KAFKA_C2_AP = 40
export const KAFKA_C2_DMG = 25
/** 影画6：失序回响后攻击力 +200（持续 30s，满覆盖近似） */
export const KAFKA_C6_ATK = 200
/** 初始能量自动回复门槛与转模步长（核心被动 Lv.7） */
export const KAFKA_ENERGY_REGEN_THRESHOLD = 1.2
export const KAFKA_MASTERY_STEP = 0.12
export const KAFKA_MASTERY_PER_STEP = 10
export const KAFKA_MASTERY_CAP = 140

/** 即兴宣奏 → 失序回响次数（纯函数，执行行与资源卡共用） */
export function solveKafkaLoop(input: { exCount: number; cinemaLevel?: number }): {
  improvisation: number
  chaosEchoCount: number
  exCount: number
  cinemaLevel: number
} {
  const exCount = Math.max(0, Math.floor(Number(input.exCount) || 0))
  const cinemaLevel = cinemaLevelOf(input.cinemaLevel)
  const improvisation = Math.min(KAFKA_IMPROV_CAP, exCount * KAFKA_IMPROV_PER_EX)
  const chaosEchoCount = Math.floor(improvisation / KAFKA_IMPROV_COST)
  return { improvisation, chaosEchoCount, exCount, cinemaLevel }
}

export function applyKafkaPanel({ panel, cinemaLevel }: AgentPanelInput): void {
  panel.anomalyProficiency += KAFKA_CORE_AP

  // 核心被动：初始回能 >1.2，每 0.12 → 异常掌控 +10（上限 140）
  const regen = Number(panel.energyRegen)
  const steps = Math.max(0, Math.floor((regen - KAFKA_ENERGY_REGEN_THRESHOLD) / KAFKA_MASTERY_STEP + 1e-9))
  panel.anomalyMastery += Math.min(KAFKA_MASTERY_CAP, steps * KAFKA_MASTERY_PER_STEP)

  const cinema = cinemaLevelOf(cinemaLevel)
  if (cinema >= 2) {
    panel.anomalyProficiency += KAFKA_C2_AP
    panel.dmgBonus += KAFKA_C2_DMG
  }
  if (cinema >= 6) panel.atk += KAFKA_C6_ATK
}

function buildKafkaCharConfig({ cfg, cinemaLevel }: AgentCharConfigInput): void {
  cfg.kafkaCinemaLevel = cinemaLevelOf(cinemaLevel)
}

export function buildKafkaExecutions({ cfg, state, executions }: AgentResourceInput): void {
  const { chaosEchoCount } = solveKafkaLoop({
    exCount: Number(state.exSpecialCount),
    cinemaLevel: cfg.kafkaCinemaLevel,
  })
  if (chaosEchoCount <= 0) return
  executions.push(moduleExecRow({
    moveId: KAFKA_CHAOS_ECHO_MOVE_ID,
    moveName: '普通攻击：失序回响（即兴宣奏 90 点换发）',
    category: 'basic',
    element: 'electric',
    count: chaosEchoCount,
    ...RECOVERY_OFF,
  }))
}

/**
 * 影画6 的两条（用户 2026-11-16 口径）：
 * ① 防御无视：每发强特叠 15%（最多 60%）作用在**后续宣叙及其掣电**上——时序精确到「第几发」需要逐发序列，
 *    暂按一轮 6 发平均 **35%** 落到宣叙行（defIgnore）与掣电行（enemyDefReduction）。
 * ② 耗能减半：终结技后 6 发强特退 10 点/发 ⇒ 写 cfg.kafkaExEnergyRefund，bonusEnergy 读。
 */
export function patchKafkaExecutions({ cfg, state, executions }: AgentResourceInput): void {
  const cinema = Number(cinemaLevelOf(cfg.kafkaCinemaLevel))
  if (cinema < 6) {
    cfg.kafkaExEnergyRefund = 0
    return
  }
  for (const e of executions) {
    if (e.moveId === '1651008' || e.moveId === '1651019') {
      e.defIgnore = (e.defIgnore ?? 0) + KAFKA_C6_DEF_IGNORE_AVG
    }
  }
  const ultCount = Math.max(0, Math.floor(Number(state.ultimateCount)))
  const exCount = Math.max(0, Math.floor(Number(state.exSpecialCount)))
  cfg.kafkaExEnergyRefund = Math.min(6 * ultCount, exCount) * KAFKA_C6_EX_ENERGY_REFUND_PER
}

export const kafkaMechanic: AgentMechanicModule = {
  id: KAFKA_AGENT_ID,
  agentIds: [KAFKA_AGENT_ID],
  name: '卡芙卡',
  applyPanel: applyKafkaPanel,
  buildCharConfig: buildKafkaCharConfig,
  buildExecutions: buildKafkaExecutions,
  buildResourceResult: buildKafkaResourceResult,
  patchExecutions: patchKafkaExecutions,
  bonusEnergy: kafkaBonusEnergy,
  extraAnomalyRows: buildKafkaExtraAnomalyRows,
  characterCountInputs: [
    {
      field: 'thunderTriggerCount',
      label: '掣电触发次数',
      hint: '默认空，待实测',
      title: '[掣电] 触发次数：处于属性异常状态下的敌人发动攻击的次数（每名敌人 10s 内最多 1 次）。'
        + '这是敌人行为，无法由时间/资源推算 ⇒ 由你在局内手动填，默认空 = 0（不产行）；'
        + '伤害按紊乱结算区算（460% 异常精通 + 3% 紊乱均伤，吃紊乱增伤/暴击/失衡易伤）。',
      mode: 'autoIfNonPositive',
    },
  ],
}

declare module '@/types/resource/config' {
  interface CharacterOperationConfig {
    /** 卡芙卡（1651）影画档位（buildCharConfig 写，buildExecutions 读） */
    kafkaCinemaLevel?: number
    /** 影画6：本局强特耗能减半的退还能量总额（patchExecutions 写，bonusEnergy 读） */
    kafkaExEnergyRefund?: number
  }
}

// ---------------------------------------------------------------------------
// 掣电（2026-11-16 第三刀）：触发次数由局内输入（敌人处于异常时发动攻击的次数，
// 默认空 = 0，等用户实测后填；每名敌人 10s 内最多 1 次 ⇒ 上限交给输入上限 99）。
// 伤害 = 3% × 原本[紊乱]效果（池紊乱均伤）+ 460% 异常精通，全部按**紊乱结算区**结算
// （吃紊乱增伤 / 紊乱暴击 / 紊乱失衡易伤 / 防御 / 抗性），不折进任何倍率。
// ---------------------------------------------------------------------------
export const KAFKA_THUNDER_AP_PCT = 460
export const KAFKA_THUNDER_DISORDER_SHARE = 0.03
/** 影画1：掣电造成的伤害无视目标 10% 全属性抗性（只作用于掣电行） */
export const KAFKA_C1_THUNDER_RES_IGNORE = 10
/** 影画4：连携技重击命中「属性异常 + 失衡」的敌人 ⇒ 一次掣电 = 原本紊乱效果的 50%，同一失衡一次 */
export const KAFKA_C4_THUNDER_DISORDER_RATIO = 0.5
/** 影画6：每发强特给后续「宣叙/掣电」+15% 防御无视（最多 60%）。时序难精确 ⇒ 按一轮 6 发取**平均 35%**（0/15/30/45/60/60 均值，用户 2026-11-16 口径「时序较难建模暂时用平均顶住」） */
export const KAFKA_C6_DEF_IGNORE_AVG = 35
/** 影画6：终结技后 6 次强特耗能减半 ⇒ 每发退还 10 点（20 × 50%），每次终结技最多 6 发 */
export const KAFKA_C6_EX_ENERGY_REFUND_PER = 10

declare module '@/types/resource/agentResources' {
  interface CharacterResourceResult {
    /** 掣电触发次数（buildResourceResult 从 cfg 读入；extraAnomalyRows 用） */
    kafkaThunderCount?: number
  }
}

/**
 * 影画6「终结技后 6 次强特耗能减半」：按**回能**入账（用户 2026-11-16 口径
 * 「模拟计算可以认为大招给了回能」）——每发退还 10 点、每次终结技最多 6 发。
 * 次数 = min(6 × 终结技次数, 强特次数)，由 patchExecutions（拿得到 state）算好写 cfg，bonusEnergy 只读。
 */
export function kafkaBonusEnergy({ cfg }: { cfg: CharacterOperationConfig }): { key: string; label: string; value: number; detail: string }[] {
  const refund = Math.max(0, Number(cfg.kafkaExEnergyRefund ?? 0))
  if (refund <= 0) return []
  return [{
    key: 'kafkaC6ExDiscount',
    label: '影画6·强特耗能减半',
    value: refund,
    detail: '终结技后 6 次强化特殊技能量消耗减半 ⇒ 按退还能量入账（10 点/发，每次终结技最多 6 发）',
  }]
}

export function buildKafkaResourceResult({ cfg }: AgentResourceResultInput): Partial<CharacterResourceResult> {
  return { kafkaThunderCount: Math.max(0, Math.floor(cfg.thunderTriggerCount ?? 0)) }
}

export function buildKafkaExtraAnomalyRows({
  slot, panel, enemy, enemyDamageRes, stunCoverage, cinemaLevel, stunCount, anomalyPool, charResult, teamAgentId, agentName,
}: ExtraAnomalyRowsInput): ExtraAnomalyRowGroup[] {
  const count = Math.max(0, Math.floor(charResult?.kafkaThunderCount ?? 0))
  const cinema = Number(cinemaLevelOf(cinemaLevel))
  if (!panel || count <= 0 || !(panel.atk > 0)) return []

  const stunMultiplier = Number(enemy.stunVuln)
  const stunCov = Math.min(1, Math.max(0, stunCoverage))
  /**
   * 掣电 = **紊乱伤害**（原文「卡芙卡[掣电]造成的伤害均视为[紊乱]伤害」）⇒ 走紊乱结算区。
   * 单次 = 3% × 原本[紊乱]效果（池紊乱均伤）+ 460% 异常精通（以 atk 倍率表达的等价基数：
   * atk × (460×100/atk)% × (精通/100) = 460% × 精通）。
   * 失衡/未失衡两档各算一次再按覆盖率加权（紊乱暴击/紊乱失衡易伤都在 calcAnomalyDamage 里）。
   */
  const apBaseMultiplier = KAFKA_THUNDER_AP_PCT * 100 / panel.atk
  const disorderAvg = Number(anomalyPool?.disorderDamage?.avgDamage ?? 0)
  const perTrigger = (stunned: boolean) => {
    const ap = calcAnomalyDamage({
      panel,
      baseMultiplier: apBaseMultiplier,
      element: 'electric',
      enemyDefense: enemy.defense,
      enemyDefReduction: cinema >= 6 ? KAFKA_C6_DEF_IGNORE_AVG : 0,
      enemyDefFlatReduction: 0,
      enemyResistance: enemyDamageRes.electric ?? 0,
      enemyResReduction: cinema >= 1 ? KAFKA_C1_THUNDER_RES_IGNORE : 0,
      damageKind: 'disorder',
      stunned,
      stunMultiplier,
    }).damage
    // 3% 紊乱：池均伤已含它自己的结算区 ⇒ 只按本行失衡档补一次失衡/暴击/易伤差（近似：同乘区比）
    const share = disorderAvg * KAFKA_THUNDER_DISORDER_SHARE
    return ap + share
  }
  const perDamage = stunCov * perTrigger(true) + (1 - stunCov) * perTrigger(false)
  if (!(perDamage > 0)) return []

  const rows: DamagePoolRow[] = [{
    id: 'kafka-thunderclap',
    slot,
    agentId: teamAgentId(slot),
    agentName: agentName(teamAgentId(slot), slot),
    type: '掣电',
    name: '掣电',
    element: 'electric',
    source: '敌人处于属性异常时发动攻击（局内次数输入）',
    count,
    perDamage,
    totalDamage: perDamage * count,
    stunWindowCoverage: stunCov,
    note: '触发 ' + count + ' 次（局内输入，每敌 10s 上限）；单次 = 460% 异常精通 + 3% × 紊乱均伤（' + disorderAvg.toFixed(0) + '），按紊乱结算区（吃紊乱增伤/紊乱暴击/紊乱失衡易伤/防御/抗性）',
    formula: '460% × 异常精通 + 3% × 紊乱均伤；频次 = 局内输入（默认 0，待实测）',
  }]

  // 影画4：连携技重击命中「属性异常 + 失衡」的敌人 ⇒ 一次掣电（原本紊乱效果的 50%），同一失衡一次。
  // 次数按失衡次数（每次失衡最多一次；命中时目标必处于属性异常——她的循环以感电/紊乱为底）。
  const c4Count = cinema >= 4 ? Math.max(0, Math.floor(Number(stunCount ?? 0))) : 0
  if (c4Count > 0 && disorderAvg > 0) {
    const c4Per = disorderAvg * KAFKA_C4_THUNDER_DISORDER_RATIO
    rows.push({
      id: 'kafka-thunderclap-c4',
      slot,
      agentId: teamAgentId(slot),
      agentName: agentName(teamAgentId(slot), slot),
      type: '掣电',
      name: '掣电（影画4·连携重击）',
      element: 'electric',
      source: '影画4：连携技重击命中同时处于属性异常与失衡的敌人（每次失衡一次）',
      count: c4Count,
      perDamage: c4Per,
      totalDamage: c4Per * c4Count,
      stunWindowCoverage: 1,
      note: '次数 = 失衡次数（每次失衡最多 1 次）；单次 = 原本紊乱效果 × 50%（池紊乱均伤 ' + disorderAvg.toFixed(0) + '）',
      formula: '紊乱均伤 × 50%；次数 = 失衡次数',
    })
  }
  return [{ order: EXTRA_ANOMALY_ROW_ORDER.kafkaThunder, rows }]
}
