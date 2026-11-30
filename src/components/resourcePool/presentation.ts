import { axisStateOf, type AxisState } from '@/composables/difficultyAxis'
import type { ResourcePoolSnapshot } from '@/composables/resourcePoolView'

/** 完整资源池的分类入口；null（未选）时所有详情区都不挂载。 */
export const RESOURCE_POOL_DETAIL_TABS = [
  { key: 'time', label: '时间' },
  { key: 'stun', label: '失衡' },
  { key: 'anomaly', label: '异常' },
  { key: 'damage', label: '伤害' },
  { key: 'axis', label: '轴' },
  { key: 'details', label: '明细' },
] as const

export type ResourcePoolDetailKey = typeof RESOURCE_POOL_DETAIL_TABS[number]['key']

/** 复用引擎轴态唯一事实源：先判弃轴，再判跳过，不能把两者或 non-axis 统称「无轴」。 */
export function resourcePoolAxisState(snapshot: ResourcePoolSnapshot): AxisState {
  return axisStateOf({
    resourceResult: { value: snapshot.resourceResult },
    stackTraversalResult: { value: snapshot.axisStack },
  })
}

export function resourcePoolAxisSummary(snapshot: ResourcePoolSnapshot): { label: string; detail: string; tone: string } {
  const state = resourcePoolAxisState(snapshot)
  switch (state.kind) {
    case 'none':
      return { label: '无轴', detail: '未启用失衡轴，按一般循环计算', tone: 'neutral' }
    case 'complete':
      return { label: '轴完成', detail: '轴已注入，轴内招式零跳过', tone: 'success' }
    case 'partial':
      return { label: `轴跳过 ${state.skippedTotal} 招`, detail: '轴已执行，但部分招式因窗口或资源不足被跳过', tone: 'warning' }
    case 'infeasible':
      return { label: '轴退化', detail: '轴计划超出时间预算，已退回一般循环', tone: 'danger' }
  }
}

/** 三层收敛只读既有结果，不重新求值；outerConverged 缺省代表该读数未采，不能当成失败。 */
export function resourcePoolConvergenceSummary(snapshot: ResourcePoolSnapshot): { label: string; detail: string; ok: boolean } {
  const rr = snapshot.resourceResult
  const inner = rr.converged
  const time = rr.convergence.timeBudgetConverged
  const outer = rr.convergence.outerConverged
  const ok = inner && time && outer !== false
  return {
    ok,
    label: ok ? '已收敛' : '需检查',
    detail: `内层 ${inner ? '稳' : '未稳'} ${rr.iterations} 轮 · 时间 ${time ? '稳' : '未稳'} · 失衡外层 ${outer == null ? '未采' : outer ? '稳' : '未稳'}`,
  }
}
