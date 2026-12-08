import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { e2DemoActions } from '@/data/axisSequenceDemos'
import { findMoveById } from '@/data/moveTableQueries'
import { agentAxisBlockActionTime } from '@/composables/agentMechanicView'
import { useCatalogStore } from '@/stores/catalog'
import {
  AXIS_FACTOR_VARIABLES, axisFactorVariable, computeAxisFactorAnalysis,
  normalizeAxisFactorValuesText, parseAxisFactorValues,
} from '@/composables/axisFactorAnalysis'

describe('轴对比 · 二维因素分析', () => {
  it('变量与采样输入：三槽 0–6 命 + Boss 失衡易伤，值去重排序', () => {
    expect(AXIS_FACTOR_VARIABLES.some(v => v.id === 'axisCinema:0')).toBe(true)
    expect(AXIS_FACTOR_VARIABLES.some(v => v.id === 'axisCinema:2')).toBe(true)
    expect(axisFactorVariable('stunVulnerability').label).toContain('失衡易伤')
    expect(parseAxisFactorValues('6, 0，2, 2', true)).toEqual([0, 2, 6])
    expect(() => parseAxisFactorValues('1, NaN')).toThrow('有限数字')
    expect(() => parseAxisFactorValues(' ')).toThrow('至少')
  })

  it('合法的不同命座采样保持独立，不合并排序语义之外的值', () => {
    expect(parseAxisFactorValues('0, 1, 2', true)).toEqual([0, 1, 2])
    expect(parseAxisFactorValues('0 1 2', true)).toEqual([0, 1, 2])
    expect(parseAxisFactorValues('0，1，2', true)).toEqual([0, 1, 2])
  })

  it('提交文本规范化前导零与科学计数法，合法不同值仍独立', () => {
    expect(normalizeAxisFactorValuesText('012', true)).toBe('12')
    expect(normalizeAxisFactorValuesText('1e1, 02, 0, 1', true)).toBe('0, 1, 2, 10')
    expect(normalizeAxisFactorValuesText('1e1, 0.50')).toBe('0.5, 10')
  })

  it('真实引擎：越界命座不得显示未实际写入的标签', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1601' }, { agentId: '1571' }, { agentId: '1661' }],
      { recommendedBuild: true },
    )
    const axis = { name: 'A', kind: 'fallback' as const, actions: e2DemoActions('inside') }
    await expect(computeAxisFactorAnalysis({
      source: config,
      beforeAxis: axis,
      afterAxis: axis,
      axes: [axis],
      durationOf: () => 1, windowSeconds: 18, windowCount: 1, stunVuln: 1.5,
    }, {
      xId: 'axisCinema:0', xValues: [12], yId: 'stunVulnerability', yValues: [1],
    })).rejects.toThrow('0–6')
  })

  it('真实引擎：0/6 命 × 两档失衡易伤生成 2×2 轴总伤，且不污染现场', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1601' }, { agentId: '1571' }, { agentId: '1661' }],
      { recommendedBuild: true },
    )
    const catalog = useCatalogStore()
    const durationOf = (moveId: string, slot: number, override?: number) => {
      if (override && override > 0) return override
      if (moveId === 'basic') return 1
      const agentId = config.team[slot]?.agentId ?? ''
      const skills = catalog.getAgentSkills(agentId)
      return agentAxisBlockActionTime(agentId, {
        moveId, catalogActionTimeOf: id => findMoveById(skills, id)?.actionTime ?? 0,
      }) ?? findMoveById(skills, moveId)?.actionTime ?? 0
    }
    config.team[0]!.cinemaLevel = 0
    const originalVuln = config.enemy.stunVuln
    const progress: number[] = []
    const result = await computeAxisFactorAnalysis({
      source: config,
      beforeAxis: { name: 'A', kind: 'fallback', actions: e2DemoActions('inside') },
      afterAxis: { name: 'A', kind: 'fallback', actions: e2DemoActions('inside') },
      axes: [{ name: 'A', kind: 'fallback', actions: e2DemoActions('inside') }],
      durationOf, windowSeconds: 18, windowCount: 1, stunVuln: 1.5,
    }, {
      xId: 'axisCinema:0', xValues: [0, 6],
      yId: 'stunVulnerability', yValues: [1, 2],
      onProgress: done => progress.push(done),
    })
    expect(result.levels.map(level => level.x)).toEqual([0, 6])
    expect(result.slices).toHaveLength(2)
    expect(result.evaluations).toBe(4)
    expect(progress).toEqual([0, 1, 2, 3, 4])
    const low = result.slices[0]!.series[0]!.values
    const high = result.slices[1]!.series[0]!.values
    expect(low.every(value => (value ?? 0) > 0)).toBe(true)
    expect(high[0]!).toBeGreaterThan(low[0]!)
    expect(high[1]!).toBeGreaterThan(low[1]!)
    expect(low[1]!).toBeGreaterThanOrEqual(low[0]!)
    expect(config.team[0]!.cinemaLevel).toBe(0)
    expect(config.enemy.stunVuln).toBe(originalVuln)

    const originalDefense = config.enemy.defense
    const frozen = await computeAxisFactorAnalysis({
      source: config,
      beforeAxis: { name: 'A', kind: 'fallback', actions: e2DemoActions('inside') },
      afterAxis: { name: 'A', kind: 'fallback', actions: e2DemoActions('inside') },
      axes: [{ name: 'A', kind: 'fallback', actions: e2DemoActions('inside') }],
      durationOf, windowSeconds: 18, windowCount: 1, stunVuln: 1.5,
    }, {
      xId: 'axisCinema:0', xValues: [0, 6], yId: 'stunVulnerability', yValues: [1, 2],
      onProgress: done => { if (done === 1) config.enemy.defense = 99999 },
    })
    expect(frozen.slices.map(slice => slice.series[0]!.values))
      .toEqual(result.slices.map(slice => slice.series[0]!.values))
    expect(config.enemy.defense, '扫描中的外部修改属于用户新现场，不应被分析器回写覆盖').toBe(99999)
    expect(originalDefense).not.toBe(99999)
  }, 120000)
})
