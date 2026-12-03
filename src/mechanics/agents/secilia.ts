import type {
  AgentCharConfigInput,
  AgentMechanicModule,
  AgentNextRoundFeedbackInput,
  AgentPanelInput,
  AgentResourceInput,
  AgentResourceSectionsInput,
  AgentTeamConfigInput,
  AgentTeamPanelEffectInput,
} from '../types'
import type { CharacterResourceResult } from '@/types/resource/agentResources'
import type { SpecialResourceSection } from '@/types/resource'
import { moduleExecRow, RECOVERY_OFF } from '@/mechanics/moduleExecRow'
import { getRowValue } from '@/data/moveTableQueries'
import { outOfCombatStat } from '@/mechanics/initialStat'
import { panelOfSlot } from '@/core/sourcePanels'
import { applyStat } from '@/core/buff'
import { additionalAbilityActiveOf } from '@/core/additionalAbilityActive'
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
 *    满覆盖近似：强特 01 是她唯一的付费强特（60 能量/次），30 秒窗口被持续刷新。
 *
 * ③ **额外能力·失衡易伤 25%**（`/passive/level/1671507/desc/1:3`，40 秒刷新 ⇒ 满覆盖）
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
 * 1. **个人资源上限 = 5**：原文未给上限（`rp_max`/`rp_recover` 皆 0，页面无该字段）。
 *    前提 = 「基础 5 秒 + 2.5 秒/点」以 5 点封顶（17.5 秒）符合设计节奏。
 *    可观察失败 = 实机副歌时长/协同段数明显高于模型（把协同段数对着实战日志数一遍即证伪）。
 * 2. **不建前奏/副歌状态机**：按「强特 02 进入副歌 ⇒ 覆盖率 ≈ 1」近似；轴模式下协同行次数应随窗口变化，
 *    但当前模型不区分窗口位置（整局总量口径）。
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

const SECILIA_AGENT_ID = '1671'

/** 强特 01：唯一的付费强特（60 能量），也是全队增益与追加攻击机会的唯一来源 */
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
/** 强特 01 全队暴伤（Lv.12 = 0.18 + 12 × 0.01） */
export const SECILIA_TEAM_CRIT_DMG = 30
/** 强特 01 自身额外暴伤（Lv.12 = 0.09 + 12 × 0.005） */
export const SECILIA_SELF_CRIT_DMG = 15
/** 额外能力：失衡易伤 +25% */
export const SECILIA_ADDITIONAL_STUN_VULN = 25
/** 额外能力：进场能量兜底到 60（180 秒一次 ⇒ 整局 1 次） */
export const SECILIA_FIELD_ENTRY_ENERGY = 60
/** 前奏状态：每次强特 01 获得 2 次追加攻击机会 */
export const SECILIA_FOLLOW_CHANCES_PER_EX = 2
/** 个人资源：强特01 +2 / 追加+协同 +1 / 连携 +1 / 终结 +2 */
export const SECILIA_RESOURCE_EX_GAIN = 2
export const SECILIA_RESOURCE_FOLLOW_GAIN = 1
export const SECILIA_RESOURCE_CHAIN_GAIN = 1
export const SECILIA_RESOURCE_ULT_GAIN = 2
/** 副歌状态：基础 5 秒 + 每点个人资源 2.5 秒 */
export const SECILIA_CHORUS_BASE_SECONDS = 5
export const SECILIA_CHORUS_PER_RESOURCE_SECONDS = 2.5
/** **个人资源上限 = 5**（原文未给，见文件头近似 1） */
export const SECILIA_RESOURCE_MAX = 5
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
  chainCount: number
  ultimateCount: number
  battleTime: number
  frontGlanceCoverage: number
  coopCoverage: number
}

/** 个人资源 / 副歌循环结果（资源卡与执行行同源） */
export interface SeciliaCycleResult {
  exCount: number
  ex2Count: number
  chainCount: number
  ultimateCount: number
  /** 追加机会总获得；followChances 为与协同分配后实际给前奏的次数 */
  chancePool: number
  followChances: number
  resourceGain: number
  resourceSpend: number
  secretChorusEntries: number
  secretChorusSeconds: number
  spendBonusCount: number
  coopSegments: number
}

/**
 * 个人资源循环（纯函数）。口径：**总量账**——攒够就花（不建持有状态机），
 * 消耗上限受两条物理约束：① 资源总量；② 副歌窗口内 1 秒最多一次的 CD。
 */
export function computeSeciliaCycle(input: SeciliaCycleInput): SeciliaCycleResult {
  const exCount = floor0(input.exCount)
  const ex2Count = floor0(input.ex2Count)
  const chainCount = floor0(input.chainCount)
  const ultimateCount = floor0(input.ultimateCount)
  const battleTime = Math.max(0, Number(input.battleTime) || 0)
  const frontCov = rate01(input.frontGlanceCoverage)
  const coopCov = rate01(input.coopCoverage)

  // ① 追加攻击机会池：每次强特 01 得 2 次（原文 `/skill/special/description/1/desc:2`）
  const chancePool = exCount * SECILIA_FOLLOW_CHANCES_PER_EX

  // ② 两个消费者（都是原文写死的，共用同一个机会池）：
  //    · 前奏状态 ⇒ 主控行动触发 [追加强化特殊技]，1 次机会/触发；
  //    · 副歌状态 ⇒ 队友攻击触发 [协同普通攻击]，**每段**消耗 1 次机会。
  //    原文没有给「两个窗口重叠时谁先吃」⇒ 用**按需求比例分配**近似（见文件头近似 7）。
  const chorusEntries = ex2Count > 0 ? ex2Count : Math.min(1, ultimateCount)
  const held0 = exCount * SECILIA_RESOURCE_EX_GAIN
    + chainCount * SECILIA_RESOURCE_CHAIN_GAIN
    + ultimateCount * SECILIA_RESOURCE_ULT_GAIN
  // 副歌窗口按**进入时持有资源**（≤ 上限）计；内容见 ③
  const chorusWindowSeconds = chorusEntries * (SECILIA_CHORUS_BASE_SECONDS
    + SECILIA_CHORUS_PER_RESOURCE_SECONDS * Math.min(SECILIA_RESOURCE_MAX, held0))
  const chorusWindow = Math.min(battleTime, chorusWindowSeconds)

  // 需求（件）：前奏按次数、协同按段数（1 段 = 1 次机会）
  const followDemand = Math.floor(chancePool * frontCov)
  const coopDemandSegments = Math.floor((chorusWindow / SECILIA_CHORUS_BASE_SECONDS)
    * coopCov * SECILIA_COOP_SEGMENTS)
  const demandTotal = followDemand + coopDemandSegments
  let followGranted = followDemand
  let coopSegments = coopDemandSegments
  if (demandTotal > chancePool) {
    // 机会不够 ⇒ 按需求比例分配（floor 后不会超池）
    followGranted = Math.floor(chancePool * (followDemand / demandTotal))
    coopSegments = Math.min(chancePool - followGranted, Math.floor(chancePool * (coopDemandSegments / demandTotal)))
  }

  // ③ 个人资源（持有池 / 暂存池，原文核心被动 desc/0:5~6）：
  //    获取 = 强特01 +2、前奏追加 +1、协同每段 +1、连携 +1、终结 +2。
  //    副歌期间新资源进暂存池 ⇒ 每窗可消耗的只有进入时持有的 ≤5 点（否则 1 秒/次 CD 会放大消耗）。
  let held = held0 + followGranted * SECILIA_RESOURCE_FOLLOW_GAIN
  const resourceGain = held + coopSegments * SECILIA_RESOURCE_FOLLOW_GAIN
  let spendBonusCount = 0
  let chorusSecondsTotal = chorusWindowSeconds
  for (let k = 0; k < chorusEntries; k++) {
    const heldOnEntry = Math.min(SECILIA_RESOURCE_MAX, held)
    const duration = SECILIA_CHORUS_BASE_SECONDS + SECILIA_CHORUS_PER_RESOURCE_SECONDS * heldOnEntry
    spendBonusCount += Math.min(Math.floor(duration / SECILIA_SPEND_BONUS_CD), heldOnEntry)
    held = Math.max(0, held - heldOnEntry)
  }

  return {
    exCount,
    ex2Count,
    chainCount,
    ultimateCount,
    chancePool,
    followChances: followGranted,
    resourceGain,
    resourceSpend: spendBonusCount,
    secretChorusEntries: chorusEntries,
    secretChorusSeconds: Math.min(battleTime, chorusSecondsTotal),
    spendBonusCount,
    coopSegments,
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
function applySeciliaTeamPanelEffects({
  agent, panel, sourcePanels, slot, targetSlot, report,
}: AgentTeamPanelEffectInput): void {
  if (agent.id !== SECILIA_AGENT_ID) return
  // ① 核心被动：读**她自己**的源面板局外暴击率（不是目标槽的）
  const critRate = outOfCombatStat(panelOfSlot(sourcePanels, slot, 'outOfCombat'), 'critRate')
  const atk = seciliaTeamAtkBonus(critRate)
  applyStat(panel, 'atkFlat', atk, 'flat')
  report?.({ stat: 'atkFlat', value: atk, mode: 'flat' })
  // ② 强特 01 全队暴伤（满覆盖；她本人再 +15%）
  const critDmg = SECILIA_TEAM_CRIT_DMG
  applyStat(panel, 'critDmg', critDmg, 'flat')
  report?.({ stat: 'critDmg', value: critDmg, mode: 'flat' })
  // ③ 额外能力失衡易伤（40 秒刷新 ⇒ 满覆盖）；门控读目标槽面板上的额外能力标记
  if (additionalAbilityActiveOf(panel)) {
    applyStat(panel, 'stunDmgMultiplierBonus', SECILIA_ADDITIONAL_STUN_VULN, 'flat')
    report?.({ stat: 'stunDmgMultiplierBonus', value: SECILIA_ADDITIONAL_STUN_VULN, mode: 'flat' })
  }
  // ⚠ 自身额外暴伤只落在**她自己的槽**：`agent` 是来源角色（这里恒为塞西莉亚），
  //    目标槽靠 `targetSlot === slot`（槽位号 ≠ 下标，别用下标比较）。
  if (targetSlot === slot) {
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
  //    两者共用同一个 5 点资源的池 ⇒ 先算资源总量能撑几次，再用失衡次数封顶。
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
  // ② 每次失衡给一次换入机会；① 每满 5 点资源给一次 —— 取较宽的那条，再按「一局最多几次」封顶为两者之和
  //    （原文两条入口互不排斥：失衡那次是「下一次换入」，资源满那次是「资源满时点按」）。
  cfg.seciliaEx2Count = byResource + byStun
}

/**
 * 执行行修正钩子：把循环算出的次数落成行（只读 cfg；写法与千夏/耀嘉音同款）。
 *
 * 放在 `patchExecutions` 而不是 `buildExecutions`：`state.chainCountTotal / ultimateCount` 在收敛态就绪，
 * 且此时通用行（连携/终结/强特）都已物化，追加行不会反过来影响时间预算。
 */
function patchSeciliaExecutions({ cfg, state, executions }: AgentResourceInput): void {
  const cycle = computeSeciliaCycle({
    exCount: state.exSpecialCount,
    ex2Count: Number(cfg.seciliaEx2Count ?? 0),
    chainCount: state.chainCountTotal,
    ultimateCount: state.ultimateCount,
    battleTime: effectiveCombatTime(state, cfg),
    frontGlanceCoverage: settingOf(cfg, 'secilia.frontGlanceCoverage'),
    coopCoverage: settingOf(cfg, 'secilia.coopCoverage'),
  })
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
  // 协同按真实五段展开：完整套数 + 余段，保留每段自己的伤害/异常积蓄。
  // 每段都耗 1 次机会并得 1 资源；段数与 computeSeciliaCycle 的机会分配单源。
  const fullCoopSets = Math.floor(cycle.coopSegments / SECILIA_COOP_SEGMENTS)
  const coopRemainder = Math.floor(cycle.coopSegments) % SECILIA_COOP_SEGMENTS
  SECILIA_COOP_MOVE_IDS.forEach((moveId, index) => {
    const count = fullCoopSets + (index < coopRemainder ? 1 : 0)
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
  const cycle = computeSeciliaCycle({
    exCount: state.exSpecialCount,
    ex2Count: Number(cfg.seciliaEx2Count ?? 0),
    chainCount: state.chainCountTotal,
    ultimateCount: state.ultimateCount,
    battleTime: effectiveCombatTime(state, cfg),
    frontGlanceCoverage: settingOf(cfg, 'secilia.frontGlanceCoverage'),
    coopCoverage: settingOf(cfg, 'secilia.coopCoverage'),
  })
  return { seciliaCycle: cycle }
}

/** 资源卡段（展示用） */
function buildSeciliaResourceSections({ result }: AgentResourceSectionsInput): SpecialResourceSection[] {
  const cycle = result.seciliaCycle
  if (!cycle) return []
  return [{
    id: 'secilia_resource',
    title: '个人资源循环',
    summary: `资源获取 ${cycle.resourceGain} / 消耗 ${cycle.resourceSpend} / 副歌 ${cycle.secretChorusSeconds}s`,
    rows: [
      { label: '追加机会（前奏/总获得）', value: `${cycle.followChances}/${cycle.chancePool}` },
      { label: '个人资源获取', value: String(cycle.resourceGain) },
      { label: '个人资源消耗（附伤次数）', value: String(cycle.spendBonusCount) },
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
  id: 'agent:secilia',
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
    /** 强特 02 次数（引擎通用通道不计免费强特，由模块按副歌入口给） */
    seciliaEx2Count?: number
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