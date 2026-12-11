/**
 * 防卫69057101：推荐专武迁移的引擎端判据，不是影画强度门。
 * 默认跑候选默认＝显式正式；SUN_WENGINE_HISTORY=1另读父提交原始快照，
 * 同一引擎另跑父版默认＝显式 v1，以及严格固定驱动盘的双音擎反事实。
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { applyBossRoom } from '@/composables/bossRoom'
import { useResourceCalc } from '@/composables/useResourceCalc'
import * as panelEngine from '@/core/panel'
import { setupHarness } from '@/test/harness'
import type { BossPreset, BossPresetFile, BossPresetPhase } from '@/types/bossPreset'
import type { BuildRecommendations, Catalog, DriveDiscConfig } from '@/types/catalog'

const PARENT = '1bae098d88ec4698dbfce9d9e87217965c1079c6'
const ZONE = '69057101'
const TEAMS = [['1101', '14110'], ['1211', '14121'], ['1031', '13103']] as const
const OWNERS = ['1601', '1661'] as const
const OLD = ['14160v1', '14166v1'] as const
const NEW = ['14160', '14166'] as const
const CINEMAS = [0, 1] as const
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const snapshot = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
let history: { catalog: Catalog; recs: BuildRecommendations } | undefined

function historicalInputs() {
  const read = <T,>(name: string): T => JSON.parse(execFileSync('git', ['show', PARENT + ':public/static/' + name], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  })) as T
  return history ??= { catalog: read<Catalog>('catalog.json'), recs: read<BuildRecommendations>('build-recommendations.json') }
}

//关卡 brief不是 bosses[] 的可直接部署项。HP/失衡阈值/防御/等级/固有卡来自该期 brief；
// brief 不含完整抗性/体型/失衡时间，固定与三队影画连续性探针相同的补齐口径。
function defenseRoom(file: BossPresetFile) {
  const view = file.phaseViews?.find(v => v.phaseId === '690571')
  const stage = view?.defense.find(s => s.zoneKey === ZONE)
  if (!view || !stage?.zoneKey || !stage.stageName || stage.stageNum === undefined || stage.monsterId !== '40013') {
    throw new Error('缺少防卫69057101 /40013 新生之结')
  }
  const damage = { physical: 0, fire: -20, ice: 40, electric: 0, ether: 0, wind: 0 }
  const buildup = { ...damage, ice: 20 }
  const phase: BossPresetPhase = {
    ...stage, zoneKey: stage.zoneKey, stageName: stage.stageName, stageNum: stage.stageNum,
    phaseId: view.phaseId, version: view.version, label: view.label, begin: view.begin, modeType: 'defense',
    bossAnomalyCoeff: stage.bossAnomalyCoeff ?? 1, layerBuffs: stage.bossBuffs,
    damageResistances: damage, stunResistances: buildup, anomalyResistances: buildup,
  }
  const boss: BossPreset = {
    id: stage.monsterId, name: stage.name, nameEn: '', aliases: [], icon: null, iconSource: null,
    isCriticalAssault: false, monster: { name: stage.name, stunVuln: 1.25, stunTime: 12 },
    defaults: { battleTime: 180, shieldCount: 0, energyShield: 0 }, phases: [phase],
  }
  return { boss, phase }
}

type Branch = 'parent' | 'candidate' | 'candidate+historical-weapons'
type Pair = typeof OLD | typeof NEW

async function measure(ally: string, allyWeapon: string, branch: Branch, ids: Pair, explicit: boolean, fixedDiscs?: DriveDiscConfig[]) {
  const { config, catalog } = await setupHarness([
    { agentId: OWNERS[0] }, { agentId: ally, cinemaLevel: 6 }, { agentId: OWNERS[1], cinemaLevel: 0 },
  ], { fixtures: 'product', productionBasicWeights: false })
  expect(await catalog.loadBuildRecommendations()).not.toBeNull()
  expect(catalog.catalog).not.toBeNull()
  if (branch === 'parent') {
    const parent = historicalInputs()
    catalog.catalog = snapshot(parent.catalog)
    catalog.buildRecommendations = snapshot(parent.recs)
  } else if (branch === 'candidate+historical-weapons') {
    const parent = historicalInputs()
    const historicalWeapons = OLD.map(id => {
      const weapon = parent.catalog.wEngines.find(w => w.id === id)
      if (!weapon) throw new Error('父版缺少音擎 ' + id)
      return weapon
    })
    const current = catalog.catalog!
    catalog.catalog = { ...current, wEngines: [...current.wEngines.filter(w => !OLD.some(id => id === w.id)), ...historicalWeapons] }
  }

  const { boss, phase } = defenseRoom(await catalog.loadBossPresets())
  applyBossRoom(config, boss, phase)
  for (const slot of [0, 1, 2]) expect(config.applyBuildRecommendationForSlot(slot)).toBe(true)
  config.setWEngine(1, allyWeapon)
  config.setWEngineModLevel(1, 5)
  for (const [i, slot] of ([0, 2] as const).entries()) {
    const id = ids[i]!
    if (explicit) config.setWEngine(slot, id)
    const equippedId = config.team[slot]!.wEngineId
    expect(equippedId, '推荐/显式装配应写入精确 ID').toBe(id)
    const weapon = catalog.wEnginesMap.get(equippedId)
    expect(weapon?.id, '目录不能把装配解析到其他 ID').toBe(id)
    expect(weapon?.ownerAgentId, '音擎 ' + id + '归属不符').toBe(OWNERS[i])
    expect(weapon?.specialty, '音擎 ' + id + ' 特化不符').toBe(catalog.getAgent(OWNERS[i]!)?.specialty)
    expect(config.team[slot]!.wEngineModLevel).toBe(1)
  }
  if (fixedDiscs) {
    for (const [slot, disc] of fixedDiscs.entries()) config.team[slot]!.driveDisc = snapshot(disc)
  }

  const discs = snapshot(config.team.map(c => c.driveDisc))
  const calc = useResourceCalc()
  const trace = vi.spyOn(panelEngine, 'calcPanel')
  try {
    const results = CINEMAS.map(cinema => {
      trace.mockClear()
      config.setCinemaLevel(0, cinema)
      const damage = calc.teamTotalDamage.value
      expect(Number.isFinite(damage) && damage > 0).toBe(true)
      const byAgent = [OWNERS[0], ally, OWNERS[1]]
      const consumed = byAgent.map(agentId => [...new Set(trace.mock.calls
        .filter(([agent]) => agent.id === agentId)
        .map(([, weapon]) => weapon?.id))])
      expect(consumed).toEqual([[ids[0]], [allyWeapon], [ids[1]]])
      const skillBonus = byAgent.map((_, slot) => panelEngine.panelAt(calc.panels.value, slot)?.skillLevelBonus)
      const fixedInputs = {
        phase, enemy: config.enemy, globalBuffs: config.globalBuffs,
        team: config.team.map(({ wEngineId: _id, ...c }) => c), skillBonus,
      }
      return { cinema, consumed: consumed.flat(), damage, skillBonus, fixedInputSha256: sha(fixedInputs) }
    })
    const weapons = [ids[0], allyWeapon, ids[1]].map(id => catalog.wEnginesMap.get(id))
    return {
      results, discs, damage: results.map(row => row.damage),
      actualInputSha256: sha({ results: results.map(({ damage: _damage, ...row }) => row), weapons, discs }),
    }
  } finally {
    trace.mockRestore()
  }
}

afterEach(() => vi.unstubAllGlobals())

it.each(TEAMS)('%s：候选推荐和显式正式专武的实际消费及队伤逐位一致', async (ally, allyWeapon) => {
  const recommended = await measure(ally, allyWeapon, 'candidate', NEW, false)
  const explicit = await measure(ally, allyWeapon, 'candidate', NEW, true)
  expect(recommended).toEqual(explicit)
})

const historyIt = process.env.SUN_WENGINE_HISTORY === '1' ? it : it.skip
historyIt.each(TEAMS)('%s：父版默认＝显式 v1，同候选引擎固定配装比较两代专武', async (ally, allyWeapon) => {
  const parentDefault = await measure(ally, allyWeapon, 'parent', OLD, false)
  const parentExplicit = await measure(ally, allyWeapon, 'parent', OLD, true)
  expect(parentDefault).toEqual(parentExplicit)
  const current = await measure(ally, allyWeapon, 'candidate', NEW, true)
  const oldWithSameDiscs = await measure(ally, allyWeapon, 'candidate+historical-weapons', OLD, true, current.discs)
  expect(oldWithSameDiscs.results.map(r => r.fixedInputSha256)).toEqual(current.results.map(r => r.fixedInputSha256))
  const percent = (after: number, before: number) => 100 * (after / before - 1)
  const gain = (pair: number[]) => percent(pair[1]!, pair[0]!)
  console.log('SUN_WENGINE_PAIR', JSON.stringify({
    zone: ZONE, ally, allyWeapon,
    parentDefault, oldWithSameDiscs, candidateExplicitAndDefault: current,
    sameNativeDiscs: sha(parentDefault.discs) === sha(current.discs),
    fixedPairDeltaPct: current.damage.map((v, i) => percent(v, oldWithSameDiscs.damage[i]!)),
    cinemaGainPct: { old: gain(oldWithSameDiscs.damage), new: gain(current.damage) },
    cinemaGainDeltaPp: gain(current.damage) - gain(oldWithSameDiscs.damage),
  }))
})
