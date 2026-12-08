import { describe, expect, it } from 'vitest'
import type { SkillExecution } from '@/types/resource'
import {
  buildMoveReleaseLedger,
  moveReleaseId,
  type MoveReleaseDamageRow,
  type MoveReleaseResource,
} from '@/composables/resourceCalc/moveReleaseLedger'

function exec(moveId: string, count = 1, patch: Partial<SkillExecution> = {}): SkillExecution {
  return {
    moveId,
    moveName: `irrelevant-${moveId}`,
    category: 'special',
    count,
    actionTime: 2,
    comboAlignRatio: 0.25,
    totalTime: count * 2,
    totalComboAlignTime: count * 0.5,
    comboAlignSource: 'fixed',
    energyConsume: 0,
    totalEnergyConsume: 0,
    damageMultiplier: 100,
    ...patch,
  }
}

function damage(id: string, moveId: string | undefined, count: number, totalDamage: number, patch: Partial<MoveReleaseDamageRow> = {}): MoveReleaseDamageRow {
  return {
    id,
    slot: 0,
    agentId: '1481',
    type: '直伤',
    name: 'display-name-is-not-an-id',
    count,
    totalDamage,
    perDamage: count > 0 ? totalDamage / count : 0,
    multiplierPct: 100,
    ...(moveId === undefined ? {} : { moveId }),
    ...patch,
  }
}

function resource(executions: SkillExecution[], patch: Partial<MoveReleaseResource['characters'][number]> = {}): MoveReleaseResource {
  return {
    characters: [{
      slot: 0,
      agentId: '1481',
      exSpecialCount: 8,
      ultimateCount: 1,
      chainCountTotal: 0,
      executions,
      freeChain: 0,
      giftUltimateCount: 0,
      giftChain: 0,
      ...patch,
    }],
    truncationCuts: [],
  }
}

describe('MoveReleaseLedger', () => {
  it('uses final executions and exact truncation rows without confusing hit and cast counts', () => {
    const row = exec('1481013', 6)
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: resource([row], { exSpecialCount: 8 }),
      damageRows: [damage('direct-0-1481013', '1481013', 6, 1200)],
    })
    const entry = ledger.entries[0]!
    expect(entry.releaseId).toBe(moveReleaseId(0, '1481013', 0))
    expect(entry.counts.supply).toMatchObject({ status: 'known', value: 8, source: 'predicted:exSpecialCount', scope: 'resourcePool' })
    expect(entry.counts.plan.status).toBe('unknown')
    expect(entry.counts.beforeTruncation.value).toBe(6)
    expect(entry.counts.final.value).toBe(6)
    expect(entry.countUnit).toBe('release')
    expect(entry.time.creditSeconds).toBe(3)
    expect(ledger.invariantViolations).toEqual([])
  })

  it('reads countBefore/countAfter from the same truncation source and rejects inversion', () => {
    const row = exec('1481013', 6)
    const input = {
      mode: 'predicted' as const,
      resource: {
        ...resource([row]),
        truncationCuts: [{ slot: 0, moveId: '1481013', moveName: 'wrong-name', countBefore: 8, countAfter: 6, cutSeconds: 2 }],
      },
      damageRows: [damage('direct-0-1481013', '1481013', 6, 1200)],
    }
    const ledger = buildMoveReleaseLedger(input)
    expect(ledger.entries[0]!.counts.beforeTruncation).toMatchObject({ value: 8, source: 'predicted:truncationCuts' })
    expect(ledger.entries[0]!.counts.final.value).toBe(6)
    const bad = buildMoveReleaseLedger({
      ...input,
      resource: { ...input.resource, truncationCuts: [{ ...input.resource.truncationCuts[0]!, countBefore: 5 }] },
    })
    expect(bad.invariantViolations).toContainEqual(expect.objectContaining({ code: 'COUNT_ORDER' }))
  })

  it('never backfills observed releases from predicted counts', () => {
    const row = exec('1481013', 8)
    const ledger = buildMoveReleaseLedger({
      mode: 'observed',
      resource: resource([row]),
      damageRows: [damage('liuyin-ex-1481013-nonstun', undefined, 8, 1600)],
      observedReleases: [{
        slot: 0,
        agentId: '1481',
        moveId: '1481013',
        count: null,
        damage: 1863715,
        countUnit: 'unknown',
        source: 'test:missing-cast-evidence',
      }],
    })
    const entry = ledger.entries[0]!
    expect(entry.counts.final).toMatchObject({ status: 'unknown', value: null })
    expect(entry.predictedCounts?.final.value).toBe(8)
    expect(entry.counts.supply.value).toBeNull()
    expect(entry.counts.plan.value).toBeNull()
    expect(entry.observed?.damage).toBe(1863715)
    expect(entry.damage.perReleaseDamage).toBe(200)
    expect(entry.damage.perHitDamage).toBeNull()
  })

  it('keeps same-move releases distinct and maps generic duplicate damage rows by occurrence', () => {
    const rows = [exec('1481009', 2), exec('1481009', 1)]
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: resource(rows),
      damageRows: [
        damage('direct-0-1481009', '1481009', 2, 200),
        damage('direct-0-1481009-1', '1481009', 1, 150),
      ],
    })
    expect(ledger.entries.map(e => e.releaseId)).toEqual([moveReleaseId(0, '1481009', 0), moveReleaseId(0, '1481009', 1)])
    expect(ledger.entries.map(e => e.damage.totalDamage)).toEqual([200, 150])
    expect(new Set(ledger.entries.map(e => e.releaseId)).size).toBe(2)
  })

  it('maps generic duplicate ordinals among damage-eligible rows, not all final rows', () => {
    const rows = [exec('1481009', 2, { damageMultiplier: 0 }), exec('1481009', 1, { damageMultiplier: 100 })]
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: resource(rows),
      damageRows: [damage('direct-0-1481009', '1481009', 1, 150)],
      nonDamageReasons: { '1481009': 'test:first-variant-is-utility-only' },
    })
    expect(ledger.entries.map(entry => entry.damage.totalDamage)).toEqual([0, 150])
    expect(ledger.entries[1]!.damage.damageRowIds).toEqual(['direct-0-1481009'])
    expect(ledger.unmappedDamageRowIds).toEqual([])
  })

  it('maps per-second basic rows and derives the attribute region per second, not per release', () => {
    const row = exec('basic_attack', 0, { totalTime: 4, totalComboAlignTime: 1, damageMultiplier: 50 })
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: resource([row]),
      damageRows: [damage('direct-0-basic_attack', 'basic_attack', 1, 400)],
    })
    expect(ledger.entries[0]).toMatchObject({
      countUnit: 'second',
      damage: { perSecondDamage: 100, perReleaseDamage: null, attributeRegion: 200, attributeRegionBasis: 'second' },
    })
    expect(ledger.unmappedDamageRowIds).toEqual([])
  })

  it('retains a truncation-only entry when the final execution was removed at after=0', () => {
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: {
        ...resource([]),
        truncationCuts: [{ slot: 0, moveId: '1481013', countBefore: 3, countAfter: 0, cutSeconds: 6 }],
      },
      damageRows: [],
    })
    expect(ledger.entries).toHaveLength(1)
    expect(ledger.entries[0]).toMatchObject({
      releaseKind: 'truncationOnly',
      moveId: '1481013',
      counts: { beforeTruncation: { value: 3 }, final: { value: 0 } },
      damage: { mapping: { status: 'nonDamage' }, totalDamage: 0 },
    })
    expect(ledger.invariantViolations).toEqual([])
  })

  it('never reissues a fusion/release id for duplicate truncation evidence', () => {
    const cuts = [
      { slot: 0, moveId: '1491007', countBefore: 2, countAfter: 0 },
      { slot: 0, moveId: '1491007', countBefore: 1, countAfter: 0 },
    ]
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: { ...resource([], { agentId: '1491' }), truncationCuts: cuts },
      damageRows: [],
    })
    expect(ledger.entries).toHaveLength(2)
    expect(new Set(ledger.entries.map(entry => entry.releaseId)).size).toBe(2)
    expect(new Set(ledger.entries.map(entry => entry.fusion?.id)).size).toBe(2)
    expect(ledger.invariantViolations).toEqual([])
  })

  it('does not turn observed hit counts into button releases', () => {
    const ledger = buildMoveReleaseLedger({
      mode: 'observed',
      resource: resource([exec('1481013', 8)]),
      damageRows: [damage('liuyin-ex-1481013-nonstun', undefined, 8, 1600)],
      observedReleases: [{ slot: 0, agentId: '1481', moveId: '1481013', count: 12, countUnit: 'hit', damage: 1200, source: 'test:hits-only' }],
    })
    expect(ledger.entries[0]!.counts.final.value).toBeNull()
    expect(ledger.entries[0]!.observed).toMatchObject({ count: 12, perHitDamage: 100, perReleaseDamage: null })
  })

  it('closes the B43 liuyin custom damage-id alias without using name or null identity', () => {
    const row = exec('1481013', 8)
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: resource([row]),
      damageRows: [
        damage('liuyin-ex-1481013-stun', undefined, 2, 500),
        damage('liuyin-ex-1481013-nonstun', undefined, 6, 1500),
      ],
    })
    expect(ledger.entries[0]!.damage.mapping).toMatchObject({ status: 'mapped', kind: 'module-extra-direct' })
    expect(ledger.entries[0]!.damage.damageRowIds).toEqual(['liuyin-ex-1481013-stun', 'liuyin-ex-1481013-nonstun'])
    expect(ledger.entries[0]!.damage.totalDamage).toBe(2000)
    expect(ledger.entries[0]!.damage.attributeRegion).toBe(250)
    expect(ledger.unmappedDamageRowIds).toEqual([])
  })

  it('keeps Liuyin replay redistribution at shared before-truncation pool scope', () => {
    const rows = [exec('1481011', 9), exec('1481012', 8), exec('1481013', 7)]
    const base = resource(rows, { exSpecialCount: 26 })
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: {
        ...base,
        truncationCuts: [
          { slot: 0, moveId: '1481012', countBefore: 9, countAfter: 8 },
          { slot: 0, moveId: '1481013', countBefore: 8, countAfter: 7 },
        ],
      },
      damageRows: [
        damage('liuyin-ex-1481011-nonstun', '1481011', 11, 1100),
        damage('liuyin-ex-1481012-nonstun', '1481012', 8, 800),
        damage('liuyin-ex-1481013-nonstun', '1481013', 7, 700),
      ],
    })
    expect(ledger.entries.map(entry => entry.damage.damageCount)).toEqual([11, 8, 7])
    expect(ledger.entries.map(entry => entry.counts.beforeTruncation.value)).toEqual([9, 9, 8])
    expect(ledger.entries.map(entry => entry.counts.final.value)).toEqual([9, 8, 7])
    expect(ledger.entries[0]!.damage.mapping.kind).toBe('module-extra-direct')
    expect(ledger.entries[0]!.damage.perReleaseDamage).toBe(100)
    expect(ledger.entries[0]!.gaps).toContain('damage-replay-count-kept-at-before-truncation-pool-scope')
    expect(ledger.invariantViolations).toEqual([])
  })

  it('still rejects a Liuyin replay when the shared pool total is not conserved', () => {
    const rows = [exec('1481011', 9), exec('1481012', 9), exec('1481013', 8)]
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: resource(rows, { exSpecialCount: 26 }),
      damageRows: [
        damage('liuyin-ex-1481011-nonstun', '1481011', 10, 1000),
        damage('liuyin-ex-1481012-nonstun', '1481012', 8, 800),
        damage('liuyin-ex-1481013-nonstun', '1481013', 7, 700),
      ],
    })
    expect(ledger.invariantViolations).toEqual([
      expect.objectContaining({ code: 'DAMAGE_COUNT_MISMATCH', releaseId: 'slot:0:move:1481011:occurrence:0' }),
    ])
    expect(ledger.invariantViolations[0]!.message).toContain('25')
    expect(ledger.invariantViolations[0]!.message).toContain('26')
  })

  it('preserves aggregate observed counts when several predicted occurrences make attribution ambiguous', () => {
    const ledger = buildMoveReleaseLedger({
      mode: 'observed',
      resource: resource([exec('1491007', 1), exec('1491007', 1)], { agentId: '1491' }),
      damageRows: [],
      nonDamageReasons: { '1491007': 'test:avoid-unrelated-mapping-gap' },
      observedReleases: [{ slot: 0, agentId: '1491', moveId: '1491007', releaseCount: 2, hitCount: 4, count: 4, countUnit: 'rowCall', damage: 200, source: 'summary.actionCounts' }],
    })
    expect(ledger.entries.filter(entry => entry.observed)).toEqual([])
    expect(ledger.unassignedObservedReleases).toEqual([expect.objectContaining({
      moveId: '1491007', status: 'ambiguous', releaseCount: 2, hitCount: 4, count: 4, countUnit: 'rowCall', damage: 200,
    })])
    expect(ledger.invariantViolations).toEqual([expect.objectContaining({ code: 'OBSERVED_ASSIGNMENT_AMBIGUOUS' })])
  })

  it('keeps agentId in structured observed matching when slot and moveId coincide', () => {
    const ledger = buildMoveReleaseLedger({
      mode: 'observed',
      resource: resource([exec('1481013', 1)], { agentId: '1481' }),
      damageRows: [],
      nonDamageReasons: { '1481013': 'test:identity-only' },
      observedReleases: [{ slot: 0, agentId: '1491', moveId: '1481013', count: 1, countUnit: 'release', damage: 0, source: 'test:wrong-agent' }],
    })
    expect(ledger.entries.find(entry => entry.releaseKind === 'execution')?.observed).toBeUndefined()
    expect(ledger.entries.find(entry => entry.releaseKind === 'observedOnly')).toMatchObject({ slot: 0, agentId: '1491', moveId: '1481013' })
  })

  it('emits observed-only rows for missing production releases such as 1431026', () => {
    const ledger = buildMoveReleaseLedger({
      mode: 'observed',
      resource: resource([], { agentId: '1431' }),
      damageRows: [],
      observedReleases: [{
        slot: 0,
        agentId: '1431',
        moveId: '1431026',
        count: 2,
        damage: 3691800,
        countUnit: 'release',
        source: 'test:B43.actionCounts',
      }],
    })
    expect(ledger.entries).toHaveLength(1)
    expect(ledger.entries[0]).toMatchObject({
      moveId: '1431026',
      releaseKind: 'observedOnly',
      counts: { final: { status: 'known', value: 2 } },
      observed: { perReleaseDamage: 1845900, perHitDamage: null },
    })
    expect(ledger.entries[0]!.gaps).toContain('missing-engine-execution')
    expect(ledger.entries[0]!.damage.mapping.status).toBe('unknown')
  })

  it('requires an explicit non-damage reason instead of defaulting missing damage to zero', () => {
    const row = exec('1491007', 3, { damageMultiplier: 0 })
    const missing = buildMoveReleaseLedger({ mode: 'predicted', resource: resource([row]), damageRows: [] })
    expect(missing.entries[0]!.damage.mapping.status).toBe('unmapped')
    expect(missing.entries[0]!.damage.totalDamage).toBeNull()
    expect(missing.invariantViolations).toContainEqual(expect.objectContaining({ code: 'DAMAGE_MAPPING_MISSING' }))

    const declared = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: resource([row]),
      damageRows: [],
      nonDamageReasons: { '1491007': 'test:utility-only-release' },
    })
    expect(declared.entries[0]!.damage.mapping).toMatchObject({ status: 'nonDamage', reason: 'test:utility-only-release' })
    expect(declared.invariantViolations).toEqual([])
  })

  it('registers liuyin attached damage as an explicit event, not an unmapped zero or button release', () => {
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: resource([]),
      damageRows: [damage('liuyin-ex-direct-0', undefined, 26, 5200, { multiplierPct: 130 })],
    })
    expect(ledger.unmappedDamageRowIds).toEqual([])
    expect(ledger.damageEvents).toHaveLength(1)
    expect(ledger.damageEvents[0]).toMatchObject({
      moveId: null,
      countUnit: 'unknown',
      counts: { final: { value: null } },
      damage: {
        mapping: { status: 'mapped', reason: '1481-additional-ability-previous-teammate-ex;causes=1481011,1481012,1481013' },
        totalDamage: 5200,
        perReleaseDamage: null,
        attributeRegion: 5200 / (26 * 130 / 100),
        attributeRegionBasis: 'damageEvent',
      },
    })
    expect(ledger.invariantViolations).toEqual([])
  })

  it('keeps Ye unresolved AddedAttackDelta as an independent observed event', () => {
    const ledger = buildMoveReleaseLedger({
      mode: 'observed',
      resource: resource([exec('1431013', 3)], { agentId: '1431' }),
      damageRows: [],
      nonDamageReasons: { '1431013': 'test:avoid-unrelated-mapping-gap' },
      observedReleases: [{
        slot: 0,
        agentId: '1431',
        moveId: null,
        rawSkillId: null,
        eventId: 'ye_unmapped_added_attack',
        count: 105,
        countUnit: 'rowCall',
        damage: 8121899,
        source: 'B43.AddedAttackDelta=6390.7998;hit_split=0;adjacent=1431013/1431033',
      }],
    })
    const event = ledger.entries.find(entry => entry.observed?.eventId === 'ye_unmapped_added_attack')
    expect(event).toMatchObject({
      moveId: null,
      counts: { final: { value: null } },
      observed: { rawSkillId: null, count: 105, damage: 8121899, perReleaseDamage: null },
      gaps: ['missing-engine-execution', 'unresolved-source-effect'],
    })
    expect(ledger.entries.find(entry => entry.moveId === '1431013')?.observed).toBeUndefined()
  })

  it('keeps unbound direct damage visible and never merges a null moveId by name', () => {
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: resource([exec('1481013', 1)]),
      damageRows: [
        damage('direct-0-1481013', '1481013', 1, 100),
        damage('mystery-id', undefined, 1, 999, { name: 'display-name-is-not-an-id' }),
      ],
    })
    expect(ledger.totalDamageReadout).toBe(1099)
    expect(ledger.unmappedDamageRowIds).toEqual(['mystery-id'])
    expect(ledger.invariantViolations).toContainEqual(expect.objectContaining({ code: 'DAMAGE_ROW_UNMAPPED', damageRowId: 'mystery-id' }))
  })

  it('takes fused terms from the shared fusion registry and issues distinct release ids', () => {
    const ledger = buildMoveReleaseLedger({
      mode: 'predicted',
      resource: resource([exec('1491007', 2), exec('1491007', 1)], { agentId: '1491' }),
      damageRows: [],
      nonDamageReasons: { '1491007': 'test:fusion-shape-only' },
    })
    expect(ledger.entries[0]!.fusion).toMatchObject({ source: 'moveFusions', terms: [{ moveId: '1491007', count: 1 }, { moveId: '1491018', count: 1 }] })
    expect(ledger.entries[0]!.fusion?.id).not.toBe(ledger.entries[1]!.fusion?.id)
  })
})
