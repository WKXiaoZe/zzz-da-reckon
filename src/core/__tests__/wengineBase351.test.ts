/**
 * 3.5.1+21067791 六件音擎的正式导入与生效判据。
 *
 * catalog 由总工统一写回；这里执行同一导入脚本的 --dry-run，把候选条目注入
 * setupHarness 已加载的真实角色/规则，再跑 calcPanel 与团队 buff 管线。
 * 原文证据：data/raw/nanoka_wengine_<id>_{zh,en}.json（均锁定 3.5.1+21067791）。
 * 正式推荐、已退役 ID 和独立 beta 快照通过生产 catalog/config store 验证。
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { getTargetedElementStat } from '@/core/buff'
import { calcPanel } from '@/core/panel'
import { buildTeammateBuffSourceContext } from '@/core/teammateBuffSource'
import { setupHarness } from '@/test/harness'
import { getPanelStat } from '@/utils/panelStat'

const VERSION = '3.5.1+21067791'
const IDS = ['13024', '14160', '14165', '14166', '14167', '14169'] as const
const root = fileURLToPath(new URL('../../../', import.meta.url))
const importOutput = execFileSync(process.execPath, [
  fileURLToPath(new URL('../../../scripts/import-nanoka-wengine.mjs', import.meta.url)),
  ...IDS, '--version', VERSION, '--dry-run',
], { cwd: root, encoding: 'utf8' })
const jsonStart = importOutput.indexOf('[\n  {')
const jsonEnd = importOutput.lastIndexOf('\n]')
if (jsonStart < 0 || jsonEnd < 0) throw new Error(`无法解析导入 dry-run 输出：${importOutput}`)
const imported = JSON.parse(importOutput.slice(jsonStart, jsonEnd + 2)) as any[]
const byId = new Map(imported.map(w => [String(w.id), w]))
const rawZh = Object.fromEntries(IDS.map(id => [id, JSON.parse(readFileSync(
  new URL(`../../../data/raw/nanoka_wengine_${id}_zh.json`, import.meta.url), 'utf8',
))]))

let catalog: Awaited<ReturnType<typeof setupHarness>>['catalog']
beforeAll(async () => {
  ;({ catalog } = await setupHarness(['', '', '']))
})

const getWEngine = (id: string) => byId.get(String(id)) ?? catalog.getWEngine(id)
const getAgent = (id: string) => {
  const agent = catalog.getAgent(id)
  if (!agent) throw new Error(`缺角色 ${id}`)
  return agent
}
const disc = () => ({ fourPieceSetId: '', twoPieceSetId: '', mainStats: {}, subStatAllocation: {} })

function panelFor(agentId: string, wEngineId?: string, modLevel = 1) {
  return calcPanel(
    getAgent(agentId), wEngineId ? getWEngine(wEngineId) : undefined, disc(),
    catalog.driveDiscSetsMap, [], catalog.statRules!,
    { cinemaLevel: 0, wEngineModLevel: modLevel },
  )
}

function teamRun(ownerId: string, wEngineId: string, targetId = '1241', modLevel = 1) {
  const team = [
    { agentId: ownerId, driveDisc: disc(), cinemaLevel: 0, wEngineModLevel: modLevel, wEngineId },
    { agentId: targetId, driveDisc: disc(), cinemaLevel: 0, wEngineModLevel: 1 },
  ]
  const ctx = buildTeammateBuffSourceContext(team, {
    teammateBuffGroups: [], driveDiscSetsMap: catalog.driveDiscSetsMap,
    statRules: catalog.statRules!, getAgent, getWEngine, isTeammateBuffEnabled: () => false,
  })
  const target = calcPanel(getAgent(targetId), undefined, disc(), catalog.driveDiscSetsMap,
    ctx.enabledTeammateBuffs, catalog.statRules!, {
      cinemaLevel: 0, wEngineModLevel: 1, sourcePanelsByOwner: ctx.sourcePanelsByOwner,
    })
  const owner = calcPanel(getAgent(ownerId), getWEngine(wEngineId), disc(), catalog.driveDiscSetsMap,
    ctx.enabledTeammateBuffs, catalog.statRules!, {
      cinemaLevel: 0, wEngineModLevel: modLevel, sourcePanelsByOwner: ctx.sourcePanelsByOwner,
    })
  return { owner, target }
}

function effects(id: string, section: 'selfBuff' | 'teamBuff' = 'selfBuff') {
  return byId.get(id).effect[section]?.effects ?? []
}

function effect(id: string, stat: string, section: 'selfBuff' | 'teamBuff' = 'selfBuff') {
  const found = effects(id, section).find((e: any) => e.stat === stat)
  expect(found, `${id} ${section} ${stat}`).toBeDefined()
  return found
}

describe('3.5.1 音擎原文、元数据与 v1 隔离', () => {
  it('六件名称/效果名逐字取 raw，14169 占位名不编名，来源锁定指定构建', () => {
    for (const id of IDS) {
      const w = byId.get(id)
      expect(w.name.zhCN).toBe(rawZh[id].name.trim())
      expect(w.effect.name.zhCN).toBe(rawZh[id].talents['1'].name.trim())
      expect(w.sources).toEqual([`https://static.nanoka.cc/zzz/${VERSION}/zh/weapon/${id}.json`])
    }
    expect(rawZh['14169'].name).toBe('...')
    expect(byId.get('14169').name.zhCN).toBe('...')
  })

  it('正式导入只生成指定的六件音擎', () => {
    expect([...byId.keys()].sort()).toEqual([...IDS].sort())
  })

  it('推荐装入正式专武；旧 ID 不映射，独立 beta 快照仍可装备', async () => {
    const betaAgents = JSON.parse(readFileSync(new URL('../../../public/static/beta-agents.json', import.meta.url), 'utf8'))
    const { catalog, config } = await setupHarness([{ agentId: '1601' }, { agentId: '1661' }, ''], { recommendedBuild: true, betaAgents })
    await catalog.loadBetaAgents()
    for (const [slot, owner, id] of [[0, '1601', '14160'], [1, '1661', '14166']] as const) {
      expect(config.getWEngine(slot)).toMatchObject({ id, ownerAgentId: owner })
      config.setWEngine(slot, id + 'v1')
      expect(config.team[slot]!.wEngineId).toBe(id + 'v1')
      expect(catalog.getWEngine(id + 'v1')).toBeUndefined()
      expect(config.getWEngine(slot)).toBeNull()
      for (const version of slot === 0 ? [3, 4, 5, 6] : [3, 4, 5]) {
        const snapshotId = id + 'v1v' + version
        config.setAgent(slot, owner + 'v' + version)
        config.setWEngine(slot, snapshotId)
        expect(config.getWEngine(slot)).toMatchObject({ id: snapshotId, ownerAgentId: owner + 'v' + version })
      }
    }
  })
})

describe('13024 满分观众与 14169 占位新条目', () => {
  it('13024 自身增伤 15→24，全队攻击 6→9.6 按精炼生效', () => {
    const base = panelFor('1131')
    expect(panelFor('1131', '13024').inCombat.dmgBonus - base.inCombat.dmgBonus).toBeCloseTo(15, 6)
    expect(panelFor('1131', '13024', 5).inCombat.dmgBonus - base.inCombat.dmgBonus).toBeCloseTo(24, 6)
    expect(effect('13024', 'dmgBonus').modificationValues.value)
      .toEqual([15, 17.3, 19.5, 21.8, 24])
    expect(effect('13024', 'atkPct', 'teamBuff').modificationValues.value)
      .toEqual([6, 6.9, 7.8, 8.7, 9.6])
    const noW = teamRun('1131', '13024')
    expect(noW.target.inCombat.atk).toBeGreaterThan(noW.target.outOfCombat.atk)
    expect(getPanelStat(noW.target.inCombat, 'inCombatAtkPct')).toBeCloseTo(6, 6)
    expect(getPanelStat(teamRun('1131', '13024', '1241', 5).target.inCombat, 'inCombatAtkPct')).toBeCloseTo(9.6, 6)
  })

  it('14169 暴伤恒 48，冰贯穿 8×3 层且不随精炼虚增', () => {
    for (const modLevel of [1, 5]) {
      const base = panelFor('1691')
      const p = panelFor('1691', '14169', modLevel)
      expect(p.inCombat.critDmg - base.inCombat.critDmg).toBeCloseTo(48, 6)
      expect((getPanelStat(p.inCombat, 'iceSheerDmg') ?? 0)
        - (getPanelStat(base.inCombat, 'iceSheerDmg') ?? 0)).toBeCloseTo(24, 6)
    }
    expect(effect('14169', 'iceSheerDmg').defaultStacks).toBe(3)
  })
})

describe('14160/14165 的真实数值调整', () => {
  it('14160 火伤改为 20/23/26/29/32，暴击与火锐化阶梯保持', () => {
    expect(effect('14160', 'fireDmg').modificationValues.value).toEqual([20, 23, 26, 29, 32])
    const base = panelFor('1601')
    const p1 = panelFor('1601', '14160')
    const p5 = panelFor('1601', '14160', 5)
    expect(p1.inCombat.critRate - base.inCombat.critRate).toBeCloseTo(20, 6)
    expect(p1.inCombat.fireDmg - base.inCombat.fireDmg).toBeCloseTo(20, 6)
    expect(p5.inCombat.fireDmg - base.inCombat.fireDmg).toBeCloseTo(32, 6)
    expect(getTargetedElementStat(p5.inCombat, 'sharpDmg', 'fire', 'all')
      - getTargetedElementStat(base.inCombat, 'sharpDmg', 'fire', 'all')).toBeCloseTo(16, 6)
  })

  it('14165 满层增伤改为 35/40.3/45.5/50.8/56，精通与紊乱保持', () => {
    expect(effect('14165', 'dmgBonus').modificationValues.value).toEqual([35, 40.3, 45.5, 50.8, 56])
    const base = panelFor('1651')
    const p1 = panelFor('1651', '14165')
    const p5 = panelFor('1651', '14165', 5)
    expect(p1.inCombat.anomalyProficiency - base.inCombat.anomalyProficiency).toBeCloseTo(90, 6)
    expect(p1.inCombat.dmgBonus - base.inCombat.dmgBonus).toBeCloseTo(35, 6)
    expect(p1.inCombat.disorderDamageBonus - base.inCombat.disorderDamageBonus).toBeCloseTo(15, 6)
    expect(p5.inCombat.dmgBonus - base.inCombat.dmgBonus).toBeCloseTo(56, 6)
    expect(p5.inCombat.disorderDamageBonus - base.inCombat.disorderDamageBonus).toBeCloseTo(24, 6)
  })
})

describe('14166/14167 的团队与精炼效果', () => {
  it('14166 护盾量仅留原文；全队锐暴 15→24、增伤 8.5→13.6×2', () => {
    expect(effects('14166')).toEqual([])
    expect(byId.get('14166').effect.description.zhCN).toContain('护盾值提升15%/17.3%/19.5%/21.8%/24%')
    expect(effect('14166', 'sharpCritDmg', 'teamBuff').modificationValues.value)
      .toEqual([15, 17.3, 19.5, 21.8, 24])
    expect(effect('14166', 'dmgBonus', 'teamBuff').modificationValues.valuePerStack)
      .toEqual([8.5, 9.8, 11, 12.3, 13.6])
    const base = panelFor('1601')
    const r1 = teamRun('1661', '14166', '1601')
    const r5 = teamRun('1661', '14166', '1601', 5)
    expect(r1.target.inCombat.sharpCritDmg - base.inCombat.sharpCritDmg).toBeCloseTo(15, 6)
    expect(r1.target.inCombat.dmgBonus - base.inCombat.dmgBonus).toBeCloseTo(17, 6)
    expect(r5.target.inCombat.sharpCritDmg - base.inCombat.sharpCritDmg).toBeCloseTo(24, 6)
    expect(r5.target.inCombat.dmgBonus - base.inCombat.dmgBonus).toBeCloseTo(27.2, 6)
  })

  it('14167 风抗无视改为 10/11.5/13/14.5/16', () => {
    expect(effect('14167', 'enemyWindResReduction').modificationValues.value)
      .toEqual([10, 11.5, 13, 14.5, 16])
    const base = panelFor('1671')
    expect(panelFor('1671', '14167').inCombat.enemyWindResReduction - base.inCombat.enemyWindResReduction)
      .toBeCloseTo(10, 6)
    expect(panelFor('1671', '14167', 5).inCombat.enemyWindResReduction - base.inCombat.enemyWindResReduction)
      .toBeCloseTo(16, 6)
  })
})
