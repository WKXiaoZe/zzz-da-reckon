import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error 共享纯 JS helper 尚无 .d.mts；本测试只校验其运行时公开导出。
import { catalogEnergyCost, collectMoveRows } from '../../../scripts/lib/nanoka-move-rows.mjs'
// @ts-expect-error 同上，不在本轮新增生产声明文件。
import { flashLevel60Fields } from '../../../scripts/lib/level60-rules.mjs'

const raw1691 = JSON.parse(readFileSync(new URL('../../../data/raw/nanoka_missing/full/1691.json', import.meta.url), 'utf8'))

describe('nanoka 闪能通用导入 helper', () => {
  it('从原文“闪能消耗”提取通用 Flash Energy Cost，不写角色特判', () => {
    const moves = collectMoveRows(raw1691, '1691')
    expect(moves.get('1691012')?.flashEnergyCost).toBe(60)
    expect(moves.get('1691013')?.flashEnergyCost).toBe(60)
    expect(moves.get('1691009')?.flashEnergyCost).toBeUndefined()
    expect(catalogEnergyCost(moves.get('1691012'))).toEqual({ 'Flash Energy Cost': '60' })
  })

  it('普通能量费用保持原通道，且 Test1 仅作原文前缀清洗', () => {
    const raw = { skill: { special: { description: [{
      name: '(Test1)强化特殊技',
      param: [
        { name: '伤害倍率', param: { 1691012: { damage_percentage: 10000, damage_percentage_growth: 0 } } },
        { name: '能量消耗', desc: '(Test1)40点', param: {} },
      ],
    }] } } }
    const move = collectMoveRows(raw, '1691').get('1691012')
    expect(move?.energyCost).toBe(40)
    expect(move?.flashEnergyCost).toBeUndefined()
    expect(move?.entryName).not.toContain('(Test1)')
    expect(catalogEnergyCost(move)).toEqual({ 'Energy Cost': '40' })
  })

  it('rp_max/rp_recover 只给有原始闪能字段的角色写面板', () => {
    expect(flashLevel60Fields(raw1691)).toEqual({ flashEnergyRegen: 2, flashEnergyMax: 120 })
    const read = (id: string) => JSON.parse(readFileSync(new URL(`../../../data/raw/nanoka_missing/full/${id}.json`, import.meta.url), 'utf8'))
    expect(flashLevel60Fields(read('1371'))).toEqual({ flashEnergyRegen: 2, flashEnergyMax: 120 })
    expect(flashLevel60Fields(read('1441'))).toEqual({ flashEnergyMax: 120 })
    expect(flashLevel60Fields(read('1641'))).toEqual({})
  })

  it('basic 原文段号导入为三招可识别的 #1/#2/#3，非 basic 不猜段号', () => {
    const moves = collectMoveRows(raw1691, '1691')
    const expected = [
      ['1691001', '一段伤害倍率', 1],
      ['1691002', '二段伤害倍率', 2],
      ['1691003', '三段伤害倍率', 3],
    ] as const
    for (const [moveId, paramName, basicSegment] of expected) {
      const move = moves.get(moveId)
      expect(move?.entryName).toBe('普通攻击')
      expect(move?.entryName).not.toContain('(Test1)')
      expect(move?.entryName).not.toContain(moveId)
      expect(move?.paramName).toBe(paramName)
      expect(move?.basicSegment).toBe(basicSegment)
    }
    expect(moves.get('1691012')?.basicSegment).toBeUndefined()
  })

  it('导入费用键与招式名不带 Test1 或 moveId 占位', () => {
    const move = collectMoveRows(raw1691, '1691').get('1691012')
    expect(move?.entryName).toBe('强化特殊技：地面')
    expect(JSON.stringify(catalogEnergyCost(move))).not.toContain('(Test1)')
    expect(JSON.stringify(catalogEnergyCost(move))).not.toContain('1691012')
  })
})
