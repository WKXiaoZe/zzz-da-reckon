/**
 * 真实引擎 · 单期三房不重叠组队对拍。
 *
 * 生产 pickPeriodAssignment 带 suffixBest 分支定界；这里的独立 Oracle 只做逐房 DFS +
 * 位掩码不重叠检查，不读取生产的上界、不剪去任何可行分支，并显式枚举空房。
 * 两边共享 createEngineOracle 一次求值得到的真实候选快照，因此总分之外还能逐房核对
 * 队伍、分数、满编房数与成员集合，并把引擎 evaluations / 穷举节点 / 墙钟成本分开计量。
 *
 * 浮点口径：最大绝对差判定容差 1e-9；当前同序求和还应严格等于 0，测试同时钉住实测零差。
 */
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { describe, expect, it } from 'vitest'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import {
  buildPlannerPeriods,
  createEngineOracle,
  freePoolRepresentatives,
  plannerTestServerVersions,
} from '@/composables/pullPlannerEngine'
import {
  pickPeriodAssignment,
  type PeriodAssignment,
  type PlannerPeriod,
  type TeamOracle,
} from '@/composables/pullPlanner'
import { DEADLY_ASSAULT_SCORE_CAP } from '@/data/deadlyAssaultScore'
import { setupHarness } from '@/test/harness'
import type { BossPresetFile } from '@/types/bossPreset'

const ALL_BOSSES = (JSON.parse(readFileSync(
  new URL('../../../public/static/boss-presets.json', import.meta.url),
  'utf8',
)) as BossPresetFile).bosses
const SCORE_TOLERANCE = 1e-9

type Candidate = { team: [string, string, string]; score: number }
const EMPTY: Candidate = { team: ['', '', ''], score: 0 }

interface ExhaustiveAssignment extends PeriodAssignment {
  nodes: number
  leaves: number
  candidateVisits: number
  overlapRejects: number
  emptyBranches: number
}

/** 独立穷举：只以位掩码实施跨房不重叠；没有任何最优性上界或候选截断。 */
function exhaustiveAssignment(
  period: PlannerPeriod,
  candidatePool: readonly string[],
  snapshots: readonly (readonly Candidate[])[],
): ExhaustiveAssignment {
  // 与生产仅对齐降序遍历顺序，使完全同分的多个最优解也有确定的第一解；搜索本身独立。
  const candidates = snapshots.map(rows => [...rows].sort((a, b) => b.score - a.score))
  const memberIndex = new Map(candidatePool.map((id, index) => [id, index]))
  if (candidatePool.length > 30) throw new Error('独立穷举的 32 位掩码最多覆盖 30 人')
  const masks = candidates.map(rows => rows.map(c => c.team.reduce((mask, id) => {
    const index = memberIndex.get(id)
    if (index === undefined) throw new Error(`候选队成员 ${id} 不在候选池`)
    return mask | (1 << index)
  }, 0)))

  let bestScore = -1
  let bestPicks: Candidate[] = []
  let nodes = 0
  let leaves = 0
  let candidateVisits = 0
  let overlapRejects = 0
  let emptyBranches = 0
  const chosen: Candidate[] = []

  const dfs = (room: number, usedMask: number, score: number): void => {
    nodes++
    if (room === candidates.length) {
      leaves++
      if (score > bestScore) {
        bestScore = score
        bestPicks = [...chosen]
      }
      return
    }
    const rows = candidates[room]!
    const rowMasks = masks[room]!
    for (let i = 0; i < rows.length; i++) {
      candidateVisits++
      const candidate = rows[i]!
      const mask = rowMasks[i]!
      if ((usedMask & mask) !== 0) {
        overlapRejects++
        continue
      }
      chosen.push(candidate)
      dfs(room + 1, usedMask | mask, score + candidate.score)
      chosen.pop()
    }
    // 空房是真实选择，不以“必须满编”偷换生产契约。
    emptyBranches++
    chosen.push(EMPTY)
    dfs(room + 1, usedMask, score)
    chosen.pop()
  }
  dfs(0, 0, 0)

  const picks = period.bosses.map((bossRoom, index) => {
    const candidate = bestPicks[index] ?? EMPTY
    return {
      bossRoom,
      team: [...candidate.team] as [string, string, string],
      score: candidate.score,
    }
  })
  return {
    periodId: period.id,
    picks,
    totalScore: picks.reduce((sum, pick) => sum + pick.score, 0),
    nodes,
    leaves,
    candidateVisits,
    overlapRejects,
    emptyBranches,
  }
}

function costIndependentShape(assignment: PeriodAssignment) {
  const occupied = assignment.picks.filter(pick => pick.team[0] !== '')
  return {
    periodId: assignment.periodId,
    roomTeams: assignment.picks.map(pick => [...pick.team]),
    roomScores: assignment.picks.map(pick => pick.score),
    occupiedRooms: occupied.length,
    members: [...new Set(occupied.flatMap(pick => pick.team))].sort(),
  }
}

describe('pullPlannerEngine · 真实单期三房分配独立穷举', () => {
  it('生产分支定界与无最优性剪枝 DFS 同分解同队，并量出真实成本', async () => {
    const wallStarted = performance.now()
    const { catalog } = await setupHarness(['', '', ''])
    const allAgentIds = catalog.displayAgents.map(agent => agent.id)
    // 九名免费代表 = 三房满编的最小人数；不注入限定卡，也不伪造任何队伍分。
    const candidatePool = freePoolRepresentatives(allAgentIds, catalog, 1).slice(0, 9)
    expect(candidatePool).toHaveLength(9)
    expect(new Set(candidatePool).size).toBe(9)

    const period = buildPlannerPeriods(ALL_BOSSES, {
      testServerVersions: plannerTestServerVersions(),
    }).filter(item => item.bosses.length === 3).at(-1)!
    expect(period).toBeDefined()
    expect(period.bosses).toHaveLength(3)

    const summary = await withAnalysisScenario(scenario => {
      const engine = createEngineOracle({ scenario, bosses: ALL_BOSSES, candidatePool })
      const snapshots = new Map<string, Candidate[]>()
      const recordingOracle: TeamOracle = {
        candidates(room, holdings) {
          const rows = engine.oracle.candidates(room, holdings).map(candidate => ({
            team: [...candidate.team] as [string, string, string],
            score: candidate.score,
          }))
          for (const candidate of rows) {
            expect(Number.isFinite(candidate.score)).toBe(true)
            expect(candidate.score).toBeGreaterThanOrEqual(0)
            expect(candidate.score).toBeLessThanOrEqual(DEADLY_ASSAULT_SCORE_CAP)
            expect(new Set(candidate.team).size).toBe(3)
          }
          snapshots.set(room.bossId, rows)
          return rows
        },
      }

      const productionStarted = performance.now()
      const production = pickPeriodAssignment(recordingOracle, period, {})
      const productionMs = performance.now() - productionStarted
      const engineStats = engine.stats()
      expect(engineStats.evaluations).toBeGreaterThan(0)

      const candidateSnapshots = period.bosses.map(room => snapshots.get(room.bossId)!)
      const candidateCounts = period.bosses.map((room, index) => ({
        bossId: room.bossId,
        bossName: room.bossName,
        candidates: candidateSnapshots[index]!.length,
      }))
      for (const count of candidateCounts) expect(count.candidates).toBeGreaterThan(0)

      const exhaustiveStarted = performance.now()
      const independent = exhaustiveAssignment(period, candidatePool, candidateSnapshots)
      const exhaustiveMs = performance.now() - exhaustiveStarted

      const productionShape = costIndependentShape(production)
      const independentShape = costIndependentShape(independent)
      expect(productionShape).toEqual(independentShape)
      // 覆盖边界必须是真三房满编，而不是靠三个空房/部分解得到形式上的相等。
      expect(productionShape.occupiedRooms).toBe(3)
      expect(productionShape.members).toHaveLength(9)
      expect(independent.overlapRejects).toBeGreaterThan(0)
      expect(independent.leaves).toBeGreaterThan(1)
      expect(independent.nodes).toBeGreaterThanOrEqual(independent.leaves)

      const absoluteDiffs = [
        Math.abs(production.totalScore - independent.totalScore),
        ...production.picks.map((pick, index) =>
          Math.abs(pick.score - independent.picks[index]!.score)),
      ]
      const maxAbsoluteDiff = Math.max(...absoluteDiffs)
      expect(maxAbsoluteDiff).toBeLessThanOrEqual(SCORE_TOLERANCE)
      expect(maxAbsoluteDiff).toBe(0)

      return {
        period: { id: period.id, label: period.label, date: period.date },
        candidatePool,
        candidateCounts,
        candidateTotal: candidateCounts.reduce((sum, row) => sum + row.candidates, 0),
        realEvaluations: engineStats.evaluations,
        cache: engineStats,
        independent: {
          nodes: independent.nodes,
          leaves: independent.leaves,
          candidateVisits: independent.candidateVisits,
          overlapRejects: independent.overlapRejects,
          emptyBranches: independent.emptyBranches,
        },
        totalScore: production.totalScore,
        maxAbsoluteDiff,
        tolerance: SCORE_TOLERANCE,
        occupiedRooms: productionShape.occupiedRooms,
        uniqueMembers: productionShape.members.length,
        productionMs,
        exhaustiveMs,
      }
    })

    console.log('ENGINE-ASSIGNMENT-ORACLE ' + JSON.stringify({
      ...summary,
      wallMs: performance.now() - wallStarted,
    }))
  }, 300_000)
})
