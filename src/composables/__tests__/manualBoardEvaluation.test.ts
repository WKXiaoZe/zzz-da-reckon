import { afterEach, describe, expect, it, vi } from 'vitest'
import { evaluateWorkbenchPoint, type EvaluateWorkbenchPointInput } from '@/composables/pointRecompute'
import { captureState, restoreStateDelta } from '@/composables/configDelta'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { METRICS, TOTAL_KEY } from '@/composables/freeCompare/metrics'
import { setupHarness } from '@/test/harness'
import type { PointOverride } from '@/types/pointOverride'
import type { PointScene } from '@/types/configDelta'
import type { WorkbenchRoomSelection } from '@/composables/bossRoom'

async function workbenchFixture() {
  const { catalog, config } = await setupHarness([
    { agentId: '1371' },
    { agentId: '1391' },
    { agentId: '1451' },
  ])
  const file = await catalog.loadBossPresets()
  const boss = file.bosses.find(item => item.phases.length > 0 && !item.defaults.invincibleTime)!
  const phase = boss.phases[0]!
  config.team[0]!.parryCount = 2
  config.team[0]!.dodgeCounterCount = 3
  config.team[1]!.parryCount = 1
  config.team[2]!.dodgeCounterCount = 4
  config.setComboAlignOverride(0, 'basic_attack', 0.25)
  config.setEnemy({ ...config.enemy, stunCountLock: 3 })
  const scene: PointScene = { base: captureState(config), delta: {} }
  const room: WorkbenchRoomSelection = {
    boss: { presetId: boss.id, phaseId: phase.phaseId, zoneKey: phase.zoneKey },
    layerSource: 'same',
    layerBoss: null,
    periodCardIndex: null,
  }
  const overrides: PointOverride[] = [
    {
      id: 'ov:enemy.hp', path: 'enemy.hp', value: 123456789, scope: 'enemy',
      label: '敌人血量', source: 'user', knobId: 'enemyHp', param: '',
    },
    {
      id: 'ov:enemy.stunCountLock', path: 'enemy.stunCountLock', value: 5, scope: 'enemy',
      label: '锁定失衡次数', source: 'user', knobId: 'stunCountLock', param: '',
    },
  ]
  return {
    file, boss, phase, scene, room, overrides,
    slotCodes: { 0: { cinema: 2, wengine: 1 } },
  }
}

function effectiveState(scene: PointScene) {
  return withAnalysisScenario(scenario => {
    restoreStateDelta(scenario.config, scene.base, scene.delta)
    return captureState(scenario.config)
  })
}

function enemyOf(state: Record<string, unknown>) {
  return state.enemy as { hp: number; defense: number; stunCountLock: number }
}

function interactionRows(state: Record<string, unknown>) {
  return (state.team as Array<Record<string, unknown>>).map(row => ({
    parryCount: row.parryCount,
    dodgeCounterCount: row.dodgeCounterCount,
  }))
}

function overriddenInput(f: Awaited<ReturnType<typeof workbenchFixture>>): EvaluateWorkbenchPointInput {
  return {
    scene: f.scene,
    room: f.room,
    slotCodes: f.slotCodes,
    overrides: f.overrides,
    sceneSource: 'archive',
    origin: { presetId: f.boss.id, phaseId: f.phase.phaseId, cardIndex: null },
    engineInstanceId: 'p1-test',
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('人工操作台 P1 求值', () => {
  it('装配顺序为 scene→room→slotCodes→overrides，人工背景覆盖最后生效且队伍规则保持', async () => {
    const f = await workbenchFixture()
    const roomOnly = await evaluateWorkbenchPoint({
      scene: f.scene, room: f.room, slotCodes: f.slotCodes,
    })
    const assembled = await effectiveState(roomOnly.scene)
    expect(enemyOf(assembled).hp).toBe(Math.round(f.phase.hp))
    expect(enemyOf(assembled).defense).toBe(Math.round(f.phase.defense))
    expect(enemyOf(assembled).stunCountLock).toBe(3)
    expect((assembled.team as Array<{ cinemaLevel: number }>)[0]!.cinemaLevel).toBe(2)
    expect(assembled.comboAlignOverrides).toEqual({ '1371': { basic_attack: 0.25 } })
    expect(interactionRows(assembled)).toEqual(interactionRows(f.scene.base))
    expect(roomOnly.evaluation.checks.find(row => row.id === 'interactions')?.changed).toBe(false)
    expect(roomOnly.evaluation.coverageViolations).toEqual([])

    const overridden = await evaluateWorkbenchPoint(overriddenInput(f))
    const effective = await effectiveState(overridden.scene)
    expect(enemyOf(effective).hp).toBe(123456789)
    expect(enemyOf(effective).hp).not.toBe(Math.round(f.phase.hp))
    expect(enemyOf(effective).defense).toBe(Math.round(f.phase.defense))
    expect(enemyOf(effective).stunCountLock).toBe(5)
    expect((effective.team as Array<{ cinemaLevel: number }>)[0]!.cinemaLevel).toBe(2)
    expect(effective.comboAlignOverrides).toEqual({ '1371': { basic_attack: 0.25 } })
    expect(interactionRows(effective)).toEqual(interactionRows(f.scene.base))
    expect(overridden.evaluation.checks.find(row => row.id === 'stunLock')).toMatchObject({
      before: 3, after: 5, changed: true,
    })
    expect(overridden.evaluation.checks.find(row => row.id === 'interactions')?.changed).toBe(false)
  }, 120_000)

  it('同一次求值返回 21 项 METRICS、line:* 总 DPS 闭合及 checks/environment/provenance', async () => {
    const f = await workbenchFixture()
    const result = await evaluateWorkbenchPoint(overriddenInput(f))
    const { evaluation, provenance } = result
    const metrics = evaluation.metrics

    expect(METRICS).toHaveLength(21)
    for (const def of METRICS) {
      expect(Number.isFinite(metrics[def.id]), '缺指标或指标非有限数：' + def.id).toBe(true)
    }
    const lineKeys = Object.keys(metrics).filter(key => key.startsWith('line:'))
    expect(lineKeys.length).toBeGreaterThan(0)
    const lineDps = lineKeys.reduce((sum, key) => sum + metrics[key]!, 0)
    expect(metrics[TOTAL_KEY]).toBeGreaterThan(0)
    expect(Math.abs(metrics[TOTAL_KEY]! - lineDps) / Math.max(1, metrics[TOTAL_KEY]!)).toBeLessThanOrEqual(1e-12)

    expect(evaluation.checks.map(row => row.id)).toEqual(['gold', 'interactions', 'stunLock', 'battleTime'])
    expect(evaluation.environmentSummary).toContain(f.boss.name)
    expect(evaluation.environmentSummary).toContain(f.phase.phaseId)
    expect(evaluation.catalogGeneratedAt).toBe(f.file.generatedAt)
    expect(evaluation.engineInstanceId).toBe('p1-test')
    expect(evaluation.declaredOnly).toEqual(provenance.declaredOnly)
    expect(provenance).toMatchObject({
      sceneSource: 'archive',
      slotCodes: { '0': { cinema: 2, wengine: 1 } },
      room: f.room,
      engineInstanceId: 'p1-test',
      origin: { presetId: f.boss.id, phaseId: f.phase.phaseId, cardIndex: null },
    })
    expect(provenance.overrides).toEqual(f.overrides)
  }, 120_000)
})
