/**
 * 3.5.1+21067791 正式驱动盘 34300/34400 导入与生效判据。
 *
 * catalog 由总工统一写回；本测试执行同一导入命令的 --dry-run，把返回条目覆盖到
 * 内存 setsMap，再跑真实 calcPanel / teamBuff 管线，验证机读效果而不是只查字段存在。
 * 原文证据：data/raw/nanoka_equipment_3.5.1+21067791.json 与 gachabase 最新套装页。
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { calcPanel } from '@/core/panel'
import { buildTeammateBuffSourceContext } from '@/core/teammateBuffSource'
import { getStunBuildUpBonus } from '@/core/buff'

const VERSION = '3.5.1+21067791'
const root = fileURLToPath(new URL('../../../', import.meta.url))
const importOutput = execFileSync(process.execPath, [
  fileURLToPath(new URL('../../../scripts/import-nanoka-disc-set.mjs', import.meta.url)),
  '34300', '34400', '--version', VERSION, '--dry-run',
], { cwd: root, encoding: 'utf8' })
const jsonStart = importOutput.indexOf('[\n  {')
const jsonEnd = importOutput.lastIndexOf('\n]')
if (jsonStart < 0 || jsonEnd < 0) throw new Error(`无法解析导入 dry-run 输出：${importOutput}`)
const imported = JSON.parse(importOutput.slice(jsonStart, jsonEnd + 2)) as any[]
const byId = new Map(imported.map(set => [String(set.id), set]))

const cat = JSON.parse(readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8')) as any
const raw = JSON.parse(readFileSync(new URL(`../../../data/raw/nanoka_equipment_${VERSION}.json`, import.meta.url), 'utf8')) as any
const setsMap = new Map<string, any>(cat.driveDiscSets.map((set: any) => [String(set.id), set]))
for (const set of imported) setsMap.set(String(set.id), set)
const statRules = cat.statRules
const getAgent = (id: string) => cat.agents.find((agent: any) => String(agent.id) === id)
const getWEngine = (id: string) => cat.wEngines.find((engine: any) => String(engine.id) === String(id))

function disc(overrides: Record<string, any> = {}): any {
  return { fourPieceSetId: '', twoPieceSetId: '', mainStats: {}, subStatAllocation: {}, ...overrides }
}

function panelFor(agentId: string, driveDisc: any) {
  return calcPanel(getAgent(agentId), undefined, driveDisc, setsMap, [], statRules, {
    cinemaLevel: 0,
    wEngineModLevel: 1,
  })
}

function teamRun(ownerId: string, ownerDisc: any) {
  const team = [
    { agentId: ownerId, driveDisc: ownerDisc, cinemaLevel: 0, wEngineModLevel: 1 },
    { agentId: '1241', driveDisc: disc(), cinemaLevel: 0, wEngineModLevel: 1 },
  ]
  const ctx = buildTeammateBuffSourceContext(team, {
    teammateBuffGroups: [],
    driveDiscSetsMap: setsMap,
    statRules,
    getAgent,
    getWEngine,
    isTeammateBuffEnabled: () => false,
  })
  const owner = calcPanel(getAgent(ownerId), undefined, ownerDisc, setsMap, ctx.enabledTeammateBuffs, statRules, {
    cinemaLevel: 0,
    wEngineModLevel: 1,
    sourcePanelsByOwner: ctx.sourcePanelsByOwner,
  })
  const target = calcPanel(getAgent('1241'), undefined, disc(), setsMap, ctx.enabledTeammateBuffs, statRules, {
    cinemaLevel: 0,
    wEngineModLevel: 1,
    sourcePanelsByOwner: ctx.sourcePanelsByOwner,
  })
  return { owner, target }
}

describe('3.5.1 驱动盘原文与导入字段', () => {
  it('zh/en desc4 原样导入，2pc 数值不变，正式名称与来源构建正确', () => {
    expect(imported.map(set => String(set.id))).toEqual(['34300', '34400'])
    for (const id of ['34300', '34400']) {
      const set = byId.get(id)
      expect(set.name).toEqual({ zhCN: raw[id].zh.name, en: raw[id].en.name })
      expect(set.sources).toEqual([`https://static.nanoka.cc/zzz/${VERSION}/equipment.json`])
      expect(set.fourPiece.effectText).toEqual({ zhCN: raw[id].zh.desc4, en: raw[id].en.desc4 })
    }
    expect(raw['34300'].zh.desc2).toBe('防御力+16%。')
    expect(raw['34300'].en.desc2).toBe('DEF +16%')
    expect(byId.get('34300').twoPiece.effects[0]).toMatchObject({ stat: 'defPct', value: 16 })
    expect(raw['34400'].zh.desc2).toBe('能量自动回复+20%。')
    expect(raw['34400'].en.desc2).toBe('Energy Regen +20%')
    expect(byId.get('34400').twoPiece.effects[0]).toMatchObject({ stat: 'energyRegen', value: 20 })
  })

  it('34300 机读无视防御=20；34400 自身无门槛，团队门槛=击破+局外暴击50', () => {
    const monument = byId.get('34300')
    expect(monument.fourPiece.selfBuff.effects).toEqual(expect.arrayContaining([
      expect.objectContaining({ stat: 'critRate', value: 12 }),
      expect.objectContaining({ stat: 'enemyFireDefReduction', value: 20 }),
    ]))
    expect(monument.fourPiece.selfBuff.modelingNotes.zhCN).toContain('无视20%防御')

    const bloodwing = byId.get('34400')
    for (const effect of bloodwing.fourPiece.selfBuff.effects) expect(effect.requirement).toBeUndefined()
    expect(bloodwing.fourPiece.selfBuff.effects).toEqual(expect.arrayContaining([
      expect.objectContaining({ stat: 'critDmg', value: 30 }),
      expect.objectContaining({ stat: 'stunBuildUpBonus', value: 5 }),
    ]))
    expect(bloodwing.fourPiece.teamBuff.requirement).toEqual({
      specialty: 'stun',
      outOfCombatStat: { stat: 'critRate', min: 50 },
    })
    expect(bloodwing.fourPiece.teamBuff.effects[0]).toMatchObject({ stat: 'sharpDmgBonus', value: 8 })
  })
})

describe('3.5.1 驱动盘面版与团队差分', () => {
  it('星之碑(34300) 4pc：暴击率 +12，火属性防御区无视 16→20', () => {
    const base = panelFor('1601', disc())
    const withSet = panelFor('1601', disc({ fourPieceSetId: '34300' }))
    expect(withSet.inCombat.critRate - base.inCombat.critRate).toBeCloseTo(12, 6)
    expect(withSet.inCombat.enemyFireDefReduction - base.inCombat.enemyFireDefReduction).toBeCloseTo(20, 6)
  })

  it('赤翼夜曲(34400) 4pc：局外暴击<50 仍常驻暴伤+30、攻击失衡+5', () => {
    const base = panelFor('1481', disc())
    const low = panelFor('1481', disc({ fourPieceSetId: '34400' }))
    expect(low.outOfCombat.critRate).toBeLessThan(50)
    expect(low.inCombat.critDmg - base.inCombat.critDmg).toBeCloseTo(30, 6)
    expect(getStunBuildUpBonus(low.inCombat, 'basic') - getStunBuildUpBonus(base.inCombat, 'basic')).toBeCloseTo(5, 6)
  })

  it('赤翼夜曲(34400) 团队锐化+8：低暴击不给，跨50门槛才给', () => {
    const low = teamRun('1481', disc({ fourPieceSetId: '34400' }))
    expect(low.owner.outOfCombat.critRate).toBeLessThan(50)
    expect(low.target.inCombat.sharpDmgBonus ?? 0).toBeCloseTo(0, 6)

    const high = teamRun('1481', disc({
      fourPieceSetId: '34400',
      twoPieceSetId: '31000',
      mainStats: { 4: 'critRate' },
    }))
    expect(high.owner.outOfCombat.critRate).toBeGreaterThanOrEqual(50)
    expect(high.target.inCombat.sharpDmgBonus ?? 0).toBeCloseTo(8, 6)
  })

  it('赤翼夜曲(34400) 团队锐化：非击破装备者即使暴击≥50也不传播', () => {
    const run = teamRun('1601', disc({
      fourPieceSetId: '34400',
      twoPieceSetId: '31000',
      mainStats: { 4: 'critRate' },
      subStatAllocation: { critRate: 17 },
    }))
    expect(run.owner.outOfCombat.critRate).toBeGreaterThanOrEqual(50)
    expect(run.target.inCombat.sharpDmgBonus ?? 0).toBeCloseTo(0, 6)
  })
})
