import { describe, expect, it } from 'vitest'
import type { SkillExecution } from '@/types/resource'
import { buildMoveReleaseLedger, type MoveReleaseResource } from '@/composables/resourceCalc/moveReleaseLedger'
import {
  adaptReplayObservedMoveReleases,
  buildReplayMoveReleaseLedgers,
  enrichReplayOwnerEvidence,
  REPLAY_MOVE_RELEASE_FIXED_HEAD,
  type ReplayMoveReleaseConfig,
  type ReplayMoveReleasePackage,
} from '@/composables/replayMoveReleaseLedger'

function execution(count = 8): SkillExecution {
  return {
    moveId: '1481013',
    moveName: 'display-name-is-not-an-id',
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
  }
}

function resource(): MoveReleaseResource {
  return {
    characters: [{
      slot: 0,
      agentId: '1481',
      executions: [execution()],
      exSpecialCount: 8,
      exSpecialMoveId: '1481013',
      ultimateCount: 0,
      chainCountTotal: 0,
      giftUltimateCount: 0,
      giftChain: 0,
    }],
    truncationCuts: [],
  }
}

function config(): ReplayMoveReleaseConfig {
  return {
    EnemyConfig: {
      damageResistances: {
        physical: { value: -35, source: 'modeled', assumption: 'fixture-resistance', affectedRows: 12 },
      },
      stunResistances: {
        physical: { value: 0, source: 'modeled', assumption: 'fixture-stun', affectedRows: 12 },
      },
      anomalyResistances: {
        physical: { value: null, source: 'unknown', note: 'not-logged' },
      },
    },
    GlobalBuffRow: [],
    CharacterConfig: [{
      slot: 0,
      agentId: '1481',
      cinemaLevel: 2,
      potentialLevel: null,
      potentialEnabled: false,
      wEngineId: '14148',
      wEngineModLevel: 1,
      driveDisc: {
        fourPieceSetId: '33200',
        twoPieceSetId: '33400',
        mainStats: { 4: 'critRate', 5: 'physicalDmg', 6: 'energyRegen' },
        subStatAllocation: {},
      },
    }],
    replayDiagnostics: {
      teamOrder: { value: ['1481'], source: 'user-confirmed fixture', note: 'slot evidence' },
    },
  } as ReplayMoveReleaseConfig
}

function replay(patch: Partial<ReplayMoveReleasePackage> = {}): ReplayMoveReleasePackage {
  return {
    format: 'calculator-replay/1',
    interactions: {
      battle: 'fixture Battle 27',
      teamOrder: [{ order: 0, member: 'Dialyn', agentId: '1481', source: 'observed' }],
    },
    hits: [],
    summary: { actionCounts: {} },
    ...patch,
  }
}

const damageRows = [
  {
    id: 'liuyin-ex-1481013-stun', slot: 0, agentId: '1481', type: '直伤', name: 'custom-stun',
    count: 2, totalDamage: 500, perDamage: 250, multiplierPct: 100, formula: 'engine-formula',
  },
  {
    id: 'liuyin-ex-1481013-nonstun', slot: 0, agentId: '1481', type: '直伤', name: 'custom-nonstun',
    count: 6, totalDamage: 1500, perDamage: 250, multiplierPct: 100, formula: 'engine-formula',
  },
]

function build(pack: ReplayMoveReleasePackage) {
  return buildReplayMoveReleaseLedgers({
    battleId: 'B27',
    config: config(),
    replay: pack,
    resource: resource(),
    damageRows,
  })
}

describe('replayMoveReleaseLedger 纯适配器', () => {
  it('observed 只取 actionCounts 释放数，hits 仅补充 rowCall/hit/damage，且不等于 predicted', () => {
    const pair = build(replay({
      summary: { actionCounts: { 'Dialyn|EX Special Attack|1481013': 6 } },
      hits: [
        { attacker: 'Dialyn', damage_owner_id: null, skill_id: 1481013, damage_final: 1000000, hit_split: 3 },
        { attacker: 'Dialyn', damage_owner_id: null, skill_id: 1481013, damage_final: 863715, hit_split: 3.00006 },
      ],
    }))
    const entry = pair.observed.entries[0]!
    expect(pair.predicted.entries[0]!.counts.final.value).toBe(8)
    expect(entry.predictedCounts?.final.value).toBe(8)
    expect(entry.counts.final).toMatchObject({ status: 'known', value: 6 })
    expect(entry.observed?.count).toBeCloseTo(6.00006, 10)
    expect(entry.observed).toMatchObject({
      countUnit: 'rowCall',
      damage: 1863715,
      perHitDamage: 931857.5,
    })
    expect(entry.observed?.perReleaseDamage).toBeCloseTo(1863715 / 6, 10)
    expect(entry.counts.final.value).not.toBe(entry.predictedCounts?.final.value)
    expect(pair.observedReleases[0]!.source).toContain('summary.actionCounts')
    expect(pair.observedReleases[0]!.source).toContain('raw-attacker:owner-all-empty')
  })

  it('缺 releaseCount 时 unknown 不回填 predicted，也不把 unknown 当 0', () => {
    const pair = build(replay({
      summary: { actionCounts: {} },
      hits: [{ attacker: 'Dialyn', damage_owner_id: null, skill_id: 1481013, damage_final: 500, hit_split: 2 }],
    }))
    const entry = pair.observed.entries[0]!
    expect(entry.counts.final).toMatchObject({ status: 'unknown', value: null })
    expect(entry.predictedCounts?.final.value).toBe(8)
    expect(entry.observed).toMatchObject({ count: 2, countUnit: 'rowCall', damage: 500 })
    expect(entry.counts.final.value).not.toBe(0)
  })

  it('null moveId 各自保留，不按 category/name 合并', () => {
    const pair = build(replay({
      summary: { actionCounts: {
        'Dialyn|ultimate|unknown': 1,
        'Dialyn|EX Special Attack|unknown': 3,
      } },
    }))
    const nullRows = pair.observed.entries.filter(entry => entry.moveId === null)
    expect(nullRows).toHaveLength(2)
    expect(nullRows.map(entry => entry.counts.final.value).sort()).toEqual([1, 3])
    expect(new Set(nullRows.map(entry => entry.releaseId)).size).toBe(2)
    expect(nullRows.every(entry => entry.releaseKind === 'observedOnly')).toBe(true)
  })

  it('同一 builder 保留自定义、融合与赠送行结构', () => {
    const pair = buildReplayMoveReleaseLedgers({
      battleId: 'B43',
      config: config(),
      replay: replay(),
      resource: {
        characters: [
          ...resource().characters,
          {
            slot: 1,
            agentId: '1491',
            executions: [{
              ...execution(2),
              moveId: '1491007',
              category: 'special',
              source: 'gift',
            }],
            exSpecialCount: 2,
            exSpecialMoveId: '1491007',
            giftChain: 1,
          },
        ],
        truncationCuts: [],
      },
      damageRows,
    })
    const custom = pair.observed.entries.find(entry => entry.moveId === '1481013')!
    const giftFusion = pair.observed.entries.find(entry => entry.moveId === '1491007')!
    expect(custom.damage.mapping.kind).toBe('module-extra-direct')
    expect(giftFusion).toMatchObject({
      variant: 'gift',
      fusion: { source: 'moveFusions' },
      predictedCounts: { final: { value: 2 } },
    })
    expect(giftFusion.fusion?.terms).toEqual([
      { moveId: '1491007', count: 1 },
      { moveId: '1491018', count: 1 },
    ])
  })

  it('B43 Ye AddedAttackDelta 独立成 event，其它 null 不共用 eventId', () => {
    const cfg = config()
    cfg.CharacterConfig[0]!.agentId = '1431'
    cfg.replayDiagnostics!.teamOrder!.value = ['1431']
    const yeHit = (moveId: number | null, damage: number, time: number, added = false) => ({
      attacker: 'Ye Shunguang',
      damage_owner_id: '1431',
      moveId,
      skill_id: moveId,
      damage_final: damage,
      hit_split: moveId === null ? 0 : 1,
      time_s: time,
      added_damage: added ? 6390.7998 : null,
      other_modifiers: added ? 'AddedAttackDelta=6390.7998' : null,
    })
    const releases = adaptReplayObservedMoveReleases({
      battleId: 'B43',
      config: cfg,
      replay: replay({
        interactions: { teamOrder: [{ member: 'Ye Shunguang', agentId: '1431', source: 'observed' }] },
        hits: [
          yeHit(1431013, 0, 17.4),
          yeHit(null, 42043, 17.449, true),
          yeHit(null, 7, 18, false),
          yeHit(1431033, 0, 27.3),
          yeHit(null, 43960, 27.327, true),
        ],
      }),
    })
    const event = releases.find(row => row.eventId === 'ye_unmapped_added_attack')!
    expect(event).toMatchObject({
      agentId: '1431', moveId: null, rawSkillId: null,
      count: 2, countUnit: 'rowCall', releaseCount: null, hitCount: 2, damage: 86003,
    })
    expect(event.source).toContain('1431013@17.449')
    expect(event.source).toContain('1431033@27.327')
    expect(releases.filter(row => row.moveId === null && !row.eventId)).toHaveLength(1)
  })

  it('owner全空也不把enemy伤害借attacker并入角色release', () => {
    const cfg = config()
    cfg.CharacterConfig[0]!.agentId = '1491'
    cfg.replayDiagnostics!.teamOrder!.value = ['1491']
    const pack = replay({
      interactions: { teamOrder: [{ member: 'Sunna', agentId: '1491', source: 'observed' }] },
      summary: { actionCounts: { 'Sunna|EX Special Attack|1491005': 35 } },
      hits: [{
        time_s: 14.759, attacker: 'Sunna', damage_owner_id: null, damage_owner_kind: 'unknown',
        skill_id: 1491005, damage_final: 496344, hit_split: 1,
      }],
    })
    const enriched = enrichReplayOwnerEvidence(pack, [{
      time_s: 14.759, attacker: 'Sunna', damage_owner_kind: 'enemy',
      skill_id: 1491005, damage_final: 496344, hit_split: 1,
    }], { packSource: 'inline-pack', rawSource: 'inline-raw' })
    expect(pack.hits?.[0]?.damage_owner_kind).toBe('unknown')
    expect(enriched.hits?.[0]?.damage_owner_kind).toBe('enemy')
    expect(enriched.ownerEvidence).toMatchObject({ matchedRows: 1, packSource: 'inline-pack', rawSource: 'inline-raw' })
    const pair = buildReplayMoveReleaseLedgers({
      battleId: 'B27',
      config: cfg,
      replay: enriched,
      resource: {
        characters: [{
          slot: 0,
          agentId: '1491',
          executions: [{ ...execution(35), moveId: '1491005' }],
          exSpecialCount: 35,
          exSpecialMoveId: '1491005',
          giftChain: 0,
        }],
        truncationCuts: [],
      },
      damageRows: [],
    })
    const role = pair.observed.entries.find(entry => entry.agentId === '1491' && entry.moveId === '1491005')!
    const enemy = pair.observed.entries.find(entry => entry.agentId === null && entry.moveId === '1491005')!
    expect(role.counts.final).toMatchObject({ status: 'known', value: 35 })
    expect(role.observed?.damage).toBeNull()
    expect(enemy).toMatchObject({
      releaseKind: 'observedOnly', slot: null, agentId: null,
      counts: { final: { status: 'unknown', value: null } },
      observed: { count: 1, countUnit: 'rowCall', damage: 496344 },
    })
    expect(pair.observedReleases.find(row => row.agentId === '1491')?.releaseCount).toBe(35)
    expect(pair.observedReleases.find(row => row.agentId === null)?.releaseCount).toBeNull()
    expect(enemy.observed?.source).toContain('damage_owner_kind=enemy')
    expect(pair.configEvidence.sources.ownerEvidence).toContain('matchedRows=1')
    expect(pair.configEvidence.sources.ownerEvidence).toContain('pack=inline-pack')
    expect(pair.configEvidence.sources.ownerEvidence).toContain('raw=inline-raw')
  })

  it('owner证据长度或稳定身份不一致时fail loud', () => {
    const hit = { time_s: 1, skill_id: 1491005, damage_final: 10, attacker: 'Sunna', hit_split: 0.2 }
    const pack = replay({ hits: [hit] })
    const sources = { packSource: 'inline-pack', rawSource: 'inline-raw' }
    expect(() => enrichReplayOwnerEvidence(pack, [], sources)).toThrow('length mismatch: pack=1 raw=0')
    expect(() => enrichReplayOwnerEvidence(pack, [{ ...hit, damage_final: 11 }], sources))
      .toThrow('identity mismatch at row 0 field=damage_final')
    expect(() => enrichReplayOwnerEvidence(pack, [{ ...hit, attacker: 'not-the-same-row' }], sources))
      .toThrow('identity mismatch at row 0 field=attacker')
  })

  it('配置证据保留固定 HEAD、队伍、命座、抗性 provenance 与 raw-attacker 来源', () => {
    const pair = build(replay({
      hits: [{ attacker: 'Dialyn', damage_owner_id: null, skill_id: 1481013, damage_final: 1 }],
    }))
    const evidence = pair.configEvidence
    expect(evidence).toMatchObject({
      battleId: 'B27',
      head: REPLAY_MOVE_RELEASE_FIXED_HEAD,
      teamOrder: { status: 'known', value: ['1481'], source: expect.stringContaining('user-confirmed fixture') },
      cinemas: [{ slot: 0, agentId: '1481', level: { status: 'known', value: 2 } }],
    })
    expect(evidence.resistances['damage.physical']).toMatchObject({ status: 'known', value: -35 })
    expect(evidence.resistances['damage.physical']!.source).toContain('provenance=modeled')
    expect(evidence.resistances['damage.physical']!.source).toContain('affectedRows=12')
    expect(evidence.resistances['anomaly.physical']).toMatchObject({ status: 'unknown', value: null })
    expect(evidence.sources.ownerAttribution).toContain('raw-attacker fallback')
    expect(pair.predicted.entries[0]!.damage.mapping.kind).toBe('module-extra-direct')
    expect(pair.predicted.entries[0]!.damage.attributeRegion).toBe(250)
  })

  it('keeps 1431025 self/gift aggregate observed evidence once with every cast instance', () => {
    const base = resource()
    const self = { ...execution(2), moveId: '1431025', category: 'ultimate' as const }
    const gift = { ...execution(5), moveId: '1431025', category: 'ultimate' as const, source: 'gift' as const }
    const releases = adaptReplayObservedMoveReleases({
      battleId: 'B27',
      config: {
        ...config(),
        CharacterConfig: [{ ...config().CharacterConfig[0]!, agentId: '1431' }],
        replayDiagnostics: { teamOrder: { value: ['Ye Shunguang'], source: 'fixture' } },
      },
      replay: {
        interactions: { teamOrder: [{ member: 'Ye Shunguang', agentId: '1431' }] },
        summary: { actionCounts: { 'Ye Shunguang|Ultimate|1431025': 7 } },
        axis: {
          actionInstances: Array.from({ length: 7 }, (_, index) => ({
            instanceId: 'cast-' + (index + 1), category: 'Ultimate', owner: 'Ye Shunguang',
            moveId: 1431025, start_s: index + 1, end_s: index + 1.5,
          })),
        },
        hits: Array.from({ length: 7 }, () => ({
          attacker: 'Ye Shunguang', damage_owner_id: '1431', skill_id: 1431025,
          damage_final: 100, hit_split: 0,
        })),
      },
    })
    const ledger = buildMoveReleaseLedger({
      mode: 'observed',
      resource: {
        characters: [{
          ...base.characters[0]!,
          agentId: '1431', executions: [self, gift], exSpecialCount: 0, exSpecialMoveId: undefined,
          ultimateCount: 2, ultimateMoveId: '1431025', giftUltimateCount: 5,
        }],
        truncationCuts: [],
      },
      damageRows: [],
      observedReleases: releases,
      nonDamageReasons: { '1431025': 'fixture:association-only' },
    })
    expect(releases).toHaveLength(1)
    expect(releases[0]).toMatchObject({ slot: 0, agentId: '1431', moveId: '1431025', releaseCount: 7, association: 'aggregate' })
    expect(ledger.entries.map(entry => ({ kind: entry.releaseKind, moveId: entry.moveId, gaps: entry.gaps }))).toEqual([
      { kind: 'execution', moveId: '1431025', gaps: ['observed-aggregate:' + releases[0]!.releaseId] },
      { kind: 'execution', moveId: '1431025', gaps: ['observed-aggregate:' + releases[0]!.releaseId] },
      { kind: 'observedAggregate', moveId: '1431025', gaps: ['aggregated-across-engine-occurrences'] },
    ])
    const aggregate = ledger.entries.find(entry => entry.releaseKind === 'observedAggregate')!
    expect(aggregate.counts.final).toMatchObject({ status: 'known', value: 7, scope: 'observation' })
    expect(aggregate.observed).toMatchObject({ releaseCount: 7, hitCount: 7, count: 0, countUnit: 'rowCall', damage: 700 })
    expect(aggregate.observed?.instanceIds).toEqual(Array.from({ length: 7 }, (_, index) => 'cast-' + (index + 1)))
    expect(aggregate.observed?.engineReleaseIds).toEqual([
      'slot:0:move:1431025:occurrence:0', 'slot:0:move:1431025:occurrence:1',
    ])
    expect(ledger.entries.filter(entry => entry.counts.final.scope === 'observation')).toHaveLength(1)
    expect(ledger.entries.filter(entry => entry.releaseKind === 'execution').map(entry => entry.predictedCounts?.final.value)).toEqual([2, 5])
    expect(ledger.unassignedObservedReleases).toEqual([])
    expect(ledger.invariantViolations).toEqual([])
  })
})
