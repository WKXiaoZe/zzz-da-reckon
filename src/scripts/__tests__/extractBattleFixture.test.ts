import { describe, it, expect } from 'vitest'
import { extractBuild, extractEnemy, backSolveDefense, extractFixture } from '../../../scripts/extract-battle-fixture.mjs'
import type { BattleFixtureSlot } from '../../../scripts/extract-battle-fixture.mjs'
import { existsSync } from 'node:fs'

const ROOT = process.env.COMBAT_LOG_ROOT || '/mnt/f/3.2/Combat Logs'
const B43 = ROOT + '/2026-11-28/Battle 43'
const B22 = ROOT + '/2026-11-26/Battle 22'
const hasB43 = existsSync(B43 + '/combat-log.json')
const hasB22 = existsSync(B22 + '/combat-log.json')

/**
 * `scripts/extract-battle-fixture.mjs` 的口径锁。
 *
 * 背景（2026-11-28）：对账夹具一直手抄（`BASELINE_ENEMY` + `recommendedBuild`），
 * B43 上叠了三个混淆项（危局 buff / 推荐配装 / 防御口径），把 0.938× 抬成 1.166×。
 * 这个脚本的作用是把夹具从日志里取出来，本文件锁住**取数口径**（不是锁某个数值）。
 *
 * ⚠ 依赖本机战斗日志（不进仓库）⇒ 无日志时 skip 而不是 fail。
 */
describe.skipIf(!hasB43)('extract-battle-fixture · 口径锁', () => {
  it('配装从 build/buildDiscs/buildDiscSubs 还原，且副词条折算成步数', () => {
    const f = extractFixture(B43)
    expect(f.teamAvailable).toBe(true)
    const team = f.team as BattleFixtureSlot[]
    expect(team).toHaveLength(3)
    const pierce = team.find(t => t.agentId === '1641') as BattleFixtureSlot
    // 主词条 4/5/6 来自 buildDiscs（不是子集猜出来的）
    expect(pierce.driveDisc.mainStats[5]).toBe('fireDmg')
    // 副词条 = 步数（不是原始百分点）。atkPct 原始 3900 = 39% ⇒ 13 步（步长 3）
    expect(pierce.driveDisc.subStatAllocation.atkPct).toBe(13)
    expect(pierce.driveDisc.subStatAllocation.anomalyProficiency).toBe(21)
  })

  it('百分比词条折算必须除 100：否则 atkPct 会是 1300 步（> 硬上限 54）', () => {
    const f = extractFixture(B43)
    for (const t of f.team as BattleFixtureSlot[]) {
      for (const [stat, steps] of Object.entries(t.driveDisc.subStatAllocation)) {
        expect(steps, `${t.agentId} 的 ${stat} 步数越界 = 折算口径错`).toBeLessThanOrEqual(54)
      }
    }
  })

  it('敌人防御只认 defenseState=observed 的实测值', () => {
    const f = extractFixture(B43)
    expect(f.enemy.defense).toBeCloseTo(952.8, 1)
  })

  it('防御反解：逐击 def_multiplier ⇒ 有效防御，中位应落在实测分档内', () => {
    const f = extractFixture(B43)
    expect(f.defenseBackSolve).not.toBeNull()
    const bs = f.defenseBackSolve!
    // 实测分档 679.128（穿后）/ 907.8（穿前 fire 档）
    expect(bs.median).toBeGreaterThan(600)
    expect(bs.median).toBeLessThan(1000)
  })

  it('三个导出各自可用（不是只有包装函数能跑）', () => {
    const raw = JSON.parse(require('node:fs').readFileSync(B43 + '/combat-log.json', 'utf8'))
    expect(extractBuild(raw)).not.toBeNull()
    expect(extractEnemy(raw).defense).toBeCloseTo(952.8, 1)
    expect(backSolveDefense(raw)!.n).toBeGreaterThan(100)
  })
})

describe.skipIf(!hasB22)('extract-battle-fixture · 缺表必须报缺，不能猜', () => {
  it('没有 build 表时返回 null + caveat（2026-11-26 三场就是）', () => {
    const f = extractFixture(B22)
    expect(f.teamAvailable).toBe(false)
    expect(f.team).toBeNull()
    expect(f.caveats.some((c: string) => c.includes('无 build 表'))).toBe(true)
  })
})
