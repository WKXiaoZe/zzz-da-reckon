import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  normalizeBoardState,
  serializeBoard,
  type SerializedBoardState,
} from '@/composables/manualBoard'
import type { PointOverride } from '@/types/pointOverride'
import type { PointScene } from '@/types/configDelta'
import type { VersionScenarioLineConfig } from '@/composables/versionScenarioLineConfig'
import {
  LEGACY_MANUAL_BOARD_COPY_KEY,
  LEGACY_MANUAL_BOARD_KEY,
  MANUAL_BOARD_COPY_KEY,
  MANUAL_BOARD_KEY,
  useManualBoardStore,
} from '@/stores/manualBoard'
import { newPinia } from '@/test/harness'

const validOverride: PointOverride = {
  id: 'hp', path: 'enemy.hp', value: 123, scope: 'enemy', label: '血量', source: 'user',
}
function scene(marker: string): PointScene {
  return {
    base: {
      marker,
      team: ['1251', '1391', '1471'].map((agentId, slot) => ({ slot, agentId, cinemaLevel: 0 })),
      enemy: { hp: 100, battleTime: 180 },
    },
    delta: { enemy: { hp: marker === 'base' ? 110 : 220 } },
  } as unknown as PointScene
}
function line(id = 'line-a'): VersionScenarioLineConfig {
  return {
    id,
    label: '青衣持续线',
    niche: '击破',
    anchorAgentId: '1251',
    baseVersionId: '1.1',
    base: { scenario: { scene: scene('base'), overrides: [validOverride] }, sourcePointId: 'point-a', sourceLabel: '起点队' },
    overrides: {
      '2.0': { kind: 'scenario', scenario: { scene: scene('override') }, sourcePointId: 'point-b' },
      '2.1': { kind: 'missing', reason: '待录入' },
    },
  }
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

describe('版本持续线 v3 兼容持久化', () => {
  it('v1/v3 缺少versionLines保持原形状；带配置时序列化往返深等', () => {
    const oldState = normalizeBoardState({ schemaVersion: 1, points: [] })
    expect(oldState).toEqual({ schemaVersion: 3, points: [] })
    expect(JSON.parse(serializeBoard(oldState))).not.toHaveProperty('versionLines')

    const expected = normalizeBoardState({ schemaVersion: 1, points: [], versionLines: [line()] })
    expect(expected.versionLines).toEqual([line()])
    const archived = JSON.parse(serializeBoard(expected)) as SerializedBoardState
    expect(archived.schemaVersion).toBe(3)
    expect(archived.versionLines).toEqual([line()])
    expect(normalizeBoardState(archived)).toEqual(expected)
    expect(normalizeBoardState({ ...archived, schemaVersion: 1, bases: undefined })).toEqual(expected)
  })

  it('无覆盖时随copies单键保存并重载；新增副本不会丢线配置', () => {
    const store = useManualBoardStore()
    store.saveVersionLine(line())
    expect(values.has(MANUAL_BOARD_KEY)).toBe(false)
    expect(JSON.parse(values.get(MANUAL_BOARD_COPY_KEY)!).versionLines).toEqual([line()])

    newPinia()
    const reloaded = useManualBoardStore()
    expect(reloaded.versionLines).toEqual([line()])
    reloaded.removeVersionLine('line-a')
    expect(JSON.parse(values.get(MANUAL_BOARD_COPY_KEY)!).versionLines).toEqual([])
  })

  it('已有v3覆盖时线配置写主键，copies只存点；导入导出可复放且v1逐位不变', () => {
    values.set(MANUAL_BOARD_KEY, JSON.stringify({ schemaVersion: 1, points: [] }))
    values.set(MANUAL_BOARD_COPY_KEY, JSON.stringify({ schemaVersion: 1, points: [] }))
    const store = useManualBoardStore()
    store.saveVersionLine(line())
    expect(JSON.parse(values.get(MANUAL_BOARD_KEY)!).versionLines).toEqual([line()])
    expect(JSON.parse(values.get(MANUAL_BOARD_COPY_KEY)!)).not.toHaveProperty('versionLines')

    const legacyMain = JSON.stringify({ schemaVersion: 1, points: [], marker: 'keep-main' })
    const legacyCopy = JSON.stringify({ schemaVersion: 1, points: [], marker: 'keep-copy' })
    values.set(LEGACY_MANUAL_BOARD_KEY, legacyMain)
    values.set(LEGACY_MANUAL_BOARD_COPY_KEY, legacyCopy)
    const exported = store.exportBoard()
    const exportedRaw = JSON.parse(exported)
    expect(exportedRaw.versionLines).toEqual([line()])

    newPinia()
    const imported = useManualBoardStore()
    // exportBoard 的既有语义包含正式 seed；这里只验证持续线随整份记录复放。
    expect(imported.importBoard(exported)).toEqual({ count: exportedRaw.points.length })
    expect(imported.versionLines).toEqual([line()])
    expect(values.get(LEGACY_MANUAL_BOARD_KEY)).toBe(legacyMain)
    expect(values.get(LEGACY_MANUAL_BOARD_COPY_KEY)).toBe(legacyCopy)
    expect(values.has(MANUAL_BOARD_COPY_KEY)).toBe(false)
    expect(JSON.parse(values.get(MANUAL_BOARD_KEY)!).versionLines).toEqual([line()])
  })

  it('旧v3导入没有持续线时正常清空当前配置，不破坏points导入', () => {
    const store = useManualBoardStore()
    store.saveVersionLine(line())
    const old = JSON.stringify({ schemaVersion: 1, points: [] })
    expect(store.importBoard(old)).toEqual({ count: 0 })
    expect(store.versionLines).toEqual([])
    expect(JSON.parse(values.get(MANUAL_BOARD_KEY)!)).not.toHaveProperty('versionLines')
  })

  it('非法持续线覆盖路径与quota均在写入前失败，内存和旧键不变', () => {
    const store = useManualBoardStore()
    store.saveVersionLine(line())
    const beforeLines = JSON.stringify(store.versionLines)
    const beforeStorage = [...values.entries()]
    const raw = JSON.parse(store.exportBoard())
    raw.versionLines[0].base.scenario.overrides[0].path = 'enemy.notWhitelisted'
    expect(() => store.importBoard(JSON.stringify(raw))).toThrow('持续线覆盖路径不受支持')
    expect(JSON.stringify(store.versionLines)).toBe(beforeLines)
    expect([...values.entries()]).toEqual(beforeStorage)

    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: () => { throw new DOMException('quota', 'QuotaExceededError') },
      removeItem: (key: string) => { values.delete(key) },
    })
    expect(() => store.saveVersionLine(line('line-b'))).toThrow()
    expect(JSON.stringify(store.versionLines)).toBe(beforeLines)
    expect([...values.entries()]).toEqual(beforeStorage)
  })
})
