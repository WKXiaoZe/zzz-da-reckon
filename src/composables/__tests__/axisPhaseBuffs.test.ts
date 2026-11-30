import { describe, expect, it } from 'vitest'
import type { DamagePoolRow } from '@/composables/resourceCalc/helpers'
import type { StunAxis } from '@/types/resource'
import type { TeammateBuff } from '@/types/catalog'
import { calcStunMultiplier } from '@/core/anomalyPool/helpers'
import {
  isAxisPhaseBuffEligible, mergeAxisPhaseDamageRows, normalizeAxisPhaseBuffSelections,
} from '@/composables/axisPhaseBuffs'
import { compareAxisSequences } from '@/composables/axisSequenceComparison'
import { setupHarness } from '@/test/harness'
import { e2DemoActions } from '@/data/axisSequenceDemos'
import { findMoveById } from '@/data/moveTableQueries'
import { agentAxisBlockActionTime } from '@/composables/agentMechanicView'
import { useCatalogStore } from '@/stores/catalog'

function row(id: string, damage: number, count = 1): DamagePoolRow {
  return {
    id, slot: 0, agentId: 'a', agentName: 'A', type: '直伤', name: id,
    element: 'fire', source: 'm', count, perDamage: damage / count,
    totalDamage: damage, note: '', moveId: 'm', multiplier: 100,
    stunCoverage: id.endsWith('-in') ? 1 : 0,
  }
}

const axis: StunAxis = {
  name: '三段', kind: 'fallback',
  actions: [
    { slot: 0, moveId: 'm', count: 1, startTime: -2, duration: 2 },
    { slot: 0, moveId: 'm', count: 1, startTime: 0, duration: 2 },
    { slot: 0, moveId: 'm', count: 1, startTime: 12, duration: 2 },
  ],
}
const durationOf = (_moveId: string, _slot: number, override?: number) => override ?? 1

describe('轴对比 · 三时段 Buff', () => {
  it('同一招的轴外行按实际前后时长拆分，各段读取对应完整引擎伤害', () => {
    const inside = [row('0:m-in', 100), row('0:m-out', 80, 2)]
    const merged = mergeAxisPhaseDamageRows({
      before: [row('0:m-in', 120), row('0:m-out', 120, 2)],
      inside,
      after: [row('0:m-in', 160), row('0:m-out', 200, 2)],
    }, axis, 10, durationOf)
    expect(merged.find(r => r.id === '0:m-in')?.totalDamage).toBe(100)
    expect(merged.find(r => r.id === '0:m-out-axis-before')?.totalDamage).toBeCloseTo(60)
    expect(merged.find(r => r.id === '0:m-out-axis-after')?.totalDamage).toBeCloseTo(100)
    expect(merged.reduce((sum, r) => sum + r.totalDamage, 0)).toBeCloseTo(260)
  })

  it('三个时段选择相同时总伤逐分不变，选择归一化会去重', () => {
    const rows = [row('0:m-in', 100), row('0:m-out', 80, 2)]
    const merged = mergeAxisPhaseDamageRows({ before: rows, inside: rows, after: rows }, axis, 10, durationOf)
    expect(merged.reduce((sum, r) => sum + r.totalDamage, 0)).toBeCloseTo(180)
    expect(normalizeAxisPhaseBuffSelections({ before: ['b', 'b'], inside: ['i'] }, ['b', 'i']))
      .toEqual({ before: ['b'], inside: ['i'], after: [] })
  })

  it('普通失衡易伤只管失衡段，Always 易伤在轴外同样生效', () => {
    expect(calcStunMultiplier(1.5, 35, 0, 0, 0)).toBeCloseTo(1)
    expect(calcStunMultiplier(1.5, 0, 35, 0, 0)).toBeCloseTo(1.35)
    expect(calcStunMultiplier(1.5, 35, 0, 0, 1)).toBeCloseTo(1.85)
    expect(calcStunMultiplier(1.5, 35, 35, 0, 1)).toBeCloseTo(2.2)
  })

  it('分段候选排除资源/失衡结构 Buff，接受 Always 易伤', () => {
    const make = (stat: string, withModifier = false) => ({
      singleSourced: false, buffModifiers: withModifier ? [{}] : [],
      effects: [{ stat, type: 'fixed', target: { kind: 'default' }, mode: 'flat', value: 35 }],
    }) as unknown as TeammateBuff
    expect(isAxisPhaseBuffEligible(make('stunDmgMultiplierBonusAlways'))).toBe(true)
    expect(isAxisPhaseBuffEligible(make('energyRegen'))).toBe(false)
    expect(isAxisPhaseBuffEligible(make('stunBuildUpBonus'))).toBe(false)
    expect(isAxisPhaseBuffEligible(make('stunDmgMultiplierBonusAlways', true)), 'modifier 可能改写结构型 Buff').toBe(false)
  })

  it('真实引擎：扳机核心只开轴后时，轴外增伤且轴内逐分不变', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1601' }, { agentId: '1361' }, { agentId: '1571' }],
      { recommendedBuild: true },
    )
    const catalog = useCatalogStore()
    await catalog.loadTeammateBuffs()
    const buff = (catalog.teammateBuffGroups ?? []).find(group => group.id === '1361')?.buffs
      .find(candidate => candidate.effects.some(effect => effect.stat === 'stunDmgMultiplierBonusAlways'))
    expect(buff).toBeDefined()
    const buffId = buff!.id
    config.teammateBuffSelections[buffId] = { enabled: false, coverage: 100 }
    const durationOfReal = (moveId: string, slot: number, override?: number) => {
      if (override && override > 0) return override
      if (moveId === 'basic') return 1
      const agentId = config.team[slot]?.agentId ?? ''
      const skills = catalog.getAgentSkills(agentId)
      return agentAxisBlockActionTime(agentId, {
        moveId, catalogActionTimeOf: id => findMoveById(skills, id)?.actionTime ?? 0,
      }) ?? findMoveById(skills, moveId)?.actionTime ?? 0
    }
    const run = (after: string[]) => compareAxisSequences({
      source: config,
      beforeAxis: { name: 'A', kind: 'fallback', actions: e2DemoActions('inside') },
      afterAxis: { name: 'A', kind: 'fallback', actions: e2DemoActions('inside') },
      axes: [{ name: 'A', kind: 'fallback', actions: e2DemoActions('inside') }],
      durationOf: durationOfReal, windowSeconds: 18, windowCount: 1, stunVuln: 1.5,
      phaseBuffCandidateIds: [buffId],
      phaseBuffs: { before: [], inside: [], after },
    })
    const off = await run([])
    const on = await run([buffId])
    const sum = (rows: DamagePoolRow[], part: string) => rows.filter(r => r.id.includes(part)).reduce((s, r) => s + r.totalDamage, 0)
    expect(sum(on.sides[0]!.damageRows, '-in')).toBeCloseTo(sum(off.sides[0]!.damageRows, '-in'), 7)
    expect(sum(on.sides[0]!.damageRows, '-out')).toBeGreaterThan(sum(off.sides[0]!.damageRows, '-out'))
    expect(on.sides[0]!.totalDamage).toBeGreaterThan(off.sides[0]!.totalDamage)
    expect(config.teammateBuffSelections[buffId]?.enabled).toBe(false)
  }, 120000)
})
