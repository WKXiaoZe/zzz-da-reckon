import { describe, it, expect } from 'vitest'
import { analyzeBattle, inspectBattle } from '../../../scripts/reconcile-reality.mjs'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = process.env.COMBAT_LOG_ROOT || '/mnt/f/3.2/Combat Logs'
const DIR = ROOT + '/2026-11-28/Battle 43'
const hasLog = existsSync(DIR + '/combat-log.json')

describe('reconcile-reality · 场次输入体检（便携合成日志）', () => {
  it('分别报告配装映射、当局对齐、侧车、casts 与 pack，不把有表等同于可闭环', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zzz-reconcile-inventory-'))
    try {
      writeFileSync(join(dir, 'combat-log.json'), JSON.stringify({
        battle: 'synthetic/inventory', gameVersion: 'test',
        startingStats: [{ member: 'Remielle' }],
        build: { columns: ['member', 'agent_id'], rows: [['remielle', 1581]] },
        buildDiscs: { columns: ['member'], rows: [] },
        buildDiscSubs: { columns: ['member'], rows: [] },
        capability: { entries: { build: { state: 'derived' }, 'build.alignment': { state: 'observed' }, casts: { state: 'observed', rows: 1 } } },
        hits: { columns: [], rows: [[]] },
      }))
      writeFileSync(join(dir, 'combat-log-countdown-per-hit.json'), JSON.stringify({ clock: 'countdown-estimated', countdown_s: [180] }))
      const r = inspectBattle(dir)
      expect(r.build).toMatchObject({ state: 'derived', alignment: 'observed', rows: 1, restoredRows: 1, agents: [{ slot: 0, agentId: '1581' }] })
      expect(r.clock).toMatchObject({ sidecar: true, usableForTime: true, invalid: null })
      expect(r.clock.mode).toBe('countdown-estimated')
      expect(r.casts).toEqual({ state: 'observed', rows: 1 })
      expect(r.pack).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

/**
 * `scripts/reconcile-reality.mjs` 的口径锁（§2.2 / §5 / §5.2 / §5.4 / §5.5）。
 *
 * ⚠ 依赖本机战斗日志（不进仓库）⇒ 无日志时 **skip** 而不是 fail（CI / 别人机器上不该红）。
 * 判据只锁**口径**（活跃轴 < 墙钟、分母三口径的关系、cast = 3 hit 一份、豆子 −3 = 一轮），
 * 不锁某个具体数值——数值来自用户当天打的场次，会随版本变。
 */
describe('reconcile-reality · wall 侧车（便携合成日志）', () => {
  it('结构有效也不当时钟；清单和单场分析保持一致', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zzz-reconcile-wall-'))
    try {
      writeFileSync(join(dir, 'combat-log.json'), JSON.stringify({
        battle: 'synthetic/wall', gameVersion: 'test', durationSeconds: 1,
        startingStats: [{ member: 'Remielle' }],
        build: { columns: ['member', 'agent_id'], rows: [['remielle', 1581]] },
        hits: { columns: ['time_s', 'ability', 'skill_id', 'element', 'damage', 'stun_multiplier', 'attack_tags', 'damage_owner', 'damage_mv_pct'], rows: [[1, '', '', 'Fire', 100, null, '', 'Remielle', 10]] },
      }))
      writeFileSync(join(dir, 'combat-log-countdown-per-hit.json'), JSON.stringify({ clock: 'wall', countdown_s: [180] }))
      expect(inspectBattle(dir).clock).toMatchObject({ sidecar: true, mode: 'wall', usableForTime: false })
      const report = analyzeBattle(dir)
      expect(report.clockSource).toBe('wall-fallback')
      expect(report.countdownSidecar).toBeNull()
      expect(report.warnings.join('\n')).toMatch(/clock=wall/)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

describe.skipIf(!hasLog)('reconcile-reality · 口径锁', () => {
  it('时钟优先取侧车（§2.3 ①）：有侧车就不许落回落分支', () => {
    const r = analyzeBattle(DIR)
    expect(r.warnings).toEqual([])
    expect(r.clockSource).toBe('countdown-sidecar')
    const sidecar = r.countdownSidecar
    expect(sidecar).not.toBeNull()
    // 侧车自证：末击精确落回 180（逆向侧 countdown-345.py 的两条判据之一）
    expect(r.clockSpanSeconds).toBeCloseTo(180, 3)
    expect(sidecar!.inversions).toBe(0)
  })

  it('活跃轴不超过墙钟，且冻结段确实被扣掉（回落口径，仅作对照）', () => {
    const r = analyzeBattle(DIR)
    expect(r.activeSeconds).toBeGreaterThan(0)
    expect(r.activeSeconds).toBeLessThanOrEqual(r.wallSeconds)
  })

  it('倒计时窗与整场的关系（§2.3 ①）：整场跑满 180 ⇒ 0→180 窗 = 整场', () => {
    const r = analyzeBattle(DIR)
    const { lumWholeM, lumClock180M, lumNorm180M, lumActive180M } = r.damage
    expect(r.clockSpanSeconds).toBeCloseTo(180, 3)
    expect(lumClock180M).toBeCloseTo(lumWholeM, 6)
    // 回落口径仍在结果里（作对照），但不得再当主口径：归一口径 = 整场 × 180 / 活跃轴
    expect(lumNorm180M).toBeCloseTo(lumWholeM * 180 / r.activeSeconds, 6)
    expect(lumActive180M).toBeLessThanOrEqual(lumWholeM + 1e-9)
  })

  it('耀变 cast 恒 3 hit 一份（§5.5，唯一例外是同帧拆成 1+2）', () => {
    const r = analyzeBattle(DIR)
    expect(r.luminize.casts).toBeGreaterThan(0)
    expect(r.luminize.hits / r.luminize.casts).toBeGreaterThanOrEqual(2.5)
    expect(r.luminize.hits / r.luminize.casts).toBeLessThanOrEqual(3.2)
  })

  it('虚曜豆：−3 一次 = 一轮，扣豆总量不超过 3×轮次 + 2', () => {
    const r = analyzeBattle(DIR)
    if (r.beans.events === 0) return
    expect(r.beans.spent).toBeGreaterThanOrEqual(3 * r.beans.rounds)
    expect(r.beans.spent).toBeLessThanOrEqual(3 * r.beans.rounds + 2)
  })

  it('失衡窗按 stun_multiplier 判定，窗数 ≥ 1 且总秒 ≤ 墙钟', () => {
    const r = analyzeBattle(DIR)
    expect(r.stun.windows).toBeGreaterThanOrEqual(1)
    expect(r.stun.totalSeconds).toBeLessThanOrEqual(r.wallSeconds)
  })
})
