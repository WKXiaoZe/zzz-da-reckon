import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Agent, AgentSkills } from '@/types/catalog'
import { deriveCoefficientReport } from '@/composables/multiplierCoefficients'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { setupHarness } from '@/test/harness'

const catalog = JSON.parse(readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8')) as {
  agents: Agent[]
  agentSkills: AgentSkills[]
}

describe('耀嘉音 1311011 动作时间补录后的生产复算', () => {
  it('系数报告使用 0.88s：damage ratio≈0.494071', () => {
    const report = deriveCoefficientReport(catalog.agents, catalog.agentSkills)
    const move = report.moves.find(item => item.moveId === '1311011')
    expect(move).toBeDefined()
    expect(move!.t).toBeCloseTo(0.88, 12)
    const damage = move!.cells.find(cell => cell.rowId === 'damage')
    expect(damage!.ratio).toBeCloseTo(0.494071, 6)
  })

  // 当前实现虽实测 daze ratio=0.5，但固定倍数根因未验证；不把该读数固化为正确口径。
  it.todo('1311011 daze=0.5 固定倍数待查：核对分子/分母是否同招同层（整招 vs 单段）；见 data-gachabase-diff-buckets-2026-12-05.md')

  it('生产资源管线生成闪反执行行，totalTime=0.88×count', async () => {
    await setupHarness([{ agentId: '1311', dodgeCounterCount: 1 }, '', ''])
    const calc = useResourceCalc()
    const yao = calc.resourceResult.value!.characters.find(character => character.agentId === '1311')!
    const row = yao.executions.find(execution => execution.moveId === '1311011')
    expect(row).toBeDefined()
    expect(row!.count).toBeGreaterThan(0)
    expect(row!.actionTime).toBeCloseTo(0.88, 12)
    expect(row!.totalTime).toBeCloseTo(0.88 * row!.count, 12)
  })
})
