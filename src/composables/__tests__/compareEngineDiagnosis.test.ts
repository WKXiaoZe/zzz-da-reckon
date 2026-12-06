import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { teamPresets } from '@/data/teamPresets'
import { TRAINING_DUMMY_BOSS } from '@/data/trainingDummy'
import { computeTeamComparePoints } from '@/composables/teamCompare'
import { useCustomTeamsStore } from '@/composables/customTeams'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { restoreStateDelta } from '@/composables/configDelta'

describe('对比页真实装配伤害分解诊断', () => {
  it('原队与未改副本的重放总伤、逐行分解均一致，分解求和覆盖总伤', async () => {
    await setupHarness(
      [{ agentId: '1431' }, { agentId: '1481' }, { agentId: '1491' }],
      { fixtures: 'product', recommendedBuild: true, productionBasicWeights: true },
    )
    const original = teamPresets.find(p => p.id === 'auto-1431-1481-1491')!
    const custom = useCustomTeamsStore()
    const engines = ['14143', '14148', '14149']
    const ids = custom.copyConfigurations(original, [{
      name: original.name + '（副本）',
      slotCodes: original.team.map((_, slot) => ({ cinema: 0, wengine: 1, wEngineId: engines[slot] })),
    }])
    const copy = custom.toCustomPreset(custom.byId(ids[0]!)!)
    const points = await withAnalysisScenario(scenario => computeTeamComparePoints(scenario, {
      presets: [original, copy],
      goldLevels: [],
      fixedConfigurations: true,
      boss: TRAINING_DUMMY_BOSS,
      phase: TRAINING_DUMMY_BOSS.phases[0]!,
      buffs: [],
      collectScenes: true,
    }))
    expect(points).toHaveLength(2)

    const snapshots = []
    for (const point of points) {
      const snapshot = await withAnalysisScenario(scenario => {
        restoreStateDelta(scenario.config, point.scene!.base, point.scene!.delta)
        const damage = scenario.calc.teamTotalDamage.value
        const rows = scenario.calc.damagePoolRows.value.map(row => ({
          type: row.type,
          name: row.name,
          totalDamage: row.totalDamage,
        }))
        return { damage, rows }
      })
      expect(snapshot.damage).toBe(point.damage)
      const rowsSum = snapshot.rows.reduce((sum, row) => sum + row.totalDamage, 0)
      expect(Math.abs(rowsSum - snapshot.damage)).toBeLessThanOrEqual(1e-6)
      snapshots.push({ point, ...snapshot, rowsSum })
    }
    expect(snapshots[1]!.damage).toBe(snapshots[0]!.damage)
    expect(snapshots[1]!.rows).toEqual(snapshots[0]!.rows)

  }, 30000)
})
