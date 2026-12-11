/** 3.4 首版驱动盘的目录契约及面板、团队效果。 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { calcPanel } from '@/core/panel'
import { buildTeammateBuffSourceContext } from '@/core/teammateBuffSource'
import { getStunBuildUpBonus } from '@/core/buff'
import { getPanelStat } from '@/utils/panelStat'

function loadCatalog() {
  return JSON.parse(readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'))
}

const cat = loadCatalog() as any
const setsMap = new Map<string, any>(cat.driveDiscSets.map((s: any) => [String(s.id), s]))
const statRules = cat.statRules
const getAgent = (id: string) => cat.agents.find((a: any) => a.id === id || a.teammateBuffId === id)
const getWEngine = (id: string) => cat.wEngines.find((w: any) => String(w.id) === String(id))

function disc(overrides: Record<string, any> = {}): any {
  return { fourPieceSetId: '', twoPieceSetId: '', mainStats: {}, subStatAllocation: {}, ...overrides }
}

/** 单角色面板（队友 buff 空集、命座 0、精炼按 modLevel） */
function panelFor(agentId: string, opts: { wEngineId?: string, discConfig?: any, modLevel?: number } = {}) {
  return calcPanel(
    getAgent(agentId),
    opts.wEngineId ? getWEngine(opts.wEngineId) : undefined,
    opts.discConfig ?? disc(),
    setsMap,
    [],
    statRules,
    { cinemaLevel: 0, wEngineModLevel: opts.modLevel ?? 1 },
  )
}

/** 一次装配：owner 穿指定音擎/盘，target（1241 朱鸢·攻击位）只吃拐；返回两者面板 */
function runTeam(ownerId: string, opts: { wEngineId?: string, discConfig?: any } = {}) {
  const team = [
    { agentId: ownerId, driveDisc: opts.discConfig ?? disc(), cinemaLevel: 0, wEngineModLevel: 1, wEngineId: opts.wEngineId },
    { agentId: '1241', driveDisc: disc(), cinemaLevel: 0, wEngineModLevel: 1, wEngineId: undefined },
  ]
  const ctx = buildTeammateBuffSourceContext(team, {
    teammateBuffGroups: [],
    driveDiscSetsMap: setsMap,
    statRules,
    getAgent,
    getWEngine,
    isTeammateBuffEnabled: () => false,
  })
  const target = calcPanel(getAgent('1241'), undefined, disc(), setsMap, ctx.enabledTeammateBuffs, statRules, {
    cinemaLevel: 0,
    wEngineModLevel: 1,
    sourcePanelsByOwner: ctx.sourcePanelsByOwner,
  })
  const owner = calcPanel(getAgent(ownerId), opts.wEngineId ? getWEngine(opts.wEngineId) : undefined, opts.discConfig ?? disc(), setsMap, ctx.enabledTeammateBuffs, statRules, {
    cinemaLevel: 0,
    wEngineModLevel: 1,
    sourcePanelsByOwner: ctx.sourcePanelsByOwner,
  })
  return { target, owner }
}

describe('v1 驱动盘：目录契约', () => {
  it('两套驱动盘保留 v1 标签、来源与正式版本', () => {
    for (const id of ['34300v1', '34400v1']) {
      const d = setsMap.get(id)
      expect(d, `缺驱动盘 ${id}`).toBeTruthy()
      expect(d.name.zhCN.endsWith(' v1')).toBe(true)
      expect(d.sources.join(' ')).toContain('3.4.1+19836465')
    }
    expect(setsMap.has('34300')).toBe(true)
    expect(setsMap.has('34400')).toBe(true)
  })
})

describe('34300v1（火锐化4pc）', () => {
  it('2pc 防御 +16%（局外百分比，按基础防御力乘）', () => {
    const agent = getAgent('1601')
    const base = panelFor('1601')
    const two = panelFor('1601', { discConfig: disc({ twoPieceSetId: '34300v1' }) })
    expect(getPanelStat(two.outOfCombat, 'outOfCombatDefPct')).toBeCloseTo(16, 6)
    const flatOutside = base.outOfCombat.def - agent.level60.defBase
    expect(two.outOfCombat.def).toBeCloseTo(agent.level60.defBase * 1.16 + flatOutside, 4)
  })

  it('4pc 暴击率 +12 且火属性直伤无视防御 16%', () => {
    const base = panelFor('1601')
    const p = panelFor('1601', { discConfig: disc({ fourPieceSetId: '34300v1' }) })
    expect(p.inCombat.critRate - base.inCombat.critRate).toBeCloseTo(12, 6)
    expect(p.inCombat.enemyFireDefIgnoreDirect - base.inCombat.enemyFireDefIgnoreDirect).toBeCloseTo(16, 6)
  })
})

describe('34400v1（回能 / 击破锐化增伤 4pc）', () => {
  it('2pc 能量自动回复 +20%', () => {
    const base = panelFor('1601')
    const two = panelFor('1601', { discConfig: disc({ twoPieceSetId: '34400v1' }) })
    expect(two.outOfCombat.energyRegenBonusPct - base.outOfCombat.energyRegenBonusPct).toBeCloseTo(20, 6)
  })

  it('4pc 暴击率门槛：<50% 不给暴伤/失衡，≥50% 才给（门槛读局外面板，含副词条与 2pc）', () => {
    // 1481 琉音（击破）局外暴击 19.4：4 号位暴击主词条 +24 ⇒ 43.4（不达标）
    const lowDisc = disc({ fourPieceSetId: '34400v1', mainStats: { 4: 'critRate' } })
    const lowBase = disc({ mainStats: { 4: 'critRate' } })
    const low = panelFor('1481', { discConfig: lowDisc })
    const lowNoSet = panelFor('1481', { discConfig: lowBase })
    expect(low.inCombat.critDmg - lowNoSet.inCombat.critDmg).toBeCloseTo(0, 6)
    expect(getStunBuildUpBonus(low.inCombat, 'basic') - getStunBuildUpBonus(lowNoSet.inCombat, 'basic')).toBeCloseTo(0, 6)

    // 再加 2pc 啄木鸟电音 +8% ⇒ 51.4（达标）
    const highDisc = disc({ fourPieceSetId: '34400v1', twoPieceSetId: '31000', mainStats: { 4: 'critRate' } })
    const highBase = disc({ twoPieceSetId: '31000', mainStats: { 4: 'critRate' } })
    const high = panelFor('1481', { discConfig: highDisc })
    const highNoSet = panelFor('1481', { discConfig: highBase })
    expect(high.inCombat.critRate).toBeGreaterThanOrEqual(50)
    expect(high.inCombat.critDmg - highNoSet.inCombat.critDmg).toBeCloseTo(30, 6)
    expect(getStunBuildUpBonus(high.inCombat, 'basic') - getStunBuildUpBonus(highNoSet.inCombat, 'basic')).toBeCloseTo(5, 6)
  })

  it('全队锐化增伤 +8：只有击破装备者才给队友，非击破装备者不给', () => {
    const stunBase = runTeam('1481')
    const stun = runTeam('1481', { discConfig: disc({ fourPieceSetId: '34400v1' }) })
    expect((stun.target.inCombat.sharpDmgBonus ?? 0) - (stunBase.target.inCombat.sharpDmgBonus ?? 0)).toBeCloseTo(8, 6)

    const attackBase = runTeam('1601')
    const attack = runTeam('1601', { discConfig: disc({ fourPieceSetId: '34400v1' }) })
    expect((attack.target.inCombat.sharpDmgBonus ?? 0) - (attackBase.target.inCombat.sharpDmgBonus ?? 0)).toBeCloseTo(0, 6)
  })
})
