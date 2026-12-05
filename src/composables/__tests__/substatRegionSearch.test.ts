import { performance } from 'node:perf_hooks'
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { computeSubstatAllocationForSlot } from '@/composables/substatOptimizer'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { panelAt } from '@/core/panel'
import { searchIntegerRegions } from '@/core/discreteRegionSearch'
import { CRIT_RATE_STEP } from '@/data/critMultiplier'
import {
  fitsTopTwoCap, getTemplate, normalizeSubstatAllocation, resolveSubstatBudget,
} from '@/core/substatOptimizer'
import type { ConfigModel } from '@/stores/config'

type Harness = Awaited<ReturnType<typeof setupHarness>>
type Alloc = Record<string, number>
type Reader = { readDamage: () => number, readPanelCrit: () => number }

const sum = (a: Alloc) => Object.values(a).reduce((x, y) => x + y, 0)
const keyOf = (a: Alloc, stats: readonly string[]) => stats.map(s => a[s] ?? 0).join(',')

function realReader(h: Harness, slot: number, stats: readonly string[]) {
  const calc = useResourceCalc()
  const seen = new Set<string>()
  let calls = 0
  const reader: Reader = {
    readDamage: () => {
      calls++
      seen.add(keyOf(h.config.team[slot]!.driveDisc.subStatAllocation, stats))
      return calc.teamTotalDamage.value ?? 0
    },
    readPanelCrit: () => panelAt(calc.panels.value, slot)?.critRate ?? 0,
  }
  return { reader, calls: () => calls, unique: () => seen.size }
}

function damageOf(h: Harness, slot: number, alloc: Alloc): number {
  const disc = h.config.team[slot]!.driveDisc
  const original = disc.subStatAllocation
  try {
    disc.subStatAllocation = { ...alloc }
    return useResourceCalc().teamTotalDamage.value ?? 0
  } finally {
    disc.subStatAllocation = original
  }
}

/** 改前生产算法的独立参照：只存在于此测试，不成为第二套生产路径。 */
function legacyRefine(
  slot: number,
  configStore: ConfigModel,
  seed: Alloc,
  stats: readonly string[],
  statCap: number,
  critCap: number,
  opts: Reader & { maxEvals?: number },
): Alloc {
  const disc = configStore.team[slot]!.driveDisc
  const original = disc.subStatAllocation
  const maxEvals = opts.maxEvals ?? 80
  let evals = 0
  const evalAlloc = (a: Alloc): number => {
    evals++
    disc.subStatAllocation = { ...a }
    return opts.readDamage()
  }
  const critWithinCap = () => opts.readPanelCrit() <= critCap + CRIT_RATE_STEP + 1e-6
  let best = { ...seed }
  for (const s of stats) best[s] = best[s] ?? 0
  try {
    let bestDmg = evalAlloc(best)
    for (const k of [4, 2, 1]) {
      let improved = true
      while (improved && evals < maxEvals) {
        improved = false
        for (const from of stats) {
          if ((best[from] ?? 0) < k) continue
          for (const to of stats) {
            if (to === from || (best[to] ?? 0) + k > statCap) continue
            if (evals >= maxEvals) break
            const cand = { ...best, [from]: best[from]! - k, [to]: (best[to] ?? 0) + k }
            if (!fitsTopTwoCap(cand)) continue
            const d = evalAlloc(cand)
            if (!critWithinCap()) continue
            if (d > bestDmg * (1 + 1e-9)) {
              best = cand
              bestDmg = d
              improved = true
              break
            }
          }
          if (improved) break
        }
      }
    }
  } finally {
    disc.subStatAllocation = original
  }
  return normalizeSubstatAllocation(best)
}

function shapeOf(h: Harness, slot: number) {
  const char = h.config.team[slot]!
  const agent = h.catalog.getAgent(char.agentId!)!
  const tmpl = getTemplate(agent)
  return {
    stats: tmpl.stats,
    ...resolveSubstatBudget(tmpl, h.config.getMechanicSetting),
    critCap: tmpl.critRateCap ?? 100,
  }
}

function seedOf(h: Harness, slot: number): Alloc {
  return computeSubstatAllocationForSlot(slot, h.config, h.catalog, {
    readDamage: () => useResourceCalc().teamTotalDamage.value ?? 0,
    readPanelCrit: () => panelAt(useResourceCalc().panels.value, slot)?.critRate ?? 0,
    maxEvals: 1,
  })!
}

describe('整数区域搜索适配判据', () => {
  it('合成局部最优：k=4/2/1 旧爬山停在 100，区域搜索越过峰谷找到 1000', () => {
    const objective = (point: readonly number[]): number => {
      const x = point[0]!
      if (x === 20) return 100
      if (x <= 2) return 1000 - Math.abs(x - 1)
      return -Math.abs(x - 20)
    }
    const old = { point: [20, 0], value: objective([20, 0]), evaluations: 1 }
    for (const k of [4, 2, 1]) {
      let improved = true
      while (improved && old.evaluations < 80) {
        improved = false
        for (const from of [0, 1]) for (const to of [0, 1]) {
          if (from === to || old.point[from]! < k || old.evaluations >= 80) continue
          const candidate = [...old.point]
          candidate[from]!--
          candidate[to]!++
          old.evaluations++
          const value = objective(candidate)
          if (value > old.value * (1 + 1e-9)) {
            old.point = candidate
            old.value = value
            improved = true
            break
          }
        }
      }
    }
    expect(old.point).toEqual([20, 0])
    expect(old.value).toBe(100)

    const seen = new Set<string>()
    const result = searchIntegerRegions({
      lower: [0, 0], upper: [20, 20], total: 20, seed: old.point,
      evaluate: point => {
        expect(point).toHaveLength(2)
        expect(point[0]! + point[1]!).toBe(20)
        expect(point.every(n => Number.isInteger(n) && n >= 0 && n <= 20)).toBe(true)
        const key = point.join(',')
        expect(seen.has(key)).toBe(false)
        seen.add(key)
        return objective(point)
      },
      maxEvaluations: 60,
    })
    expect(result.bestPoint).toEqual([1, 19])
    expect(result.bestValue).toBe(1000)
    expect(result.evaluations).toBe(seen.size)
    expect(result.cacheHits).toBeGreaterThan(0)
  })

  it('真实队伍新旧对拍表：伤害不退、总步数/TOP2/单项上限与 80 次硬上限均保持', async () => {
    const teams: { name: string, agents: Parameters<typeof setupHarness>[0] }[] = [
      { name: '1591 solo', agents: [{ agentId: '1591' }, '', ''] },
      { name: '1471 solo', agents: [{ agentId: '1471' }, '', ''] },
      { name: '1161+1311+1211', agents: [{ agentId: '1161' }, { agentId: '1311' }, { agentId: '1211' }] },
    ]
    const rows: Record<string, unknown>[] = []
    for (const team of teams) {
      const h = await setupHarness(team.agents, { recommendedBuild: true })
      const shape = shapeOf(h, 0)
      const seed = seedOf(h, 0)
      const original = h.config.team[0]!.driveDisc.subStatAllocation
      const originalSnapshot = { ...original }
      damageOf(h, 0, seed) // 先热身同一现场，避免首轮 JIT 全落到旧路径。

      const oldReader = realReader(h, 0, shape.stats)
      const oldStart = performance.now()
      const oldAlloc = legacyRefine(0, h.config, seed, shape.stats, shape.statCap, shape.critCap, oldReader.reader)
      const oldMs = performance.now() - oldStart
      const oldDamage = damageOf(h, 0, oldAlloc)
      expect(h.config.team[0]!.driveDisc.subStatAllocation).toBe(original)

      const newReader = realReader(h, 0, shape.stats)
      const newStart = performance.now()
      const newAlloc = computeSubstatAllocationForSlot(0, h.config, h.catalog, newReader.reader)!
      const newMs = performance.now() - newStart
      const newDamage = damageOf(h, 0, newAlloc)
      expect(h.config.team[0]!.driveDisc.subStatAllocation).toBe(original)
      expect(h.config.team[0]!.driveDisc.subStatAllocation).toEqual(originalSnapshot)
      expect(sum(newAlloc)).toBe(sum(seed))
      expect(fitsTopTwoCap(newAlloc)).toBe(true)
      for (const [stat, n] of Object.entries(newAlloc)) {
        expect(shape.stats).toContain(stat)
        expect(n).toBeGreaterThan(0)
        expect(n).toBeLessThanOrEqual(shape.statCap)
      }
      expect(newReader.calls()).toBeLessThanOrEqual(80)
      expect(newReader.unique()).toBeLessThanOrEqual(newReader.calls())
      expect(newDamage * (1 + 1e-9)).toBeGreaterThanOrEqual(oldDamage)
      rows.push({
        team: team.name, seed, oldAlloc, newAlloc, oldDamage, newDamage,
        oldCalls: oldReader.calls(), oldUnique: oldReader.unique(),
        newCalls: newReader.calls(), newUnique: newReader.unique(), oldMs, newMs,
        strictImprovement: newDamage > oldDamage * (1 + 1e-9),
      })
    }
    console.log('REGION_BENCHMARK ' + JSON.stringify(rows))
  }, 180000)

  it('maxEvals=1/5 硬封顶；每个写回点合法，暴击与伤害同现场，异常/空槽恢复', async () => {
    const h = await setupHarness([{ agentId: '1591' }, '', ''], { recommendedBuild: true })
    const shape = shapeOf(h, 0)
    const calc = useResourceCalc()
    const disc = h.config.team[0]!.driveDisc
    for (const maxEvals of [1, 5]) {
      const original = disc.subStatAllocation
      const snapshot = { ...original }
      const total = sum(original)
      let calls = 0
      let lastDamageKey: string | undefined
      const alloc = computeSubstatAllocationForSlot(0, h.config, h.catalog, {
        maxEvals,
        readDamage: () => {
          calls++
          const current = disc.subStatAllocation
          expect(sum(current)).toBe(total)
          expect(fitsTopTwoCap(current)).toBe(true)
          for (const stat of shape.stats) {
            expect(current[stat] ?? 0).toBeGreaterThanOrEqual(0)
            expect(current[stat] ?? 0).toBeLessThanOrEqual(shape.statCap)
          }
          lastDamageKey = keyOf(current, shape.stats)
          return calc.teamTotalDamage.value ?? 0
        },
        readPanelCrit: () => {
          expect(keyOf(disc.subStatAllocation, shape.stats)).toBe(lastDamageKey)
          return panelAt(calc.panels.value, 0)?.critRate ?? 0
        },
      })!
      expect(calls).toBeLessThanOrEqual(maxEvals)
      if (maxEvals === 1) expect(calls).toBe(1)
      expect(disc.subStatAllocation).toBe(original)
      expect(disc.subStatAllocation).toEqual(snapshot)
      expect(sum(alloc)).toBe(total)
      expect(fitsTopTwoCap(alloc)).toBe(true)
      const keep = disc.subStatAllocation
      disc.subStatAllocation = alloc
      const crit = panelAt(calc.panels.value, 0)?.critRate ?? 0
      disc.subStatAllocation = keep
      expect(crit).toBeLessThanOrEqual(shape.critCap + CRIT_RATE_STEP + 1e-6)
    }

    const original = disc.subStatAllocation
    const snapshot = { ...original }
    let calls = 0
    expect(() => computeSubstatAllocationForSlot(0, h.config, h.catalog, {
      readDamage: () => {
        calls++
        if (calls === 2) throw new Error('boom')
        return calc.teamTotalDamage.value ?? 0
      },
      readPanelCrit: () => panelAt(calc.panels.value, 0)?.critRate ?? 0,
    })).toThrow('boom')
    expect(calls).toBe(2)
    expect(disc.subStatAllocation).toBe(original)
    expect(disc.subStatAllocation).toEqual(snapshot)
    expect(computeSubstatAllocationForSlot(1, h.config, h.catalog, {
      readDamage: () => { throw new Error('空槽不得求值') },
      readPanelCrit: () => { throw new Error('空槽不得读面板') },
    })).toBeNull()
  }, 120000)
})
