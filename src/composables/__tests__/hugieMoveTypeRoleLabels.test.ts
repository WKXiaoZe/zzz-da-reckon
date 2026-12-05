import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Agent, AgentSkills, SkillMove } from '@/types/catalog'
import {
  MOVE_TYPE_LABELS,
  standardTableForMove,
} from '@/data/standardMultiplierTable'
import { classifyMove } from '@/composables/multiplierCoefficients'

const catalog = JSON.parse(
  readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'),
) as { agents: Agent[]; agentSkills: AgentSkills[] }

const agentsById = new Map(catalog.agents.map((agent) => [String(agent.id), agent]))
const entries = catalog.agentSkills.flatMap((skills) =>
  skills.categories.flatMap((category) =>
    category.moves.map((move) => ({
      agentId: String(skills.agentId),
      categoryId: String(category.id),
      move,
    })),
  ),
)

function move1691025(): SkillMove {
  const move = entries.find((entry) => String(entry.move.id) === '1691025')?.move
  expect(move).toBeDefined()
  return move!
}

describe('休琪终结一击分类与终结技职业标注', () => {
  it('1691025按原文category归强化特殊技，同时保留60.5喧响回复', () => {
    const move = move1691025()
    expect(move.name.zhCN).toBe('强化特殊技：终结一击')
    expect(move.skillType).toBe('special')
    expect(move.timeType).toBe('normal')
    expect(move.rows.find((row) => row.id === 'decibel_recovery')?.values).toEqual([60.5])
    expect(classifyMove(move, 'special', 'rupture')).toBe('exSpecial')
  })

  it('全库special+normal招式不因名字里的终结一击误进ultimate类', () => {
    const wrong = entries
      .filter(({ move }) => move.skillType === 'special' && move.timeType === 'normal')
      .filter(({ move, agentId, categoryId }) =>
        classifyMove(move, categoryId, agentsById.get(agentId)?.specialty ?? '').startsWith('ultimate'),
      )
      .map(({ move }) => String(move.id))
    expect(wrong).toEqual([])
  })

  it('全库移除decibel_recovery后ultimate族分类逐招不变', () => {
    const withDecibel = entries.filter(({ move }) =>
      move.rows.some((row) => row.id === 'decibel_recovery'),
    )
    expect(withDecibel.length).toBeGreaterThan(0)
    const changed = withDecibel
      .filter(({ move, agentId, categoryId }) => {
        const specialty = agentsById.get(agentId)?.specialty ?? ''
        const original = classifyMove(move, categoryId, specialty)
        const without = classifyMove(
          { ...move, rows: move.rows.filter((row) => row.id !== 'decibel_recovery') },
          categoryId,
          specialty,
        )
        return original.startsWith('ultimate') !== without.startsWith('ultimate')
          || (original.startsWith('ultimate') && original !== without)
      })
      .map(({ move }) => String(move.id))
    expect(changed).toEqual([])
  })

  it('终结技通用标签覆盖强攻支援防护命破锋御，五类均有真实公式样本', () => {
    expect(MOVE_TYPE_LABELS.ultimateAttack).toBe('终结技(强攻/支援/防护/命破/锋御)')
    const specialties = ['attack', 'support', 'defense', 'rupture', 'sharpen']
    const missing = specialties.filter((specialty) =>
      !entries.some(({ move, agentId, categoryId }) =>
        agentsById.get(agentId)?.specialty === specialty
        && classifyMove(move, categoryId, specialty) === 'ultimateAttack'
        && standardTableForMove('ultimateAttack', String(move.id)).damage,
      ),
    )
    expect(missing).toEqual([])
  })
})
