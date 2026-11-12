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
 * | value | 抽卡规划器一次运行（成型号起点 / DC-LNS 精修 / VCG 反事实）产出的**每万菲林价值**（`cardValuePer10kFilm`） |
 *
 * ⚠ 本模块**不发明队伍**：attribute 是单人、environment 用归档顶分队、gold 在单人 01 上跑、value 用规划器的免费池——
 * 全部是既有数据/既有入口，口径可追溯到文档。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { useCatalogStore } from '@/stores/catalog'
import { createAnalysisScenario, withAnalysisScenario, type AnalysisContext } from '@/composables/analysisScenario'
import { applyTeamToStore } from '@/composables/teamCompare'
import { applyBossRoom, applyBossLayerBuffs } from '@/composables/bossRoom'
import { analyzeCinemaUplift } from '@/composables/cinemaUplift'
import { cinemaFilmCostOf } from '@/composables/cinemaUpliftCost'
import { runPullPlanner } from '@/composables/pullPlannerEngine'
import { cardValuePer10kFilm } from '@/composables/pullPlanner'
import { matchBossPreset } from '@/composables/runArchiveImport'
import type { AgentProfileFile } from '@/composables/agentProfile'
import type { TeamPreset } from '@/types/teamPreset'
import type { BossPreset } from '@/types/bossPreset'

/** 生成器可选维度（= agentProfile 的 GENERATED_DIMENSIONS） */
export type GenDimension = 'attribute' | 'environment' | 'gold' | 'value'

export interface GenerateOptions {
  /** 仓库根（默认 process.cwd()） */
  root?: string
  /** 要生成的维度（缺省 = 全部四个） */
  dims?: readonly GenDimension[]
  /** 只生成这些 agentId（缺省 = 全部可玩角色） */
  agents?: readonly string[]
  /** 只重算并覆盖这些维度，其余维沿用既有产物（增量迭代用） */
  merge?: boolean
}

/** 成型号起点与银行（与 Chart 6 实测口径一致，见 pullPlannerLns 头注释） */
const VALUE_START_DATE = '2026-06-17'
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

/** value：规划器一次运行（成型号 / LNS / VCG）→ 每万菲林价值 */
async function collectValue(
  allBosses: BossPreset[],
  allAgentIds: string[],
  out: Collected,
): Promise<number> {
  const boss = allBosses.find(b => b.phases.length > 0)
  if (!boss) return 0
  const values = await withAnalysisScenario(async (s) => {
    const res = await runPullPlanner({
      scenario: s,
      allBosses,
      boss,
      allAgentIds,
      preset: 'established',
      startDate: VALUE_START_DATE,
      initialBank: VALUE_INITIAL_BANK,
      maxPeriods: VALUE_MAX_PERIODS,
      beamWidth: 2,
      withVcg: true,
      withLns: true,
    })
    return res.values
  })
  let n = 0
  for (const v of values) {
    const per = cardValuePer10kFilm(v)
    if (per === null || !Number.isFinite(per)) continue
    bump(out, v.agentId, 'value', per)
    n++
  }
  return n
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
  const dims = opts.dims && opts.dims.length > 0 ? [...opts.dims] : (['attribute', 'environment', 'gold', 'value'] as GenDimension[])
  const outPath = join(root, 'public/static/agent-profiles.json')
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
    const n = await collectValue(bosses, playable, collected)
    stats.push('value=' + n)
  }

  const existing = readExisting(outPath)
  const merged: Record<string, Partial<Record<GenDimension, number | null>>> = {}
  if (opts.merge && existing?.agents) {
    for (const [id, dimsOf] of Object.entries(existing.agents)) merged[id] = { ...dimsOf }
  }
  for (const [id, dimsOf] of collected) merged[id] = { ...(merged[id] ?? {}), ...dimsOf }

  const file: AgentProfileFile = {
    generatedAt: new Date().toISOString(),
    note: '六维静态产物（agentProfile.ts 的口径见该文件头）。attribute = 单人 01 标准配装的伤害属性区；environment = 归档顶分队在该房间 layerBuffs 开/关的相对增量均值；gold = 固定失衡次数下逐级命座的每万菲林收益均值；value = 抽卡规划器（成型号起点 / LNS / VCG）的每万菲林价值。null = 未量到（不是 0）。',
    agents: merged,
  }
  writeFileSync(outPath, JSON.stringify(file), 'utf8')
  return '已写入 ' + outPath + '：' + stats.join('，') + '，共 ' + Object.keys(merged).length + ' 个角色'
}

function countOf(out: Collected, dim: GenDimension): number {
  let n = 0
  for (const dimsOf of out.values()) if (dimsOf[dim] !== undefined && dimsOf[dim] !== null) n++
  return n
}
