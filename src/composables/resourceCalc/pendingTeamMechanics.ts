import { shallowReactive } from 'vue'

// 触发换队的同步写入可能立即求值（含后台读数与独立实例），不能把尚未装好角色
// 模块的简化解放进共享缓存。只阻塞实际在加载的成员，其他队仍可同步计算。
const loading = shallowReactive(new Map<string, number>())

export function whileTeamMechanicsLoad(ids: readonly string[]): () => void {
  const unique = new Set(ids)
  for (const id of unique) loading.set(id, (loading.get(id) ?? 0) + 1)
  return () => {
    for (const id of unique) {
      const count = loading.get(id) ?? 0
      if (count <= 1) loading.delete(id)
      else loading.set(id, count - 1)
    }
  }
}

export function teamMechanicsPending(team: readonly { agentId?: string }[]): boolean {
  return team.some(member => !!member.agentId && loading.has(member.agentId))
}
