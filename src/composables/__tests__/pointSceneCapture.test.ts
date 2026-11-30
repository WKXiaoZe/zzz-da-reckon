/**
 * **各比较入口的「这一档资源池」判据**（T189，用户 2026-11-03）。
 *
 * 用户逐字：
 * > 「**每个点都代表一个金，只有这个能看资源池了**」（散点）
 * > 「**显示整队的好，单一角色分析是从整队数据挑选部分数据来分析的**」（选第三人）
 *
 * ⇒ 散点的**一个点 = 一个金档**、选第三人的**一名候选 = 一档整队**，都要能就地打开完整资源池
 * （同一个 `useCurvePointPool` + 同一个 `ResourcePoolView`，与难度曲线同一条链）。
 *
 * 这条链唯一的失效方式是**显示的不是那一档的资源池**（不报错，只是让人拿着别的档的数字下结论）：
 * 判据 = 每一点带上「现场差分」，把它重放回独立场景**必须复现该点自己的读数**：
 *   ① 散点：`point.scene` 重放后 `teamTotalDamage` ≡ 该点 `damage`（逐位相等），且**每个点都带 scene**；
 *   ② 选第三人：候选的 `scene` 重放后伤害 ≡ 该候选行 `damage`；
 *   ③ 不污染 UI 现场（跑在独立场景上，跑完 store 逐字节不变）。
 */
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useConfigStore } from '@/stores/config'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { restoreStateDelta } from '@/composables/configDelta'
import { computeTeamComparePoints } from '@/composables/teamCompare'
import { computeDifficultyCurves, laneKeyOf } from '@/composables/difficultyCurve'
import { computeSlotSweepPoints } from '@/composables/teamTimeline'
import {
  INTERACTION_TIERS,
  computeInteractionTierRows,
  replayInteractionTierDamage,
  teamComparePointId,
  type TeamComparePointIdentity,
} from '@/composables/teamComparePointScenes'
import { usePointOverrideStore } from '@/stores/pointOverride'
import type { TeamPreset } from '@/types/teamPreset'
import { teamPresets } from '@/data/teamPresets'
import type { BossPreset, BossPresetPhase } from '@/types/bossPreset'
import type { PointScene } from '@/types/configDelta'

const res20 = { physical: 20, fire: 20, ice: 20, electric: 20, ether: 20, wind: 20 }
const FAKE_BOSS: BossPreset = {
  id: '40009', name: '异构·基塔布鲁', nameEn: 'x', aliases: [], icon: null, iconSource: null,
  isCriticalAssault: true,
  monster: { stunVuln: 1.5, stunTime: 12, name: '异构·基塔布鲁' },
  defaults: { battleTime: 180, shieldCount: 0, energyShield: 0 },
  phases: [],
}
const FAKE_PHASE: BossPresetPhase = {
  phaseId: '690461', zoneKey: '69046201', version: '3.2', label: '3.2', begin: '2026-07-30 04:00:00',
  modeType: 'critical_assault', stageName: 'x', stageNum: 1, level: 70, hp: 31_900_305,
  stunValue: 18933.95, defense: 953, bossAnomalyCoeff: 1.1,
  damageResistances: { ...res20 }, stunResistances: { ...res20 }, anomalyResistances: { ...res20 },
  weakness: [], resistance: [],
}

async function exerciseRegisteredPoint(
  identity: TeamComparePointIdentity,
  scene: PointScene,
  baseDamage: number,
): Promise<void> {
  const store = usePointOverrideStore()
  const config = useConfigStore()
  const before = JSON.stringify(config.$state)
  const ids = INTERACTION_TIERS.map(tier => teamComparePointId(identity, tier))
  expect(new Set(ids).size, 'manual/zero/optimal/max 必须是四个不同点').toBe(4)
  const id = ids[0]!
  store.register({ id, label: id, scene, baseDamage })
  expect(store.pointOf(id)?.scene, '注册的必须是来源点 scene 内容，而不是 UI 现场').toEqual(scene)
  expect(store.pointOf(id)?.baseDamage).toBe(baseDamage)

  const enemy = (scene.delta.enemy ?? scene.base.enemy) as { battleTime?: number } | undefined
  const oldTime = Number(enemy?.battleTime ?? 180)
  const newTime = oldTime === 120 ? 150 : 120
  store.setKnob(id, 'battleTime', '', newTime)
  for (const other of ids.slice(1)) {
    expect(store.overridesOf(other), '一个交互档的覆盖不得串到另一档').toEqual([])
  }
  const changed = await store.recompute(id)
  expect(changed, '已注册点必须可在自己的 scene 上局部重算').toBeTruthy()
  expect(changed!.damage, '改战斗时间后结果必须变化').not.toBe(baseDamage)
  expect(changed!.checks.find(check => check.id === 'battleTime')?.changed).toBe(true)
  expect(store.legendOf(id)?.checks, '图注必须带选中点自己的约束变化').toContain('战斗时间')
  expect(JSON.stringify(config.$state), '覆盖与局部重算不得污染 UI store').toBe(before)

  store.clearPoint(id)
  expect(store.overridesOf(id), '清空覆盖后恢复原输入').toEqual([])
  expect(store.resultOf(id), '恢复后不得保留旧修改结果').toBeNull()
  expect(store.legendOf(id)).toBeNull()
  store.unregister(id)
  expect(store.pointOf(id), '注销后不得复活旧 scene').toBeUndefined()
}

async function verifyTierReplay(
  preset: TeamPreset,
  identity: TeamComparePointIdentity,
  sourceScene: PointScene,
  sourceLabel: string,
  sourceDamage: number,
): Promise<void> {
  const rows = await withAnalysisScenario(s => computeInteractionTierRows(s, {
    sourceScene, preset, identity,
  }))
  expect(rows.map(row => row.tier)).toEqual(INTERACTION_TIERS)
  expect(new Set(rows.map(row => row.pointId)).size).toBe(4)
  expect(Math.abs(rows[0]!.damage - sourceDamage), 'manual 必须回到来源点原读数').toBeLessThanOrEqual(1e-6)
  for (const row of rows) {
    const replay = await withAnalysisScenario(s => replayInteractionTierDamage(s, row))
    expect(Math.abs(replay - row.damage), `${sourceLabel} / ${row.tier}：重放误差必须 ≤1e-6`).toBeLessThanOrEqual(1e-6)
    expect(Math.abs(row.dps - row.damage / row.battleTime), `${row.tier}：DPS 必须来自本行伤害与时间`).toBeLessThanOrEqual(1e-6)
  }
  console.log('[team-compare-tier-numbers]', sourceLabel, JSON.stringify(rows.map(row => ({
    tier: row.tier, damage: row.damage, dps: row.dps, battleTime: row.battleTime,
    deltaDamage: row.deltaDamage, deltaPct: row.deltaPct, actualInteractions: row.actualInteractions,
  }))))
}

/** 把一份现场差分重放回**独立场景**并读出该档伤害（展示层点开某一档时走的就是这条链） */
async function replayDamage(scene: PointScene): Promise<number> {
  return withAnalysisScenario(s => {
    restoreStateDelta(s.config, scene.base, scene.delta)
    return s.calc.teamTotalDamage.value
  })
}

describe('散点：一个点 = 一个金档 ⇒ 该点现场可重放（重放伤害逐位相等）', () => {
  it('★ 每个点都带现场差分，且重放伤害 ≡ 该点 damage；UI 现场不被污染', async () => {
    const { catalog } = await setupHarness([{ agentId: '1611' }, { agentId: '1141' }, { agentId: '1211' }], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'auto-1611-1141-1211')!
    const config = useConfigStore()
    const before = JSON.stringify(config.$state)
    const points = await withAnalysisScenario(s => computeTeamComparePoints(s, {
      presets: [preset],
      goldLevels: [0, 1, 2, 4],
      interactionLevel: 'manual',
      boss: FAKE_BOSS,
      phase: FAKE_PHASE,
      collectScenes: true,
    }))
    expect(points.length, '本队至少一个金档可查').toBeGreaterThan(0)
    const seen = new Set<string>()
    for (const [index, p] of points.entries()) {
      expect(p.scene, `${p.presetName} ${p.goldLabel} 必须带现场差分`).toBeTruthy()
      const replay = await replayDamage(p.scene!)
      expect(replay, `${p.presetName} ${p.goldCount}金：重放伤害必须与该点逐位相等`).toBe(p.damage)
      const identity: TeamComparePointIdentity = {
        kind: 'scatter', runId: 'scatter-replay-test', presetId: p.presetId, goldCount: p.goldCount,
      }
      const id = teamComparePointId(identity, 'manual')
      expect(seen.has(id), `点 ID 不得串：${id}`).toBe(false)
      seen.add(id)
      await exerciseRegisteredPoint(identity, p.scene!, p.damage)
      if (index === 0) await verifyTierReplay(preset, identity, p.scene!, `scatter:${p.presetId}:${p.goldCount}`, p.damage)
    }
    expect(JSON.stringify(config.$state), 'UI 现场必须逐字节不变（跑在独立场景上）').toBe(before)
  }, 600_000)

  it('缺省不采现场 ⇒ 零开销且不带 scene（不许默认背着 2.1KB/点）', async () => {
    const { catalog } = await setupHarness([{ agentId: '1611' }, { agentId: '1141' }, { agentId: '1211' }], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'auto-1611-1141-1211')!
    const points = await withAnalysisScenario(s => computeTeamComparePoints(s, {
      presets: [preset], goldLevels: [0, 2], boss: FAKE_BOSS, phase: FAKE_PHASE,
    }))
    expect(points.length).toBeGreaterThan(0)
    for (const p of points) expect(p.scene).toBeUndefined()
  }, 600_000)
})

describe('难度曲线：逐点现场、注册与四档身份都可重放', () => {
  it('★ 每点重放 ≡ dmg；覆盖/恢复/注销隔离 UI；首点四档逐档误差 ≤1e-6', async () => {
    const { catalog, config } = await setupHarness([{ agentId: '1611' }, { agentId: '1141' }, { agentId: '1211' }], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'auto-1611-1141-1211')!
    const before = JSON.stringify(config.$state)
    const [row] = await withAnalysisScenario(s => computeDifficultyCurves(s, {
      presets: [preset], boss: FAKE_BOSS, phase: FAKE_PHASE, collectScenes: true,
    }))
    expect(row).toBeTruthy()
    const all = [...row!.ladder.points, ...row!.ladder.axisTruncated]
      .filter(p => typeof p.x === 'number' && Number.isFinite(p.x))
    expect(all.length, '至少要有可落图并可点选的曲线档').toBeGreaterThan(0)
    const seen = new Set<string>()
    for (const [index, p] of all.entries()) {
      expect(p.scene, `${p.point} 档必须带 scene`).toBeTruthy()
      expect(await replayDamage(p.scene!), `${p.point}：重放必须等于本点 dmg`).toBe(p.dmg)
      const identity: TeamComparePointIdentity = {
        kind: 'curve', runId: 'curve-replay-test', laneKey: laneKeyOf(row!.presetId, row!.periodKey),
        point: p.point, cost: p.x!,
      }
      const id = teamComparePointId(identity, 'manual')
      expect(seen.has(id), `曲线点 ID 不得串：${id}`).toBe(false)
      seen.add(id)
      await exerciseRegisteredPoint(identity, p.scene!, p.dmg)
      if (index === 0) await verifyTierReplay(preset, identity, p.scene!, `curve:${row!.presetId}:${p.point}`, p.dmg)
    }
    expect(JSON.stringify(config.$state), '曲线点选/四档/局部覆盖均不得污染 UI store').toBe(before)
  }, 900_000)
})

describe('选第三人：一名候选 = 一档整队 ⇒ 该候选现场可重放', () => {
  it('★ 每名候选都带现场差分，且重放伤害 ≡ 该候选行 damage', async () => {
    const { catalog } = await setupHarness([{ agentId: '1371' }, { agentId: '1451' }, { agentId: '1481' }])
    await catalog.loadBuildRecommendations()
    const res = await withAnalysisScenario(s => computeSlotSweepPoints(s, {
      slot: 1, fixed: ['1371', '1451'], boss: FAKE_BOSS, phase: FAKE_PHASE, budget: 6,
      candidateIds: ['1481', '1571', '1021'], collectScenes: true,
    }))
    expect(res.points.length).toBeGreaterThan(0)
    for (const p of res.points) {
      expect(p.scene, `${p.candidateName} 必须带现场差分`).toBeTruthy()
      expect(await replayDamage(p.scene!), `${p.candidateName}：重放伤害必须与该候选行逐位相等`).toBe(p.damage)
    }
  }, 900_000)
})
