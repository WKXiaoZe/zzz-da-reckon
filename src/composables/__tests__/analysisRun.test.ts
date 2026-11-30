/**
 * 抽卡规划 AnalysisRun · 格式判据（composables/analysisRun.ts）。
 *
 * 覆盖任务判据：round-trip（往返幂等）、旧版迁移（v1 → v2）、坏 JSON / 坏形状可见报错
 * 且不清空现有运行、A/B 输入与结果差分、删除与载入隔离（拿到的是独立拷贝）、
 * 容量规则（条数 / 字节淘汰、单条超限拒绝）与配额失败可见。
 */
import { describe, expect, it } from 'vitest'
import {
  ANALYSIS_RUN_MAX_BYTES,
  ANALYSIS_RUN_MAX_COUNT,
  ANALYSIS_RUN_SCHEMA_VERSION,
  buildAnalysisRun,
  createAnalysisRunStore,
  diffRuns,
  parseRuns,
  sanitizeRun,
  serializeRuns,
  summarizeRunResult,
  type AnalysisRun,
  type AnalysisRunInput,
} from '@/composables/analysisRun'
import type { PlannerRunResult } from '@/composables/pullPlannerEngine'

const input = (over: Partial<AnalysisRunInput> = {}): AnalysisRunInput => ({
  preset: 'established',
  customHoldings: {},
  startDate: '2026-07-08',
  maxPeriods: 2,
  initialBank: 30000,
  filmPerVersion: 25000,
  beamWidth: 2,
  withVcg: true,
  withLns: false,
  bossId: '40009',
  bossLabel: '霸主侵蚀体',
  teamIds: ['1081', '1211'],
  enemyLabel: '霸主侵蚀体',
  periodCount: 2,
  ...over,
})

const result = (over: Partial<PlannerRunResult> = {}): PlannerRunResult => ({
  plan: {
    steps: [
      { periodId: 'p1', periodLabel: '1.0', purchases: [{ agentId: '1211', tier: 1, cost: 15000 }] },
      { periodId: 'p2', periodLabel: '1.1', purchases: [] },
    ],
    totalScore: 120000,
    totalSpent: 15000,
    finalBank: 40000,
    holdings: { '1211': 1 },
  },
  basePlan: {
    steps: [
      { periodId: 'p1', periodLabel: '1.0', purchases: [{ agentId: '1211', tier: 1, cost: 15000 }] },
      { periodId: 'p2', periodLabel: '1.1', purchases: [] },
    ],
    totalScore: 120000,
    totalSpent: 15000,
    finalBank: 40000,
    holdings: { '1211': 1 },
  },
  values: [
    { agentId: '1211', value: 4000, rawGap: 4000, searchInconsistent: false, spentInPlan: 15000, baselineTotal: 116000, tierInPlan: 1 },
    { agentId: '1081', value: 0, rawGap: 0, searchInconsistent: false, spentInPlan: 0, baselineTotal: 120000, tierInPlan: 0 },
  ],
  stats: { evaluations: 100, cacheHits: 5, rankingHits: 2, durationMs: 1200 },
  ...over,
} as unknown as PlannerRunResult)

const run = (over: Partial<AnalysisRun> & { name?: string; id?: string } = {}): AnalysisRun =>
  buildAnalysisRun(over.name ?? '测试运行', over.input ?? input(), over.result ?? result(), over.id ?? 'run-a', '2026-11-30T12:00:00.000Z')

describe('analysisRun · round-trip 幂等', () => {
  it('导出 → 导入 → 再导出：逐字节相同', () => {
    const first = serializeRuns([run(), run({ id: 'run-b', name: '第二条' })])
    const parsed = parseRuns(first)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.migratedFrom).toBeNull()
    expect(parsed.runs.map(r => r.id)).toEqual(['run-a', 'run-b'])
    expect(parsed.runs[0].summary).toEqual(summarizeRunResult(parsed.runs[0].result))
    expect(serializeRuns(parsed.runs)).toBe(first)
  })

  it('result 里的非有限数与 undefined 被投影，两次导入不分叉', () => {
    const dirty = run({
      result: result({
        stats: { evaluations: NaN, cacheHits: Infinity, rankingHits: 2, durationMs: 1 },
      } as unknown as Partial<PlannerRunResult>),
    })
    const text = serializeRuns([dirty])
    const first = parseRuns(text)
    expect(first.ok).toBe(true)
    expect(serializeRuns((first as { ok: true; runs: AnalysisRun[] }).runs)).toBe(text)
  })

  it('非法输入整条丢弃（kind / 缺 result）', () => {
    expect(sanitizeRun({ kind: 'other' })).toBeNull()
    expect(sanitizeRun({ kind: 'pull-planner', result: { plan: {} } })).toBeNull()
    expect(sanitizeRun(null)).toBeNull()
  })
})

describe('analysisRun · 旧版迁移', () => {
  it('v1（params 平铺、无 summary）迁移到 v2 可读回', () => {
    const v1 = {
      schemaVersion: 1,
      kind: 'pull-planner-runs',
      runs: [{
        schemaVersion: 1,
        kind: 'pull-planner',
        id: 'old-1',
        name: '旧运行',
        createdAt: '2026-11-30T00:00:00.000Z',
        params: input(),
        result: result(),
      }],
    }
    const parsed = parseRuns(v1)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.migratedFrom).toBe(1)
    expect(parsed.runs[0].id).toBe('old-1')
    expect(parsed.runs[0].input).toEqual(input())
    expect(parsed.runs[0].summary.totalScore).toBe(120000)
    expect(parsed.runs[0].schemaVersion).toBe(ANALYSIS_RUN_SCHEMA_VERSION)
  })

  it('高于当前版本明确拒绝；缺版本拒绝', () => {
    const hi = JSON.stringify({ schemaVersion: ANALYSIS_RUN_SCHEMA_VERSION + 1, kind: 'pull-planner-runs', runs: [] })
    expect(parseRuns(hi).ok).toBe(false)
    expect(parseRuns(JSON.stringify({ kind: 'pull-planner-runs', runs: [] })).ok).toBe(false)
  })

  it('kind 不符 / 非 JSON / runs 非数组，报错各不同', () => {
    expect(parseRuns('{"kind":"memory"}').ok).toBe(false)
    expect(parseRuns('not json').ok).toBe(false)
    expect(parseRuns(JSON.stringify({ schemaVersion: 2, kind: 'pull-planner-runs', runs: 'x' })).ok).toBe(false)
  })
})

describe('analysisRun · 存取（假存储）', () => {
  const fakeStorage = () => {
    const map = new Map<string, string>()
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v) },
      map,
    }
  }

  it('坏数据不清空现有运行：读失败时内存列表保留', () => {
    const s = fakeStorage()
    const store = createAnalysisRunStore(s)
    expect(store.add(run()).ok).toBe(true)
    const existing = store.list()
    s.map.set(ANALYSIS_RUN_SCHEMA_VERSION >= 2 ? 'zzz-pull-planner-runs:v1' : '', '{ broken')
    const loaded = store.load()
    expect(loaded.ok).toBe(false)
    if (!loaded.ok) expect(loaded.error).toContain('读不出来')
    expect(store.list().map(r => r.id)).toEqual(existing.map(r => r.id))
  })

  it('载入隔离：list 返回独立拷贝，改它不影响仓内', () => {
    const store = createAnalysisRunStore(fakeStorage())
    store.add(run({ id: 'iso' }))
    const got = store.list()[0]
    got.name = '改名无效'
    got.result.plan.totalScore = 999999
    expect(store.list()[0].name).toBe('测试运行')
    expect(store.list()[0].result.plan.totalScore).toBe(120000)
  })

  it('删除与重命名', () => {
    const s = fakeStorage()
    const store = createAnalysisRunStore(s)
    store.add(run({ id: 'a', name: '甲' }))
    store.add(run({ id: 'b', name: '乙' }))
    expect(store.rename('a', '  甲改名 ').ok).toBe(true)
    expect(store.list().find(r => r.id === 'a')!.name).toBe('甲改名')
    expect(store.rename('a', '   ').ok).toBe(false)
    const removed = store.remove('a')
    expect(removed.ok).toBe(true)
    expect(store.list().map(r => r.id)).toEqual(['b'])
    expect(store.remove('a').ok).toBe(false)
    // 重开一个 store：持久化内容一致（删除真正落盘）
    const reopened = createAnalysisRunStore(s)
    reopened.load()
    expect(reopened.list().map(r => r.id)).toEqual(['b'])
  })

  it('条数超限淘汰最旧，字节超限继续淘汰', () => {
    const store = createAnalysisRunStore(fakeStorage())
    for (let i = 0; i < ANALYSIS_RUN_MAX_COUNT + 3; i++) {
      store.add(run({ id: 'r' + i }))
    }
    const list = store.list()
    expect(list.length).toBeLessThanOrEqual(ANALYSIS_RUN_MAX_COUNT)
    expect(list[list.length - 1].id).toBe('r' + (ANALYSIS_RUN_MAX_COUNT + 2))
    expect(list[0].id).not.toBe('r0')
  })

  it('单条超字节上限拒绝保存并说明', () => {
    const store = createAnalysisRunStore(fakeStorage())
    const huge = run({
      id: 'huge',
      result: result({
        values: Array.from({ length: 12000 }, (_, i) => ({
          agentId: 'agent' + i, value: i, rawGap: i, searchInconsistent: false,
          spentInPlan: 1000 + i, baselineTotal: i, tierInPlan: 1,
        })),
      } as unknown as Partial<PlannerRunResult>),
    })
    expect(serializeRuns([huge]).length).toBeGreaterThan(ANALYSIS_RUN_MAX_BYTES)
    const res = store.add(huge)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain('1.5 MB')
    expect(store.list()).toEqual([])
  })

  it('配额失败：报错可见，内存列表不破坏', () => {
    let failNext = false
    const storage = {
      getItem: () => null,
      setItem: (_k: string, _v: string) => { if (failNext) { const e = new Error('exceeded'); e.name = 'QuotaExceededError'; throw e } },
    }
    const store = createAnalysisRunStore(storage)
    store.add(run({ id: 'keep' }))
    failNext = true
    const res = store.add(run({ id: 'new' }))
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain('配额')
    expect(store.list().map(r => r.id)).toEqual(['keep', 'new'])
  })

  it('导入：往返一致、id 冲突换新 id、坏导入不动现有运行', () => {
    const store = createAnalysisRunStore(fakeStorage())
    store.add(run({ id: 'a', name: '甲' }))
    const exportText = store.exportRuns(['a'])
    // 正常导入（另一份存储模拟另一台机器的文件）
    const res = store.importRuns(exportText)
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.imported).toBe(1)
    const list = store.list()
    expect(list.length).toBe(2)
    expect(list[1].name).toBe('甲（导入）')
    expect(list[1].id).not.toBe('a')
    expect(list[1].input).toEqual(input())
    // 坏导入
    const bad = store.importRuns('{ broken')
    expect(bad.ok).toBe(false)
    expect(store.list().length).toBe(2)
    const wrongKind = store.importRuns(JSON.stringify({ schemaVersion: 2, kind: 'other', runs: [] }))
    expect(wrongKind.ok).toBe(false)
    expect(store.list().length).toBe(2)
  })
})

describe('analysisRun · A/B 差分', () => {
  it('输入差与结果差', () => {
    const a = run({ id: 'a' })
    const b = run({
      id: 'b',
      input: input({ preset: 'fresh', initialBank: 10000, beamWidth: 4, withVcg: false, customHoldings: { '1211': 2 } }),
      result: result({
        plan: {
          steps: [{ periodId: 'p1', periodLabel: '1.0', purchases: [] }],
          totalScore: 110000,
          totalSpent: 0,
          finalBank: 10000,
          holdings: {},
        },
        values: [{ agentId: '1211', value: 8000, rawGap: 8000, searchInconsistent: false, spentInPlan: 10000, baselineTotal: 102000, tierInPlan: 2 }],
      } as unknown as Partial<PlannerRunResult>),
    })
    const diff = diffRuns(a, b)
    const keys = diff.inputs.map(r => r.key)
    expect(keys).toContain('preset')
    expect(keys).toContain('initialBank')
    expect(keys).toContain('beamWidth')
    expect(keys).toContain('withVcg')
    expect(keys).toContain('custom:1211')
    expect(keys).not.toContain('startDate')
    expect(keys).not.toContain('boss')
    expect(diff.totalScore).toEqual({ a: 120000, b: 110000, delta: -10000 })
    expect(diff.totalSpent.delta).toBe(-15000)
    expect(diff.periods).toEqual({ a: 2, b: 1 })
    expect(diff.holdings).toEqual([{ agentId: '1211', a: 1, b: 0 }])
    expect(diff.values).toEqual([
      { agentId: '1211', a: 4000, b: 8000 },
      // 并集口径：B 没跑 VCG 的卡 = null（「没数据」不是「价值 0」）
      { agentId: '1081', a: 0, b: null },
    ])
  })

  it('两次完全相同的运行：差分为空', () => {
    const a = run()
    const b = run({ id: 'b' })
    const diff = diffRuns(a, b)
    expect(diff.inputs).toEqual([])
    expect(diff.holdings).toEqual([])
    expect(diff.values).toEqual([])
    expect(diff.totalScore.delta).toBe(0)
  })
})
