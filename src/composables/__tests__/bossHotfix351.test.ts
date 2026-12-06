/** 40012 · base 3.5.1+21079778：热更 variant 与既有期数映射必须分开证明。 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const packet = read('../../../data/raw/gachabase/enemy-40012-21067791-21079778-chs.json')
const presets = read('../../../public/static/boss-presets.json')

function changes(a: any, b: any, path = ''): string[] {
  if (Object.is(a, b)) return []
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return [path]
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].flatMap(key => changes(a[key], b[key], path + '/' + key))
}
function variantAt(phaseId: string) {
  const detail = read('../../../data/raw/bosses/zh/' + phaseId + '.json')
  for (const mode of detail.modes ?? []) {
    for (const zone of Object.values(mode.zone ?? {}) as any[]) {
      for (const room of Object.values(zone.layer_room ?? {}) as any[]) {
        const hit = Object.entries(room.monster_list ?? {}).find(([, mo]: any) => String(mo.id) === '40012')
        if (hit) return { variantId: hit[0], weakness: room.monster_weakness ?? {} }
      }
    }
  }
  throw new Error('40012 missing from phase ' + phaseId)
}
function resistanceTables(variant: any) {
  const result: any = { damageResistances: {}, stunResistances: {}, anomalyResistances: {} }
  const keys: any = { 200: 'physical', 201: 'fire', 202: 'ice', 203: 'electric', 204: 'wind', 205: 'ether' }
  for (const row of variant.templates[0].buildup_curves) {
    const key = keys[row.element_id]
    result.damageResistances[key] = row.damage_resistance / 100
    result.stunResistances[key] = row.stun_resistance / 100
    result.anomalyResistances[key] = row.buildup_resistance / 100
  }
  return result
}

describe('40012 · 3.5.1 热更 21079778', () => {
  it('raw 恰好21条差异，全部属于31736/31737；31734逐字段不变', () => {
    expect(packet.previous.design_revision).toBe(21067791)
    expect(packet.current.design_revision).toBe(21079778)
    const diff = changes(packet.enemyVariants.previous, packet.enemyVariants.current)
    expect(diff).toHaveLength(21)
    expect([...new Set(diff.map(path => path.split('/')[1]))].sort()).toEqual(['31736', '31737'])
    expect(packet.enemyVariants.previous['31734']).toEqual(packet.enemyVariants.current['31734'])
  })

  it('690491/690481现有两期都使用31734，生产抗性继续等于未变variant', () => {
    const boss = presets.bosses.find((row: any) => String(row.id) === '40012')
    const expected = resistanceTables(packet.enemyVariants.current['31734'])
    for (const phaseId of ['690491', '690481']) {
      const source = variantAt(phaseId)
      expect(source.variantId, phaseId).toBe('31734')
      expect(Object.values(source.weakness)).toEqual(['火属性'])
      const phase = boss.phases.find((row: any) => row.phaseId === phaseId)
      expect(phase.damageResistances, phaseId).toEqual(expected.damageResistances)
      expect(phase.stunResistances, phaseId).toEqual(expected.stunResistances)
      expect(phase.anomalyResistances, phaseId).toEqual(expected.anomalyResistances)
      expect(phase.weakness, phaseId).toEqual(['火'])
      expect(phase.resistance, phaseId).toEqual(['冰'])
    }
  })

  it('30060/40020没有生产预设，本轮不凭新文本或新增variant虚构旧期映射', () => {
    expect(presets.bosses.some((row: any) => String(row.id) === '30060')).toBe(false)
    expect(presets.bosses.some((row: any) => String(row.id) === '40020')).toBe(false)
  })
})
