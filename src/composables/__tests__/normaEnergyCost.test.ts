import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Agent, AgentSkills } from '@/types/catalog'
import { deriveCoefficientReport } from '@/composables/multiplierCoefficients'

const catalogData = JSON.parse(
  readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'),
) as { agents: Agent[]; agentSkills: AgentSkills[] }
const report = deriveCoefficientReport(catalogData.agents, catalogData.agentSkills)
const normaCatalogMoves = catalogData.agentSkills.find((s) => s.agentId === '1571')!.categories.flatMap((c) => c.moves)

function catalogMove(moveId: string) {
  const move = normaCatalogMoves.find((m) => m.id === moveId)!
  expect(move, moveId).toBeDefined()
  return move
}

describe('诺姆耗能标注 → 系数报告', () => {
  it('只在初始/延长头行写入耗能，火力实验保持 energyCost=null', () => {
    expect(catalogMove('1571007').energyCost).toEqual({ 'Energy Cost': '40' })
    expect(catalogMove('1571010').energyCost).toEqual({ 'Energy Cost Per Second': '20' })
    for (const moveId of ['1571008', '1571009', '1571011', '1571012', '1571014', '1571015']) {
      expect(catalogMove(moveId).energyCost ?? null, moveId).toBeNull()
    }

    // 火力实验是炮塔自动攻击：没有动作时间与耗能，也不产生比值/秒均单元格。
    for (const moveId of ['1571014', '1571015']) {
      const move = report.moves.find((m) => m.moveId === moveId)!
      expect(move.energy, moveId).toBeNull()
      expect(move.t, moveId).toBeNull()
      expect(move.cells.find((c) => c.rowId === 'daze'), moveId).toBeUndefined()
    }
  })

  it('嗯呢弹幕按初始/延长与破甲/高爆整链评估，不逐段重复计能', () => {
    const rows = report.moves.filter((m) => m.agentId === '1571' && m.flags.some((f) => f.includes('定点整链记录')))
    expect(rows.map((m) => m.moveId)).toEqual([
      '1571_base_armor',
      '1571_base_blast',
      '1571_extended_armor',
      '1571_extended_blast',
    ])

    const cases = [
      { moveId: '1571_base_armor', t: 1.233, energy: 40, actual: 541.2, expected: 540.0285, ratio: 1.002169 },
      { moveId: '1571_base_blast', t: 1.233, energy: 40, actual: 476.1, expected: 540.0285, ratio: 0.881620 },
      { moveId: '1571_extended_armor', t: 1, energy: 20, actual: 353.6, expected: 352.275, ratio: 1.003761 },
      { moveId: '1571_extended_blast', t: 1, energy: 20, actual: 311.1, expected: 352.275, ratio: 0.883117 },
    ] as const
    for (const item of cases) {
      const move = rows.find((m) => m.moveId === item.moveId)!
      expect(move, item.moveId).toBeDefined()
      expect(move.t, item.moveId).toBeCloseTo(item.t, 6)
      expect(move.energy, item.moveId).toEqual({ value: item.energy, kind: 'energy' })
      const daze = move.cells.find((c) => c.rowId === 'daze')!
      expect(daze, item.moveId).toBeDefined()
      expect(daze.actual, item.moveId).toBeCloseTo(item.actual, 6)
      expect(daze.expected, item.moveId).toBeCloseTo(item.expected, 6)
      expect(daze.ratio, item.moveId).toBeCloseTo(item.ratio, 6)
    }

    // 08/09 与 11/12 是互斥弹头；各自只进入对应整链，成员行不得再独立评估。
    for (const moveId of ['1571008', '1571009', '1571011', '1571012']) {
      expect(report.moves.find((m) => m.moveId === moveId), moveId + ' 应被整链记录替代').toBeUndefined()
    }
    expect(report.vertical.find((v) => v.agentId === '1571')?.coefficients.daze?.value).toBeCloseTo(0.7419673736, 10)
  })
})
