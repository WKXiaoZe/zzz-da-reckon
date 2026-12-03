import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import {
  decodeSupportTable,
  deriveBuildEvidence,
  deriveSupportReplayEvidence,
  deriveYaojiayinReplayEvidence,
} from '../../../scripts/lib/support-replay-evidence.mjs'

function table(columns: string[], rows: unknown[][], values: Record<string, unknown> = {}) {
  return { columns, rows, values }
}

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
    expect(result.selectedEvents.map(row => row.paidTime)).toEqual([0, 10, 20])
    expect(result.matchedEventCount).toBe(3)
    expect(result.unmatchedHitTimes).toEqual([])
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
    expect(result.trigger.missingFreeShotCasts).toBe(17)
    expect(result.yaojiayin.c6Eligible).toBe(true)
    expect(result.yaojiayin.paidEventCount).toBe(27)
    expect(result.yaojiayin.selectedEventCount).toBe(12)
    expect(result.yaojiayin.capriccioHitCount).toBe(12)
    expect(result.yaojiayin.matchedEventCount).toBe(12)
    expect(result.yaojiayin.unmatchedHitTimes).toEqual([])
  })
})
