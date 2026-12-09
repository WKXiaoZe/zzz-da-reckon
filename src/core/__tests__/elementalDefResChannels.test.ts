/**
 * 元素 Def/Res producer 归属行为测试：原文主语/伤害限定 → 字段 → 公开直伤/异常入口。
 * 不只测 reader：直接取现役静态 effect 与 beta 角色 applyPanel，再跑 calcDirectDamage / calcAnomalyDamage。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { emptyPanel } from '@/core/panel'
import { applyEffect } from '@/core/buff'
import { calcAnomalyDamage, calcDirectDamage } from '@/core/damage'
import type { BuffEffect, DamageElement, PanelValues } from '@/types/catalog'
import { applySunbringerPanel as applySunbringerPanelV1 } from '@/mechanics/agents/beta/1601v1'
import { applySunbringerPanel as applySunbringerPanelV2 } from '@/mechanics/agents/beta/1601v2'

const catalog = JSON.parse(readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'))
const beta = JSON.parse(readFileSync(new URL('../../../public/static/beta-agents.json', import.meta.url), 'utf8'))
const teammateBuffs = JSON.parse(readFileSync(new URL('../../../public/static/teammate-buffs.json', import.meta.url), 'utf8'))
const basePanel = (): PanelValues => ({ ...emptyPanel(), atk: 1000, def: 1000, anomalyProficiency: 100 })
function direct(panel: PanelValues, element: DamageElement, skillDamageTarget?: 'chain' | 'ultimate'): number {
  return calcDirectDamage({ panel, skillMultiplier: 1000, damageElement: element, enemyDefense: 953, enemyDefReduction: 0, enemyDefFlatReduction: 0, enemyResistance: 0, enemyResReduction: 0, stunMultiplier: 1, stunned: false, critMode: 'nonCrit', count: 1, skillDamageTarget }).damage
}
function anomaly(panel: PanelValues, element: DamageElement, damageKind: 'anomaly' | 'release' = 'anomaly', extra: { def?: number; res?: number } = {}): number {
  return calcAnomalyDamage({ panel, baseMultiplier: 1000, element, enemyDefense: 953, enemyDefReduction: extra.def ?? 0, enemyDefFlatReduction: 0, enemyResistance: 0, enemyResReduction: extra.res ?? 0, enemyResIgnoreAnomaly: extra.res, damageKind }).damage
}
type StaticCase = { source: 'catalog' | 'beta'; collection: 'driveDiscSets' | 'wEngines'; id: string; effectId: string; element: DamageElement; expectedStat: string }
function staticProducer(c: StaticCase): { item: any; effect: BuffEffect; text: string } {
  const item = (c.source === 'catalog' ? catalog : beta)[c.collection].find((x: any) => x.id === c.id)
  expect(item, `${c.id} producer 必须存在`).toBeTruthy()
  const buff = c.collection === 'driveDiscSets' ? item.fourPiece?.selfBuff : item.effect?.selfBuff
  const effect = (buff?.effects ?? []).find((x: any) => x.id === c.effectId)
  expect(effect, `${c.id}/${c.effectId} 必须存在`).toBeTruthy()
  return { item, effect, text: c.collection === 'driveDiscSets' ? item.fourPiece?.effectText?.zhCN ?? '' : item.effect?.description?.zhCN ?? '' }
}

const staticCases: StaticCase[] = [
  { source: 'catalog', collection: 'driveDiscSets', id: '34300v1', effectId: 'nanoka_34300_4pc_fire_def', element: 'fire', expectedStat: 'enemyFireDefIgnoreDirect' },
  { source: 'catalog', collection: 'driveDiscSets', id: '34300', effectId: 'nanoka_34300_4pc_fire_def', element: 'fire', expectedStat: 'enemyFireDefIgnoreDirect' },
  { source: 'catalog', collection: 'wEngines', id: '14167', effectId: 'nanoka_14167_wind_res', element: 'wind', expectedStat: 'enemyWindResIgnoreDirect' },
  { source: 'beta', collection: 'wEngines', id: '14167v1', effectId: 'nanoka_14167_wind_res', element: 'wind', expectedStat: 'enemyWindResIgnoreDirect' },
  { source: 'beta', collection: 'wEngines', id: '14167v2', effectId: 'nanoka_14167_wind_res', element: 'wind', expectedStat: 'enemyWindResIgnoreDirect' },
]

describe('静态producer：装备者造成的对应属性直伤无视，异常不得吃', () => {
  for (const c of staticCases) it(`${c.id}/${c.effectId} 全变体`, () => {
    const { effect, text } = staticProducer(c)
    expect(text).toMatch(/造成.*伤害.*无视/)
    expect.soft(effect.stat, `${c.id} 原文是我方直伤无视`).toBe(c.expectedStat)
    const panel = basePanel()
    applyEffect(panel, effect)
    const zero = basePanel()
    expect(direct(panel, c.element), '直伤必须保留收益').toBeGreaterThan(direct(zero, c.element))
    expect(anomaly(panel, c.element), '标准异常不得吃我方直伤无视').toBe(anomaly(zero, c.element))
  })
})

describe('beta挽昼1601v1/v2：影画一火直伤无视（不是C2）', () => {
  for (const [id, applyPanel] of [['1601v1', applySunbringerPanelV1], ['1601v2', applySunbringerPanelV2]] as const) it(`${id} C1 producer负控`, () => {
    const panel = basePanel()
    applyPanel({ panel, outOfCombatPanel: basePanel(), cinemaLevel: 1 } as never)
    expect.soft(panel.enemyFireResIgnoreDirect).toBe(15)
    expect.soft(panel.enemyFireResReduction, '不得再写入双方通用字段').toBe(0)
    expect(direct(panel, 'fire')).toBeGreaterThan(direct(basePanel(), 'fire'))
    expect(anomaly(panel, 'fire')).toBe(anomaly(basePanel(), 'fire'))
  })
})

describe('对照通道与真实debuff不得回归', () => {
  it('心弦夜响14132：Reduction借target后缀只进连携/终结直伤，异常读不到', () => {
    const w = catalog.wEngines.find((x: any) => x.id === '14132')
    const effect = w.effect.selfBuff.effects.find((x: any) => x.id === 'effect_wiki_1159_self_chain_ultimate_fire_res_ignore')
    expect(effect.stat).toBe('enemyFireResReduction')
    const panel = basePanel()
    applyEffect(panel, effect)
    expect(direct(panel, 'fire', 'chain')).toBeGreaterThan(direct(basePanel(), 'fire', 'chain'))
    expect(direct(panel, 'fire', 'ultimate')).toBeGreaterThan(direct(basePanel(), 'fire', 'ultimate'))
    expect(direct(panel, 'fire')).toBe(direct(basePanel(), 'fire'))
    expect(anomaly(panel, 'fire')).toBe(anomaly(basePanel(), 'fire'))
  })
  it('莱特核心真debuff：目标冰抗降低仍由直伤和异常共同吃', () => {
    const group = teammateBuffs.find((x: any) => x.id === '1161')
    const buff = group.buffs.find((x: any) => x.id === 'lighter.core_morale_res_reduction')
    const effect = buff.effects.find((x: any) => x.stat === 'enemyIceResReduction')
    const panel = basePanel()
    applyEffect(panel, effect)
    expect(direct(panel, 'ice')).toBeGreaterThan(direct(basePanel(), 'ice'))
    expect(anomaly(panel, 'ice')).toBeGreaterThan(anomaly(basePanel(), 'ice'))
  })
  it('正负双控：通用双方吃；直伤/异常各自专属不串族', () => {
    for (const value of [20, -20]) {
      const generic = { ...basePanel(), enemyIceResReduction: value }
      expect(direct(generic, 'ice')).not.toBe(direct(basePanel(), 'ice'))
      expect(anomaly(generic, 'ice')).not.toBe(anomaly(basePanel(), 'ice'))
      const directOnly = { ...basePanel(), enemyFireDefIgnoreDirect: value }
      expect(direct(directOnly, 'fire')).not.toBe(direct(basePanel(), 'fire'))
      expect(anomaly(directOnly, 'fire')).toBe(anomaly(basePanel(), 'fire'))
      const anomalyOnly = { ...basePanel(), enemyResIgnoreAnomaly: value }
      expect(direct(anomalyOnly, 'fire')).toBe(direct(basePanel(), 'fire'))
      expect(anomaly(anomalyOnly, 'fire')).not.toBe(anomaly(basePanel(), 'fire'))
    }
  })
  it('强击子格只进物理异常；异放子格不泄入普通直伤/异常', () => {
    const assault = { ...basePanel(), enemyAssaultDefReduction: 20 }
    expect(direct(assault, 'physical')).toBe(direct(basePanel(), 'physical'))
    expect(anomaly(assault, 'physical')).toBeGreaterThan(anomaly(basePanel(), 'physical'))
    expect(anomaly(assault, 'fire')).toBe(anomaly(basePanel(), 'fire'))
    const release = { ...basePanel(), enemyAnomalyReleaseDefReduction: 20, enemyAnomalyReleaseResIgnore: 20 }
    expect(direct(release, 'fire')).toBe(direct(basePanel(), 'fire'))
    expect(anomaly(release, 'fire')).toBe(anomaly(basePanel(), 'fire'))
    expect(anomaly(release, 'fire', 'release', { def: 20, res: 20 })).toBeGreaterThan(anomaly(basePanel(), 'fire', 'release'))
  })
})
