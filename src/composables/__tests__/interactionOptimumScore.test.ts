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

  it('N2：所有单坐标变化都变差时，仍接受异号成对变化的改进', async () => {
    const { config } = await setupHarness([
      { agentId: '1051' }, { agentId: '1141' }, { agentId: '1451' },
    ])
    config.setActionCount(0, 'parryCount', 5)
    config.setActionCount(0, 'dodgeCounterCount', 5)
    const objective = () => {
      const dx = config.team[0]!.parryCount - 5
      const dy = config.team[0]!.dodgeCounterCount - 5
      // 任一轴单独离开原点都严格变差；只有 dx/dy 异号的组合才严格改进。
      return 100 - dx * dx - dy * dy - 4 * dx * dy
    }
    const initialDamage = objective()
    for (const [field, next] of [['parryCount', 4], ['parryCount', 6], ['dodgeCounterCount', 4], ['dodgeCounterCount', 6]] as const) {
      const old = config.team[0]![field]
      config.setActionCount(0, field, next)
      expect(objective(), field + '=' + next).toBeLessThan(initialDamage)
      config.setActionCount(0, field, old)
    }
    const calc = {
      teamTotalDamage: computed(objective),
      resourceResult: computed(() => ({
        plannedStunCount: 0,
        convergence: { timeTruncatedSeconds: 0, axisFallback: false, interactionScale: 1 },
        characters: [], axisOverlapByAction: {},
      })),
      stackTraversalResult: computed(() => {
        const dx = config.team[0]!.parryCount - 5
        const dy = config.team[0]!.dodgeCounterCount - 5
        const repaired = dx !== 0 && dy !== 0 && objective() > initialDamage
        return { skipped: repaired ? [] : [{ reason: 'energy' }], executed: {} }
      }),
      damagePoolRows: computed(() => []),
      stunPoolResult: computed(() => ({ stunCount: 0 })),
      stunCoverage: computed(() => 0),
      windowDuration: computed(() => 12),
      agentNames: computed(() => ({})),
    } as unknown as TimeWeightAllocationContext['calc']

    const defaultResult = createInteractionOptimumStrategy().allocate({
      calc, configStore: config, interactionOptions: { maximizeNetGains: true, exhaustiveSearch: false },
    })
    expect(defaultResult.damage, '默认关闭 N2，不为组合邻域支付真实求值').toBe(initialDamage)
    expect(defaultResult.note).toContain('N2真实求值0/0')

    config.setActionCount(0, 'parryCount', 5)
    config.setActionCount(0, 'dodgeCounterCount', 5)
    const result = createInteractionOptimumStrategy().allocate({
      calc, configStore: config,
      interactionOptions: { maximizeNetGains: true, exhaustiveSearch: false, pairNeighborhood: true },
    })

    expect(result.damage).toBeGreaterThan(initialDamage)
    expect(calc.stackTraversalResult.value?.skipped).toHaveLength(0)
    expect(result.note).toMatch(/N2真实求值[1-9]\d*/)
    expect(result.note).toMatch(/首个完整轴N2求值[1-9]\d*/)

    // 中间档从残轴重新起步也必须禁用 N2，不能用“已经完整所以跳过”掩盖预算回归。
    config.setActionCount(0, 'parryCount', 5)
    config.setActionCount(0, 'dodgeCounterCount', 5)
    const middle = createInteractionOptimumStrategy().allocate({
      calc, configStore: config, interactionOptions: { maximizeNetGains: false, exhaustiveSearch: false },
    })
    expect(middle.damage).toBe(initialDamage)
    expect(middle.note).toContain('N2真实求值0/0')
  })
})
