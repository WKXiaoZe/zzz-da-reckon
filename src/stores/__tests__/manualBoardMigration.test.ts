import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cloneBoardPoint,
  normalizeBoardState,
  serializeBoard,
  type BoardEvaluation,
  type BoardPoint,
  type ScenarioProvenance,
  type SerializedBoardState,
} from '@/composables/manualBoard'
import {
  LEGACY_MANUAL_BOARD_COPY_KEY,
  LEGACY_MANUAL_BOARD_KEY,
  MANUAL_BOARD_COPY_KEY,
  MANUAL_BOARD_KEY,
  useManualBoardStore,
} from '@/stores/manualBoard'
import { newPinia } from '@/test/harness'
import type { PointScene } from '@/types/configDelta'

function team() {
  return ['1371', '1391', '1451'].map((agentId, slot) => ({
    agentId,
    cinemaLevel: 0,
    wEngineModLevel: 1,
    driveDisc: {
      fourPieceSetId: '',
      twoPieceSetId: '',
      mainStats: { atk: 100 + slot },
      subStatAllocation: {},
    },
    parryCount: slot + 1,
    dodgeCounterCount: slot + 2,
  }))
}

function fixture() {
  const baseA = {
    team: team(),
    enemy: { hp: 1000, battleTime: 180, stunCountLock: 2 },
    globalBuffs: [{ id: 'a', name: '初始', enabled: true }],
  }
  const baseB = structuredClone(baseA)
  baseB.enemy.hp = 2000
  const sceneA: PointScene = {
    base: baseA,
    delta: {
      enemy: { hp: 1100, battleTime: 180, stunCountLock: 2 },
      comboAlignOverrides: { '1371': { basic_attack: 0.25 } },
    },
  }
  const poolA: PointScene = {
    base: structuredClone(baseA),
    delta: { enemy: { hp: 900, battleTime: 180, stunCountLock: 2 }, useStunAxis: false },
  }
  const sceneB: PointScene = {
    base: structuredClone(baseA),
    delta: { enemy: { hp: 1200, battleTime: 180, stunCountLock: 2 } },
  }
  const poolB: PointScene = {
    base: baseB,
    delta: { enemy: { hp: 2100, battleTime: 180, stunCountLock: 2 } },
  }
  return { baseA, baseB, sceneA, poolA, sceneB, poolB }
}

function evaluation(dps: number): BoardEvaluation {
  return {
    metrics: {
      __total__: dps,
      teamTotalDamage: dps * 180,
      'line:1371:basic:0:%E7%9B%B4%E4%BC%A4:': dps,
    },
    catalogGeneratedAt: 'test-catalog',
    engineInstanceId: 'test-engine',
    environmentSummary: '房间：dummy',
    declaredOnly: [],
    checks: [],
    coverageViolations: [],
  }
}

function provenance(): ScenarioProvenance {
  return {
    sceneSource: 'current',
    slotCodes: { '0': { cinema: 0, wengine: 1 } },
    room: { boss: null, layerSource: null, layerBoss: null, periodCardIndex: null },
    catalogGeneratedAt: 'test-catalog',
    engineInstanceId: 'test-engine',
    environmentSummary: '房间：dummy',
    declaredOnly: [],
    overrides: [],
  }
}

function point(id: string, scene: PointScene, poolScene: PointScene): BoardPoint {
  return {
    id,
    mainAgentId: '1371',
    teammates: ['1391', '1451'],
    versionNodeId: '3.4-1',
    label: id,
    dps: 100,
    dpsDeviation: 0,
    scene,
    poolScene,
    scenarioId: 'scenario:' + id,
    evaluation: evaluation(100),
    provenance: provenance(),
    params: [],
    adjustments: [],
    derivedFrom: null,
    note: '',
    createdAt: '2026-12-06',
    dpsSource: 'engine',
  }
}

function expectedState() {
  const f = fixture()
  return normalizeBoardState({
    schemaVersion: 1,
    points: [point('a', f.sceneA, f.poolA), point('b', f.sceneB, f.poolB)],
  })
}

let values: Map<string, string>

beforeEach(() => {
  values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)) },
    removeItem: (key: string) => { values.delete(key) },
    clear: () => { values.clear() },
  })
  newPinia()
})

afterEach(() => vi.unstubAllGlobals())

describe('人工记录板 schema v3 与场景独立性', () => {
  it('v1/v2 完整 scene 与 v3 baseRef 往返深等，同 base 去重且不同 base 不合并', () => {
    const expected = expectedState()
    const text = serializeBoard(expected)
    const archived = JSON.parse(text) as SerializedBoardState
    expect(archived.schemaVersion).toBe(3)
    expect(Object.keys(archived.bases)).toHaveLength(2)

    const aScene = archived.points[0]!.scene!
    const aPool = archived.points[0]!.poolScene!
    const bScene = archived.points[1]!.scene!
    const bPool = archived.points[1]!.poolScene!
    expect(aScene.baseRef).toBe(aPool.baseRef)
    expect(aScene.baseRef).toBe(bScene.baseRef)
    expect(bPool.baseRef).not.toBe(aScene.baseRef)
    expect(archived.bases[aScene.baseRef]).toEqual(expected.points[0]!.scene!.base)
    expect(archived.bases[bPool.baseRef]).toEqual(expected.points[1]!.poolScene!.base)

    for (const schemaVersion of [1, 2, 3]) {
      const raw = schemaVersion === 3
        ? archived
        : { schemaVersion, points: structuredClone(expected.points) }
      const restored = normalizeBoardState(raw)
      expect(restored, 'schema v' + schemaVersion + ' 往返').toEqual(expected)
      expect(serializeBoard(restored)).toBe(text)
    }
  })

  it('clone 完整继承 scene/poolScene，新旧嵌套修改互不影响', () => {
    const original = expectedState().points[0]!
    const cloned = cloneBoardPoint(original)
    expect(cloned).toEqual(original)
    expect(cloned).not.toBe(original)
    expect(cloned.scene).not.toBe(original.scene)
    expect(cloned.scene!.base).not.toBe(original.scene!.base)
    expect(cloned.poolScene).not.toBe(original.poolScene)

    const clonedTeam = cloned.scene!.base.team as Array<{ driveDisc: { mainStats: { atk: number } } }>
    const originalTeam = original.scene!.base.team as Array<{ driveDisc: { mainStats: { atk: number } } }>
    clonedTeam[0]!.driveDisc.mainStats.atk = 999
    expect(originalTeam[0]!.driveDisc.mainStats.atk).toBe(100)

    const clonedPoolEnemy = cloned.poolScene!.delta.enemy as { hp: number }
    const originalPoolEnemy = original.poolScene!.delta.enemy as { hp: number }
    clonedPoolEnemy.hp = 888
    expect(originalPoolEnemy.hp).toBe(900)
    originalPoolEnemy.hp = 777
    expect(clonedPoolEnemy.hp).toBe(888)
  })

  it('savePoint/saveDerived 后 updateEvaluation 只替换目标读数，其他点引用与内容不变', () => {
    const f = fixture()
    const store = useManualBoardStore()
    const source = store.savePoint({ scene: f.sceneA, evaluation: evaluation(100), provenance: provenance(), label: '源点' })
    const other = store.savePoint({ scene: f.sceneB, evaluation: evaluation(200), provenance: provenance(), label: '其他点' })
    const changedScene = structuredClone(f.poolB)
    const derived = store.saveDerived(source.id, {
      scene: changedScene,
      evaluation: evaluation(300),
      provenance: provenance(),
      sceneTarget: 'both',
    })
    expect(derived.derivedFrom).toBe(source.id)
    expect(derived.scene).toEqual(changedScene)
    expect(derived.poolScene).toEqual(changedScene)

    const sourceBefore = JSON.stringify(store.pointById(source.id))
    const otherBefore = JSON.stringify(store.pointById(other.id))
    const sourceRef = store.pointById(source.id)
    const otherRef = store.pointById(other.id)
    const derivedSceneBefore = JSON.stringify(store.pointById(derived.id)!.scene)
    const derivedProvenanceBefore = JSON.stringify(store.pointById(derived.id)!.provenance)

    store.updateEvaluation(derived.id, evaluation(400))

    const updated = store.pointById(derived.id)!
    expect(updated.dps).toBe(400)
    expect(updated.evaluation!.metrics).toEqual(evaluation(400).metrics)
    expect(JSON.stringify(updated.scene)).toBe(derivedSceneBefore)
    expect(JSON.stringify(updated.provenance)).toBe(derivedProvenanceBefore)
    expect(store.pointById(source.id)).toBe(sourceRef)
    expect(store.pointById(other.id)).toBe(otherRef)
    expect(JSON.stringify(store.pointById(source.id))).toBe(sourceBefore)
    expect(JSON.stringify(store.pointById(other.id))).toBe(otherBefore)

    const exported = JSON.parse(store.exportBoard()) as SerializedBoardState
    const restored = normalizeBoardState(exported)
    expect(exported.schemaVersion).toBe(3)
    expect(restored.points.find(p => p.id === derived.id)?.evaluation?.metrics.__total__).toBe(400)
    expect(restored.points.find(p => p.id === other.id)?.evaluation?.metrics.__total__).toBe(200)
  })
})

type MutableSerialized = Omit<SerializedBoardState, 'schemaVersion'> & { schemaVersion: number }

const invalidImports: Array<[string, (raw: MutableSerialized) => void]> = [
  ['未知版本', raw => { raw.schemaVersion = 99 }],
  ['非法 override 路径', raw => {
    raw.points[0]!.provenance = {
      ...provenance(),
      overrides: [{
        id: 'bad', path: 'enemy.notWhitelisted', value: 1, scope: 'enemy',
        label: '非法路径', source: 'user', knobId: 'enemyHp', param: '',
      }],
    }
  }],
  ['缺 baseRef', raw => { raw.points[0]!.scene!.baseRef = 'missing-base' }],
]

describe('人工记录板 v3 键与 quota 原子性', () => {
  it('优先 v3、缺省只读迁移 v1；保存副本永不覆盖或删除 v1', () => {
    const f = fixture()
    const legacyBase = JSON.stringify({ schemaVersion: 1, points: [point('legacy-base', f.sceneA, f.poolA)] })
    const legacyCopy = JSON.stringify({ schemaVersion: 1, points: [point('legacy-copy', f.sceneB, f.poolB)] })
    values.set(LEGACY_MANUAL_BOARD_KEY, legacyBase)
    values.set(LEGACY_MANUAL_BOARD_COPY_KEY, legacyCopy)
    const store = useManualBoardStore()
    expect(store.points.map(point => point.id)).toEqual(['legacy-base', 'legacy-copy'])
    store.savePoint({ scene: f.sceneA, evaluation: evaluation(300), provenance: provenance(), label: 'v3新点' })
    expect(values.get(LEGACY_MANUAL_BOARD_KEY)).toBe(legacyBase)
    expect(values.get(LEGACY_MANUAL_BOARD_COPY_KEY)).toBe(legacyCopy)
    expect(values.get(MANUAL_BOARD_COPY_KEY)).toContain('v3新点')
  })

  it('savePoint quota 抛错时 points 与所有旧键保持不变', () => {
    const f = fixture()
    const store = useManualBoardStore()
    store.savePoint({ scene: f.sceneA, evaluation: evaluation(100), provenance: provenance() })
    const beforePoints = JSON.stringify(store.points)
    const beforeStorage = [...values.entries()]
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: () => { throw new DOMException('quota', 'QuotaExceededError') },
      removeItem: (key: string) => { values.delete(key) },
    })
    expect(() => store.savePoint({ scene: f.sceneB, evaluation: evaluation(200), provenance: provenance() })).toThrow()
    expect(JSON.stringify(store.points)).toBe(beforePoints)
    expect([...values.entries()]).toEqual(beforeStorage)
  })

  it('import quota 抛错时 override/copies 内存与旧键均不变', () => {
    const f = fixture()
    const store = useManualBoardStore()
    store.savePoint({ scene: f.sceneA, evaluation: evaluation(100), provenance: provenance() })
    const beforePoints = JSON.stringify(store.points)
    const beforeStorage = [...values.entries()]
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: () => { throw new DOMException('quota', 'QuotaExceededError') },
      removeItem: (key: string) => { values.delete(key) },
    })
    expect(() => store.importBoard(serializeBoard({ schemaVersion: 3, points: [point('imported', f.sceneB, f.poolB)] }))).toThrow()
    expect(JSON.stringify(store.points)).toBe(beforePoints)
    expect([...values.entries()]).toEqual(beforeStorage)
  })
})

describe('人工记录板导入原子性', () => {
  it.each(invalidImports)('%s：导入抛错且 points/localStorage 零部分写入', (_name, mutate) => {
    const f = fixture()
    values.set(MANUAL_BOARD_KEY, serializeBoard({ schemaVersion: 3, points: [point('existing-main', f.sceneA, f.poolA)] }))
    values.set(MANUAL_BOARD_COPY_KEY, serializeBoard({ schemaVersion: 3, points: [point('existing-copy', f.sceneB, f.poolB)] }))
    const store = useManualBoardStore()
    expect(store.points).toHaveLength(2)
    const raw = JSON.parse(serializeBoard({ schemaVersion: 3, points: [point('imported', f.sceneA, f.poolA)] })) as MutableSerialized
    mutate(raw)

    const beforePoints = JSON.stringify(store.points)
    const beforeStorage = [...values.entries()]
    let rejected = false
    try {
      store.importBoard(JSON.stringify(raw))
    } catch {
      rejected = true
    }
    expect({
      rejected,
      pointsUnchanged: JSON.stringify(store.points) === beforePoints,
      storage: [...values.entries()],
    }).toEqual({ rejected: true, pointsUnchanged: true, storage: beforeStorage })
  })
})
