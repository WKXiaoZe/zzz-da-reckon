/** Acceptance of the real oracle/cache boundary; deterministic evaluators isolate cache semantics. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { effectScope, reactive } from 'vue'
import { setupHarness } from '@/test/harness'
import { useCatalogStore } from '@/stores/catalog'
import { useConfigStore } from '@/stores/config'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { pickPeriodAssignment } from '@/composables/pullPlanner'
import { emptyPanel } from '@/core/panel'
import { createEngineOracle, freePoolRepresentatives, PLANNER_CANDIDATE_RANKING_CACHE_LIMIT, usePullPlannerRunner } from '@/composables/pullPlannerEngine'
import { scoreForDamageRatio } from '@/data/deadlyAssaultScore'
import type { BossPresetFile } from '@/types/bossPreset'

const bosses = (JSON.parse(readFileSync(new URL('../../../public/static/boss-presets.json', import.meta.url), 'utf8')) as BossPresetFile).bosses
const boss = bosses.find(b => b.phases.some(p => p.modeType === 'defense'))!
const phase = boss.phases.find(p => p.modeType === 'defense')!
const room = { bossId: boss.id, phaseId: phase.phaseId, bossName: boss.name, hp: 10_000_000 }
const pool = ['1021', '1031', '1131']
async function boot() { return setupHarness(pool.map(agentId => ({ agentId }))) }

function instrument(damage: (lead: string) => number = () => 1_000_000, outerExit = 'stable') {
  const config = useConfigStore()
  return {
    resourceResult: { value: { convergence: { outerExit } } },
    teamTotalDamage: { get value() { return damage(config.team[0]!.agentId) } },
  } as unknown as ReturnType<typeof useResourceCalc>
}
function oracle(calc = instrument(), candidatePool = pool) {
  // r372：oracle 收场景；这里 config = harness 的 UI store（假 calc 读的就是它，与旧路径同一份现场）
  return createEngineOracle({
    scenario: { config: useConfigStore(), calc },
    bosses: [boss],
    candidatePool,
  })
}

describe('planner free-member chain', () => {
  it('representative pruning preserves the explicitly free special members', async () => {
    await boot()
    const catalog = useCatalogStore()
    const representatives = freePoolRepresentatives(catalog.displayAgents.map(a => a.id), catalog, 1)
    expect(representatives).toContain('1551')
    expect(representatives).toContain('1421')
    const counts = new Map<string, number>()
    for (const id of representatives.filter(id => !['1551', '1421'].includes(id))) {
      const specialty = catalog.getAgent(id)!.specialty
      counts.set(specialty, (counts.get(specialty) ?? 0) + 1)
    }
    // 每职业 1 名；总数不足一期 3 房 × 3 人时按职业轮转补第 2 名（arena-D 第 365 轮，PLANNER_MIN_FREE_MEMBERS）
    expect([...counts.values()].every(n => n <= 2)).toBe(true)
    expect(representatives.length).toBeGreaterThanOrEqual(9)
    expect(new Set(representatives).size).toBe(representatives.length)
  })

  it('gifted S is available with zero holdings in the real damage pipeline', async () => {
    await boot()
    const engine = oracle(useResourceCalc(), ['1551', '1021', '1031'])
    const candidates = engine.oracle.candidates(room, {})
    expect(candidates.length).toBeGreaterThan(0)
    expect(candidates.every(c => c.team.includes('1551') && c.score > 0)).toBe(true)
    expect(engine.stats().evaluations).toBeGreaterThan(0)
  })
})

describe('planner oracle cache contracts', () => {
  it('real-engine warm slot scores match independent cold evaluations', async () => {
    await boot()
    const unsaturatedRoom = { ...room, hp: 1_000_000_000 }
    const candidates = oracle(useResourceCalc()).oracle.candidates(unsaturatedRoom, {})
    expect(candidates).toHaveLength(3)
    const readings: Array<{ team: string[]; warm: number; cold: number }> = []
    for (const candidate of candidates) {
      await boot()
      const cold = oracle(useResourceCalc(), [...candidate.team]).oracle.candidates(unsaturatedRoom, {})
        .find(c => c.team.join(',') === candidate.team.join(','))!
      expect(cold).toBeDefined()
      expect(candidate.score).toBeGreaterThan(0)
      expect(candidate.score).toBeLessThan(60000) // capped scores would hide slot-sensitive errors
      expect(candidate.score).toBeCloseTo(cold.score, 6)
      readings.push({ team: candidate.team, warm: candidate.score, cold: cold.score })
    }
    console.log('ORACLE-SLOT-ACCEPTANCE', JSON.stringify(readings))
  })

  it('preserves ordered slots rather than reusing another lead\'s evaluation', async () => {
    await boot()
    const damage = (lead: string) => (pool.indexOf(lead) + 1) * 1_000_000
    const engine = oracle(instrument(damage))
    const candidates = engine.oracle.candidates(room, {})
    expect(candidates).toHaveLength(3)
    for (const c of candidates) expect(c.score).toBe(scoreForDamageRatio(damage(c.team[0]) / room.hp))
    expect(engine.stats().evaluations).toBe(3)
  })

  it('maxIter is always excluded, including reused team-cache entries', async () => {
    await boot()
    const engine = oracle(instrument(() => 1_000_000, 'maxIter'), [...pool, '1091'])
    expect(engine.oracle.candidates(room, {})).toEqual([])
    const next = engine.oracle.candidates(room, { '1091': 1 })
    expect(next).toEqual([]) // existing triples recur in a new holding-set evaluation
  })

  it('room HP participates in both cache levels because it changes the score', async () => {
    await boot()
    const engine = oracle()
    const first = engine.oracle.candidates(room, {})
    const larger = { ...room, hp: room.hp * 2 }
    const second = engine.oracle.candidates(larger, {})
    expect(first[0]!.score).toBe(scoreForDamageRatio(1_000_000 / room.hp))
    expect(second[0]!.score).toBe(scoreForDamageRatio(1_000_000 / larger.hp))
    expect(second[0]!.score).toBeLessThan(first[0]!.score)
  })

  it('ignores holdings outside the candidate pool without growing either cache', async () => {
    await boot()
    const engine = oracle()
    const first = engine.oracle.candidates(room, {})
    const before = engine.stats()
    const again = engine.oracle.candidates(room, { '1091': 3 })
    const after = engine.stats()
    expect(again).toBe(first)
    expect(after.evaluations).toBe(before.evaluations)
    expect(after.cacheSize).toBe(before.cacheSize)
    expect(after.cacheHits).toBe(before.cacheHits + 1)
  })

  it('保留独立可写的面板与槽位哨兵', () => {
    const a = emptyPanel(), b = emptyPanel()
    a.atk = 42
    a.slot = 2
    expect(b.atk).toBe(0)
    expect(b.slot).toBe(-1)
    expect(emptyPanel()).toEqual(b)
  })

  it('按主位复用排名，持有集变化后同分队顺序与冷算的三房分配一致', async () => {
    await boot()
    const config = useConfigStore()
    const ids = [...pool, '1151', '1551', '1421', '1091', '1371', '1171', '1261']
    const first = { '1091': 3, '1371': 2, '1171': 2 }
    const next = { ...first, '1261': 1 }
    const make = () => oracle(instrument(() => 1000000 * (1 + config.team[0]!.cinemaLevel)), ids)
    const warm = make(), cold = make()
    const period = { id: room.phaseId, label: '', date: '', bosses: [room, { ...room, hp: 2*room.hp }, { ...room, hp: 3*room.hp }] }
    pickPeriodAssignment(warm.oracle, period, first)
    const before = warm.stats()
    for (const b of period.bosses) expect(warm.oracle.candidates(b, next)).toEqual(cold.oracle.candidates(b, next))
    const assignment = pickPeriodAssignment(warm.oracle, period, next)
    expect(assignment).toEqual(pickPeriodAssignment(cold.oracle, period, next))
    expect(new Set(assignment.picks.flatMap(p => p.team)).size).toBe(9)
    expect(warm.stats().teamScoreCacheHits).toBeGreaterThan(before.teamScoreCacheHits)
    // 保持同一批队友及顺序，仅免费主位的名义档不同，配装相同。
    const reordered = { ...next, [pool[0]!]: 1 }
    warm.oracle.candidates(room, reordered)
    expect(warm.stats().rankingHits).toBeGreaterThan(0)
    expect(warm.oracle.candidates(room, { ...next, '1091': 1 })).toEqual(cold.oracle.candidates(room, { ...next, '1091': 1 }))
  })

  it('页面在预算变化时复用，嵌套场景或 Boss 数据变化时重新求值', async () => {
    await boot()
    const data = reactive([{ ...boss, phases: [{ ...phase, hp: 1e9 }] }])
    const scope = effectScope()
    try {
      const run = scope.run(() => usePullPlannerRunner(useConfigStore(), () => data))!
      const options = { allAgentIds: pool, boss: data[0]!, startDate: phase.begin.slice(0,10),
        preset: 'established' as const, beamWidth: 1, maxPeriods: 1, onlyAgents: ['n/a'] }
      const first = await run(options)
      expect(first.stats.evaluations).toBeGreaterThan(0)
      const warm = await run({ ...options, initialBank: 1 })
      expect(warm.plan.steps[0]!.assignment).toEqual(first.plan.steps[0]!.assignment)
      expect(warm.stats.evaluations).toBe(0)
      expect(warm.stats.rankingHits).toBeGreaterThan(0)
      useConfigStore().enemy.stunCountLock = 2
      expect((await run(options)).stats.evaluations).toBe(first.stats.evaluations)
      data[0]!.phases[0]!.hp *= 2
      expect((await run(options)).stats.evaluations).toBe(first.stats.evaluations)
    } finally { scope.stop() }
  })

  it('淘汰最久未用的房间后，重新取到逐队相同的排名', async () => {
    await boot()
    const engine = oracle()
    const first = engine.oracle.candidates(room, {})
    for (let i = 1; i <= PLANNER_CANDIDATE_RANKING_CACHE_LIMIT; i++) engine.oracle.candidates({ ...room, hp: room.hp + i }, {})
    expect(engine.stats().candidateRankingEntries).toBe(PLANNER_CANDIDATE_RANKING_CACHE_LIMIT)
    expect(engine.stats().candidateRankingEvictions).toBe(1)
    expect(engine.oracle.candidates(room, {})).not.toBe(first)
    expect(engine.oracle.candidates(room, {})).toEqual(first)
  })

  it('zero score is valid and identical inputs reuse cached results', async () => {
    await boot()
    const engine = oracle(instrument(() => 0))
    const first = engine.oracle.candidates(room, {})
    const before = engine.stats()
    expect(first).toHaveLength(3)
    expect(first.every(c => c.score === 0)).toBe(true)
    expect(engine.oracle.candidates({ ...room }, {})).toBe(first)
    expect(engine.stats().evaluations).toBe(before.evaluations)
  })
})
