/**
 * 全库命座可观察效果审计（candidate）。
 *
 * @zc-candidate engine-cinema-observability-2026-12-04
 *
 * 复用 analyzeCinemaUplift 的实际相邻帧差分，不根据 spec 文案推测生效。
 * attributeFastPath=false：每条都走完整轴，避免静态快路掩盖生产机制未接入。
 * 本文件只保证审计覆盖完整并输出 unimplemented；停止门未闭合前不晋升为生产硬门。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { analyzeCinemaUplift, type CinemaUpliftRow } from '@/composables/cinemaUplift'

const catalogData = JSON.parse(readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'))
const agentIds: string[] = (catalogData.agents ?? []).map((a: { id: number | string }) => String(a.id))
const constellations: Record<string, { cinemas?: { cinema: number; status?: string }[] }> =
  JSON.parse(readFileSync(new URL('../../../public/static/character-constellations.json', import.meta.url), 'utf8')).characters ?? {}

function declaresImplemented(agentId: string, cinema: number): boolean {
  const entry = (constellations[agentId]?.cinemas ?? []).find(c => c.cinema === cinema)
  return String(entry?.status ?? '').startsWith('implemented')
}

interface Offender {
  agentId: string
  to: number
  gainPct: number
  continuousPct: number | null
  initialStunCount: number
  maxMetricDelta: number
  breakdownTier: string
  newRowCount: number
  changedFields: string[]
  ultDelta: number
}

const rowsByAgent = new Map<string, CinemaUpliftRow>()
const initialStunByAgent = new Map<string, number>()

describe('全库命座可观察效果审计（candidate，完整轴）', () => {
  for (const agentId of agentIds) {
    it(agentId + ' C0→C6 实际帧采样', async () => {
      await setupHarness([{ agentId, cinemaLevel: 0 }])
      const calc = useResourceCalc()
      const targetStunCount = calc.stunPoolResult.value?.stunCount ?? 4
      initialStunByAgent.set(agentId, targetStunCount)
      const rows = await withAnalysisScenario(scenario => analyzeCinemaUplift(scenario, {
        targetStunCount,
        slots: [0],
        maxLevel: 6,
        frontier: false,
        freeform: true,
        attributeFastPath: false,
      }))
      expect(rows).toHaveLength(1)
      expect(rows[0].entries.map(e => e.to)).toEqual([1, 2, 3, 4, 5, 6])
      rowsByAgent.set(agentId, rows[0])
    })
  }

  it('汇总 implemented* 命座的实际可观察证据', () => {
    const offenders: Offender[] = []
    const invalid: string[] = []
    const missingAgents = agentIds.filter(id => !rowsByAgent.has(id))
    let entries = 0
    let implemented = 0
    let expectedImplemented = 0
    let specResourceMoved = 0

    for (const agentId of agentIds) {
      for (const c of constellations[agentId]?.cinemas ?? []) {
        if (String(c.status ?? '').startsWith('implemented')) expectedImplemented++
      }
      const row = rowsByAgent.get(agentId)
      if (!row) continue
      entries += row.entries.length
      for (const entry of row.entries) {
        if (entry.evaluationPath !== 'full') invalid.push(agentId + ':C' + entry.to + ':path=' + entry.evaluationPath)
        if (!Number.isFinite(entry.gainPct)) invalid.push(agentId + ':C' + entry.to + ':gainPct')
        if (!declaresImplemented(agentId, entry.to)) continue
        implemented++
        if ((entry.specResourceChanges ?? []).length > 0) specResourceMoved++
        if (entry.warn !== 'unimplemented') continue
        offenders.push({
          agentId,
          to: entry.to,
          gainPct: entry.gainPct,
          continuousPct: entry.continuous?.gainPct ?? null,
          initialStunCount: initialStunByAgent.get(agentId) ?? 0,
          maxMetricDelta: Math.max(0, ...entry.metrics.map(m => Math.abs(m.delta))),
          breakdownTier: entry.breakdown.tier,
          newRowCount: entry.breakdown.newRowCount,
          changedFields: entry.changedFields,
          ultDelta: entry.ultAfter - entry.ultBefore,
        })
      }
    }

    const summary = {
      agents: agentIds.length,
      entries,
      implemented,
      expectedImplemented,
      specResourceMoved,
      missingAgents,
      offenders: offenders.length,
    }
    console.log('CINEMA_OBSERVABILITY_AUDIT ' + JSON.stringify(summary))
    console.log('CINEMA_OBSERVABILITY_OFFENDERS ' + JSON.stringify(offenders))

    expect(missingAgents, '缺角色审计行').toHaveLength(0)
    expect(entries, '每个角色必须有 C1..C6 六条').toBe(agentIds.length * 6)
    expect(implemented, 'implemented* 采样数必须等于状态表声明数').toBe(expectedImplemented)
    expect(invalid, '必须完整轴且数值有限').toHaveLength(0)
  })
})
