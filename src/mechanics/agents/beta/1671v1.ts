/**
 * ⚠ beta 冻结副本（生成文件，勿手改——重跑 snapshot-agent.mjs 会整体覆盖）。
 * 冻结自 src/mechanics/agents/secilia.ts @ 6638b924（nanoka 3.5.0+20896750，2026-12-05T04:50:29.902Z）；
 * 角色 id 1671v1；由 scripts/snapshot-agent.mjs 生成，mechanics/index.ts 的 glob 自动注册。
 * 引擎共享件（chargeLock / moduleExecRow 等）不冻结——副本只锁角色自身逻辑。
 */
import type {
  AgentCharConfigInput,
  AgentMechanicModule,
  AgentNextRoundFeedbackInput,
  AgentPanelInput,
  AgentResourceInput,
  AgentResourceSectionsInput,
  AgentTeamConfigInput,
  AgentTeamPanelEffectInput,
  SourceCastWindow,
  SourceHitEventWindow,
  SourceHitWindow,
} from '../../types'
import type { CharacterResourceResult } from '@/types/resource/agentResources'
import type { SpecialResourceSection } from '@/types/resource'
import { moduleExecRow, RECOVERY_OFF } from '@/mechanics/moduleExecRow'
import { getRowValue } from '@/data/moveTableQueries'
import { outOfCombatStat } from '@/mechanics/initialStat'
import { panelOfSlot } from '@/core/sourcePanels'
import { applyStat } from '@/core/buff'
import { additionalAbilityActiveOf } from '@/core/additionalAbilityActive'
import { cooldownTriggerCap } from '@/mechanics/cooldown'
import { cinemaLevelOf } from '@/data/cinemaLevel'
import { effectiveCombatTime } from '@/core/effectiveTime'
import { mechanicSettingReader } from '@/utils/mechanicSettingCfg'

/**
 * 塞西莉亚 / Secilia（1671·风·支援，妄想天使）—— 3.5.0 首位新角色（2026-11-28 实装）。
 *
 * 数据源：nanoka 正式服 `3.5.0+20896750`（`data/raw/nanoka_missing/full/1671.json`），gachabase beta
 * （`data/raw/gachabase/1671.json`，构建 3.4.5+20713015）作倍率交叉验证。原文证据契约 = `data/recordings/1671.json`。
 *
 * ## 机制总览（原文出处逐条标注在对应函数）
 *
 * ① **核心被动·全队攻击**（`/passive/level/1671507/desc/0:0~1`）
 *    「全队角色的攻击力提升 **400** 点。塞西莉亚的暴击率超过 **50%** 时，每超过 1%，全队角色的攻击力额外提升 **24** 点。」
 *    ⇒ 固定 400 + floor(自身局外暴击率 − 50) × 24。落 `teamPanelEffects` 的 `atkFlat`。
 *    ⚠ 包含装备者本人：原文「全队角色」没有排除她（与丽娜潜能②同款字面口径）。
 *    ⚠ 暴击率取**源面板局外**（`panelOfSlot(sourcePanels, slot, 'outOfCombat')`）：「其暴击率」= 她自己的初始面板，
 *    不吃战斗中才到手的拐（与知更鸟读源面板同口径）。
 *
 * ② **强化特殊技01 的「全队增益」**（`/skill/special/description/1/desc:7~8`）
 *    「全队角色获得[全队增益]：暴击伤害提升 `{CAL:0.18+AvatarSkillLevel(1)*0.01,100,2}`%，塞西莉亚额外 +15%。
 *    持续 30 秒，重复触发刷新。」Lv.12 ⇒ 全队 **30%**、她本人再 +**15%**。
 *    EX2 原文（/skill/special/description/2/desc:5）同样「发动本招式时」获得并刷新这一全队增益。
 *    cast 资料 unavailable 时保留普通计算器满覆盖近似；实战重放按 EX1/EX2 最近发动时刻门控，不要求 hit。
 *
 * ③ **额外能力·失衡易伤 25%**（`/passive/level/1671507/desc/1:3`，EX1/EX2 命中后 40 秒；
 *    命中资料 unavailable 时才按满覆盖近似）
 *    与 **④ 能量兜底到 60**（`desc/1:1~2`，180 秒一次 ⇒ 整局 1 次，走 `initialEnergyGift`）。
 *
 * ⑤ **个人资源 / 前奏 / 副歌**（核心被动 `desc/0:2~6` + 强特 01/02 原文）
 *    获取：强特01 +2、[追加强化特殊技] 命中 +1、[协同普通攻击] 后台命中 +1、连携 +1、终结 +2。
 *    消耗：副歌状态内前台重击命中，消耗 1 点 ⇒ 一次 200% 附伤（1 秒内最多一次）。
 *    副歌时长：基础 5 秒 + 每点个人资源 2.5 秒。
 *
 * ⑥ **前奏状态 → 追加攻击机会**（强特 01 `desc:2~6`）：每次强特 01 得 **2 次**机会，
 *    主控极限闪避/支援突击/命中触发入场 [追加强化特殊技]，每次消耗 1 次。
 *    副歌期间队友攻击 ⇒ 入场 [协同普通攻击]（5 段），后台命中消耗 1 次机会并 +1 资源。
 *
 * ## 有意近似（每条都带前提 + 可观察失败；对应契约 assumptions）
 * 1. **个人资源持有上限 = 6（derived，不是 MaxNote 字段实测）**：原文未给上限。
 *    2026-11-30 Battle9/Battle10 的 resourceEvents 均出现 Note balance_after=6、下一增益转 BackUp_Note；
 *    首个 6 点 EX2 窗口分别约 20.139s/20.011s，与 5+6×2.5=20s 相符。MaxNote/BackUp_Note_Max 未观测。
 *    可观察失败 = 持有 6 点且未处副歌时仍继续增加 Note，或可信 MaxNote 字段给出其他值。
 * 2. **聚合计数的顺序状态机（approximate）**：按「强特/连携与前奏追加 → 各 EX2 窗口 → 终结簇」结算，
 *    每窗都清空未耗持有点并把暂存点转回持有池；没有逐事件时点，不把该顺序冒充实战时间轴。
 *    追加生产档保守采用命中 8s CD，另报闪避/突击 5s 单来源容量；混合来源间隔与trigger分解仍 unresolved。
 * 3. **[协同弹刀支援]（1671024）未建模**：nanoka 3.5.0 的 assist 分组**没有这招的 param 行**
 *    （gachabase 有倍率 921%/失衡 390% 但无积蓄与原文次数口径）。原文「满足剩余协同次数、冷却和动作条件后」
 *    不给出次数来源 ⇒ 属 SOP §0.5「引擎缺通道」。收益评估：一行直伤按 ≤3 次/局计 < 2% 全队伤害。
 *    升级路径 = nanoka 放出 param 行并给次数口径后补行。
 * 4. **格挡点（4 点 / 7.5 秒恢复 / 改风刃显影）未建模**：纯防御面，不进任何伤害/失衡通道。
 * 5. **影画 1~6 未建模**：3.5.0 nanoka `talent` 全为 `TestKey_PlaceHolder` 占位（gachabase `mindscapes` 也全空）
 *    ⇒ 没有原文就没有机制（SOP §0.5 禁止凭联想补）。契约里 6 条 `talent/*` 条目按 `out_of_scope` 处置并注明原因。
 *
 * ## 滑块（次数滑块 = 上限，用户口径 2026-10-19）
 * - `secilia.frontGlanceCoverage` 前奏窗户触发比例，默认 100%
 * - `secilia.coopCoverage` 副歌协同普攻覆盖，默认 100%
 */

const SECILIA_AGENT_ID = '1671v1'

/** 强特 01：付费强特（60 能量），给予全队增益与追加攻击机会 */
export const SECILIA_EX_MOVE_ID = '1671011'
/** 强特 02：个人资源满 / 队友打进失衡后换入时发动，进入副歌状态 */
export const SECILIA_EX2_MOVE_ID = '1671012'
/** 追加强化特殊技（前奏状态触发） */
export const SECILIA_FOLLOW_MOVE_ID = '1671014'
/** 协同普通攻击五段（子段不占前台时间，由主行携带合计倍率） */
export const SECILIA_COOP_MOVE_IDS = ['1671006', '1671007', '1671008', '1671009', '1671025'] as const

/** 核心被动 Lv.7：全队固定攻击 */
export const SECILIA_CORE_TEAM_ATK = 400
/** 核心被动 Lv.7：暴击率超过 50% 后每 1% 加的全队攻击 */
export const SECILIA_CORE_ATK_PER_CRIT_PCT = 24
/** 核心被动 Lv.7：暴击率阈值（百分比） */
export const SECILIA_CORE_CRIT_THRESHOLD = 50
/** 强特 01/02 发动时全队暴伤（Lv.12 = 0.18 + 12 × 0.01） */
export const SECILIA_TEAM_CRIT_DMG = 30
/** 强特 01/02 发动时自身额外暴伤（Lv.12 = 0.09 + 12 × 0.005） */
export const SECILIA_SELF_CRIT_DMG = 15
/** EX1/EX2 真实发动刷新的全队暴伤窗口（秒） */
export const SECILIA_EX1_CRIT_WINDOW_SECONDS = 30
/** EX1/EX2 真实命中刷新的失衡易伤窗口（秒） */
export const SECILIA_EX_STUN_WINDOW_SECONDS = 40
/** 额外能力：失衡易伤 +25% */
export const SECILIA_ADDITIONAL_STUN_VULN = 25
/** 额外能力：进场能量兜底到 60（180 秒一次 ⇒ 整局 1 次） */
export const SECILIA_FIELD_ENTRY_ENERGY = 60
/** 前奏状态：每次强特 01 获得 2 次追加攻击机会 */
export const SECILIA_FOLLOW_CHANCES_PER_EX = 2
/** 追加攻击：攻击命中触发后的间隔（exact，强特01原文） */
export const SECILIA_FOLLOW_HIT_CD = 8
/** 追加攻击：极限闪避/支援突击触发后的间隔（exact，强特01原文） */
export const SECILIA_FOLLOW_DODGE_ASSIST_CD = 5
/** 个人资源：强特01 +2 / 追加+协同 +1 / 连携 +1 / 终结 +2 */
export const SECILIA_RESOURCE_EX_GAIN = 2
export const SECILIA_RESOURCE_FOLLOW_GAIN = 1
export const SECILIA_RESOURCE_CHAIN_GAIN = 1
export const SECILIA_RESOURCE_ULT_GAIN = 2
/** 副歌状态：基础 5 秒 + 每点个人资源 2.5 秒 */
export const SECILIA_CHORUS_BASE_SECONDS = 5
export const SECILIA_CHORUS_PER_RESOURCE_SECONDS = 2.5
/** 个人资源持有上限 = 6（derived；不是 MaxNote 直接观测，见文件头证据 1） */
export const SECILIA_RESOURCE_MAX = 6
// @fact agent:1671/个人资源持有上限 近似: derived=6；Battle9/Battle10 的 Note balance_after 到6后下一增益转 BackUp_Note，首个6点EX2窗口约20s；MaxNote/BackUp_Note_Max未观测，>6硬上限未关闭 | 据 2026-11-30 Battle9/Battle10 resourceEvents@2026-12-03 | 验 src/mechanics/__tests__/secilia.test.ts#derived持有上限 | 锚 src/mechanics/agents/secilia.ts#computeSeciliaCycle | 信 高
// ⟳复核: 可信MaxNote字段或持有6仍继续增加的日志出现时重判 | 到期 2027-06-03
/** 协同普通攻击段数 */
export const SECILIA_COOP_SEGMENTS = 5
/** 个人资源消耗附伤：200% 攻击力额外风属性伤害 */
export const SECILIA_SPEND_BONUS_MULTIPLIER = 200
/** 个人资源消耗附伤 CD（秒） */
export const SECILIA_SPEND_BONUS_CD = 1

/**
 * 核心被动全队攻击加成（纯函数，单一事实源：applyPanel / teamPanelEffects / 测试共用）。
 * `critRate` = **局外暴击率百分比**（19.4 表示 19.4%）。
 */
export function seciliaTeamAtkBonus(critRate: number): number {
  const overflow = Math.max(0, Number(critRate) - SECILIA_CORE_CRIT_THRESHOLD)
  return SECILIA_CORE_TEAM_ATK + Math.floor(overflow + 1e-9) * SECILIA_CORE_ATK_PER_CRIT_PCT
}

/** 个人资源 / 副歌循环输入（次数全部来自收敛态） */
export interface SeciliaCycleInput {
  exCount: number
  ex2Count: number
  /** 资源满与失衡入口未去重时的上界；缺省表示输入本身就是上界 */
  ex2CountUpperBound?: number
  chainCount: number
  ultimateCount: number
  battleTime: number
  frontGlanceCoverage: number
  coopCoverage: number
}

export type SeciliaCoopMoveId = typeof SECILIA_COOP_MOVE_IDS[number]

/** 个人资源 / 副歌循环结果（资源卡与执行行同源）；逐源账是聚合模型读数，不冒充日志逐事件观测。 */
export interface SeciliaCycleResult {
  exCount: number
  ex2Count: number
  ex2CountUpperBound: number
  chainCount: number
  ultimateCount: number
  /** 机会获得 = 追加 + 协同 + 未用；生产追加档使用命中8s CD的保守容量 */
  chancePool: number
  followChances: number
  /** 闪避/突击单来源触发时的机会容量；不是混合来源上界 */
  followDodgeAssistChanceCap: number
  followHitOnlyCap: number
  followDodgeAssistOnlyCap: number
  coopSegments: number
  chanceUnused: number
  chanceLedger: {
    source: { EX01: { casts: number; chancesPerCast: number; gained: number } }
    followUp: number
    coop: number
    unused: number
    total: number
    conserved: boolean
  }
  coopSegmentsByMoveId: Record<SeciliaCoopMoveId, number>
  noteGainBySource: {
    EX01: number
    chain: number
    ultimate: number
    followUp: number
    coop: number
  }
  noteSourceGainTotal: number
  cooldownSemantics: 'unresolved'
  followCooldownComparison: {
    productionPolicy: 'hit-8s-conservative'
    /** 仅比较两类来源都可及时触发时的容量，不是实际混合来源轨迹或通用上界 */
    scenario: 'hit-and-dodge-assist-classes-both-available'
    sharedCD: { assumedCooldownSeconds: number; chanceCap: number }
    independentCD: { hitCooldownSeconds: number; dodgeAssistCooldownSeconds: number; chanceCap: number }
    generalMixedSourceCap: null
  }
  resourceGain: number
  resourceSpend: number
  resourceCleared: number
  resourceHeldEnd: number
  resourceStagedEnd: number
  secretChorusEntries: number
  secretChorusSeconds: number
  spendBonusCount: number
}

/**
 * 个人资源循环（approximate 顺序状态机，不伪造逐事件时点）。
 * 顺序 = 强特/连携与前奏追加 → 各EX2窗口 → 首个终结开窗、其余终结在该窗内暂存。
 * 每窗只耗进入时持有点；窗内获得进暂存，结束时清空未耗持有并回补暂存。
 * 守恒：获取 = 附伤消耗 + 窗口清空 + 期末持有 + 期末暂存。
 */
// @fact 1671/聚合计数顺序状态机 口径: 强特连携与前奏追加→EX2序列→终结簇是approximate顺序；逐窗清持有回补暂存且获取=消耗+清空+期末双池 | 据 核心被动双池原文+输入无逐事件时点@2026-12-03 | 验 src/mechanics/__tests__/secilia.test.ts#顺序账 | 锚 src/mechanics/agents/secilia.ts#computeSeciliaCycle | 信 中
// ⟳复核: 引擎提供EX2/终结/获取事件时点后改同源事件序 | 到期 2027-06-03
// @fact 1671/追加冷却生产档 口径: 原文命中8s、闪避或突击5s；无trigger分解时执行采用8s保守档，5s只报单来源容量，不声称混合来源上界 | 据 强特01原文+聚合输入缺来源分解@2026-12-03 | 验 src/mechanics/__tests__/secilia.test.ts#短时多次EX1 | 锚 src/mechanics/agents/secilia.ts#computeSeciliaCycle | 信 高
// ⟳复核: trigger来源分解或共享间隔语义落地后重判生产档 | 到期 2027-06-03
export function computeSeciliaCycle(input: SeciliaCycleInput): SeciliaCycleResult {
  const exCount = floor0(input.exCount)
  const ex2Count = floor0(input.ex2Count)
  const ex2CountUpperBound = Math.max(ex2Count, floor0(input.ex2CountUpperBound ?? ex2Count))
  const chainCount = floor0(input.chainCount)
  const ultimateCount = floor0(input.ultimateCount)
  const battleTime = Math.max(0, Number(input.battleTime) || 0)
  const frontCov = rate01(input.frontGlanceCoverage)
  const coopCov = rate01(input.coopCoverage)

  const chancePool = exCount * SECILIA_FOLLOW_CHANCES_PER_EX
  const followHitOnlyCap = cooldownTriggerCap(battleTime, SECILIA_FOLLOW_HIT_CD)
  const followDodgeAssistOnlyCap = cooldownTriggerCap(battleTime, SECILIA_FOLLOW_DODGE_ASSIST_CD)
  const rawFollowDemand = floor0(chancePool * frontCov)
  // unresolved：输入没有trigger来源分解，也不知两类CD是否共享；5s容量不得解释成混合来源上界。
  const followDemand = Math.min(rawFollowDemand, followHitOnlyCap)
  const followDodgeAssistChanceCap = Math.min(rawFollowDemand, followDodgeAssistOnlyCap, chancePool)

  // 两个窗口谁先吃机会没有原文判据：保留比例分配近似；未分配/未兑现部分显式留在池中。
  const estimatedEntries = ex2Count + Math.min(1, ultimateCount)
  const estimatedHeld = Math.min(SECILIA_RESOURCE_MAX,
    exCount * SECILIA_RESOURCE_EX_GAIN + chainCount * SECILIA_RESOURCE_CHAIN_GAIN
    + ultimateCount * SECILIA_RESOURCE_ULT_GAIN)
  const estimatedChorusSeconds = Math.min(battleTime, estimatedEntries
    * (SECILIA_CHORUS_BASE_SECONDS + SECILIA_CHORUS_PER_RESOURCE_SECONDS * estimatedHeld))
  const coopDemandSegments = floor0(estimatedChorusSeconds * coopCov)
  const demandTotal = followDemand + coopDemandSegments
  let followGranted = Math.min(followDemand, chancePool)
  let coopBudget = Math.min(coopDemandSegments, chancePool - followGranted)
  if (demandTotal > chancePool && demandTotal > 0) {
    followGranted = Math.min(followDemand, floor0(chancePool * followDemand / demandTotal))
    coopBudget = Math.min(coopDemandSegments, chancePool - followGranted,
      floor0(chancePool * coopDemandSegments / demandTotal))
  }

  let held = 0
  let staged = 0
  let resourceCleared = 0
  let spendBonusCount = 0
  let coopSegments = 0
  let secretChorusEntries = 0
  let secretChorusSeconds = 0
  let remainingBattleTime = battleTime
  let remainingChances = chancePool - followGranted

  const gainOutsideChorus = (amount: number) => {
    const toHeld = Math.min(amount, Math.max(0, SECILIA_RESOURCE_MAX - held))
    held += toHeld
    staged += amount - toHeld
  }
  const runChorusWindow = () => {
    if (remainingBattleTime <= 0) return
    const heldOnEntry = held
    const duration = SECILIA_CHORUS_BASE_SECONDS + SECILIA_CHORUS_PER_RESOURCE_SECONDS * heldOnEntry
    const windowSeconds = Math.min(duration, remainingBattleTime)
    remainingBattleTime -= windowSeconds
    secretChorusEntries += 1
    secretChorusSeconds += windowSeconds

    const windowCoopDemand = floor0(windowSeconds * coopCov)
    const coop = Math.min(windowCoopDemand, coopBudget, remainingChances)
    coopBudget -= coop
    remainingChances -= coop
    coopSegments += coop
    staged += coop * SECILIA_RESOURCE_FOLLOW_GAIN

    const spend = Math.min(heldOnEntry, floor0(windowSeconds / SECILIA_SPEND_BONUS_CD))
    held -= spend
    spendBonusCount += spend
    resourceCleared += held
    held = 0
    // exact（原文）：副歌结束清空持有，再获得暂存；超过持有上限的部分仍留暂存池。
    const restored = Math.min(SECILIA_RESOURCE_MAX, staged)
    held = restored
    staged -= restored
  }

  gainOutsideChorus(exCount * SECILIA_RESOURCE_EX_GAIN
    + chainCount * SECILIA_RESOURCE_CHAIN_GAIN
    + followGranted * SECILIA_RESOURCE_FOLLOW_GAIN)
  for (let k = 0; k < ex2Count; k++) runChorusWindow()

  // approximate 顺序：EX2不得提前吃掉终结资源。首个终结在EX2序列后开窗，其余终结在该窗内暂存。
  if (ultimateCount > 0) {
    gainOutsideChorus(SECILIA_RESOURCE_ULT_GAIN)
    if (remainingBattleTime > 0) {
      staged += (ultimateCount - 1) * SECILIA_RESOURCE_ULT_GAIN
      runChorusWindow()
    } else {
      gainOutsideChorus((ultimateCount - 1) * SECILIA_RESOURCE_ULT_GAIN)
    }
  }

  const noteGainBySource = {
    EX01: exCount * SECILIA_RESOURCE_EX_GAIN,
    chain: chainCount * SECILIA_RESOURCE_CHAIN_GAIN,
    ultimate: ultimateCount * SECILIA_RESOURCE_ULT_GAIN,
    followUp: followGranted * SECILIA_RESOURCE_FOLLOW_GAIN,
    coop: coopSegments * SECILIA_RESOURCE_FOLLOW_GAIN,
  }
  const noteSourceGainTotal = noteGainBySource.EX01 + noteGainBySource.chain
    + noteGainBySource.ultimate + noteGainBySource.followUp + noteGainBySource.coop
  const resourceGain = noteSourceGainTotal
  const fullCoopSets = Math.floor(coopSegments / SECILIA_COOP_SEGMENTS)
  const coopRemainder = Math.floor(coopSegments) % SECILIA_COOP_SEGMENTS
  const coopSegmentsByMoveId = Object.fromEntries(SECILIA_COOP_MOVE_IDS.map((moveId, index) => [
    moveId, fullCoopSets + (index < coopRemainder ? 1 : 0),
  ])) as Record<SeciliaCoopMoveId, number>
  return {
    exCount,
    ex2Count,
    ex2CountUpperBound,
    chainCount,
    ultimateCount,
    chancePool,
    followChances: followGranted,
    followDodgeAssistChanceCap,
    followHitOnlyCap,
    followDodgeAssistOnlyCap,
    coopSegments,
    chanceUnused: remainingChances,
    chanceLedger: {
      source: { EX01: { casts: exCount, chancesPerCast: SECILIA_FOLLOW_CHANCES_PER_EX, gained: chancePool } },
      followUp: followGranted,
      coop: coopSegments,
      unused: remainingChances,
      total: chancePool,
      conserved: followGranted + coopSegments + remainingChances === chancePool,
    },
    coopSegmentsByMoveId,
    noteGainBySource,
    noteSourceGainTotal,
    cooldownSemantics: 'unresolved',
    followCooldownComparison: {
      productionPolicy: 'hit-8s-conservative',
      scenario: 'hit-and-dodge-assist-classes-both-available',
      // sharedCD只明确“所有触发都受8s命中计时器约束”的保守场景；真实共享语义仍unresolved。
      sharedCD: { assumedCooldownSeconds: SECILIA_FOLLOW_HIT_CD, chanceCap: followDemand },
      // independentCD只明确命中类与闪避/突击类各自独立且均有可触发事件时的合计容量。
      independentCD: {
        hitCooldownSeconds: SECILIA_FOLLOW_HIT_CD,
        dodgeAssistCooldownSeconds: SECILIA_FOLLOW_DODGE_ASSIST_CD,
        chanceCap: Math.min(rawFollowDemand, chancePool, followHitOnlyCap + followDodgeAssistOnlyCap),
      },
      generalMixedSourceCap: null,
    },
    resourceGain,
    resourceSpend: spendBonusCount,
    resourceCleared,
    resourceHeldEnd: held,
    resourceStagedEnd: staged,
    secretChorusEntries,
    secretChorusSeconds,
    spendBonusCount,
  }
}

function floor0(value: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0
}

function rate01(value: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1
}

/** 机制滑块统一 reader：默认值只取本模块 settings 声明。 */
const settingOf = mechanicSettingReader(() => seciliaMechanic.settings)

/** buildCharConfig：预存表值与循环常量（模块私有 cfg 字段见文件底部 declare module） */
function buildSeciliaCharConfig({ cfg, skills, cinemaLevel }: AgentCharConfigInput): void {
  cfg.seciliaCinemaLevel = cinemaLevelOf(cinemaLevel)
  const all = skills.categories.flatMap(c => c.moves)
  cfg.seciliaFollowDamage = getRowValue(all.find(m => m.id === SECILIA_FOLLOW_MOVE_ID), 'damage')
  cfg.seciliaEx2ActionTime = all.find(m => m.id === SECILIA_EX2_MOVE_ID)?.actionTime ?? 0
}

/**
 * 面板钩子：本模块**不写自身面板**（① 是队伍项，走 teamPanelEffects）。
 *
 * 影画 1~6 在 3.5.0 nanoka/gachabase 里都是 `TestKey_PlaceHolder` 占位 ⇒ 没有原文就没有机制，
 * 这里刻意留空并在契约里按 out_of_scope 记录；等正式文本落地再补（SOP §0.5 第 5 步）。
 */
function applySeciliaPanel(_input: AgentPanelInput): void {
  void _input
}

/**
 * 队伍级面板效果（规则 6：跨槽加成只能走本钩子，禁止往编排层加 agentId 分支）。
 * 目标 = **全队每个槽**（含塞西莉亚自己）。
 */
function seciliaExWindowActive(
  windows: readonly (SourceHitEventWindow | SourceCastWindow)[] | undefined,
  sourceSlot: number,
  moveIds: readonly string[],
  durationSeconds: number,
  timeField: 'lastHitAt' | 'lastCastAt',
): boolean {
  // 仅本类事件 unavailable 才保留旧满覆盖 approximate；已知 [] 自然得到 false。
  if (windows === undefined) return true
  return windows.some(event => {
    if (event.sourceSlot !== sourceSlot || !moveIds.includes(event.moveId)) return false
    const eventAt = timeField === 'lastHitAt'
      ? ('lastHitAt' in event ? event.lastHitAt : Number.NaN)
      : ('lastCastAt' in event ? event.lastCastAt : Number.NaN)
    if (!Number.isFinite(eventAt) || !Number.isFinite(event.currentCombatTime)) return false
    const elapsed = event.currentCombatTime - eventAt
    return elapsed >= 0 && elapsed <= durationSeconds
  })
}

function seciliaHitWindows(windows: readonly SourceHitWindow[] | undefined): readonly SourceHitEventWindow[] | undefined {
  if (windows === undefined || windows.some(event => event.kind === 'hit-unavailable')) return undefined
  return windows.filter((event): event is SourceHitEventWindow => 'lastHitAt' in event)
}

function seciliaCastWindows(windows: readonly SourceHitWindow[] | undefined): readonly SourceCastWindow[] | undefined {
  if (windows === undefined || windows.some(event => event.kind === 'cast-unavailable')) return undefined
  return windows.filter((event): event is SourceCastWindow => 'lastCastAt' in event)
}

// @fact 1671/EX发动与命中窗口面板门控 口径: EX1/EX2真实cast在发动时开启并刷新30s全队/自身暴伤，无需hit；EX1/EX2真实hit仍开启40s失衡易伤；单类unavailable仅保留该类满覆盖approximate，两类完整[]才关闭两类增益 | 据 raw1671:970/975发动本招式时原文@2026-12-04 | 验 src/composables/__tests__/seciliaSourceHitWindows.test.ts | 锚 src/mechanics/agents/secilia.ts#applySeciliaTeamPanelEffects | 信 确认
function applySeciliaTeamPanelEffects({
  agent, panel, sourcePanels, slot, targetSlot, report, sourceHitWindows,
}: AgentTeamPanelEffectInput): void {
  if (agent.id !== SECILIA_AGENT_ID) return
  // ① 核心被动：读**她自己**的源面板局外暴击率（不是目标槽的）
  const critRate = outOfCombatStat(panelOfSlot(sourcePanels, slot, 'outOfCombat'), 'critRate')
  const atk = seciliaTeamAtkBonus(critRate)
  applyStat(panel, 'atkFlat', atk, 'flat')
  report?.({ stat: 'atkFlat', value: atk, mode: 'flat' })
  const exCritActive = seciliaExWindowActive(
    seciliaCastWindows(sourceHitWindows),
    slot,
    [SECILIA_EX_MOVE_ID, SECILIA_EX2_MOVE_ID],
    SECILIA_EX1_CRIT_WINDOW_SECONDS,
    'lastCastAt',
  )
  const exStunActive = seciliaExWindowActive(
    seciliaHitWindows(sourceHitWindows),
    slot,
    [SECILIA_EX_MOVE_ID, SECILIA_EX2_MOVE_ID],
    SECILIA_EX_STUN_WINDOW_SECONDS,
    'lastHitAt',
  )
  // ② EX1/EX2 发动时开启并刷新 30 秒全队暴伤（她本人再 +15%），不要求命中。
  if (exCritActive) {
    const critDmg = SECILIA_TEAM_CRIT_DMG
    applyStat(panel, 'critDmg', critDmg, 'flat')
    report?.({ stat: 'critDmg', value: critDmg, mode: 'flat' })
  }
  // ③ EX1/EX2 命中后 40 秒失衡易伤；额外能力门控仍读目标槽面板，供给充分口径不改。
  if (additionalAbilityActiveOf(panel) && exStunActive) {
    applyStat(panel, 'stunDmgMultiplierBonus', SECILIA_ADDITIONAL_STUN_VULN, 'flat')
    report?.({ stat: 'stunDmgMultiplierBonus', value: SECILIA_ADDITIONAL_STUN_VULN, mode: 'flat' })
  }
  // ⚠ 自身额外暴伤只落在**她自己的槽**：`agent` 是来源角色（这里恒为塞西莉亚），
  //    目标槽靠 `targetSlot === slot`（槽位号 ≠ 下标，别用下标比较）。
  if (exCritActive && targetSlot === slot) {
    applyStat(panel, 'critDmg', SECILIA_SELF_CRIT_DMG, 'flat')
    report?.({ stat: 'critDmg', value: SECILIA_SELF_CRIT_DMG, mode: 'flat' })
  }
}

/**
 * ④ 额外能力·能量兜底：进入接战且为当前操作角色时能量不足 60 ⇒ 立即回到 60（180 秒一次）。
 * 整局 1 次 ⇒ `initialEnergyGift = max(其他来源后的当前值, 60)`；门控 = 额外能力标记。
 * `seciliaEntryEnergyApplied` 存本模块此前补的**差额**而非布尔值，其他能量来源先/后写都保持幂等。
 * ⚠ 原文主语是「**其**能量」= 她自己的能量，不是给队友送能。
 */
function applySeciliaTeamConfig({ phase, cfg, countStun, characters, threads }: AgentTeamConfigInput): void {
  if (phase === 'build') {
    // ④ 额外能力·能量兜底：其他来源后的当前能量不足 60 才补差额，不是固定再发 60。
    const previousTopUp = Math.max(0, Number(cfg.seciliaEntryEnergyApplied ?? 0))
    const withoutTopUp = Math.max(0, cfg.initialEnergyGift - previousTopUp)
    const topUp = additionalAbilityActiveOf(cfg.panel)
      ? Math.max(0, SECILIA_FIELD_ENTRY_ENERGY - withoutTopUp)
      : 0
    cfg.initialEnergyGift = withoutTopUp + topUp
    cfg.seciliaEntryEnergyApplied = topUp
    return
  }
  if (phase !== 'converge' || countStun === undefined) return
  // ⑤ 强特 02 的次数（原文两个入口，本函数把它们都落成次数）：
  //    ① 「[个人资源]达到上限时」⇒ 循环里资源攒满即可再放一次；
  //    ② 「队友打进失衡后下一次换入时」⇒ 每次失衡至多 1 次。
  //    静态来源只给资源满入口下界；追加/协同与事件时点未进本接口，不能冒充精确次数。
  //    ⚠ 用 countStun（计数投影版）而不是 stunCount（实数计划值）：G4「取整」打开时后者会把
  //    「半次失衡」写进次数通道（与莱卡恩 lycaonC2Energy 同一纪律，见 types.ts#countStun 注释）。
  // 次数来源 = `threads.postRoundInput`（上一轮收敛的全队强特/终结次数，与 characters **同序**）
  const post = threads?.postRoundInput ?? null
  const selfIndex = Math.max(0, characters.findIndex(ch => ch.slot === cfg.slot))
  const exCount = Math.max(0, Math.floor(Number(post?.exCounts[selfIndex] ?? 0)))
  const ultimateCount = Math.max(0, Math.floor(Number(post?.ultimateCounts[selfIndex] ?? 0)))
  // 连携次数没有跨轮快照通道 ⇒ 由失衡次数 × 每次失衡连携数推出（engine 写 cfg.chainCountPerStun）
  const perStun = Math.max(0, Math.floor(cfg.chainCountPerStun))
  const chainCount = Math.max(0, Math.floor(countStun)) * perStun
  const resourceTotal = exCount * SECILIA_RESOURCE_EX_GAIN
    + chainCount * SECILIA_RESOURCE_CHAIN_GAIN
    + ultimateCount * SECILIA_RESOURCE_ULT_GAIN
  const byResource = Math.floor(resourceTotal / SECILIA_RESOURCE_MAX)
  const byStun = Math.floor(Math.max(0, countStun))
  // @fact 1671/EX2入口去重 口径: 同次资源满+失衡只发动一次；无事件时点生产取max保守档，sum仅为完全不重叠上界，实际重叠unresolved | 据 EX2两个入口原文+聚合输入无事件时点@2026-12-03 | 验 src/mechanics/__tests__/secilia.test.ts#同次资源满 | 锚 src/mechanics/agents/secilia.ts#applySeciliaTeamConfig | 信 中
  // ⟳复核: EX2入口事件时点或重叠判据接入后重算 | 到期 2027-06-03
  // approximate 去重：同一次换入同时满足资源满与失衡只能发动一次EX2，生产取max作保守档；
  // sum保留为完全不重叠时的上界。没有事件时点，重叠次数保持unresolved，不能把sum当实测。
  cfg.seciliaEx2Count = Math.max(byResource, byStun)
  cfg.seciliaEx2CountUpperBound = byResource + byStun
}

/** patchExecutions 与 buildResourceResult 的唯一输入装配点，防止资源卡和执行行读不同入口上界。 */
function seciliaCycleInputOf({ cfg, state }: Pick<AgentResourceInput, 'cfg' | 'state'>): SeciliaCycleInput {
  return {
    exCount: state.exSpecialCount,
    ex2Count: Number(cfg.seciliaEx2Count ?? 0),
    ex2CountUpperBound: Number(cfg.seciliaEx2CountUpperBound ?? cfg.seciliaEx2Count ?? 0),
    chainCount: state.chainCountTotal,
    ultimateCount: state.ultimateCount,
    battleTime: effectiveCombatTime(state, cfg),
    frontGlanceCoverage: settingOf(cfg, 'secilia.frontGlanceCoverage'),
    coopCoverage: settingOf(cfg, 'secilia.coopCoverage'),
  }
}

/**
 * 执行行修正钩子：把循环算出的次数落成行（只读 cfg；写法与千夏/耀嘉音同款）。
 *
 * 放在 `patchExecutions` 而不是 `buildExecutions`：`state.chainCountTotal / ultimateCount` 在收敛态就绪，
 * 且此时通用行（连携/终结/强特）都已物化，追加行不会反过来影响时间预算。
 */
function patchSeciliaExecutions({ cfg, state, executions }: AgentResourceInput): void {
  const cycle = computeSeciliaCycle(seciliaCycleInputOf({ cfg, state }))
  // 强特02是真实前台招式：伤害/失衡/异常/喧响由 moveId 回填；动作时间在这里留账。
  const ex2Count = Math.max(0, Math.floor(cycle.ex2Count))
  const ex2ActionTime = Math.max(0, Number(cfg.seciliaEx2ActionTime ?? 0))
  if (ex2Count > 0) {
    executions.push(moduleExecRow({
      moveId: SECILIA_EX2_MOVE_ID,
      moveName: '强化特殊技02',
      category: 'special', element: 'wind',
      count: ex2Count,
      actionTime: ex2ActionTime,
      totalTime: ex2ActionTime * ex2Count,
    }))
  }
  // followChances 已是 computeSeciliaCycle 分配后的实际次数，不能第二次乘前奏覆盖率。
  if (cycle.followChances > 0 && Number(cfg.seciliaFollowDamage ?? 0) > 0) {
    executions.push(moduleExecRow({
      moveId: SECILIA_FOLLOW_MOVE_ID,
      moveName: '追加强化特殊技（前奏状态响应主控行动）',
      category: 'special', element: 'wind',
      count: Math.floor(cycle.followChances),
      ...RECOVERY_OFF,
      timeBucket: 'backstage',
      autoSplitByStun: true, // CC-391：主控全局命中触发，无单一父动作 ⇒ 按失衡时间占比吃易伤
      damageMultiplier: Number(cfg.seciliaFollowDamage ?? 0),
      damageMultiplierOverride: true,
      skillTableNote: '原文：前奏状态期间响应主控极限闪避/支援突击/命中，每次触发消耗 1 次追加攻击机会',
    }))
  }
  // 协同五段逐moveId读循环账：每段耗1次机会并得1资源，执行行不得另算一套余段分布。
  SECILIA_COOP_MOVE_IDS.forEach((moveId, index) => {
    const count = cycle.coopSegmentsByMoveId[moveId]
    if (count <= 0) return
    executions.push(moduleExecRow({
      moveId,
      moveName: `协同普通攻击·第${index + 1}段`,
      category: 'basic', element: 'wind',
      count,
      ...RECOVERY_OFF,
      timeBucket: 'backstage',
      autoSplitByStun: true, // CC-391：协同触发按全局均匀近似 ⇒ 按失衡时间占比吃易伤
      skillTableNote: '后台每段命中消耗 1 次追加机会并 +1 个人资源；五段真实 moveId 各自回填伤害/异常',
    }))
  })
  // 个人资源消耗附伤：副歌状态内前台重击命中，1 秒最多一次 ⇒ 200% 攻击力额外风属性伤害
  if (cycle.spendBonusCount > 0) {
    executions.push(moduleExecRow({
      moveId: '1671_spend_bonus',
      moveName: '个人资源消耗附伤（副歌·重击命中）',
      category: 'special',
      element: 'wind',
      count: cycle.spendBonusCount,
      ...RECOVERY_OFF,
      timeBucket: 'backstage',
      // 重击载体不固定，attachedEvents 无法登记单一父动作；按全局失衡窗口占比近似拆分（CC-391）。
      // @fact 1671/事件附伤易伤拆分 口径: 无倍率表行的事件（spend_bonus）按**全局失衡窗口占比**近似拆分（stunCoverage），不建逐重击载体时间线；用户裁决「占比拆分足够了，辅助本来就伤害低，挖具体重击占比不值得」 | 据 用户@2026-12-03 | 验 src/composables/__tests__/backstageAxisVulnCc391.test.ts | 锚 src/mechanics/agents/secilia.ts#patchSeciliaExecutions | 信 确认
      // ⟳复核: 若该附伤在队总伤中的占比显著上升（新辅助的附伤成为主要伤害来源），或引擎建立逐事件时间线通道，重核「近似拆分」是否仍够用 | 到期 2027-06-30
      autoSplitByStun: true,
      damageMultiplier: SECILIA_SPEND_BONUS_MULTIPLIER,
      damageMultiplierOverride: true,
      skillTableNote: '原文核心被动：消耗 1 点[个人资源] ⇒ 风属性伤害 + 200% 代理人攻击力额外风属性伤害，1 秒内最多触发一次',
    }))
  }
}

/** 资源结果（展示层读；与执行行同源调同一纯函数） */
function buildSeciliaResourceResult({ cfg, state }: Pick<AgentResourceInput, 'cfg' | 'state'>): Partial<CharacterResourceResult> {
  const cycle = computeSeciliaCycle(seciliaCycleInputOf({ cfg, state }))
  return { seciliaCycle: cycle }
}

/** 资源卡段（展示用） */
function buildSeciliaResourceSections({ result }: AgentResourceSectionsInput): SpecialResourceSection[] {
  const cycle = result.seciliaCycle
  if (!cycle) return []
  return [{
    id: 'secilia_resource',
    title: '个人资源循环',
    summary: `资源获取 ${cycle.resourceGain} / 消耗 ${cycle.resourceSpend} / 期末持有+暂存 ${cycle.resourceHeldEnd}+${cycle.resourceStagedEnd}`,
    rows: [
      { label: '机会（追加/协同/未用/获得）', value: `${cycle.followChances}/${cycle.coopSegments}/${cycle.chanceUnused}/${cycle.chancePool}` },
      { label: '个人资源获取', value: String(cycle.resourceGain) },
      { label: '消耗/清空（近似顺序账）', value: `${cycle.resourceSpend}/${cycle.resourceCleared}` },
      { label: '副歌状态总时长', value: `${cycle.secretChorusSeconds}s` },
      { label: '协同普攻段数', value: String(cycle.coopSegments) },
    ],
  }]
}

/** 轮末只回报通用 exCounts 没有的强特事件：强特02 + 耗点视同强特。 */
function seciliaNextRoundFeedback({ slot, teamResult }: AgentNextRoundFeedbackInput) {
  const own = teamResult.characters.find(ch => ch.slot === slot)
  const cycle = own?.seciliaCycle
  const extra = Math.max(0, Math.floor(Number(cycle?.ex2Count ?? 0)))
    + Math.max(0, Math.floor(Number(cycle?.spendBonusCount ?? 0)))
  return { seciliaExtraExHitCount: extra }
}

export const seciliaMechanic: AgentMechanicModule = {
  id: 'agent:1671v1',
  agentIds: [SECILIA_AGENT_ID],
  name: '塞西莉亚',
  /**
   * 副词条优化模板（CC-81）：**暴击率优先**——核心被动「暴击率超过 50% 后每 1% 给全队 +24 攻击」
   * 让暴击率在 50% 以上是**纯拐力词条**（不是自伤词条）：超过 50% 的每 1% 都直接换算成全队攻击。
   * 因此与默认 `_default_support`（atkPct/hpPct/defPct，保生存）不同，本条按「暴击率 → 攻击% → 暴伤」排。
   * ⚠ 50% 以下暴击率对队伍**零贡献**（只影响她自己的伤害，而她的伤害占比 < 3%）⇒ 排第一。
   */
  substatTemplate: { stats: ['critRate', 'atkPct', 'critDmg'] },
  description: '3.5.0（nanoka 3.5.0+20896750）：核心被动全队攻击 400 + 暴击率超 50% 每 1% 24 点；'
    + '强特 01 全队暴伤 30% / 自身再 +15%；额外能力失衡易伤 25% + 进场能量兜底 60；'
    + '个人资源 / 前奏状态追加攻击机会 / 副歌状态协同普攻与 200% 附伤。影画文本尚为占位 ⇒ 未建模。',
  applyPanel: applySeciliaPanel,
  teamPanelEffects: applySeciliaTeamPanelEffects,
  applyTeamConfig: applySeciliaTeamConfig,
  buildCharConfig: buildSeciliaCharConfig,
  patchExecutions: patchSeciliaExecutions,
  buildResourceResult: buildSeciliaResourceResult,
  nextRoundFeedback: seciliaNextRoundFeedback,
  resourceSections: buildSeciliaResourceSections,
  settings: [
    {
      id: 'secilia.frontGlanceCoverage',
      label: '塞西莉亚｜前奏状态追加机会覆盖率',
      default: 1,
      min: 0,
      max: 1,
      step: 0.05,
      description: '前奏状态期间主控行动触发[追加强化特殊技]的比例（每次触发消耗 1 次追加攻击机会）。默认 100%。',
    },
    {
      id: 'secilia.coopCoverage',
      label: '塞西莉亚｜副歌状态协同普攻覆盖率',
      default: 1,
      min: 0,
      max: 1,
      step: 0.05,
      description: '副歌状态期间队友攻击触发[协同普通攻击]的比例。默认 100%。',
    },
  ],
}

declare module '@/types/resource/config' {
  interface CharacterOperationConfig {
    /** 影画等级（buildCharConfig 写；3.5.0 影画文本尚为占位 ⇒ 暂不建模） */
    seciliaCinemaLevel?: number
    /** 追加强化特殊技表值 */
    seciliaFollowDamage?: number
    /** 强特02单次前台动作时间（秒，buildCharConfig 从倍率表预存） */
    seciliaEx2ActionTime?: number
    /** 强特02生产次数：资源满/失衡入口去重后的保守档 */
    seciliaEx2Count?: number
    /** 强特02次数上界：两个入口完全不重叠时；不是实际发动实测 */
    seciliaEx2CountUpperBound?: number
    /** 进场能量兜底是否已计（防重入） */
    seciliaEntryEnergyApplied?: number
  }
}

declare module '@/types/resource/agentResources' {
  interface CharacterResourceResult {
    /** 塞西莉亚个人资源 / 副歌循环读数 */
    seciliaCycle?: SeciliaCycleResult
  }
}