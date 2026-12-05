import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * 用户原始症状回归：1691 休琪闪能 gain/cost 与技能表展示残留。
 * 直接读取生产 catalog 和已冻结的 3.5.1 原文，不用手造一条「看起来正确」的夹具。
 */
const catalog = JSON.parse(readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'))
const raw = JSON.parse(readFileSync(new URL('../../../data/raw/gachabase/1691.json', import.meta.url), 'utf8'))
const agent = catalog.agents.find((row: any) => String(row.id) === '1691')
const skills = catalog.agentSkills.find((row: any) => String(row.agentId ?? row.id) === '1691')
const moves = skills.categories.flatMap((category: any) => category.moves)
const moveById: Map<string, any> = new Map(moves.map((move: any) => [String(move.id), move]))

describe('1691 base 3.5.1 闪能与展示回归', () => {
  it('base adrenaline_base 的每个非零行都落为同招 flash_energy_recovery', () => {
    const expected = raw.skill_data.filter((row: any) => Number(row.adrenaline_base) > 0)
    expect(expected).toHaveLength(12)
    const actual = expected.map((row: any) => {
      const move = moveById.get(String(row.id))
      const gain = move?.rows.find((entry: any) => entry.id === 'flash_energy_recovery')
      return { moveId: String(row.id), expected: Number(row.adrenaline_base) / 10000, actual: gain?.values?.[0] }
    })
    expect(actual.filter((row: any) => row.actual !== row.expected)).toEqual([])
  })

  it('命破面板有闪能槽与秒回字段', () => {
    expect(agent.level60.flashEnergyMax).toBe(120)
    expect(agent.level60).toHaveProperty('flashEnergyRegen')
  })

  it('1691012/1691013 地空强特都保留原文60点闪能消耗', () => {
    expect(moveById.get('1691012')?.energyCost?.['Flash Energy Cost']).toBe('60')
    expect(moveById.get('1691013')?.energyCost?.['Flash Energy Cost']).toBe('60')
  })

  it('导入后的展示名/行标签不携带 Test1 或1691012占位', () => {
    const move: any = moveById.get('1691012')
    expect(move.name.zhCN).toBe('强化特殊技：地面')
    expect(move.name.zhCN).not.toContain('(Test1)')
    expect(move.rows.map((row: any) => row.label?.zhCN ?? row.label?.en ?? row.id).join(' ')).not.toContain('1691012')
    expect(JSON.stringify(move.energyCost ?? {})).not.toContain('(Test1)')
  })
})
