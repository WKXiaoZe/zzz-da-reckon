import { nextTick } from 'vue'
import { describe, expect, it } from 'vitest'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { setupHarness } from '@/test/harness'
import type { BuffEffect, StatId } from '@/types/catalog'

function probeEffect(stat: StatId, value: number): BuffEffect {
  return {
    id: `axis-team-proof-${stat}`,
    type: 'fixed',
    stat,
    mode: 'pct',
    value,
    target: { kind: 'default' },
  }
}

describe('轴 Buff 缺失通道：真实队伍完整引擎对照', () => {
  it('sheerForcePct=25 注入潘引壶真实队友 Buff，仪玄命破队总伤精确上升', async () => {
    // 实体与接缝查证：ccD3D1Verdict.test.ts 使用仪玄(1371)/琉音(1481)/潘引壶(1421)真实命破队。
    const { catalog, config } = await setupHarness([
      { agentId: '1371' }, { agentId: '1481' }, { agentId: '1421' },
    ])
    const buff = catalog.teammateBuffGroups.find(group => group.id === '1421')?.buffs
      .find(candidate => candidate.id === 'pan_yinhu.core_open_meridians_sheer_force')
    expect(buff, '只替换测试实例中的真实[通窍]Buff效果，不声称原始数据含 sheerForcePct').toBeDefined()
    buff!.effects = [probeEffect('sheerForcePct', 25)]
    config.teammateBuffSelections[buff!.id] = { enabled: false, coverage: 100 }

    const calc = useResourceCalc()
    const before = calc.teamTotalDamage.value
    config.teammateBuffSelections[buff!.id].enabled = true
    await nextTick()
    const after = calc.teamTotalDamage.value
    expect(before).toBeCloseTo(4090257.1120132934, 9)
    expect(after).toBeCloseTo(4887258.943884747, 9)
  }, 120_000)

  it('iceBreakCritRate=50 注入莱卡恩真实队友 Buff，雨果冰队碎冰与总伤精确上升', async () => {
    // 实体与队伍查证：hugo.test.ts 使用雨果(1291)/莱卡恩(1141，6次弹刀)真实冰队。
    const { catalog, config } = await setupHarness([
      { agentId: '1291', parryCount: 0, dodgeCounterCount: 0 },
      { agentId: '1141', parryCount: 6, dodgeCounterCount: 0 },
      '',
    ])
    const buff = catalog.teammateBuffGroups.find(group => group.id === '1141')?.buffs
      .find(candidate => candidate.effects.length > 0)
    expect(buff, '只替换测试实例中的真实莱卡恩队友Buff，不声称原始数据含 iceBreakCritRate').toBeDefined()
    // 暴伤是让任何异常暴击率可观察的必要测试夹具；没有暴击率时单独暴伤不产生期望暴击增量。
    buff!.effects = [probeEffect('iceBreakCritRate', 50), probeEffect('anomalyCritDmg', 100)]
    config.teammateBuffSelections[buff!.id] = { enabled: false, coverage: 100 }

    const calc = useResourceCalc()
    const shatter = () => (calc.damagePoolRows.value as Array<{ type?: string; totalDamage?: number }>)
      .filter(row => row.type === '碎冰')
    const beforeRows = shatter()
    const before = calc.teamTotalDamage.value
    const beforeShatter = beforeRows.reduce((sum, row) => sum + (row.totalDamage ?? 0), 0)
    expect(beforeRows, '真实雨果冰队必须实际产出1条碎冰结算行').toHaveLength(1)

    config.teammateBuffSelections[buff!.id].enabled = true
    await nextTick()
    const after = calc.teamTotalDamage.value
    const afterShatter = shatter().reduce((sum, row) => sum + (row.totalDamage ?? 0), 0)
    expect(beforeShatter).toBeCloseTo(25285.632472126585, 9)
    expect(afterShatter).toBeCloseTo(37928.44870818988, 9)
    expect(before).toBeCloseTo(2289207.3944547647, 9)
    expect(after).toBeCloseTo(2301850.2106908276, 9)
  }, 120_000)

  it('iceBreakCritDmg=50 注入莱卡恩真实队友 Buff，雨果冰队碎冰精确变为1.5倍且总伤同额增加', async () => {
    const { catalog, config } = await setupHarness([
      { agentId: '1291', parryCount: 0, dodgeCounterCount: 0 },
      { agentId: '1141', parryCount: 6, dodgeCounterCount: 0 },
      '',
    ])
    const buff = catalog.teammateBuffGroups.find(group => group.id === '1141')?.buffs
      .find(candidate => candidate.effects.length > 0)
    expect(buff, '只替换测试实例中的真实莱卡恩队友Buff，不声称原始数据含 iceBreakCritDmg').toBeDefined()
    // 100%冰破暴击率使50%冰破暴伤的独立期望倍率确定为1+100%×50%=1.5；不使用通用暴伤。
    buff!.effects = [probeEffect('iceBreakCritRate', 100), probeEffect('iceBreakCritDmg', 50)]
    config.teammateBuffSelections[buff!.id] = { enabled: false, coverage: 100 }

    const calc = useResourceCalc()
    const shatter = () => (calc.damagePoolRows.value as Array<{ type?: string; totalDamage?: number }>)
      .filter(row => row.type === '碎冰')
    const beforeRows = shatter()
    const before = calc.teamTotalDamage.value
    const beforeShatter = beforeRows.reduce((sum, row) => sum + (row.totalDamage ?? 0), 0)
    expect(beforeRows, '真实雨果冰队必须实际产出1条碎冰结算行').toHaveLength(1)

    config.teammateBuffSelections[buff!.id].enabled = true
    await nextTick()
    const after = calc.teamTotalDamage.value
    const afterShatter = shatter().reduce((sum, row) => sum + (row.totalDamage ?? 0), 0)
    const expectedDelta = 12642.816236063295
    expect(beforeShatter).toBeCloseTo(25285.632472126585, 9)
    expect(afterShatter).toBeCloseTo(37928.44870818988, 9)
    expect(afterShatter).toBeCloseTo(beforeShatter * 1.5, 9)
    expect(before).toBeCloseTo(2289207.3944547647, 9)
    expect(after).toBeCloseTo(2301850.2106908276, 9)
    expect(afterShatter - beforeShatter).toBeCloseTo(expectedDelta, 6)
    expect(after - before).toBeCloseTo(expectedDelta, 6)
    expect(after - before).toBeCloseTo(afterShatter - beforeShatter, 6)
  }, 120_000)
})
