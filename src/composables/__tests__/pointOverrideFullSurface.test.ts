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
