import { describe, expect, it } from 'vitest'
import { expectedRowValue, FIELD_ROWS, round4 } from '../../../scripts/lib/gachabase-move-rows.mjs'

describe('gachabase 招式行共享换算', () => {
  it('Lv12 与五类缩放完全沿用同步口径', () => {
    const src = {
      damage_multiplier_base: 100, damage_multiplier_step: 10,
      daze_multiplier_base: 200, daze_multiplier_step: 20,
      anomaly_buildup: 1234, ether_purify: 250, gash_buildup: 600,
      energy_gain_base: 71040, individual_decibel_gain_base: 12345,
      sharpness_gain_base: 20000, adrenaline_base: 10000,
    }
    const values = Object.fromEntries(FIELD_ROWS.map(spec => [spec.rowId, expectedRowValue(src, spec)]))
    expect(values).toEqual({
      damage: 2.1, daze: 4.2, anomaly_buildup: 12.34, ether_purify: 2.5,
      gash_buildup: 6, energy_recovery: 7.104, decibel_recovery: 1.2345,
      sharpness_gain: 2, flash_energy_recovery: 1,
    })
    expect(round4(1.23456)).toBe(1.2346)
    expect(expectedRowValue({}, FIELD_ROWS[0])).toBeUndefined()
  })
})
