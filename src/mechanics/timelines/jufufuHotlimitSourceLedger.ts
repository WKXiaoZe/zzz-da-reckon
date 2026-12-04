// @zc-candidate jufufu-hotlimit-source-order
import { JUFUFU_CHAIN_AWE_COST, JUFUFU_HUWEI_AWE, JUFUFU_SPIN_AWE } from '@/mechanics/agents/specPanelBuffs'

const HOTLIMIT_CAP = 200
const EX_SPECIAL_NOMINAL = 80
// 原文中进场/终结/失衡回复三类均为100；不要依赖尚未提交的JUFUFU_STUN_AWE。
const GAIN100_NOMINAL = 100

export type JufufuHotlimitGainKind = 'spin' | 'tiger' | 'ex' | 'gain100'
export interface JufufuHotlimitSourceRow {
  readonly elapsedMs: number
  readonly order: number
  readonly delta: number
  readonly after: number
  readonly stack: string
}
export interface JufufuHotlimitSourceEvent extends JufufuHotlimitSourceRow {
  readonly before: number
  readonly kind: JufufuHotlimitGainKind | 'spend'
  readonly nominal: number
  readonly overflow: number
}
export interface JufufuHotlimitSourceLedger {
  readonly events: readonly JufufuHotlimitSourceEvent[]
  readonly opening: number
  readonly totalGain: number
  readonly nominalGain: number
  readonly actualSpend: number
  readonly final: number
  readonly residual: number
  readonly spinHitCount: number
  readonly spinWriteCount: number
  readonly spinGain: number
  readonly nonSpinGain: number
  readonly spinCapLoss: number
  readonly capLoss: number
  readonly capLossByKind: Readonly<Record<JufufuHotlimitGainKind, number>>
  readonly automaticTigerChainCount: number
}

/** CNBetaWin3.4.5 state.tsv b-column evidence; unknown builds fail closed. */
export const HOTLIMIT_GAIN_KIND_BY_STACK: Readonly<Record<string, JufufuHotlimitGainKind>> = {
  "0x1A042609,0x171B2CD3,0x100A45B3,0x1A041D1A,0xA2B8A7,0xD0EBCAB,0x15B1E95E,0x1A2F3AE0,0x1245F263": 'gain100',
  "0x1A042609,0x171B2CD3,0x100A45B3,0x1A041D1A,0xA2B8A7,0xF06FF74,0xD0EBCAB,0x15B1E95E,0x1A2F3AE0": 'gain100',
  "0x1A042609,0x1A041D1A,0x14AC99FD,0xD0EBCAB,0x15B1E95E,0x1A2F3AE0,0x100E898E,0x171B1DA4,0xA28DE38": 'gain100',
  "0x1A042609,0x1A041D1A,0x1514F696,0xA25899,0xD0EBCAB,0x15B1E95E,0x1A2F3AE0,0x1245F263,0x100E898E": 'gain100',
  "0x1A042609,0x1A041D1A,0x1B160244,0x1B160182,0xD0EBCAB,0x15B1E95E,0x1A2F3AE0,0x100E898E": 'gain100',
  "0x1A042609,0x1A041D1A,0xA25899,0x1487B8BC,0x15EDA113,0xD0EBCAB,0x15B1E95E,0x1A2F3AE0,0x100E898E": 'gain100',
  "0x1A042609,0x1A041D1A,0xA2B8A7,0xD0EBCAB,0x15B1E95E,0x1A2F3AE0,0x1245F263,0x100E898E,0x171B1DA4": 'ex',
  "0x1A042609,0x1A041D1A,0xD0EBCAB,0x15B1E95E,0x1A2F3AE0,0x100E898E,0x171B1DA4,0xA28DE38,0x9D6CB96": 'gain100',
  "0x1A042609,0x1A041D1A,0xD0EBCAB,0x15B1E95E,0xA0CC1E,0x1A2F3AE0,0x1245F263,0x100E898E,0x171B1DA4": 'gain100',
  "0x1A042609,0xA25899,0x1A041D1A,0x1559D553,0x9C3D01,0xA25899,0x1514F696,0xD0EBCAB,0x15B1E95E": 'tiger',
  "0x1A042609,0xA25899,0x1A041D1A,0x1559D553,0x9C3D01,0xA25899,0xD0EBCAB,0x15B1E95E,0x1A2F3AE0": 'spin',
  "0x1A042609,0xF06FF74,0x1A041D1A,0xEF6507E,0xD0EBCAB,0x15B1E95E,0x1A2F3AE0,0x1245F263,0x100E898E": 'ex',
}
const NOMINAL: Readonly<Record<JufufuHotlimitGainKind, number>> = {
  spin: JUFUFU_SPIN_AWE,
  tiger: JUFUFU_HUWEI_AWE,
  ex: EX_SPECIAL_NOMINAL,
  gain100: GAIN100_NOMINAL,
}

export function buildJufufuHotlimitSourceLedger(input: {
  readonly opening: number
  readonly rows: readonly JufufuHotlimitSourceRow[]
  readonly spinHitCount: number
}): JufufuHotlimitSourceLedger {
  if (!Number.isFinite(input.opening) || input.opening < 0 || input.opening > HOTLIMIT_CAP) throw new RangeError('invalid opening balance')
  if (!Number.isInteger(input.spinHitCount) || input.spinHitCount < 0) throw new RangeError('spinHitCount must be a non-negative integer')
  let balance = input.opening
  let previousElapsed = -Infinity
  let previousOrder = -Infinity
  let totalGain = 0
  let nominalGain = 0
  let actualSpend = 0
  let spinWriteCount = 0
  let spinGain = 0
  let automaticTigerChainCount = 0
  const capLossByKind: Record<JufufuHotlimitGainKind, number> = { spin: 0, tiger: 0, ex: 0, gain100: 0 }
  const events: JufufuHotlimitSourceEvent[] = []
  for (const row of input.rows) {
    if (![row.elapsedMs, row.order, row.delta, row.after].every(Number.isFinite)) throw new RangeError('Hotlimit source row must be finite')
    if (row.elapsedMs < previousElapsed || row.order <= previousOrder) throw new RangeError('Hotlimit source rows must be ordered')
    previousElapsed = row.elapsedMs
    previousOrder = row.order
    const before = row.after - row.delta
    if (Math.abs(before - balance) > 1e-6) throw new RangeError('Hotlimit balance is discontinuous')
    if (row.after < 0 || row.after > HOTLIMIT_CAP) throw new RangeError('Hotlimit balance exceeds cap')
    if (row.delta < 0) {
      actualSpend += -row.delta
      if (row.delta === -JUFUFU_CHAIN_AWE_COST) automaticTigerChainCount += 1
      events.push({ ...row, before, kind: 'spend', nominal: 0, overflow: 0 })
      balance = row.after
      continue
    }
    const kind = HOTLIMIT_GAIN_KIND_BY_STACK[row.stack]
    if (!kind) throw new RangeError('unknown Hotlimit gain stack')
    const nominal = NOMINAL[kind]
    if (row.after < HOTLIMIT_CAP && row.delta !== nominal) throw new RangeError('partial Hotlimit gain below cap')
    if (row.delta < 0 || row.delta > nominal) throw new RangeError('Hotlimit actual gain exceeds nominal')
    const overflow = row.after === HOTLIMIT_CAP ? nominal - row.delta : 0
    totalGain += row.delta
    nominalGain += nominal
    capLossByKind[kind] += overflow
    if (kind === 'spin') {
      spinWriteCount += 1
      spinGain += row.delta
    }
    events.push({ ...row, before, kind, nominal, overflow })
    balance = row.after
  }
  if (spinWriteCount !== input.spinHitCount) throw new RangeError('spin hit/write count mismatch')
  const capLoss = Object.values(capLossByKind).reduce((sum, value) => sum + value, 0)
  if (Math.abs(nominalGain - totalGain - capLoss) > 1e-6) throw new RangeError('Hotlimit nominal/actual/cap ledger does not close')
  const final = balance
  return {
    events, opening: input.opening, totalGain, nominalGain, actualSpend, final,
    residual: input.opening + totalGain - actualSpend - final,
    spinHitCount: input.spinHitCount, spinWriteCount, spinGain, nonSpinGain: totalGain - spinGain,
    spinCapLoss: capLossByKind.spin, capLoss, capLossByKind, automaticTigerChainCount,
  }
}
