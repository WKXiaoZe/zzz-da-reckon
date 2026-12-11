/** 新生之结只在防卫期简览，不在 bosses[]。同队升命座时只改挽昼。 */
import { expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { applyBossRoom } from '@/composables/bossRoom'
import { useResourceCalc } from '@/composables/useResourceCalc'
import type { BossPreset, BossPresetFile, BossPresetPhase } from '@/types/bossPreset'

function defenseRoom(file: BossPresetFile) {
  const view = file.phaseViews?.find(v => v.phaseId === '690571')
  const stage = view?.defense.find(s => s.zoneKey === '69057101')
  if (!view || !stage?.zoneKey || !stage.stageName || stage.stageNum === undefined || stage.monsterId !== '40013') {
    throw new Error('缺少新生之结防卫房间69057101')
  }
  // 简览不含怪物本体抗性。40013 火弱、冰抗，所有电抗均为零。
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

async function measure(ally: string, engine: string) {
  const { config, catalog } = await setupHarness([
    { agentId: '1601' }, { agentId: ally, cinemaLevel: 6 }, { agentId: '1661', cinemaLevel: 0 },
  ], { recommendedBuild: true, fixtures: 'product' })
  const { boss, phase } = defenseRoom(await catalog.loadBossPresets())
  applyBossRoom(config, boss, phase)
  for (const [slot, id, rank] of [[0, '13021', 5], [1, engine, 5], [2, '13142', 1]] as const) {
    config.setWEngine(slot, id)
    config.setWEngineModLevel(slot, rank)
  }
  const calc = useResourceCalc()
  return [0, 1, 2].map(cinema => {
    config.setCinemaLevel(0, cinema)
    const key = ally + '/C' + cinema
    const pool = calc.stunPoolResult.value!
    const rows = calc.resourceResult.value!.characters.find(c => c.slot === 0)!.executions
    const count = (id: string) => rows.filter(r => r.moveId === id).reduce((n, r) => n + r.count, 0)
    const stack = calc.stackTraversalResult.value
    if (ally === '1101') expect(stack?.executed['0:1601015']?.count, key + ' 应实际执行聚锋轴').toBeGreaterThan(0)
    for (const id of ['1601015', '1601007']) {
      expect.soft(stack?.executed['0:' + id]?.count ?? 0, key + '轴多领 ' + id).toBeLessThanOrEqual(count(id))
    }
    const torch = calc.damagePoolRows.value.filter(r => r.slot === 0 && r.moveId === '1601007').reduce((n, r) => n + r.count, 0)
    expect.soft(torch, key + ' 零供给不能产生表内伤害').toBe(count('1601007'))
    const jufeng = count('1601015'), ultA = count('1601111')
    expect.soft(torch + ultA, key + '旗令超支').toBeLessThanOrEqual(jufeng)
    return {
      ally, cinema, stun: pool.stunCount, totalStun: pool.totalStunBuildUp, chain: pool.chainCountTotal,
      ex: count('1601106'), jufeng, ultA, torch, damage: calc.teamTotalDamage.value,
    }
  })
}

it('新生之结：三队逐级增益极差 <10 个百分点；珂蕾妲队 C1 +15~25% 且不丢失衡或永昼', async () => {
  const teams = []
  for (const [ally, engine] of [['1101', '14110'], ['1211', '14121'], ['1031', '13103']] as const) {
    teams.push(await measure(ally, engine))
  }
  if (process.env.PROBE_SUN_CINEMA === '1') console.log('SUN_CINEMA', JSON.stringify(teams.flat()))
  for (const level of [1, 2]) {
    const gains = teams.map(team => 100 * (team[level]!.damage / team[level - 1]!.damage - 1))
    expect.soft(Math.max(...gains) - Math.min(...gains), 'C' + level + ': ' + gains.join(', ')).toBeLessThan(10)
    if (level === 1) {
      expect.soft(gains[0]).toBeGreaterThanOrEqual(15)
      expect.soft(gains[0]).toBeLessThanOrEqual(25)
    }
  }
  const [c0, c1] = teams[0]!
  expect.soft(c1!.stun).toBeGreaterThanOrEqual(c0!.stun)
  expect.soft(c1!.chain).toBeGreaterThanOrEqual(c0!.chain)
  expect.soft(c1!.torch).toBeGreaterThanOrEqual(c0!.torch)
}, 120_000)
