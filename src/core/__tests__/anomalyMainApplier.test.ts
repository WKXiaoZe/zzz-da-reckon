import { describe, expect, it } from 'vitest'
import { calcAnomalyPool } from '@/core/anomalyPool'
import { getMainApplierSlot, type AnomalyPoolInput } from '@/core/anomalyPool/helpers'
import { emptyPanel } from '@/core/panel'
import type { AnomalyContribution } from '@/types/resource'

function contribution(moveId: string, slot: number, totalBuildUp: number): AnomalyContribution {
  return {
    moveId,
    moveName: moveId,
    slot,
    element: 'fire',
    count: 1,
    baseBuildUp: totalBuildUp,
    perHitBuildUp: totalBuildUp,
    totalBuildUp,
  }
}

function firePool(executions: AnomalyPoolInput['executions']) {
  return calcAnomalyPool({
    executions,
    panels: [0, 1, 2].map(() => ({ ...emptyPanel(), anomalyMastery: 100 })),
    bossCoeff: 1,
    anomalyCoeff: 1,
    totalTime: 180,
    teamMechanics: [],
  })
}

describe('异常主施加者：柚叶转积蓄只转移贡献，不转移伤害归属', () => {
  it('柚叶转积蓄最大时选择除柚叶外最大贡献者，真实池总积蓄与触发不变', () => {
    const direct = [
      contribution('1411020', 0, 6000),
      contribution('fire-main', 1, 3000),
      contribution('fire-other', 2, 1000),
    ]
    expect(getMainApplierSlot(direct)).toBe(1)

    const pool = firePool([
      { moveId: '1411020', moveName: '彩糖花火', slot: 0, count: 1, baseBuildUp: 6000, element: 'fire' },
      { moveId: 'fire-main', moveName: '火属性主贡献', slot: 1, count: 1, baseBuildUp: 3000, element: 'fire' },
      { moveId: 'fire-other', moveName: '火属性次贡献', slot: 2, count: 1, baseBuildUp: 1000, element: 'fire' },
    ])
    const fire = pool.perElement.find(progress => progress.element === 'fire')!
    expect(fire.totalBuildUp).toBe(10000)
    expect(fire.triggerCount).toBe(3)
    expect(pool.totalTriggerCount).toBe(3)
    expect(getMainApplierSlot(fire.contributions)).toBe(1)
  })

  it('非柚叶贡献最大时保持原逐位选择', () => {
    const contribs = [
      contribution('1411020', 0, 500),
      contribution('fire-main', 1, 3000),
      contribution('fire-other', 2, 2000),
    ]
    expect(getMainApplierSlot(contribs)).toBe(1)
  })
  it('排除转积蓄后并列仍取首个达到最大值的槽位（技术顺序，非游戏归属裁决）', () => {
    const contribs = [
      contribution('1411020', 0, 9000),
      contribution('fire-first', 2, 3000),
      contribution('fire-second', 1, 3000),
    ]
    expect(getMainApplierSlot(contribs)).toBe(2)
  })
  it('全为柚叶转积蓄时保留旧回退（技术回退，非游戏归属裁决）', () => {
    const contribs = [
      contribution('1411020', 0, 6000),
      contribution('1411021', 0, 3000),
    ]
    expect(getMainApplierSlot(contribs)).toBe(0)
  })
  it('空贡献仍回退槽0（技术回退，非游戏归属裁决）', () => {
    expect(getMainApplierSlot([])).toBe(0)
  })
  it('普通角色与柚叶本人普通积蓄均不被误排', () => {
    expect(getMainApplierSlot([
      contribution('fire-first', 2, 4000),
      contribution('fire-second', 1, 3000),
    ])).toBe(2)
    expect(getMainApplierSlot([
      contribution('1411001', 0, 6000),
      contribution('fire-main', 1, 3000),
    ])).toBe(0)
  })
})
