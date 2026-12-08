/**
 * Throwaway 难度曲线近似矩阵；生产文件零改动。
 * 默认 skip；CURVE_APPROX=1 跑反例单测，另设 CURVE_APPROX_MODE=exact|R|B 才跑内部矩阵。
 * R=附加参考：只粗化内部吸收网格；B=R + joint-levers + 3×3 弹刀/闪反组合。
 * 真A/B的最终难度点粗选在离线汇总器中完成；真A只后处理精确结果，实测成本恒1x。
 */
import { describe, expect, it, vi } from 'vitest'
import { writeFileSync } from 'node:fs'
import { setupHarness } from '@/test/harness'
import { teamPresets } from '@/data/teamPresets'
import { TRAINING_DUMMY_BOSS } from '@/data/trainingDummy'
import { computeDifficultyCurves, type DifficultyCurveRow } from '@/composables/difficultyCurve'
import { createAnalysisScenario } from '@/composables/analysisScenario'
import { getCalcOutputMemoStats } from '@/composables/resourceCalc/calcOutputMemo'
import { effectiveBattleTime } from '@/core/effectiveTime'
import { bossAttackPerSlotBudget, nonStunSeconds } from '@/core/bossAttackBudget'
import type { TimeWeightAllocationContext } from '@/composables/timeWeightAllocation'

const perf = vi.hoisted(() => ({ runCalcRound: 0, apply: 0 }))
vi.mock('@/composables/resourceCalc/convergence', async importOriginal => {
  const actual = await importOriginal<typeof import('@/composables/resourceCalc/convergence')>()
  return {
    ...actual,
    createRunCalcRound: (deps: Parameters<typeof actual.createRunCalcRound>[0]) => {
      const run = actual.createRunCalcRound(deps)
      return (...args: Parameters<typeof run>) => {
        perf.runCalcRound++
        return run(...args)
      }
    },
  }
})

type TimeWeightModule = typeof import('@/composables/timeWeightAllocation')
type CurvePoint = DifficultyCurveRow['ladder']['points'][number]
type ApproxPoint = {
  x: number
  dmg: number
  point: string
  origin: 'exact' | 'interpolated'
  knobs: { interactions: string; absorb: number }
  counts: Record<string, number>
  overflow: number
  interactionsFilled: number
  interactionsPlayed: number
  costDetail: string
  completeWindows: number
}

function interactionSignature(p: ApproxPoint): string {
  return p.interactionsFilled + '/' + p.interactionsPlayed + '/' + p.costDetail
}

/** 只用游戏语义触发回探；没有固定伤害差阈值。 */
function semanticTriggers(points: ApproxPoint[]): string[] {
  const out = new Set<string>()
  let best: ApproxPoint | null = null
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    const prev = points[i - 1]
    if (prev) {
      if ((prev.counts['大招'] ?? 0) !== (p.counts['大招'] ?? 0)) out.add('ultimate-count')
      if ((prev.counts['失衡'] ?? 0) === 0 !== ((p.counts['失衡'] ?? 0) === 0)) out.add('first-stun')
      if ((prev.counts['异常触发'] ?? 0) === 0 !== ((p.counts['异常触发'] ?? 0) === 0)) out.add('first-anomaly')
    }
    if (!best || p.dmg > best.dmg) {
      if (best && p.knobs.absorb !== best.knobs.absorb) out.add('best-absorb')
      if (best && interactionSignature(p) !== interactionSignature(best)) out.add('best-interactions')
      best = p
    }
  }
  return [...out]
}

function coarseInteractionApply(ctx: TimeWeightAllocationContext, actual: TimeWeightModule) {
  const joint = actual.applyTimeWeightAllocation(ctx, 'joint-levers')
  const config = ctx.configStore
  const fields = ['parryCount', 'dodgeCounterCount'] as const
  const capture = () => config.team.map(row => fields.map(field => Number(row[field] ?? 0)))
  const restore = (values: number[][]) => values.forEach((row, slot) => row.forEach((value, i) => {
    config.setActionCount(slot, fields[i]!, value)
  }))
  const truncation = () => ctx.calc.resourceResult.value?.convergence.timeTruncatedSeconds ?? 0
  let bestDamage = ctx.calc.teamTotalDamage.value
  let bestTruncation = truncation()
  let best = capture()
  const rr = ctx.calc.resourceResult.value
  const budget = bossAttackPerSlotBudget(nonStunSeconds(
    effectiveBattleTime(config.enemy),
    (rr?.plannedStunCount ?? 0) * ctx.calc.windowDuration.value,
  ))
  for (const parryScale of [0, 0.5, 1]) for (const dodgeScale of [0, 0.5, 1]) {
    config.team.forEach((row, slot) => {
      if (!row.agentId) return
      config.setActionCount(slot, 'parryCount', Math.round(budget * parryScale))
      config.setActionCount(slot, 'dodgeCounterCount', Math.round(budget * dodgeScale))
    })
    const damage = ctx.calc.teamTotalDamage.value
    const currentTruncation = truncation()
    if (currentTruncation <= bestTruncation + 1e-6 && damage > bestDamage) {
      bestDamage = damage
      bestTruncation = currentTruncation
      best = capture()
    }
  }
  restore(best)
  const counts = best.flat().reduce((sum, value) => sum + value, 0)
  return {
    ...joint,
    damage: ctx.calc.teamTotalDamage.value,
    weights: [0, 1, 2].map(slot => Number(config.team[slot]?.basicAttackTimeWeight ?? 0)),
    overflowSeconds: truncation(),
    counts,
    converged: false,
    evaluations: (joint.evaluations ?? 0) + 9,
    note: 'B throwaway近似：joint-levers + 3×3弹刀/闪反组合；非精确驻点',
  }
}

vi.mock('@/composables/timeWeightAllocation', async importOriginal => {
  const actual = await importOriginal<TimeWeightModule>()
  return {
    ...actual,
    applyTimeWeightAllocation: (ctx: TimeWeightAllocationContext, strategyId?: string) => {
      perf.apply++
      if (process.env.CURVE_APPROX_MODE === 'B' && strategyId === actual.INTERACTION_OPTIMUM_STRATEGY_ID) {
        return coarseInteractionApply(ctx, actual)
      }
      return actual.applyTimeWeightAllocation(ctx, strategyId)
    },
  }
})

function pointOf(p: CurvePoint): ApproxPoint {
  return {
    x: p.x,
    dmg: p.dmg,
    point: p.point,
    origin: 'exact',
    knobs: { interactions: p.knobs.interactions, absorb: p.knobs.absorb },
    counts: { ...p.counts },
    overflow: p.overflow ?? 0,
    interactionsFilled: p.interactionsFilled ?? 0,
    interactionsPlayed: p.interactionsPlayed ?? 0,
    costDetail: p.costDetail ?? '',
    completeWindows: p.stunProgress?.completeWindows ?? 0,
  }
}

function fixturePoint(patch: Partial<ApproxPoint>): ApproxPoint {
  return {
    x: 0, dmg: 1, point: 'baseline', origin: 'exact',
    knobs: { interactions: 'zero', absorb: 0 }, counts: {}, overflow: 0,
    interactionsFilled: 0, interactionsPlayed: 0, costDetail: '无有效交互', completeWindows: 0,
    ...patch,
  }
}

const enabled = process.env.CURVE_APPROX === '1'
const mode = process.env.CURVE_APPROX_MODE || ''
const selfIt = enabled && !mode ? it : it.skip
const matrixIt = enabled && mode ? it : it.skip

describe('曲线近似原型已知反例', () => {
  selfIt('溢出反向与弹刀7→8都证伪单调二分', () => {
    const overflow = [34.25, 86.39, 36.35, 22.52, 19.80]
    expect(overflow[1]).toBeGreaterThan(overflow[0]!)
    expect(overflow[2]).toBeLessThan(overflow[1]!)
    const coarseOnly = [overflow[0], overflow[2], overflow[4]]
    expect(Math.max(...coarseOnly)).toBeLessThan(overflow[1]!)
    const parry7 = fixturePoint({ dmg: 75.17, completeWindows: 6, costDetail: '弹刀7次' })
    const parry8 = fixturePoint({ dmg: 86.23, completeWindows: 5, costDetail: '弹刀8次', interactionsFilled: 1, interactionsPlayed: 1 })
    expect(parry8.dmg - parry7.dmg).toBeCloseTo(11.06, 2)
    expect(parry8.completeWindows).toBe(parry7.completeWindows - 1)
    expect(semanticTriggers([parry7, parry8])).toContain('best-interactions')
  })

  selfIt('回探只由大招/首次失衡异常/最佳合轴与交互变化触发', () => {
    const points = [
      fixturePoint({ counts: { 大招: 1, 失衡: 0, 异常触发: 0 } }),
      fixturePoint({ x: 1, counts: { 大招: 2, 失衡: 1, 异常触发: 1 } }),
      fixturePoint({ x: 2, dmg: 2, knobs: { interactions: 'optimum', absorb: 0.2 }, costDetail: '弹刀2次', interactionsFilled: 2, interactionsPlayed: 2 }),
    ]
    expect(semanticTriggers(points).sort()).toEqual([
      'best-absorb', 'best-interactions', 'first-anomaly', 'first-stun', 'ultimate-count',
    ])
  })
})

describe('曲线近似矩阵逐队落盘', () => {
  matrixIt('精确/内部吸收参考R/B分进程计算', async () => {
    const caseId = process.env.CURVE_APPROX_CASE || 'case'
    const ids = (process.env.CURVE_APPROX_TEAMS || '').split(',').filter(Boolean)
    if (!ids.length) throw new Error('CURVE_APPROX_TEAMS required')
    const { catalog, config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const output: unknown[] = []
    for (const id of ids) {
      const preset = teamPresets.find(p => p.id === id)
      if (!preset) throw new Error('unknown preset ' + id)
      const scenario = createAnalysisScenario(config, catalog)
      const roundsBefore = perf.runCalcRound
      const applyBefore = perf.apply
      const memoBefore = getCalcOutputMemoStats()
      const started = performance.now()
      try {
        const run = (steps?: number) => computeDifficultyCurves(scenario, {
          presets: [preset], boss: TRAINING_DUMMY_BOSS, phase: TRAINING_DUMMY_BOSS.phases[0]!,
          difficultyWeights: { timePressure: 1, interaction: {} }, collectScenes: true, collectNoAxis: true,
          ...(steps === undefined ? {} : { axisScanSteps: steps }),
        })[0]!
        let selected = run(mode === 'exact' ? undefined : 4)
        const runs = [{ steps: mode === 'exact' ? 20 : 4, points: selected.ladder.points.length }]
        let triggers: string[] = []
        if (mode !== 'exact' && selected.ladder.points.length >= 3) {
          triggers = semanticTriggers(selected.ladder.points.map(pointOf))
          if (triggers.length) {
            selected = run(8)
            runs.push({ steps: 8, points: selected.ladder.points.length })
          }
        }
        const memoAfter = getCalcOutputMemoStats()
        output.push({
          caseId, scenario: ids.length > 1 ? 'pair' : 'single', presetId: id, mode,
          elapsedMs: performance.now() - started,
          runCalcRound: perf.runCalcRound - roundsBefore,
          applyTimeWeightAllocation: perf.apply - applyBefore,
          candidateEvaluations: memoAfter.misses - memoBefore.misses,
          candidateCacheHits: memoAfter.hits - memoBefore.hits,
          selectedSteps: runs.at(-1)!.steps, runs, triggeredRefinement: triggers.length > 0, triggers,
          evaluatedPointCount: runs.reduce((sum, r) => sum + r.points, 0),
          points: selected.ladder.points.map(pointOf),
        })
        const path = process.env.CURVE_APPROX_OUTPUT || ('docs-local/curve-approx-' + mode + '-' + caseId + '.json')
        writeFileSync(path, JSON.stringify(output, null, 2))
        console.log('[curve-approx] ' + JSON.stringify(output.at(-1)))
      } finally { scenario.dispose() }
    }
    expect(output).toHaveLength(ids.length)
  }, 1_200_000)
})
