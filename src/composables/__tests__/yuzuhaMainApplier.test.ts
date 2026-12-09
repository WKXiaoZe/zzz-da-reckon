import { describe, expect, it, vi } from 'vitest'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { getMainApplierSlot } from '@/core/anomalyPool/helpers'
import { setupHarness } from '@/test/harness'
import type { AnomalyContribution } from '@/types/resource'

const TRANSFER_MOVE_IDS = new Set(['1411020', '1411021'])
const LEGACY_PROBE = process.env.YUZUHA_MAIN_APPLIER_LEGACY === '1'
const OLD_ENGINE = {
  applier: 1,
  pool: 13376.975655385688,
  trigger: 3,
  perSlotTriggerCounts: [0, 2, 1],
  totalTriggerCount: 29,
  disorderCount: 28,
  targetDamage: 375299.13,
  teamTotalDamage: 4031047.1562525835,
}

/** 仅旧引擎探针进程覆盖选择器；默认测试进程仍走生产 helpers。 */
vi.mock('@/core/anomalyPool/helpers', async importOriginal => {
  const actual = await importOriginal<typeof import('@/core/anomalyPool/helpers')>()
  if (process.env.YUZUHA_MAIN_APPLIER_LEGACY !== '1') return actual
  return {
    ...actual,
    getMainApplierSlot(contribs: Array<{ slot: number; totalBuildUp: number }>): number {
      if (contribs.length === 0) return 0
      const totals = new Map<number, number>()
      for (const contrib of contribs) totals.set(contrib.slot, (totals.get(contrib.slot) ?? 0) + contrib.totalBuildUp)
      let maxSlot = contribs[0].slot
      let maxBuildUp = 0
      for (const [slot, buildup] of totals) {
        if (buildup > maxBuildUp) { maxBuildUp = buildup; maxSlot = slot }
      }
      return maxSlot
    },
  }
})

/** 修复前选择器原样内联：默认新实现进程也能独立核对旧归属。 */
function legacyMainApplier(contribs: AnomalyContribution[]): number {
  if (contribs.length === 0) return 0
  const totals = new Map<number, number>()
  for (const contrib of contribs) totals.set(contrib.slot, (totals.get(contrib.slot) ?? 0) + contrib.totalBuildUp)
  let maxSlot = contribs[0].slot
  let maxBuildUp = 0
  for (const [slot, buildup] of totals) {
    if (buildup > maxBuildUp) { maxBuildUp = buildup; maxSlot = slot }
  }
  return maxSlot
}

describe('柚叶真实队伍主施加者', () => {
  it('既有爱柚妮配置：转积蓄最大只改归属与目标伤害，池和触发逐位守恒', async () => {
    // 既有 strongTeamPresets：爱丽丝 / 柚叶 / 妮可；不调命座、招架或动作数。
    await setupHarness(
      [{ agentId: '1401' }, { agentId: '1411' }, { agentId: '1031' }],
      { productionBasicWeights: true },
    )
    const calc = useResourceCalc()
    const pool = calc.anomalyPoolResult.value!
    const ether = pool.perElement.find(progress => progress.element === 'ether')!
    const transferBuildUp = ether.contributions
      .filter(contrib => TRANSFER_MOVE_IDS.has(contrib.moveId))
      .reduce((sum, contrib) => sum + contrib.totalBuildUp, 0)
    const teammateBuildUp = ether.contributions
      .filter(contrib => !TRANSFER_MOVE_IDS.has(contrib.moveId))
      .reduce((sum, contrib) => sum + contrib.totalBuildUp, 0)
    const normalContributorSlots = [...new Set(ether.contributions
      .filter(contrib => !TRANSFER_MOVE_IDS.has(contrib.moveId))
      .map(contrib => contrib.slot))]
    const applier = pool.damageInputs.disorder?.elements
      .find(element => element.element === 'ether')?.applierSlot
    const targetDamage = calc.damagePoolRows.value
      .filter(row => row.type === '紊乱' && row.element === 'ether')
      .reduce((sum, row) => sum + row.totalDamage, 0)
    const metrics = {
      mode: LEGACY_PROBE ? 'before' : 'after',
      transferBuildUp,
      teammateBuildUp,
      normalContributorSlots,
      applier,
      legacyApplier: legacyMainApplier(ether.contributions),
      currentApplier: getMainApplierSlot(ether.contributions),
      pool: ether.totalBuildUp,
      trigger: ether.triggerCount,
      perSlotTriggerCounts: ether.perSlotTriggerCounts,
      totalTriggerCount: pool.totalTriggerCount,
      disorderCount: pool.disorderCount,
      targetDamage,
      teamTotalDamage: calc.teamTotalDamage.value,
    }
    if (process.env.YUZUHA_MAIN_APPLIER_PROBE) {
      console.log('[yuzuha-main-applier-ab] ' + JSON.stringify(metrics))
    }

    expect(transferBuildUp).toBeGreaterThan(teammateBuildUp)
    expect(teammateBuildUp).toBeGreaterThan(0)
    expect(metrics.legacyApplier).toBe(1)
    expect(normalContributorSlots).not.toContain(metrics.legacyApplier)
    expect(metrics.pool).toBe(OLD_ENGINE.pool)
    expect(metrics.trigger).toBe(OLD_ENGINE.trigger)
    expect(metrics.perSlotTriggerCounts).toEqual(OLD_ENGINE.perSlotTriggerCounts)
    expect(metrics.totalTriggerCount).toBe(OLD_ENGINE.totalTriggerCount)
    expect(metrics.disorderCount).toBe(OLD_ENGINE.disorderCount)
    if (LEGACY_PROBE) {
      expect(applier).toBe(OLD_ENGINE.applier)
      expect(targetDamage).toBe(OLD_ENGINE.targetDamage)
      expect(metrics.teamTotalDamage).toBeCloseTo(OLD_ENGINE.teamTotalDamage, 6)
      return
    }
    expect(applier).toBe(2)
    expect(normalContributorSlots).toContain(applier)
    expect(targetDamage).toBe(346737.69)
    expect(metrics.teamTotalDamage).toBeCloseTo(4002485.7162525835, 6)
    expect(metrics.teamTotalDamage - OLD_ENGINE.teamTotalDamage)
      .toBeCloseTo(targetDamage - OLD_ENGINE.targetDamage, 6)
  })
})
