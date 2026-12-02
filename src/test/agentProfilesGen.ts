/**
 * 六维静态产物生成器（**引擎侧**，只由 `scripts/gen-agent-profiles.mjs` 调用；不进运行时 bundle）。
 *
 * 用户口径（2026-11-12）：
 * >「其他的都是比 01 标准情况就行，而且是静态值不用现场算」
 * >「通常每一场 buff 只能上一个队来打最高分，拿这个当他的环境实际增量」
 *
 * 所以产物一次生成、页面只读。四个引擎维度各自的口径（**写进产物 note，读者不必猜**）：
 *
 * | 维度 | 怎么量的 |
 * |---|---|
 * | attribute | 该角色单人在 01 标准配装（0 命 + 推荐音擎 1 精 + 推荐驱动盘）下的**伤害属性区**（`damageSourceTotals.attrRegion`）= 总伤害 ÷ (总倍率/100) |
 * | environment | 按归档「房间」取**顶分那支队**（一个 buff 只喂最高分队），把该期 `layerBuffs` 开/关各算一次，相对增量 % 记给该队三名成员；角色环境值 = 其出场各房间增量的均值 |
 * | gold | 固定失衡次数（静态口径）下逐级命座分析的**每万菲林收益均值**（`cinemaFilmCostOf#per10kFilmMeanPct`） |
 * | value | **每卡本地窗口**：起点 = 该卡首 UP 日、取其后 4 期、卡池只放这一张，DC-LNS 精修 + VCG 反事实后的**每万菲林价值**（`cardValuePer10kFilm`）。逐卡而不是一次跑全库的理由见 `collectValuePerCard` 头注释 |
 *
 * ⚠ 本模块**不发明队伍**：attribute 是单人、environment 用归档顶分队、gold 在单人 01 上跑、value 用规划器的免费池——
 * 全部是既有数据/既有入口，口径可追溯到文档。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { useCatalogStore } from '@/stores/catalog'
import { createAnalysisScenario, withAnalysisScenario, type AnalysisContext } from '@/composables/analysisScenario'
import { applyTeamToStore } from '@/composables/teamCompare'
import { applyBossRoom, applyBossLayerBuffs } from '@/composables/bossRoom'
import { analyzeCinemaUplift } from '@/composables/cinemaUplift'
import { cinemaFilmCostOf } from '@/composables/cinemaUpliftCost'
import { buildPlannerCards, buildPlannerPeriods, plannerTestServerVersions, runPullPlanner } from '@/composables/pullPlannerEngine'
import { cardValuePer10kFilm } from '@/composables/pullPlanner'
import { matchBossPreset } from '@/composables/runArchiveImport'
import { STANDARD_S_AGENT_IDS } from '@/data/standardMultiplierTable'
import { FREE_GIFT_S_AGENT_IDS } from '@/data/versionTimeline'
import type { AgentProfileFile } from '@/composables/agentProfile'
import type { TeamPreset } from '@/types/teamPreset'
import type { BossPreset } from '@/types/bossPreset'

/** 生成器可选维度（= agentProfile 的 GENERATED_DIMENSIONS） */
export type GenDimension = 'attribute' | 'environment' | 'gold' | 'value'

export interface GenerateOptions {
  /** 仓库根（默认 process.cwd()） */
  root?: string
  /**
   * 要生成的维度：缺省 = **全部四个**；**显式传空数组 = 什么都不算**（只并入 absorb 的分片）。
   * 缺省与空数组必须可区分——否则「只并分片」会退化成全量重跑。
   */
  dims?: readonly GenDimension[]
  /** 只生成这些 agentId（缺省 = 全部可玩角色） */
  agents?: readonly string[]
  /** 只重算并覆盖这些维度，其余维沿用既有产物（增量迭代用） */
  merge?: boolean
  /** 输出路径（缺省 public/static/agent-profiles.json；分片生成时各写各的临时文件） */
  outPath?: string
  /**
   * 额外并入的产物文件（分片结果，按 agentId 逐维覆盖）。
   *
   * 为什么需要分片：value 维是**每卡一次完整规划**（实测 247s/卡，见 collectValuePerCard），
   * 串行 36 卡是 2.5 小时；16 核机器上按卡分 6 片并行 ≈ 25 分钟。分片结果只写各自的临时文件
   *（--out），再由一次 --absorb 合并落盘，避免多进程 read-modify-write 互相覆盖。
   */
  absorb?: readonly string[]
}

/**
 * value 维的窗口参数（与 Chart 6 实测口径一致，见 pullPlannerLns 头注释）。
 * 起点不再是固定日期——**起点 = 该卡自己的首 UP 日**（每卡本地窗口，见 collectValuePerCard 头注释）。
 */
const VALUE_INITIAL_BANK = 30000
const VALUE_MAX_PERIODS = 4

/**
 * 静态产物落盘前的采集结果（agentId → 各维原始量）。
 * ⚠ `null` = 没量到（不是 0）：页面据此显示「待生成」，绝不把缺席画成最弱。
 */
type Collected = Map<string, Partial<Record<GenDimension, number | null>>>

/** 把 node 的 fetch 指向本仓库 `public/static`（store 的加载入口全部走 fetch，不另开通道） */
function installFetchStub(root: string): void {
  const g = globalThis as unknown as { fetch: (input: unknown) => Promise<unknown> }
  g.fetch = async (input: unknown) => {
    const url = String(input)
    const name = url.split('/static/')[1]?.split('?')[0] ?? ''
    if (!name) throw new Error('[gen-agent-profiles] 非静态资源请求：' + url)
    const text = readFileSync(join(root, 'public/static', name), 'utf8')
    return { ok: true, status: 200, json: async () => JSON.parse(text), text: async () => text }
  }
}

/** 最小 TeamPreset（applyTeamToStore 只读 team / wEngines / interactions 等可选字段） */
function presetOf(ids: readonly string[]): TeamPreset {
  return {
    id: 'gen-agent-profiles',
    name: 'gen',
    group: '',
    subgroup: '',
    team: [ids[0] ?? '', ids[1] ?? '', ids[2] ?? ''] as [string, string, string],
  } as unknown as TeamPreset
}

/** 单人 01 标准配装（0 命 / 推荐音擎 1 精 / 推荐驱动盘由 setAgent 应用） */
function applySolo01(
  config: AnalysisContext['config'],
  agentId: string,
): void {
  applyTeamToStore(config, presetOf([agentId]))
}

/** attribute：单人 01 的伤害属性区 */
function collectAttribute(
  config: AnalysisContext['config'],
  calc: AnalysisContext['calc'],
  agentIds: readonly string[],
  out: Collected,
): void {
  config.applyDefaultEnemy()
  for (const agentId of agentIds) {
    applySolo01(config, agentId)
    if (!config.team[0]?.agentId) continue
    const totals = calc.damageSourceTotals.value
    const raw = totals && Number.isFinite(totals.attrRegion) && totals.attrRegion > 0 ? totals.attrRegion : null
    bump(out, agentId, 'attribute', raw)
  }
}

/** gold：固定失衡次数下的逐级命座每万菲林收益均值 */
async function collectGold(
  config: AnalysisContext['config'],
  calc: AnalysisContext['calc'],
  agentIds: readonly string[],
  out: Collected,
): Promise<void> {
  config.applyDefaultEnemy()
  for (const agentId of agentIds) {
    applySolo01(config, agentId)
    if (!config.team[0]?.agentId) continue
    const lock = calc.stunPoolResult.value?.stunCount ?? 0
    const rows = await analyzeCinemaUplift(
      { config, calc } as never,
      { targetStunCount: lock, slots: [0], maxLevel: 6, freeform: true },
    )
    const entries = rows[0]?.entries ?? []
    if (entries.length === 0) {
      bump(out, agentId, 'gold', null)
      continue
    }
    const summary = cinemaFilmCostOf(entries, 0)
    const raw = summary.per10kFilmMeanPct
    bump(out, agentId, 'gold', raw !== null && Number.isFinite(raw) ? raw : null)
  }
}

/** environment：归档顶分队在「该房间 layerBuffs 开/关」下的相对增量 */
function collectEnvironment(
  config: AnalysisContext['config'],
  calc: AnalysisContext['calc'],
  bosses: readonly BossPreset[],
  archive: {
    runs?: ReadonlyArray<{ targetId: string; seasonId: string; score: number; bossKilled: boolean; team: ReadonlyArray<{ agentId: string }> }>
    rooms?: Record<string, { seasonStart?: string }>
    seasons?: Record<string, { start?: string }>
  },
  out: Collected,
  limit: number,
): { rooms: number; used: number } {
  // 每房间取顶分击杀 run（= 「一个 buff 只喂最高分队」里的那支队）
  const best = new Map<string, { score: number; team: string[] }>()
  for (const run of archive.runs ?? []) {
    if (!run.bossKilled) continue
    if (!Array.isArray(run.team) || run.team.length !== 3) continue
    if (run.team.some(m => !m?.agentId)) continue
    const cur = best.get(run.targetId)
    if (cur && run.score <= cur.score) continue
    best.set(run.targetId, { score: run.score, team: run.team.map(m => String(m.agentId)) })
  }
  const sums = new Map<string, { total: number; n: number }>()
  let used = 0
  let roomCount = 0
  for (const [targetId, top] of best) {
    if (used >= limit) break
    const room = archive.rooms?.[targetId]
    if (!room) continue
    roomCount++
    const seasonStart = room.seasonStart ?? archive.seasons?.[Object.keys(archive.seasons ?? {})[0] ?? '']?.start
    const matched = matchBossPreset(room as never, bosses as never, seasonStart)
    if (!matched?.presetId || !matched.phaseId) continue
    const boss = bosses.find(b => b.id === matched.presetId)
    const phase = boss?.phases.find(p => p.phaseId === matched.phaseId)
    if (!boss || !phase) continue
    if (!(phase.layerBuffs?.length ?? 0)) continue
    applyTeamToStore(config, presetOf(top.team))
    applyBossRoom(config, boss, phase)
    const withBuff = calc.teamTotalDamage.value
    applyBossLayerBuffs(config, boss, { phaseId: phase.phaseId, layerBuffs: [] })
    const without = calc.teamTotalDamage.value
    if (!(without > 0) || !(withBuff > 0)) continue
    const inc = (withBuff / without - 1) * 100
    if (!Number.isFinite(inc)) continue
    used++
    for (const agentId of top.team) {
      const s = sums.get(agentId) ?? { total: 0, n: 0 }
      s.total += inc
      s.n += 1
      sums.set(agentId, s)
    }
  }
  for (const [agentId, s] of sums) bump(out, agentId, 'environment', s.n > 0 ? s.total / s.n : null)
  return { rooms: roomCount, used }
}

/**
 * value：**每卡本地窗口**的每万菲林价值（2026-11-16 口径修正）。
 *
 * 旧口径 = 一次规划（固定起点 2026-06-17 / 4 期）跑全库，取 VCG 值。实测只有 **2 个样本**
 *（1571 / 1581）：VCG 值只对「最优策略真的掏钱买下的卡」有定义（没买 ⇒ spentInPlan 0 ⇒
 * 每万菲林没有分母），而一次 4 期规划的预算只够买 2~3 张 ⇒「一次规划覆盖全库」在数学上不成立；
 * 窗口还锁死在 3.0 上半，更早的角色永久不可能有值。拿这 2 个点当标尺排名会误导（交接 §3.1）。
 *
 * 现口径 = 逐卡开自己的窗口：起点 = 该卡首 UP 日，取其后 4 期；卡池只放这一张
 *（PlannerRunOptions#onlyAgents），免费池当队友。测的是「在这张卡自己的时代买它，每万菲林换多少分」。
 *
 * 于是：
 * - 覆盖 = 首 UP 窗口与**期轴**（defense 相位、排除测试服版本）有交集的卡；2026-12-03 实测 27/46；
 *   其余 17 张已测 null（8 张早于期轴起点 2024-12-20、6 张只有测试服期 3.2~3.4、1 张 13 天短池恰好跨过期轴，
 *   2 张窗口内有期但最优策略没买），新增的卡芙卡(1651)与塞西莉亚(1671)尚未生成 value，单列待生成；
 * - 每张卡的条件集相同（都只有自己可购）⇒ 跨卡可比；但**不是**「和别的卡抢预算时谁更值」，
 *   那个问题要一次覆盖全时代的规划（小时级），且答案取决于起点持有集；
 * - 三态纪律：买得下但分数零增益 ⇒ 0（有意义的读数）；窗口内根本没有期 ⇒ null（不可测）。
 *
 * 诚实边界（同时写进产物 note）：
 * ① 免费池按**当前全库**取（无实装日期过滤）⇒ 早期窗口里的队友可能「来自未来」；
 * ② beam2 + 4 期是近似解：searchInconsistent（rawGap < 0）由 cardValuePer10kFilm 转 null，不吞。
 */
async function collectValuePerCard(
  scenario: AnalysisContext,
  allBosses: BossPreset[],
  /** 要测的卡（agent 白名单；探查时用 --agents 收窄） */
  cardAgents: readonly string[],
  /** 免费池来源（**全库**可玩角色；即便只测一张卡也不收窄，否则队友池跟着变，跨卡不可比） */
  allAgentIds: readonly string[],
  out: Collected,
): Promise<{ measured: number; untestable: string[] }> {
  const boss = allBosses.find(b => b.phases.length > 0)
  if (!boss) return { measured: 0, untestable: [] }
  const periods = buildPlannerPeriods(allBosses, { testServerVersions: plannerTestServerVersions() })
  // 卡与窗口读规划器同一张表（buildPlannerCards），不在这里另建一份窗口口径
  const cards = buildPlannerCards('established', periods[0]?.date ?? '2000-01-01')
    .filter(c => cardAgents.includes(c.agentId))
  const untestable: string[] = []
  let measured = 0
  for (const card of cards) {
    // 可测判据 = 首 UP 窗口内至少有一期：没有期，这次购买在期轴上从不存在，
    // 算出来的「值」只能来自搜索噪声 ⇒ 明确 null（不是 0）
    const buyable = periods.some(p => p.date >= card.windowStart && (card.windowEnd === null || p.date < card.windowEnd))
    if (!buyable) {
      untestable.push(card.agentId)
      bump(out, card.agentId, 'value', null)
      continue
    }
    const t0 = Date.now()
    const res = await runPullPlanner({
      scenario,
      allBosses,
      boss,
      allAgentIds: [...allAgentIds],
      preset: 'established',
      startDate: card.windowStart,
      initialBank: VALUE_INITIAL_BANK,
      maxPeriods: VALUE_MAX_PERIODS,
      beamWidth: 2,
      withVcg: true,
      withLns: true,
      onlyAgents: [card.agentId],
    })
    const v = res.values.find(x => x.agentId === card.agentId)
    const per = v ? cardValuePer10kFilm(v) : null
    const ok = per !== null && Number.isFinite(per)
    bump(out, card.agentId, 'value', ok ? per : null)
    if (ok) measured++
    // 逐卡进度行：可购卡 × 分钟级（单卡 100~807s），没有进度行就分不清「慢」和「卡死」（脚本只打印最后一行）。
    // 诊断字段一起打：null 有两类成因（没买 / 搜索不自洽 rawGap<0），不打出来就分不清是哪一类。
    const diag = v
      ? 'spent=' + v.spentInPlan + ' tier=' + v.tierInPlan + ' rawGap=' + v.rawGap.toFixed(1) + (v.searchInconsistent ? ' ⚠搜索不自洽' : '')
      : '无 VCG 行'
    console.log('[value] ' + card.agentId + ' @' + card.windowStart + ' → ' + (ok ? per.toFixed(1) : 'null') + '（' + Math.round((Date.now() - t0) / 1000) + 's，' + diag + '）')
  }
  return { measured, untestable }
}


function bump(out: Collected, agentId: string, dim: GenDimension, raw: number | null): void {
  const cur = out.get(agentId) ?? {}
  cur[dim] = raw
  out.set(agentId, cur)
}

/** 读既有产物（增量生成时保留未重算的维度） */
function readExisting(path: string): AgentProfileFile | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as AgentProfileFile
  } catch {
    return null
  }
}

/**
 * 主入口：跑引擎 → 合并既有产物 → 紧凑落盘 `public/static/agent-profiles.json`。
 * 返回一行摘要（脚本直接打印）。
 */
export async function generateAgentProfiles(opts: GenerateOptions = {}): Promise<string> {
  const root = opts.root ?? process.cwd()
  // 缺省 = 全量四维；**显式空数组 = 只并入分片，不跑引擎**（见 GenerateOptions.dims）
  const dims = opts.dims === undefined
    ? (['attribute', 'environment', 'gold', 'value'] as GenDimension[])
    : [...opts.dims]
  const outPath = opts.outPath ?? join(root, 'public/static/agent-profiles.json')
  installFetchStub(root)
  setActivePinia(createPinia())

  const catalog = useCatalogStore()
  await catalog.load()
  await catalog.loadTeammateBuffs()
  await catalog.loadBuildRecommendations()
  await catalog.loadBossPresets()
  await catalog.loadRunArchive()

  const allAgents = (catalog.catalog?.agents ?? []).filter(a => !a.isTeammateOnly)
  const playable = allAgents.map(a => String(a.id))
  const agentIds = opts.agents && opts.agents.length > 0 ? opts.agents.filter(id => playable.includes(id)) : playable
  const bosses = (catalog.bossPresetFile?.bosses ?? []) as BossPreset[]
  const archive = catalog.runArchiveFile ?? {}

  const scenario = createAnalysisScenario()
  const collected: Collected = new Map()
  const stats: string[] = []
  try {
    if (dims.includes('attribute')) {
      collectAttribute(scenario.config, scenario.calc, agentIds, collected)
      stats.push('attribute=' + countOf(collected, 'attribute'))
    }
    if (dims.includes('environment')) {
      const env = collectEnvironment(scenario.config, scenario.calc, bosses, archive as never, collected, 200)
      stats.push('environment=' + countOf(collected, 'environment') + '（房间 ' + env.used + '/' + env.rooms + '）')
    }
    if (dims.includes('gold')) {
      await collectGold(scenario.config, scenario.calc, agentIds, collected)
      stats.push('gold=' + countOf(collected, 'gold'))
    }
  } finally {
    scenario.dispose()
  }
  if (dims.includes('value')) {
    const v = await withAnalysisScenario(async s => collectValuePerCard(s, bosses, agentIds, playable, collected))
    stats.push('value=' + v.measured + (v.untestable.length > 0 ? '（首UP窗口内无期 ' + v.untestable.length + '：' + v.untestable.join(',') + '）' : ''))
  }

  const existing = readExisting(outPath)
  const merged: Record<string, Partial<Record<GenDimension, number | null>>> = {}
  if (opts.merge && existing?.agents) {
    for (const [id, dimsOf] of Object.entries(existing.agents)) merged[id] = { ...dimsOf }
  }
  // 分片结果并入（顺序 = 命令行给的顺序；同一 agentId 同一维后者覆盖前者）
  const absorbed: string[] = []
  for (const p of opts.absorb ?? []) {
    const f = readExisting(p)
    if (!f?.agents) { absorbed.push(p + '（读不到，跳过）'); continue }
    let n = 0
    for (const [id, dimsOf] of Object.entries(f.agents)) {
      merged[id] = { ...(merged[id] ?? {}), ...dimsOf }
      n++
    }
    absorbed.push(p + '（' + n + ' 角色）')
  }
  for (const [id, dimsOf] of collected) merged[id] = { ...(merged[id] ?? {}), ...dimsOf }

  // 输入快照指纹：本仓是多会话共享工作区，产物生成期间 catalog 可能被并行会话改写 ⇒
  // 产物里记下用的是哪一版输入，读者/后继会话能一眼看出「图与主数据是否脱节」。
  const catalogHash = createHash('sha256').update(readFileSync(join(root, 'public/static/catalog.json'))).digest('hex').slice(0, 12)
  // 与 agentProfile.test 同口径：可玩 S ∧ 非常驻 ∧ 非赠送 ∧ 有专武；分母随主数据增长，不写快照常量。
  const signatureOwners = new Set(
    (catalog.catalog?.wEngines ?? []).filter(engine => engine.ownerAgentId).map(engine => String(engine.ownerAgentId)),
  )
  const purchasableIds = allAgents.filter(agent =>
    agent.rarity === 'S'
    && !STANDARD_S_AGENT_IDS.has(String(agent.id))
    && !FREE_GIFT_S_AGENT_IDS.has(String(agent.id))
    && signatureOwners.has(String(agent.id)),
  ).map(agent => String(agent.id))
  let valueMeasured = 0
  const valuePending: string[] = []
  for (const agentId of purchasableIds) {
    const value = merged[agentId]?.value
    if (value === undefined) valuePending.push(agentId)
    else if (value !== null && Number.isFinite(value)) valueMeasured++
  }
  const valueNull = purchasableIds.length - valueMeasured - valuePending.length
  const pendingNote = valuePending.length > 0
    ? `另有 ${valuePending.length} 张新增/未分片限定 S 待生成 value（${valuePending.join('、')}），不计入下方已测 null 成因。`
    : ''
  const file: AgentProfileFile = {
    generatedAt: new Date().toISOString(),
    note: '六维静态产物（agentProfile.ts 的口径见该文件头）。attribute = 单人 01 标准配装的伤害属性区；environment = 归档顶分队在该房间 layerBuffs 开/关的相对增量均值；gold = 固定失衡次数下逐级命座的每万菲林收益均值；value = 抽卡规划器**每卡本地窗口**（该卡首 UP 日起 4 期、卡池只放这一张、免费池当队友、DC-LNS 精修、VCG 反事实）的每万菲林价值：分母 = 该卡在最优轨迹里实际花掉的菲林，实测覆盖 ' + valueMeasured + '/' + purchasableIds.length + ' 张可购卡。' + pendingNote + '已测 null ' + valueNull + ' 张的四类成因（不是 0）：首 UP 早于期轴起点 2024-12-20（8 张）/ 所在版本只有测试服期（3.2~3.4，6 张）/ 13 天短池恰好跨过期轴（1471）/ 窗口内有期但最优策略没买（1321、1381：买了不涨分）。⚠ 免费池按当前全库取（无实装日期过滤）⇒ 早期窗口里的队友可能来自未来；⚠ 这是「买这张卡自己的档位值不值」，不是「和别的卡抢预算时谁更值」。null = 未量到（不是 0）。输入快照：catalog.json sha256 ' + catalogHash + '（并行会话改过 catalog 后本产物即脱节，需重跑生成器）。',
    agents: merged,
  }
  writeFileSync(outPath, JSON.stringify(file), 'utf8')
  const absorbPart = absorbed.length > 0 ? '；并入 ' + absorbed.join('、') : ''
  return '已写入 ' + outPath + '：' + (stats.length > 0 ? stats.join('，') : '（未跑引擎）') + absorbPart + '，共 ' + Object.keys(merged).length + ' 个角色'
}

function countOf(out: Collected, dim: GenDimension): number {
  let n = 0
  for (const dimsOf of out.values()) if (dimsOf[dim] !== undefined && dimsOf[dim] !== null) n++
  return n
}
