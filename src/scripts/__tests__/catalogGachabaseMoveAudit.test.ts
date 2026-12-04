import { describe, expect, it } from 'vitest'
import { auditGachabaseAgent, hasStrictIssues } from '../../../scripts/lib/gachabase-move-rows.mjs'

const move = (id: string, value?: number) => ({ id, name: { zhCN: id }, actionTime: 0, rows: value === undefined ? [] : [{ id: 'damage', values: [value] }] })
const raw = (id: string, damage: number) => ({ id, damage_multiplier_base: damage, damage_multiplier_step: 0 })

describe('catalog ↔ gachabase 纯对拍', () => {
  const skills = { categories: [{ moves: [move('1', 2), move('2'), move('3'), move('4', 1), move('5', 1)] }] }
  const gachabase = { skill_data: [raw('1', 210), raw('2', 0), raw('3', 10000), raw('4', 10000), raw('6', 100)] }
  const result = auditGachabaseAgent({ agentId: '9999', skills, gachabase })

  it('区分不等、零值缺行、非零缺行、量级与单边招式', () => {
    expect(result.compared).toBe(4)
    expect(result.moveCount).toBe(6)
    expect(result.issues.map(issue => [issue.moveId, issue.type])).toEqual([
      ['1', 'unequal'], ['2', 'expected-zero-missing'], ['3', 'missing-row'],
      ['4', 'magnitude-suspect'], ['5', 'catalog-only-move'], ['6', 'raw-only-move'],
    ])
    expect(hasStrictIssues(result.issues)).toBe(true)
    expect(hasStrictIssues(result.issues.filter(issue => issue.type === 'expected-zero-missing'))).toBe(false)
  })

  it('单边与零值信息项不触发 strict', () => {
    expect(hasStrictIssues(result.issues.filter(issue => ['5', '6', '2'].includes(issue.moveId)))).toBe(false)
  })

  it('普通行半步舍入可豁免，但 actionTime 的 0.001 差仍是严格差异', () => {
    const rep = auditGachabaseAgent({
      agentId: '9999',
      skills: { categories: [{ moves: [{ id: '7', name: { zhCN: '普通攻击' }, actionTime: 0.549, rows: [{ id: 'decibel_recovery', values: [9.543] }] }] }] },
      gachabase: { skill_data: [{ id: '7', individual_decibel_gain_base: 95425, ether_purify: 5500 }] },
    })
    const rounding = rep.issues.find(issue => issue.field === 'decibel_recovery')!
    const action = rep.issues.find(issue => issue.field === 'actionTime')!
    expect(rounding).toMatchObject({ type: 'rounding-representation', expected: 9.5425, actual: 9.543 })
    expect(hasStrictIssues([rounding])).toBe(false)
    expect(action).toMatchObject({ type: 'unequal', expected: 0.55, actual: 0.549 })
    expect(hasStrictIssues([action])).toBe(true)
  })
})
