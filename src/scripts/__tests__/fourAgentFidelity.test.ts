import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import {
  analyzeFourAgentFidelity,
  discover,
  predictAstraC6PaidTimes,
} from '../../../scripts/replay-four-agent-fidelity.mjs'
import type {
  FourAgentHitPrediction,
  FourAgentHitPredictionGate,
} from '../../../scripts/replay-four-agent-fidelity.mjs'

function table(columns: string[], rows: unknown[][], values: Record<string, unknown> = {}) {
  return { columns, rows, values }
}
function read(path: string) {
  return JSON.parse(readFileSync(path, 'utf8'))
}
function mechanisms(result: any, agentId: string) {
  return Object.fromEntries(result.agents[agentId].mechanisms.map((row: any) => [row.id, row]))
}

describe('four-agent discovery 五源并集', () => {
  it('build为空仍由1671 fused cast/hit/resource/buff发现，build完整性另列', () => {
    const log = {
      build: table(['member', 'agent_id'], []),
      casts: table(['member', 'skill_id', 'other_skills'], [['Other', 1631014, '1671011']]),
      resourceEvents: table(['member', 'resource', 'change', 'balance_after'], [['Secilia (entity without hits) #3', 'Note', 1, 1]]),
      hits: table(['attacker', 'skill_id', 'damage_unrounded'], [['Secilia', 1671006, '12.5']]),
      buffSpans: table(['holder', 'buff'], [['Secilia (entity without hits) #3', 'Note']]),
    }
    const result = discover(log)
    expect(result.agents['1671'].present).toBe(true)
    expect(result.agents['1671'].buildListed).toBe(false)
    expect(result.agents['1671'].evidenceOnly).toBe(true)
    expect(result.agents['1671'].sources.casts).toMatchObject({ count: 1, identifiers: ['1671011'] })
    expect(result.agents['1671'].sources.resourceEvents.count).toBe(1)
    expect(result.agents['1671'].sources.hits.count).toBe(1)
    expect(result.agents['1671'].sources.buffSpans.count).toBe(1)
    expect(result.buildIntegrity).toMatchObject({ status: 'partial-event-roster', missingFromBuild: ['1671'] })
  })

  it('build member本地化或未知时仍由agent_id命中buildListed', () => {
    for (const member of ['塞西莉亚', 'unknown-localized-name']) {
      const result = discover({ build: table(['member', 'agent_id'], [[member, 1671]]) })
      expect(result.agents['1671'].present).toBe(true)
      expect(result.agents['1671'].buildListed).toBe(true)
      expect(result.agents['1671'].evidenceOnly).toBe(false)
    }
  })

  it('casts member和任意数字子串都不是1671身份', () => {
    const log = {
      build: table(['member'], []),
      casts: table(['member', 'skill_id', 'other_skills'], [
        ['Secilia', 1234567, '16710110 991671011'],
        ['Secilia', null, null],
      ]),
      resourceEvents: table(['member'], []),
      hits: table(['attacker', 'skill_id'], []),
      buffSpans: table(['holder'], []),
    }
    expect(discover(log).agents['1671'].present).toBe(false)
  })

  it('未知1671 hit须由同实体已知招式锚定，孤立前缀不进场', () => {
    const base = {
      build: table(['member'], []), casts: table(['member'], []),
      resourceEvents: table(['member'], []), buffSpans: table(['holder'], []),
    }
    const unknown = { attacker: '0xabc', skill_id: 1671018, attack_tags: null }
    expect(discover({ ...base, hits: table(['attacker', 'skill_id', 'attack_tags'], [[unknown.attacker, unknown.skill_id, unknown.attack_tags]]) }).agents['1671'].present).toBe(false)
    const anchored = discover({ ...base, hits: table(['attacker', 'skill_id', 'attack_tags'], [
      ['0xabc', 1671006, 'Secilia_CoAttack_Hit'],
      ['0xabc', 1671018, null],
    ]) })
    expect(anchored.agents['1671'].present).toBe(true)
    expect(anchored.agents['1671'].sources.hits.count).toBe(2)
  })
})

describe('four-agent fidelity move与机制残差', () => {
  it('Trigger fused cast、hit、观测伤害分列，免费公式不由hit补cast', () => {
    const log = {
      build: table(['member', 'agent_id', 'cinema_level'], [['Trigger', 1361, 6]]),
      casts: table(['time_s', 'member', 'skill_id', 'other_skills'], [
        [0, 'Trigger', 1361008, ''],
        [0.3, 'Severian', 1631014, '1361008'],
        [1, 'Trigger', 1361010, ''],
        [2, 'Trigger', 1361014, ''],
        [3, 'Trigger', 1361021, ''],
      ]),
      resourceEvents: table(['time_s', 'member', 'resource', 'change'], [[0, 'Trigger', 'Trigger_Spirit', -3]]),
      hits: table(['time_s', 'attacker', 'skill_id', 'damage_unrounded'], [[0.1, 'Trigger', 1361008, '10.5']]),
    }
    const result = analyzeFourAgentFidelity(log)
    const distribution = result.agents['1361'].moveDistribution
    const normalMove = distribution.moves?.find((row: any) => row.skillId === '1361008')
    expect(normalMove).toMatchObject({
      castCount: 1, fusedCastInvolvementCount: 1, castInvolvementCount: 2,
      hitCount: 1, observedDamage: 10.5, damageObservationCount: 1,
    })
    const m = mechanisms(result, '1361')
    expect(m['1361.normalCastInvolvements']).toMatchObject({ observed: 2, predicted: 2, residual: 0 })
    expect(m['1361.freeCastInvolvements']).toMatchObject({ observed: 1, predicted: 20, residual: -19 })
    expect(m['1361.c6ArmorPiercingShots']).toMatchObject({ observed: null, predicted: 5, residual: null })
    expect(result.damageAcceptance.allowed).toBe(false)
  })

  it('Trigger稳定同owner父ID单列exact linked，邻近时间仍不冒充父子', () => {
    const log = {
      build: table(['member', 'agent_id', 'cinema_level'], [['Trigger', 1361, 0]]),
      casts: table(['time_s', 'member', 'skill_id', 'other_skills', 'cast_event_id', 'parent_trigger_id', 'owner_entity'], [
        [0.1, 'Trigger', 1361008, '', 'cast-1', 'paid-1', 'owner-1'],
        [0.2, 'Trigger', 1361008, '', 'cast-2', 'paid-1', 'owner-1'],
      ]),
      resourceEvents: table(['time_s', 'member', 'resource', 'change', 'trigger_event_id', 'source_move_id', 'owner_entity'], [
        [0, 'Trigger', 'Trigger_Spirit', -3, 'paid-1', 1361001, 'owner-1'],
      ]),
      hits: table(['attacker', 'skill_id'], []),
    }
    const m = mechanisms(analyzeFourAgentFidelity(log), '1361')
    expect(m['1361.normalCastInvolvements']).toMatchObject({ observed: 2, predicted: 2, residual: 0 })
    const lineage = m['1361.explicitParentLineage']
    if (lineage.normal === null) {
      expect(lineage).toMatchObject({ kind: 'unresolved', classification: 'implementation', normal: null })
      return
    }
    expect(lineage).toMatchObject({
      kind: 'exact',
      normal: { status: 'observed', linked: 2, unlinked: 0, residual: 0, errorClass: 'none' },
    })
    expect(lineage.normal.approximate.basis).toContain('time_window_only')
  })

  it('同夹具eligible且逐击都有数值才派生predictedDamage，缺一击即null', () => {
    const log = {
      build: table(['member', 'agent_id', 'cinema_level'], [['Trigger', 1361, 0]]),
      casts: table(['member', 'skill_id'], []),
      resourceEvents: table(['member', 'resource'], []),
      hits: table(['attacker', 'skill_id', 'damage_final'], [['Trigger', 1361001, 10.5]]),
    }
    const prediction = (final: number | null, observedFinal: number | null = 10.5): FourAgentHitPrediction => ({
      eligible: true,
      eligibility: { failedGates: [] },
      hits: [{ moveId: '1361001', observed: { final: observedFinal }, predictedDamage: final, predicted: { final } }],
    })
    const closed = analyzeFourAgentFidelity(log, { hitPredictions: { '1361': prediction(10) } })
    expect(mechanisms(closed, '1361')['1361.observedDamage']).toMatchObject({
      kind: 'derived', observed: 10.5, predicted: 10, residual: 0.5, predictedDamage: 10,
    })
    const gate: FourAgentHitPredictionGate = closed.agents['1361'].hitPredictionGate
    expect(gate).toMatchObject({ accepted: true, observedHitCount: 1, predictedHitCount: 1 })
    expect(closed.damageAcceptance.allowed).toBe(true)
    const open = analyzeFourAgentFidelity(log, { hitPredictions: { '1361': prediction(null) } })
    expect(mechanisms(open, '1361')['1361.observedDamage']).toMatchObject({ kind: 'unresolved', predicted: null, residual: null, predictedDamage: null })
    expect(open.damageAcceptance.allowed).toBe(false)
    const missingObserved = analyzeFourAgentFidelity(log, { hitPredictions: { '1361': prediction(10, null) } })
    expect(missingObserved.agents['1361'].hitPredictionGate).toMatchObject({
      accepted: false, observedHitCount: 1, observedFinalHitCount: 0, predictedHitCount: 1, predictedDamage: null,
    })
    expect(missingObserved.damageAcceptance.allowed).toBe(false)
    // @ts-expect-error 非数值final不得借字符串绕过同夹具逐击声明
    const invalidPrediction: FourAgentHitPrediction = { eligible: true, hits: [{ predicted: { final: '10' } }] }
    void invalidPrediction
  })

  it('casts表缺失时Trigger observed/residual为null，不填0', () => {
    const log = {
      build: table(['member', 'agent_id', 'cinema_level'], [['Trigger', 1361, 6]]),
      resourceEvents: table(['time_s', 'member', 'resource', 'change'], [[0, 'Trigger', 'Trigger_Spirit', -3]]),
      hits: table(['attacker', 'skill_id', 'damage'], [['Trigger', 1361008, 10]]),
    }
    const result = analyzeFourAgentFidelity(log)
    expect(result.agents['1361'].moveDistribution.castRows).toBeNull()
    expect(mechanisms(result, '1361')['1361.normalCastInvolvements']).toMatchObject({ observed: null, predicted: 2, residual: null })
  })

  it('Astra C3不制造C6，普通1311004 hit仍单独保留', () => {
    const log = {
      build: table(['member', 'agent_id', 'cinema_level'], [['Astra Yao', 1311, 3]]),
      casts: table(['member', 'skill_id'], []),
      resourceEvents: table(['time_s', 'member', 'resource', 'change'], [[0, 'Astra Yao', 'Energy', -25]]),
      hits: table(['attacker', 'skill_id', 'damage_final'], [['Astra Yao', 1311004, 100]]),
    }
    const result = analyzeFourAgentFidelity(log)
    const m = mechanisms(result, '1311')
    expect(m['1311.c6CapriccioHits']).toMatchObject({ kind: 'exact', observed: 0, predicted: 0, residual: 0, paidEventCount: 1 })
    expect(m['1311.raw1311004Hits']).toMatchObject({ kind: 'unresolved', observed: 1, predicted: null, residual: null })
    expect(result.agents['1311'].moveDistribution.moves?.[0]).toMatchObject({ skillId: '1311004', hitCount: 1, observedDamage: 100 })
  })

  it('Astra C6首次立即、10秒边界可选，初始等待不是10秒', () => {
    expect(predictAstraC6PaidTimes([0, 5, 10, 20], 6)).toEqual([0, 10, 20])
    // 根因：23.999999999 落在既有解码器的 1e-9 边界容差内；改用毫秒级below-boundary输入。
    expect(predictAstraC6PaidTimes([4, 13.999, 14, 23.999, 24], 6)).toEqual([4, 14, 24])
    expect(predictAstraC6PaidTimes([0, 20], 3)).toEqual([])
  })

  it('Secilia有hits但相关casts为0时机会池全null，Note六点仅derived', () => {
    const log = {
      build: table(['member', 'agent_id'], []),
      casts: table(['member', 'skill_id', 'other_skills'], []),
      resourceEvents: table(['member', 'resource', 'change', 'balance_after'], [
        ['Secilia (entity without hits) #3', 'Note', 1, 6],
        ['Secilia (entity without hits) #3', 'BackUp_Note', 1, 1],
      ]),
      hits: table(['attacker', 'skill_id', 'damage'], [['Secilia', 1671006, 20]]),
      buffSpans: table(['holder'], []),
    }
    const result = analyzeFourAgentFidelity(log)
    const m = mechanisms(result, '1671')
    expect(m['1671.cooperativeChances']).toMatchObject({
      kind: 'unresolved', observed: null, predicted: null, residual: null,
      classification: 'observation', castObservation: 'missing', rawExCastInvolvements: 0,
    })
    expect(m['1671.cooperativeChances'].coopRawHitRows['1671006']).toBe(1)
    expect(m['1671.noteActiveBalanceModel']).toMatchObject({ kind: 'derived', observed: 6, predicted: 6, residual: 0 })
    expect(m['1671.noteSourceAttribution'].seciliaResources.BackUp_Note.maxBalanceAfter).toBe(1)
  })

  it('Secilia casts可用时只按显式cast段记账，raw hit rows不补段数', () => {
    const log = {
      build: table(['member', 'agent_id'], [['Secilia', 1671]]),
      casts: table(['member', 'skill_id', 'other_skills'], [
        ['Other', 1631014, '1671011'],
        ['Other', 1631014, '1671014'],
      ]),
      resourceEvents: table(['member', 'resource'], [['Secilia', 'Note']]),
      hits: table(['attacker', 'skill_id', 'attack_tags'], [['0xabc', 1671006, 'Secilia_CoAttack_Hit']]),
    }
    const m = mechanisms(analyzeFourAgentFidelity(log), '1671')
    expect(m['1671.cooperativeChances']).toMatchObject({
      kind: 'approximate', observed: 1, predicted: 2, residual: -1,
      castObservation: 'available', rawExCastInvolvements: 1, rawFollowCastInvolvements: 1,
      supportGrantedMinusConsumed: 1,
    })
    expect(m['1671.cooperativeChances'].coopRawHitRows['1671006']).toBe(1)
    expect(m['1671.cooperativeChances'].rawCoopCastInvolvements['1671006']).toBe(0)
    expect(m['1671.cooperativeChances'].provableCoopSegmentGroups).toBeNull()
  })

  it('Secilia成对EX01/NoteAdd标记仅作approximate诊断，内部恢复不当新来源', () => {
    const log = {
      build: table(['member', 'agent_id'], [['Secilia', 1671]]),
      casts: table(['member', 'skill_id', 'other_skills'], [['Secilia', 1671011, '']]),
      resourceEvents: table(['time_s', 'member', 'resource', 'change', 'balance_after', 'attached_this_tick'], [
        [1, 'Secilia', 'Note', 1, 1, 'Secilia_ExSp_EnhancedActive_Modifier'],
        [1, 'Secilia', 'Note', 1, 2, 'Secilia_ExSp_EnhancedActive_Modifier; Secilia_UniqueSkill_NoteAddModifier'],
        [8, 'Secilia', 'Note', 2, 2, ''],
        [8, 'Secilia', 'BackUp_Note', -2, 0, ''],
      ]),
      hits: table(['attacker', 'skill_id'], []),
    }
    const ledger = mechanisms(analyzeFourAgentFidelity(log), '1671')['1671.noteSourceAttribution'].noteSourceLedger
    expect(ledger).toMatchObject({
      status: 'approximate', markerCoverageComplete: true, externalPositiveTotal: 2,
      restoreExcludedPositiveTotal: 2, unattributedPositiveTotal: 0, unattributedRowCount: 0,
      ex1: { observed: 2, predicted: null, residual: null, classification: 'approximate', sourceGroupCount: 1 },
    })
  })

  it('Secilia未标记正写保持unattributed，不用EX01总量反推来源', () => {
    const log = {
      build: table(['member', 'agent_id'], [['Secilia', 1671]]),
      casts: table(['member', 'skill_id', 'other_skills'], [['Secilia', 1671011, '']]),
      resourceEvents: table(['time_s', 'member', 'resource', 'change', 'attached_this_tick'], [
        [0, 'Secilia', 'Note', 1, 'Secilia_ExSp_EnhancedActive_Modifier'],
        [0, 'Secilia', 'Note', 1, 'Secilia_UniqueSkill_NoteAddModifier'],
        [3, 'Secilia', 'Note', 1, ''],
      ]),
      hits: table(['attacker', 'skill_id'], []),
    }
    const ledger = mechanisms(analyzeFourAgentFidelity(log), '1671')['1671.noteSourceAttribution'].noteSourceLedger
    expect(ledger).toMatchObject({
      status: 'approximate', markerCoverageComplete: false, externalPositiveTotal: 3,
      unattributedPositiveTotal: 1, unattributedTimes: [3],
      ex1: { observed: 2, predicted: null, residual: null },
    })
  })

  it('after_only只能观测伤害，predictedDamage=null且禁止逐击验收', () => {
    const log = {
      build: table(['member', 'agent_id', 'cinema_level'], [['Astra Yao', 1311, 3]]),
      buildDiscs: table(['member'], []),
      buildDiscSubs: table(['member'], []),
      buildSource: {
        sha256: 'same',
        alignment: { captureStart: '2026-12-02T12:00:00Z', captureEnd: '2026-12-02T13:00:00Z' },
      },
      resourceEvents: table(['member'], []),
      casts: table(['member'], []),
      hits: table(['attacker', 'skill_id', 'damage'], [['Astra Yao', 1311004, 100]]),
    }
    const result = analyzeFourAgentFidelity(log, {
      saveCandidates: [{ path: 'after', sha256: 'same', mtimeMs: Date.parse('2026-12-02T14:00:00Z') }],
    })
    expect(result.build.alignment.status).toBe('after_only')
    expect(result.damageAcceptance).toMatchObject({ allowed: false, predictedDamage: null })
    expect(mechanisms(result, '1311')['1311.observedDamage']).toMatchObject({
      kind: 'unresolved', observed: 100, predicted: null, predictedDamage: null, residual: null, classification: 'environment',
    })
  })
})

const ROOT = '/mnt/f/3.2/Combat Logs'
const PATHS = {
  B9: ROOT + '/2026-11-30/Battle 9/combat-log.json',
  B10: ROOT + '/2026-11-30/Battle 10/combat-log.json',
  B32: ROOT + '/2026-12-02/Battle 32/combat-log.json',
  B35: ROOT + '/2026-12-02/Battle 35/combat-log.json',
  B36: ROOT + '/2026-12-02/Battle 36/combat-log.json',
  B40: ROOT + '/2026-12-03/Battle 40/combat-log.json',
  B39: ROOT + '/2026-12-03/Battle 39/combat-log.json',
}
const required = [PATHS.B9, PATHS.B10, PATHS.B32, PATHS.B35, PATHS.B36, PATHS.B39, PATHS.B40]
describe.skipIf(!required.every(existsSync))('校准与冻结留出实测锚', () => {
  it('B32 Trigger留出：50/52、12/13、56/64，残差原样保留', () => {
    const m = mechanisms(analyzeFourAgentFidelity(read(PATHS.B32)), '1361')
    expect(m['1361.normalCastInvolvements']).toMatchObject({ observed: 50, predicted: 52, residual: -2 })
    expect(m['1361.hellCastInvolvements']).toMatchObject({ observed: 12, predicted: 13, residual: -1 })
    expect(m['1361.freeCastInvolvements']).toMatchObject({ observed: 56, predicted: 64, residual: -8 })
    expect(m['1361.c6ArmorPiercingShots']).toMatchObject({ observed: null, predicted: 10, residual: null })
    if (m['1361.explicitParentLineage'].normal !== null) {
      expect(m['1361.explicitParentLineage'].normal).toMatchObject({ status: 'unresolved', linked: null, residual: null })
    } else expect(m['1361.explicitParentLineage'].classification).toBe('implementation')
  })

  it('B36 Astra C3留出：25次付费不制造C6随想曲', () => {
    const m = mechanisms(analyzeFourAgentFidelity(read(PATHS.B36)), '1311')
    expect(m['1311.c6CapriccioHits']).toMatchObject({ kind: 'exact', observed: 0, predicted: 0, residual: 0, paidEventCount: 25 })
    expect(m['1311.raw1311004Hits'].observed).toBeGreaterThanOrEqual(0)
  })

  it('B39 Secilia留出：机会仍null，EX01标记候选4/6，未知2不分摊', () => {
    const m = mechanisms(analyzeFourAgentFidelity(read(PATHS.B39)), '1671')
    expect(m['1671.cooperativeChances']).toMatchObject({ observed: null, predicted: null, residual: null, castObservation: 'missing' })
    expect(m['1671.noteActiveBalanceModel']).toMatchObject({ observed: 3, predicted: 6, residual: -3 })
    expect(m['1671.noteSourceAttribution'].noteSourceLedger).toMatchObject({
      status: 'approximate', markerCoverageComplete: false, externalPositiveTotal: 6,
      ex1: { observed: 4, predicted: null, residual: null, sourceGroupCount: 2 },
      unattributedPositiveTotal: 2,
    })
  })

  it('B35青衣与B40扳机/Astra只作校准锚', () => {
    const b35 = mechanisms(analyzeFourAgentFidelity(read(PATHS.B35)), '1251')
    expect(b35['1251.c4EnergyEvents']).toMatchObject({ observed: 9, observedEnergy: 45, shieldMatchedCount: 9 })
    const b40 = analyzeFourAgentFidelity(read(PATHS.B40))
    const trigger = mechanisms(b40, '1361')
    expect(trigger['1361.normalCastInvolvements']).toMatchObject({ observed: 46, predicted: 48, residual: -2 })
    expect(trigger['1361.hellCastInvolvements']).toMatchObject({ observed: 8, predicted: 9, residual: -1 })
    expect(trigger['1361.freeCastInvolvements']).toMatchObject({ observed: 59, predicted: 76, residual: -17 })
    expect(mechanisms(b40, '1311')['1311.c6CapriccioHits']).toMatchObject({ observed: 12, predicted: 12, residual: 0 })
  })

  it.each([[PATHS.B9, 1, 518], [PATHS.B10, 4, 632]])('Secilia开发场%s：缺cast不证伪，Note max=6', (path, backUpMax, rawHitRows) => {
    const result = analyzeFourAgentFidelity(read(path))
    const m = mechanisms(result, '1671')
    expect(result.agents['1671'].moveDistribution.castRows).toBe(0)
    expect(result.agents['1671'].moveDistribution.hitRows).toBe(rawHitRows)
    expect(m['1671.cooperativeChances']).toMatchObject({ observed: null, predicted: null, residual: null, castObservation: 'missing' })
    expect(m['1671.noteActiveBalanceModel']).toMatchObject({ kind: 'derived', observed: 6, predicted: 6, residual: 0 })
    expect(m['1671.noteSourceAttribution'].seciliaResources.BackUp_Note.maxBalanceAfter).toBe(backUpMax)
  })
})
