import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { deriveAxis } from '../../../scripts/derive-axis-from-log.mjs'
import type { DerivedAxisBattle } from '../../../scripts/derive-axis-from-log.mjs'

const ROOT = process.env.COMBAT_LOG_ROOT || '/mnt/f/3.2/Combat Logs'
const B43 = ROOT + '/2026-11-28/Battle 43'
/** 2026-11-10 的场次没有 countdown 侧车（全库 212 场里只有 6 场有，见 §7.0 注） */
const NO_SIDECAR = ROOT + '/2026-11-10/Battle 1'
const hasB43 = existsSync(B43 + '/combat-log.json') && existsSync(B43 + '/combat-log-countdown-per-hit.json')
const hasNoSidecar = existsSync(NO_SIDECAR + '/combat-log.json')

/**
 * `scripts/derive-axis-from-log.mjs` 的口径锁。
 *
 * 背景（2026-11-29）：虚实对账每轮都要手写一遍「读 combat-log → 找失衡窗 → 聚合招式 → 拼轴」。
 * 这个脚本把它固化成工具。本文件锁**取数口径**，不锁某场具体数值：
 *   ① 无侧车的场**必须拒绝**（墙钟活跃轴口径已作废，§2.3 ①）
 *   ② 失衡窗按 `stun_multiplier` + 10s 断开（§5），B43 = 3 窗、长 17.8~18.2s
 *   ③ `damage = 0` 的行先剔（§2.2）——漏剔会把 countFrac 的分母抬高 ~14%
 *   ④ `countFrac ∈ (0, 1]`，且同一窗同一 (slot, moveId) 只出现一条
 *
 * ⚠ 依赖本机战斗日志（不进仓库）⇒ 无日志时 skip 而不是 fail。
 */
describe.skipIf(!hasB43)('derive-axis-from-log · 口径锁', () => {
  it('B43 = 3 窗，窗长 17.8~18.2s（= stunTime 12 + 连携 4 + 队内延时）', () => {
    const a: DerivedAxisBattle = deriveAxis(B43)
    expect(a.windows).toHaveLength(3)
    for (const w of a.windows) {
      expect(w.len).toBeGreaterThan(17.5)
      expect(w.len).toBeLessThan(18.3)
    }
    // 窗之间的非失衡期必须存在，且远长于窗本身
    expect(a.windows[1].start - a.windows[0].end).toBeGreaterThan(20)
  })

  it('countFrac ∈ (0,1] 且同窗同槽同招只有一条；startTime ≥ 0', () => {
    const a = deriveAxis(B43)
    for (const ax of a.axes) {
      const seen = new Set<string>()
      for (const act of ax.actions) {
        expect(act.countFrac).toBeGreaterThan(0)
        expect(act.countFrac).toBeLessThanOrEqual(1)
        const key = act.slot + ':' + act.moveId
        expect(seen.has(key), '同窗重复块 ' + key).toBe(false)
        seen.add(key)
        expect(act.startTime).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('三窗动作集互不相同（不是「一条轴 ×N」的建模）', () => {
    const a = deriveAxis(B43)
    const sig = a.axes.map(ax => ax.actions.map(x => x.moveId).sort().join(','))
    expect(new Set(sig).size).toBe(3)
  })

  it('跨窗差分：同一招在不同窗的 countFrac 不同（如连携 1641012 窗1/窗2 各占一半，窗3 为 0）', () => {
    const a = deriveAxis(B43)
    const get = (w: number, id: string) => a.axes[w].actions.find(x => x.moveId === id)?.countFrac ?? 0
    // 4 次连携均匀落在窗1/窗2（每窗 2 次 ⇒ 0.5），窗3 一次都没打
    expect(get(0, '1641012')).toBeCloseTo(0.5, 2)
    expect(get(1, '1641012')).toBeCloseTo(0.5, 2)
    expect(get(2, '1641012')).toBe(0)
  })

  it('每窗都有 slot 分布（三人都出手，不是单人轴）', () => {
    const a = deriveAxis(B43)
    for (const ax of a.axes) {
      const slots = new Set(ax.actions.map(x => x.slot))
      expect(slots.size).toBeGreaterThanOrEqual(2)
    }
  })
})

describe.skipIf(!hasNoSidecar)('derive-axis-from-log · 无侧车必须拒绝', () => {
  it('没有 countdown 侧车 ⇒ 抛错，不回落墙钟口径（§2.3 ①）', () => {
    expect(() => deriveAxis(NO_SIDECAR)).toThrow(/sidecar|countdown/i)
  })
})
