/** History-independence guard, separated from the global idempotency/fast-path sweep. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'

const catalogData = JSON.parse(readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'))
const catalogAgentIds: string[] = (catalogData.agents ?? []).map((agent: { id: number | string }) => String(agent.id))
const wEngineIds: string[] = (catalogData.wEngines ?? []).map((engine: { id: number | string }) => String(engine.id))
const scopedIds: string[] | null = process.env.AGENT_GUARD_AGENT_IDS
  ? JSON.parse(process.env.AGENT_GUARD_AGENT_IDS)
  : null
// 直接 `vitest run` 本文件 = 全 catalog（诚实的慢）；只有 npm 脚本显式给 scope 时才收窄。
// 无 scope 时**绝不跳过**：静默绿比慢更危险（仓库纪律：不许把红改跳过）。
const fullRun = process.env.AGENT_GUARD_FULL === '1' || scopedIds === null
const requestedIds: string[] = fullRun ? catalogAgentIds : scopedIds
const agentIds = [...new Set(requestedIds)].filter(id => catalogAgentIds.includes(id)).sort()

const enc = (value: unknown) => JSON.stringify(value, (_key, item) =>
  typeof item === 'number'
    ? (Number.isNaN(item) ? '#NaN' : !Number.isFinite(item) ? '#' + item : Object.is(item, -0) ? '#-0' : item)
    : item)

type Slot = { agentId: string; cinemaLevel: number; potentialLevel: number; wEngineId: string; wEngineModLevel: number }
type Scenario = { target: Slot[]; history: Slot[] }

function buildScenarios(): Scenario[] {
  let seed = 20260924
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  const slotOf = (agentId: string): Slot => ({
    agentId, cinemaLevel: [0, 2, 6][rnd(3)]!, potentialLevel: 1 + rnd(6),
    wEngineId: wEngineIds[rnd(wEngineIds.length)] ?? '', wEngineModLevel: 1 + rnd(5),
  })
  const n = catalogAgentIds.length
  const teamAt = (k: number) => [0, 1, 2].map(slot => slotOf(catalogAgentIds[(k + slot * Math.max(1, Math.floor(n / 3))) % n]!))
  const randomTeam = () => {
    const picked = new Set<string>()
    while (picked.size < Math.min(3, n)) picked.add(catalogAgentIds[rnd(n)]!)
    return [...picked].map(slotOf)
  }
  const targets = new Set(agentIds)
  const scenarios: Scenario[] = []
  for (let k = 0; k < n; k++) {
    const target = teamAt(k)
    const history = randomTeam()
    if (fullRun || target.some(slot => targets.has(slot.agentId))) scenarios.push({ target, history })
  }
  return scenarios
}

async function applyTeam(config: Awaited<ReturnType<typeof setupHarness>>['config'], team: Slot[]) {
  team.forEach((slot, index) => config.setAgent(index, slot.agentId))
  team.forEach((slot, index) => {
    config.setCinemaLevel(index, slot.cinemaLevel)
    config.setPotentialLevel(index, slot.potentialLevel)
    config.setWEngine(index, slot.wEngineId)
    config.setWEngineModLevel(index, slot.wEngineModLevel)
  })
}

describe('role history-independence guard', () => {
  it('selected roles remain independent of prior team state', async () => {
    const scenarios = buildScenarios()
    const slotCoverage = new Map(agentIds.map(id => [id, new Set<number>()]))
    const drift: string[] = []
    const start = [catalogAgentIds[0]!, catalogAgentIds[1 % catalogAgentIds.length]!, catalogAgentIds[2 % catalogAgentIds.length]!]
      .map(agentId => ({ agentId }))
    const snapshot = (calc: ReturnType<typeof useResourceCalc>, config: Awaited<ReturnType<typeof setupHarness>>['config']) =>
      enc([calc.teamTotalDamage.value, calc.panels.value, calc.resourceResult.value, config.$state])
    const label = (team: Slot[]) => team.map(slot => slot.agentId + 'c' + slot.cinemaLevel).join('-')

    for (const { target, history } of scenarios) {
      target.forEach((slot, index) => slotCoverage.get(slot.agentId)?.add(index))
      const fresh = await setupHarness(start.map(slot => ({ ...slot })))
      const freshCalc = useResourceCalc()
      await applyTeam(fresh.config, target)
      const expected = snapshot(freshCalc, fresh.config)

      const previous = await setupHarness(start.map(slot => ({ ...slot })))
      const previousCalc = useResourceCalc()
      await applyTeam(previous.config, history)
      void previousCalc.teamTotalDamage.value
      void previousCalc.panels.value
      await applyTeam(previous.config, target)
      if (snapshot(previousCalc, previous.config) !== expected) drift.push(label(target) + ' after ' + label(history))
    }

    expect(scenarios.length, 'selected role IDs must produce history scenarios').toBeGreaterThan(0)
    for (const id of agentIds) expect(slotCoverage.has(id), id + ' must be present in the selected scenarios').toBe(true)
    for (const id of agentIds) {
      expect([...slotCoverage.get(id)!].sort(), id + ' must occupy each team slot').toEqual([0, 1, 2])
    }
    expect(drift, 'Results depend on prior team state: ' + drift.join('; ')).toEqual([])
  }, 600_000)
})
