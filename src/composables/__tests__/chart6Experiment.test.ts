/** Opt-in, offline Chart 6 measurements. See docs/archive/PULL_PLANNER_PERFORMANCE_REPORT.md. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useConfigStore } from '@/stores/config'
import { useCatalogStore } from '@/stores/catalog'
import { withAnalysisScenario } from '../analysisScenario'
import { effectScope } from 'vue'
import { usePullPlannerRunner, buildPlannerPeriods, freeMemberPool, holdingStateFor, plannerTestServerVersions, runPullPlanner } from '../pullPlannerEngine'
import { teamStunOk } from '../teamStructure'
import { applyBossRoom } from '../bossRoom'
import { applyTeamToStore } from '../teamTimelineStore'
import { pickPeriodAssignment, type TeamOracle } from '../pullPlanner'
import { scoreForDamageRatio } from '@/data/deadlyAssaultScore'
import type { BossPresetFile } from '@/types/bossPreset'

const mode = process.env.CHART6_EXPERIMENT
const bosses = (JSON.parse(readFileSync(new URL('../../../public/static/boss-presets.json', import.meta.url), 'utf8')) as BossPresetFile).bosses
const periods = buildPlannerPeriods(bosses, { testServerVersions: plannerTestServerVersions() })

it.runIf(mode === 'plan')('three cold two-period plans', async () => {
  await setupHarness(['', '', ''])
  const allAgentIds = useCatalogStore().displayAgents.map(a => a.id)
  for (const index of [0, 18, 40]) {
    const startDate = periods[index]!.date
    const result = await withAnalysisScenario(scenario => runPullPlanner({ scenario, allAgentIds, allBosses: bosses,
      boss: bosses[0]!, preset: 'established', startDate, maxPeriods: 2, initialBank: 25000, beamWidth: 1 }))
    const { stats: _diagnostics, ...trajectory } = result.plan
    console.log('CHART6-PLAN', JSON.stringify({ startDate, ..._diagnostics, ...result.stats, score: trajectory.totalScore,
      sha256: createHash('sha256').update(JSON.stringify(trajectory)).digest('hex') }))
  }
}, 7200000)

it.runIf(mode === 'replan')('page owner reuses exact ranks after a budget edit', async () => {
  await setupHarness(['', '', ''])
  const allAgentIds = useCatalogStore().displayAgents.map(a => a.id)
  const scope = effectScope()
  const run = scope.run(() => usePullPlannerRunner(useConfigStore(), () => bosses))!
  try {
    for (const index of [0, 18, 40]) {
      const options = { allAgentIds, boss: bosses[0]!, preset: 'established' as const,
        startDate: periods[index]!.date, maxPeriods: 2, initialBank: 25000, beamWidth: 1 }
      const first = await run(options)
      const started = performance.now()
      const second = await run({ ...options, initialBank: 25001 })
      const elapsed = performance.now() - started
      const changed = await withAnalysisScenario(scenario => runPullPlanner({ ...options, initialBank: 25001, allBosses: bosses, scenario }))
      expect(second.plan).toEqual(changed.plan)
      console.log('CHART6-REPLAN', JSON.stringify({ startDate: options.startDate, first: first.stats,
        warm: second.stats, wallMs: elapsed, oracleCalls: second.plan.stats.oracleCalls,
        score: second.plan.totalScore, coldScore: changed.plan.totalScore }))
    }
  } finally { scope.stop() }
}, 7200000)

// Fixed 15-member account. Each member is free at tier zero. Full pool has
// three possible leads per triple. Mate order is stable pool order (Chart 6 at equal tier).
const pool = ['1011','1021','1031','1061','1081','1101','1111','1121','1131','1151','1271','1281','1351','1421','1551']
type Team = [string, string, string]

// Spearman is Pearson correlation of midranks. Compare within a room, including ties.
function ranks(scores: number[]): number[] {
  return scores.map(x => 1 + scores.filter(y => y > x).length + (scores.filter(y => y === x).length - 1) / 2)
}

it.runIf(mode === 'rank')('exact versus fixed two-stun ranking across historical rooms', async () => {
  await setupHarness(['', '', ''])
  const catalog = useCatalogStore()
  const samples: Team[] = [['1021','1031','1131'],['1551','1011','1031'],['1281','1421','1151'],
    ['1091','1281','1131'],['1371','1151','1421'],['1061','1101','1151'],['1031','1131','1151'],['1081','1061','1111']]
  for (const [i, period] of periods.slice(0,44).entries()) {
    const room = period.bosses[i % period.bosses.length]!
    const tier = 1 + i % 3
    const run = (locked: boolean) => withAnalysisScenario(s => {
      const boss = bosses.find(b => b.id === room.bossId)!
      applyBossRoom(s.config, boss, boss.phases.find(p => p.phaseId === room.phaseId)!)
      if (locked) s.config.enemy.stunCountLock = 2
      const t0 = performance.now()
      const scores = samples.map(team => {
        applyTeamToStore(s.config, team, holdingStateFor(team, { '1091': tier, '1371': tier }, catalog))
        return s.calc.resourceResult.value?.convergence.outerExit === 'maxIter' ? null : scoreForDamageRatio(s.calc.teamTotalDamage.value / room.hp)
      })
      return { scores, ms: performance.now() - t0 }
    })
    const exact = await run(false), fast = await run(true)
    const pairs = exact.scores.flatMap((a,j) => a === null || fast.scores[j] == null ? [] : [[a, fast.scores[j]!] as const])
    const a = ranks(pairs.map(p => p[0])), b = ranks(pairs.map(p => p[1]))
    const mean = (pairs.length + 1) / 2
    const xy = a.reduce((acc,x,j) => acc + (x-mean)*(b[j]!-mean), 0)
    const norm = (r: number[]) => Math.sqrt(r.reduce((acc,x) => acc + (x-mean)**2, 0))
    let flips = 0, tiesChanged = 0
    for (let k=0;k<a.length;k++) for (let j=k+1;j<a.length;j++) {
      const d = Math.sign(a[k]!-a[j]!), e = Math.sign(b[k]!-b[j]!)
      if (d*e < 0) flips++
      if ((d===0) !== (e===0)) tiesChanged++
    }
    console.log('CHART6-RANK', JSON.stringify({ id:period.id, boss:room.bossId, tier, exact, fast, flips, tiesChanged,
      count:pairs.length, rho: xy/(norm(a)*norm(b)) }))
  }
}, 3600000)

it.runIf(mode === 'ablate' || mode === 'ablate-skew')('paired role ablation on every historical room', async () => {
  await setupHarness(['', '', ''])
  const catalog = useCatalogStore()
  expect(freeMemberPool(pool, catalog)).toEqual(pool)
  const skew = mode === 'ablate-skew'
  const members = skew ? ['1021','1041','1061','1081','1111','1551','1191','1031','1011'] : pool
  const holdings = skew ? Object.fromEntries(members.map(id => [id, 1])) : {}
  // First 44 released periods, by date. Later releases are outside this historical comparison.
  const history = periods.slice(0, 44)
  expect(history).toHaveLength(44)
  const teams: Team[] = []
  for (const lead of members) for (let a = 0; a < members.length; a++) for (let b = a + 1; b < members.length; b++) {
    const team: Team = [lead, members[a]!, members[b]!]
    if (lead !== members[a] && lead !== members[b] && teamStunOk(team, catalog)) teams.push(team)
  }
  const loadouts = teams.map(t => holdingStateFor(t, holdings, catalog))
  const roles = (t: Team) => t.map(id => catalog.getAgent(id)?.specialty ?? 'empty').sort().join(',')
  const remove = teams.map(t => new Set(t.map(id => catalog.getAgent(id)!.specialty)).size === 1)
  const shard = Number(process.env.CHART6_SHARD ?? 0), shards = Number(process.env.CHART6_SHARDS ?? 1)
  for (const [index, period] of history.entries()) {
    if (index % shards !== shard || (skew && index !== 0)) continue
    if (process.env.CHART6_PERIOD && process.env.CHART6_PERIOD !== period.id) continue
    await withAnalysisScenario(s => {
      const tables = new Map<string, Array<{ team: Team; score: number; drop: boolean }>>()
      for (const room of period.bosses) {
        const boss = bosses.find(b => b.id === room.bossId)!
        applyBossRoom(s.config, boss, boss.phases.find(p => p.phaseId === room.phaseId)!)
        const rows = []
        for (const [i, team] of teams.entries()) {
          applyTeamToStore(s.config, team, loadouts[i]!)
          if (s.calc.resourceResult.value?.convergence.outerExit === 'maxIter') continue
          rows.push({ team, score: scoreForDamageRatio(s.calc.teamTotalDamage.value / room.hp), drop: remove[i]! })
        }
        tables.set(room.bossId, rows)
      }
      const match = (filter: boolean) => {
        const oracle: TeamOracle = { candidates: room => tables.get(room.bossId)!.filter(t => !filter || !t.drop) }
        return pickPeriodAssignment(oracle, period, {})
      }
      const full = match(false), cut = match(true)
      console.log('CHART6-ABLATE', JSON.stringify({ id: period.id, calls: teams.length * period.bosses.length,
        saved: remove.filter(Boolean).length * period.bosses.length, full: full.totalScore, cut: cut.totalScore,
        rolesChanged: full.picks.filter((p,i) => roles(p.team) !== roles(cut.picks[i]!.team)).length,
        picks: full.picks.map(p => p.team), filtered: cut.picks.map(p => p.team) }))
    })
  }
}, 86400000)
