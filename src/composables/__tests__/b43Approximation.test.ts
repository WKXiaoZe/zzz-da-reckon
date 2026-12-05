import { beforeAll, describe, expect, it } from 'vitest'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import {
  adaptRunReplay,
  applyRunReplayToConfigStore,
  assertRunReplayCalculatorReady,
  type RunReplayAdapterResult,
  type CalculatorReplayPackage,
} from '@/composables/runReplayAdapter'
import {
  buildReplayMoveReleaseLedgers,
  type ReplayMoveReleaseConfig,
  type ReplayMoveReleasePackage,
} from '@/composables/replayMoveReleaseLedger'
import { setupHarness } from '@/test/harness'
import rawFixture from './fixtures/b43Approximation.fixture.json'

type ExpectedMove = {
  agentId: string
  predictedBeforeTruncation: number
  predictedFinal: number
  predictedDamageCount: number
  predictedDamage: number
  damageRowIds: string[]
  perReleaseDamage: number | null
  attributeRegion: number | null
  multiplierPct: number | null
  observedRelease: number
  observedActionKey: string
  observedDamage: number | null
  observedPerRelease: number | null
}

type KnownDeviation = { id: string; [key: string]: any }

interface B43Fixture {
  schema: string
  intent: string
  provenance: {
    sourceHead: string
    isolatedBaselineHead: string
    raw: {
      sha256: string
      hitRows: number
      hitsDamage: number
      hpMax: number
      lastEnemyHpAfter: number
      hpDelta: number
    }
    pack: { configSha256: string; replaySha256: string }
    causeMatrix: { redProbeResultSha256: string }
  }
  config: ReplayMoveReleaseConfig
  replay: ReplayMoveReleasePackage
  expected: {
    actual: number
    engine: number
    residual: number
    errorPct: number
    maxAbsErrorPct: number
    poolSum: number
    overflowSeconds: number
    executions: number
    observedSummary: { entries: number; observedOnly: number; unmapped: number; violations: number }
    chainEventStates: string[]
    chainCountTotalOverride: number
    team: Array<Record<string, unknown>>
    enemy: Record<string, unknown>
    enemyOwned1491005Damage: number
    moves: Record<string, ExpectedMove>
  }
  knownDeviations: KnownDeviation[]
}

const fixture = rawFixture as unknown as B43Fixture
const MOVE_IDS = Object.keys(fixture.expected.moves)
const deviation = (id: string) => fixture.knownDeviations.find(row => row.id === id)!

async function runScenario() {
  return withAnalysisScenario(async scenario => {
    const replay = fixture.replay as unknown as CalculatorReplayPackage
    const adapted = adaptRunReplay(fixture.config, replay)
    assertRunReplayCalculatorReady(adapted)
    applyRunReplayToConfigStore(adapted, scenario.config)
    const resource = scenario.calc.damagePoolContext.value.adjustedResourceResult
    if (!resource) throw new Error('B43 adjusted resource result missing')
    const damageRows = scenario.calc.damagePoolRows.value
    const pair = buildReplayMoveReleaseLedgers({
      battleId: 'B43',
      config: fixture.config,
      replay: fixture.replay,
      resource,
      damageRows,
      head: fixture.provenance.sourceHead,
    })
    return {
      adapted,
      pair,
      engine: scenario.calc.teamTotalDamage.value,
      poolSum: damageRows.reduce((total, row) => total + Number(row.totalDamage ?? 0), 0),
      overflowSeconds: resource.overflowSeconds ?? 0,
      executions: resource.characters.reduce((total, character) => total + character.executions.length, 0),
      team: scenario.config.team.map(member => ({
        slot: member.slot,
        agentId: member.agentId,
        cinemaLevel: member.cinemaLevel,
        wEngineId: member.wEngineId,
        wEngineModLevel: member.wEngineModLevel,
        parryCount: member.parryCount,
        dodgeCounterCount: member.dodgeCounterCount,
        chainCountPerStun: member.chainCountPerStun,
        chainCountTotalOverride: member.chainCountTotalOverride ?? null,
        basicAttackTimeWeight: member.basicAttackTimeWeight,
        chainEventStates: member.chainEventStates ?? null,
      })),
      enemy: { ...scenario.config.enemy },
    }
  })
}

let snapshot: Awaited<ReturnType<typeof runScenario>> & { adapted: RunReplayAdapterResult }

beforeAll(async () => {
  await setupHarness([])
  snapshot = await runScenario()
})

function predictedEntries(moveId: string) {
  return snapshot.pair.predicted.entries.filter(entry => entry.moveId === moveId)
}

function predictedCount(moveId: string, field: 'beforeTruncation' | 'final'): number {
  return predictedEntries(moveId).reduce((total, entry) => total + Number(entry.counts[field].value ?? 0), 0)
}

function predictedDamageCount(moveId: string): number {
  return predictedEntries(moveId).reduce((total, entry) => total + Number(entry.damage.damageCount ?? 0), 0)
}

function predictedDamage(moveId: string): number {
  return predictedEntries(moveId).reduce((total, entry) => total + Number(entry.damage.totalDamage ?? 0), 0)
}

function oneNumber(values: Array<number | null>): number | null {
  const unique = [...new Set(values.filter((value): value is number => value !== null))]
  return unique.length === 1 ? unique[0]! : null
}

function predictedPerRelease(moveId: string): number | null {
  return oneNumber(predictedEntries(moveId).map(entry => entry.damage.perReleaseDamage))
}

function predictedAttributeRegion(moveId: string): number | null {
  return oneNumber(predictedEntries(moveId).map(entry => entry.damage.attributeRegion))
}

function predictedMultiplier(moveId: string): number | null {
  return oneNumber(predictedEntries(moveId).map(entry => entry.damage.multiplierPct))
}

function observedRelease(moveId: string, agentId: string) {
  const rows = snapshot.pair.observedReleases.filter(row => row.moveId === moveId
    && row.agentId === agentId && !row.eventId)
  expect(rows, moveId + ' 必须有唯一 observed actionCounts 行').toHaveLength(1)
  return rows[0]!
}

function observedPerRelease(moveId: string, agentId: string): number | null {
  const row = observedRelease(moveId, agentId)
  return row.damage !== null && row.releaseCount !== null && row.releaseCount !== undefined && row.releaseCount !== 0
    ? row.damage / row.releaseCount
    : null
}

describe('B43 用户批准的间接描述近似回归', () => {
  it('层0：原始 SHA、双证总伤、命座/队伍/敌人与 Chain 配置可追溯', () => {
    const raw = fixture.provenance.raw
    expect(raw.sha256).toBe('8f8a686f14cc143becb5a99516d96d8f08868a74a80b5be514eacda0491c8089')
    expect(fixture.provenance.pack.configSha256).toBe('8eebef8517158c3c4ddae0f1c196d19e14c46f00a088220c662b243136f7b0c6')
    expect(fixture.provenance.pack.replaySha256).toBe('db1462d6fb0d3b2b6f7294ba9d4de94dcb1771901fe6118d4475e6a215e4e21d')
    expect(fixture.provenance.causeMatrix.redProbeResultSha256).toBe('84046bbaaa12f13304bba7f1961b765527df19ae7e2301208651bbc19870f66d')
    const hits = fixture.replay.hits ?? []
    expect(hits).toHaveLength(raw.hitRows)
    expect(hits.reduce((total, hit) => total + Number(hit.damage_final ?? hit.damage ?? 0), 0)).toBe(raw.hitsDamage)
    expect(raw.hpMax - raw.lastEnemyHpAfter).toBe(raw.hpDelta)
    expect(raw.hitsDamage).toBe(fixture.expected.actual)
    expect(raw.hpDelta).toBe(fixture.expected.actual)

    expect(snapshot.team.map(member => [member.agentId, member.cinemaLevel])).toEqual([
      ['1431', 1], ['1481', 2], ['1491', 1],
    ])
    snapshot.team.forEach((member, index) => expect.soft(member, '配置层 slot=' + index).toMatchObject(fixture.expected.team[index]!))
    expect(snapshot.team[0]?.chainEventStates).toEqual(['mingxin', 'default', 'mingxin'])
    expect(snapshot.team[0]?.chainCountTotalOverride).toBe(3)
    expect(snapshot.enemy).toMatchObject(fixture.expected.enemy)
    expect(snapshot.adapted.enemy.anomalyResistances).toBeNull()
    expect(snapshot.adapted.inputGaps.join(' ')).toContain('enemy.anomaly.base')
  })

  it('层1/2：predicted final 与 observed actionCounts 分账，不伪造逐招等值', () => {
    for (const moveId of MOVE_IDS) {
      const expected = fixture.expected.moves[moveId]!
      const observed = observedRelease(moveId, expected.agentId)
      expect.soft(predictedCount(moveId, 'final'), moveId + ' predicted final release').toBe(expected.predictedFinal)
      expect.soft(observed.releaseCount, moveId + ' observed release: ' + expected.observedActionKey).toBe(expected.observedRelease)
      expect.soft(observed.source, moveId + ' release 来源').toContain('summary.actionCounts')
    }
  })

  it('层3：截断前后、物化行与映射违例独立回归', () => {
    for (const moveId of MOVE_IDS) {
      const expected = fixture.expected.moves[moveId]!
      expect.soft(predictedCount(moveId, 'beforeTruncation'), moveId + ' beforeTruncation').toBe(expected.predictedBeforeTruncation)
      expect.soft(predictedCount(moveId, 'final'), moveId + ' final').toBe(expected.predictedFinal)
      expect.soft(predictedDamageCount(moveId), moveId + ' damageCount（可与 final 不同）').toBe(expected.predictedDamageCount)
      expect.soft(predictedEntries(moveId).flatMap(entry => entry.damage.damageRowIds), moveId + ' damageRowIds')
        .toEqual(expected.damageRowIds)
    }
    expect(snapshot.executions).toBe(fixture.expected.executions)
    expect(snapshot.pair.observed.entries).toHaveLength(fixture.expected.observedSummary.entries)
    expect(snapshot.pair.observed.entries.filter(entry => entry.releaseKind === 'observedOnly'))
      .toHaveLength(fixture.expected.observedSummary.observedOnly)
    expect(snapshot.pair.observed.unmappedDamageRowIds).toHaveLength(fixture.expected.observedSummary.unmapped)
    expect(snapshot.pair.observed.invariantViolations).toHaveLength(fixture.expected.observedSummary.violations)
  })

  it('层4：逐招总伤、单发、倍率与属性区分别钉住，防止净额抵消', () => {
    for (const moveId of MOVE_IDS) {
      const expected = fixture.expected.moves[moveId]!
      expect.soft(predictedDamage(moveId), moveId + ' predicted totalDamage').toBeCloseTo(expected.predictedDamage, 6)
      const perRelease = predictedPerRelease(moveId)
      if (expected.perReleaseDamage === null) expect.soft(perRelease, moveId + ' predicted perRelease').toBeNull()
      else expect.soft(perRelease, moveId + ' predicted perRelease').toBeCloseTo(expected.perReleaseDamage, 6)
      const attributeRegion = predictedAttributeRegion(moveId)
      if (expected.attributeRegion === null) expect.soft(attributeRegion, moveId + ' attributeRegion').toBeNull()
      else expect.soft(attributeRegion, moveId + ' attributeRegion').toBeCloseTo(expected.attributeRegion, 6)
      const multiplier = predictedMultiplier(moveId)
      if (expected.multiplierPct === null) expect.soft(multiplier, moveId + ' multiplierPct').toBeNull()
      else expect.soft(multiplier, moveId + ' multiplierPct').toBeCloseTo(expected.multiplierPct, 6)

      const observed = observedRelease(moveId, expected.agentId)
      expect.soft(observed.damage, moveId + ' observed damage（owner 账）').toBe(expected.observedDamage)
      const observedUnit = observedPerRelease(moveId, expected.agentId)
      if (expected.observedPerRelease === null) expect.soft(observedUnit, moveId + ' observed perRelease').toBeNull()
      else expect.soft(observedUnit, moveId + ' observed perRelease').toBeCloseTo(expected.observedPerRelease, 6)
    }
  })

  it('known deviations：错位、反向差与独立 unknown 全部明列', () => {
    expect(fixture.knownDeviations).toHaveLength(8)
    const chain = deviation('1431024-stun-coverage')
    expect(predictedCount('1431024', 'final')).toBe(chain.predictedRelease)
    expect(observedRelease('1431024', '1431').releaseCount).toBe(chain.observedRelease)
    expect(predictedPerRelease('1431024')).toBeCloseTo(chain.predictedPerRelease, 6)
    expect(observedPerRelease('1431024', '1431')).toBeCloseTo(chain.observedPerRelease, 6)
    expect(predictedPerRelease('1431024')!).toBeLessThan(observedPerRelease('1431024', '1431')!)

    const farewell = deviation('1481009-pure-farewell')
    expect(farewell.pureObservedRelease).toBe(1)
    expect(predictedCount('1481009', 'final')).toBe(farewell.predictedRelease)
    expect(observedRelease('1481009', '1481').releaseCount).toBe(farewell.observedRelease)

    const assist = deviation('1431033-missing-release')
    expect(predictedEntries('1431033')).toHaveLength(0)
    expect(observedRelease('1431033', '1431')).toMatchObject({
      releaseCount: assist.observedRelease,
      damage: assist.observedDamage,
    })

    const basic = deviation('1491005-basic-default-zero-and-owner')
    expect(predictedEntries('1491005')).toHaveLength(0)
    expect(observedRelease('1491005', '1491').releaseCount).toBe(basic.observedRelease)
    expect(observedRelease('1491005', '1491').damage).toBeNull()
    const raw1491005 = (fixture.replay.hits ?? []).filter(hit =>
      String(hit.calculatorMoveId ?? hit.moveId ?? hit.skill_id ?? '') === '1491005'
      && hit.damage_owner_kind === 'enemy')
    expect(raw1491005.every(hit => hit.attacker === basic.attacker)).toBe(true)
    expect(raw1491005.reduce((total, hit) => total + Number(hit.damage_final ?? 0), 0)).toBe(basic.attackerDamage)
    expect(snapshot.pair.observedReleases.find(row => row.moveId === '1491005' && row.agentId === null))
      .toMatchObject({ releaseCount: null, damage: fixture.expected.enemyOwned1491005Damage })

    const guichen = deviation('1431019-count-unit-opposing-deltas')
    expect(observedRelease('1431019', '1431').releaseCount! - predictedCount('1431019', 'final')).toBe(2)
    expect(observedPerRelease('1431019', '1431')! - predictedPerRelease('1431019')!).toBeLessThan(0)
    expect(observedRelease('1431019', '1431').damage! - predictedDamage('1431019')).toBeCloseTo(guichen.observedMinusPredictedDamage, 5)

    const zhanwang = deviation('1431027-crit-dmg-opposing-deltas')
    expect(predictedCount('1431027', 'final')).toBe(zhanwang.predictedRelease)
    expect(observedRelease('1431027', '1431').releaseCount).toBe(zhanwang.observedRelease)
    expect(predictedPerRelease('1431027')!).toBeGreaterThan(observedPerRelease('1431027', '1431')!)
    expect(zhanwang.critAssignmentDelta).toBeLessThan(0)
    expect(zhanwang.damageBonusAssignmentDelta).toBeLessThan(0)

    const feiguang = deviation('1431018-full-cast-net')
    expect(feiguang.comparisonUnit).toBe('full-cast-equivalent')
    expect(observedRelease('1431018', '1431').damage! - predictedDamage('1431018'))
      .toBeCloseTo(feiguang.observedMinusPredictedDamage, 5)
    expect(feiguang.predictedFullCastEquivalent * feiguang.predictedUnitAtFullCast).toBeCloseTo(predictedDamage('1431018'), 5)
    expect(feiguang.observedFullCastEquivalent * feiguang.observedUnitAtFullCast)
      .toBeCloseTo(observedRelease('1431018', '1431').damage!, 5)

    const unknown = deviation('ye-unmapped-added-attack-independent-unknown')
    const rows = snapshot.pair.observedReleases.filter(row => row.eventId === unknown.eventId)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      agentId: unknown.agentId,
      moveId: null,
      count: unknown.rowCalls,
      countUnit: 'rowCall',
      damage: unknown.damage,
      releaseCount: null,
    })
    const entries = snapshot.pair.observed.entries.filter(entry => entry.observed?.eventId === unknown.eventId)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ releaseKind: 'observedOnly', counts: { final: { status: 'unknown', value: null } } })
  })

  it('层5：当前引擎总伤精确回归，实战只承诺已批准的3%近似预算', () => {
    // 用户批准「间接描述近似足够」：3% 不是拟合目标，也不覆盖上层结构红。
    // 若本断言超界，先看同文件层0/层1-2/层3/层4，定位配置/次数/物化/单发属性区；禁止只放宽预算。
    expect(snapshot.engine).toBeCloseTo(fixture.expected.engine, 6)
    expect(snapshot.poolSum).toBeCloseTo(fixture.expected.poolSum, 6)
    expect(snapshot.overflowSeconds).toBeCloseTo(fixture.expected.overflowSeconds, 6)
    const residual = snapshot.engine - fixture.expected.actual
    const errorPct = residual / fixture.expected.actual * 100
    expect(residual).toBeCloseTo(fixture.expected.residual, 6)
    expect(errorPct).toBeCloseTo(fixture.expected.errorPct, 9)
    expect(Math.abs(errorPct), '总伤近似预算超界；按分层断言定位，不得反向调参').toBeLessThanOrEqual(fixture.expected.maxAbsErrorPct)
  })
})
