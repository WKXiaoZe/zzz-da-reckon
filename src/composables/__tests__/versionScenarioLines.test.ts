import { describe, expect, it } from 'vitest'
import type { PointScene } from '@/types/configDelta'
import type { VersionNode } from '@/data/versionTimeline'
import type { BoardPoint } from '@/composables/manualBoard'
import type { WorkbenchScenario } from '@/composables/freeCompare/axes'
import {
  normalizeVersionScenarioLines,
  type VersionScenarioLineConfig,
} from '@/composables/versionScenarioLineConfig'
import {
  adaptVersionScenarioLines,
  versionScenarioLineFromPoint,
  withVersionScenarioOverride,
} from '@/composables/versionScenarioLines'

const nodes: VersionNode[] = [
  { id: '1.0-1', version: '1.0', phaseLabel: '上半', label: '1.0 上半', date: '2024-07-04' },
  { id: '1.0-2', version: '1.0', phaseLabel: '下半', label: '1.0 下半', date: '2024-07-30' },
  { id: '1.1-1', version: '1.1', phaseLabel: '上半', label: '1.1 上半', date: '2024-08-14' },
  { id: '2.0-1', version: '2.0', phaseLabel: '上半', label: '2.0 上半', date: '2025-06-06' },
  { id: '2.1-1', version: '2.1', phaseLabel: '上半', label: '2.1 上半', date: '2025-07-16' },
]
const releases: Record<string, string> = { early: '1.0-2', late: '1.1-1' }
const options = { nodes, releaseNodeOf: (agentId: string) => releases[agentId] ?? null }

function scenario(marker: string, members = ['early', 'ally-a', 'ally-b'], hp = 100): WorkbenchScenario {
  const scene = {
    base: { marker, team: members.map((agentId, slot) => ({ slot, agentId })) },
    delta: { enemy: { hp } },
  } as unknown as PointScene
  return { scene, overrides: [{ id: marker } as never] }
}

function line(id: string, patch: Partial<VersionScenarioLineConfig> = {}): VersionScenarioLineConfig {
  return {
    id,
    label: id,
    niche: '击破',
    anchorAgentId: 'early',
    baseVersionId: '1.0',
    base: { scenario: scenario(`${id}-base`), sourcePointId: `point-${id}` },
    overrides: {},
    ...patch,
  }
}

describe('有序版本持续线 adapter', () => {
  it('上下半折叠为有序版本；两条线各自从首次UP版本开始，UP前=null', () => {
    const result = adaptVersionScenarioLines([
      line('early-line'),
      line('late-line', { anchorAgentId: 'late', baseVersionId: '1.1' }),
    ], options)
    expect(result.variable.options).toEqual([
      { id: '1.0', label: '1.0' }, { id: '1.1', label: '1.1' },
      { id: '2.0', label: '2.0' }, { id: '2.1', label: '2.1' },
    ])
    expect(result.lines[0]?.up).toMatchObject({ nodeId: '1.0-2', versionId: '1.0', status: 'known', source: 'versionTimeline' })
    expect(result.lines[0]?.cells.map(cell => cell.status)).toEqual(['base', 'inherited', 'inherited', 'inherited'])
    expect(result.lines[1]?.cells.map(cell => cell.status)).toEqual(['before-up', 'base', 'inherited', 'inherited'])
    expect(result.scenes[1]?.scenario).not.toHaveProperty('1.0')
    expect(result.scenes[1]?.scenario).toHaveProperty('1.1')
    expect(result.scenes[1]?.scenario).not.toHaveProperty('0')
  })

  it('前序override只联动未覆盖后序；显式覆盖版本及base保持独立', () => {
    const original = line('chain', { overrides: {
      '1.1': { kind: 'scenario', scenario: scenario('B'), sourcePointId: 'point-b' },
      '2.1': { kind: 'scenario', scenario: scenario('D'), sourcePointId: 'point-d' },
    } })
    const before = adaptVersionScenarioLines([original], options).lines[0]!
    expect(before.cells.map(cell => [cell.status, cell.sourceVersionId])).toEqual([
      ['base', '1.0'], ['override', '1.1'], ['inherited', '1.1'], ['override', '2.1'],
    ])
    const changed = withVersionScenarioOverride(original, '1.1', { scenario: scenario('B2'), sourcePointId: 'point-b2' })
    const after = adaptVersionScenarioLines([changed], options).lines[0]!
    expect(after.cells[0]?.scenario?.scene.base.marker).toBe('chain-base')
    expect(after.cells[1]?.scenario?.scene.base.marker).toBe('B2')
    expect(after.cells[2]?.scenario?.scene.base.marker).toBe('B2')
    expect(after.cells[3]?.scenario?.scene.base.marker).toBe('D')
    expect(after.cells[2]?.reason).toContain('继承 1.1')
    expect(original.overrides['1.1']).toMatchObject({ scenario: { scene: { base: { marker: 'B' } } } })
  })

  it('显式missing与缺base持续为null，直到下一显式场景；稀疏schedule不补0', () => {
    const result = adaptVersionScenarioLines([line('gaps', { overrides: {
      '1.1': { kind: 'missing', reason: '该版本无记录' },
      '2.1': { kind: 'scenario', scenario: scenario('return') },
    } })], options)
    const cells = result.lines[0]!.cells
    expect(cells.map(cell => cell.status)).toEqual(['base', 'missing', 'missing', 'override'])
    expect(cells.slice(1, 3).every(cell => cell.scenario === null)).toBe(true)
    expect(cells[2]?.reason).toBe('该版本无记录')
    expect(Object.keys(result.scenes[0]!.scenario as object)).toEqual(['1.0', '2.1'])

    const delayed = adaptVersionScenarioLines([line('delayed', { baseVersionId: '2.0' })], options).lines[0]!
    expect(delayed.cells.map(cell => cell.status)).toEqual(['missing', 'missing', 'base', 'inherited'])
  })

  it('同版多主C/多队是独立系列，所有版本场景深拷且不污染其他线或输入', () => {
    const a = line('a')
    const b = line('b', { base: { scenario: scenario('b-base', ['main-b', 'x', 'y']) } })
    const result = adaptVersionScenarioLines([a, b], options)
    expect(result.scenes.map(spec => spec.id)).toEqual(['a', 'b'])
    expect(result.scenes[0]?.members).toEqual(['early', 'ally-a', 'ally-b'])
    expect(result.scenes[1]?.members).toEqual(['main-b', 'x', 'y'])
    const a0 = (result.scenes[0]?.scenario as Record<string, WorkbenchScenario>)['1.0']!
    const a1 = (result.scenes[0]?.scenario as Record<string, WorkbenchScenario>)['1.1']!
    a0.scene.base.marker = 'MUTATED'
    a0.scene.delta.enemy = { hp: 999 }
    expect(a1.scene.base.marker).toBe('a-base')
    expect((result.scenes[1]?.scenario as Record<string, WorkbenchScenario>)['1.0']?.scene.base.marker).toBe('b-base')
    expect(a.base?.scenario.scene.base.marker).toBe('a-base')
    expect(a.base?.scenario.scene.delta.enemy).toEqual({ hp: 100 })
    expect(result.lines[0]?.cells[0]?.sourcePointId).toBe('point-a')
    expect(result.lines[0]?.cells[1]?.sourcePointId).toBe('point-a')
  })

  it('未知UP与未知覆盖版本只给需录入问题，不猜起点、不应用未知场景', () => {
    const result = adaptVersionScenarioLines([
      line('unknown', { anchorAgentId: 'not-in-timeline', baseVersionId: '', overrides: {
        '9.9': { kind: 'scenario', scenario: scenario('future') },
      } }),
      line('bad-base', { baseVersionId: '8.8' }),
    ], options)
    expect(result.issues).toHaveLength(3)
    expect(result.issues.join('\n')).toContain('首次 UP 未收录，需录入')
    expect(result.issues.join('\n')).toContain('覆盖版本 9.9 未收录，需录入')
    expect(result.issues.join('\n')).toContain('起始场景版本 8.8 未收录，需录入')
    expect(result.lines[0]?.cells.every(cell => cell.status === 'unknown-up' && cell.scenario === null)).toBe(true)
    expect(result.scenes[0]?.scenario).toEqual({})
    expect(result.lines[1]?.cells.every(cell => cell.status === 'missing')).toBe(true)
  })

  it('点→线保留pool场景/provenance和实际base版本，持续线UP仍独立解析', () => {
    const point: BoardPoint = {
      id: 'p1', mainAgentId: 'early', teammates: ['a', 'b'], versionNodeId: '2.0-1',
      label: '二版本队', dps: 1, dpsDeviation: 0,
      scene: scenario('axis').scene, poolScene: scenario('pool').scene,
      params: [], adjustments: [], derivedFrom: null, note: '', createdAt: '', dpsSource: 'engine',
    }
    const created = versionScenarioLineFromPoint(point, { id: 'new-line', niche: '同生态位' }, options)
    expect(created).toMatchObject({ id: 'new-line', anchorAgentId: 'early', baseVersionId: '2.0', niche: '同生态位' })
    expect(created.base).toMatchObject({ sourcePointId: 'p1', sourceLabel: '二版本队', scenario: { scene: { base: { marker: 'pool' } } } })
    const result = adaptVersionScenarioLines([created], options).lines[0]!
    expect(result.up.versionId).toBe('1.0')
    expect(result.cells.map(cell => cell.status)).toEqual(['missing', 'missing', 'base', 'inherited'])

    const unknown = versionScenarioLineFromPoint({ ...point, versionNodeId: '9.9-1' }, { id: 'unknown-point' }, options)
    expect(unknown.baseVersionId).toBe('9.9-1')
    expect(adaptVersionScenarioLines([unknown], options).issues.join('\n')).toContain('起始场景版本 9.9-1 未收录，需录入')
  })

  it('override编辑支持设置、显式缺失、恢复继承，配置规范化可复放且不伪造坏场景', () => {
    const original = line('editable')
    const overridden = withVersionScenarioOverride(original, '1.1', { scenario: scenario('new') })
    const missing = withVersionScenarioOverride(overridden, '1.1', null)
    const restored = withVersionScenarioOverride(missing, '1.1', undefined)
    expect(overridden.overrides['1.1']).toMatchObject({ kind: 'scenario' })
    expect(missing.overrides['1.1']).toEqual({ kind: 'missing', reason: '用户标记需录入' })
    expect(restored.overrides).toEqual({})
    expect(original.overrides).toEqual({})

    const normalized = normalizeVersionScenarioLines(JSON.parse(JSON.stringify([overridden])))
    expect(normalized).toEqual([overridden])
    const invalid = normalizeVersionScenarioLines([{ ...overridden, base: { scenario: { scene: { base: null, delta: {} } } } }])
    expect(invalid[0]?.base).toBeNull()
  })
})
