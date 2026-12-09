import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import {
  createLegacyDirectDmgBonusReader,
  DamageConditionAttributeError,
  matchesDamageCondition,
  type DamageHitAttributes,
  type LegacyDirectDmgBonusSource,
} from '@/core/damageBonusConditions'
import { getSkillDmgBonus, getTargetedElementStat, getTargetedStat } from '@/core/buff'
import { computePanelPhases } from '@/composables/resourceCalc/panelPhases'
import { STRONG_TEAM_PRESETS } from '@/data/strongTeamPresets'
import { setupHarness } from '@/test/harness'
import { emptyPanel } from '@/core/panel'
import { SKILL_DMG_TARGETS } from '@/data/skillDamageTargets'
import { DAMAGE_ELEMENTS } from '@/utils/damageElements'
import { setPanelStat } from '@/utils/panelStat'

let parityCases = 0
const parityFailures: string[] = []

/** Phase 0 的旧公式：元素总和 + 通用总和 + 招式总和 + 执行行值，保持加法顺序。 */
function legacyFormula(panel: LegacyDirectDmgBonusSource['panel'], hit: DamageHitAttributes, execution?: LegacyDirectDmgBonusSource['execution']): number {
  const executionBonus = execution && (execution.moveId === undefined || execution.moveId === hit.moveId)
    ? execution.dmgBonus ?? 0
    : 0
  return getTargetedElementStat(panel, 'dmg', hit.element, hit.skillDamageTarget)
    + getTargetedStat(panel, 'dmgBonus', hit.skillDamageTarget)
    + getSkillDmgBonus(panel, hit.skillDamageTarget)
    + executionBonus
}

function expectLegacyParity(source: LegacyDirectDmgBonusSource, hit: DamageHitAttributes): number {
  const actual = createLegacyDirectDmgBonusReader(source).sumDmgBonus(hit)
  const expected = legacyFormula(source.panel, hit, source.execution)
  parityCases += 1
  const detail = JSON.stringify({ hit, execution: source.execution, expected, actual })
  if (!Object.is(actual, expected)) parityFailures.push(detail)
  expect(Object.is(actual, expected), `旧新公式必须逐位相等：${detail}`).toBe(true)
  return actual
}

afterAll(() => {
  console.info(`[damage-bonus-parity] cases=${parityCases} failures=${parityFailures.length}`)
})
afterEach(() => { vi.unstubAllGlobals() })

describe('DamageCondition', () => {
  it('缺省维度通配，维度内 OR，维度间 AND', () => {
    expect(matchesDamageCondition({}, {})).toBe(true)
    expect(matchesDamageCondition(
      { elements: ['fire', 'ice'], skillDamageTargets: ['basic', 'chain'], moveIds: ['m-1', 'm-2'] },
      { element: 'frostfire', skillDamageTarget: 'chain', moveId: 'm-2' },
    )).toBe(true)
    expect(matchesDamageCondition(
      { elements: ['fire', 'ice'], skillDamageTargets: ['basic', 'chain'] },
      { element: 'ice', skillDamageTarget: 'ultimate' },
    )).toBe(false)
    expect(matchesDamageCondition(
      { elements: ['ether'], moveIds: ['m-1', 'm-2'] },
      { element: 'ether_ink', moveId: 'm-1' },
    )).toBe(true)
    expect(matchesDamageCondition({ elements: [] }, { element: 'fire' })).toBe(false)
  })

  it.each([
    [{ elements: ['fire'] }, {}, 'element'],
    [{ skillDamageTargets: ['basic'] }, { element: 'fire' }, 'skillDamageTarget'],
    [{ moveIds: ['m-1'] }, { element: 'fire', skillDamageTarget: 'basic' }, 'moveId'],
  ] as const)('条件声明的属性在 hit 缺失时显式失败：%s', (condition, hit, dimension) => {
    expect(() => matchesDamageCondition(condition, hit)).toThrowError(DamageConditionAttributeError)
    expect(() => matchesDamageCondition(condition, hit)).toThrow(new RegExp(`hit\\.${dimension}`))
  })

  it('前置维度不匹配也不能短路掉后续缺属性错误', () => {
    expect(() => matchesDamageCondition(
      { elements: ['fire'], skillDamageTargets: ['basic'] },
      { element: 'ice' },
    )).toThrowError(DamageConditionAttributeError)
  })
})

const SKILL_TARGETS = SKILL_DMG_TARGETS.filter(target => target !== 'all')

describe('legacy 普通增伤 adapter', () => {
  it('6 元素各自只读自己的基础键与招式后缀，旧新逐位相等', () => {
    for (const [index, element] of DAMAGE_ELEMENTS.entries()) {
      const panel = emptyPanel()
      for (const [otherIndex, otherElement] of DAMAGE_ELEMENTS.entries()) {
        setPanelStat(panel, `${otherElement}Dmg`, (otherIndex + 1) * 10)
      }
      setPanelStat(panel, `${element}Dmg__basic`, 5)
      const actual = expectLegacyParity({ panel }, { element, skillDamageTarget: 'basic' })
      expect(actual).toBe((index + 1) * 10 + 5)
    }
  })

  it('9 种招式目标各自由通用/元素/招式键定向，旧新逐位相等', () => {
    for (const [index, skillDamageTarget] of SKILL_TARGETS.entries()) {
      const panel = emptyPanel()
      panel.dmgBonus = 1
      panel.skillDmgBonus = 2
      panel.physicalDmg = 4
      setPanelStat(panel, `dmgBonus__${skillDamageTarget}`, index + 1)
      setPanelStat(panel, `skillDmgBonus__${skillDamageTarget}`, 20 + index)
      setPanelStat(panel, `physicalDmg__${skillDamageTarget}`, 40 + index)
      const actual = expectLegacyParity({ panel }, { element: 'physical', skillDamageTarget })
      expect(actual).toBe(68 + index * 3)
    }
  })

  it('元素 × 招式必须同时匹配，且普通增伤求值保留旧加法顺序', () => {
    const panel = emptyPanel()
    setPanelStat(panel, 'fireDmg__basic', 50)
    panel.iceDmg = 10
    setPanelStat(panel, 'iceDmg__basic', 20)
    setPanelStat(panel, 'iceDmg__chain', 30)
    setPanelStat(panel, 'dmgBonus__basic', 3)
    setPanelStat(panel, 'skillDmgBonus__basic', 4)
    expect(expectLegacyParity({ panel }, { element: 'ice', skillDamageTarget: 'basic' })).toBe(37)
    expect(expectLegacyParity({ panel }, { element: 'fire', skillDamageTarget: 'basic' })).toBe(57)
    expect(expectLegacyParity({ panel }, { element: 'ice', skillDamageTarget: 'chain' })).toBe(40)
    expect(expectLegacyParity({ panel }, { element: 'frostfire', skillDamageTarget: 'basic' })).toBe(37)

    const fractions = emptyPanel()
    fractions.iceDmg = 0.1
    fractions.dmgBonus = 0.2
    fractions.skillDmgBonus = 0.3
    expectLegacyParity(
      { panel: fractions, execution: { dmgBonus: 0.4 } },
      { element: 'ice', skillDamageTarget: 'basic' },
    )
  })

  it('执行行专属增伤只进入指定 moveId；无 moveId 时保持现现行输入语义', () => {
    const panel = emptyPanel()
    panel.dmgBonus = 5
    const source = { panel, execution: { moveId: 'move-A', dmgBonus: 30 } } as const
    expect(expectLegacyParity(source, { element: 'fire', skillDamageTarget: 'basic', moveId: 'move-A' })).toBe(35)
    expect(expectLegacyParity(source, { element: 'fire', skillDamageTarget: 'basic', moveId: 'move-B' })).toBe(5)
    expect(() => createLegacyDirectDmgBonusReader(source).sumDmgBonus({ element: 'fire', skillDamageTarget: 'basic' }))
      .toThrowError(DamageConditionAttributeError)
    expectLegacyParity(
      { panel, execution: { dmgBonus: 7 } },
      { element: 'fire', skillDamageTarget: 'basic' },
    )
  })

  it('烈霜按冰、玄墨与极性强击按基础元素读取', () => {
    const panel = emptyPanel()
    panel.physicalDmg = 33
    panel.fireDmg = 44
    panel.iceDmg = 11
    panel.etherDmg = 22
    for (const [element, expected] of [
      ['frostfire', 11],
      ['ether_ink', 22],
      ['physical_polar_assault', 33],
    ] as const) {
      expect(expectLegacyParity({ panel }, { element, skillDamageTarget: 'ultimate' })).toBe(expected)
    }
  })

  it('hit 缺元素或招式时 adapter 显式报错，即使对应旧字段为 0', () => {
    const reader = createLegacyDirectDmgBonusReader({ panel: emptyPanel() })
    expect(() => reader.sumDmgBonus({ skillDamageTarget: 'basic' })).toThrowError(/hit\.element/)
    expect(() => reader.sumDmgBonus({ element: 'fire' })).toThrowError(/hit\.skillDamageTarget/)
  })

  it('贯穿/锐化/最终/侵染/异常/紊乱/固定附伤均不进入本 interface', () => {
    const panel = emptyPanel()
    panel.penDmgBonus = 11
    panel.sheerDmgBonus = 12
    panel.sharpDmgBonus = 13
    panel.finalDmgBonus = 14
    panel.infectionZoneBonus = 15
    panel.anomalyDmgBonus = 16
    panel.disorderDamageBonus = 17
    panel.windAnomalyDmgBonus = 18
    panel.turbulenceDamageBonus = 19
    panel.anomalyReleaseDmgBonus = 20
    setPanelStat(panel, 'physicalSheerDmg', 21)
    setPanelStat(panel, 'physicalSharpDmg', 22)
    setPanelStat(panel, 'flatDamageBonus', 23)
    expect(expectLegacyParity({ panel }, { element: 'physical', skillDamageTarget: 'basic' })).toBe(0)
  })

  it('3 支真实强队的生产结算面板：6 元素 × 9 招式逐位 Object.is，失败组合带分项归因', async () => {
    const failures: Array<Record<string, unknown>> = []
    let realCases = 0
    let realPanels = 0
    for (const presetKey of ['1401', '1371', '1301'] as const) {
      const team = STRONG_TEAM_PRESETS[presetKey].map(agentId => ({ agentId, cinemaLevel: 6 }))
      const { catalog, config } = await setupHarness(team, { recommendedBuild: true })
      for (let slot = 0; slot < 3; slot += 1) {
        const panel = computePanelPhases(slot, config, catalog)?.inCombat
        expect(panel, `真实队伍 ${presetKey} 槽位 ${slot} 必须有结算面板`).toBeDefined()
        if (!panel) continue
        realPanels += 1
        for (const element of DAMAGE_ELEMENTS) {
          for (const skillDamageTarget of SKILL_TARGETS) {
            const hit = { element, skillDamageTarget } as const
            const source = { panel, execution: { dmgBonus: 0.125 } } as const
            const expected = legacyFormula(panel, hit, source.execution)
            const actual = createLegacyDirectDmgBonusReader(source).sumDmgBonus(hit)
            parityCases += 1
            realCases += 1
            if (Object.is(actual, expected)) continue
            const detail = {
              presetKey, slot, hit, expected, actual,
              oldParts: {
                element: getTargetedElementStat(panel, 'dmg', element, skillDamageTarget),
                general: getTargetedStat(panel, 'dmgBonus', skillDamageTarget),
                skill: getSkillDmgBonus(panel, skillDamageTarget),
                execution: 0.125,
              },
            }
            failures.push(detail)
            parityFailures.push(JSON.stringify(detail))
          }
        }
      }
    }
    console.info(`[damage-bonus-real-teams] teams=3 panels=${realPanels} cases=${realCases} failures=${failures.length}`)
    expect(realPanels).toBe(9)
    expect(realCases).toBe(3 * 3 * 6 * 9)
    expect(failures).toEqual([])
  })
})
