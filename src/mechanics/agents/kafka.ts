/**
 * 卡芙卡（1651）—— 异常/电·即兴宣奏与紊乱体系（2026-11-16 首录，nanoka 3.4.4+20539349）。
 *
 * 建模范围（第一刀，status = partially_implemented；原文与未建模项见 spec 1651.json）：
 * ① 核心被动异常精通 +45~90（取满级 90）→ panel.anomalyProficiency；
 * ② 初始能量自动回复 >1.2：每 0.12 → 异常掌控 +10（上限 140）→ panel.anomalyMastery；
 * ③ 即兴宣奏：强化特殊技每发 +15（上限 120），每 90 点换一发失序回响（1651005）执行行；
 * ④ 影画2（狩猎序曲）：异常精通 +35 / 自身伤害 +25%（满覆盖近似；3.4.5 由 40 降至 35）；
 * ⑤ 影画6：宣叙及其掣电固定无视 30% 防御、宣叙积蓄效率 +45%（3.5.1+21067791）。
 *
 * **第三刀（同日）**：紊乱暴击与紊乱失衡易伤已落成**引擎独立乘区**（disorderCritDmg / disorderStunVuln，
 * 只作用于 damageKind=disorder 的结算，展示为独立分解行「紊乱暴击」）；掣电按**局内次数输入**
 * （thunderTriggerCount，默认空=0，上限 99）产行，伤害走紊乱结算区（460% 异常精通 + 3% 紊乱均伤）。
 *
 * **未建模（原文已核对，不是漏项；2026-11-17 复核更新——影画1/4/6 已完成，见下）**：
 * - 掣电多目标弹射 3 次（每次 50% 衰减）：按单体结算（单体 Boss 无差，群怪低估）。
 * - 额外能力「感电延长」：不影响本角色的直伤/掣电，只改 DoT 覆盖率与紊乱次数（走异常池）。
 * - 极性紊乱的喧响 / 队友事件计数：伤害已独立结算；是否产紊乱事件待月城柳实战样本，当前不接。
 *
 * **近似项（C′，有值但是假设）**：影画2 狩猎序曲 +35 精通/+25% 伤害按满覆盖；影画6 防御无视每发 30%（3.5.1）；
 * 影画4 掣电次数 = 失衡次数（假设每次连携重击都命中「异常+失衡」）。
 * 影画1 掣电无视 15% 抗性、影画6 强特耗能减半（按退还能量入账）已建模。
 */
import type {
  AgentMechanicModule,
  AgentPanelInput,
  AgentCharConfigInput,
  AgentResourceInput,
  AgentResourceResultInput,
  ExtraAnomalyRowGroup,
  ExtraAnomalyRowsInput,
  AgentEventInput,
} from '../types'
import type { SkillExecution } from '@/types/resource'
import type { CharacterResourceResult, CharacterOperationConfig, BonusEnergyEntry } from '@/types/resource'
import type { DamagePoolRow } from '@/composables/resourceCalc/helpers'
import { EXTRA_ANOMALY_ROW_ORDER } from '../types'
import type { AnomalySkillExecution } from '@/core/anomalyPool/helpers'
import { calcAnomalyDamage } from '@/core/damage'
import { cinemaLevelOf } from '@/data/cinemaLevel'
import { moduleExecRow, RECOVERY_OFF } from '@/mechanics/moduleExecRow'
import { basicComboCycleSeconds } from '@/data/moveTableQueries'

const KAFKA_AGENT_ID = '1651'

/** 核心被动 Lv.7：异常精通 +90（3.5.1；Lv1~7：45/53/60/68/75/83/90） */
export const KAFKA_CORE_AP = 90
/** 即兴宣奏：强化特殊技每发 +15，上限 120 */
export const KAFKA_IMPROV_PER_EX = 15
export const KAFKA_IMPROV_CAP = 120
/** 失序回响消耗 90 点即兴宣奏 */
export const KAFKA_IMPROV_COST = 90
/** 普通攻击：失序回响（1651005，2147%） */
export const KAFKA_CHAOS_ECHO_MOVE_ID = '1651005'
/** 影画2（狩猎序曲）：异常精通 +35 / 自身伤害 +25%（3.4.5 Rev.20691792：40→35） */
export const KAFKA_C2_AP = 35
export const KAFKA_C2_DMG = 25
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

/** 额外能力：感电持续时间 10s → 13s（+3s）。通道 = anomalyDurationBonusSeconds（丽娜同款：只影响 DoT 覆盖与紊乱/乱流剩余时间，不影响积蓄） */
export const KAFKA_SHOCK_EXTENSION_SECONDS = 3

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
}

function buildKafkaCharConfig({ cfg, cinemaLevel, char, skills, agent }: AgentCharConfigInput): void {
  cfg.kafkaCinemaLevel = cinemaLevelOf(cinemaLevel)
  // 一轮平A时长（用于「平A第四段命中异常敌人 ⇒ 极性紊乱」的次数：轮数 = 平A秒数 ÷ 轮时长）
  cfg.kafkaBasicCycleSeconds = basicComboCycleSeconds(skills, agent.basicBenchmarkMoveId ?? KAFKA_BASIC_BENCHMARK_MOVE_ID)
  // 本角色专属用户输入由模块自己从 char 取（CC-35b：不让引擎 cfg 字面量替每槽拷角色字段）
  cfg.kafkaAriaSharePercent = char?.kafkaAriaSharePercent ?? 0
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
 * 影画6（3.4.5 Rev.20691792）：
 * ① 防御无视：宣叙及其触发的掣电**每发固定 12%**（原文取消「每发 +15%、最多 60%」叠层）。
 * ② 耗能减半：终结技后 6 发强特退 10 点/发 ⇒ 写 cfg.kafkaExEnergyRefund，bonusEnergy 读；
 *    宣叙的异常积蓄效率额外 +40% 落在行上（KAFKA_C6_SINCERE_BUILDUP_BONUS）。
 */
export function patchKafkaExecutions({ cfg, state, executions }: AgentResourceInput): void {
  splitKafkaExForms(cfg, executions)
  const cinema = Number(cinemaLevelOf(cfg.kafkaCinemaLevel))
  // 影画1（3.4.5）：「发动终结技时，回复10点能量」⇒ 每次终结技固定 +10，走 bonusEnergy 独立行
  cfg.kafkaC1UltEnergyGift = cinema >= 1 ? 10 * Math.max(0, Math.floor(Number(state.ultimateCount))) : 0
  if (cinema < 6) {
    cfg.kafkaExEnergyRefund = 0
    return
  }
  // 6 命：宣叙（及末轮变体 1651019）逐发加 12% 防御无视 + 异常积蓄效率 +40%
  const sincere = executions.find(e => e.moveId === KAFKA_EX_SINCERE_MOVE_ID || e.moveId === '1651019')
  if (sincere) applyKafkaC6Staircase(executions, sincere)
  const ultCount = Math.max(0, Math.floor(Number(state.ultimateCount)))
  const exCount = Math.max(0, Math.floor(Number(state.exSpecialCount)))
  cfg.kafkaExEnergyRefund = Math.min(6 * ultCount, exCount) * KAFKA_C6_EX_ENERGY_REFUND_PER
}

/**
 * 把通用强特行按滑块拆成「宣叙（出伤）/ 咏叹（积蓄）」两行，并记下宣叙次数供掣电 EX 支用。
 *
 * 只在**已物化**的通用强特行上做手术（不 set skipGenericExSpecial）：能量/时间/喧响三项账
 * 按次数比例分摊，池守恒不重算 ⇒ 不碰 `resolveExSpecialCount` 的求解（那条由 exUseRatio 管）。
 *
 * @fact agent:1651/强特两形态耗能 口径: 宣叙/咏叹各自每次 20 点（nanoka full/1651.json:1168-1169、:1338-1339），3 宣叙 + 3 咏叹 = 120，形态分配前后总次数与总能量守恒，不是共享一次 20，也不因拆行重复扣费 | 据 nanoka 原文 + 用户@2026-12-05「各自独立 20」·复核@2026-12-09 | 验 src/mechanics/__tests__/kafka.test.ts | 锚 src/mechanics/agents/kafka.ts#splitKafkaExForms | 信 确认 | ⟳复核: 宣叙/咏叹耗能或拆分比例变化时，重跑kafka测试，确认各20、3+3=120且拆分前后总账守恒 | 到期 2027-03-31
 */
function splitKafkaExForms(cfg: CharacterOperationConfig, executions: SkillExecution[]): void {
  const ex = executions.find(e => e.moveId === cfg.exSpecialMoveId)
  const total = Math.max(0, Math.floor(Number(ex?.count ?? 0) || 0))
  cfg.kafkaSincereCount = total
  if (!ex || total <= 0) return
  const share = Math.min(100, Math.max(0, Number(cfg.kafkaAriaSharePercent ?? 0))) / 100
  // 每次施放无论选哪支都各扣 20（3 宣叙 + 3 咏叹 = 120）；只分摊既有总账，不因拆行新增费用。
  const ariaCount = Math.min(total, Math.round(total * share))
  // 咏叹占比 0（缺省）⇒ **零改动**：不换 moveId、不重算任何账，逐位保持既有行为
  if (ariaCount <= 0) return
  const ariaMoveId = KAFKA_ARIA_BY_SINCERE[String(ex.moveId)]
  // 认不出的强特编号 ⇒ 不拆（宁可少建模，不可改掉别人的时序）
  if (!ariaMoveId) return
  const sincereCount = total - ariaCount
  const baseTime = ex.totalTime
  const baseCombo = ex.totalComboAlignTime
  const baseEnergy = ex.totalEnergyConsume
  const baseDecibel = ex.totalDecibelRecovery ?? 0
  const part = (n: number) => (total > 0 ? n / total : 0)
  const apply = (row: SkillExecution, n: number) => {
    row.count = n
    row.totalTime = baseTime * part(n)
    row.totalComboAlignTime = baseCombo * part(n)
    row.totalEnergyConsume = baseEnergy * part(n)
    row.totalDecibelRecovery = baseDecibel * part(n)
  }
  apply(ex, sincereCount)
  cfg.kafkaSincereCount = sincereCount
  const aria = { ...ex }
  aria.moveId = ariaMoveId
  aria.moveName = '强化特殊技：暮夜猎曲·咏叹'
  // 积蓄由 moveId 决定（resourceCalc/helpers.ts:820 按 exec.moveId 取 catalog anomaly_buildup）
  // ⇒ 改成咏叹的 moveId 就已经把 179.2 传下去，无需再写行字段
  apply(aria, ariaCount)
  executions.push(aria)
}

/** 异常池紊乱明细（只取本模块要用的字段；避免在函数体里写 `as { … }` 类型字面量断言，判据 27） */
interface DisorderDetailLike {
  element?: string
  applierSlot?: number
  events?: number
  perEventDamage?: number
}

interface DisorderPoolLike {
  disorderDamage?: { details?: DisorderDetailLike[] }
}
/**
 * 影画4 的紊乱基底：取池里「电属性 + 本槽施加」那条的每事件均伤（= 卡芙卡自己的感电紊乱）。
 * 取不到（例如电异常由队友施加、或池里没有电紊乱）⇒ 返回 0，调用方回落池均伤。
 */
function ownShockDisorderDamage(anomalyPool: unknown, slot: number): number {
  const details = (anomalyPool as DisorderPoolLike | undefined)?.disorderDamage?.details ?? []
  let weighted = 0
  let events = 0
  for (const d of details) {
    if (String(d.element) !== 'electric') continue
    if (Number(d.applierSlot) !== slot) continue
    const n = Number(d.events ?? 0)
    weighted += Number(d.perEventDamage ?? 0) * n
    events += n
  }
  return events > 0 ? weighted / events : 0
}

/**
 * 把宣叙行按影画6 阶梯拆行：时间/能量/喧响按发数比例分摊（池守恒），防御无视逐档写。
 * 桶顺序升序（0% 在前），与「先叠层后吃满」的实战顺序一致。
 */
function applyKafkaC6Staircase(executions: SkillExecution[], sincere: SkillExecution): void {
  const total = Math.max(0, Math.floor(Number(sincere.count) || 0))
  const buckets = kafkaC6CastBuckets(total)
  if (buckets.length <= 1) {
    if (total > 0) {
      sincere.defIgnore = (sincere.defIgnore ?? 0) + kafkaC6DefIgnoreForCast(0)
      // 3.4.5：宣叙的异常积蓄效率额外 +40% 也要落在这个「无需拆行」的分支上
    }
    return
  }
  const idx = executions.indexOf(sincere)
  if (idx < 0) return
  const part = (n: number) => (total > 0 ? n / total : 0)
  const rows = buckets.map((b) => ({
    ...sincere,
    count: b.count,
    totalTime: sincere.totalTime * part(b.count),
    totalComboAlignTime: sincere.totalComboAlignTime * part(b.count),
    totalEnergyConsume: sincere.totalEnergyConsume * part(b.count),
    totalDecibelRecovery: (sincere.totalDecibelRecovery ?? 0) * part(b.count),
    defIgnore: (sincere.defIgnore ?? 0) + b.defIgnore,
  }))
  executions.splice(idx, 1, ...rows)
}

/**
 * 影画6：宣叙的**异常积蓄效率** +40%（3.4.5）。通道 = `AnomalySkillExecution.buildUpEfficiencyBonusPct`
 * （`core/anomalyPool.ts:55` 消费；同款先例 = 格莉丝 1171 / 薇薇安 1331）——
 * 它是**异常执行行**上的字段，普通 `SkillExecution` 没有该字段，写在普通行上不会生效（实测 TS2339）。
 */
function transformKafkaExecutions({ anomalyExecs, cinemaLevel }: { anomalyExecs: AnomalySkillExecution[]; cinemaLevel?: number }): void {
  if (Number(cinemaLevelOf(cinemaLevel)) < 6) return
  for (const exec of anomalyExecs) {
    if (exec.moveId !== KAFKA_EX_SINCERE_MOVE_ID && exec.moveId !== '1651019') continue
    exec.buildUpEfficiencyBonusPct = (exec.buildUpEfficiencyBonusPct ?? 0) + KAFKA_C6_SINCERE_BUILDUP_BONUS
  }
}

/**
 * 极性紊乱（原文三处，3.4.5 数值）：
 *  · 普通攻击「折磨」第四段最后一击命中**属性异常**敌人 ⇒ 极性紊乱（原紊乱 **1%**）+ 额外
 *    {CAL:110+Lv×10,1,2}% 异常精通（Lv12 = 230%）；
 *  · 普通攻击「失序回响」最后一击命中**属性异常**敌人 ⇒ 极性紊乱（原紊乱 **25%**）+ {CAL:14.2+Lv×1.15,100,2}%
 *    异常精通（Lv12 = 28%）；
 *  · 终结技「致昨日的挽歌」最后一击同句 ⇒ 同上 25% / 28%。
 * 极性紊乱**不清除**目标异常状态（原文逐字），且都是「最后一击命中异常敌人」⇒ 次数按各自的
 * 载体动作次数计：
 *  · 平A第四段 = 平A轮数 → floor(平A秒数 / 平A基准段时长)（平A轮数近似：每轮必打第 4 段）
 *  · 失序回响 = 即兴宣奏 90 点换发次数（solveKafkaLoop.chaosEchoCount）
 *  · 终结技 = ultimateCount
 *
 * ⚠ 近似（L2）：平A第四段按「每轮平A一次」计；实战中第 4 段是重击收尾，只要打完一轮就有一次，
 *   故用轮数而不是命中数。若后续引入平A段级时序再改。
 *
 * @fact agent:1651 口径: 极性紊乱额外附伤 = 「X% 异常精通」直接加在同一段极性紊乱单次伤害上（走紊乱结算区，与掣电同换算：X%×精通），不另开平行行 | 据 gachabase@2026-11-20 Rev.20691792 原文 · 用户@2026-11-21「3.你建模下」·复核@2026-12-02 | 验 src/mechanics/__tests__/kafka.test.ts | 锚 src/mechanics/agents/kafka.ts#buildKafkaAnomalyEvents | 信 确认
 * ⟳复核: 若原文把附伤改成独立乘区/独立招式（不再与「原紊乱×N%」同段），或极性紊乱改吃非紊乱结算区 ⇒ 重核通道 | 到期 2027-05-31
 */
/** 平A基准段（catalog basicBenchmarkMoveId 缺省时回落第 3 段；与引擎同款） */
export const KAFKA_BASIC_BENCHMARK_MOVE_ID = '1651003'
export const KAFKA_POLAR_BASIC_RATIO = 0.01
export const KAFKA_POLAR_COMMON_RATIO = 0.25
/** Lv12（技能等级 12）：110+12×10 = 230% / 14.2+12×1.15 = 28.0% */
export const KAFKA_POLAR_AP_PCT_BASIC = 230
export const KAFKA_POLAR_AP_PCT_COMMON = 28

function buildKafkaAnomalyEvents({ cfg, state, events }: AgentEventInput): void {
  const cinema = Number(cinemaLevelOf(cfg.kafkaCinemaLevel))
  const exCount = Math.max(0, Math.floor(Number(state.exSpecialCount) || 0))
  const ultCount = Math.max(0, Math.floor(Number(state.ultimateCount) || 0))
  const { chaosEchoCount } = solveKafkaLoop({ exCount, cinemaLevel: cinema })
  // 平A轮数 = 平A秒数 ÷ 一轮平A时长（buildCharConfig 用 basicComboCycleSeconds 预先算好，单一来源）
  const basicSeconds = Math.max(0, Number(state.basicAttackTime) || 0)
  const cycle = Math.max(0, Number(cfg.kafkaBasicCycleSeconds ?? 0))
  const basicRounds = cycle > 0 ? Math.max(0, Math.floor(basicSeconds / cycle)) : 0
  if (basicRounds > 0) {
    events.push({
      eventId: 'kafka_polar_basic',
      eventName: '卡芙卡·极性紊乱（普攻第四段）',
      eventType: 'polar_disorder',
      element: 'dominant',
      // 载体 moveId：极性紊乱「跟随招式事件」计数（用户 2026-11-29）——失衡轴模式按载体轴内占比
      // 结算失衡易伤，所以必须能查到载体的执行行；只写名字的话取值链拿不到轴内单位。
      carrierMoveId: '1651004',
      carrierMoveName: '普通攻击：折磨 第四段最后一击',
      count: basicRounds,
      polarDisorderRatio: KAFKA_POLAR_BASIC_RATIO,
      polarDisorderApPct: KAFKA_POLAR_AP_PCT_BASIC,
      formula: '原紊乱 × 1% + 230% 异常精通（Lv12）',
      fields: ['basicAttackTime', 'basicBenchmarkMoveId'],
      note: '命中属性异常敌人触发（每轮平A一次，不清除异常状态）',
    })
  }
  if (chaosEchoCount > 0) {
    events.push({
      eventId: 'kafka_polar_echo',
      eventName: '卡芙卡·极性紊乱（失序回响）',
      eventType: 'polar_disorder',
      element: 'dominant',
      carrierMoveId: '1651005',
      carrierMoveName: '普通攻击：失序回响 最后一击',
      count: chaosEchoCount,
      polarDisorderRatio: KAFKA_POLAR_COMMON_RATIO,
      polarDisorderApPct: KAFKA_POLAR_AP_PCT_COMMON,
      formula: '原紊乱 × 25% + 28% 异常精通（Lv12）',
      fields: ['exSpecialCount', 'improvisation'],
      note: '次数 = 即兴宣奏 90 点换发的失序回响次数（不清除异常状态）',
    })
  }
  if (ultCount > 0) {
    events.push({
      eventId: 'kafka_polar_ult',
      eventName: '卡芙卡·极性紊乱（终结技）',
      eventType: 'polar_disorder',
      element: 'dominant',
      carrierMoveId: '1651013',
      carrierMoveName: '终结技：致昨日的挽歌 最后一击',
      count: ultCount,
      polarDisorderRatio: KAFKA_POLAR_COMMON_RATIO,
      polarDisorderApPct: KAFKA_POLAR_AP_PCT_COMMON,
      formula: '原紊乱 × 25% + 28% 异常精通（Lv12）',
      fields: ['ultimateCount'],
      note: '次数 = 本局终结技次数（不清除异常状态）',
    })
  }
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
  transformSkillExecutions: transformKafkaExecutions,
  buildAnomalyEvents: buildKafkaAnomalyEvents,
  extraAnomalyRows: buildKafkaExtraAnomalyRows,
  /**
   * 额外能力：感电 +3s —— 走**丽娜同款模块能力**（`getTeamAnomalyDurationBonus` 派发，CC-35c），
   * 不用面板字段：DoT 跳数读的是这条通道（`damagePoolAnomaly.ts` → `standardDot`），
   * 写 panel 只会改紊乱 T、改不到 DoT 跳数（两条通道，实测验证过）。
   * ⚠ 时序未建模（原文是长按普攻后才转 13s）⇒ 当前真程生效（debt: 感电延长全程覆盖）。
   */
  teamAnomalyDurationBonus: ({ element }) => (element === 'electric' ? KAFKA_SHOCK_EXTENSION_SECONDS : 0),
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
    {
      field: 'kafkaAriaSharePercent',
      label: '咏叹（积蓄形态）占比 %',
      hint: '默认 0 = 全部打宣叙',
      title: '强特两形态分配：宣叙 1651008 = 838.1% 伤害 / 90.66 积蓄（出伤，且**每次触发一次掣电**）；咏叹 1651009 = 476.8% 伤害 / 179.2 积蓄（积蓄形态，不触发掣电）。**能量是定的**：总强特次数由闪能决定，本滑块只把同一笔次数在两形态间分配，不改次数/时长/能量账。⚠ 咏叹**只在「积蓄是瓶颈」时有价值**：紊乱需要多个异常互相覆盖，单个异常堆满并不触发紊乱；所以它的收益来自①配装低、整场积蓄填不满 180s ⇒ 多积蓄换感电时长与紊乱次数 ②队友积蓄高、紊乱次数成瓶颈时补一脚。卡芙卡自己积蓄已溢出时，这个招式纯亏伤害 ⇒ 缺省 0 = 全宣叙。',
    },
  ],
}

declare module '@/types/resource/config' {
  interface CharacterOperationConfig {
    /** 卡芙卡（1651）影画档位（buildCharConfig 写，buildExecutions 读） */
    kafkaCinemaLevel?: number
    /** 影画6：本局强特耗能减半的退还能量总额（patchExecutions 写，bonusEnergy 读） */
    kafkaExEnergyRefund?: number
    /** 影画1（3.4.5）：本局终结技次数 ×10 的固定回能 */
    kafkaC1UltEnergyGift?: number
    /** 一轮平A时长（秒）：极性紊乱「平A第四段」的次数换算用 */
    kafkaBasicCycleSeconds?: number
    /** 咏叹（积蓄形态）在全部强特中的占比 %（滑块，0~100，缺省 0 = 全宣叙） */
    kafkaAriaSharePercent?: number
    /** 本轮宣叙次数（splitKafkaExForms 写，extraAnomalyRows 读） */
    kafkaSincereCount?: number
  }
}

// ---------------------------------------------------------------------------
// 掣电（2026-11-16 第三刀）：触发次数由局内输入（敌人处于异常时发动攻击的次数，
// 默认空 = 0，等用户实测后填；每名敌人 10s 内最多 1 次 ⇒ 上限交给输入上限 99）。
// 伤害 = 3% × 原本[紊乱]效果（池紊乱均伤）+ 460% 异常精通，全部按**紊乱结算区**结算
// （吃紊乱增伤 / 紊乱暴击 / 紊乱失衡易伤 / 防御 / 抗性），不折进任何倍率。
// ---------------------------------------------------------------------------
/**
 * @fact agent:1651/掣电 口径: 仅造成紊乱伤害，不是紊乱事件：不进 disorderCount、不发紊乱喧响、不推进薇薇安或星见雅的异常计数与豆子 | 据 用户@2026-11-24 + 全库161场机检（986条 ChainLightning 中926条喧响有余量、奖励0条；B11同刻真紊乱才拿85）·复核@2026-12-02 | 验 src/mechanics/__tests__/kafka.test.ts::卡芙卡极性紊乱与掣电事件边界 | 锚 src/mechanics/agents/kafka.ts#buildKafkaExtraAnomalyRows | 信 确认
 * ⟳复核: 若带 ChainLightning 的命中在喧响有余量时取得紊乱奖励，或被证明会推进薇薇安/星见雅资源 ⇒ 重跑机检并拆开伤害与事件账 | 到期 2027-05-31
 */
export const KAFKA_THUNDER_AP_PCT = 460
export const KAFKA_THUNDER_DISORDER_SHARE = 0.03
/** 影画1：掣电造成的伤害无视目标 15% 全属性抗性（3.5.1；只作用于掣电行） */
export const KAFKA_C1_THUNDER_RES_IGNORE = 15
/** 影画4：**全队**连携技重击命中「属性异常 + 失衡」的敌人 ⇒ 一次掣电 = 原本紊乱效果的 60%，同一失衡一次（3.4.5：卡芙卡→全队角色、50%→60%） */
export const KAFKA_C4_THUNDER_DISORDER_RATIO = 0.6
/**
 * 2026-11-17 用户口径三条（都是「近似项转确认」或「近似换实测」）：
 *
 * @fact agent:1651 口径: 影画2 狩猎序曲 +35 异常精通/+25% 伤害按**满覆盖**；3.4.5 已删除影画6 攻击 +200，不再入面板 | 据 用户@2026-11-17·复核@2026-12-02 | 验 src/mechanics/__tests__/kafka.test.ts | 锚 src/mechanics/agents/kafka.ts#applyKafkaPanel | 信 确认
 * ⟳复核: 3.4.4 buff 日志可用后，用实测覆盖率替换满覆盖 | 到期 2027-05-31
 * @fact agent:1651 口径: 影画6 无视防御每发固定 30%（3.5.1；3.4.5 为 12%），不按旧「6 连 E」阶梯逐发拆行；同值桶合并为一行 | 据 gachabase@2026-12-05 3.5.1+21067791 原文 | 验 src/mechanics/__tests__/kafkaBase351.test.ts | 锚 src/mechanics/agents/kafka.ts#kafkaC6DefIgnoreForCast | 信 确认
 * ⟳复核: 若实战循环不是 6 连 E（3 连 / 混打）⇒ 重核阶梯分组 | 到期 2027-05-31
 * @fact agent:1651 口径: 影画4 的「原本紊乱效果」基底默认取卡芙卡自身感电（电属性 + 本槽施加），取不到才回落池均伤；次数 = 失衡次数 | 据 用户@2026-11-17 | 验 src/mechanics/__tests__/kafka.test.ts | 锚 src/mechanics/agents/kafka.ts#ownShockDisorderDamage | 信 确认
 * ⟳复核: 官方若改「原本紊乱效果」的取基口径 ⇒ 重核 | 到期 2027-05-31
 */
/** 影画6：3.5.1+21067791 固定 30% 防御无视（3.4.5 为 12%） */
export const KAFKA_C6_DEF_IGNORE_PER = 30
/** 影画6：宣叙的异常积蓄效率额外 +45%（3.5.1；3.4.5 为 40%） */
export const KAFKA_C6_SINCERE_BUILDUP_BONUS = 45
/**
 * 影画6 的「6 连 E」阶梯：一轮 6 发依次吃到 0/15/30/45/60/60。
 *
 * 用户 2026-11-17 口径：「无视防御要给 6 命单独写逻辑，6 命为了最大化吃这个，会打很多 6 连 e，
 * 不像低命的每个 e 都一样收益」——即**不能**给每发都盖同一个平均值（那是把首发的 0 也算成中段收益）。
 * 逐发阶梯由本函数给出，patchExecutions 按阶梯值拆行、extraAnomalyRows 用其加权均值。
 */
export function kafkaC6DefIgnoreForCast(_castIndex: number): number {
  // 3.5.1：不随发数叠层，每发同值 30%（参数保留以维持调用面）
  return KAFKA_C6_DEF_IGNORE_PER
}

/** 该发数下影画6 防御无视的**加权均值**（3.5.1 各发同值 ⇒ 恒等于 30%） */
export function kafkaC6DefIgnoreAvg(castCount: number): number {
  const n = Math.max(0, Math.floor(castCount))
  if (n <= 0) return 0
  let sum = 0
  for (let i = 0; i < n; i++) sum += kafkaC6DefIgnoreForCast(i)
  return sum / n
}

/** 阶梯 → 桶（同阶梯值的发数合并成一行，升序）；用于把宣叙行拆成 ≤5 行 */
export function kafkaC6CastBuckets(castCount: number): { defIgnore: number; count: number }[] {
  const n = Math.max(0, Math.floor(castCount))
  const byLevel = new Map<number, number>()
  for (let i = 0; i < n; i++) {
    const v = kafkaC6DefIgnoreForCast(i)
    byLevel.set(v, (byLevel.get(v) ?? 0) + 1)
  }
  return [...byLevel.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([defIgnore, count]) => ({ defIgnore, count }))
}
/** 影画6：终结技后 6 次强特耗能减半 ⇒ 每发退还 10 点（20 × 50%），每次终结技最多 6 发 */
export const KAFKA_C6_EX_ENERGY_REFUND_PER = 10

/**
 * 强特两形态（2026-11-17 用户口径「他的强特有两种，一种是直接出伤，一种是造成大量积蓄」；
 * **能量是定的**——总强特次数由闪能决定，滑块只把**同一笔次数**在两种形态间分配，不改次数、不改时长账）：
 *  · 宣叙 1651008：838.1% 伤害 / 90.66 积蓄 —— 出伤形态；**掣电 EX 支只由它触发**；
 *  · 咏叹 1651009：476.8% 伤害 / 179.2 积蓄 —— 积蓄形态（伤害换积蓄）。
 * 实测（3.4.3，只用来定结构不定数值）：掣电每宣叙 1 次，1.0 次/cast；咏叹对齐到的掣电 = 0~1/场。
 */
export const KAFKA_EX_SINCERE_MOVE_ID = '1651008'
export const KAFKA_EX_ARIA_MOVE_ID = '1651009'
/**
 * @fact agent:1651 口径: 咏叹（积蓄形态）只在「积蓄是瓶颈」时有价值——紊乱需多个异常互相覆盖（单个异常堆满不触发紊乱），收益来自①配装低/整场积蓄填不满 180s 时补感电时长与紊乱次数 ②队友积蓄高、紊乱次数成瓶颈时补一脚；自身积蓄已溢出时纯亏伤害 ⇒ 滑块缺省 0 | 据 用户@2026-11-17 | 验 src/mechanics/__tests__/kafka.test.ts | 锚 src/mechanics/agents/kafka.ts#KAFKA_ARIA_BY_SINCERE | 信 确认
 * ⟳复核: 官方若改感电积蓄/紊乱触发口径，或出现「低配场积蓄填不满」的实测反例 ⇒ 重核咏叹的适用条件 | 到期 2027-05-31
 *
 * 宣叙 → 咏叹 的配对（1651019/1651020 是同族的末轮变体，不能跨族配对）
 */
const KAFKA_ARIA_BY_SINCERE: Record<string, string> = {
  [KAFKA_EX_SINCERE_MOVE_ID]: KAFKA_EX_ARIA_MOVE_ID,
  '1651019': '1651020',
}

declare module '@/types/resource/agentResources' {
  interface CharacterResourceResult {
    /** 掣电触发次数（buildResourceResult 从 cfg 读入；extraAnomalyRows 用） */
    kafkaThunderCount?: number
    /** 宣叙次数（= 掣电 EX 支次数；buildResourceResult 从 cfg 读入） */
    kafkaSincereCount?: number
  }
}

/**
 * 影画6「终结技后 6 次强特耗能减半」：按**回能**入账（用户 2026-11-16 口径
 * 「模拟计算可以认为大招给了回能」）——每发退还 10 点、每次终结技最多 6 发。
 * 次数 = min(6 × 终结技次数, 强特次数)，由 patchExecutions（拿得到 state）算好写 cfg，bonusEnergy 只读。
 */
export function kafkaBonusEnergy({ cfg }: { cfg: CharacterOperationConfig }): BonusEnergyEntry[] {
  const rows: BonusEnergyEntry[] = []
  const refund = Math.max(0, Number(cfg.kafkaExEnergyRefund ?? 0))
  if (refund > 0) {
    rows.push({
      key: 'kafkaC6ExDiscount',
      label: '影画6·强特耗能减半',
      value: refund,
      detail: '终结技后 6 次强化特殊技能量消耗减半 ⇒ 按退还能量入账（10 点/发，每次终结技最多 6 发）',
    })
  }
  // 影画1（3.4.5 新增半句）：「卡芙卡发动[终结技]时，回复10点能量」——固定回能，次数 = 本局终结技次数
  const ultGift = Math.max(0, Number(cfg.kafkaC1UltEnergyGift ?? 0))
  if (ultGift > 0) {
    rows.push({
      key: 'kafkaC1UltEnergy',
      label: '影画1·终结技回能',
      value: ultGift,
      detail: '每次发动终结技固定回复 10 点能量（固定值，不进回能百分比/效率乘区）',
    })
  }
  return rows
}

export function buildKafkaResourceResult({ cfg }: AgentResourceResultInput): Partial<CharacterResourceResult> {
  return {
    kafkaThunderCount: Math.max(0, Math.floor(cfg.thunderTriggerCount ?? 0)),
    kafkaSincereCount: Math.max(0, Math.floor(cfg.kafkaSincereCount ?? 0)),
  }
}

export function buildKafkaExtraAnomalyRows({
  slot, panel, enemy, enemyDamageRes, stunCoverage, cinemaLevel, stunCount, anomalyPool, charResult, teamAgentId, agentName,
  isAxis, axisInUnits,
}: ExtraAnomalyRowsInput): ExtraAnomalyRowGroup[] {
  const count = Math.max(0, Math.floor(charResult?.kafkaThunderCount ?? 0))
  const exCount = Math.max(0, Math.floor(charResult?.kafkaSincereCount ?? 0))
  const cinema = Number(cinemaLevelOf(cinemaLevel))
  if (!panel || (count <= 0 && exCount <= 0) || !(panel.atk > 0)) return []

  const stunMultiplier = Number(enemy.stunVuln)
  const stunCov = Math.min(1, Math.max(0, stunCoverage))
  /**
   * 掣电的失衡易伤覆盖（用户 2026-11-29「**掣电也是跟随 e 的动作块**，原来事先决定了总的内容，
   * 接入失衡轴后轴内可以先决定一部分内容，剩下的自动计算模块再算 out 的」）。
   *
   * 三支载体各不相同，各算各的：
   *  · EX 支（每次**宣叙**触发 1 次）⇒ `axisInUnits(槽:1651008) / 宣叙整场施放次数`；
   *  · 敌攻支（敌人处于异常状态时攻击触发）⇒ 没有载体招式，保持池级覆盖率（诚实口径，不猜）；
   *  · 影画4 支（每次**失衡**一次）⇒ **恒为 1**（定义就是失衡内事件，行上原本就写 1）。
   *
   * ⚠ 分母必须用**宣叙的施放次数**（`exCount`），不是掣电次数：量纲错配会把占比压到 1/N
   * （耀变那边踩过：C6 翻倍时 0.143 → 0.071）。
   */
  const sincereInAxis = isAxis
    ? Math.max(0, Math.min(1, axisInUnits(`${slot}:${KAFKA_EX_SINCERE_MOVE_ID}`) / Math.max(1, exCount)))
    : stunCov
  const exStunCov = isAxis ? sincereInAxis : stunCov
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
      enemyDefReduction: cinema >= 6 ? kafkaC6DefIgnoreAvg(Math.max(exCount, count)) : 0,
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
  // EX 支专用单发：按宣叙的轴内占比加权（与敌攻支的 `perDamage` 同一算式，只是覆盖率不同）
  const exPerDamage = isAxis
    ? exStunCov * perTrigger(true) + (1 - exStunCov) * perTrigger(false)
    : perDamage
  if (!(perDamage > 0)) return []

  const rows: DamagePoolRow[] = []
  // 敌攻支：次数为 0 时不出行（只有 EX 支时不能凭空多一条 count=0 的行）
  if (count > 0) rows.push({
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
  })

  // 掣电 EX 支（2026-11-17 开建模）：每次**宣叙**触发 1 次（咏叹不触发）。次数 = patchExecutions 拆出的宣叙数，
  // 与敌攻支同一套单次伤害（460% 异常精通 + 3% 紊乱均伤，按失衡覆盖率加权）。
  if (exCount > 0) {
    rows.push({
      id: 'kafka-thunderclap-ex',
      slot,
      agentId: teamAgentId(slot),
      agentName: agentName(teamAgentId(slot), slot),
      type: '掣电',
      name: '掣电（强特·宣叙）',
      element: 'electric',
      source: '强化特殊技：暮夜猎曲·宣叙 命中（每次宣叙触发一次；咏叹不触发）',
      count: exCount,
      perDamage: exPerDamage,
      totalDamage: exPerDamage * exCount,
      stunWindowCoverage: exStunCov,
      note: '触发 ' + exCount + ' 次（= 宣叙次数）；单次 = 460% 异常精通 + 3% × 紊乱均伤（' + disorderAvg.toFixed(0) + '），按紊乱结算区'
        + (isAxis ? '；失衡易伤按载体 1651008 轴内占比 ' + exStunCov.toFixed(3) : ''),
      formula: '460% × 异常精通 + 3% × 紊乱均伤；次数 = 宣叙次数（强特总数 ×(1−咏叹占比)）',
    })
  }

  // 影画4（3.4.5：全队角色触发、60%）：连携技重击命中「属性异常 + 失衡」的敌人 ⇒ 一次掣电（原本紊乱效果的 60%），同一失衡一次。
  // 次数按失衡次数（每次失衡最多一次；命中时目标必处于属性异常——她的循环以感电/紊乱为底）。
  // 基底元素：用户 2026-11-17 口径「默认算卡芙卡自己的 13 秒感电比较合适」
  // ⇒ 优先取池里**电属性 + 本槽施加**的那条紊乱均值，取不到才回落池均伤。
  const ownShockDisorder = ownShockDisorderDamage(anomalyPool, slot)
  const c4Base = ownShockDisorder > 0 ? ownShockDisorder : disorderAvg
  const c4Count = cinema >= 4 ? Math.max(0, Math.floor(Number(stunCount ?? 0))) : 0
  if (c4Count > 0 && c4Base > 0) {
    const c4Per = c4Base * KAFKA_C4_THUNDER_DISORDER_RATIO
    rows.push({
      id: 'kafka-thunderclap-c4',
      slot,
      agentId: teamAgentId(slot),
      agentName: agentName(teamAgentId(slot), slot),
      type: '掣电',
      name: '掣电（影画4·连携重击）',
      element: 'electric',
      source: '影画4：全队角色连携技重击命中同时处于属性异常与失衡的敌人（每次失衡一次）',
      count: c4Count,
      perDamage: c4Per,
      totalDamage: c4Per * c4Count,
      stunWindowCoverage: 1,
      note: '次数 = 失衡次数（每次失衡最多 1 次）；单次 = 原本紊乱效果 × 60%（基数 = '
        + (ownShockDisorder > 0 ? '卡芙卡自身感电紊乱 ' : '池紊乱均伤 ')
        + c4Base.toFixed(0) + '）',
      formula: '紊乱均伤 × 60%；次数 = 失衡次数',
    })
  }
  return [{ order: EXTRA_ANOMALY_ROW_ORDER.kafkaThunder, rows }]
}
