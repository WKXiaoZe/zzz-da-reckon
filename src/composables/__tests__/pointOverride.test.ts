/**
 * **点覆盖 + 局部重算判据**（用户 2026-11-29 需求）。
 *
 * 这四组判据是「改一点、重算一点、并如实标注改了什么」的**全部依据**：
 * 白名单一旦松掉，UI 就能写任意 state（没人看得见改了什么）；
 * 金数核对一旦失守，「6 金对比」里混进 36 金的队就没人拦得住。
 */
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { captureState, stateDeltaOf } from '@/composables/configDelta'
import {
  POINT_KNOBS,
  POINT_KNOB_BY_ID,
  POINT_OVERRIDE_ROOTS,
  applyOverridesToState,
  clampKnobValue,
  describeOverride,
  overridesEqual,
  readPath,
  removeOverride,
  summarizeOverrides,
  upsertOverride,
} from '@/composables/pointOverride'
import {
  checkPointConstraints,
  interactionTotalOfState,
  limitedGoldOfState,
  recomputePointWithOverrides,
} from '@/composables/pointRecompute'
import { useConfigStore } from '@/stores/config'
import type { PointOverride } from '@/types/pointOverride'

const knob = (id: string) => {
  const k = POINT_KNOB_BY_ID.get(id)
  if (!k) throw new Error(`判据引用了未注册的旋钮 ${id}`)
  return k
}

/** 一份「现场」形状的最小 state（够 readPath / limitedGoldOfState / checkPointConstraints 用） */
function fakeState() {
  return {
    team: [
      { agentId: '1021', cinemaLevel: 0, wEngineModLevel: 1, wEngineId: '14101', parryCount: 6, dodgeCounterCount: 10 },
      { agentId: '1031', cinemaLevel: 0, wEngineModLevel: 1, wEngineId: '', parryCount: 6, dodgeCounterCount: 10 },
      { agentId: '1131', cinemaLevel: 0, wEngineModLevel: 1, wEngineId: '', parryCount: 0, dodgeCounterCount: 0 },
    ],
    enemy: { hp: 100, battleTime: 180, stunCountLock: -1 },
    mechanicSettings: {},
    teammateBuffSelections: {},
    interactionsLocked: false,
    timeWeightStrategy: 'balanced',
  } as unknown as Record<string, unknown>
}

describe('点覆盖 · 旋钮白名单', () => {
  it('① 每个旋钮的典型参数都能落到白名单根键上（路径拼错 = 静默不生效）', () => {
    /** 旋钮 id → 一个典型参数（无参数旋钮用空串） */
    const samples: Record<string, string> = {
      cinema: '0', wengineMod: '1', wengine: '2', potentialLevel: '0', potentialEnabled: '0',
      fourPieceSet: '0', twoPieceSet: '0', thirdTwoPieceSet: '0', mainStat: '0.5',
      actionCount: '0.parryCount', enemyHp: '', battleTime: '', stunCountLock: '',
      mechanic: 'time.comboAlignAbsorbRatio', teamMechanic: 'team.someKey',
      teammateBuffEnabled: 'buff-a', teammateBuffCoverage: 'buff-a',
      wEngineCoverage: 'effect-a', discCoverage: 'effect-a', anomalyRate: '1021',
      interactionsLocked: '', timeWeightStrategy: '', globalBuffs: '',
    }
    for (const k of POINT_KNOBS) {
      const param = samples[k.id] ?? k.sampleParam ?? ''
      expect(param, `旋钮 ${k.id} 没有给样本参数`).toBeDefined()
      const path = k.pathOf(param!)
      expect(path, `旋钮 ${k.id} 在典型参数下产不出路径`).not.toBeNull()
      expect(POINT_OVERRIDE_ROOTS.has(path!.split('.')[0]!), `旋钮 ${k.id} 的路径 ${path} 不在白名单根键内`).toBe(true)
    }
    expect(samples).toBeTruthy()
  })

  it('② 非法参数产 null（不静默钳到 0）；数值旋钮按值域钳制', () => {
    expect(knob('cinema').pathOf('3')).toBeNull()
    expect(knob('cinema').pathOf('x')).toBeNull()
    expect(knob('mainStat').pathOf('0.7')).toBeNull()
    expect(knob('actionCount').pathOf('0.notAField')).toBeNull()
    expect(clampKnobValue(knob('cinema'), '0', 99)).toBe(6)
    expect(clampKnobValue(knob('cinema'), '0', -3)).toBe(0)
    expect(clampKnobValue(knob('wengineMod'), '0', 0)).toBe(1)
    expect(clampKnobValue(knob('wengineMod'), '0', 9)).toBe(5)
    expect(clampKnobValue(knob('teammateBuffCoverage'), 'b', 140)).toBe(100)
    expect(clampKnobValue(knob('enemyHp'), '', Number.NaN)).toBeNull()
  })

  it('③ 同一路径只留一条（upsert 去重）+ 删除 / 比较 / 摘要', () => {
    let list = upsertOverride([], knob('cinema'), '0', 2)
    list = upsertOverride(list, knob('cinema'), '0', 4)
    expect(list).toHaveLength(1)
    expect(list[0]!.value).toBe(4)
    expect(list[0]!.path).toBe('team.0.cinemaLevel')
    expect(describeOverride(list[0]!)).toContain('→ 4')

    list = upsertOverride(list, knob('enemyHp'), '', 12_345)
    expect(list).toHaveLength(2)
    expect(summarizeOverrides(list, 1)).toContain('等 2 项')

    expect(overridesEqual(list, [...list].reverse())).toBe(true)
    expect(overridesEqual(list, [list[0]!])).toBe(false)
    const removed = removeOverride(list, list[0]!.id)
    expect(removed).toHaveLength(1)
  })

  it('④ 白名单外的路径拒绝写入（开不了后门）', () => {
    const state = fakeState()
    const rogue: PointOverride = {
      id: 'ov:appliedBoss', path: 'appliedBoss.phaseId', value: 'x', scope: 'misc', label: '后门', source: 'user',
    }
    const res = applyOverridesToState(state, [rogue])
    expect(res.applied).toBe(0)
    expect(res.skipped).toEqual(['appliedBoss.phaseId'])
    expect(readPath(state, 'appliedBoss.phaseId')).toBeUndefined()

    // 嵌套对象缺失时就地建（teammateBuffSelections.<id>.enabled 第一次写）
    const ok = applyOverridesToState(state, [{
      id: 'ov:x', path: 'teammateBuffSelections.buff-a.enabled', value: 1, scope: 'teammateBuff', label: 'x', source: 'user',
    }])
    expect(ok.applied).toBe(1)
    expect(readPath(state, 'teammateBuffSelections.buff-a.enabled')).toBe(1)
  })
})

describe('点覆盖 · 约束核对（金数不许悄悄涨）', () => {
  it('⑤ 改影画 ⇒ 限定金翻转必须报 changed + 写明差值（常驻 S 改命不涨金，也如实报「没变」）', () => {
    // 情形 A：限定 S（1191 艾莲 + 限定音擎 14119）改影画 0→2 ⇒ 金 +2
    const beforeA = {
      team: [{ agentId: '1191', cinemaLevel: 0, wEngineModLevel: 1, wEngineId: '14119' }],
      enemy: { battleTime: 180, stunCountLock: -1 },
    } as unknown as Record<string, unknown>
    const afterA = structuredClone(beforeA)
    const res = applyOverridesToState(afterA, [upsertOverride([], knob('cinema'), '0', 2)[0]!])
    expect(res.applied).toBe(1)
    const goldA = checkPointConstraints(beforeA, afterA).find(c => c.id === 'gold')!
    // 金数口径 = limitedGold#memberLimitedGold：角色本体 1 + 影画；音擎本体 1（精炼 1 = 本体，不加金）
    expect(goldA.before).toBe(2)
    expect(goldA.after).toBe(4)
    expect(goldA.changed).toBe(true)
    expect(String(goldA.detail)).toContain('金数由 2 变为 4')

    // 情形 B：常驻 S（1021 猫又）改影画 ⇒ 不占限定金 ⇒ changed=false（如实说「没变」，而不是编一个数）
    const beforeB = fakeState()
    const afterB = structuredClone(beforeB)
    applyOverridesToState(afterB, [upsertOverride([], knob('cinema'), '0', 2)[0]!])
    const goldB = checkPointConstraints(beforeB, afterB).find(c => c.id === 'gold')!
    expect(goldB.changed).toBe(false)
    expect(checkPointConstraints(beforeB, afterB).find(c => c.id === 'interactions')!.changed).toBe(false)
  })

  it('⑥ 改交互次数 / 锁定失衡 / 战斗时间 ⇒ 各自翻转项如实报（其余不动）', () => {
    const before = fakeState()
    const after = fakeState()
    applyOverridesToState(after, [
      upsertOverride([], knob('actionCount'), '0.parryCount', 12)[0]!,
      upsertOverride([], knob('stunCountLock'), '', 3)[0]!,
      upsertOverride([], knob('battleTime'), '', 120)[0]!,
    ])
    expect(interactionTotalOfState(after)).toBe(interactionTotalOfState(before) + 6)
    const checks = checkPointConstraints(before, after)
    const byId = new Map(checks.map(c => [c.id, c]))
    expect(byId.get('interactions')!.changed).toBe(true)
    expect(byId.get('stunLock')!.changed).toBe(true)
    expect(byId.get('battleTime')!.changed).toBe(true)
    expect(byId.get('gold')!.changed).toBe(false)
    expect(byId.get('interactions')!.detail).toContain('交互总数')
  })
})

describe('点覆盖 · 局部重算（真引擎）', () => {
  it('⑦ 无覆盖 ⇒ 重算读数与原点逐位相等；UI store 一字节没变', async () => {
    const { config } = await setupHarness([{ agentId: '1021' }, { agentId: '1031' }, { agentId: '1131' }], { recommendedBuild: true })
    // 现场 = 当前 UI store（不给 scene），原读数从 UI 的 calc 读
    const { createResourceCalc } = await import('@/composables/useResourceCalc')
    const { useCatalogStore } = await import('@/stores/catalog')
    const uiCalc = createResourceCalc(config, useCatalogStore())
    const uiDamage = Number(uiCalc.teamTotalDamage.value)
    expect(uiDamage).toBeGreaterThan(0)
    const snapshotBefore = JSON.stringify(config.$state)

    const out = await recomputePointWithOverrides({ overrides: [], baseDamage: uiDamage })
    expect(out.damage).toBeCloseTo(uiDamage, 6)
    expect(out.overrideCount).toBe(0)
    expect(out.checks.every(c => !c.changed)).toBe(true)
    expect(JSON.stringify(config.$state), '局部重算不得污染 UI 现场').toBe(snapshotBefore)
  })

  it('⑧ 改影画 ⇒ 伤害上升 + 金数核对翻转；覆盖只落在场景里', async () => {
    // 限定 S（1191 艾莲）才吃影画金；常驻 S（1021 猫又）改命不涨金，测不出这条护栏
    const { config } = await setupHarness([{ agentId: '1191' }, { agentId: '1031' }, { agentId: '1131' }], { recommendedBuild: true })
    const { createResourceCalc } = await import('@/composables/useResourceCalc')
    const { useCatalogStore } = await import('@/stores/catalog')
    const uiCalc = createResourceCalc(config, useCatalogStore())
    const uiDamage = Number(uiCalc.teamTotalDamage.value)
    const before = JSON.stringify(config.$state)
    const goldBefore = limitedGoldOfState(config.$state as unknown as Record<string, unknown>)

    const overrides = upsertOverride([], knob('cinema'), '0', 6)
    const out = await recomputePointWithOverrides({ overrides, baseDamage: uiDamage })
    expect(out.damage).toBeGreaterThan(uiDamage)
    const gold = out.checks.find(c => c.id === 'gold')!
    expect(gold.before).toBe(goldBefore)
    expect(gold.changed).toBe(true)
    expect(gold.after).toBe(goldBefore + 6)
    expect(String(gold.detail)).toContain('金数由')

    // 场景隔离：UI store 的影画还是 0
    expect(JSON.stringify(config.$state)).toBe(before)
    expect(useConfigStore().team[0]!.cinemaLevel).toBe(0)
  })

  it('⑨ 场景差分往返 + 覆盖：给定 PointScene 时重放的基线与该点一致', async () => {
    const { config } = await setupHarness([{ agentId: '1021' }, { agentId: '1031' }, { agentId: '1131' }], { recommendedBuild: true })
    const { createResourceCalc } = await import('@/composables/useResourceCalc')
    const { useCatalogStore } = await import('@/stores/catalog')
    // 采一份现场（模拟「分析器算完这一档」）
    const base = captureState(config)
    config.setCinemaLevel(0, 3)
    const scene = { base, delta: stateDeltaOf(base, captureState(config)) }
    const pointCalc = createResourceCalc(config, useCatalogStore())
    const pointDamage = Number(pointCalc.teamTotalDamage.value)
    config.setCinemaLevel(0, 0) // UI 现场被页面挪走

    // 无覆盖重算该点 ⇒ 回到 3 命那个读数
    const same = await recomputePointWithOverrides({ scene, overrides: [], baseDamage: pointDamage })
    expect(same.damage).toBeCloseTo(pointDamage, 4)

    // 在 3 命基础上再覆盖到 6 命 ⇒ 更高
    const up = await recomputePointWithOverrides({
      scene, overrides: upsertOverride([], knob('cinema'), '0', 6), baseDamage: pointDamage,
    })
    expect(up.damage).toBeGreaterThan(pointDamage)
  })
})

describe('点覆盖 · 现场拆分入口（给没有差分、只有合并现场的页面用）', () => {
  it('⑩ sceneFromState：与 UI 现场相同的键不进 delta；改过的键以完整值进 delta，可重放', async () => {
    const { sceneFromState } = await import('@/composables/pointRecompute')
    const base = { team: [{ agentId: '1191', cinemaLevel: 0 }], enemy: { hp: 100, battleTime: 180 } }
    const same = sceneFromState(structuredClone(base), base)
    expect(Object.keys(same.delta)).toEqual([])

    const merged = structuredClone(base)
    ;(merged.team as Array<{ cinemaLevel: number }>)[0]!.cinemaLevel = 6
    const scene = sceneFromState(merged, base)
    expect(Object.keys(scene.delta)).toEqual(['team'])
    expect(scene.base).toBe(base)
    // 重放后逐字节相同（差分记的是完整值，不是 patch）
    const replay = { ...scene.base, ...scene.delta }
    expect(JSON.stringify(replay)).toBe(JSON.stringify(merged))
  })
})
