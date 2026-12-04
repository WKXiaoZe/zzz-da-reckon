// @zc-candidate jufufu-observed-awe-ledger
import { JUFUFU_CHAIN_AWE_COST, JUFUFU_SPIN_AWE } from '@/mechanics/agents/specPanelBuffs'

export interface JufufuAweWrite {
  readonly delta: number
  readonly after: number
}
export interface JufufuObservedAweLedger {
  readonly precision: 'observedEvents'
  readonly totalGain: number
  readonly spinCount: number
  readonly spinWriteCount: number
  readonly spinGain: number
  readonly nonSpinGain: number
  /** Nominal spin gains minus observed +25 writes; unresolved, not automatically cap loss. */
  readonly spinGainGap: number
  readonly automaticTigerChainCount: number
  readonly actualSpend: number
  readonly final: number
}

/** Aggregate observed balances only: raw property ticks and grouped battle ticks are not interchangeable. */
export function buildObservedJufufuAweLedger(input: {
  readonly opening: number
  readonly writes: readonly JufufuAweWrite[]
  readonly spinHitCount: number
}): JufufuObservedAweLedger {
  if (!Number.isFinite(input.opening) || input.opening < 0) throw new RangeError('invalid opening balance')
  if (!Number.isInteger(input.spinHitCount) || input.spinHitCount < 0) throw new RangeError('spinHitCount must be a non-negative integer')
  let before = input.opening
  let totalGain = 0
  let actualSpend = 0
  let spinGain = 0
  let spinWriteCount = 0
  let automaticTigerChainCount = 0
  for (const write of input.writes) {
    if (!Number.isFinite(write.delta) || !Number.isFinite(write.after)) throw new RangeError('Hotlimit write must be finite')
    const actual = write.after - before
    if (Math.abs(actual - write.delta) > 1e-6) throw new RangeError('Hotlimit balance is discontinuous')
    if (actual > 0) totalGain += actual
    else actualSpend += -actual
    if (write.delta === JUFUFU_SPIN_AWE && actual === JUFUFU_SPIN_AWE) {
      spinGain += actual
      spinWriteCount += 1
    }
    if (write.delta === -JUFUFU_CHAIN_AWE_COST && actual === -JUFUFU_CHAIN_AWE_COST) automaticTigerChainCount += 1
    before = write.after
  }
  if (spinWriteCount > input.spinHitCount) throw new RangeError('spin write count exceeds observed hit count')
  const spinGainGap = input.spinHitCount * JUFUFU_SPIN_AWE - spinGain
  const nonSpinGain = totalGain - spinGain
  return {
    precision: 'observedEvents', totalGain, spinCount: input.spinHitCount, spinWriteCount,
    spinGain, nonSpinGain, spinGainGap, automaticTigerChainCount, actualSpend, final: before,
  }
}
