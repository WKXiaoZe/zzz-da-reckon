/**
 * 抽卡规划器的引擎 oracle 桥：把 pullPlanner 的 TeamOracle 接到真实伤害引擎
 * （teamTimeline 底座：轻量装配 teamTimelineStore#applyTeamToStore / 逐人持有档配装 / maxIter 收敛过滤 / 独立场景求值）。
 *
 * 伤害 → 分数映射（分段线性，FEATURES_GUIDE §4.5）：
 *   score = scoreForDamageRatio(teamDamage / bossHp)（伤害分 0~60000，非线性——前段血值分多）
 * 单房上限 60000；一期 3 房（每期实际 Boss 数由期轴数据决定）。
 *
 * 缓存精确队分及主位候选排名，按房间、槽序与配装档区分。页面保留排名供重算使用。
 */
import { applyTeamToStore } from '@/composables/teamTimelineStore'
import { applyBossRoom } from '@/composables/bossRoom'
import { useCatalogStore } from '@/stores/catalog'
import { teamStunOk } from '@/composables/teamStructure'
import { isLimitedSWengineId } from '@/composables/limitedGold'
import { signatureWEngineOf } from '@/composables/signatureWEngine'
import { STANDARD_S_AGENT_IDS } from '@/data/standardMultiplierTable'
import type { BossPreset } from '@/types/bossPreset'
import { watch } from 'vue'
import type { EvalConfig } from '@/stores/config'
import { activeRowFusionRulesSnapshot } from '@/logicEditor/fusion'
import { withAnalysisScenario, type AnalysisContext } from '@/composables/analysisScenario'
import type { TeamGoldState } from '@/composables/teamTimeline'
import { batchReporter, type BatchProgress, type BatchTaskOptions } from '@/composables/batchTask'
import { ladderRung, PURCHASE_LADDER, type PlannerBossRoom, type PlannerPeriod, type TeamOracle } from '@/composables/pullPlanner'

import { scoreForDamageRatio } from '@/data/deadlyAssaultScore'

export interface EngineOracleOptions {
  /**
   * 求值场景（r372 独立场景）：oracle 在 `scenario.config` 上装配队伍 / Boss 房间，读 `scenario.calc`
   * 的伤害。调用方（页面 / 运行器 / 测试）经 `withAnalysisScenario` 建场景并负责销毁。
   */
  scenario: AnalysisContext
  /** 全部 Boss 预设（按 bossRoom.bossId 定位该期相位——一期 3 房是 3 个不同 Boss，
   *  单预设只覆盖自己的出场期） */
  bosses: BossPreset[]
  /** 候选池（agentId 列表；含常驻 S 与 A 级——成型号起点的免费人；限定 S 的持有态由 holdings 决定） */
  candidatePool: string[]
  onProgress?: (p: BatchProgress) => void
}

/** 读命中后移到末尾，写超限淘汰最早的一项。null（未收敛）也是有效缓存值。 */
class BoundedLruMap<V> {
  private readonly values = new Map<string, V>()
  evictions = 0

  constructor(private readonly limit: number) {}

  get(key: string): V | undefined {
    const value = this.values.get(key)
    if (value === undefined) return undefined
    this.values.delete(key)
    this.values.set(key, value)
    return value
  }

  set(key: string, value: V): void {
    this.values.delete(key)
    this.values.set(key, value)
    if (this.values.size > this.limit) {
      const oldest = this.values.keys().next().value
      if (oldest !== undefined) this.values.delete(oldest)
      this.evictions++
    }
  }

  get size(): number { return this.values.size }
}

/** 单次规划的容量上界。主位榜每项至多 C(6,2) 支队。 */
export const PLANNER_CANDIDATE_RANKING_CACHE_LIMIT = 32
export const PLANNER_TEAM_SCORE_CACHE_LIMIT = 8192
export const PLANNER_LEAD_RANKING_LIMIT = 512
type Candidate = { team: [string, string, string]; score: number }

/** 每期危局房间数上限（一期 3 房；早期数据不全的期可能更少）。候选队友数按它定。 */
const PLANNER_ROOMS_PER_PERIOD = 3
/** 免费人下限 = 一期满编 3 房不重叠所需人数（freePoolRepresentatives 不足时补代表，第 365 轮）。 */
export const PLANNER_MIN_FREE_MEMBERS = 3 * PLANNER_ROOMS_PER_PERIOD

/** 免费特例 = 赠送 S ∪ A 级特例（CC-272 由 versionTimeline 两个集合派生）；购买清单、入队及代表剪枝共享。 */
const FREE_SPECIAL_AGENT_IDS: ReadonlySet<string> = new Set([...FREE_GIFT_S_AGENT_IDS, ...A_RANK_RELEASE_SPECIAL_IDS])

function isFreePlannerMember(id: string, catalog: ReturnType<typeof useCatalogStore>): boolean {
  const agent = catalog.getAgent(id)
  return !!agent && (FREE_SPECIAL_AGENT_IDS.has(id) || agent.rarity !== 'S' || STANDARD_S_AGENT_IDS.has(id))
}

/**
 * 没抽到限定专武时的固定下位：每职业一件，不逐队搜索。
 * 辅助/击破选自默认下位池里通常最好的一把（2026-09-24 同队丽娜/雅/莱卡恩、无弱点各试几件：
 * 摇篮 R5 615万 > R3 600万 > 阿炮 434万 > 游球 420万；齿轮 687万 > 刀俎 681万）。
 * 游球的暴击要属性克制才触发（引擎按 attributeCounter 闸门；上面无弱点试算仍计入），不作为默认。池外左轮转子单次略高，不据此扩大搜索。
 * 其余职业 = 该职业常驻 S 专武（攻击用硫磺石，不用物理锁定的钢铁肉垫）；没有则一把 A 级。
 * 精炼 5 是非限定音擎，不占限定金。起点就有的专武用 initialTier ≥ 2 表达，不在这里特判。
 */
export const PLANNER_FIXED_LOWER: Record<string, { id: string; mod: number }> = {
  support: { id: '14121', mod: 5 },
  stun: { id: '14110', mod: 5 },
  attack: { id: '14104', mod: 5 },
  anomaly: { id: '14118', mod: 5 },
  rupture: { id: '13019', mod: 5 },
  defense: { id: '13010', mod: 5 },
  sharpen: { id: '13017', mod: 5 },
}
const FALLBACK_LOWER = { id: '13004', mod: 5 }

/**
 * 持有档 → 该人自己的配装。不把队伍金数并成一个池再按主C优先分配
 * （那会让 {雅1,柳3} 和 {雅3,柳1} 装成同一套）。
 * 档位 → 影画 / 精炼查 `PURCHASE_LADDER`（pullPlanner.ts，唯一定义处）；免费成员不走阶梯（0 影画 + 固定下位）。
 * 没买专武（refine 0）或专武不是限定 S 音擎就穿固定下位。
 */
export function holdingStateFor(
  team: [string, string, string],
  holdings: Record<string, number>,
  catalog: ReturnType<typeof useCatalogStore>,
): TeamGoldState {
  const cinemas: [number, number, number] = [0, 0, 0]
  const wengineMods: [number, number, number] = [1, 1, 1]
  const wEngines: [string, string, string] = ['', '', '']
  for (let s = 0; s < 3; s++) {
    const id = team[s]
    const agent = catalog.getAgent(id)
    const limited = !!agent && !isFreePlannerMember(id, catalog)
    const rung = limited ? ladderRung(holdings[id] ?? 0) : null
    const sig = signatureWEngineOf(catalog, id)?.id ?? ''
    cinemas[s] = rung?.cinema ?? 0
    if (rung && rung.refine > 0 && isLimitedSWengineId(sig)) {
      wEngines[s] = sig
      wengineMods[s] = rung.refine
    } else {
      const lower = PLANNER_FIXED_LOWER[agent?.specialty ?? ''] ?? FALLBACK_LOWER
      wEngines[s] = lower.id
      wengineMods[s] = lower.mod
    }
  }
  return { cinemas, wengineMods, wEngines }
}

/** 持有成员过滤：限定 S 未持有不可入队；免费成员资格与免费池同源。 */
function usableMembers(pool: string[], holdings: Record<string, number>, catalog: ReturnType<typeof useCatalogStore>): string[] {
  return pool.filter(id => !!catalog.getAgent(id) && ((holdings[id] ?? 0) > 0 || isFreePlannerMember(id, catalog)))
}

/** 同一次规划内共享。候选查询、主位排名、单队得分分别计数。 */
function createRankings() {
  return {
    rankings: new BoundedLruMap<Candidate[]>(PLANNER_LEAD_RANKING_LIMIT),
    scores: new BoundedLruMap<number | null>(PLANNER_TEAM_SCORE_CACHE_LIMIT),
  }
}

export function createEngineOracle(opts: EngineOracleOptions) {
  return oracleForScene(opts, createRankings())
}

function oracleForScene(opts: EngineOracleOptions, { rankings, scores }: ReturnType<typeof createRankings>) {
  const { config: configStore, calc } = opts.scenario
  const catalog = useCatalogStore()
  const candidatePool = [...new Set(opts.candidatePool)]
  const free = new Set(candidatePool.filter(id => isFreePlannerMember(id, catalog)))
  const bossById = new Map(opts.bosses.map(b => [b.id, b]))
  const queries = new BoundedLruMap<Candidate[]>(PLANNER_CANDIDATE_RANKING_CACHE_LIMIT)
  let evaluations = 0, cacheHits = 0, rankingHits = 0, rankingMisses = 0, teamScoreCacheHits = 0
  /** 逐房间应用 Boss 期相位（一期 3 房 = 3 个不同 Boss；求值前调用） */
  const applyRoomContext = (bossRoom: PlannerBossRoom): boolean => {
    const boss = bossById.get(bossRoom.bossId)
    if (!boss) return false
    const phase = boss.phases.find(p => p.phaseId === bossRoom.phaseId)
    if (!phase) return false
    // CC-342：敌人参数 + 该期关卡固有 buff（第 363 轮前只切敌人，用户现场的 layer-buff: 行泄漏到每一房）
    applyBossRoom(configStore, boss, phase)
    return true
  }
  const applyPeriodContext = (period: PlannerPeriod) => {
    // 期入口预应用首房间（保持 onPeriod 钩子语义；后续房间在 candidates 内按需应用）
    if (period.bosses.length > 0) applyRoomContext(period.bosses[0])
  }

  const oracle: TeamOracle = {
    candidates(room, holdings) {
      const roomKey = [room.phaseId, room.bossId, room.hp > 0 ? room.hp : 1].join('|')
      const queryKey = roomKey + '|' + candidatePool.map(id => holdings[id] ?? 0).join(',')
      const cached = queries.get(queryKey)
      if (cached) { cacheHits++; return cached }
      const members = usableMembers(candidatePool, holdings, catalog)
      const results: Candidate[] = []
      if (members.length >= 3 && applyRoomContext(room)) {
        const order = [...members].sort((a, b) => (holdings[b] ?? 0) - (holdings[a] ?? 0))
        const sig = (id: string) => id + ':' + (free.has(id) ? 0 : holdings[id] ?? 0)
        for (const lead of members) {
          // 基线按当前持有档排序后才取前六个队友。键保留这六人的顺序及配装档，
          // 其余人的变动可复用整段排名。并列时仍按主位池序、队友枚举序取第一解。
          const mates = order.filter(id => id !== lead && teamStunOk([lead, id], catalog)).slice(0, 2 * PLANNER_ROOMS_PER_PERIOD)
          const key = roomKey + '|' + [lead, ...mates].map(sig).join(',')
          let rows = rankings.get(key)
          if (rows) { rankingHits++ } else {
            rankingMisses++
            rows = []
            for (let a = 0; a < mates.length; a++) for (let b = a + 1; b < mates.length; b++) {
              const team: Candidate['team'] = [lead, mates[a], mates[b]]
              if (!teamStunOk(team, catalog)) continue
              const teamKey = roomKey + '|' + team.map(sig).join(',')
              let score = scores.get(teamKey)
              if (score === undefined) {
                applyTeamToStore(configStore, team, holdingStateFor(team, holdings, catalog))
                evaluations++
                score = calc.resourceResult.value?.convergence.outerExit === 'maxIter' ? null
                  : scoreForDamageRatio(calc.teamTotalDamage.value / (room.hp > 0 ? room.hp : 1))
                scores.set(teamKey, score)
              } else { teamScoreCacheHits++ }
              if (score !== null) rows.push({ team, score })
            }
            rows.sort((a, b) => b.score - a.score)
            rankings.set(key, rows)
          }
          results.push(...rows)
        }
        results.sort((a, b) => b.score - a.score)
      }
      queries.set(queryKey, results)
      return results
    },
  }
  return { oracle, applyPeriodContext, stats: () => ({
    evaluations, cacheHits, rankingHits, rankingMisses, teamScoreCacheHits,
    cacheSize: queries.size + rankings.size + scores.size,
    candidateRankingEntries: queries.size, leadRankingEntries: rankings.size, teamScoreEntries: scores.size,
    candidateRankingEvictions: queries.evictions, leadRankingEvictions: rankings.evictions, teamScoreEvictions: scores.evictions,
  }) }
}

// ========== 期轴构造（boss-presets → PlannerPeriod；只取有预设的房间） ==========

import { AGENT_RELEASE_NODE, A_RANK_RELEASE_SPECIAL_IDS, FREE_GIFT_S_AGENT_IDS, VERSION_NODES, nodeIndexOf } from '@/data/versionTimeline'

/**
 * 危局期数轴 → 规划器期轴：每期 = defense 模式的 phases 按 phaseId 聚合（同 buildPeriodAxis
 * 的归期口径，但保留 hp 供分数函数）。排除测试服版本；只收 Boss 有预设的房间。
 */
export function buildPlannerPeriods(
  bosses: BossPreset[],
  opts: { testServerVersions?: Set<string> } = {},
): PlannerPeriod[] {
  interface Draft {
    id: string
    label: string
    date: string
    rooms: Map<string, { bossId: string; bossName: string; hp: number }>
  }
  const map = new Map<string, Draft>()
  for (const b of bosses) {
    for (const ph of b.phases) {
      if (ph.modeType !== 'defense' || !ph.begin) continue
      if (opts.testServerVersions?.has(ph.version)) continue
      let d = map.get(ph.phaseId)
      if (!d) {
        d = { id: ph.phaseId, label: ph.label, date: ph.begin.slice(0, 10), rooms: new Map() }
        map.set(ph.phaseId, d)
      }
      if (!d.rooms.has(b.id)) d.rooms.set(b.id, { bossId: b.id, bossName: b.name, hp: ph.hp })
    }
  }
  return [...map.values()]
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    .map(d => ({
      id: d.id,
      label: d.label,
      date: d.date,
      bosses: [...d.rooms.values()].map(r => ({
        bossId: r.bossId,
        phaseId: d.id,
        bossName: r.bossName,
        hp: r.hp,
      })),
    }))
}

/**
 * 规划器收入日历：每个版本的开始日（VERSION_NODES 里该版本的第一个节点，升序）。
 * 不排除测试服版本——收入按日历发，期轴已排除测试服期，测试服版本开始日之后没有期，不影响发放。
 */
export function plannerVersionStartDates(): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const n of VERSION_NODES) {
    if (seen.has(n.version)) continue
    seen.add(n.version)
    out.push(n.date)
  }
  return out.sort()
}

/** 测试服版本集合（同 Chart 1 口径：note 含「测试服」的 VERSION_NODES） */
export function plannerTestServerVersions(): Set<string> {
  return new Set(VERSION_NODES.filter(n => (n.note ?? '').includes('测试服')).map(n => n.version))
}

// ========== 集成编排：快照/恢复 + 起点预设 + VCG（异步版，带进度与让出） ==========

import { computeCardValuesVcg, planPullStrategy, type CardValueVcg, type PlannerCard, type PlannerOptions, type PlannerResult, type StartPresetKind } from '@/composables/pullPlanner'
import { improveWithLns, planWithLns, type LnsStats } from '@/composables/pullPlannerLns'
import { PLANNER_FILM_PER_VERSION } from '@/data/filmEconomy'

export interface PlannerCardPresetMeta {
  /** 自选持有编辑器的逐卡选项；档位数与文案统一派生自购买阶梯。 */
  tierOptions: Array<{ value: number; label: string }>
}
export type PlannerCardWithPresetMeta = PlannerCard & { presetMeta: PlannerCardPresetMeta }
const PLANNER_TIER_OPTIONS: PlannerCardPresetMeta['tierOptions'] = [
  { value: 0, label: '未持有' },
  ...PURCHASE_LADDER.map((rung, index) => ({ value: index + 1, label: rung.label })),
]

/** 起点预设 → 卡清单（窗口 = [首 UP 节点日期, 下一个卡池节点日期)，复刻不建模）：
 * - fresh：无任何限定（起点前实装的卡也 0 持有，全部待抽）
 * - established：常驻 S + A 免费可用（freeMemberPool），0 限定
 * - custom：用户传入 holdings 映射（起点即持有的档位）。 */
export function buildPlannerCards(
  preset: StartPresetKind,
  startDate: string,
  customHoldings: Record<string, number> = {},
): PlannerCardWithPresetMeta[] {
  void startDate // 窗口日期来自版本节点；起点只影响规划期过滤（runPullPlanner 内做）
  const catalog = useCatalogStore()
  const out: PlannerCardWithPresetMeta[] = []
  for (const [agentId, nodeId] of Object.entries(AGENT_RELEASE_NODE)) {
    const idx = nodeIndexOf(nodeId)
    const date = VERSION_NODES[idx]?.date
    if (!date) continue
    // 窗口终止 = 下一个卡池节点（上半 → 下半 → 下个版本上半，约 21 天；下半日期是近似值，见 versionTimeline 头注释）
    const windowEnd = VERSION_NODES[idx + 1]?.date ?? null
    if (STANDARD_S_AGENT_IDS.has(agentId)) continue // 常驻 S 非抽卡对象（免费）
    if (FREE_SPECIAL_AGENT_IDS.has(agentId)) continue // 潘引壶/佩洛伊斯永久免费，不受购买窗口限制
    // 无专武归属的角色不发卡（测试口径「补数据，或让阶梯按卡过滤」）：阶梯的专武档会花钱
    // 却不改配装。2026-10-24 首例 = 1601/1661 (Test1) 占位包（raw 无专武数据），正式包补录后自动回卡池。
    if (!catalog.displayWEngines.some(w => w.ownerAgentId === agentId)) continue
    let initialTier = 0
    if (preset === 'custom') initialTier = customHoldings[agentId] ?? 0
    out.push({
      agentId,
      windowStart: date,
      windowEnd,
      presetMeta: { tierOptions: PLANNER_TIER_OPTIONS },
      ...(initialTier ? { initialTier } : {}),
    })
  }
  return out
}

/** 免费人池（常驻 S + A 级 + 赠送）：成型号起点永远可用的组队成员 */
export function freeMemberPool(allAgentIds: string[], catalog: ReturnType<typeof useCatalogStore>): string[] {
  return allAgentIds.filter(id => isFreePlannerMember(id, catalog))
}

/**
 * 免费池精筛（性能剪枝）：每职业保留 N 名代表（限定 S 与特例不裁）；总数不足 `PLANNER_MIN_FREE_MEMBERS` 时按职业轮转补足。
 * 免费人是「凑 9 人」的底座而非强度来源——C(池,3) 是引擎求值量的主控项：
 * 20 免费全量 = C(20+窗口卡,3) ≈ 1330+ 队 × ~70ms ≈ 92s/持有集（实测）；
 * 每职业留 2 = ~10 人 + 窗口卡 ≈ C(14,3) = 364 队 ≈ 25s/持有集。
 * 职业代表选择 = 稀有度高者优先（S 常驻 > A），同稀有度按 id 稳定。
 */
export function freePoolRepresentatives(
  allAgentIds: string[],
  catalog: ReturnType<typeof useCatalogStore>,
  perSpecialty: number,
): string[] {
  const free = freeMemberPool(allAgentIds, catalog)
  if (perSpecialty <= 0) return free
  const bySpec = new Map<string, string[]>()
  for (const id of free) {
    if (FREE_SPECIAL_AGENT_IDS.has(id)) continue // 免费特例不参与职业配额竞争
    const spec = catalog.getAgent(id)?.specialty ?? 'unknown'
    const arr = bySpec.get(spec) ?? []
    arr.push(id)
    bySpec.set(spec, arr)
  }
  const specials = free.filter(id => FREE_SPECIAL_AGENT_IDS.has(id))
  const lists = [...bySpec.values()]
  const out: string[] = []
  for (const arr of lists) {
    arr.sort((a, b) => {
      const ra = catalog.getAgent(a)?.rarity ?? 'A'
      const rb = catalog.getAgent(b)?.rarity ?? 'A'
      if (ra !== rb) return rb.localeCompare(ra) // S 在前
      return a.localeCompare(b)
    })
    out.push(...arr.slice(0, perSpecialty))
  }
  // 下限：免费人（起点不持有任何限定也能上场的人）至少要凑满一期 3 房 × 3 人。arena-D 第 365 轮：每职业 1 名
  // 时只有 8 人（5 职业代表 + 3 特例）⇒ 0 持有的持有集**第 3 房恒为 0 分**，第一张买到的卡不论强弱都白得一整房分
  // （规划与 VCG 归因都被这个假边际值带偏）。不够时按职业轮转补下一名代表，直到够数或免费池用尽。
  for (let k = perSpecialty; out.length + specials.length < PLANNER_MIN_FREE_MEMBERS; k++) {
    let added = false
    for (const arr of lists) {
      if (out.length + specials.length >= PLANNER_MIN_FREE_MEMBERS) break
      if (k < arr.length) { out.push(arr[k]); added = true }
    }
    if (!added) break
  }
  return [...out, ...specials]
}

export interface PlannerRunOptions extends BatchTaskOptions {
  /** 求值场景（r372 独立场景）：整次规划（beam 逐期 + VCG 重规划）只在 `scenario.config` 上改写 */
  scenario: AnalysisContext
  /** 期轴数据源：全部 Boss 预设（期轴聚合需要；oracle 求值用 boss 单预设） */
  allBosses: BossPreset[]
  boss: BossPreset
  /** 全部可选角色 id（catalog displayAgents；免费池从中过滤） */
  allAgentIds: string[]
  preset: StartPresetKind
  customHoldings?: Record<string, number>
  startDate: string
  /** 规划期数上限（默认全部；截短用于快速预览/测试） */
  maxPeriods?: number
  initialBank?: number
  filmPerVersion?: number
  beamWidth?: number
  /** 是否跑 VCG 归因（贵：每卡一次重规划；默认 false） */
  withVcg?: boolean
  /**
   * 只给这些 agentId 发卡（缺省 = 卡池全部）。
   *
   * 用途 = 六维图「价值性价比」轴的**每卡本地窗口**（`agentProfilesGen#collectValuePerCard`）：
   * VCG 值只对「最优策略真的掏钱买下的卡」有定义（没买 ⇒ spentInPlan 0 ⇒ 每万菲林无分母），
   * 而一次规划预算只够买少数卡 ⇒「一次规划覆盖全库」在数学上不成立。逐卡拿值的唯一办法是
   * 每次规划只带一张卡：此时没有竞争，值 = 这张卡自己的边际贡献（口径变窄，见生成器头注释）。
   *
   * 与窗口过滤的关系：inWindow 照常生效，**不**在这里放宽——首 UP 早于期轴起点的卡仍然
   * 买不到（值恒 null），因为「首 UP 窗口唯一可购、复刻不建模」是 planner 的口径，
   * 不为凑数据而改（改了等于给出一个现实中不可执行的购买机会）。
   */
  onlyAgents?: readonly string[]
  /**
   * 是否在 beam 之后跑 DC-LNS 精修（`pullPlannerLns`；默认 false）。
   *
   * 为什么默认关：精修的代价是 **oracle 求值次数**（每次 ~30ms），收益随队伍/期数变化——
   * 与 `loadoutOptimizer` 同一档（显式触发、可取消）。预算由下面两个字段控制，
   * 缺省 24 轮 × 2000 节点是上界，实际远小于（支配剪枝 + 同键缓存命中）。
   */
  withLns?: boolean
  /** DC-LNS 轮数上限与节点预算不做成入口旋钮：页面上没人会按队伍调它（死选项 = 契约谎报），要调就改 `pullPlannerLns` 模块常量并重跑判据 */
  /** 免费池每职业代表数（性能剪枝；0 = 全量免费池。默认 1——池越大 beam 每个持有集的 C(池,3) 求值越贵，实测 2 已分钟级） */
  freePoolPerSpecialty?: number
}

export interface PlannerRunResult {
  plan: PlannerResult
  /** 精修前的 beam 解（`withLns` 时保留，便于页面展示「beam → LNS」的增益；否则与 plan 同值） */
  basePlan: PlannerResult
  /** VCG 价值（withVcg 时） */
  values: CardValueVcg[]
  /** DC-LNS 统计（`withLns` 时；缺省 undefined） */
  lns?: LnsStats
  stats: ReturnType<ReturnType<typeof createEngineOracle>['stats']> & { durationMs: number }
}

/**
 * 引擎版规划主入口（异步）：在调用方给的独立场景上构造卡清单与免费池、beam 规划、
 * 可选 VCG 归因。VCG 每卡重规划复用同一 oracle 缓存（禁卡只影响持有集键，
 * 大部分 (phaseId × holdings) 键命中缓存，实测增量远小于首次规划）。
 */
export async function runPullPlanner(opts: PlannerRunOptions, rankings = createRankings()): Promise<PlannerRunResult> {
  // r372：在调用方给的独立场景（opts.scenario）上求值——改写只落在场景里，跑完无需恢复
  // （原 CC-278 的 snapshotStore / restoreStore 已删）；beam 逐期 yield 期间 UI 也看不到中间态
  // （旧路径下页面会为每个中间态重算）。
  const catalog = useCatalogStore()
  const t0 = Date.now()
  const report = batchReporter(opts)
  const allCards = buildPlannerCards(opts.preset, opts.startDate, opts.customHoldings ?? {})
  const periods = buildPlannerPeriods(opts.allBosses, { testServerVersions: plannerTestServerVersions() })
    .filter(p => p.date >= opts.startDate)
  const trimmed = opts.maxPeriods ? periods.slice(0, opts.maxPeriods) : periods
  // 候选池 = 免费人 + **窗口与规划期相交**的限定 S（窗口早于起点的卡要么起点已持有
  // （custom initialTier）、要么窗口已过永远买不到——不进池可把 C(池,3) 从数千砍到
  // 数百，这是引擎求值量的决定性剪枝；VCG 归因同池（窗口外卡价值恒 0））
  const lastDate = trimmed.length > 0 ? trimmed[trimmed.length - 1].date : opts.startDate
  const inWindow = (c: { windowStart: string; initialTier?: number }) =>
    (c.initialTier ?? 0) > 0 || (c.windowStart >= opts.startDate && c.windowStart <= lastDate)
  // 单卡窗口（value 轴）：先把卡池收窄到指定的那几张，再过窗口——两种顺序结果等价（先收窄只是少扫几行）。
  // 窗口过滤**不**为凑数据放宽：首 UP 窗口唯一可购是 planner 的口径（复刻不建模）。
  const only = opts.onlyAgents && opts.onlyAgents.length > 0 ? new Set(opts.onlyAgents) : null
  const cards = (only ? allCards.filter(c => only.has(c.agentId)) : allCards).filter(inWindow)
  const free = freePoolRepresentatives(opts.allAgentIds, catalog, opts.freePoolPerSpecialty ?? 1)
  const pool = [...new Set([...free, ...cards.map(c => c.agentId)])]
  const engine = oracleForScene({
    scenario: opts.scenario,
    bosses: opts.allBosses,
    candidatePool: pool,
  }, rankings)
  const plannerOpts: PlannerOptions = {
    cards,
    periods: trimmed,
    startDate: opts.startDate,
    initialBank: opts.initialBank ?? 0,
    filmPerVersion: opts.filmPerVersion ?? PLANNER_FILM_PER_VERSION,
    versionStartDates: plannerVersionStartDates(),
    beamWidth: opts.beamWidth ?? 6,
    oracle: engine.oracle,
    onPeriod: engine.applyPeriodContext,
    // 只由 VCG 走的进度通道（beam / LNS 各自覆盖了 onProgress）；区间 = 残下的尾段
    onProgress: p => report(vcgStart + p.pct * (1 - vcgStart), p.text),
    control: opts.control,
  }
  // 进度分段（只为进度条不倒退，不是精度承诺）：beam 0~0.55，LNS 0.55~0.75，VCG 0.75~1
  const beamEnd = 0.55
  const lnsEnd = opts.withLns ? 0.75 : beamEnd
  const vcgStart = lnsEnd
  const basePlan = planPullStrategy({
    ...plannerOpts,
    onProgress: p => report(p.pct * beamEnd, p.text),
  })
  let plan = basePlan
  let lnsStats: LnsStats | undefined
  if (opts.withLns) {
    report(beamEnd, 'DC-LNS 精修（依赖引导大邻域搜索）…')
    await new Promise(r => setTimeout(r, 0))
    const refined = improveWithLns(plannerOpts, basePlan, {
      control: opts.control,
      onProgress: p => report(beamEnd + p.pct * (lnsEnd - beamEnd), p.text),
    })
    plan = refined.plan
    lnsStats = refined.stats
  }
  let values: CardValueVcg[] = []
  if (opts.withVcg) {
    report(vcgStart, 'VCG 反事实归因…')
    await new Promise(r => setTimeout(r, 0))
    // 精修器同强度传给反事实：否则「带卡 vs 不带卡」混进搜索强度差（见该参数注释）
    const refine = opts.withLns
      ? (restricted: PlannerOptions): PlannerResult => planWithLns(restricted, { control: opts.control }).plan
      : undefined
    values = computeCardValuesVcg(plannerOpts, plan, refine)
    report(1, '完成')
  }
  const stats = engine.stats()
  return { plan, basePlan, values, lns: lnsStats, stats: { ...stats, durationMs: Date.now() - t0 } }
}

/** 页面持有一份精确排名。输入变化同步换代，进行中的规划继续用自己的旧表。 */
export function usePullPlannerRunner(source: EvalConfig, bosses: () => BossPreset[]) {
  const catalog = useCatalogStore()
  let generation = createRankings()
  const invalidate = () => { generation = createRankings() }
  // 与引擎 memo 一致，目录及融合规则按身份替换。配置和房间数据允许逐字段改写。
  watch([() => source.$state, bosses], invalidate, { deep: true, flush: 'sync' })
  watch([() => catalog.catalog, () => catalog.teammateBuffGroups, () => catalog.buildRecommendations,
    () => catalog.ready, () => catalog.teammateBuffsReady, activeRowFusionRulesSnapshot], invalidate, { flush: 'sync' })
  return (options: Omit<PlannerRunOptions, 'scenario' | 'allBosses'>) => {
    const rankings = generation
    return withAnalysisScenario(scenario => runPullPlanner({ ...options, scenario, allBosses: bosses() }, rankings), source)
  }
}
