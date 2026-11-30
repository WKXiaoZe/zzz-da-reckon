import { describe, expect, it } from 'vitest'
import { remielleMechanic } from '@/mechanics/agents/remielle'
import { emptyAnomalyPool } from '@/test/fixtures'
import { emptyPanel } from '@/core/panel'
import type { AgentSkills } from '@/types/catalog'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'

const panel = () => ({ ...emptyPanel(), atk: 1000, anomalyProficiency: 100, skillLevelBonus: 0 })
const luminizeByMove: Record<string, number> = { '1581015': 320, '1581016': 340, '1581008': 360 }
const skills = {
  id: '1581', agentId: '1581', name: { zhCN: '蕾米埃尔', en: 'Remielle' },
  categories: [{ id: 'c', name: { zhCN: '', en: '' }, levelRange: { min: 1, max: 12, default: 12 },
    moves: Object.keys(luminizeByMove).map(id => ({
      id, name: { zhCN: '', en: '' },
      rows: [{ id: 'luminize_multiplier', label: { zhCN: '', en: '' }, kind: 'luminizeMultiplier', values: [luminizeByMove[id]] }],
    })),
  }],
} as unknown as AgentSkills

function remielleInput() {
  return {
    slot: 0,
    charResult: { executions: ['1581014', '1581015', '1581016', '1581008'].map(moveId => ({ moveId, count: 1 })) },
    windRate: 0,
    anomalyProgress: () => undefined,
    buildVirtualPanel: () => null,
    buildSettlementEntries: () => [],
    axisStunFor: () => 0,
    enemy: { defense: 0, level: 60, stunVuln: 1.5 },
    enemyDamageRes: {}, anomalyMultiplier: 1,
    teamAgentId: (slot: number) => slot === 0 ? '1581' : '1501',
    agentName: (_id: string, slot: number) => slot === 0 ? '蕾米埃尔' : '爱芮',
    panel: panel(), cinemaLevel: 0, isAxis: true, stunCoverage: 0, stunCount: 1,
    inWindowFraction: () => 1, ultimateInAxisFraction: () => 1,
    axisInUnits: (key: string) => key === '0:1581015' ? 1 : 0,
    getMechanicSetting: (_key: string, fallback: number) => fallback,
    anomalyPool: { ...emptyAnomalyPool(), perSlotAnomalyTriggers: [0, 3, 0] },
    entryPanel: panel(), skills,
    panelOf: (slot: number) => slot === 1 ? panel() : undefined,
    teamElement: () => 'ether', getTeamMechanicSetting: (_key: string, fallback: number) => fallback,
    elementLabel: () => '以太',
    directDamage: () => { throw new Error('耀变不应走直伤') },
    anomalyDamage: () => { throw new Error('耀变不应走普通异常') },
  } as never
}

describe('手动轴内：蕾米埃尔三档耀变', () => {
  it('3 个虚耀被花羽轮舞／缭乱终幕／惊鸿各结算 3 次，倍率 320／340／360，载体占比独立', () => {
    const groups = remielleMechanic.extraAnomalyRows!(remielleInput())
    const rows = groups.flatMap(group => group.rows)
    const assist = rows.find(row => row.id === 'remielle-luminize-assist-1')!
    const ultimate = rows.find(row => row.id === 'remielle-luminize-ultimate-1')!
    const basic = rows.find(row => row.id === 'remielle-luminize-basic-1')!
    expect([assist.count, ultimate.count, basic.count]).toEqual([3, 3, 3])
    expect(rows.reduce((sum, row) => sum + row.count, 0)).toBe(9)
    expect(assist.stunWindowCoverage).toBe(1)
    expect(ultimate.stunWindowCoverage).toBe(0)
    expect(basic.stunWindowCoverage).toBe(0)
    // perDamage 已含各自易伤：花羽 1.5，终幕/惊鸿 1；先还原再比较技能倍率。
    const assistBase = assist.perDamage / 1.5
    expect(ultimate.perDamage / assistBase).toBeCloseTo(340 / 320, 10)
    expect(basic.perDamage / assistBase).toBeCloseTo(360 / 320, 10)
  })
})

describe('手动轴内：直伤与异放事件', () => {
  it('爱芮／普罗米娅载体在轴内时，直伤行保留、异放次数守恒且普罗米娅固定 635%', async () => {
    const { config } = await setupHarness([{ agentId: '1501' }, { agentId: '1541' }, { agentId: '1581' }], { recommendedBuild: true })
    config.useStunAxis = true
    config.enemy.stunCountLock = 1
    config.setMechanicSetting('aire.firstUltTime', 30)
    config.setMechanicSetting('promia.releaseCountOverride', 1)
    config.stunAxes = [{
      name: '直伤与异放', count: 1, basicFillerSlot: 0, entryAnomaly: 2,
      actions: [
        { slot: 0, moveId: '1501007', count: 1, startTime: 0 },
        { slot: 1, moveId: '1541014', count: 1, startTime: 0 },
      ],
    }]
    const calc = useResourceCalc()
    const characters = calc.resourceResult.value!.characters
    const rows = calc.damagePoolRows.value
    for (const [agentId, eventId, moveId] of [
      ['1501', 'aire_absolute_pitch_release', '1501007'],
      ['1541', 'promia_execution_release', '1541014'],
    ] as const) {
      const character = characters.find(item => item.agentId === agentId)!
      const event = character.anomalyEventExecutions.find(item => item.eventId === eventId)!
      expect(event.followCarrierInStun).toBe(true)
      expect(event.carrierMoveId).toBe(moveId)
      expect(event.count).toBeGreaterThan(0)
      const releases = rows.filter(row => row.agentId === agentId && row.type === '异放' && row.name === event.eventName)
      expect(releases.reduce((sum, row) => sum + row.count, 0)).toBe(event.count)
      expect(releases.some(row => row.id.endsWith('-in') && row.count > 0)).toBe(true)
      expect(rows.some(row => row.agentId === agentId && row.type === '直伤' && row.id.includes(moveId))).toBe(true)
      if (agentId === '1541') expect(event.fields).toContain('releaseMultiplier=635')
    }
  }, 60_000)
})
