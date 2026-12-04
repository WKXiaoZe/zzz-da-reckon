// @zc-candidate jufufu-observed-awe-ledger
import { buildObservedJufufuAweLedger, type JufufuObservedAweLedger } from '@/mechanics/timelines/jufufuAweLedger'
export interface JufufuHotlimitReplaySource {
  readonly hits?: readonly { readonly moveId?: string | number | null; readonly damage_owner_id?: string | number | null }[] | null
  readonly properties?: { readonly timelines?: { readonly Fufu_Hotlimit?: {
    readonly opening?: number
    readonly writes?: readonly { readonly delta: number; readonly after: number }[]
  } } }
}
export function buildObservedJufufuAweFromReplay(source: JufufuHotlimitReplaySource): JufufuObservedAweLedger {
  const timeline = source.properties?.timelines?.Fufu_Hotlimit
  if (!timeline || !Number.isFinite(timeline.opening) || !Array.isArray(timeline.writes)) throw new RangeError('Fufu_Hotlimit timeline incomplete')
  if (!Array.isArray(source.hits)) throw new RangeError('replay hits unavailable; zero spin hits cannot be inferred')
  const spinHitCount = source.hits.filter(hit => String(hit.damage_owner_id ?? '') === '1391' && String(hit.moveId ?? '') === '1391010').length
  return buildObservedJufufuAweLedger({ opening: timeline.opening!, writes: timeline.writes, spinHitCount })
}
