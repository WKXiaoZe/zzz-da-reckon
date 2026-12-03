import { describe, expect, it } from 'vitest'
import { auditSingleHitReport } from '../../../scripts/lib/audit-added-damage-segments.mjs'
import type { HitState, RawHit, SingleHitGroup } from '../../../scripts/lib/audit-added-damage-segments.mjs'

const state = (crit: boolean): HitState => ({
  crit,
  stunned: false,
  stunMultiplier: null,
  effectiveDefense: 100,
  defMultiplier: 0.5,
  damageBonusMultiplier: 1,
  damageTakenMultiplier: 1,
  resistanceMultiplier: 1,
  finalMultiplier: 1,
  critMultiplier: crit ? 2 : null,
})

function hit(index: number, crit: boolean, added: number | null): RawHit {
  const tail = index % 2 === 1
  return {
    damage_owner_id: 1341,
    skill_id: 1341008,
    result_seq: 100 + index,
    time_s: 1 + index * 0.1,
    damage: tail ? 60 : 40,
    hit_split: tail ? 0.6 : 0.4,
    added_damage: tail ? added : null,
    crit: crit ? 'Yes' : 'No',
    during_stun: 'No',
    effective_def: 100,
    def_multiplier: 0.5,
    dmg_bonus_multiplier: 1,
    dmg_taken_multiplier: 1,
    res_multiplier: 1,
    final_multiplier: 1,
    crit_multiplier: crit ? 2 : null,
  }
}

function groupFor(rows: RawHit[], crit: boolean, open = false): SingleHitGroup {
  const damage = rows.reduce((total, row) => total + Number(row.damage), 0)
  const rowCalls = rows.reduce((total, row) => total + Number(row.hit_split), 0)
  const perDamage = open ? null : 100
  return {
    key: '1341|1341008|crit=' + crit,
    agentId: '1341',
    moveId: '1341008',
    state: state(crit),
    stateKey: JSON.stringify(state(crit)),
    n: rows.length,
    damage,
    rowCalls,
    enginePerRowCall: perDamage,
    ratio: perDamage === null ? null : perDamage / (damage / rowCalls),
    status: open ? 'systematic-open' : 'ok',
    gap: open ? 'engine-direct-row-count=0' : null,
  }
}

function fixture(mode: 'comparable' | 'cross-crit' | 'null-added', open = false, casts = 2) {
  const crits = mode === 'cross-crit' ? [false, true] : [false]
  const added = mode === 'null-added' ? null : 10
  const hits = Array.from({ length: casts * 2 }, (_, index) => hit(index, mode === 'cross-crit' && index % 2 === 1, added))
  const groups = crits.map(crit => groupFor(hits.filter(row => (row.crit === 'Yes') === crit), crit, open))
  return auditSingleHitReport({ report: { source: 'synthetic', groups }, raw: { hits } })
}

describe('added-damage-segments · 便携三分法', () => {
  it('有尾段但完整同 cast、同状态、同分母：added-but-comparable', () => {
    const audit = fixture('comparable')
    expect(audit.evidenceErrors).toEqual([])
    expect(audit.groups).toHaveLength(1)
    expect(audit.groups[0].classification).toBe('added-but-comparable')
    expect(audit.groups[0].windows).toHaveLength(2)
    expect(audit.groups[0].windows.every(window => window.fullSingleGroupCoverage)).toBe(true)
    expect(audit.groups[0].addedRows.map(row => row.addedDamage)).toEqual([10, 10])
  })

  it('同 cast 尾段跨 crit 且前段为严格子集：state-split-incomparable', () => {
    const audit = fixture('cross-crit')
    expect(audit.evidenceErrors).toEqual([])
    expect(audit.groups.map(group => group.classification)).toEqual(['state-split-incomparable', 'state-split-incomparable'])
    const front = audit.groups.find(group => !group.crit)!
    expect(front.hitSplit).toBeCloseTo(0.8)
    expect(front.crossStateTailEvidence).toHaveLength(2)
    expect(front.crossStateTailEvidence[0].addedTailRows[0].crit).toBe(true)
    expect(front.crossStateTailEvidence[0].addedTailRows[0].officialGroupPath).toBe('$.groups[1]')
    expect(front.resultPerDamageRange).toEqual({ min: 100, max: 100 })
  })

  it('added=null 不制造尾段候选：no-added', () => {
    const audit = fixture('null-added')
    expect(audit.evidenceErrors).toEqual([])
    expect(audit.groups[0].classification).toBe('no-added')
    expect(audit.groups[0].addedCandidate).toBe(false)
    expect(audit.groups[0].addedRows).toEqual([])
  })

  it('Σhit_split=1 且单状态但没有重复 canonical 窗，仍不单独晋升可比', () => {
    const audit = fixture('comparable', false, 1)
    expect(audit.groups[0].hitSplit).toBe(1)
    expect(audit.groups[0].moveStateCount).toBe(1)
    expect(audit.groups[0].classification).toBe('insufficient-evidence')
    expect(audit.groups[0].reasons).toContain('noncanonical-or-incomplete-window')
  })

  it('direct-row=0 即使有跨 crit 尾段也只留证据不足，不凑比值', () => {
    const audit = fixture('cross-crit', true)
    expect(audit.groups.map(group => group.classification)).toEqual(['insufficient-evidence', 'insufficient-evidence'])
    expect(audit.groups.every(group => group.reportedRatio === null && group.resultPerDamageRange.min === null)).toBe(true)
  })
})
