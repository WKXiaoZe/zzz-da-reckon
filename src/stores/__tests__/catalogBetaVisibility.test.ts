
/**
 * beta 快照角色必须能在「按目录全量推演」的页面上作为独立角色出现（2026-11-16 用户报障：
 * 「冻结 v3 了，为何打开 beta，倍率系数页不显示老版本角色」）。
 *
 * 根因：MultiplierCoeffPage / TimeChartsPage 读的是 catalogStore.catalog（原始 catalog），
 * 而 beta 是旁挂合并（mergedAgents / mergedAgentSkills）。修法 = 页面改读合并视图，
 * 本判据钉住「合并视图 = catalog + beta」这条数据面。
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockStaticFetch, newPinia } from '@/test/harness'
import { useCatalogStore } from '@/stores/catalog'
import { deriveCoefficientReport, buildDirectDamageTimeline } from '@/composables/multiplierCoefficients'
import type { BetaAgentsFile } from '@/types/catalog'

const catalogData = JSON.parse(readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'))
const betaFile = JSON.parse(readFileSync(new URL('../../../public/static/beta-agents.json', import.meta.url), 'utf8')) as BetaAgentsFile

function stubLocalStorage(): void {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
}

const isBetaId = (id: string) => /v[0-9]+$/.test(id)

beforeEach(() => newPinia())
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('beta 快照角色进「全目录推演」面', () => {
  it('开关开：displayAgents/displayAgentSkills 含快照，演算表把它们当独立角色', async () => {
    stubLocalStorage()
    localStorage.setItem('zzz-beta-agents', '1')
    mockStaticFetch({ betaAgents: betaFile })
    const catalog = useCatalogStore()
    await catalog.load()

    for (const a of betaFile.agents) {
      expect(catalog.displayAgents.some(x => x.id === a.id), a.id + ' 应在合并视图里').toBe(true)
    }
    expect(catalog.displayAgentSkills.length).toBe(catalogData.agentSkills.length + betaFile.agentSkills.length)

    const report = deriveCoefficientReport(catalog.displayAgents, catalog.displayAgentSkills)
    const verticalIds = report.vertical.map(v => v.agentId)
    for (const id of ['1601v1', '1601v2', '1601v3', '1661v3']) {
      expect(verticalIds, id + ' 应有纵向系数行').toContain(id)
    }
    // 反空洞：确实多了招式行（不是只多空壳）
    expect(report.moves.filter(m => isBetaId(m.agentId)).length).toBeGreaterThan(0)
    expect(buildDirectDamageTimeline(catalog.displayAgents, catalog.displayAgentSkills).some(p => isBetaId(p.agentId))).toBe(false)
  })

  it('开关关：合并视图 == 原始 catalog（beta 一个都不出现）', async () => {
    stubLocalStorage()
    mockStaticFetch({ betaAgents: betaFile })
    const catalog = useCatalogStore()
    await catalog.load()
    expect(catalog.betaEnabled).toBe(false)
    expect(catalog.displayAgentSkills.length).toBe(catalogData.agentSkills.length)
    const report = deriveCoefficientReport(catalog.displayAgents, catalog.displayAgentSkills)
    expect(report.vertical.some(v => isBetaId(v.agentId))).toBe(false)
  })
})
