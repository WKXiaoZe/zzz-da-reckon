/** 多 kind AnalysisRun：v3 混合文件、类型隔离、对比结果差分与往返幂等。 */
import { describe, expect, it } from 'vitest'
import {
  ANALYSIS_RUN_SCHEMA_VERSION,
  ANALYSIS_RUN_STORAGE_KEYS,
  buildFreeCompareRun,
  buildPositionCompareRun,
  createAnalysisRunStore,
  diffComparisonRuns,
  parseRuns,
  serializeRuns,
  type FreeCompareAnalysisRun,
  type FreeCompareRunInput,
  type PositionCompareAnalysisRun,
  type PositionCompareRunInput,
} from '@/composables/analysisRun'
import {
  formatRunDelta,
  formatRunNumber,
  useComparisonRunManager,
} from '@/composables/comparisonRunManager'
import type { FreeCompareResult } from '@/composables/freeCompare/engine'
import type { PositionCompareRow } from '@/composables/positionCompare'

const freeInput = (over: Partial<FreeCompareRunInput> = {}): FreeCompareRunInput => ({
  series: [{ agentId: '1081', code: '01' }],
  axisId: 'cinema',
  sliceKey: '',
  metricId: 'teamTotalDamage',
  cinemaMax: 6,
  setupCodesText: '01,11,21,20',
  bossId: 'boss-a',
  buffChoice: 'none',
  mateA: '1211',
  mateB: '',
  mateACode: '',
  mateBCode: '',
  autoBuild: false,
  stunLock: false,
  conditions: [],
  view: 'line',
  ...over,
})

const freeResult = (values: Array<number | null> = [100, 200]): FreeCompareResult => {
  const series = [{ id: '1081-01', baseId: '1081-01', label: '角色 A', buffTitle: null, values, skipped: 0 }]
  return {
    axisId: 'cinema',
    axisLabel: '影画',
    levels: [
      { x: 0, label: '0命', override: { cinema: 0 } },
      { x: 1, label: '1命', override: { cinema: 1 } },
    ],
    series,
    slices: [{ id: '', label: '', series }],
    sliceLabel: null,
    metricId: 'teamTotalDamage',
    metricLabel: '全队总伤',
    durationMs: 1200,
    evaluations: 2,
    skipped: 0,
    pickEvaluations: 0,
    environmentSummary: '测试环境',
  }
}

const freeRun = (id = 'free-a', values: Array<number | null> = [100, 200]): FreeCompareAnalysisRun =>
  buildFreeCompareRun('自由 A', freeInput(), freeResult(values), id, '2026-12-01T00:00:00.000Z')

const positionRow = (over: Partial<PositionCompareRow> = {}): PositionCompareRow => ({
  presetId: 'team-a',
  presetName: '队伍 A',
  position: 1,
  agentId: '1211',
  agentName: '角色 B',
  goldCount: 2,
  isMain: false,
  slot: 1,
  stunCount: 3,
  totalDamage: 10000,
  selfDamage: 1000,
  giftDamage: 100,
  buffContribution: 2000,
  otherDamage: 6900,
  directDamage: 500,
  releaseDamage: 200,
  disorderDamage: 200,
  anomalyOtherDamage: 100,
  daze: 300,
  dazeShare: 40,
  buildUp: 50,
  buildUpShare: 25,
  ...over,
})

const positionInput = (over: Partial<PositionCompareRunInput> = {}): PositionCompareRunInput => ({
  presets: [{ id: 'team-a', name: '队伍 A' }],
  bossId: 'boss-a',
  bossLabel: 'Boss A',
  phaseId: 'phase-a',
  phaseLabel: '第一期',
  position: 1,
  ...over,
})

const positionRun = (id = 'position-a', damage = 10000): PositionCompareAnalysisRun =>
  buildPositionCompareRun('位置 A', positionInput(), [positionRow({ totalDamage: damage })], id, '2026-12-01T00:00:00.000Z')

const fakeStorage = () => {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value) },
    map,
  }
}

describe('analysisRun · v3 多 kind 文件', () => {
  it('混合运行逐字节往返，并按读取方 kind 过滤', () => {
    const text = serializeRuns([freeRun(), positionRun()])
    expect(JSON.parse(text)).toMatchObject({ schemaVersion: 3, kind: 'analysis-runs' })
    const free = parseRuns<FreeCompareAnalysisRun>(text, 'free-compare')
    const position = parseRuns<PositionCompareAnalysisRun>(text, 'position-compare')
    expect(free.ok && free.runs.map(r => r.id)).toEqual(['free-a'])
    expect(position.ok && position.runs.map(r => r.id)).toEqual(['position-a'])
    expect(free.ok && serializeRuns(free.runs)).toBe(serializeRuns([freeRun()]))
  })

  it('畸形嵌套结果响亮拒绝，不留给载入后的图表崩溃', () => {
    const malformed = { ...freeRun(), result: { ...freeResult(), series: [null] } }
    const parsed = parseRuns<FreeCompareAnalysisRun>({
      schemaVersion: 3,
      kind: 'analysis-runs',
      runs: [malformed],
    }, 'free-compare')
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.error).toContain('没有一条可识别')
  })

  it('v2 抽卡容器迁移到 v3，原 result 与 input 不丢', () => {
    const legacy = {
      schemaVersion: 2,
      kind: 'pull-planner-runs',
      runs: [{
        schemaVersion: 2,
        kind: 'pull-planner',
        id: 'legacy-v2',
        name: '旧规划',
        createdAt: '2026-11-30T00:00:00.000Z',
        input: {
          preset: 'established', customHoldings: {}, startDate: '2026-07-08', maxPeriods: 0,
          initialBank: 0, filmPerVersion: 100, beamWidth: 2, withVcg: false, withLns: false,
          bossId: null, bossLabel: null, teamIds: [], enemyLabel: null, periodCount: 0,
        },
        result: {
          plan: { totalScore: 123, totalSpent: 0, finalBank: 100, steps: [], holdings: {} },
          values: [],
        },
      }],
    }
    const parsed = parseRuns(JSON.stringify(legacy))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.migratedFrom).toBe(2)
    expect(parsed.runs[0].schemaVersion).toBe(ANALYSIS_RUN_SCHEMA_VERSION)
    expect(parsed.runs[0].result.plan.totalScore).toBe(123)
    expect(JSON.parse(serializeRuns(parsed.runs)).kind).toBe('analysis-runs')
  })

  it('每个 kind 使用独立 localStorage 键，重载互不污染', () => {
    const storage = fakeStorage()
    const freeStore = createAnalysisRunStore<FreeCompareAnalysisRun>(storage, {
      kind: 'free-compare', storageKey: ANALYSIS_RUN_STORAGE_KEYS['free-compare'],
    })
    const positionStore = createAnalysisRunStore<PositionCompareAnalysisRun>(storage, {
      kind: 'position-compare', storageKey: ANALYSIS_RUN_STORAGE_KEYS['position-compare'],
    })
    expect(freeStore.add(freeRun()).ok).toBe(true)
    expect(positionStore.add(positionRun()).ok).toBe(true)
    expect(storage.map.has(ANALYSIS_RUN_STORAGE_KEYS['pull-planner'])).toBe(false)
    const reopened = createAnalysisRunStore<FreeCompareAnalysisRun>(storage, {
      kind: 'free-compare', storageKey: ANALYSIS_RUN_STORAGE_KEYS['free-compare'],
    })
    expect(reopened.load().ok).toBe(true)
    expect(reopened.list().map(r => r.id)).toEqual(['free-a'])
    const before = reopened.list()
    expect(reopened.importRuns(serializeRuns([positionRun()])).ok).toBe(false)
    expect(reopened.list()).toEqual(before)
  })
})

describe('analysisRun · 对比差分', () => {
  it('自由对比按切片/系列/档位对齐，输入只列变化项', () => {
    const a = freeRun('a', [100, null])
    const b = buildFreeCompareRun('自由 B', freeInput({ cinemaMax: 5 }), freeResult([110, 220]), 'b', '2026-12-01T01:00:00.000Z')
    const diff = diffComparisonRuns(a, b)
    expect(diff.inputs.map(r => r.key)).toEqual(['cinemaMax'])
    expect(diff.details).toEqual([
      { key: '["","1081-01","0命"]', label: '角色 A · 0命', a: 100, b: 110, delta: 10 },
      { key: '["","1081-01","1命"]', label: '角色 A · 1命', a: null, b: 220, delta: null },
    ])
    expect(diff.summary.find(r => r.key === 'durationMs')?.delta).toBe(0)
  })

  it('位置对比给汇总与逐队指标差；重载拷贝与仓内隔离', () => {
    const storage = fakeStorage()
    const store = createAnalysisRunStore<PositionCompareAnalysisRun>(storage, {
      kind: 'position-compare', storageKey: ANALYSIS_RUN_STORAGE_KEYS['position-compare'],
    })
    store.add(positionRun('a'))
    store.add(positionRun('b', 12000))
    const [a, b] = store.list()
    const diff = diffComparisonRuns(a, b)
    expect(diff.inputs).toEqual([])
    expect(diff.summary.find(r => r.key === 'totalDamage')).toMatchObject({ a: 10000, b: 12000, delta: 2000 })
    expect(diff.details.find(r => r.key === 'team-a:totalDamage')?.delta).toBe(2000)
    b.result[0].totalDamage = 1
    expect(store.list()[1].result[0].totalDamage).toBe(12000)
    expect(serializeRuns(store.list())).toBe(serializeRuns([positionRun('a'), positionRun('b', 12000)]))
  })
})

describe('comparisonRunManager · 两页共用接口', () => {
  const freeManager = (storage: ReturnType<typeof fakeStorage>) => useComparisonRunManager<FreeCompareAnalysisRun>({
    kind: 'free-compare',
    storageKey: ANALYSIS_RUN_STORAGE_KEYS['free-compare'],
    filePrefix: 'free-compare-runs',
    storage,
  })
  const positionManager = (storage: ReturnType<typeof fakeStorage>) => useComparisonRunManager<PositionCompareAnalysisRun>({
    kind: 'position-compare',
    storageKey: ANALYSIS_RUN_STORAGE_KEYS['position-compare'],
    filePrefix: 'position-compare-runs',
    storage,
  })

  it('自由与位置两种 kind 共用保存和重载，存储仍隔离', () => {
    const storage = fakeStorage()
    const free = freeManager(storage)
    const position = positionManager(storage)
    free.runName.value = '待清理的名字'
    position.runName.value = '待清理的名字'
    expect(free.saveRun(freeRun()).ok).toBe(true)
    expect(position.saveRun(positionRun()).ok).toBe(true)
    expect(free.savedRuns.value.map(run => run.id)).toEqual(['free-a'])
    expect(position.savedRuns.value.map(run => run.id)).toEqual(['position-a'])
    expect(free.runName.value).toBe('')
    expect(position.runName.value).toBe('')
    expect(free.runMessage.value).toBe('已保存「自由 A」')

    const reopened = freeManager(storage)
    expect(reopened.loadRuns().ok).toBe(true)
    expect(reopened.savedRuns.value.map(run => run.id)).toEqual(['free-a'])
    expect(reopened.savedRuns.value[0].kind).toBe('free-compare')
  })

  it('A/B、重命名、删除和失败结果都通过同一可观察接口', () => {
    const manager = positionManager(fakeStorage())
    manager.saveRun(positionRun('a'))
    manager.saveRun(positionRun('b', 12000))
    manager.compareA.value = 'a'
    manager.compareB.value = 'b'
    expect(manager.runA.value?.name).toBe('位置 A')
    expect(manager.runDiff.value?.summary.find(row => row.key === 'totalDamage')?.delta).toBe(2000)

    expect(manager.renameSavedRun('a', '新名字').ok).toBe(true)
    expect(manager.runA.value?.name).toBe('新名字')
    const beforeFailure = manager.savedRuns.value
    expect(manager.renameSavedRun('a', '   ').ok).toBe(false)
    expect(manager.savedRuns.value).toEqual(beforeFailure)
    expect(manager.runMessage.value).toBe('名称不能为空')

    expect(manager.removeSavedRun('b').ok).toBe(true)
    expect(manager.savedRuns.value.map(run => run.id)).toEqual(['a'])
    expect(manager.runDiff.value).toBeNull()
    expect(manager.runMessage.value).toBeNull()
  })

  it('导出文件名与内容一致，导入及读取失败均给出页面消息', async () => {
    const downloads: Array<{ text: string; fileName: string }> = []
    const manager = useComparisonRunManager<FreeCompareAnalysisRun>({
      kind: 'free-compare',
      storageKey: ANALYSIS_RUN_STORAGE_KEYS['free-compare'],
      filePrefix: 'free-compare-runs',
      storage: fakeStorage(),
      now: () => new Date('2026-12-02T00:00:00.000Z'),
      download: (text, fileName) => downloads.push({ text, fileName }),
    })
    manager.saveRun(freeRun())
    manager.exportSavedRuns(['free-a'])
    expect(downloads.map(x => x.fileName)).toEqual(['free-compare-runs-2026-12-02.json'])
    expect(parseRuns<FreeCompareAnalysisRun>(downloads[0].text, 'free-compare').ok).toBe(true)

    const input = {
      value: 'chosen.json',
      files: [{ text: async () => serializeRuns([freeRun('imported')]) }],
    }
    await manager.onImportFile({ target: input } as unknown as Event)
    expect(input.value).toBe('')
    expect(manager.savedRuns.value.map(run => run.id)).toEqual(['free-a', 'imported'])
    expect(manager.runMessage.value).toBe('已导入 1 条运行')

    const beforeFailure = manager.savedRuns.value
    await manager.onImportFile({
      target: { value: 'bad.json', files: [{ text: async () => '{bad json' }] },
    } as unknown as Event)
    expect(manager.savedRuns.value).toEqual(beforeFailure)
    expect(manager.runMessage.value).toContain('导入失败')

    await manager.onImportFile({
      target: { value: 'unreadable.json', files: [{ text: async () => { throw new Error('denied') } }] },
    } as unknown as Event)
    expect(manager.runMessage.value).toBe('读取导入文件失败：denied')
    expect(formatRunNumber(1234.6)).toBe('1,235')
    expect(formatRunNumber(null)).toBe('—')
    expect(formatRunDelta(2000)).toBe('+2,000')
    expect(formatRunDelta(null)).toBe('—')
  })
})
