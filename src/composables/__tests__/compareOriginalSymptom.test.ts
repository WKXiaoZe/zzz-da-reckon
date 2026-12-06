import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { teamPresets } from '@/data/teamPresets'
import { TRAINING_DUMMY_BOSS } from '@/data/trainingDummy'
import { computeTeamComparePoints } from '@/composables/teamCompare'
import { useCustomTeamsStore } from '@/composables/customTeams'
import { withAnalysisScenario } from '@/composables/analysisScenario'

describe('对比页原始队伍与未改副本的默认木桩复现', () => {
  it('原始场景：原队与未改副本同伤害，行内只列有效交互', async () => {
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
    expect(points.every(p => p.damage > 0)).toBe(true)
    expect(points[1]!.damage).toBe(points[0]!.damage)
    for (const point of points) {
      expect(point.difficultyDetail).toBe('无有效交互')
      expect(point.difficultyDetail).not.toContain('嘲讽取消')
      expect(point.difficultyDetail).not.toMatch(/0×|×1(?:\D|$)|修正→/)
    }
  }, 30000)
})
