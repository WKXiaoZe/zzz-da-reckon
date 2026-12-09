import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Agent, AgentSkills } from '@/types/catalog'
import { classifyMove, deriveCoefficientReport } from '@/composables/multiplierCoefficients'

const catalog = JSON.parse(
  readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'),
) as { agents: Agent[]; agentSkills: AgentSkills[] }

describe('招架分类：无 #3 的连续招架后缀', () => {
  it('挽昼 1601203 归 parryChain，并按 130t 失衡 / 100t 秽盾标准式评估', () => {
    const agent = catalog.agents.find((a) => String(a.id) === '1601')!
    const skills = catalog.agentSkills.find((s) => s.agentId === '1601')!
    const category = skills.categories.find((c) => c.moves.some((m) => String(m.id) === '1601203'))!
    const move = category.moves.find((m) => String(m.id) === '1601203')!

    expect(move.name.zhCN).toContain('连续招架')
    expect(move.name.zhCN).not.toContain('#3')
    expect(classifyMove(move, category.id, agent.specialty)).toBe('parryChain')

    const report = deriveCoefficientReport(catalog.agents, catalog.agentSkills)
    const evaluated = report.moves.find((m) => m.moveId === '1601203')!
    expect(evaluated.moveType).toBe('parryChain')

    const daze = evaluated.cells.find((c) => c.rowId === 'daze')!
    const ether = evaluated.cells.find((c) => c.rowId === 'ether_purify')!
    // catalog Lv12 限定S：130t×1.5×1.1=214.5t；秽盾不吃等级/稀有度系数。
    expect(daze.actual).toBeCloseTo(250.4, 6)
    expect(daze.expected).toBeCloseTo(250.107, 6)
    expect(daze.ratio).toBeCloseTo(1.001171, 5)
    expect(ether.actual).toBeCloseTo(116.64, 6)
    expect(ether.expected).toBeCloseTo(116.6, 6)
    expect(ether.ratio).toBeCloseTo(1.000343, 5)
  })
})
