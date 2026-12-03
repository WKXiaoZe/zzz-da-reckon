import { describe, expect, it } from 'vitest'
import { MANUAL_BOARD_POINTS } from '@/data/manualBoardData'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { restoreStateDelta } from '@/composables/configDelta'
import { pointSceneOf } from '@/composables/manualBoard'
import { setupHarness } from '@/test/harness'

const CASES = [
  { id: 'yeshuguang-liuyin-qianxia-b27', absorb: 0, guichen: 1, qianxia: true },
  { id: 'yeshuguang-liuyin-zhao-b31', absorb: 0, guichen: 1, qianxia: false },
  { id: 'yeshuguang-qianxia-zhao-b33', absorb: 0, guichen: 1, qianxia: true },
  { id: 'yeshuguang-liuyin-zhao-b34', absorb: 0, guichen: 0.65, qianxia: false },
] as const

const ACTUAL_DAMAGE = {
  'yeshuguang-liuyin-qianxia-b27': 211714157,
  'yeshuguang-liuyin-zhao-b31': 179429984,
  'yeshuguang-qianxia-zhao-b33': 150072368,
  'yeshuguang-liuyin-zhao-b34': 172250773,
} as const

describe('叶瞬光三队人工板 · 默认引擎场景', () => {
  it('四个点位不使用测试交互覆盖，详情重放 DPS 逐位一致且动态吸收为零', async () => {
    await setupHarness([])
    for (const testCase of CASES) {
      const point = MANUAL_BOARD_POINTS.find(p => p.id === testCase.id)
      expect(point, testCase.id).toBeDefined()
      const scene = pointSceneOf(point!)
      expect(scene).toBeDefined()
      expect(scene!.delta).not.toHaveProperty('interactionOverrides')
      const replay = await withAnalysisScenario(scenario => {
        restoreStateDelta(scenario.config, scene!.base, scene!.delta)
        const result = scenario.calc.resourceResult.value
        const rows = result?.characters.flatMap(c => c.executions) ?? []
        const liuyin = result?.characters.find(c => c.agentId === '1481')
        return {
          damage: scenario.calc.teamTotalDamage.value,
          absorb: scenario.config.mechanicSettings['time.comboAlignAbsorbRatio'],
          overflow: result?.overflowSeconds ?? 0,
          dynamicAbsorb: result?.characters.reduce((sum, c) => sum + (c.timeAllocation.dynamicComboAlignSeconds ?? 0), 0) ?? 0,
          iterations: result?.iterations ?? 0,
          outerRounds: result?.convergence.outerRounds,
          outerExit: result?.convergence.outerExit,
          qianxiaCuts: (result?.truncationCuts ?? []).filter(c => c.moveId === '1491007' || c.moveId === '1491008'),
          guichen: rows.find(row => row.moveId === '1431019'),
          bubblegum: rows.find(row => row.moveId === '1491007'),
          photo: rows.find(row => row.moveId === '1491008'),
          farewells: rows.filter(row => row.moveId === '1481009').map(row => ({
            count: row.count,
            moveName: row.moveName,
            comboAlignRatio: row.comboAlignRatio,
            totalComboAlignTime: row.totalComboAlignTime,
            skillTableNote: row.skillTableNote,
          })),
          liuyinSource: liuyin?.liuyinMechanicSource ?? null,
        }
      })
      console.log('[four-battle]' + JSON.stringify({
        id: testCase.id,
        damage: replay.damage,
        actual: ACTUAL_DAMAGE[testCase.id],
        errorPct: (replay.damage / ACTUAL_DAMAGE[testCase.id] - 1) * 100,
        overflow: replay.overflow,
        absorb: replay.absorb,
        dynamicAbsorb: replay.dynamicAbsorb,
        iterations: replay.iterations,
        outerRounds: replay.outerRounds,
        outerExit: replay.outerExit,
        qianxiaMainEx: replay.bubblegum?.count ?? 0,
        qianxiaPhoto: replay.photo?.count ?? 0,
        qianxiaCuts: replay.qianxiaCuts,
        farewells: replay.farewells,
        liuyinSource: replay.liuyinSource,
      }))
      expect.soft(Math.abs(replay.damage / 180 - point!.dps),
        `${testCase.id}: 重放 ${replay.damage}，存档 ${point!.dps * 180}`).toBeLessThanOrEqual(1e-6)
      expect(replay.absorb).toBe(testCase.absorb)
      expect(replay.dynamicAbsorb).toBeCloseTo(0, 10)
      expect(replay.guichen?.comboAlignRatio).toBe(testCase.guichen)
      expect(replay.guichen?.comboAlignSource).toBe('setting')
      if (testCase.qianxia) {
        expect(replay.bubblegum?.comboAlignRatio).toBeCloseTo(0.916 / 1.649, 12)
        expect(replay.photo?.comboAlignRatio).toBe(1)
        expect(replay.photo?.comboAlignSource).toBe('setting')
        expect(replay.photo?.totalComboAlignTime).toBeCloseTo(replay.photo?.totalTime ?? 0, 6)
        const mainBefore = replay.qianxiaCuts.find(c => c.moveId === '1491007')?.countBefore ?? replay.bubblegum?.count
        const photoBefore = replay.qianxiaCuts.find(c => c.moveId === '1491008')?.countBefore ?? replay.photo?.count
        expect.soft(photoBefore).toBe(mainBefore)
      }
    }
  }, 120_000)
})
