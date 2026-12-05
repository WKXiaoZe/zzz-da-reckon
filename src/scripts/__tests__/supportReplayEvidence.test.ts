import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import {
  decodeSupportTable,
  deriveBuildEvidence,
  deriveSeciliaReplayEvidence,
  deriveSeciliaReplayIdentity,
  deriveSupportReplayEvidence,
  deriveTriggerReplayEvidence,
  deriveYaojiayinReplayEvidence,
} from '../../../scripts/lib/support-replay-evidence.mjs'

function table(columns: string[], rows: unknown[][], values: Record<string, unknown> = {}) {
  return { columns, rows, values }
}

const resourceColumns = ['time_s', 'member', 'resource', 'change', 'balance_after']
const castColumns = ['time_s', 'member', 'skill_id', 'other_skills']

describe('support-replay-evidence 纯解码', () => {
  it('字典列只在非空数组时反查，空字典列保留原cell', () => {
    const rows = decodeSupportTable(table(['skill_id', 'other_skills'], [[0, 7], [1, 8]], {
      skill_id: [1361008, 1361020], other_skills: [],
    }))
    expect(rows).toEqual([{ skill_id: 1361008, other_skills: 7 }, { skill_id: 1361020, other_skills: 8 }])
  })

  it('存档夹证：前后同哈希才proven，只有战后同哈希必须after_only', () => {
    const log = {
      build: table(['member'], [['Qingyi']]),
      buildDiscs: table(['member'], Array.from({ length: 6 }, () => ['Qingyi'])),
      buildDiscSubs: table(['member'], Array.from({ length: 24 }, () => ['Qingyi'])),
      buildSource: { sha256: 'same', alignment: { captureStart: '2026-12-02T12:00:00Z', captureEnd: '2026-12-02T13:00:00Z' } },
    }
    const before = { path: 'before', sha256: 'same', mtimeMs: Date.parse('2026-12-02T11:00:00Z') }
    const after = { path: 'after', sha256: 'same', mtimeMs: Date.parse('2026-12-02T14:00:00Z') }
    const proven = deriveBuildEvidence(log, [before, after])
    expect(proven.contentState).toBe('restored')
    expect(proven.alignment.status).toBe('bracketed-identical')
    expect(proven.alignment.consistentWithBattle).toBe(true)
    const afterOnly = deriveBuildEvidence(log, [{ ...before, sha256: 'different' }, after])
    expect(afterOnly.alignment.status).toBe('after_only')
    expect(afterOnly.alignment.consistentWithBattle).toBe(false)
    expect(afterOnly.alignment.before?.matchesBuild).toBe(false)
    expect(afterOnly.alignment.after?.matchesBuild).toBe(true)
  })

  it('耀嘉音C6第一次付费即可选，后续严格按10秒CD并匹配动画后的命中', () => {
    const log = {
      resourceEvents: table(['time_s', 'member', 'resource', 'change'], [
        [0, 'Astra Yao', 'Energy', -25], [5, 'Astra Yao', 'Energy', -25],
        [10, 'Astra Yao', 'Energy', -25], [20, 'Astra Yao', 'Energy', -25],
      ]),
      hits: table(['time_s', 'skill_id', 'damage_owner_id'], [
        [2.25, 1311004, 1311], [12.25, 1311004, 1311], [22.25, 1311004, 1311],
      ]),
    }
    const result = deriveYaojiayinReplayEvidence(log)
    expect(result.paidEventCount).toBe(4)
    expect(result.selectedEvents?.map(row => row.paidTime)).toEqual([0, 10, 20])
    expect(result.matchedEventCount).toBe(3)
    expect(result.unmatchedHitTimes).toEqual([])
    expect(result.c6ReplayStatus).toBe('unresolved')
    expect(result.c6Ledger.derived.selectedEventCount).toBeNull()
  })

  it('耀嘉音C3不制造C6候选：原始hit保留而C6归属为0', () => {
    const result = deriveYaojiayinReplayEvidence({
      build: table(['member', 'agent_id', 'cinema_level'], [['Astra Yao', 1311, 3]]),
      resourceEvents: table(['time_s', 'member', 'resource', 'change'], [[0, 'Astra Yao', 'Energy', -25]]),
      hits: table(['time_s', 'skill_id', 'damage_owner_id'], [[1, 1311004, 1311]]),
    })
    expect(result.c3Eligible).toBe(true)
    expect(result.c6Eligible).toBe(false)
    expect(result.selectedEventCount).toBe(0)
    expect(result.c6Ledger.observed.raw1311004HitCount).toBe(1)
    expect(result.c6Ledger.observed.c6AttributedHitCount).toBe(0)
    expect(result.c6ReplayStatus).toBe('ineligible')
  })

  it('青衣C4事件与CD分账：实观候选、机会上限与10s压缩互不覆盖', () => {
    const times = [0, 5, 10, 20]
    const result = deriveSupportReplayEvidence({
      durationSeconds: 21,
      build: table(['member', 'agent_id', 'cinema_level'], [['Qingyi', 1251, 4]]),
      resourceEvents: table(['time_s', 'member', 'resource', 'change'], times.map(t => [t, 'Qingyi', 'Energy', 5])),
      buffSpans: table(['start_s', 'holder', 'buff'], times.map(t => [t, 'Qingyi', 'HPShieldModifier (Qingyi)'])),
    })
    expect(result.qingyi.c4EnergyEventCount).toBe(4)
    expect(result.qingyi.c4EnergyTotal).toBe(20)
    expect(result.qingyi.c4Ledger.derived.opportunityCap).toBe(3)
    expect(result.qingyi.c4Ledger.derived.cooldownSelectedTimes).toEqual([0, 10, 20])
    expect(result.qingyi.c4Ledger.derived.cooldownSuppressedTimes).toEqual([5])
    expect(result.qingyi.c4Ledger.derived.observedMinusOpportunity).toBe(1)
    expect(result.qingyi.mechanisms.observation.classification).toBe('exact')
  })

  it('扳机未知与缺表反例：未知命座不送C6五次，缺casts不填0', () => {
    const resourceEvents = table(['time_s', 'member', 'resource', 'change'], [
      [0, 'Trigger', 'Trigger_Spirit', -3], [1, 'Trigger', 'Trigger_Spirit', -25],
    ])
    const unknown = deriveTriggerReplayEvidence({
      build: table(['member'], []), resourceEvents, casts: table(castColumns, []),
    })
    expect(unknown.c6Eligible).toBeNull()
    expect(unknown.spiritSpent).toBe(28)
    expect(unknown.c6ShotCount).toBeNull()
    expect(unknown.expectedNormalShotCasts).toBe(2)
    expect(unknown.castLedgers.normal.signedResidual).toBe(2)
    const missingCasts = deriveTriggerReplayEvidence({ resourceEvents })
    expect(missingCasts.castTableStatus).toBe('unresolved')
    expect(missingCasts.normalCastInvolvements).toBeNull()
    expect(missingCasts.expectedNormalShotCasts).toBe(2)
    expect(missingCasts.missingNormalShotCasts).toBeNull()
    expect(missingCasts.freeGranted).toBeNull()
  })

  it('1671缺build身份反例：hits与Secilia资源仍识别，casts.member不冒充身份', () => {
    const log = {
      build: table(['member', 'agent_id'], []),
      hits: table(['time_s', 'skill_id', 'attacker_stats'], [[0, 1671011, null], [1, 16710110, null]]),
      resourceEvents: table(resourceColumns, [
        [0, 'Secilia (entity without hits) abc', 'Note', 1, 1],
        [1, 'SeciliaFake', 'Note', 1, 1],
      ]),
      casts: table(castColumns, [
        [0, 'Secilia impostor', 9999999, ''], [1, 'Secilia impostor', 1671999, ''],
        [2, 'Secilia impostor', 9999999, '16710110'],
      ]),
    }
    const identity = deriveSeciliaReplayIdentity(log)
    expect(identity.status).toBe('observed')
    expect(identity.buildObserved).toBe(false)
    expect(identity.member).toBeNull()
    expect(identity.hitEventCount).toBe(1)
    expect(identity.resourceEventCount).toBe(1)
    expect(identity.castEventCount).toBe(0)
    expect(identity.sources).toEqual(['hits', 'resourceEvents'])
    const evidence = deriveSeciliaReplayEvidence(log)
    expect(evidence.identity.status).toBe('observed')
    expect(evidence.resourceState.note.observed.finalBalance).toBe(1)
  })

  it('1671机会池与上限反例：按cast ID归集，消耗超过获得保留负残差', () => {
    const result = deriveSeciliaReplayEvidence({
      build: table(['member', 'agent_id'], [['DynamicBuildMember', 1671]]),
      casts: table(castColumns, [
        [0, 'not-member-identity', 1671011, ''], [1, 'not-member-identity', 1671011, ''],
        [2, 'not-member-identity', 1671012, ''], [3, 'not-member-identity', 9999999, '1671014'],
        [4, 'not-member-identity', 1671006, ''], [5, 'not-member-identity', 9999999, '1671007'],
        [6, 'not-member-identity', 1671008, ''], [7, 'not-member-identity', 1671009, ''],
        [8, 'not-member-identity', 1671025, ''],
      ]),
    })
    expect(result.opportunityPool.status).toBe('observed')
    expect(result.opportunityPool.castObservation).toBe('observed')
    expect(result.opportunityPool.observed.exCastCount).toBe(2)
    expect(result.opportunityPool.observed.ex2CastCount).toBe(1)
    expect(result.opportunityPool.observed.followCastCount).toBe(1)
    expect(result.opportunityPool.observed.coopSegmentCastCount).toBe(5)
    expect(result.opportunityPool.derived.chancePoolGranted).toBe(4)
    expect(result.opportunityPool.derived.chancePoolConsumed).toBe(6)
    expect(result.opportunityPool.derived.signedResidual).toBe(-2)
  })

  it('1671机会池与上限反例：casts缺表为unresolved而非0', () => {
    const result = deriveSeciliaReplayEvidence({
      hits: table(['time_s', 'skill_id'], [[0, 1671011]]),
      resourceEvents: table(resourceColumns, [[0, 'Secilia new entity', 'Note', 1, 1]]),
    })
    expect(result.identity.status).toBe('observed')
    expect(result.opportunityPool.status).toBe('unresolved')
    expect(result.opportunityPool.castObservation).toBe('table_missing')
    expect(result.opportunityPool.observed.exCastCount).toBeNull()
    expect(result.opportunityPool.observed.coopByMoveId['1671006']).toBeNull()
    expect(result.opportunityPool.derived.signedResidual).toBeNull()
  })

  it('1671机会池与上限反例：首次暂存前余额只是derived候选，不是硬上限', () => {
    const result = deriveSeciliaReplayEvidence({
      build: table(['member', 'agent_id'], [['Secilia', 1671]]),
      resourceEvents: table(resourceColumns, [
        [0, 'Secilia', 'Note', 1, 1],
        [1, 'Secilia', 'BackUp_Note', 1, 1],
        [2, 'Secilia', 'Note', 1, 2],
        [2, 'Secilia', 'BackUp_Note', -1, 0],
      ]),
    })
    expect(result.resourceState.derived.heldCapCandidate).toBe(1)
    expect(result.resourceState.note.observed.maxBalance).toBe(2)
    expect(result.resourceState.derived.hardCap).toBeNull()
    expect(result.resourceState.derived.stagedToHeldRestoreCount).toBe(1)
    expect(result.resourceState.derived.stagedToHeldRestoreAmount).toBe(1)
    expect(result.resourceState.note.derived.signedObservedMinusReplay).toBe(0)
    expect(result.resourceState.backUpNote.derived.signedObservedMinusReplay).toBe(0)
  })

  it('1671余额反例：balance_after偏离独立重放时保留+1残差', () => {
    const result = deriveSeciliaReplayEvidence({
      build: table(['member', 'agent_id'], [['Secilia', 1671]]),
      resourceEvents: table(resourceColumns, [
        [0, 'Secilia', 'Note', 1, 1], [1, 'Secilia', 'Note', 1, 3],
      ]),
    })
    expect(result.resourceState.note.derived.openingBalance).toBe(0)
    expect(result.resourceState.note.derived.expectedFinalBalance).toBe(2)
    expect(result.resourceState.note.observed.finalBalance).toBe(3)
    expect(result.resourceState.note.derived.balanceMismatchCount).toBe(1)
    expect(result.resourceState.note.derived.signedObservedMinusReplay).toBe(1)
    expect(result.preludeTiming.classification).toBe('unresolved')
    expect(result.preludeTiming.fiveSecondSource).toBeNull()
    expect(result.preludeTiming.eightSecondSource).toBeNull()
  })

  it('1671缺build身份：精确Secilia成员名保留，相似前缀不混入', () => {
    const result = deriveSeciliaReplayEvidence({
      resourceEvents: table(resourceColumns, [
        [0, 'Secilia', 'Note', 1, 1],
        [1, 'Secilia', 'BackUp_Note', 2, 2],
        [0, 'SeciliaOther', 'Note', 99, 99],
        [0, 'OtherSecilia', 'Note', 99, 99],
      ]),
      buffSpans: table(['time_s', 'holder'], [[0, 'Secilia'], [0, 'SeciliaOther']]),
    })
    expect(result.identity).toMatchObject({ status: 'observed', resourceEventCount: 2, eventMembers: ['Secilia'] })
    expect(result.resourceState.note.observed).toMatchObject({ eventCount: 1, finalBalance: 1 })
    expect(result.resourceState.backUpNote.observed).toMatchObject({ eventCount: 1, finalBalance: 2 })
  })

  it('1671缺build身份反例：没有任何多表事件时保持unknown而非全0', () => {
    const result = deriveSeciliaReplayEvidence({
      hits: table(['time_s', 'skill_id'], []),
      resourceEvents: table(resourceColumns, []),
      casts: table(castColumns, []),
    })
    expect(result.identity.status).toBe('unresolved')
    expect(result.opportunityPool.status).toBe('unresolved')
    expect(result.opportunityPool.observed.exCastCount).toBeNull()
    expect(result.opportunityPool.derived.signedResidual).toBeNull()
    expect(result.resourceState.status).toBe('unresolved')
    expect(result.resourceState.note.status).toBe('unresolved')
    expect(result.resourceState.note.observed.eventCount).toBeNull()
  })
})

const B9 = '/mnt/f/3.2/Combat Logs/2026-11-30/Battle 9/combat-log.json'
const B10 = '/mnt/f/3.2/Combat Logs/2026-11-30/Battle 10/combat-log.json'
describe.skipIf(!existsSync(B9) || !existsSync(B10))('1671校准实战锚（仅Battle9/10）', () => {
  it.each([
    { path: B9, hits: 518, noteEvents: 38, noteGain: 19, noteSpend: 19, noteFinal: 0, backUpEvents: 2, backUpMax: 1, restores: 1, restoreAmount: 1 },
    { path: B10, hits: 632, noteEvents: 47, noteGain: 29, noteSpend: 24, noteFinal: 5, backUpEvents: 14, backUpMax: 4, restores: 4, restoreAmount: 10 },
  ])('1671多表身份、空casts与Note/BackUp余额 $path', ({ path, hits, noteEvents, noteGain, noteSpend, noteFinal, backUpEvents, backUpMax, restores, restoreAmount }) => {
    const log = JSON.parse(readFileSync(path, 'utf8'))
    const result = deriveSupportReplayEvidence(log)
    expect(result.secilia.identity.status).toBe('observed')
    expect(result.secilia.identity.buildObserved).toBe(false)
    expect(result.secilia.identity.hitEventCount).toBe(hits)
    expect(result.secilia.identity.castEventCount).toBe(0)
    expect(result.secilia.opportunityPool.status).toBe('unresolved')
    expect(result.secilia.opportunityPool.castObservation).toBe('missing_for_present_agent')
    expect(result.secilia.opportunityPool.observed.exCastCount).toBeNull()
    expect(result.secilia.opportunityPool.derived.chancePoolGranted).toBeNull()
    expect(result.secilia.opportunityPool.derived.signedResidual).toBeNull()
    expect(result.secilia.mechanisms.opportunityPool.classification).toBe('unresolved')
    expect(result.secilia.resourceState.note.observed).toMatchObject({
      eventCount: noteEvents, gain: noteGain, spend: noteSpend, finalBalance: noteFinal, maxBalance: 6,
    })
    expect(result.secilia.resourceState.note.derived.signedObservedMinusReplay).toBe(0)
    expect(result.secilia.resourceState.note.derived.balanceMismatchCount).toBe(0)
    expect(result.secilia.resourceState.backUpNote.observed.eventCount).toBe(backUpEvents)
    expect(result.secilia.resourceState.backUpNote.observed.maxBalance).toBe(backUpMax)
    expect(result.secilia.resourceState.backUpNote.derived.signedObservedMinusReplay).toBe(0)
    expect(result.secilia.resourceState.derived.stagedToHeldRestoreCount).toBe(restores)
    expect(result.secilia.resourceState.derived.stagedToHeldRestoreAmount).toBe(restoreAmount)
    expect(result.secilia.resourceState.derived.heldCapCandidate).toBe(6)
    expect(result.secilia.resourceState.derived.hardCap).toBeNull()
    const agentHits = decodeSupportTable(log.hits).filter(row => String(row.skill_id).startsWith('1671'))
    expect(agentHits).toHaveLength(hits)
    expect(agentHits.every(row => row.attacker_stats == null)).toBe(true)
  })

  it('Battle9的after/build缺口不被1671事件身份覆盖', () => {
    const result = deriveSupportReplayEvidence(JSON.parse(readFileSync(B9, 'utf8')))
    expect(result.build.contentState).toBe('partial')
    expect(result.build.alignment.status).toBe('unproven')
    expect(result.secilia.identity.buildObserved).toBe(false)
    expect(result.secilia.identity.status).toBe('observed')
  })
})

const B35 = '/mnt/f/3.2/Combat Logs/2026-12-02/Battle 35/combat-log.json'
const B40 = '/mnt/f/3.2/Combat Logs/2026-12-03/Battle 40/combat-log.json'
describe.skipIf(!existsSync(B35) || !existsSync(B40))('辅助实战锚', () => {
  it('Battle35 青衣9次C4能量都能匹配同刻护盾事件，10次电压消耗另列', () => {
    const result = deriveSupportReplayEvidence(JSON.parse(readFileSync(B35, 'utf8')))
    expect(result.qingyi.c4Eligible).toBe(true)
    expect(result.qingyi.spiritSpendCount).toBe(10)
    expect(result.qingyi.c4EnergyEventCount).toBe(9)
    expect(result.qingyi.c4EnergyTotal).toBe(45)
    expect(result.qingyi.c4ShieldMatchedCount).toBe(9)
    expect(result.qingyi.c4UnmatchedEnergyTimes).toEqual([])
    expect(result.qingyi.c4Ledger.derived.opportunityCap).toBe(18)
    expect(result.qingyi.c4Ledger.derived.cooldownSelectedCount).toBe(9)
    expect(result.qingyi.c4Ledger.derived.cooldownSuppressedTimes).toEqual([])
    expect(result.qingyi.c4Ledger.derived.observedMinusOpportunity).toBe(-9)
    expect(result.yaojiayin.c6Eligible).toBe(false)
    expect(result.yaojiayin.paidEventCount).toBe(25)
    expect(result.yaojiayin.selectedEventCount).toBe(0)
    expect(result.build.contentState).toBe('restored')
    expect(result.build.alignment.status).toBe('unproven')
  })

  it('Battle40 扳机融合cast与缺失cast分列；耀嘉音27次付费选出12次随想曲', () => {
    const result = deriveSupportReplayEvidence(JSON.parse(readFileSync(B40, 'utf8')))
    expect(result.trigger.c6Eligible).toBe(true)
    expect(result.trigger.spiritSpent).toBe(117)
    expect(result.trigger.c6ShotCount).toBe(9)
    expect(result.trigger.paidNormalCount).toBe(24)
    expect(result.trigger.normalCastInvolvements).toBe(46)
    expect(result.trigger.expectedNormalShotCasts).toBe(48)
    expect(result.trigger.missingNormalShotCasts).toBe(2)
    expect(result.trigger.unmatchedPaidNormalTimes).toEqual([94.942])
    expect(result.trigger.unassignedNormalCastTimes).toEqual([])
    expect(result.trigger.paidHellCount).toBe(9)
    expect(result.trigger.hellCastInvolvements).toBe(8)
    expect(result.trigger.missingHellCasts).toBe(1)
    expect(result.trigger.hellTimingAssociation).toBe('unresolved_variable_delay')
    expect(result.trigger.freeGranted).toBe(38)
    expect(result.trigger.freeCastInvolvements).toBe(59)
    expect(result.trigger.expectedFreeShotCasts).toBe(76)
    expect(result.trigger.missingFreeShotCasts).toBe(17)
    expect(result.trigger.castLedgers.normal.signedResidual).toBe(2)
    expect(result.trigger.castLedgers.hell.signedResidual).toBe(1)
    expect(result.trigger.castLedgers.free.signedResidual).toBe(17)
    expect(result.yaojiayin.c6Eligible).toBe(true)
    expect(result.yaojiayin.paidEventCount).toBe(27)
    expect(result.yaojiayin.selectedEventCount).toBe(12)
    expect(result.yaojiayin.capriccioHitCount).toBe(12)
    expect(result.yaojiayin.matchedEventCount).toBe(12)
    expect(result.yaojiayin.unmatchedHitTimes).toEqual([])
  })
})
