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

export function routeMoveReleaseDamage(row: MoveReleaseDamageRow): MoveReleaseDamageRoute | null {
  if (row.moveId) {
    return { moveId: row.moveId, kind: 'generic-direct', occurrence: genericOccurrence(row) }
  }
  // 1481 非轴强特重放：模块 id 显式携带真实 moveId，moveId 字段缺省不等于 null 身份。
  const liuyin = row.id.match(/^liuyin-ex-(\d{7})-(?:stun|nonstun)$/)
  if (liuyin) return { moveId: liuyin[1]!, kind: 'module-extra-direct', occurrence: 0 }
  return null
}
