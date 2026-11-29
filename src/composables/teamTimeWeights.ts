/** 平A时间权重均衡的引擎适配；策略与批量计算共用，避免调用入口反向依赖。 */
import { equalizeTimeWeights } from '@/composables/timeWeightBalancer'
import { BALANCED_FAST_APPROXIMATION_SETTING } from '@/data/resourceDefaults'
import type { ConfigModel } from '@/stores/config'
import type { ResourceCalc as Calc } from '@/composables/useResourceCalc'

/**
 * 把 applyTeamToStore 设好的默认平A权重（0/1 等权）重均衡到「边际产出更高」的槽位。
 *
 * 全精度路径用有限差分坐标上升；`approximate` 路径按当前槽位伤害做一次角点转移，
 * 候选伤害不升则回退。支援/防护（weight=0）不参与转移；时间总权重守恒。
 *
 * 返回均衡后的权重向量（按槽位）与均衡后总伤。均衡后权重已写回 store，后续读 teamTotalDamage 同源。
 */
// @fact engine:均衡快/近似 口径: balanced 快速路径按当前槽位伤害做一次角点转移；候选不升则恢复全精度初值，快速求解可跳过自由环重复锁 K、stable-band/边际 fill，其它策略不变 | 据 用户@2026-11-29「快速模式允许有误差」 | 验 src/composables/__tests__/timeWeightAllocation.test.ts#③④ | 锚 src/composables/teamTimeWeights.ts#optimizeTeamTimeWeights | 信 确认
// ⟳复核: 快速近似扩展到新策略或误差口径变化时复核 | 到期 2027-02-27
export function optimizeTeamTimeWeights(
  calc: Calc,
  configStore: ConfigModel,
  opts: { step?: number; shiftStep?: number; maxIter?: number; approximate?: boolean } = {},
): { weights: number[]; damage: number; balanced: boolean } {
  const initial = [0, 1, 2].map(s => Math.max(0, Number(configStore.team[s]?.basicAttackTimeWeight ?? 0)))
  const adjustable = initial.map((w, slot) => w > 0 ? slot : -1).filter(slot => slot >= 0)
  if (adjustable.length < 2) {
    return { weights: initial, damage: calc.teamTotalDamage.value, balanced: false }
  }
  const evaluate = (w: number[]) => {
    for (let s = 0; s < 3; s++) configStore.setActionCount(s, 'basicAttackTimeWeight', Math.max(0, w[s]))
    return calc.teamTotalDamage.value
  }
  if (opts.approximate) {
    const baseDamage = calc.teamTotalDamage.value
    const scores = [0, 0, 0]
    for (const row of calc.damagePoolRows.value) {
      if (Number.isFinite(row.totalDamage)) scores[row.slot] += row.totalDamage
    }
    let target = adjustable[0]
    for (const slot of adjustable) {
      if (scores[slot] > scores[target]) target = slot
    }
    const total = adjustable.reduce((sum, slot) => sum + initial[slot], 0)
    const next = initial.map((w, slot) => adjustable.includes(slot) ? (slot === target ? total : 0) : w)
    if (next.every((w, slot) => w === initial[slot])) {
      configStore.setMechanicSetting(BALANCED_FAST_APPROXIMATION_SETTING, 0)
      return { weights: initial, damage: baseDamage, balanced: true }
    }
    configStore.setMechanicSetting(BALANCED_FAST_APPROXIMATION_SETTING, 1)
    const damage = evaluate(next)
    if (damage > baseDamage + 1e-6) return { weights: next, damage, balanced: true }
    // 候选不值时连快速近似一起撤回，恢复已缓存的全精度初值；不能权重没变却让读数变差。
    configStore.setMechanicSetting(BALANCED_FAST_APPROXIMATION_SETTING, 0)
    return { weights: initial, damage: evaluate(initial), balanced: true }
  }
  configStore.setMechanicSetting(BALANCED_FAST_APPROXIMATION_SETTING, 0)
  const r = equalizeTimeWeights(evaluate, initial, {
    step: opts.step ?? 0.5,
    shiftStep: opts.shiftStep ?? 1,
    maxIter: opts.maxIter ?? 3,
  })
  for (let s = 0; s < 3; s++) configStore.setActionCount(s, 'basicAttackTimeWeight', r.weights[s])
  return { weights: r.weights, damage: r.damage, balanced: true }
}

