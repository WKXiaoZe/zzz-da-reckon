import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VersionNode } from '@/data/versionTimeline'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { captureState } from '@/composables/configDelta'
import {
  clearWorkbenchCellCache,
  computeWorkbenchFreeCompare,
  projectWorkbenchResult,
  workbenchCellAt,
  type FreeCompareResult,
} from '@/composables/freeCompare/engine'
import type { WorkbenchScenario } from '@/composables/freeCompare/axes'
import { METRICS } from '@/composables/freeCompare/metrics'
import {
  evaluateWorkbenchPoint,
  type EvaluateWorkbenchPointInput,
  type EvaluateWorkbenchPointResult,
} from '@/composables/pointRecompute'
import {
  adaptVersionScenarioLines,
  withVersionScenarioOverride,
} from '@/composables/versionScenarioLines'
import type { VersionScenarioLineConfig } from '@/composables/versionScenarioLineConfig'
import { setupHarness } from '@/test/harness'

const nodes: VersionNode[] = [
  { id: '0.9-1', version: '0.9', phaseLabel: '上半', label: '0.9 上半', date: '2024-06-01' },
  { id: '1.0-1', version: '1.0', phaseLabel: '上半', label: '1.0 上半', date: '2024-07-04' },
  { id: '1.0-2', version: '1.0', phaseLabel: '下半', label: '1.0 下半', date: '2024-07-30' },
  { id: '1.1-1', version: '1.1', phaseLabel: '上半', label: '1.1 上半', date: '2024-08-14' },
  { id: '1.2-1', version: '1.2', phaseLabel: '上半', label: '1.2 上半', date: '2024-09-25' },
  { id: '1.3-1', version: '1.3', phaseLabel: '上半', label: '1.3 上半', date: '2024-11-06' },
]
const releases: Record<string, string> = { early: '1.0-2', peer: '1.0-1', late: '1.1-1' }
const adapterOptions = { nodes, releaseNodeOf: (agentId: string) => releases[agentId] ?? null }

function scenario(marker: string, value: number, hp = 1_000_000, members = ['early', 'ally-a', 'ally-b']): WorkbenchScenario {
  return {
    scene: {
      base: {
        marker,
        value,
        team: members.map((agentId, slot) => ({ slot, agentId })),
      },
      delta: { enemy: { hp } },
    },
    sceneSource: 'archive',
    origin: { archiveId: 'archive-' + marker },
  }
}

function line(id: string, patch: Partial<VersionScenarioLineConfig> = {}): VersionScenarioLineConfig {
  return {
    id,
    label: id,
    niche: '测试生态位',
    anchorAgentId: 'early',
    baseVersionId: '1.0',
    base: { scenario: scenario(id + '-base', 100), sourcePointId: 'point-' + id, sourceLabel: id },
    overrides: {},
    ...patch,
  }
}

function syntheticCell(input: EvaluateWorkbenchPointInput): EvaluateWorkbenchPointResult {
  const value = Number(input.scene.base.value)
  const enemy = input.scene.delta.enemy as { hp: number }
  const engineInstanceId = input.engineInstanceId ?? 'main-thread'
  const environmentSummary = 'synthetic:' + String(input.scene.base.marker)
  const metrics = Object.fromEntries(METRICS.map((def, index) => [def.id, value + index]))
  metrics.teamTotalDamage = value
  metrics.dmgBossHpRatio = value / enemy.hp
  return {
    scene: structuredClone(input.scene),
    evaluation: {
      metrics,
      catalogGeneratedAt: 'synthetic-catalog',
      engineInstanceId,
      environmentSummary,
      declaredOnly: [],
      checks: [],
      coverageViolations: [],
    },
    provenance: {
      sceneSource: input.sceneSource ?? 'current',
      slotCodes: {},
      room: { boss: null, layerSource: null, layerBoss: null, periodCardIndex: null },
      catalogGeneratedAt: 'synthetic-catalog',
      engineInstanceId,
      environmentSummary,
      declaredOnly: [],
      overrides: [],
      ...(input.origin ? { origin: structuredClone(input.origin) } : {}),
    },
  }
}

async function realFixture(team: readonly string[]) {
  const fixture = await setupHarness(team.map(agentId => ({ agentId })))
  await fixture.catalog.loadBuildRecommendations()
  const file = await fixture.catalog.loadBossPresets()
  return { ...fixture, file, base: captureState(fixture.config) }
}

function realScenario(base: Record<string, unknown>, hp: number, archiveId: string): WorkbenchScenario {
  const enemy = base.enemy as Record<string, unknown>
  return {
    scene: { base, delta: { enemy: { ...enemy, hp } } },
    slotCodes: {
      0: { cinema: 0, wengine: 1 },
      1: { cinema: 0, wengine: 1 },
      2: { cinema: 0, wengine: 1 },
    },
    sceneSource: 'archive',
    origin: { archiveId },
  }
}

function realLine(
  id: string,
  label: string,
  niche: string,
  anchorAgentId: string,
  baseScenario: WorkbenchScenario,
  overrides: VersionScenarioLineConfig['overrides'],
): VersionScenarioLineConfig {
  return {
    id,
    label,
    niche,
    anchorAgentId,
    baseVersionId: '1.0',
    base: { scenario: baseScenario, sourcePointId: 'point-' + id + '-1.0', sourceLabel: label + ' 1.0' },
    overrides,
  }
}

function cellCounts(result: FreeCompareResult, ids: readonly string[]) {
  return Object.fromEntries(ids.map(id => [id, {
    evaluations: result.workbenchCells?.[id]?.filter(Boolean).length ?? 0,
    skipped: result.series.find(row => row.id === id)?.skipped ?? -1,
  }]))
}

beforeEach(() => clearWorkbenchCellCache())
afterEach(() => {
  clearWorkbenchCellCache()
  vi.unstubAllGlobals()
})

describe('P5 有序版本持续线集成语义', () => {
  it('不同UP、前序联动、同版多队、未知版本与显式missing都保留稀疏语义', () => {
    const early = line('early-line', { overrides: {
      '1.1': { kind: 'scenario', scenario: scenario('B', 110), sourcePointId: 'point-b' },
      '1.3': { kind: 'scenario', scenario: scenario('D', 130), sourcePointId: 'point-d' },
    } })
    const late = line('late-line', {
      anchorAgentId: 'late',
      baseVersionId: '1.2',
      base: { scenario: scenario('late-base', 200), sourcePointId: 'point-late' },
      overrides: { '1.3': { kind: 'missing', reason: '该版本尚未录入' } },
    })
    const peer = line('peer-line', {
      anchorAgentId: 'peer',
      base: { scenario: scenario('peer-base', 300, 1_000_000, ['peer', 'ally-c', 'ally-d']), sourcePointId: 'point-peer' },
    })
    const unknown = line('unknown-line', {
      anchorAgentId: 'not-in-timeline',
      baseVersionId: '',
      overrides: { '9.9': { kind: 'scenario', scenario: scenario('future', 999) } },
    })
    const badVersion = line('bad-version', {
      baseVersionId: '8.8',
      overrides: { '9.9': { kind: 'scenario', scenario: scenario('future-bad', 999) } },
    })
    const schedule = adaptVersionScenarioLines([early, late, peer, unknown, badVersion], adapterOptions)

    expect(schedule.variable.options.map(row => row.id)).toEqual(['0.9', '1.0', '1.1', '1.2', '1.3'])
    expect(schedule.lines[0]?.cells.map(cell => [cell.status, cell.sourceVersionId])).toEqual([
      ['before-up', null], ['base', '1.0'], ['override', '1.1'], ['inherited', '1.1'], ['override', '1.3'],
    ])
    expect(schedule.lines[1]?.cells.map(cell => cell.status)).toEqual([
      'before-up', 'before-up', 'missing', 'base', 'missing',
    ])
    expect(schedule.lines[1]?.cells[2]?.scenario).toBeNull()
    expect(schedule.lines[1]?.cells[4]?.scenario).toBeNull()
    expect(Object.keys(schedule.scenes[1]!.scenario as object)).toEqual(['1.2'])
    expect(schedule.scenes[0]?.members).not.toEqual(schedule.scenes[2]?.members)
    expect(schedule.scenes[0]?.id).toBe('early-line')
    expect(schedule.scenes[2]?.id).toBe('peer-line')

    const edited = withVersionScenarioOverride(early, '1.1', {
      scenario: scenario('B2', 111), sourcePointId: 'point-b2', sourceLabel: '前序新场景',
    })
    const editedCells = adaptVersionScenarioLines([edited], adapterOptions).lines[0]!.cells
    expect(editedCells[1]?.scenario?.scene.base.marker).toBe('early-line-base')
    expect(editedCells[2]?.scenario?.scene.base.marker).toBe('B2')
    expect(editedCells[3]?.scenario?.scene.base.marker).toBe('B2')
    expect(editedCells[3]?.sourceVersionId).toBe('1.1')
    expect(editedCells[4]?.scenario?.scene.base.marker).toBe('D')
    expect(early.overrides['1.1']).toMatchObject({ scenario: { scene: { base: { marker: 'B' } } } })

    expect(schedule.lines[3]?.cells.every(cell => cell.status === 'unknown-up' && cell.scenario === null)).toBe(true)
    expect(schedule.scenes[3]?.scenario).toEqual({})
    expect(schedule.lines[4]?.cells[0]?.status).toBe('before-up')
    expect(schedule.lines[4]?.cells.slice(1).every(cell => cell.status === 'missing' && cell.scenario === null)).toBe(true)
    expect(schedule.issues.join('\n')).toContain('首次 UP 未收录，需录入')
    expect(schedule.issues.join('\n')).toContain('起始场景版本 8.8 未收录，需录入')
    expect(schedule.issues.join('\n')).toContain('覆盖版本 9.9 未收录，需录入')

    const earlyAt10 = (schedule.scenes[0]!.scenario as Record<string, WorkbenchScenario>)['1.0']!
    earlyAt10.scene.base.marker = 'MUTATED'
    expect((schedule.scenes[2]!.scenario as Record<string, WorkbenchScenario>)['1.0']?.scene.base.marker).toBe('peer-base')
    expect(early.base?.scenario.scene.base.marker).toBe('early-line-base')
  })

  it('单格失败只写该格null/error，完整scene、21Y与provenance不污染其他格', async () => {
    const flaky = line('flaky', { overrides: {
      '1.1': { kind: 'scenario', scenario: scenario('bad', 200), sourcePointId: 'point-bad' },
      '1.2': { kind: 'scenario', scenario: scenario('tail', 300), sourcePointId: 'point-tail' },
    } })
    const schedule = adaptVersionScenarioLines([flaky], adapterOptions)
    const evaluate = vi.fn(async (input: EvaluateWorkbenchPointInput) => {
      if (input.scene.base.marker === 'bad') throw new Error('P5 synthetic boom')
      return syntheticCell(input)
    })
    const result = await computeWorkbenchFreeCompare(schedule.scenes, schedule.variable, {
      metricId: 'teamTotalDamage',
      engineInstanceId: 'p5-synthetic-failure',
      catalogGeneratedAt: 'synthetic-catalog',
      protocolVersion: 'manual-board-workbench/v1',
      evaluate,
    })

    expect(result.evaluations).toBe(2)
    expect(result.skipped).toBe(2)
    expect(evaluate).toHaveBeenCalledTimes(3)
    expect(result.series[0]?.values).toEqual([null, 100, null, 300, 300])
    expect(result.workbenchErrors?.flaky).toEqual([null, null, 'P5 synthetic boom', null, null])
    expect(workbenchCellAt(result, 'flaky', 2)).toBeNull()
    expect(workbenchCellAt(result, 'flaky', 3)).toBe(workbenchCellAt(result, 'flaky', 4))
    const good = workbenchCellAt(result, 'flaky', 1)
    expect(good?.scene).toEqual(flaky.base?.scenario.scene)
    expect(good?.provenance).toMatchObject({
      sceneSource: 'archive',
      origin: { archiveId: 'archive-flaky-base' },
      catalogGeneratedAt: 'synthetic-catalog',
      engineInstanceId: 'p5-synthetic-failure',
    })
    expect(METRICS.every(def => Number.isFinite(good?.evaluation.metrics[def.id]))).toBe(true)
    console.log('P5_FAILURE_COUNTS ' + JSON.stringify({
      evaluations: result.evaluations,
      skipped: result.skipped,
      evaluateCalls: evaluate.mock.calls.length,
      cells: cellCounts(result, ['flaky']),
    }))
  })
})

describe('P5 真实版本场景求值与投影', () => {
  it('直伤/异常/跨角色真实队伍共用21Y，HP按本版血量且只失效编辑格', async () => {
    // resolve.mjs 已核实：艾莲(1191)/妮可(1031)/苍角(1131)，星见雅(1091)/丽娜(1211)/月城柳(1221)，仪玄(1371)/橘福福(1391)/卢西娅·艾洛温(1451)。
    const direct = await realFixture(['1191', '1031', '1131'])
    const anomaly = await realFixture(['1091', '1211', '1221'])
    const cross = await realFixture(['1371', '1391', '1451'])
    const directBase = realScenario(direct.base, 160_000_000, 'p5-direct-1.0')
    const directOverride = realScenario(direct.base, 320_000_000, 'p5-direct-1.2')
    const anomalyBase = realScenario(anomaly.base, 180_000_000, 'p5-anomaly-1.0')
    const crossBase = realScenario(cross.base, 200_000_000, 'p5-cross-1.0')
    const missingLater = {
      '1.1': { kind: 'missing' as const, reason: 'P5 稀疏断线' },
      '1.2': { kind: 'missing' as const, reason: 'P5 稀疏断线' },
    }
    const directLine = realLine('direct', '直伤·艾莲队', '直伤', '1191', directBase, {
      '1.1': { kind: 'missing', reason: '直伤版本缺记录' },
      '1.2': { kind: 'scenario', scenario: directOverride, sourcePointId: 'point-direct-1.2', sourceLabel: '直伤 1.2' },
    })
    const anomalyLine = realLine('anomaly', '异常·雅柳队', '异常', '1091', anomalyBase, missingLater)
    const crossLine = realLine('cross', '跨角色·仪玄队', '跨角色', '1371', crossBase, missingLater)
    const realNodes = nodes.slice(0, 5)
    const anchors = new Set(['1191', '1091', '1371'])
    const options = { nodes: realNodes, releaseNodeOf: (agentId: string) => anchors.has(agentId) ? '1.0-1' : null }
    const schedule = adaptVersionScenarioLines([directLine, anomalyLine, crossLine], options)
    const common = {
      metricId: 'teamTotalDamage',
      engineInstanceId: 'p5-version-lines-integration',
      catalogGeneratedAt: direct.file.generatedAt,
      protocolVersion: 'manual-board-workbench/v1',
    }
    const calls: EvaluateWorkbenchPointInput[] = []

    await withAnalysisScenario(async analysis => {
      const evaluate = async (input: EvaluateWorkbenchPointInput) => {
        calls.push(input)
        return evaluateWorkbenchPoint({ ...input, analysis })
      }
      const first = await computeWorkbenchFreeCompare(schedule.scenes, schedule.variable, { ...common, evaluate })
      expect(first.evaluations).toBe(4)
      expect(first.skipped).toBe(8)
      expect(calls).toHaveLength(4)
      expect(first.series.map(row => row.values.map(value => value !== null))).toEqual([
        [false, true, false, true],
        [false, true, false, false],
        [false, true, false, false],
      ])

      const directCell1 = workbenchCellAt(first, 'direct', 1)
      const directCell3 = workbenchCellAt(first, 'direct', 3)
      const anomalyCell = workbenchCellAt(first, 'anomaly', 1)
      const crossCell = workbenchCellAt(first, 'cross', 1)
      expect(directCell1?.evaluation.metrics['dmgBySlot:1191']).toBeGreaterThan(0)
      expect(anomalyCell?.evaluation.metrics.dmgAnomaly).toBeGreaterThan(0)
      expect(anomalyCell?.evaluation.metrics.anomalyTriggers).toBeGreaterThan(0)
      expect(crossCell?.evaluation.metrics['dmgBySlot:1371']).toBeGreaterThan(0)
      expect(crossCell?.evaluation.metrics['stunPerSlot:1391']).toBeGreaterThan(0)
      expect(Number.isFinite(crossCell?.evaluation.metrics['dmgBySlot:1451'])).toBe(true)

      const active = [
        { id: 'direct', index: 1, cell: directCell1, source: directBase },
        { id: 'direct', index: 3, cell: directCell3, source: directOverride },
        { id: 'anomaly', index: 1, cell: anomalyCell, source: anomalyBase },
        { id: 'cross', index: 1, cell: crossCell, source: crossBase },
      ]
      for (const row of active) {
        expect(row.cell).not.toBeNull()
        expect(row.cell?.scene.base).toEqual(row.source.scene.base)
        expect(row.cell?.scene.delta.enemy).toEqual(row.source.scene.delta.enemy)
        expect(row.cell?.provenance).toMatchObject({
          sceneSource: 'archive',
          origin: row.source.origin,
          catalogGeneratedAt: direct.file.generatedAt,
          engineInstanceId: common.engineInstanceId,
        })
        expect(METRICS.every(def => Number.isFinite(row.cell?.evaluation.metrics[def.id]))).toBe(true)
        expect(Object.keys(row.cell?.evaluation.metrics ?? {}).some(key => key.startsWith('line:'))).toBe(true)
      }

      expect(METRICS).toHaveLength(21)
      for (const def of METRICS) {
        const projected = projectWorkbenchResult(first, schedule.scenes, schedule.variable, def.id)
        expect(projected.metricId).toBe(def.id)
        expect(projected.evaluations).toBe(0)
        expect(projected.skipped).toBe(8)
        expect(projected.series.every(row => row.values[0] === null && row.values[2] === null)).toBe(true)
      }
      expect(calls).toHaveLength(4)

      const hpProjection = projectWorkbenchResult(first, schedule.scenes, schedule.variable, 'dmgBossHpRatio')
      const hpValues = hpProjection.series.find(row => row.id === 'direct')?.values
      expect(hpValues?.[0]).toBeNull()
      expect(hpValues?.[2]).toBeNull()
      expect(hpValues?.[1]).toBe(directCell1!.evaluation.metrics.teamTotalDamage! / 160_000_000)
      expect(hpValues?.[3]).toBe(directCell3!.evaluation.metrics.teamTotalDamage! / 320_000_000)
      expect(hpProjection.series.find(row => row.id === 'anomaly')?.values[3]).toBeNull()
      expect(hpProjection.series.find(row => row.id === 'cross')?.values[3]).toBeNull()

      const cached = await computeWorkbenchFreeCompare(schedule.scenes, schedule.variable, { ...common, evaluate })
      expect(cached.evaluations).toBe(0)
      expect(cached.skipped).toBe(8)
      expect(calls).toHaveLength(4)
      expect(workbenchCellAt(cached, 'direct', 1)).toBe(directCell1)
      expect(workbenchCellAt(cached, 'anomaly', 1)).toBe(anomalyCell)
      expect(workbenchCellAt(cached, 'cross', 1)).toBe(crossCell)

      const editedDirect = withVersionScenarioOverride(directLine, '1.2', {
        scenario: realScenario(direct.base, 480_000_000, 'p5-direct-1.2-edited'),
        sourcePointId: 'point-direct-1.2-edited',
        sourceLabel: '只编辑直伤1.2',
      })
      const editedSchedule = adaptVersionScenarioLines([editedDirect, anomalyLine, crossLine], options)
      const edited = await computeWorkbenchFreeCompare(editedSchedule.scenes, editedSchedule.variable, { ...common, evaluate })
      expect(edited.evaluations).toBe(1)
      expect(edited.skipped).toBe(8)
      expect(calls).toHaveLength(5)
      expect(calls.at(-1)?.origin?.archiveId).toBe('p5-direct-1.2-edited')
      expect(workbenchCellAt(edited, 'direct', 1)).toBe(directCell1)
      expect(workbenchCellAt(edited, 'anomaly', 1)).toBe(anomalyCell)
      expect(workbenchCellAt(edited, 'cross', 1)).toBe(crossCell)
      expect(workbenchCellAt(edited, 'direct', 3)).not.toBe(directCell3)
      expect(workbenchCellAt(edited, 'direct', 3)?.provenance.origin?.archiveId).toBe('p5-direct-1.2-edited')

      console.log('P5_REAL_CELL_COUNTS ' + JSON.stringify({
        cold: { evaluations: first.evaluations, skipped: first.skipped, cells: cellCounts(first, ['direct', 'anomaly', 'cross']) },
        cached: { evaluations: cached.evaluations, skipped: cached.skipped },
        editedOneVersion: { evaluations: edited.evaluations, skipped: edited.skipped, evaluateCalls: calls.length },
        projections: { metrics: METRICS.length, newEvaluations: 0 },
      }))
      console.log('P5_REAL_METRICS ' + JSON.stringify({
        direct: { teamTotalDamage: directCell1?.evaluation.metrics.teamTotalDamage, direct1191: directCell1?.evaluation.metrics['dmgBySlot:1191'] },
        anomaly: { dmgAnomaly: anomalyCell?.evaluation.metrics.dmgAnomaly, anomalyTriggers: anomalyCell?.evaluation.metrics.anomalyTriggers },
        cross: { direct1371: crossCell?.evaluation.metrics['dmgBySlot:1371'], stun1391: crossCell?.evaluation.metrics['stunPerSlot:1391'], damage1451: crossCell?.evaluation.metrics['dmgBySlot:1451'] },
      }))
    }, direct.config)
  }, 240_000)
})
