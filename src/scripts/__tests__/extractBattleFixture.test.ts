import { describe, it, expect } from 'vitest'
import { extractBuild, extractEnemy, backSolveDefense, extractFixture, slotMapOf } from '../../../scripts/extract-battle-fixture.mjs'
import type { BattleFixtureSlot } from '../../../scripts/extract-battle-fixture.mjs'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = process.env.COMBAT_LOG_ROOT || '/mnt/f/3.2/Combat Logs'
const B43 = ROOT + '/2026-11-28/Battle 43'
const B27 = ROOT + '/2026-11-27/Battle 27'
const hasB43 = existsSync(B43 + '/combat-log.json')
const hasB27 = existsSync(B27 + '/combat-log.json')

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

describe('extract-battle-fixture · 缺表必须报缺，不能猜', () => {
  it('build 存在但映射为空时不得报 teamAvailable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zzz-extract-battle-fixture-'))
    try {
      writeFileSync(join(dir, 'combat-log.json'), JSON.stringify({
        battle: 'synthetic/unmapped-build',
        startingStats: [{ member: 'Phoenix' }],
        build: { columns: ['member', 'agent_id'], rows: [['unknown', 1641]] },
        hits: { columns: [], rows: [] },
      }))
      const f = extractFixture(dir)
      expect(f.teamAvailable).toBe(false)
      expect(f.team).toEqual([])
      expect(f.unmatchedStartingMembers).toEqual(['Phoenix'])
      expect(f.caveats.some((c: string) => c.includes('没有成员能映射'))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('只还原部分阵容时保留未匹配成员，不宣称整队配装齐全', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zzz-extract-battle-fixture-'))
    try {
      writeFileSync(join(dir, 'combat-log.json'), JSON.stringify({
        battle: 'synthetic/partial-build',
        startingStats: [{ member: 'Sunna' }, { member: 'Aria' }, { member: 'Nangong Yu' }],
        build: { columns: ['member', 'agent_id'], rows: [['aria', 1501]] },
        capability: { entries: { 'build.alignment': { state: 'unavailable' } } },
        hits: { columns: [], rows: [] },
      }))
      const f = extractFixture(dir)
      expect(f.teamAvailable).toBe(true)
      expect(f.rosterCountMatches).toBe(false)
      expect(f.unmatchedStartingMembers).toEqual(['Sunna', 'Nangong Yu'])
      expect(f.buildAlignment).toBe('unavailable')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('没有 build 表时返回 null + caveat（合成夹具，不依赖历史日志是否补全）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zzz-extract-battle-fixture-'))
    try {
      writeFileSync(join(dir, 'combat-log.json'), JSON.stringify({
        battle: 'synthetic/no-build',
        hits: { columns: [], rows: [] },
      }))
      const f = extractFixture(dir)
      expect(f.teamAvailable).toBe(false)
      expect(f.team).toBeNull()
      expect(f.caveats.some((c: string) => c.includes('无 build 表'))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

/**
 * 槽位映射（2026-11-29 修）：旧实现 `slotOf = { Phoenix: 0, Velina: 1, Remielle: 2 }` 是两个错。
 *
 * ① **写死角色名** ⇒ 别的队伍整队被静默丢弃（菲柚丹 1641/1411/1581 里柚叶根本没有 key）。
 * ② **顺序也是错的** ⇒ B43 的 `startingStats` 行序实测 `[Remielle, Phoenix, Velina, Ariel]`，
 *    硬编码表把 Phoenix 放 0 / Velina 放 1 / Remielle 放 2，三个人全部错位。
 *
 * 正确来源 = `startingStats` 行序（日志自证，见 `extract-battle-fixture.mjs#slotMapOf` 头注释）。
 * 本组判据**不依赖 build 表**，只用 startingStats 就能测。
 */
describe('槽位映射 · 日志自证，不写死角色名', () => {
  it('startingStats 行序即槽位号', () => {
    const j = {
      startingStats: [{ member: 'Remielle' }, { member: 'Phoenix' }, { member: 'Velina' }, { member: 'Ariel' }],
    }
    const map = slotMapOf(j)
    expect(map.get('Remielle')).toBe(0)
    expect(map.get('Phoenix')).toBe(1)
    expect(map.get('Velina')).toBe(2)
    expect(map.get('Ariel')).toBe(3)
  })

  it('菲柚丹三人（1641/1411/1581）也能映射——旧实现里柚叶是 undefined', () => {
    const map = slotMapOf({ startingStats: [{ member: 'Phoenix' }, { member: 'Yuzuha' }, { member: 'Remielle' }] })
    expect(map.get('Yuzuha'), '旧硬编码表没有 Yuzuha ⇒ 柚叶被静默丢弃').toBe(1)
    expect(map.size).toBe(3)
  })

  it('未知 member 不猜：返回 undefined（调用方丢该行，不静默错位）', () => {
    const map = slotMapOf({ startingStats: [{ member: 'Phoenix' }] })
    expect(map.get('SomebodyElse')).toBeUndefined()
  })

  it('3.5.0 小写 build.member 映射显示名，但不污染 slotMapOf 键集合', () => {
    const raw = {
      startingStats: [{ member: 'Remielle' }, { member: 'Vivian' }],
      build: { columns: ['member', 'agent_id'], rows: [['remielle', 1581], ['vivian', 1331]] },
      buildDiscs: { columns: ['member', 'slot', 'set_id', 'main_stat'], rows: [] },
      buildDiscSubs: { columns: ['member', 'stat', 'value'], rows: [] },
    }
    const map = slotMapOf(raw)
    expect(map.size).toBe(2)
    expect(extractBuild(raw)?.map(row => [row.slot, row.agentId])).toEqual([[0, '1581'], [1, '1331']])
  })

  it('没有 startingStats 时返回空表而不是崩', () => {
    expect(slotMapOf({}).size).toBe(0)
    expect(slotMapOf(null).size).toBe(0)
  })
})

/**
 * 真实日志的槽位一致性（无日志时 skip）：`startingStats` 行序必须与 `hits.attacker` 实际出现的
 * 槽位号分布吻合——每个成员的「主属性」与它被打出的元素一致。
 */
describe.skipIf(!hasB27)('槽位映射 · 真实日志交叉验证（B27）', () => {
  it('B27 行序 [Remielle, Yuzuha, Phoenix] 与 attacker 0/1/2 的属性一致', () => {
    const raw = JSON.parse(require('node:fs').readFileSync(B27 + '/combat-log.json', 'utf8'))
    const map = slotMapOf(raw)
    expect([...map.keys()].slice(0, 3)).toEqual(['Remielle', 'Yuzuha', 'Phoenix'])
    // attacker 0 只打物理(=Remielle 流明归 0 类)、attacker 2 只打火(=Phoenix)
    const cols = raw.hits.columns
    const iAtk = cols.indexOf('attacker')
    const iEl = cols.indexOf('element')
    const byAtk = new Map()
    for (const row of raw.hits.rows) {
      const a = row[iAtk]
      if (!byAtk.has(a)) byAtk.set(a, new Set())
      byAtk.get(a).add(row[iEl])
    }
    expect(byAtk.get(2).has(2), 'attacker 2 = Phoenix，只打火(element 2)').toBe(true)
    expect(byAtk.get(2).has(0), 'attacker 2 不打物理').toBe(false)
  })
})
