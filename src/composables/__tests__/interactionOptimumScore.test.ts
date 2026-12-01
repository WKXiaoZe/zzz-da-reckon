import { computed } from 'vue'
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { createInteractionOptimumStrategy } from '@/composables/interactionOptimum'
import type { TimeWeightAllocationContext } from '@/composables/timeWeightAllocation'

describe('交互 Score 的同刻可行性缓存', () => {
  it.each([
    { initialParry: 0, exhaustiveSearch: false },
    { initialParry: 0, exhaustiveSearch: true },
    { initialParry: 30, exhaustiveSearch: false, secondSlot: false },
    { initialParry: 30, exhaustiveSearch: true, secondSlot: false },
  ])('初始弹刀=$initialParry exhaustive=$exhaustiveSearch：合法远邻仍评分，缓存命中不重复读资源', async ({ initialParry, exhaustiveSearch, secondSlot }) => {
    const { config } = await setupHarness([
      { agentId: '1051' }, { agentId: '1141' }, { agentId: '1451' },
    ])
    for (let slot = 0; slot < 3; slot++) {
      config.setActionCount(slot, 'parryCount', slot === 0 || (slot === 1 && secondSlot !== false) ? initialParry : 0)
      config.setActionCount(slot, 'dodgeCounterCount', 0)
    }
    const totals: number[] = []
    let resourceReads = 0
    const totalOf = () => config.team.reduce((sum, row) => sum + row.parryCount + row.dodgeCounterCount, 0)
    const initialTotal = totalOf()
    const resourceResult = computed(() => {
      totalOf() // 与真实引擎一样随交互状态失效；缓存命中时不应被 better() 再触发。
      resourceReads++
      return {
        plannedStunCount: 0,
        convergence: { timeTruncatedSeconds: 0, axisFallback: false, interactionScale: 1 },
        characters: [], axisOverlapByAction: {},
      }
    })
    const calc = {
      // 起点以内边际为正、向外平坦：两侧 ±1 都不会被接受，搜索必然进入远邻扫描。
      teamTotalDamage: computed(() => {
        const total = totalOf()
        totals.push(total)
        return Math.min(total, initialTotal)
      }),
      resourceResult,
      stackTraversalResult: computed(() => null),
      damagePoolRows: computed(() => []),
      stunPoolResult: computed(() => ({ stunCount: 0 })),
      stunCoverage: computed(() => 0),
      windowDuration: computed(() => 12),
      agentNames: computed(() => ({})),
    } as unknown as TimeWeightAllocationContext['calc']

    const result = createInteractionOptimumStrategy().allocate({
      calc, configStore: config, interactionOptions: { maximizeNetGains: true, exhaustiveSearch },
    })

    expect(totals.some(total => total > initialTotal), '合法远邻仍被完整评分').toBe(true)
    expect(result.damage).toBe(initialTotal)
    expect(resourceReads, '每次引擎求值只读一份同刻资源结果；Score 缓存命中不得暗中重算').toBe(totals.length)
  })
})
