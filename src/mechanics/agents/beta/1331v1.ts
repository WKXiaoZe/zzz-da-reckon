/**
 * ⚠ beta 冻结副本（生成文件，勿手改——重跑 snapshot-agent.mjs 会整体覆盖）。
 * 冻结自 src/mechanics/agents/vivian.ts @ 6638b924（nanoka 3.4.4+20539349，2026-12-05T04:50:29.396Z）；
 * 角色 id 1331v1；由 scripts/snapshot-agent.mjs 生成，mechanics/index.ts 的 glob 自动注册。
 * 引擎共享件（chargeLock / moduleExecRow 等）不冻结——副本只锁角色自身逻辑。
 */
/**
 * 薇薇安（1331）—— 飞羽/护羽资源循环、落羽生花双源触发与影画整局总量模型
 *
 * 原文来源：data/raw/nanoka_missing/full/1331.json，按核心被动 Lv.7。
 * - 资源循环：飞羽（进场2/淑女礼仪命中+1/强特+3/连携+2/终结+5/支援突击+2）
 *   → 悬落消耗全部飞羽转护羽（1:1）→ 落羽生花消耗护羽（1点/次）
 *   → C1 每消耗4护羽回1飞羽（资源回复加强）；C4 进场+5护羽；C6 强特额外+1飞羽
 * - 落羽生花双源触发：源1=任意角色强化特殊技命中（同招式至多一次）；
 *   源2=队友施加属性异常（0.5s 至多一次，额外能力门控）。次数受护羽总量约束。
 * - 影画4 苇间风：悬落/落羽生花必定暴击（critRateBonus+100），攻击+12% 加算进 atkPct 乘区。
 * - 影画6 薇薇安：以太伤害+40%（etherDmg）；悬落消耗全部护羽的特殊异放比例 ×5（5 点护羽封顶）。
 * - 影画1：预言下目标异常/紊乱伤害+16%（spec teamBuffs，enemy 目标等效全队拐力）。
 *
 * 异常结算区（2026-08 接入，releaseRatio/releaseCrit 引擎框架，参照爱芮模板）：
 * - 核心被动异放：落羽生花命中异常目标额外结算属性异常伤害，比例为每10点异常精通
 *   6.15%/3.2%/8%/0.75%/1.08%/0.32%（以太/电/火/物理/冰/风）。
 * - 影画2：以太异常积蓄效率 +25%（etherAnomalyBuildUpEfficiency，元素限定）；异放精通收益 ×130%（perTen 放大）
 *   + 无视15%全属性抗性（releaseModifier 异放限定）。
 * - 预言 DoT：悬落/落羽生花命中异常目标施加，每0.55秒 55% 攻击力以太伤害。
 * - 额外能力全队侵蚀/紊乱伤害+12%（spec teamBuffs 记录，引擎无侵蚀限定字段待近似）。
 */
import { clampRatio, whole } from '@/utils/finiteClamp'
import type {
  AgentCharConfigInput,
  AgentEventInput,
  AgentMechanicModule,
  AgentNextRoundFeedbackInput,
  AgentPanelInput,
  AgentResourceInput,
  AgentResourceResultInput,
  AgentResourceSectionsInput,
  ReleaseModifierInput,
  AgentSkillTransformInput,
  AgentTeamConfigInput,
} from '../../types'
import type { ModuleFeedback } from '../../types'
import { minusInvincibleTime } from '@/core/effectiveTime'
import { mechanicSettingPanelReader, mechanicSettingReader } from '@/utils/mechanicSettingCfg'
import type { CharacterResourceResult } from '@/types/resource'
import { moduleExecRow, RECOVERY_OFF } from '@/mechanics/moduleExecRow'
import { outOfCombatStat } from '@/mechanics/initialStat'
import { cinemaLevelOf } from '@/data/cinemaLevel'
import { additionalAbilityActiveOf } from '@/core/additionalAbilityActive'
import { parseMoveEnergyCost } from '@/core/resource/moveLookup'
import { findMoveById } from '@/data/moveTableQueries'
import { cfgMoveActionTime } from '@/utils/moveActionTimeCfg'
import type { CharacterOperationConfig } from '@/types/resource'

const setting = mechanicSettingReader(() => vivianMechanic.settings)
const settingOf = mechanicSettingPanelReader(() => vivianMechanic.settings)
export const VIVIAN_ID = '1331v1'
export const VIVIAN_XUANLUO_MOVE_ID = '1331006'
export const VIVIAN_LUOYU_MOVE_ID = '1331008'

const VIVIAN_EX_START = '1331010'
const VIVIAN_EX_CHAIN = ['1331021', '1331022', '1331021'] as const
const VIVIAN_EX_CHAIN_ENERGY = {
  id: 'vivian.exChainEnergy',
  label: '强特连段能量',
  description: '堇花悼亡消耗 60 能量，之后每 20 能量依次续接裙裾浮游·坠袭 → 淑女礼仪·翩旋 → 裙裾浮游·坠袭。档位 = 典型的每发接几段续招（60=不接、80=接 1 段…）；整场分配以「能量尽量花完」为先，尾数只够升一两发时会偏离档位（就当那几发是 80 能量）。⚠ 续段来自潜能激发：潜能关闭时只有 60 能量起手，本滑块不生效。',
  default: 60, min: 60, max: 120, step: 20, suffix: '能量', control: 'slider' as const,
}

type VivianExStage = { moveId: string; cost: number; seconds: number }

/** 一次分配结果：每段次数（下标同 stages）、总施放次数、花掉的能量。 */
interface VivianExAllocation { counts: number[]; casts: number; spent: number }

const VIVIAN_EX_EPS = 1e-9

/**
 * 强特链能量分配（用户口径 2026-11-25「剩余能量尽量有东西承担，总不能把能量浪费了」）。
 *
 * 目标按字典序：① **花掉的能量最多**（余量最小——这就是「别把能量浪费了」）
 * ② 同能量下取**最接近档位形状**的分配（每发续招段数 ≈ 滑块档位；60 档 = 只打起手）
 * ③ 再同分取续招更多者（20 能量一段，单位能量伤害更高）。
 *
 * 硬约束只有两条：起手必须先付 60；续招按原文段序 坠袭→翩旋→坠袭 顺序接、每发至多 3 段、不跳段。
 *
 * ⚠ **档位是形状偏好，不是硬上限**：
 *  · 旧口径「整轮 + 尾前缀」在尾数凑不出一次 60 起手时前缀永远打不出 ⇒ 实测 120 档 175 能量只花 120、
 *    白白剩 55。本分配退一段续招换下一次起手，花 160（余 15）——即用户说的「余量总要有人承担」。
 *  · 60 档也一样：尾数 20–40 会挂成「就当有 1–2 发 80 能的」（用户 2026-11-25 原话）。
 *  · 能量充足时各候选花掉的能量相同，② 的形状偏好自然把分配选回档位本身。
 */
function vivianExAllocate(
  stages: readonly VivianExStage[],
  energy: number,
  allowance: number,
): VivianExAllocation {
  const zero = { counts: stages.map(() => 0), casts: 0, spent: 0 }
  if (!Number.isFinite(energy) || energy <= 0 || stages.length === 0) return zero
  const starterCost = stages[0].cost
  if (!(starterCost > 0)) return zero
  const chains = stages.slice(1)
  const maxChainsPerCast = chains.length
  const preferredChainsPerCast = Math.max(0, Math.min(maxChainsPerCast, Math.floor(allowance)))
  const maxStarters = Math.floor((energy + VIVIAN_EX_EPS) / starterCost)
  let best = zero
  let bestChainCasts = -1
  let bestDistance = Number.POSITIVE_INFINITY
  for (let starters = 0; starters <= maxStarters; starters++) {
    const counts = stages.map(() => 0)
    counts[0] = starters
    let remaining = energy - starters * starterCost
    let chainCasts = 0
    const cap = starters * maxChainsPerCast
    // 续招按固定顺序（坠袭→翩旋→坠袭）一段段接，够不着就停：段序是原文口径，不许跳段
    for (let k = 0; k < cap; k++) {
      const chain = chains[k % maxChainsPerCast]!
      if (!(chain.cost > 0) || remaining + VIVIAN_EX_EPS < chain.cost) break
      remaining -= chain.cost
      counts[k % maxChainsPerCast + 1] += 1
      chainCasts++
    }
    const casts = starters + chainCasts
    if (casts <= 0) continue
    const spent = energy - remaining
    const distance = Math.abs(chainCasts / starters - preferredChainsPerCast)
    const better = spent > best.spent + VIVIAN_EX_EPS
      || (Math.abs(spent - best.spent) <= VIVIAN_EX_EPS && (
        distance < bestDistance - VIVIAN_EX_EPS
        || (Math.abs(distance - bestDistance) <= VIVIAN_EX_EPS && chainCasts > bestChainCasts)
      ))
    if (better) {
      best = { counts, casts, spent }
      bestChainCasts = chainCasts
      bestDistance = distance
    }
  }
  return best
}

/** 引擎侧的整场强特施放次数（起手 + 续招），由分配器给出，与物化行同源。 */
function vivianExCount(cfg: CharacterOperationConfig, energy: number): number | undefined {
  const stages = cfg.vivianExStages
  if (!stages) return undefined
  return vivianExAllocate(stages, energy, cfg.vivianExChainAllowance ?? 0).casts
}

/**
 * 每段次数：有能量就按分配器（与 exSpecialCount 同一函数 ⇒ 同一次收敛里同值）；
 * 迭代期 totalEnergy 可能比引擎已用的次数慢半拍（估时拿的是上一轮 state）：分配结果与传进来的次数
 * 对不上就回落到「按次数等分回推」——宁可形状略旧，也不能让时间账/飞羽/成行三处各说各话。
 * 手搭夹具（无 totalEnergy）同样走等分回推。
 */
function vivianExCountsFor(
  cfg: CharacterOperationConfig,
  state: { totalEnergy?: number; exSpecialCount?: number },
): number[] | undefined {
  const stages = cfg.vivianExStages
  if (!stages) return undefined
  const count = Number(state.exSpecialCount)
  const energy = Number(state.totalEnergy)
  if (Number.isFinite(energy) && energy > 0) {
    const allocation = vivianExAllocate(stages, energy, cfg.vivianExChainAllowance ?? 0)
    if (!Number.isFinite(count) || Math.abs(allocation.casts - count) < 1e-9) return allocation.counts
  }
  return vivianExStageCounts(stages, Number.isFinite(count) ? count : 0)
}

/** 由同一份施放次数还原每段次数，供时间、执行行和飞羽计数共用。 */
function vivianExStageCounts(stages: readonly VivianExStage[], count: number): number[] {
  const full = Math.floor(whole(count) / stages.length)
  const tail = whole(count) % stages.length
  return stages.map((_, i) => full + Number(i < tail))
}
export const VIVIAN_C4_ATK_PCT = 12
export const VIVIAN_C6_ETHER_DMG = 40
export const VIVIAN_C1_REFUND_PER_GUARD = 4

// —— 核心被动·命运悲歌（Lv.7）异放：每 10 点异常精通 → 各元素异放比例（%） ——
export const VIVIAN_RELEASE_RATIO_PER_TEN: Record<string, number> = {
  ether: 6.15,
  electric: 3.2,
  fire: 8,
  physical: 0.75,
  ice: 1.08,
  wind: 0.32,
}
/** 影画2：异放从精通中获得的收益 ×130% */
export const VIVIAN_C2_RELEASE_MULT = 1.3
/** 影画2：异放无视 15% 全属性伤害抗性 */
export const VIVIAN_C2_RELEASE_RES_IGNORE = 15
/** 影画2：以太异常积蓄效率 +25% */
export const VIVIAN_C2_BUILDUP_EFF = 25
/**
 * 潜能觉醒·星月诗篇（v2 测试服 3.4.2+20052336，II~VI 同文，2026-11-01 用户口径「后面可能微调数值」）：
 * ① [普通攻击：落羽生花] 造成的异常积蓄效率 +50% —— **招式限定**走执行行字段
 * `exec.buildUpEfficiencyBonusPct`（`core/anomalyPool.ts:55` 消费；同款先例 = 格莉丝 1171 积蓄 +130%），
 * **不进面板** `etherAnomalyBuildUpEfficiency`（那会波及悬落/其他以太招，SOP 铁律 6 禁止一视同仁）。
 */
export const VIVIAN_POTENTIAL_BUILDUP_EFF = 50
/**
 * 潜能觉醒·星月诗篇：薇薇安自身异常掌控 **+10 点 / 层，至多 3 层**（3.4.4+20539349 文本；
 * 满层 = +30，与 v2 的 +30 同值 —— 模型按满层取 30，逐层叠法不建）。
 */
export const VIVIAN_POTENTIAL_MASTERY = 30
/**
 * 潜能觉醒·星月诗篇：[异放] 伤害 **+35%**（3.4.4；v2 是 +50%）—— 走**异放专用独立增伤区**
 * `panel.anomalyReleaseDmgBonus`（`core/damage.ts:552` 只在 settlementType=release 时进公式；
 * 与普罗米娅那条冰队异放增伤**加算**）。
 * ⚠ 不得改写 `VIVIAN_RELEASE_RATIO_PER_TEN`（那是「异放/原异常比例」的口径，乘进去会污染比例语义、
 * 并破坏与其它异放增伤的加算关系）。
 */
export const VIVIAN_POTENTIAL_RELEASE_BONUS = 35
/** 影画6：悬落消耗全部护羽的特殊异放，比例最多提高至 5 倍（5 点护羽） */
export const VIVIAN_C6_RELEASE_MAX_MULT = 5
/** 预言 DoT：每 0.55 秒 55% 攻击力以太伤害 */
export const VIVIAN_PREDICTION_DOT_INTERVAL = 0.55
export const VIVIAN_PREDICTION_DOT_RATIO = 55

export interface VivianCycle {
  cinemaLevel: number
  /** 落羽生花总次数（源1 全队强特命中 + 源2 队友施加异常，0.5s CD 折算） */
  followUpCount: number
  /** 护羽可用量（决定落羽生花实际次数上限） */
  guardFeatherAvailable: number
  /** 飞羽总量 */
  flyFeatherTotal: number
  /** C1：累计消耗4护羽回1飞羽 */
  c1FeatherRefund: number
  /** 悬落次数（后台自动衔接 E/Q/支援突击/连携 后，不占前台） */
  xuanluoCount: number
  additionalActive: boolean
  c4AtkCoverage: number
  c4AtkBonus: number
  c6EtherDmg: number
  /** C6：悬落特殊异放增强倍数（消耗护羽，最多5点→×5） */
  c6ReleaseMult: number
  note: string
}

export function computeVivianCycle(input: {
  cinemaLevel: number
  /** 源1：全队强化特殊技命中次数（触发落羽生花，同一招式至多一次） */
  teamExSpecialCount: number
  /** 薇薇安自身强化特殊技次数（悬落衔接源 + 飞羽强特源） */
  selfExSpecialCount: number
  /** 新强特续段每击回复 1 飞羽，本体计数与悬落衔接独立。 */
  exFollowUpCount?: number
  /** 源2：队友施加属性异常次数（0.5s 至多一次，受 CD 封顶） */
  teammateAnomalyCount: number
  /** 战斗时长（秒），用于 0.5s CD 封顶 */
  battleTime: number
  /** 淑女礼仪·舞步命中次数（飞羽+1/次） */
  danceHitCount: number
  /** 连携次数（飞羽+2/次） */
  chainCount: number
  /** 终结次数（飞羽+5/次） */
  ultimateCount: number
  /** 支援突击次数（飞羽+2/次） */
  assistCount: number
  additionalActive: boolean
  c4AtkCoverage: number
}): VivianCycle {
  const cinemaLevel = cinemaLevelOf(input.cinemaLevel)
  const c4AtkCoverage = clampRatio(input.c4AtkCoverage)
  const battleTime = Math.max(0, input.battleTime)

  // 飞羽获取（整局总量，原文各招式描述）：
  //   进场 +2（核心被动）、淑女礼仪·舞步命中 +1、强化特殊技 +3（C6 额外+1）、
  //   连携 +2、终结 +5、支援突击 +2
  const selfEx = Math.max(0, whole(input.selfExSpecialCount))
  const teamEx = Math.max(0, whole(input.teamExSpecialCount))
  const flyFeatherTotal = 2
    + Math.max(0, whole(input.danceHitCount))
    + selfEx * (cinemaLevel >= 6 ? 4 : 3)
    + Math.max(0, whole(input.exFollowUpCount ?? 0))
    + Math.max(0, whole(input.chainCount)) * 2
    + Math.max(0, whole(input.ultimateCount)) * 5
    + Math.max(0, whole(input.assistCount)) * 2

  // 落羽生花触发源：
  //   源1 = 全队强特命中次数（每招至多一次，耗1护羽）
  //   源2 = 队友施加异常次数（0.5s 至多一次，耗1护羽；受 0.5s CD 封顶）
  const source1 = teamEx
  const source2 = input.additionalActive
    ? Math.min(
        Math.max(0, whole(input.teammateAnomalyCount)),
        Math.max(0, Math.floor(battleTime / VIVIAN_ANOMALY_TRIGGER_CD)),
      )
    : 0
  const luoyuDemand = source1 + source2

  // 护羽可用量：C4 进场 +5；悬落消耗全部飞羽（1飞羽=1护羽）补充。
  // 护羽最多持有5点（原文），但整局可经飞羽转化补充 → 总量口径不截断单次存量。
  const initialGuardFeather = cinemaLevel >= 4 ? 5 : 0
  const guardFeatherFromFeather = Math.max(0, Math.floor(flyFeatherTotal))
  const guardFeatherAvailable = Math.max(0, initialGuardFeather + guardFeatherFromFeather)

  // 落羽生花实际次数受护羽总量约束
  const luoyuCount = Math.min(luoyuDemand, guardFeatherAvailable)

  // C1：累计消耗4点护羽回1点飞羽（资源回复加强，返还会继续转化护羽，近似整局叠加）
  const c1FeatherRefund = cinemaLevel >= 1 ? Math.floor(luoyuCount / VIVIAN_C1_REFUND_PER_GUARD) : 0
  // C6：悬落消耗全部护羽的特殊异放增强倍数（最多5点→×5）
  const c6ReleaseMult = cinemaLevel >= 6 ? VIVIAN_C6_RELEASE_MAX_MULT : 1
  // 悬落次数：后台自动衔接 E（自身强特）/Q（终结）/支援突击/连携 后，每招一次，不占前台
  const xuanluoCount = selfEx
    + Math.max(0, whole(input.ultimateCount))
    + Math.max(0, whole(input.assistCount))
    + Math.max(0, whole(input.chainCount))

  return {
    cinemaLevel,
    followUpCount: luoyuCount,
    guardFeatherAvailable,
    flyFeatherTotal,
    c1FeatherRefund,
    xuanluoCount,
    additionalActive: input.additionalActive,
    c4AtkCoverage,
    c4AtkBonus: cinemaLevel >= 4 ? VIVIAN_C4_ATK_PCT * c4AtkCoverage : 0,
    c6EtherDmg: cinemaLevel >= 6 ? VIVIAN_C6_ETHER_DMG : 0,
    c6ReleaseMult,
    note: '飞羽→护羽→落羽生花资源循环；落羽双源=全队强特命中+队友施加异常(0.5s CD)；C1 每4护羽回1飞羽；C6 悬落异放按护羽消耗×5。悬落后台衔接 E/Q/支援/连携。',
  }
}

/** 队友施加异常触发落羽生花的 0.5s CD（原文：0.5秒内至多触发一次） */
export const VIVIAN_ANOMALY_TRIGGER_CD = 0.5

function buildVivianCharConfig({ cinemaLevel, potentialLevel, cfg, skills }: AgentCharConfigInput): void {
  cfg.vivianCinemaLevel = cinemaLevel
  const { min, max, step } = VIVIAN_EX_CHAIN_ENERGY
  // 续段是潜能激发（I 档以上）才有的额外招式：潜能关 ⇒ effective level = 1 ⇒ 只打起手 60、滑块不生效。
  // 潜能开 ⇒ **每个档位都建链**（含 60 档）：60 档只表示「典型不接续招」，尾数仍要能被分配器吸收。
  const potentialOn = potentialLevel >= 2
  const settingValue = potentialOn ? setting(cfg, VIVIAN_EX_CHAIN_ENERGY.id) : min
  const stageCount = potentialOn
    ? Math.round((Math.min(max, Math.max(min, settingValue)) - min) / step)
    : 0
  if (potentialOn) {
    // 链体恒为完整四段（起手 + 坠袭/翩旋/坠袭）：档位只决定「典型接几段」，不决定链长——
    // 尾数吸收需要完整段序可选，否则 60 档永远只能起手、余量全剩在池里（用户 2026-11-25）。
    const moveIds = [VIVIAN_EX_START, ...VIVIAN_EX_CHAIN]
    const stages = moveIds.map(moveId => {
      const move = findMoveById(skills, moveId)
      return { moveId, cost: parseMoveEnergyCost(move?.energyCost).energyConsume, seconds: cfgMoveActionTime(cfg, moveId) }
    })
    // 旧倍率表缺续段时继承原强特入口。
    if (stages.every(stage => stage.cost > 0 && stage.seconds > 0)) {
      cfg.vivianExStages = stages
      cfg.skipGenericExSpecial = true
      // 档位 → 每发典型续招段数（60→0、80→1…）。分配器只在**花同样能量**的候选间用它挑形状，
      // 不是硬上限：尾数只够升一两发时会偏离（用户 2026-11-25「就当有1-2次80能的」）。
      cfg.vivianExChainAllowance = stageCount
    }
  }
  // 落羽生花双源由 useResourceCalc 收敛注入（vivianTeamExTotal / vivianAnomalyTriggerTotal），
  // 首轮缺省时 buildExecutions 内回退到 state.exSpecialCount。
}

function cycleFromInput({ cfg, state }: Pick<AgentResourceInput, 'cfg' | 'state'>): VivianCycle {
  const stageCounts = vivianExCountsFor(cfg, state)
  // 起手 = 第一段次数；其余段都是续招（每段给 1 飞羽）——与 buildExecutions 同一分配器，防两套账
  const starters = stageCounts ? stageCounts[0]! : state.exSpecialCount
  const followUps = stageCounts ? stageCounts.slice(1).reduce((a, b) => a + b, 0) : state.exSpecialCount - starters
  return computeVivianCycle({
    cinemaLevel: cinemaLevelOf(cfg.vivianCinemaLevel),
    // 源1：全队强特命中次数（useResourceCalc 收敛注入 vivianTeamExTotal，含薇薇安自己）
    teamExSpecialCount: Number(cfg.vivianTeamExTotal ?? state.exSpecialCount ?? 0),
    // 自身强特次数（飞羽强特源 + 悬落衔接源）
    selfExSpecialCount: starters,
    exFollowUpCount: followUps,
    // 源2：全队异常触发次数（useResourceCalc 收敛注入 vivianAnomalyTriggerTotal）
    teammateAnomalyCount: Number(cfg.vivianAnomalyTriggerTotal ?? 0),
    // 落羽生花源2 的 0.5s CD 封顶按有效战斗时间（扣 boss 无敌，core/effectiveTime.ts）
    battleTime: minusInvincibleTime(cfg.battleTime, cfg),
    // 淑女礼仪·舞步命中 +1 飞羽（原文）：迭代态无逐招式次数，无法派生 ⇒ 未建模，显式 0。
    // 旧实现读 `cfg.vivianDanceHit`，全仓零写入恒 0（死通道，CC-91 2026-09-27 移除）。
    danceHitCount: 0,
    chainCount: state.chainCountTotal,
    ultimateCount: state.ultimateCount,
    // 支援突击次数 = 本槽弹刀次数（招架支援后接支援突击；`parryNoFollowUpCount` 不接，
    // 与 claret.ts assistFollowUpMoveId × parryCount 同口径）。原文「支援突击：裁决羽刃」回复2点飞羽、
    // 发动后进入裙裾浮游（→ 悬落）。旧实现读 `cfg.vivianAssistCount`，全仓零写入恒 0（CC-91 接通）。
    assistCount: Math.max(0, cfg.parryCount),
    additionalActive: additionalAbilityActiveOf(cfg.panel),
    c4AtkCoverage: clampRatio(setting(cfg, 'vivian.c4AtkCoverage')),
  })
}

// @fact agent:1331/3.4.4强特链 口径: 滑块 60/80/100/120（默认 60）= 每发**典型**续招段数（形状偏好，不是硬上限）；整场分配以「花掉的能量最多」为第一目标（余量必 < 20，凑不出一次 60 起手时退一段 20 续招换下一次起手），同能量下才按档位挑形状。续招顺序恒为坠袭→翩旋→坠袭，不跳段。续段单独计前台、喧响、积蓄、强特命中和 1 点飞羽 | 据 用户@2026-11-19·复核@2026-11-24·用户@2026-11-25（剩余能量尽量有东西承担、别浪费） 与 data/recordings/1331.json | 验 src/mechanics/__tests__/vivian.test.ts | 锚 src/mechanics/agents/vivian.ts#vivianExAllocate + src/mechanics/agents/vivian.ts#buildVivianExecutions | 信 确认
// ⟳复核: 实战若反馈「余量还是浪费」或「尾数多打续招不现实」，复核分配器目标函数（当前 = 花最多能量 → 同能量按档位形状 → 续招更多）| 到期 2027-03-31
function buildVivianExecutions({ cfg, state, executions }: AgentResourceInput): void {
  const stages = cfg.vivianExStages
  if (stages) {
    const counts = vivianExCountsFor(cfg, state) ?? vivianExStageCounts(stages, state.exSpecialCount)
    for (const [index, stage] of stages.entries()) {
      const count = counts[index]!
      if (count <= 0) continue
      const existing = executions.find(row => row.moveId === stage.moveId)
      if (existing) {
        // 两次坠袭按同一 moveId 聚合，资源池和轴内归属共用一行。
        existing.count += count
        existing.totalTime += count * stage.seconds
        existing.totalEnergyConsume += count * stage.cost
        continue
      }
      executions.push(moduleExecRow({
        moveId: stage.moveId, moveName: '强化特殊技', category: 'special', element: 'ether', skillDamageTarget: 'exSpecial',
        count, actionTime: stage.seconds, totalTime: count * stage.seconds,
        energyConsume: stage.cost, totalEnergyConsume: count * stage.cost,
        timeBucket: index === 0 ? 'backstage' : 'necessary',
      }))
    }
  }
  const cycle = cycleFromInput({ cfg, state })
  if (cycle.followUpCount > 0) {
    executions.push(moduleExecRow({
      moveId: VIVIAN_LUOYU_MOVE_ID,
      moveName: '普通攻击：落羽生花（强特命中/队友施加异常触发）',
      category: 'basic',
      element: 'ether',
      count: cycle.followUpCount,
      ...RECOVERY_OFF,
    }))
  }
  // 悬落：后台自动衔接 E/Q/支援突击/连携 后，不占前台时间（timeBucket=backstage + 0s）
  if (cycle.xuanluoCount > 0) {
    executions.push(moduleExecRow({
      moveId: VIVIAN_XUANLUO_MOVE_ID,
      moveName: '普通攻击：裙裾浮游·悬落（E/Q/支援/连携后自动衔接）',
      category: 'basic',
      element: 'ether',
      count: cycle.xuanluoCount,
      timeBucket: 'backstage',
    }))
  }
}

/**
 * 起手沿用后台合轴，续段预留前台时间。
 * 逐段次数与物化行走同一个分配器（vivianExCountsFor）——时间账必须按真实分配计；
 * 按次数等分回推会少一段续招（实测 120 档 175 能量：分配 2 起手+2 续招，等分回推只有 1 轮）。
 * state 缺失（外部直调）才回落到旧等分口径。
 */
function vivianEstimateExSpecialTime({ cfg, exSpecialCount, state }: { cfg: CharacterOperationConfig; exSpecialCount: number; state?: Readonly<{ totalEnergy?: number; exSpecialCount?: number }> }) {
  const stages = cfg.vivianExStages
  const counts = stages
    ? (vivianExCountsFor(cfg, { totalEnergy: state?.totalEnergy, exSpecialCount }) ?? vivianExStageCounts(stages, exSpecialCount))
    : []
  const necessaryTime = stages?.reduce((sum, stage, i) => i > 0 ? sum + counts[i]! * stage.seconds : sum, 0) ?? 0
  return { necessaryTime, comboAlignTime: 0 }
}

/**
 * 潜能觉醒·星月诗篇 ①：落羽生花异常积蓄效率 +50%（**招式限定**）。
 *
 * 走 `transformSkillExecutions`（enrich 之后、拿 `anomalyExecs`）——行级积蓄效率字段
 * `AnomalySkillExecution.buildUpEfficiencyBonusPct` 只在这个通道上（`core/anomalyPool.ts:55` 消费），
 * `SkillExecution` 没有该字段；同款先例 = 格莉丝 1171（只给特殊技/强特两行 +130%，不进面板）。
 * 入参 `potentialLevel` 已由潜能开关折算（关 = I 档）。
 */
function transformVivianExecutions({ anomalyExecs, potentialLevel }: AgentSkillTransformInput): void {
  if (potentialLevel < 2) return
  for (const exec of anomalyExecs) {
    if (exec.moveId === VIVIAN_LUOYU_MOVE_ID) {
      exec.buildUpEfficiencyBonusPct = (exec.buildUpEfficiencyBonusPct ?? 0) + VIVIAN_POTENTIAL_BUILDUP_EFF
    }
  }
}

function patchVivianExecutions({ cfg, state, executions }: AgentResourceInput): void {
  const cycle = cycleFromInput({ cfg, state })
  // 起手沿用后台合轴（包括 60 档的通用强特行）。
  for (const exec of executions) {
    if (exec.moveId === VIVIAN_EX_START) exec.timeBucket = 'backstage'
  }
  if (cycle.cinemaLevel < 4) return
  for (const exec of executions) {
    if (exec.moveId === VIVIAN_XUANLUO_MOVE_ID || exec.moveId === VIVIAN_LUOYU_MOVE_ID) {
      exec.critRateBonus = (exec.critRateBonus ?? 0) + 100
    }
  }
}

function applyVivianPanel({ cinemaLevel, panel, outOfCombatPanel, settings, potentialLevel }: AgentPanelInput): void {
  // 面板字段与 computeVivianCycle 同源（c6EtherDmg / c4AtkBonus）。
  const c4AtkCoverage = clampRatio(settingOf(settings, 'vivian.c4AtkCoverage'))
  if (cinemaLevel >= 6) panel.etherDmg = panel.etherDmg + VIVIAN_C6_ETHER_DMG
  // 影画4：攻击力 +12% → 局内百分比攻击乘区（atkPct），非独立乘算。
  // ⚠ R60 修复：原写 `panel.atkPct = (panel.atkPct ?? 0) + …` —— `applyPanel` 跑在 `calcPanel`
  // **之后**（`panelPhases.ts:570` vs `:597`），此时atk 的批次累加器（`buff.ts` batchAccum，r401 前是隐藏键 `__atkAccum`）已被 `finalizeCoreStatBonuses`
  // 清掉；直写 `atkPct` 只写了个**零消费者**的旁路字段（实测 c3→c4 的 `panel.atk` 逐位不变
  // = 1436.0342400000002），滑块静默失效 ⇒ C4 只兑现了「必定暴击」，攻击 +12% 整条没算。
  // ⚠ **不能**改用 `applyStat(panel, 'atkPct', …)`：那会以**当前局内 atk**（已含局内固定加成）为基数
  // 整体乘 ×1.12 —— 正是 `panelPhases.ts:522` 记录过的「局内固定加成被错误放大」坑
  //（实测该写法给 1436.0342400000002 × 1.12 = 1608.3583488000004，与「加算进 Σ局内%」不等价）。
  // 正解 = 与 `harumasa.ts:190` / `zhao.ts:75` 同款：以**局外总攻击**为基数算出**增量**再加进
  // `panel.atk`。这与 `statMeta` 的「局内百分比攻击：以局外总攻击为基数」口径逐字一致，
  // 也与 `calcPanel` 内 `applyCoreStatBonus` 的批次基数（`outOfCombat` 副本）等价。
  if (cinemaLevel >= 4) {
    const atkPct = VIVIAN_C4_ATK_PCT * c4AtkCoverage
    const atkBonus = outOfCombatStat(outOfCombatPanel, 'atk') * atkPct / 100
    panel.atk = panel.atk + atkBonus
    panel.vivianC4AtkBonus = atkBonus
  }
  // 影画2 异放精通收益 ×130%（buildAnomalyEvents perTen 放大）；无视15%全抗走 releaseModifier（仅异放结算）
  if (cinemaLevel >= 2) {
    // 影画2：以太异常积蓄效率 +25%（薇薇安含物理积蓄，用元素限定字段避免污染物理积蓄）
    panel.etherAnomalyBuildUpEfficiency = panel.etherAnomalyBuildUpEfficiency + VIVIAN_C2_BUILDUP_EFF
    // 影画2「薇薇安触发的[异放]效果无视敌人 15% 全属性伤害抗性」⇒ **异放专属层**（异常父层的子层）。
    // 落面板是为了**可展示**（算而不显 = 用户以为没算）；damage 链不读该字段，只由 releaseModifier 取用。
    panel.enemyAnomalyReleaseResIgnore = panel.enemyAnomalyReleaseResIgnore + VIVIAN_C2_RELEASE_RES_IGNORE
  }
  /**
   * 潜能觉醒·星月诗篇（3.4.4+20539349，II~VI 同文）：
   * ① 落羽生花异常积蓄 +50% → **执行行**（见 transformVivianExecutions，招式限定）；
   * ② 自身异常掌控 +10/层、至多 3 层（模型按满层 +30，本处）；
   * ③ 异放 +35% → 异放专用独立增伤区（本处）；全队增伤/紊乱经 spec teamBuffs。
   * 入参 potentialLevel 已由潜能开关折算（关 = I 档），模块不再自己判开关。
   */
  if (potentialLevel >= 2) {
    panel.anomalyMastery = panel.anomalyMastery + VIVIAN_POTENTIAL_MASTERY
    panel.anomalyReleaseDmgBonus = panel.anomalyReleaseDmgBonus + VIVIAN_POTENTIAL_RELEASE_BONUS
  }
}

function buildVivianResourceResult({ cfg, state }: AgentResourceResultInput): Partial<CharacterResourceResult> {
  return { vivianCycle: cycleFromInput({ cfg, state }) }
}

function buildVivianResourceSections({ result }: AgentResourceSectionsInput) {
  const cycle = result.vivianCycle
  if (!cycle) return []
  return [{
    id: 'vivian-cycle',
    title: '薇薇安·飞羽/护羽与落羽生花',
    summary: `落羽生花 ${cycle.followUpCount} 次 · 飞羽 ${cycle.flyFeatherTotal} · 护羽 ${cycle.guardFeatherAvailable}`,
    rows: [
      { label: '飞羽获取', value: `${cycle.flyFeatherTotal} 点`, detail: '进场2 + 淑女礼仪命中 + 堇花悼亡×3 + 续段×1 + 连携×2 + 终结×5 + 支援突击×2（C6 强特额外+1）' },
      { label: '护羽可用', value: `${cycle.guardFeatherAvailable} 点`, detail: 'C4 进场5 + 悬落消耗全部飞羽转化（1:1）' },
      { label: '悬落次数', value: `${cycle.xuanluoCount} 次`, detail: '后台自动衔接 E/Q/支援突击/连携 后，不占前台' },
      { label: '落羽生花次数', value: `${cycle.followUpCount} 次`, detail: `源1 全队强特命中 + 源2 队友施加异常（0.5s CD），受护羽总量约束` },
      { label: '影画1返还飞羽', value: `${cycle.c1FeatherRefund} 点`, detail: '每消耗4点护羽返1点飞羽（资源回复加强）' },
      { label: '影画4攻击力', value: `+${cycle.c4AtkBonus}%`, detail: '悬落/落羽生花必定暴击，攻击加算进 atkPct 乘区' },
      { label: '影画6以太伤害', value: `+${cycle.c6EtherDmg}%`, detail: '计入面板以太增伤' },
      { label: '影画6悬落异放', value: `×${cycle.c6ReleaseMult}`, detail: '悬落消耗护羽的特殊异放，最多5点→×5（按全局护羽消耗分配）' },
    ],
    footer: cycle.note,
  }]
}

/**
 * 核心被动·命运悲歌异放（releaseRatio 比例型，参照爱芮模板）。
 * 落羽生花命中异常目标 → 额外结算属性异常伤害：
 *   倍率 = 原异常单次/单跳倍率(element) × (异常精通/10 × perTen%) × 失衡加成
 * 次数 = 落羽生花次数 × 命中异常目标占比（vivian.releaseCoverage 滑块，默认满）。
 * 落羽生花触发源（原文）：
 *   - 技能自带：任意角色发动[强化特殊技]命中目标后消耗 1 护羽发动（同一招式至多一次）
 *   - 额外能力：队伍其他角色施加属性异常时消耗 1 护羽发动（0.5s 至多一次）
 * C2：perTen ×1.3（精通收益 130%）；C6：悬落特殊异放 perTen ×5（消耗 5 点护羽封顶）。
 */
function buildVivianAnomalyEvents({ cfg, state, events, totalTime }: AgentEventInput): void {
  const cycle = cycleFromInput({ cfg, state })
  const cinemaLevel = cycle.cinemaLevel
  const followUpCount = cycle.followUpCount
  // 命中异常目标占比：异常角色异常覆盖率高，默认满覆盖（用户口径 2026-08）
  const hitAnomalyRatio = clampRatio(setting(cfg, 'vivian.releaseCoverage'))

  if (followUpCount <= 0) return
  const releaseCount = Math.max(0, Math.floor(followUpCount * hitAnomalyRatio))

  // ⚠ 比例表只装原文口径（影画2 ×1.3）；潜能的「异放 +35%」走面板 anomalyReleaseDmgBonus 独立区，
  //   不乘进 perTen（否则污染比例语义、破坏与其它异放增伤的加算关系）。
  const perTen: Record<string, number> = {}
  for (const [element, ratio] of Object.entries(VIVIAN_RELEASE_RATIO_PER_TEN)) {
    perTen[element] = cinemaLevel >= 2 ? ratio * VIVIAN_C2_RELEASE_MULT : ratio
  }

  // 落羽生花命中异常目标触发异放（dominant 元素按异常覆盖率分配，引擎处理）
  events.push({
    eventId: 'vivian_luoyu_release',
    eventName: '落羽生花·异放',
    eventType: 'release',
    element: 'dominant',
    carrierMoveId: VIVIAN_LUOYU_MOVE_ID,
    carrierMoveName: '普通攻击：落羽生花',
    // 异放随落羽生花（资源驱动特殊普攻，消耗护羽）触发：轴内占比 = 载体轴内单位/载体总次数。
    // 载体总次数必须用落羽生花次数本身（carrierTotalCount）——事件次数 = 落羽生花×命中异常占比
    // 已被占比稀释，作分母会缩小轴内占比。特殊普攻非 filler 兜底可打出：不捏轴=轴外
    // （2026-08 审计，用户口径「计数轴内消耗了多少资源」）
    followCarrierInStun: true,
    carrierTotalCount: cycle.followUpCount,
    count: releaseCount,
    formula: 'releaseMultiplier = 原异常单次倍率 × (异常精通/10 × 比例%) × (失衡?1.5:1)',
    fields: ['anomalyProficiency', 'VIVIAN_RELEASE_RATIO_PER_TEN', 'followUpCount', 'vivian.releaseCoverage'],
    releaseRatio: {
      basis: 'anomalyProficiency',
      perTenByElement: perTen,
      stunBonusPct: 50,
    },
    note: `落羽生花命中异常目标触发（${followUpCount} 次 × 命中异常占比 ${(hitAnomalyRatio * 100).toFixed(0)}% = ${releaseCount} 次）${cinemaLevel >= 2 ? '；影画2 精通收益×130%' : ''}${cinemaLevel >= 6 ? '；影画6 悬落特殊异放另行记录' : ''}`,
  })

  // 影画6：悬落消耗全部护羽触发特殊异放，比例按护羽消耗提高（最多5点→×5）。
  // 总量口径：悬落异放次数 = 落羽生花次数（护羽消耗载体），倍率按 c6ReleaseMult 全局折算。
  if (cinemaLevel >= 6 && cycle.c6ReleaseMult > 1) {
    const c6PerTen: Record<string, number> = {}
    for (const [element, ratio] of Object.entries(VIVIAN_RELEASE_RATIO_PER_TEN)) {
      c6PerTen[element] = ratio * (cinemaLevel >= 2 ? VIVIAN_C2_RELEASE_MULT : 1) * cycle.c6ReleaseMult
    }
    events.push({
      eventId: 'vivian_xuanluo_c6_release',
      eventName: '悬落·特殊异放（影画6）',
      eventType: 'release',
      element: 'dominant',
      carrierMoveId: VIVIAN_XUANLUO_MOVE_ID,
      carrierMoveName: '普通攻击：裙裾浮游·悬落',
      // 同落羽生花异放：跟随载体（悬落，消耗护羽的特殊普攻），分母用落羽生花次数（护羽消耗载体）
      followCarrierInStun: true,
      carrierTotalCount: cycle.followUpCount,
      count: releaseCount,
      formula: 'releaseMultiplier = 原异常单次倍率 × (异常精通/10 × 比例% × c6ReleaseMult) × (失衡?1.5:1)',
      fields: ['anomalyProficiency', 'VIVIAN_RELEASE_RATIO_PER_TEN', 'c6ReleaseMult', 'followUpCount'],
      releaseRatio: {
        basis: 'anomalyProficiency',
        perTenByElement: c6PerTen,
        stunBonusPct: 50,
      },
      note: `影画6：悬落消耗全部护羽的特殊异放，比例 ×${cycle.c6ReleaseMult}（按全局护羽消耗分配，最多5点→×5）`,
    })
  }

  // 预言 DoT：悬落/落羽生花命中异常目标施加，每 0.55 秒 55% 攻击力以太伤害。
  // 次数 = floor(战斗时长 × 异常覆盖占比 × 命中异常占比 / 0.55)；异常角色默认满覆盖。
  // 战斗时长扣 boss 无敌（dot 不在无敌期间结算，core/effectiveTime.ts）。
  const dotCoverage = clampRatio(setting(cfg, 'vivian.dotCoverage'))
  const dotEffectiveSeconds = minusInvincibleTime(totalTime, cfg)
  const dotTicks = Math.max(0, Math.floor((dotEffectiveSeconds * dotCoverage * hitAnomalyRatio) / VIVIAN_PREDICTION_DOT_INTERVAL))
  if (dotTicks > 0) {
    events.push({
      eventId: 'vivian_prediction_dot',
      eventName: '薇薇安的预言 DoT',
      eventType: 'direct_damage',
      element: 'ether',
      carrierMoveId: VIVIAN_LUOYU_MOVE_ID,
      carrierMoveName: '薇薇安的预言',
      count: dotTicks,
      damageMultiplier: VIVIAN_PREDICTION_DOT_RATIO,
      formula: `每 ${VIVIAN_PREDICTION_DOT_INTERVAL}s 造成 ${VIVIAN_PREDICTION_DOT_RATIO}% 攻击力以太伤害；次数 = floor(战斗时长 × 异常覆盖占比 × 命中异常占比 / ${VIVIAN_PREDICTION_DOT_INTERVAL})`,
      fields: ['totalTime', 'vivian.dotCoverage', 'vivian.releaseCoverage', 'VIVIAN_PREDICTION_DOT_INTERVAL', 'VIVIAN_PREDICTION_DOT_RATIO'],
      note: `预言 DoT：悬落/落羽生花命中异常目标施加，目标脱离异常状态时结束；次数按异常覆盖时长近似（${(dotCoverage * 100).toFixed(0)}% × ${(hitAnomalyRatio * 100).toFixed(0)}% × ${dotEffectiveSeconds}s，已扣无敌）`,
    })
  }
}

/** 影画2：异放无视 15% 全属性伤害抗性（releaseModifier 仅作用于异放结算，不作用于普通伤害） */
function vivianReleaseModifier({ self }: ReleaseModifierInput): { enemyResReduction: number; note: string } {
  // 读数源 = 面板 enemyAnomalyReleaseResIgnore（applyPanel 写入，单一事实源 ⇒ 面板可显示）
  const v = self.panel?.enemyAnomalyReleaseResIgnore ?? 0
  return v > 0
    ? { enemyResReduction: v, note: `；影画2：异放无视 ${v}% 全属性伤害抗性（releaseModifier 异放专属）` }
    : { enemyResReduction: 0, note: '' }
}

/**
 * 薇薇安落羽生花双源「下一轮注入」（`nextRoundFeedback` 钩子，2026-09-16 arch 棘轮第 6 批自
 * `convergence.ts#computeVivianNextRoundFeedback` 逐字搬入，规则 6）：
 * 源1 = 全队强特命中（含自己，同一招式至多一次由行计数保证）；源2 = 全队异常触发次数。
 *
 * 只读结果、只返回线程值，**不写 cfg**（r397 CC-371：钩子输入 `DeepReadonly`，49ecb777「钩子输入只有输出通道可写」；
 * 原先的首轮 cfg 写回是死写——写在 `runCalcRound` 的本轮局部克隆上，所有读者都在钩子之前的资源装配阶段，
 * 写后零读，判死依据见 `docs/mcp-nextround-writeback.md`）。
 */
function vivianNextRoundFeedback({ teamResult, anomalyPool }: AgentNextRoundFeedbackInput): ModuleFeedback {
  let vivianTeamExNext = 0
  let vivianAnomalyTriggersNext = 0
  // 迁移前判据 =「队里有 1331」；派发器只对在队模块调用本钩子 ⇒ 恒真（CC-383 删去死判据，块结构保留）。
  {
    vivianTeamExNext = teamResult.characters.reduce((sum, ch) => sum + ch.exSpecialCount, 0)
    vivianAnomalyTriggersNext = anomalyPool.perElement.reduce(
      (sum, prog) => sum + prog.triggerCount,
      0,
    )
  }
  return { vivianTeamEx: vivianTeamExNext, vivianAnomalyTriggers: vivianAnomalyTriggersNext }
}

export const vivianMechanic: AgentMechanicModule = {
  id: 'agent:1331v1',
  agentIds: [VIVIAN_ID],
  // CC-392 D1：悬落在自身强特(1331010) / 终结(1331014) / 支援突击(1331019) / 连携(1331013) 后各衔接一次
  // （xuanluoCount = 四者次数之和）⇒ 易伤跟随四个父动作合计的轴内占比（attachedInAxisMap 多父合计）
  attachedEvents: { '1331010': ['1331006'], '1331014': ['1331006'], '1331019': ['1331006'], '1331013': ['1331006'] },
  // CC-64：新上阵默认不分配平A时间（后台/合轴快切，基本不平A；原 stores/config.ts 写死 1331）
  defaultBasicAttackTimeWeight: 0,
  // 潜能开关（1391/1331 是「有无潜能」布尔语义：潜能 II~VI 同文，滑块无意义）
  potentialSwitch: true,
  name: '薇薇安·命运悲歌',
  description: '落羽生花追击、护羽/飞羽折算、影画4必暴与影画6以太增伤；核心异放/预言DoT已接入（releaseRatio 框架）。',
  settings: [
    VIVIAN_EX_CHAIN_ENERGY,
    { id: 'vivian.c4AtkCoverage', label: '影画4攻击力覆盖率', description: '悬落/落羽生花命中触发攻击力+12%的整局覆盖率', default: 1, min: 0, max: 1, step: 0.05, suffix: '%' },
    { id: 'vivian.dotCoverage', label: '预言 DoT 异常覆盖占比', description: '预言 DoT 命中异常目标期间的整局占比（异常角色默认满覆盖）', default: 1, min: 0, max: 1, step: 0.05, suffix: '%' },
    { id: 'vivian.releaseCoverage', label: '异放命中异常目标占比', description: '落羽生花/悬落命中处于异常状态目标的整局占比（异常角色默认满覆盖）', default: 1, min: 0, max: 1, step: 0.05, suffix: '%' },
  ],
  applyPanel: applyVivianPanel,
  buildCharConfig: buildVivianCharConfig,
  /**
   * converge 阶段：注入落羽生花「双源」的上一轮收敛值（源1 全队强特命中 / 源2 全队异常触发）。
   * 2026-09-15 arch 棘轮第 2 批自 `convergence.ts` 的 `merged.agentId === '1331v1'` 分支搬入（规则 6）。
   */
  applyTeamConfig: ({ cfg, phase, threads }: AgentTeamConfigInput) => {
    if (phase !== 'converge' || !threads) return
    cfg.vivianTeamExTotal = (threads.moduleFeedback.vivianTeamEx ?? 0)
    cfg.vivianAnomalyTriggerTotal = (threads.moduleFeedback.vivianAnomalyTriggers ?? 0)
  },
  buildExecutions: buildVivianExecutions,
  patchExecutions: patchVivianExecutions,
  transformSkillExecutions: transformVivianExecutions,
  estimateExSpecialTime: vivianEstimateExSpecialTime,
  exSpecialCount: ({ cfg, totalEnergy }) => vivianExCount(cfg, totalEnergy),
  buildResourceResult: buildVivianResourceResult,
  resourceSections: buildVivianResourceSections,
  buildAnomalyEvents: buildVivianAnomalyEvents,
  releaseModifier: vivianReleaseModifier,
  nextRoundFeedback: vivianNextRoundFeedback,
}


/**
 * D2（CC-359/360）：本模块自产自读的跨轮反馈键（nextRoundFeedback 产出、下一轮本模块读回），声明随模块走，不堆在 `mechanics/types.ts`。
 * 仍是 `ModuleFeedback` 的成员（模块扩充，纯类型、零运行时）；被第二处引用时请迁回公共接口。
 */
declare module '@/mechanics/types' {
  interface ModuleFeedback {
    /** 薇薇安落羽生花源1：全队强特命中次数 */
    vivianTeamEx?: number
    /** 薇薇安落羽生花源2：全队异常触发次数 */
    vivianAnomalyTriggers?: number
  }
}

/**
 * D2（CC-359/362）：本模块私有的 cfg 字段——只有本文件读写，声明随模块走，不堆在 `types/resource/config.ts`。
 * 仍是 `CharacterOperationConfig` 的成员（模块扩充，纯类型、零运行时）；被第二处引用时请迁回公共接口。
 */
declare module '@/types/resource/config' {
  interface CharacterOperationConfig {
    /** 薇薇安命座等级（buildCharConfig 写） */
    vivianCinemaLevel?: number
    /** 已选择的前缀，每段的成本和时长来自倍率表。 */
    vivianExStages?: readonly VivianExStage[]
    /** 滑块档位换算出的**每发典型续招段数**（60→0、80→1…）；只作分配器的形状偏好，不是硬上限。 */
    vivianExChainAllowance?: number
    /** 薇薇安：队伍强特总数（nextRound 线程化写回；specs/agents/1331.json 按字段名读） */
    vivianTeamExTotal?: number
    /** 薇薇安：异常触发总数（nextRound 线程化写回；specs/agents/1331.json 按字段名读） */
    vivianAnomalyTriggerTotal?: number
  }
}

/**
 * D2（r402 CC-376，`docs/mcp-panel-fields.md` §4 S2+S4）：本模块私有的面板字段——只有本文件读写（测试读不算引用者），声明随模块走。
 * 仍是 `PanelValues` 的成员（模块扩充，纯类型、零运行时）；出现第二个**生产**引用者时迁回 `types/catalog.ts`。
 */
declare module '@/types/catalog' {
  interface PanelValues {
    /** 4 命攻击加成留痕：与 `panel.atk` 增量同块写入 */
    vivianC4AtkBonus?: number
  }
}

/** r407：本模块私有结果键（原塞在 `specResources['vivian_cycle']`，与 spec 账本混用同一无类型通道） */
declare module '@/types/resource/agentResources' {
  interface CharacterResourceResult {
    /** 薇薇安循环明细 */
    vivianCycle?: VivianCycle
  }
}

// @fact agent:1331/潜能觉醒星月诗篇 口径: 3.4.4+20539349 憧憬的轮廓 II~VI 同文：① 落羽生花异常积蓄效率 +50%（**招式限定**走 exec.buildUpEfficiencyBonusPct，格莉丝同款通道；不进元素面板）② 每次释放落羽生花，全队伤害 +8%、自身异常掌控 +10，至多 3 层（全队伤害按满层 24% 经 spec teamBuffs，自身掌控按满层 +30 写入 panel.anomalyMastery）③ 异放伤害 +35%（**异放专用独立增伤区** panel.anomalyReleaseDmgBonus，与普罗米娅那条加算；**不改** perTen 比例）④ 全队紊乱伤害 +25%（spec teamBuffs）；均读 effective potentialLevel（≥2 生效）⇒ 关开关即归零 | 据 data/raw/nanoka_missing/full/1331.json potential_detail（正主 raw 保持 live——v2 包含 catalog 未收录新招） + 用户口径@2026-11-01·复核@2026-12-02 | 验 src/mechanics/__tests__/potentialSwitch.test.ts | 锚 src/mechanics/agents/vivian.ts#applyVivianPanel + src/mechanics/agents/vivian.ts#transformVivianExecutions | 信 确认
// ⟳复核: 下一个正式包落地后，按 data/raw/nanoka_missing/full/1331.json 逐条对账 1331 潜能各项数值与层数（用户说「后面可能微调数值」） | 到期 2027-03-31
