/**
 * 六维比较纯函数判据（2026-11-18 重做）。
 *
 * 守住：① 倍率取数可追溯；② null 与真实 0 分离；③ 原始单位完整保留，不生成跨指标分数；
 * ④ 同一指标的比较条按所选角色最大原始值缩放；⑤ 产物覆盖度与边界；⑥ 只包含可玩角色。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Agent, AgentSkills } from '@/types/catalog'
import { STANDARD_S_AGENT_IDS } from '@/data/standardMultiplierTable'
import {
  AGENT_PROFILE_DIMENSIONS,
  DIMENSION_LABELS,
  DIMENSION_UNITS,
  GENERATED_DIMENSIONS,
  computeAgentProfiles,
  multiplierRawOf,
  relativeComparisonWidth,
  type AgentProfileFile,
} from '@/composables/agentProfile'
import { deriveCoefficientReport, isCleanVerticalType } from '@/composables/multiplierCoefficients'
import { AGENT_RELEASE_NODE, FREE_GIFT_S_AGENT_IDS, VERSION_NODES } from '@/data/versionTimeline'
import { plannerTestServerVersions } from '@/composables/pullPlannerEngine'

const catalog = JSON.parse(
  readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'),
) as { agents: Agent[]; agentSkills: AgentSkills[]; wEngines: Array<{ ownerAgentId?: string }> }
const report = deriveCoefficientReport(catalog.agents, catalog.agentSkills)

function fileWith(agents: AgentProfileFile['agents']): AgentProfileFile {
  return { generatedAt: '2026-11-12T00:00:00.000Z', note: 'test', agents }
}

describe('倍率读数来自 catalog 干净招式秒均', () => {
  it('已知角色的原始倍率 = Σ伤害倍率 / Σ动作时间', () => {
    const raw = multiplierRawOf(report, '1091')
    expect(raw).not.toBeNull()
    expect(raw!).toBeGreaterThan(0)
    let damage = 0
    let time = 0
    for (const move of report.moves) {
      if (move.agentId !== '1091' || !isCleanVerticalType(move.moveType)) continue
      if (move.t === null || move.t <= 0) continue
      const cell = move.cells.find(candidate => candidate.rowId === 'damage')
      if (!cell || cell.dataGap) continue
      damage += cell.actual
      time += move.t
    }
    expect(time).toBeGreaterThan(0)
    expect(raw!).toBeCloseTo(damage / time, 6)
  })

  it('不存在于 catalog 的角色返回 null，不伪造为 0', () => {
    expect(multiplierRawOf(report, '__nobody__')).toBeNull()
  })
})

describe('原始读数三态与单位', () => {
  it('静态产物缺项保留 null、原单位和待生成原因', () => {
    const row = computeAgentProfiles({
      agents: catalog.agents,
      agentSkills: catalog.agentSkills,
      generated: fileWith({}),
      agentIds: ['1091'],
    })[0]!
    expect(row.dims.attribute.raw).toBeNull()
    expect(row.dims.attribute.unit).toBe('分/100%倍率')
    expect(row.dims.attribute.pending).toBeTruthy()
    expect(row.dims.multiplier.raw).not.toBeNull()
    expect(row.dims.multiplier.unit).toBe('%/s')
  })

  it('测到的 0 与无数据不同；操作难度明确未定义', () => {
    const row = computeAgentProfiles({
      agents: catalog.agents,
      agentSkills: catalog.agentSkills,
      generated: fileWith({ 1091: { environment: 0, attribute: 5000 } }),
      agentIds: ['1091'],
    })[0]!
    expect(row.dims.environment.raw).toBe(0)
    expect(row.dims.environment.pending).toBeUndefined()
    expect(row.dims.ease.raw).toBeNull()
    expect(row.dims.ease.source).toContain('不评分')
    expect(row.dims.ease.pending).toContain('测量口径')
  })

  it('指标契约有六项、单位各自明确，模型不暴露共同分数', () => {
    expect([...AGENT_PROFILE_DIMENSIONS]).toEqual(['multiplier', 'attribute', 'environment', 'gold', 'ease', 'value'])
    expect([...GENERATED_DIMENSIONS]).toEqual(['attribute', 'environment', 'gold', 'value'])
    for (const dimension of AGENT_PROFILE_DIMENSIONS) {
      expect(DIMENSION_LABELS[dimension]).toBeTruthy()
      expect(DIMENSION_UNITS[dimension]).toBeTruthy()
    }
    const row = computeAgentProfiles({
      agents: catalog.agents,
      agentSkills: catalog.agentSkills,
      generated: fileWith({}),
      agentIds: ['1091'],
    })[0]!
    expect(row).not.toHaveProperty('score')
    for (const reading of Object.values(row.dims)) expect(reading).not.toHaveProperty('normalized')
  })
})

describe('同项比较条使用当前所选集原始值', () => {
  it('最大值为 100%，较小值按同一单位线性缩放', () => {
    expect(relativeComparisonWidth(50, 100)).toBe(50)
    expect(relativeComparisonWidth(100, 100)).toBe(100)
    expect(relativeComparisonWidth(25, 50)).toBe(50)
  })

  it('空值、真实零与非法输入不画成非零长度', () => {
    expect(relativeComparisonWidth(null, 10)).toBe(0)
    expect(relativeComparisonWidth(0, 10)).toBe(0)
    expect(relativeComparisonWidth(10, 0)).toBe(0)
    expect(relativeComparisonWidth(Number.NaN, 10)).toBe(0)
    expect(relativeComparisonWidth(10, Number.POSITIVE_INFINITY)).toBe(0)
  })

  it('结果被钳在 0..100，不假设最大值不小于读数', () => {
    expect(relativeComparisonWidth(20, 10)).toBe(100)
    expect(relativeComparisonWidth(-1, 10)).toBe(0)
  })
})

describe('静态产物覆盖与可玩角色范围', () => {
  it('四维静态产物有实际覆盖且 value 保持每卡本地窗口口径', () => {
    const file = JSON.parse(readFileSync(new URL('../../../public/static/agent-profiles.json', import.meta.url), 'utf8')) as AgentProfileFile
    const rows = computeAgentProfiles({ agents: catalog.agents, agentSkills: catalog.agentSkills, generated: file })
    const purchasable = rows.filter(row =>
      row.rarity === 'S'
      && !STANDARD_S_AGENT_IDS.has(row.agentId)
      && !FREE_GIFT_S_AGENT_IDS.has(row.agentId)
      && catalog.wEngines.some(engine => engine.ownerAgentId === row.agentId),
    )
    // 分母从主数据独立派生；新增限定 S + 专武时不再留下 44 → 46 这类陈旧快照常量。
    const expectedPurchasableCount = catalog.agents.filter(agent =>
      !agent.isTeammateOnly
      && agent.rarity === 'S'
      && !STANDARD_S_AGENT_IDS.has(String(agent.id))
      && !FREE_GIFT_S_AGENT_IDS.has(String(agent.id))
      && catalog.wEngines.some(engine => engine.ownerAgentId === String(agent.id)),
    ).length
    const withValue = purchasable.filter(row => row.dims.value.raw !== null)
    expect(purchasable.length, 'value 分母只包含正式限定 S 卡').toBe(expectedPurchasableCount)
    expect(withValue.length, `每卡本地窗口的可测 value 应为 27/${expectedPurchasableCount}`).toBe(27)
    expect(file.note, '产物 note 的覆盖数与当前 catalog 同步').toContain(
      `实测覆盖 ${withValue.length}/${purchasable.length} 张可购卡`,
    )
    for (const row of withValue) {
      expect(Number.isFinite(row.dims.value.raw!), row.agentId + ' 的 value 不是有限数').toBe(true)
      expect(row.dims.value.raw!, row.agentId + ' 的每万菲林价值为负').toBeGreaterThanOrEqual(0)
    }

    const bosses = JSON.parse(readFileSync(new URL('../../../public/static/boss-presets.json', import.meta.url), 'utf8')) as {
      bosses: Array<{ phases: Array<{ modeType?: string; begin?: string; version?: string }> }>
    }
    const testServer = plannerTestServerVersions()
    const defenseDates = bosses.bosses
      .flatMap(boss => boss.phases)
      .filter(phase => phase.modeType === 'defense' && phase.begin && !testServer.has(phase.version ?? ''))
      .map(phase => phase.begin!.slice(0, 10))
      .sort()
    expect(defenseDates.length, '期轴不可为空').toBeGreaterThan(0)
    const firstPeriod = defenseDates[0]!
    const unreachable: string[] = []
    for (const [agentId, nodeId] of Object.entries(AGENT_RELEASE_NODE)) {
      const index = VERSION_NODES.findIndex(node => node.id === nodeId)
      if (index < 0) continue
      const start = VERSION_NODES[index]!.date
      const end = VERSION_NODES[index + 1]?.date ?? null
      const reachable = end === null ? firstPeriod >= start : firstPeriod < end && firstPeriod >= start
      const anyLater = defenseDates.some(date => date >= start && (end === null || date < end))
      if (!reachable && !anyLater) unreachable.push(agentId)
    }
    expect(unreachable.length, '至少存在期轴上无法购买的卡').toBeGreaterThan(0)
    for (const agentId of unreachable) {
      const row = rows.find(candidate => candidate.agentId === agentId)
      if (row) expect(row.dims.value.raw, agentId + ' 窗口无期轴时必须为 null').toBeNull()
    }
  })

  it('不包含队友专用角色', () => {
    const rows = computeAgentProfiles({ agents: catalog.agents, agentSkills: catalog.agentSkills, generated: fileWith({}) })
    const teammateOnly = new Set(catalog.agents.filter(agent => agent.isTeammateOnly).map(agent => String(agent.id)))
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(teammateOnly.has(row.agentId)).toBe(false)
  })
})
