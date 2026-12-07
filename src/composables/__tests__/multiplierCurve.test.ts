import { describe, expect, it } from 'vitest'
import type { LayeredContribution } from '@/composables/attributeLedgerView'
import {
  buildMultiplierCurveModel,
  highlightMultiplierCurve,
  multiplierSourceId,
} from '@/composables/multiplierCurve'

let sequence = 0
function row(patch: Partial<LayeredContribution> = {}): LayeredContribution {
  const base: LayeredContribution = {
    key: 'atkPct',
    stat: 'atk',
    amount: 10,
    mode: 'pct',
    provider: '音擎',
    providerKind: 'wEngine',
    slot: -1,
    content: '音擎',
    slotKey: '音擎:测试武器',
    detail: '测试武器',
    phase: 'outOfCombat',
    originKey: 'wEngine|音擎|-1',
    entryId: `synthetic-${sequence++}`,
  }
  return { ...base, ...patch }
}

function curveFor(model: ReturnType<typeof buildMultiplierCurveModel>, phase: 'outOfCombat' | 'inCombat', statKey = 'atkPct') {
  const curve = model.phases.find(item => item.phase === phase)?.curves.find(item => item.statKey === statKey)
  if (!curve) throw new Error(`missing curve ${phase}/${statKey}`)
  return curve
}

describe('乘区×来源成长曲线（合成贡献行）', () => {
  it('同一来源对象可以进入两条乘区曲线，并共用 sourceId', () => {
    const weapon = row({ key: 'atkPct', stat: 'atk', amount: 12 })
    const sameWeaponCrit = row({ key: 'critDmg', stat: 'critDmg', amount: 8 })
    const model = buildMultiplierCurveModel([weapon, sameWeaponCrit])
    const sourceId = multiplierSourceId(weapon)
    expect(model.sources.map(source => source.id)).toEqual([sourceId])
    expect(model.phases[0]!.curves).toHaveLength(2)
    expect(model.phases[0]!.curves.map(curve => curve.zoneId)).toEqual(['base', 'crit'])
    for (const curve of model.phases[0]!.curves) {
      expect(curve.points).toHaveLength(1)
      expect(curve.points[0]!.sourceId).toBe(sourceId)
    }
  })

  it('同一曲线由两个来源分段，累计值只加同单位属性输入', () => {
    const first = row({ amount: 10 })
    const second = row({
      provider: '驱动盘', providerKind: 'driveDisc', content: '套装 2pc',
      originKey: 'driveDisc|驱动盘|-1', slotKey: '套装2pc:测试', amount: 5,
    })
    const curve = curveFor(buildMultiplierCurveModel([first, second]), 'outOfCombat')
    expect(curve.points.map(point => point.sourceId)).toEqual([multiplierSourceId(first), multiplierSourceId(second)])
    expect(curve.points.map(point => point.cumulative)).toEqual([10, 15])
    expect(curve.total).toBe(15)
    expect(curve.segments).toHaveLength(1)
    expect(curve.segments[0]!.from).toBe(curve.points[0])
    expect(curve.segments[0]!.to).toBe(curve.points[1])
  })

  it('局外与局内永远分成两条曲线，不把二次提升混入局外', () => {
    const outside = row({ amount: 10, phase: 'outOfCombat' })
    const inside = row({ amount: 20, phase: 'inCombat' })
    const model = buildMultiplierCurveModel([outside, inside])
    expect(curveFor(model, 'outOfCombat').total).toBe(10)
    expect(curveFor(model, 'inCombat').total).toBe(20)
    expect(model.phases[0]!.curves[0]!.points[0]!.cumulative).toBe(10)
    expect(model.phases[1]!.curves[0]!.points[0]!.cumulative).toBe(20)
  })

  it('不同属性键与不同单位分开建线，atkPct 不与 atkFlat / hpPct 相加', () => {
    const rows = [
      row({ key: 'atkPct', stat: 'atk', amount: 10, mode: 'pct' }),
      row({ key: 'atkFlat', stat: 'atk', amount: 100, mode: 'flat', slotKey: '主词条:4' }),
      row({ key: 'hpPct', stat: 'hp', amount: 20, mode: 'pct', slotKey: '主词条:5' }),
      row({ key: 'atkPct', stat: 'atk', amount: 7, mode: 'flat', slotKey: '测试:不同单位' }),
    ]
    const model = buildMultiplierCurveModel(rows)
    const curves = model.phases[0]!.curves
    expect(curves).toHaveLength(4)
    expect(curves.find(curve => curve.statKey === 'atkPct' && curve.unit === 'pct')!.total).toBe(10)
    expect(curves.find(curve => curve.statKey === 'atkPct' && curve.unit === 'flat')!.total).toBe(7)
    expect(curves.find(curve => curve.statKey === 'atkFlat')!.total).toBe(100)
    expect(curves.find(curve => curve.statKey === 'hpPct')!.total).toBe(20)
  })

  it('来源高亮只增加标志，不删除任何点或段', () => {
    const first = row({ amount: 10 })
    const second = row({
      provider: '队友', providerKind: 'teammate', content: '队友 buff',
      originKey: 'teammate|队友|1', slotKey: '队友:具体buff', amount: 5,
    })
    const curve = curveFor(buildMultiplierCurveModel([first, second]), 'outOfCombat')
    const highlighted = highlightMultiplierCurve(curve, multiplierSourceId(second))
    expect(highlighted.points.map(point => point.sourceId)).toEqual(curve.points.map(point => point.sourceId))
    expect(highlighted.points.map(point => point.highlighted)).toEqual([false, true])
    expect(highlighted.segments).toHaveLength(curve.segments.length)
    expect(highlighted.segments[0]!.highlighted).toBe(true)
    expect(curve.points.every(point => !('highlighted' in point))).toBe(true)
  })

  it('首段从第一个真实来源开始，没有额外原点或 0→1 连接线', () => {
    const zero = row({ amount: 0, provider: '空来源', originKey: 'other|空来源|-1' })
    const first = row({ amount: 10 })
    const second = row({
      provider: '套装', providerKind: 'driveDisc', content: '套装 4pc',
      originKey: 'driveDisc|套装|-1', amount: 5,
    })
    const curve = curveFor(buildMultiplierCurveModel([zero, first, second]), 'outOfCombat')
    expect(curve.points).toHaveLength(2)
    expect(curve.points[0]!.sourceId).toBe(multiplierSourceId(first))
    expect(curve.points[0]!.cumulative).toBe(10)
    expect(curve.points.some(point => point.cumulative === 0)).toBe(false)
    expect(curve.segments).toHaveLength(curve.points.length - 1)
    expect(curve.segments[0]!.from.cumulative).toBe(10)
    expect(curve.segments[0]!.to.cumulative).toBe(15)
    expect(curve.segments.some(segment => segment.from.cumulative === 0 && segment.to.cumulative === 1)).toBe(false)
  })

  it('来源顺序沿用贡献账首次出现顺序，并保留具体 buff 追溯信息', () => {
    const first = row({ provider: '套装', providerKind: 'driveDisc', content: '套装 4pc', originKey: 'driveDisc|套装|-1' })
    const second = row({ provider: '音擎', providerKind: 'wEngine', content: '音擎', originKey: 'wEngine|音擎|-1', slotKey: '音擎:具体buff' })
    const model = buildMultiplierCurveModel([first, second])
    expect(model.sources.map(source => source.provider)).toEqual(['套装', '音擎'])
    expect(model.sources[1]!.details).toContain('音擎:具体buff')
    expect(curveFor(model, 'outOfCombat').points.map(point => point.sourceIndex)).toEqual([0, 1])
  })
})
