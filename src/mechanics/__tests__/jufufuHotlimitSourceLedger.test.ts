import { describe, expect, it } from 'vitest'
import { buildJufufuHotlimitSourceLedger } from '@/mechanics/timelines/jufufuHotlimitSourceLedger'
import { B32_SPINS, B35_SPINS } from '@/composables/__tests__/fixtures/replayTriggerObservations'
import { B32_SOURCE_ROWS, B35_SOURCE_ROWS } from './fixtures/jufufuHotlimitSourceObservations'

const rows = (source: readonly (readonly [number, number, number, number, string])[]) => source.map(([elapsedMs, order, delta, after, stack]) => ({ elapsedMs, order, delta, after, stack }))
const b32 = () => buildJufufuHotlimitSourceLedger({ opening: 0, rows: rows(B32_SOURCE_ROWS), spinHitCount: B32_SPINS.length })
const b35 = () => buildJufufuHotlimitSourceLedger({ opening: 0, rows: rows(B35_SOURCE_ROWS), spinHitCount: B35_SPINS.length })

describe('Hotlimit原始order/b逐事件来源账', () => {
  it('B32逐笔闭合70溢出，旋转第70写是15而非缺写', () => {
    const r = b32()
    expect(r).toMatchObject({ totalGain: 3300, nominalGain: 3370, actualSpend: 3300, final: 0, residual: 0, spinHitCount: 70, spinWriteCount: 70, spinGain: 1740, nonSpinGain: 1560, spinCapLoss: 10, capLoss: 70, automaticTigerChainCount: 33 })
    expect(r.capLossByKind).toEqual({ spin: 10, tiger: 20, ex: 0, gain100: 40 })
    expect(r.events.find(e => e.order === 1073390)).toMatchObject({ kind: 'spin', before: 185, delta: 15, after: 200, nominal: 25, overflow: 10 })
    expect(r.events[0]?.order).toBe(936742)
    expect(r.events.at(-1)?.order).toBe(1084382)
  })

  it('B35逐笔闭合310溢出，100类四笔与零实收EX/虎威均保留', () => {
    const r = b35()
    expect(r).toMatchObject({ totalGain: 3385, nominalGain: 3695, actualSpend: 3300, final: 85, residual: 0, spinHitCount: 79, spinWriteCount: 79, spinGain: 1975, nonSpinGain: 1410, spinCapLoss: 0, capLoss: 310, automaticTigerChainCount: 33 })
    expect(r.capLossByKind).toEqual({ spin: 0, tiger: 60, ex: 80, gain100: 170 })
    expect(r.events.find(e => e.order === 304372)).toMatchObject({ kind: 'gain100', before: 185, delta: 15, nominal: 100, overflow: 85 })
    expect(r.events.find(e => e.order === 328821)).toMatchObject({ kind: 'ex', before: 200, delta: 0, nominal: 80, overflow: 80 })
    expect(r.events.find(e => e.order === 236211)).toMatchObject({ kind: 'tiger', before: 200, delta: 0, nominal: 20, overflow: 20 })
    expect(r.events[0]?.order).toBe(233129)
    expect(r.events.at(-1)?.order).toBe(349696)
  })

  it('同刻反事实证明优先级只改变截断归属，原始order不可重排', () => {
    const tiger = B32_SOURCE_ROWS.find(r => r[2] === 20)![4]
    const spendFirst = buildJufufuHotlimitSourceLedger({ opening: 190, spinHitCount: 0, rows: [
      { elapsedMs: 1, order: 1, delta: -100, after: 90, stack: '' },
      { elapsedMs: 1, order: 2, delta: 20, after: 110, stack: tiger },
    ] })
    const gainFirst = buildJufufuHotlimitSourceLedger({ opening: 190, spinHitCount: 0, rows: [
      { elapsedMs: 1, order: 1, delta: 10, after: 200, stack: tiger },
      { elapsedMs: 1, order: 2, delta: -100, after: 100, stack: '' },
    ] })
    expect(spendFirst).toMatchObject({ capLoss: 0, totalGain: 20, final: 110, residual: 0 })
    expect(gainFirst).toMatchObject({ capLoss: 10, totalGain: 10, final: 100, residual: 0 })
    expect(() => buildJufufuHotlimitSourceLedger({ opening: 190, spinHitCount: 0, rows: [
      { elapsedMs: 1, order: 2, delta: 10, after: 200, stack: tiger },
      { elapsedMs: 1, order: 1, delta: -100, after: 100, stack: '' },
    ] })).toThrow('ordered')
  })

  it('未知来源、非封顶部分写与端点断账均失败，不插值', () => {
    const spin = B32_SOURCE_ROWS.find(r => r[2] === 25)![4]
    expect(() => buildJufufuHotlimitSourceLedger({ opening: 0, spinHitCount: 0, rows: [{ elapsedMs: 1, order: 1, delta: 1, after: 1, stack: 'unknown' }] })).toThrow('unknown Hotlimit gain stack')
    expect(() => buildJufufuHotlimitSourceLedger({ opening: 0, spinHitCount: 1, rows: [{ elapsedMs: 1, order: 1, delta: 10, after: 10, stack: spin }] })).toThrow('below cap')
    expect(() => buildJufufuHotlimitSourceLedger({ opening: 0, spinHitCount: 0, rows: [{ elapsedMs: 1, order: 1, delta: 20, after: 21, stack: spin }] })).toThrow('balance')
    const empty = buildJufufuHotlimitSourceLedger({ opening: 0, spinHitCount: 0, rows: [] })
    expect(empty).toMatchObject({ totalGain: 0, capLoss: 0, final: 0, residual: 0, spinWriteCount: 0 })
  })
})
