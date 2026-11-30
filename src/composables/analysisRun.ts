/**
 * 抽卡规划 AnalysisRun · 保存 / 重载 / 差分 / 导出导入 / schema 迁移（单一事实源）。
 *
 * 一次「规划」的产出不再只留在组件内存：用户显式点击「保存本次运行」后，输入快照
 * （起点预设 / customHoldings / 起始节点 / 银行 / 菲林 / beam / 期数 / VCG / LNS 开关 +
 * Boss、队伍、敌人、期数的来源标注）与完整结果落 localStorage；之后可重命名、载入、
 * 删除、选两次运行做输入/结果差分、导出导入 JSON。
 *
 * 口径（与 memoryFile 同族，但不扩全局记忆 schema）：
 * - **显式保存**：自动重算绝不覆盖已命名运行（组件只在按钮点击时调 store.add）。
 * - **载入 = 显式动作**：恢复组件自己的规划参数与结果视图，不替换 config store 内部引用
 *   （Boss 是页面级 props，不在本组件恢复范围内——载入时若与当前 Boss 不同，UI 给提示）。
 * - **不复制 catalog**：结果只有规划轨迹与 VCG 台账，卡名展示仍查 catalogStore。
 * - **不承诺跨设备同步**，不接后端。
 * - 容量规则：最多 20 条（超出淘汰最旧），序列化总量 ≤ 1.5 MB（超出继续淘汰最旧；
 *   单条运行自身超限 ⇒ 拒绝保存并说明）。配额/序列化失败返回结构化错误，由 UI 显示，
 *   当前页面与既有运行不被清空。
 *
 * 净化 = 幂等投影（导出→导入往返逐字节相同，判据见 analysisRun.test.ts）：
 * 标量逐字段校验；result 经 jsonSafe 深投影（undefined 丢键、非有限数 → null），
 * summary 一律从 result 重算（派生数据不信任落盘值）。
 */

import type { PlannerRunResult } from '@/composables/pullPlannerEngine'
import type { CardValueVcg, StartPresetKind } from '@/composables/pullPlanner'

/** 当前 schema 版本。改结构 ⇒ +1 并在 MIGRATIONS 加一步（旧文件必须能读回）。 */
export const ANALYSIS_RUN_SCHEMA_VERSION = 2
/** localStorage 键（不随文件 schema 迁移而变） */
export const ANALYSIS_RUN_STORAGE_KEY = 'zzz-pull-planner-runs:v1'
/** 容量规则：条数上限与序列化字节上限（超出淘汰最旧；UI 有说明） */
export const ANALYSIS_RUN_MAX_COUNT = 20
export const ANALYSIS_RUN_MAX_BYTES = 1_500_000

/** 输入快照：规划参数 + 来源标注（队伍/敌人/周期只做差分展示，不用于重放求值） */
export interface AnalysisRunInput {
  preset: StartPresetKind
  /** 逐卡起点档位（preset='custom' 时有效；其余 preset 恒为 {}） */
  customHoldings: Record<string, number>
  startDate: string
  /** 0 = 全部期数 */
  maxPeriods: number
  initialBank: number
  filmPerVersion: number
  beamWidth: number
  withVcg: boolean
  withLns: boolean
  /** 规划对象 Boss（页面级选择的标注；载入不强行改页面选择） */
  bossId: string | null
  bossLabel: string | null
  /** 队伍输入快照（当前队伍成员 id，顺序无关，仅作差分标注） */
  teamIds: string[]
  enemyLabel: string | null
  /** 本次规划覆盖的期数（结果 plan.steps.length 的冗余标注，净化时以结果为准） */
  periodCount: number
}

export interface AnalysisRunSummary {
  totalScore: number
  totalSpent: number
  finalBank: number
  periods: number
  /** VCG 价值前 8（按 value 降序；无 VCG 时为空表） */
  topCards: Array<{ agentId: string; value: number; tier: number }>
}

export interface AnalysisRun {
  schemaVersion: number
  kind: 'pull-planner'
  id: string
  name: string
  createdAt: string
  input: AnalysisRunInput
  summary: AnalysisRunSummary
  /** 完整可重载结果（规划轨迹 + VCG 台账 + 统计；不含 catalog） */
  result: PlannerRunResult
}

export interface AnalysisRunFile {
  schemaVersion: number
  kind: 'pull-planner-runs'
  runs: AnalysisRun[]
}

export type AnalysisRunParseResult =
  | { ok: true; runs: AnalysisRun[]; migratedFrom: number | null }
  | { ok: false; error: string }

// ---------------------------------------------------------------- 构造与摘要

export function createAnalysisRunId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch { /* 非安全上下文回落下方 */ }
  return 'run-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

export function summarizeRunResult(result: PlannerRunResult): AnalysisRunSummary {
  return {
    totalScore: result.plan.totalScore,
    totalSpent: result.plan.totalSpent,
    finalBank: result.plan.finalBank,
    periods: result.plan.steps.length,
    topCards: [...result.values]
      .sort((a, b) => b.value - a.value)
      .slice(0, 8)
      .map(v => ({ agentId: v.agentId, value: v.value, tier: v.tierInPlan })),
  }
}

export function buildAnalysisRun(
  name: string,
  input: AnalysisRunInput,
  result: PlannerRunResult,
  id = createAnalysisRunId(),
  createdAt = new Date().toISOString(),
): AnalysisRun {
  return {
    schemaVersion: ANALYSIS_RUN_SCHEMA_VERSION,
    kind: 'pull-planner',
    id,
    name: name.trim() || ('规划 ' + createdAt.slice(0, 10)),
    createdAt,
    input,
    summary: summarizeRunResult(result),
    result,
  }
}

// ---------------------------------------------------------------- 净化（幂等投影）

/** JSON 安全深投影：undefined 丢键、非有限数 → null、数组/普通对象递归。幂等。 */
function jsonSafe<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) return null as T
    return value
  }
  if (Array.isArray(value)) return value.map(item => jsonSafe(item)) as T
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === undefined || typeof item === 'function') continue
    out[key] = jsonSafe(item)
  }
  return out as T
}

function asRecord(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null
}

function finiteOr(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback
}

function stringOrNull(raw: unknown): string | null {
  return typeof raw === 'string' && raw ? raw : null
}

const PRESETS: ReadonlySet<string> = new Set(['fresh', 'established', 'custom'])

function sanitizeInput(raw: unknown, result: PlannerRunResult): AnalysisRunInput {
  const obj = asRecord(raw) ?? {}
  const holdings: Record<string, number> = {}
  const rawHoldings = asRecord(obj.customHoldings)
  if (rawHoldings) {
    for (const [id, tier] of Object.entries(rawHoldings)) {
      if (!id || typeof tier !== 'number' || !Number.isFinite(tier)) continue
      holdings[id] = Math.min(3, Math.max(0, Math.round(tier)))
    }
  }
  const teamIds = Array.isArray(obj.teamIds) ? obj.teamIds.filter((id): id is string => typeof id === 'string' && !!id) : []
  return {
    preset: (PRESETS.has(obj.preset as string) ? obj.preset : 'established') as StartPresetKind,
    customHoldings: holdings,
    startDate: typeof obj.startDate === 'string' ? obj.startDate : '',
    maxPeriods: Math.max(0, Math.round(finiteOr(obj.maxPeriods, 0))),
    initialBank: Math.max(0, finiteOr(obj.initialBank, 0)),
    filmPerVersion: Math.max(0, finiteOr(obj.filmPerVersion, 0)),
    beamWidth: Math.min(16, Math.max(1, Math.round(finiteOr(obj.beamWidth, 2)))),
    withVcg: obj.withVcg === true,
    withLns: obj.withLns === true,
    bossId: stringOrNull(obj.bossId),
    bossLabel: stringOrNull(obj.bossLabel),
    teamIds: [...new Set(teamIds)].sort(),
    enemyLabel: stringOrNull(obj.enemyLabel),
    // 期数以结果为准（派生数据不信任落盘值）
    periodCount: result.plan.steps.length,
  }
}

function sanitizeResult(raw: unknown): PlannerRunResult | null {
  const obj = asRecord(raw)
  const plan = asRecord(obj?.plan)
  if (!obj || !plan) return null
  if (typeof plan.totalScore !== 'number' || !Array.isArray(plan.steps)) return null
  if (!asRecord(plan.holdings)) return null
  if (!Array.isArray(obj.values)) return null
  return jsonSafe(raw) as PlannerRunResult
}

/** 单条运行的规范化：非法 ⇒ null（整条丢弃）；合法 ⇒ 规范形（幂等）。 */
export function sanitizeRun(raw: unknown): AnalysisRun | null {
  const obj = asRecord(raw)
  if (!obj) return null
  if (obj.kind !== 'pull-planner') return null
  const result = sanitizeResult(obj.result)
  if (!result) return null
  const createdAt = typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : new Date().toISOString()
  return {
    schemaVersion: ANALYSIS_RUN_SCHEMA_VERSION,
    kind: 'pull-planner',
    id: typeof obj.id === 'string' && obj.id ? obj.id : createAnalysisRunId(),
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 60) : ('规划 ' + createdAt.slice(0, 10)),
    createdAt,
    input: sanitizeInput(obj.input, result),
    summary: summarizeRunResult(result),
    result,
  }
}

// ---------------------------------------------------------------- 序列化 / 迁移

export function serializeRuns(runs: AnalysisRun[]): string {
  const file: AnalysisRunFile = {
    schemaVersion: ANALYSIS_RUN_SCHEMA_VERSION,
    kind: 'pull-planner-runs',
    runs: runs.map(run => sanitizeRun(run)).filter((run): run is AnalysisRun => !!run),
  }
  return JSON.stringify(file)
}

/**
 * 迁移表：from → from+1。
 * v1 = 本功能首日（2026-11-30）的临时落盘形状：规划参数平铺在顶层 `params`，无 `input` 嵌套、
 * 无 `summary`（摘要当时由组件临时算）。v2 起统一 `input` 快照 + 摘要随文件走。
 */
const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  1: raw => ({
    ...raw,
    runs: Array.isArray(raw.runs)
      ? raw.runs.map(run => {
        const obj = asRecord(run)
        if (!obj) return run
        const params = asRecord(obj.params) ?? {}
        const { params: _drop, ...rest } = obj
        return { ...rest, input: { ...params, ...(asRecord(obj.input) ?? {}) } }
      })
      : raw.runs,
  }),
}

/** 解析运行文件（localStorage 与导入共用）。任何失败返回结构化错误，由 UI 显示。 */
export function parseRuns(raw: unknown): AnalysisRunParseResult {
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return { ok: false, error: '不是合法 JSON（文件损坏或不是运行导出文件）' }
    }
  }
  const obj = asRecord(value)
  if (!obj) return { ok: false, error: '顶层不是对象（不是运行导出文件）' }
  if (obj.kind !== 'pull-planner-runs') return { ok: false, error: 'kind 不是 pull-planner-runs（不是抽卡规划运行文件）' }
  const version = obj.schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: '缺少合法的 schemaVersion（不是运行文件，或来自无版本的旧实验）' }
  }
  if (version > ANALYSIS_RUN_SCHEMA_VERSION) {
    return { ok: false, error: `运行文件版本 ${version} 高于本程序支持的 ${ANALYSIS_RUN_SCHEMA_VERSION}（请更新程序）` }
  }
  let working = obj
  let cursor = version
  while (cursor < ANALYSIS_RUN_SCHEMA_VERSION) {
    const step = MIGRATIONS[cursor]
    if (!step) return { ok: false, error: `缺少 v${cursor} → v${cursor + 1} 的迁移步骤` }
    try {
      working = step(working)
    } catch (e) {
      return { ok: false, error: `迁移 v${cursor} → v${cursor + 1} 失败：${e instanceof Error ? e.message : String(e)}` }
    }
    cursor += 1
  }
  if (!Array.isArray(working.runs)) return { ok: false, error: 'runs 不是数组（文件损坏）' }
  const runs = working.runs.map(sanitizeRun).filter((run): run is AnalysisRun => !!run)
  if (working.runs.length > 0 && runs.length === 0) {
    return { ok: false, error: '文件里没有一条可识别的运行（缺 result.plan 等必需字段）' }
  }
  return { ok: true, runs, migratedFrom: version === ANALYSIS_RUN_SCHEMA_VERSION ? null : version }
}

// ---------------------------------------------------------------- A/B 差分

export interface RunInputDiffRow {
  key: string
  label: string
  a: string
  b: string
}

export interface AnalysisRunDiff {
  /** 只列有差异的输入行；customHoldings 逐卡一行（key = 'custom:<agentId>'，UI 可映射卡名） */
  inputs: RunInputDiffRow[]
  totalScore: { a: number; b: number; delta: number }
  totalSpent: { a: number; b: number; delta: number }
  finalBank: { a: number; b: number; delta: number }
  periods: { a: number; b: number }
  /** 终态持有档位差（只列不同的卡；0 = 未持有） */
  holdings: Array<{ agentId: string; a: number; b: number }>
  /** VCG 价值差（两次运行台账的并集；未出现在台账 = null；按 |Δ| 降序） */
  values: Array<{ agentId: string; a: number | null; b: number | null }>
}

const PRESET_LABELS: Record<string, string> = { fresh: '新号', established: '成型号', custom: '自选持有' }

export function diffRuns(a: AnalysisRun, b: AnalysisRun): AnalysisRunDiff {
  const inputs: RunInputDiffRow[] = []
  const row = (key: string, label: string, av: string, bv: string) => {
    if (av !== bv) inputs.push({ key, label, a: av, b: bv })
  }
  row('preset', '起点预设', PRESET_LABELS[a.input.preset] ?? a.input.preset, PRESET_LABELS[b.input.preset] ?? b.input.preset)
  row('startDate', '起始节点', a.input.startDate, b.input.startDate)
  row('boss', '规划 Boss', a.input.bossLabel ?? '—', b.input.bossLabel ?? '—')
  row('initialBank', '起点银行（菲林）', String(a.input.initialBank), String(b.input.initialBank))
  row('filmPerVersion', '每版本菲林', String(a.input.filmPerVersion), String(b.input.filmPerVersion))
  row('beamWidth', 'beam 宽度', String(a.input.beamWidth), String(b.input.beamWidth))
  row('maxPeriods', '期数上限', a.input.maxPeriods ? String(a.input.maxPeriods) : '全部', b.input.maxPeriods ? String(b.input.maxPeriods) : '全部')
  row('withVcg', 'VCG 归因', a.input.withVcg ? '开' : '关', b.input.withVcg ? '开' : '关')
  row('withLns', 'DC-LNS 精修', a.input.withLns ? '开' : '关', b.input.withLns ? '开' : '关')
  row('team', '队伍快照', a.input.teamIds.join('+') || '—', b.input.teamIds.join('+') || '—')
  row('enemy', '敌人快照', a.input.enemyLabel ?? '—', b.input.enemyLabel ?? '—')
  const customIds = [...new Set([...Object.keys(a.input.customHoldings), ...Object.keys(b.input.customHoldings)])].sort()
  for (const id of customIds) {
    const av = a.input.customHoldings[id] ?? 0
    const bv = b.input.customHoldings[id] ?? 0
    if (av !== bv) inputs.push({ key: 'custom:' + id, label: '起点持有', a: String(av), b: String(bv) })
  }
  const holdingIds = [...new Set([...Object.keys(a.result.plan.holdings), ...Object.keys(b.result.plan.holdings)])].sort()
  const holdings = holdingIds
    .map(id => ({ agentId: id, a: a.result.plan.holdings[id] ?? 0, b: b.result.plan.holdings[id] ?? 0 }))
    .filter(h => h.a !== h.b)
  const valueOf = (values: CardValueVcg[]) => new Map(values.map(v => [v.agentId, v.value] as const))
  const va = valueOf(a.result.values)
  const vb = valueOf(b.result.values)
  const valueIds = [...new Set([...va.keys(), ...vb.keys()])]
  const values = valueIds
    .map(id => ({ agentId: id, a: va.get(id) ?? null, b: vb.get(id) ?? null }))
    .filter(v => v.a !== v.b)
    .sort((x, y) => Math.abs((y.b ?? 0) - (y.a ?? 0)) - Math.abs((x.b ?? 0) - (x.a ?? 0)))
  return {
    inputs,
    totalScore: { a: a.result.plan.totalScore, b: b.result.plan.totalScore, delta: b.result.plan.totalScore - a.result.plan.totalScore },
    totalSpent: { a: a.result.plan.totalSpent, b: b.result.plan.totalSpent, delta: b.result.plan.totalSpent - a.result.plan.totalSpent },
    finalBank: { a: a.result.plan.finalBank, b: b.result.plan.finalBank, delta: b.result.plan.finalBank - a.result.plan.finalBank },
    periods: { a: a.result.plan.steps.length, b: b.result.plan.steps.length },
    holdings,
    values,
  }
}

// ---------------------------------------------------------------- localStorage 存取（可注入假存储）

export interface AnalysisRunStorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export type AnalysisRunStoreResult =
  | { ok: true; runs: AnalysisRun[]; imported?: number; migratedFrom?: number | null; evicted?: number }
  | { ok: false; error: string; runs: AnalysisRun[] }

function resolveDefaultStorage(): AnalysisRunStorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

/**
 * 运行仓库。所有方法返回最新列表 + 结构化结果；持久化失败不破坏内存列表与页面。
 * 读到的每条运行都是独立深拷贝（调用方改不坏仓内数据，载入隔离判据）。
 */
export function createAnalysisRunStore(storage: AnalysisRunStorageLike | null = resolveDefaultStorage()) {
  let runs: AnalysisRun[] = []
  let lastError: string | null = null

  function persist(): string | null {
    if (!storage) return '当前环境没有 localStorage，运行只保留在本页（刷新会丢失）'
    try {
      storage.setItem(ANALYSIS_RUN_STORAGE_KEY, serializeRuns(runs))
      return null
    } catch (e) {
      const quota = e instanceof Error && (e.name === 'QuotaExceededError' || /quota/i.test(e.message))
      return (quota ? 'localStorage 配额不足：' : '写入 localStorage 失败：') + (e instanceof Error ? e.message : String(e))
    }
  }

  /** 容量规则：条数 → 字节，依次淘汰最旧；返回淘汰条数。 */
  function evictOverflow(): number {
    let evicted = 0
    while (runs.length > ANALYSIS_RUN_MAX_COUNT) { runs.shift(); evicted++ }
    while (runs.length > 1 && serializeRuns(runs).length > ANALYSIS_RUN_MAX_BYTES) { runs.shift(); evicted++ }
    return evicted
  }

  function load(): AnalysisRunStoreResult {
    lastError = null
    if (!storage) return { ok: true, runs: [] }
    let text: string | null = null
    try {
      text = storage.getItem(ANALYSIS_RUN_STORAGE_KEY)
    } catch (e) {
      lastError = '读取 localStorage 失败：' + (e instanceof Error ? e.message : String(e))
      return { ok: false, error: lastError, runs: [] }
    }
    if (!text) return { ok: true, runs: [] }
    const parsed = parseRuns(text)
    if (!parsed.ok) {
      // 坏数据不清空现有运行：保留内存列表并可见报错
      lastError = '已保存的运行读不出来：' + parsed.error
      return { ok: false, error: lastError, runs }
    }
    runs = parsed.runs
    return { ok: true, runs: parsed.runs }
  }

  function clone(run: AnalysisRun): AnalysisRun {
    return sanitizeRun(run)!
  }

  return {
    load,
    list(): AnalysisRun[] { return runs.map(clone) },
    get error(): string | null { return lastError },

    add(run: AnalysisRun): AnalysisRunStoreResult {
      const clean = sanitizeRun(run)
      if (!clean) return { ok: false, error: '本次结果不是可保存的运行（缺 plan/values）', runs: runs.map(clone) }
      if (serializeRuns([clean]).length > ANALYSIS_RUN_MAX_BYTES) {
        return { ok: false, error: '单条运行超过 1.5 MB 上限，未保存（请减少期数或不带 VCG 台账重跑）', runs: runs.map(clone) }
      }
      runs = [...runs, clean]
      const evicted = evictOverflow()
      const error = persist()
      if (error) {
        lastError = error + '（本页列表仍在，刷新后未落盘部分会丢失）'
        return { ok: false, error: lastError, runs: runs.map(clone) }
      }
      lastError = null
      return { ok: true, runs: runs.map(clone), evicted }
    },

    rename(id: string, name: string): AnalysisRunStoreResult {
      const trimmed = name.trim().slice(0, 60)
      if (!trimmed) return { ok: false, error: '名称不能为空', runs: runs.map(clone) }
      const target = runs.find(r => r.id === id)
      if (!target) return { ok: false, error: '运行不存在（可能已被删除）', runs: runs.map(clone) }
      target.name = trimmed
      const error = persist()
      if (error) { lastError = error; return { ok: false, error, runs: runs.map(clone) } }
      return { ok: true, runs: runs.map(clone) }
    },

    remove(id: string): AnalysisRunStoreResult {
      const before = runs.length
      runs = runs.filter(r => r.id !== id)
      if (runs.length === before) return { ok: false, error: '运行不存在', runs: runs.map(clone) }
      const error = persist()
      if (error) { lastError = error; return { ok: false, error, runs: runs.map(clone) } }
      return { ok: true, runs: runs.map(clone) }
    },

    /** 导出（单条或全部共用同一文件形状；含当前 schema 版本） */
    exportRuns(ids?: string[]): string {
      const selected = ids ? runs.filter(r => ids.includes(r.id)) : runs
      return serializeRuns(selected)
    },

    /**
     * 导入：坏 JSON / 版本不符 / 形状非法一律报错且**不动现有运行**；
     * id 冲突时给导入运行换新 id 并给名字加「（导入）」后缀（不覆盖已有同名运行）。
     */
    importRuns(text: string): AnalysisRunStoreResult {
      const parsed = parseRuns(text)
      if (!parsed.ok) return { ok: false, error: '导入失败：' + parsed.error, runs: runs.map(clone) }
      const existingIds = new Set(runs.map(r => r.id))
      const imported = parsed.runs.map(run => {
        if (!existingIds.has(run.id)) return run
        return { ...run, id: createAnalysisRunId(), name: (run.name + '（导入）').slice(0, 60) }
      })
      runs = [...runs, ...imported]
      evictOverflow()
      const error = persist()
      if (error) { lastError = error; return { ok: false, error, runs: runs.map(clone) } }
      return { ok: true, runs: runs.map(clone), imported: imported.length, migratedFrom: parsed.migratedFrom }
    },
  }
}
