import { describe, it, expect } from 'vitest'
import { analyzeClosure, closureOfRow, ANOMALY_FAMILIES, CLOSURE_FACTORS } from '../../../scripts/anomaly-closure.mjs'
import { existsSync } from 'node:fs'

const ROOT = process.env.COMBAT_LOG_ROOT || '/mnt/f/3.2/Combat Logs'
const B43 = ROOT + '/2026-11-28/Battle 43'
const hasB43 = existsSync(B43 + '/combat-log.json')

/**
 * 异常族逐击闭式的**口径锁**（`docs/COMBAT_RECONCILE.md` §2.5 / `ANSWER-2026-11-28-recon-v4.md` §4）。
 *
 * 判据只锁**口径**，不锁某个具体数值：
 *  - 基数必须是 `base_damage`（`atk × mv` 差 33–84 倍，见 §2.5）；
 *  - 异常行吃 `anomaly_crit_multiplier`，**不吃** `crit_multiplier`；
 *  - 失衡加成读 `during_stun`（`Yes` ⇒ ×1.5），不是 `stun_multiplier`；
 *  - 比例只允许落在 1 或 rc 两档（`damage_check` 自己标注的那一档）。
 */
describe('anomaly-closure · 口径锁（纯函数）', () => {
  const base = { base_damage: 1000, damage: 0, during_stun: 'No' }
  const ones = Object.fromEntries(CLOSURE_FACTORS.map(f => [f, 1]))

  it('全部因子 = 1、不吃异化 ⇒ damage == base_damage 才算闭合', () => {
    const r = closureOfRow({ ...base, damage: 1000, ...ones }, 1.2434)
    expect(r).not.toBeNull()
    expect(r!.ratio).toBeCloseTo(1, 9)
    expect(r!.consumesRc).toBe(false)
    expect(Math.abs(r!.errorPct)).toBeLessThan(1e-9)
  })

  it('比例落在 rc 档 ⇒ 判为「吃到异化系数」且仍算闭合', () => {
    const r = closureOfRow({ ...base, damage: 1243.4, ...ones }, 1.2434)
    expect(r!.consumesRc).toBe(true)
    expect(Math.abs(r!.errorPct)).toBeLessThan(1e-6)
  })

  it('during_stun = Yes 必须乘 1.5（乘漏 ⇒ 误差 33%，判不闭合）', () => {
    const row = { ...base, damage: 1500, ...ones, during_stun: 'Yes' }
    expect(closureOfRow(row, 1.2434)!.consumesRc).toBe(false)
    expect(Math.abs(closureOfRow(row, 1.2434)!.errorPct)).toBeLessThan(1e-9)
    // 若实现漏了 1.5，同样 input 的比值会是 1.5 ⇒ 落到哪个档都对不上
    const asNoStun = closureOfRow({ ...row, during_stun: 'No' }, 1.2434)!
    expect(Math.abs(asNoStun.errorPct)).toBeGreaterThan(10)
  })

  it('缺 base_damage 或零伤返回 null（不可算 ≠ 失败）', () => {
    expect(closureOfRow({ ...base, damage: 1000, ...ones, base_damage: 0 }, 1.2434)).toBeNull()
    expect(closureOfRow({ ...base, damage: 0, ...ones }, 1.2434)).toBeNull()
  })

  it('四族判定互不串味：Abloom 带 Windswept 后缀也只能落异放', () => {
    expect(ANOMALY_FAMILIES.find(f => f.match('Abloom (Sweeping Cyclone, Windswept)'))?.id).toBe('abloom')
    expect(ANOMALY_FAMILIES.find(f => f.match('Windswept'))?.id).toBe('wind')
    expect(ANOMALY_FAMILIES.find(f => f.match('Luminize'))?.id).toBe('luminize')
    expect(ANOMALY_FAMILIES.find(f => f.match('Vortex'))?.id).toBe('vortex')
  })
})

describe.skipIf(!hasB43)('anomaly-closure · 真实日志（B43）', () => {
  it('四族全部闭合，且比例只落在 1 / rc 两档', () => {
    const r = analyzeClosure(B43)
    expect(r.ok).toBe(true)
    expect(r.totalRows).toBeGreaterThan(100)
    expect(r.totalClosed).toBe(r.totalRows)
    expect(r.maxErrorPct).toBeLessThan(0.01)
    for (const family of Object.values(r.families)) {
      if (!family.rows) continue
      expect(family.ratioMin).not.toBeNull()
      // 两档容差：真实比例要么 1，要么 rc
      for (const bound of [family.ratioMin!, family.ratioMax!]) {
        const near = Math.min(Math.abs(bound - 1), Math.abs(bound - r.rc))
        expect(near).toBeLessThan(1e-4)
      }
    }
  })
})
