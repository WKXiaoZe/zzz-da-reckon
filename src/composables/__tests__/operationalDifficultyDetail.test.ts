import { beforeAll, describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { computeDifficulty } from '@/composables/operationalDifficulty'

const ORIGINAL_TEAM = ['1431', '1481', '1491']

describe('操作难度明细 · 只列本队有效交互', () => {
  beforeAll(async () => { await setupHarness(ORIGINAL_TEAM.map(agentId => ({ agentId }))) })

  it('隐藏 0 次与不适用的角色专属项，不重复权重/修正公式，total 逐位保持', () => {
    const result = computeDifficulty([
      { type: 'dodge', count: 24, weight: 2 },
      { type: 'parry', count: 0, weight: 3 },
      { type: 'tauntCancel', count: 7, weight: 1.2 },
      { type: 'banyueGoldenParry', count: 2, weight: 1.2 },
    ], ORIGINAL_TEAM)

    expect(result.difficulty).toBe(58.8)
    expect(result.detail).toBe('闪避24次')
  })

  it('overflow/align 只增加 total，不把时间压力塞进有效交互 detail', () => {
    const interactions = [{ type: 'dodge', count: 24, weight: 2 }]
    const base = computeDifficulty(interactions, ORIGINAL_TEAM)
    expect(base.difficulty).toBe(48)
    expect(base.detail).toBe('闪避24次')

    for (const pressure of [
      { overflowSeconds: 1.25, alignmentSavedSeconds: 0 },
      { overflowSeconds: 0, alignmentSavedSeconds: 1.25 },
    ]) {
      const result = computeDifficulty(
        interactions,
        ORIGINAL_TEAM,
        pressure.overflowSeconds,
        { timePressure: 2 },
        pressure.alignmentSavedSeconds,
      )
      expect(result.difficulty).toBe(50.5)
      expect(result.detail).toBe(base.detail)
      expect(result.detail).not.toContain('时间压力')
    }

    const noInteractions = computeDifficulty([], ORIGINAL_TEAM, 0, { timePressure: 2 }, 1.25)
    expect(noInteractions.difficulty).toBe(2.5)
    expect(noInteractions.detail).toBe('无有效交互')
  })

  it('本队角色专属正次数仍保留；完全没有有效交互时给出明确空态', () => {
    const applicable = computeDifficulty([
      { type: 'tauntCancel', count: 7, weight: 1.2 },
      { type: 'banyueGoldenParry', count: 2, weight: 1.2 },
      { type: 'dodge', count: 0, weight: 2 },
    ], ['1471', null, null])
    expect(applicable.difficulty).toBe(10.8)
    expect(applicable.detail).toBe('嘲讽取消7次 + 般岳·金身弹刀2次')

    const empty = computeDifficulty([
      { type: 'parry', count: 0, weight: 3 },
      { type: 'tauntCancel', count: 0, weight: 1.2 },
    ], ORIGINAL_TEAM)
    expect(empty.difficulty).toBe(0)
    expect(empty.detail).toBe('无有效交互')
  })
})
