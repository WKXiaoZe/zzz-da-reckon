import { beforeEach, describe, expect, it } from 'vitest'
import { mockStaticFetch, newPinia, setupHarness } from '@/test/harness'
import { applyTeamPresetConfig } from '@/composables/teamCompare'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { runInnerLoop } from '@/core/resource/innerLoop'
import type { ResourceCalcConfig } from '@/types/resource'
import { innerConvergenceText } from '@/views/resultConvergence'

beforeEach(() => {
  newPinia()
  mockStaticFetch()
})

async function evaluate(team: [string, string, string]) {
  const { config, catalog } = await setupHarness(['', '', ''])
  await catalog.loadBuildRecommendations()
  const preset = {
    id: 'inner-exit-test', team, interactions: [], bossId: '953', bossModLevel: 1,
  } as unknown as Parameters<typeof applyTeamPresetConfig>[1]
  for (let i = 0; i < 3; i++) config.setAgent(i, team[i]!)
  applyTeamPresetConfig(config, preset)
  const calc = useResourceCalc()
  return calc.resourceResult.value!
}

describe('内层收敛出口诊断', () => {
  it('1631 整数环是已选确定停点，不得与迭代耗尽混为同一状态', async () => {
    const result = await evaluate(['1631', '1481', '1311'])
    expect(result.converged).toBe(false)
    expect(result.iterations).toBe(2)
    expect(result.convergence.outerConverged).toBe(true)
    expect(result.convergence.innerExit).toBe('integerCycle')
  }, 120_000)

  it('1431 真不动点仍报告 stable', async () => {
    const result = await evaluate(['1431', '1481', '1311'])
    expect(result.converged).toBe(true)
    expect(result.convergence.innerExit).toBe('stable')
  }, 120_000)

  it('零迭代预算明确报告 maxIter，而不是伪造 integer-cycle', () => {
    const result = runInnerLoop([], { configs: [], config: {} as ResourceCalcConfig, maxIter: 0 })
    expect(result.clean).toBe(false)
    expect(result.exit).toBe('maxIter')
  })

  it('展示文案区分 stable、integerCycle 与 maxIter', () => {
    expect(innerConvergenceText(true, 'stable')).toBe('已收敛')
    expect(innerConvergenceText(false, 'integerCycle')).toBe('整数环（已选不透支停点）')
    expect(innerConvergenceText(false, 'maxIter')).toBe('未收敛（已达最大迭代次数）')
  })
})
