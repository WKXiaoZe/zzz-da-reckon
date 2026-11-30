/**
 * 点覆盖完整参数面：页面控件 → scene 路径 → 白名单 → 真引擎重算 → 删除恢复。
 * 公共 seam = POINT_KNOBS / usePointOverride / recomputePointWithOverrides；不改 UI config store。
 */
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { createResourceCalc } from '@/composables/useResourceCalc'
import { cloneConfigState } from '@/composables/analysisScenario'
import { useCatalogStore } from '@/stores/catalog'
import {
  POINT_KNOB_BY_ID,
  POINT_OVERRIDE_ROOTS,
  applyOverridesToState,
  readPath,
  upsertOverride,
} from '@/composables/pointOverride'
import { recomputePointWithOverrides } from '@/composables/pointRecompute'
import { usePointOverride } from '@/composables/usePointOverride'
import type { PointOverride } from '@/types/pointOverride'

function knob(id: string) {
  const found = POINT_KNOB_BY_ID.get(id)
  if (!found) throw new Error(`未注册旋钮: ${id}`)
  return found
}

async function damageOfCurrent(config: Parameters<typeof createResourceCalc>[0]) {
  return Number(createResourceCalc(config, useCatalogStore()).teamTotalDamage.value)
}

describe('点覆盖完整参数面 · 路径与完整值', () => {
  it('含点号的机制 id 是单个键，不会被拆成嵌套路径；伪造叶字段仍被拒绝', () => {
    const state: Record<string, unknown> = { mechanicSettings: {}, team: [{ agentId: '1021' }] }
    const overrides = upsertOverride([], knob('mechanic'), 'time.comboAlignAbsorbRatio', 0.75)
    expect(applyOverridesToState(state, overrides)).toEqual({ applied: 1, skipped: [] })
    expect(readPath(state, overrides[0]!.path)).toBe(0.75)
    expect((state.mechanicSettings as Record<string, unknown>)['time.comboAlignAbsorbRatio']).toBe(0.75)
    expect((state.mechanicSettings as Record<string, unknown>).time).toBeUndefined()

    const rogue: PointOverride = {
      id: 'rogue', path: 'team.0.notARealControl', value: 1, scope: 'team', label: '后门', source: 'user',
    }
    expect(applyOverridesToState(state, [rogue])).toEqual({ applied: 0, skipped: [rogue.path] })
  })

  it('全局 Buff 数组完整替换会真实改伤害，删除覆盖后逐位恢复且 UI 现场不变', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1021' }, { agentId: '1031' }, { agentId: '1131' }],
      { recommendedBuild: true },
    )
    const baseDamage = await damageOfCurrent(config)
    const uiBefore = JSON.stringify(config.$state)
    const buffs = [{
      id: 'point-full-surface', name: '点覆盖测试', stat: 'atkPct', value: 50,
      enabled: true, targetSkillType: 'all',
    }]
    const overrides = upsertOverride([], knob('globalBuffs'), '', buffs)
    const changed = await recomputePointWithOverrides({ overrides, baseDamage })
    expect(changed.damage).toBeGreaterThan(baseDamage)
    expect(changed.overrideCount).toBe(1)

    const restored = await recomputePointWithOverrides({ overrides: [], baseDamage })
    expect(restored.damage).toBeCloseTo(baseDamage, 8)
    expect(JSON.stringify(config.$state)).toBe(uiBefore)
  })

  it('角色覆盖走隔离 setAgent 同步，真实改伤害且删除恢复，UI 队伍逐字节不变', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1191' }, { agentId: '1031' }, { agentId: '1131' }],
      { recommendedBuild: true },
    )
    const baseDamage = await damageOfCurrent(config)
    const uiBefore = JSON.stringify(config.$state)
    const overrides = upsertOverride([], knob('agent'), '0', '1021')
    const changed = await recomputePointWithOverrides({ overrides, baseDamage })
    expect(changed.damage).not.toBe(baseDamage)
    expect(JSON.stringify(config.$state)).toBe(uiBefore)

    const restored = await recomputePointWithOverrides({ overrides: [], baseDamage })
    expect(restored.damage).toBeCloseTo(baseDamage, 8)
    expect(JSON.stringify(config.$state)).toBe(uiBefore)
  })

  it('controls 与 panelProps.controls 同源，基线冻结在注册时 scene，不读后续 UI 修改', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1021' }, { agentId: '1031' }, { agentId: '1131' }],
      { recommendedBuild: true },
    )
    const point = usePointOverride('full-surface:controls')
    expect(point.controls.value).toEqual([])
    expect(point.panelProps.value.controls).toEqual([])
    expect(point.panelProps.value.error).toBeNull()

    const registeredBuffs = cloneConfigState(config.globalBuffs)
    point.register({ label: '冻结现场', baseDamage: 1 })
    const before = point.controls.value.find(c => c.knobId === 'globalBuffs')
    expect(before?.baselineValue).toEqual(registeredBuffs)
    config.addGlobalBuff()
    expect(config.globalBuffs).toHaveLength(registeredBuffs.length + 1)

    const after = point.controls.value.find(c => c.knobId === 'globalBuffs')
    expect(after?.baselineValue).toEqual(registeredBuffs)
    expect(point.panelProps.value.controls).toEqual(point.controls.value)
    expect(point.panelProps.value.error).toBeNull()
    point.unregister()
  })
})

type EngineConfig = Parameters<typeof createResourceCalc>[0]

async function expectEngineOverride(
  config: EngineConfig,
  overrides: PointOverride[],
  direction: 'lower' | 'higher' | 'different' = 'different',
) {
  const baseDamage = await damageOfCurrent(config)
  const uiBefore = JSON.stringify(config.$state)
  const changed = await recomputePointWithOverrides({ overrides, baseDamage })
  if (direction === 'lower') expect(changed.damage).toBeLessThan(baseDamage)
  else if (direction === 'higher') expect(changed.damage).toBeGreaterThan(baseDamage)
  else expect(changed.damage).not.toBe(baseDamage)

  const restored = await recomputePointWithOverrides({ overrides: [], baseDamage })
  expect(restored.damage).toBeCloseTo(baseDamage, 8)
  expect(JSON.stringify(config.$state)).toBe(uiBefore)
  return { baseDamage, changed }
}

describe('点覆盖完整参数面 · 真引擎分组', () => {
  it('可编辑根与 $state 闭包相等；唯一例外是明确 blocked 的队伍机制根', async () => {
    const { config } = await setupHarness([{ agentId: '1021' }, { agentId: '1031' }, { agentId: '1131' }])
    const unsupported = new Set(['teamMechanicSettings'])
    expect([...POINT_OVERRIDE_ROOTS].sort()).toEqual(Object.keys(config.$state).filter(key => !unsupported.has(key)).sort())
  })

  it('无覆盖重放逐位等于注册点原读数，且 UI config store 逐字节不变', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1191' }, { agentId: '1031' }, { agentId: '1131' }],
      { recommendedBuild: true },
    )
    const registeredDamage = await damageOfCurrent(config)
    const uiBefore = JSON.stringify(config.$state)
    const point = usePointOverride('full-surface:no-override')
    point.register({ label: '原注册点', baseDamage: registeredDamage })
    const result = await point.recompute()
    expect(result?.damage).toBe(registeredDamage)
    expect(result?.baseDamage).toBe(registeredDamage)
    expect(result?.deltaDamage).toBe(0)
    expect(result?.overrideCount).toBe(0)
    expect(JSON.stringify(config.$state)).toBe(uiBefore)
    point.unregister()
  })

  it('队伍成员完整对象：影画修改真实重算，删除后恢复', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1191' }, { agentId: '1031' }, { agentId: '1131' }],
      { recommendedBuild: true },
    )
    const member = cloneConfigState(config.team[0])
    member.cinemaLevel = 6
    await expectEngineOverride(config, upsertOverride([], knob('teamMember'), '0', member), 'higher')
  })

  it('敌人单元素抗性与战斗时间：均真实改变结果，时间检查翻转', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1021' }, { agentId: '1031' }, { agentId: '1131' }],
      { recommendedBuild: true },
    )
    await expectEngineOverride(config, upsertOverride([], knob('enemyResistance'), 'damage.physical', 0.8), 'lower')
    const { changed } = await expectEngineOverride(config, upsertOverride([], knob('battleTime'), '', 90), 'lower')
    expect(changed.checks.find(c => c.id === 'battleTime')?.changed).toBe(true)
  })

  it('机制滑块 stunVuln.noAxisVulnShare：从默认 1 改为 0 真实降低伤害并恢复', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1011' }, { agentId: '1141' }, { agentId: '1031' }],
      { recommendedBuild: true },
    )
    config.useStunAxis = false
    await expectEngineOverride(config, upsertOverride([], knob('mechanic'), 'stunVuln.noAxisVulnShare', 0), 'lower')
  })

  it('队伍机制无有效被消费参数：不公开控件，伪造提交也必须被拒绝', () => {
    expect(POINT_KNOB_BY_ID.has('teamMechanic')).toBe(false)
    expect(POINT_KNOB_BY_ID.has('teamMechanicSettings')).toBe(false)
    expect(POINT_OVERRIDE_ROOTS.has('teamMechanicSettings')).toBe(false)
    const path = 'teamMechanicSettings.remielle%2Edrop%3A2'
    const state: Record<string, unknown> = { teamMechanicSettings: {} }
    const result = applyOverridesToState(state, [{
      id: 'forged-team-mechanic', scope: 'mechanics', path, value: 99, label: '伪造队伍机制', source: 'user',
    }])
    expect(result.applied).toBe(0)
    expect(result.skipped).toContain(path)
    expect(state.teamMechanicSettings).toEqual({})
  })

  it('队友 Buff 覆盖率：丽娜 C6 电伤 0% 真实降低伤害并恢复', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1181' }, { agentId: '1211', cinemaLevel: 6 }, { agentId: '1011' }],
      { recommendedBuild: true },
    )
    await expectEngineOverride(
      config,
      upsertOverride([], knob('teammateBuffCoverage'), 'rina.cinema_6.electric_damage_bonus', 0),
      'lower',
    )
  })

  it('音擎效果覆盖率：14118 异常精通从自动值改为 0 真实降低伤害并恢复', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1181' }, { agentId: '1411' }, { agentId: '1211' }],
      { recommendedBuild: true },
    )
    config.team[0].wEngineId = '14118'
    await expectEngineOverride(config, upsertOverride([], knob('wEngineCoverage'), 'effect_wiki_214_self_ap', 0), 'lower')
  })

  it('驱动盘效果覆盖率：炎狱 4 件暴击从 100 改为 0 真实降低伤害并恢复', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1131' }, { agentId: '1031' }, { agentId: '1211' }],
      { recommendedBuild: true },
    )
    config.team[0].driveDisc.fourPieceSetId = '32200'
    await expectEngineOverride(config, upsertOverride([], knob('discCoverage'), 'effect_inferno_metal_4pc_crit_rate', 0), 'lower')
  })

  it('异常利用率：丽娜 1211 从默认 100% 改为 0 真实改变伤害并恢复', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1211', cinemaLevel: 6 }, { agentId: '1181' }, { agentId: '1031' }],
      { recommendedBuild: true },
    )
    // 利用率只缩积蓄贡献；归属与异常/紊乱结算非线性，团队总伤可升可降，判据是实际变化而非固定方向。
    await expectEngineOverride(config, upsertOverride([], knob('anomalyRate'), '1211', 0))
  })

  it('资源利用率：1211:1211009 释放率改为 0 真实降低伤害并恢复', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1211', cinemaLevel: 6 }, { agentId: '1181' }, { agentId: '1031' }],
      { recommendedBuild: true },
    )
    await expectEngineOverride(config, upsertOverride([], knob('resourceRate'), '1211:1211009', 0), 'lower')
  })

  it('交互参数：静态平 A 权重从 1 改为 0 真实重算并恢复', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1131' }, { agentId: '1031' }, { agentId: '1211' }],
      { recommendedBuild: true },
    )
    config.setTimeWeightStrategy('static')
    await expectEngineOverride(config, upsertOverride([], knob('actionCount'), '0.basicAttackTimeWeight', 0))
  })

  it('固定失衡轴完整数组：移除轴真实改变结果，删除覆盖后恢复', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1551' }, { agentId: '1011' }, { agentId: '1191' }],
      { recommendedBuild: true },
    )
    config.setAxisState({
      stunAxes: [{ name: '决算轴', actions: [{ slot: 0, moveId: '1551016', count: 1, startTime: 0 }] }],
      stunAxisPlans: [], useStunAxis: true,
    })
    await expectEngineOverride(config, upsertOverride([], knob('stunAxes'), '', []))
  })

  it('条件轴 plans 完整数组：移除 plans 真实改变结果，删除覆盖后恢复', async () => {
    const { config } = await setupHarness(
      [{ agentId: '1551' }, { agentId: '1011' }, { agentId: '1191' }],
      { recommendedBuild: true },
    )
    config.setAxisState({
      stunAxes: [], useStunAxis: true,
      stunAxisPlans: [{ name: '决算方案', when: {}, axes: [{ name: '决算方案轴', actions: [{ slot: 0, moveId: '1551016', count: 1, startTime: 0 }] }] }],
    })
    await expectEngineOverride(config, upsertOverride([], knob('stunAxisPlans'), '', []))
  })
})