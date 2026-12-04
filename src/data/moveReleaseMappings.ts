/** 招式释放账本的显式身份路由；只按稳定 id，不按展示名或 null 归并。 */
import type { MoveReleaseDamageRow } from '@/types/resource'

export interface MoveReleaseDamageRoute {
  moveId: string
  kind: 'generic-direct' | 'module-extra-direct'
  occurrence: number | null
}

/** 1481 三个强特共享 exSpecialCount；其它自定义段不得默认并入能量账。 */
export const EX_SPECIAL_RESOURCE_MOVES: Readonly<Record<string, readonly string[]>> = {
  '1481': ['1481011', '1481012', '1481013'],
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** direct-<slot>-<moveId>[-duplicate][-axis] 的 duplicate 与 enrich 的序号同源。 */
function genericOccurrence(row: MoveReleaseDamageRow): number | null {
  if (!row.moveId) return null
  const match = row.id.match(new RegExp('^direct-' + row.slot + '-' + escapeRegExp(row.moveId) + '(?:-(\\d+))?(?:-|$)'))
  return match ? Number(match[1] ?? 0) : null
}

export interface MoveReleaseDamageEventRoute {
  causeMoveIds: string[]
  reason: string
}

/** 无独立按钮释放的附伤事件：身份与触发源显式登记，count 不冒充 release。 */
export function routeMoveReleaseDamageEvent(row: MoveReleaseDamageRow): MoveReleaseDamageEventRoute | null {
  if (row.agentId !== '1481') return null
  if (/^liuyin-ex-direct-\d+$/.test(row.id)) {
    return { causeMoveIds: ['1481011', '1481012', '1481013'], reason: '1481-additional-ability-previous-teammate-ex' }
  }
  if (row.id === 'liuyin-c6-echo') {
    return { causeMoveIds: ['1481017'], reason: '1481-c6-echo-attached-to-promoted-ultimate' }
  }
  return null
}

export function routeMoveReleaseDamage(row: MoveReleaseDamageRow): MoveReleaseDamageRoute | null {
  // 1481 非轴强特重放先于 generic：新 producer 同时带 moveId，仍须保留模块重放的共享池计数口径。
  const liuyin = row.id.match(/^liuyin-ex-(\d{7})-(?:stun|nonstun)$/)
  if (liuyin) return { moveId: liuyin[1]!, kind: 'module-extra-direct', occurrence: 0 }
  if (row.moveId) {
    return { moveId: row.moveId, kind: 'generic-direct', occurrence: genericOccurrence(row) }
  }
  return null
}
