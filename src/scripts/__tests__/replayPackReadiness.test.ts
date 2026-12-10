import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  adaptRunReplay,
  assertRunReplayCalculatorReady,
  bindRunReplayEnemyPreset,
  summarizeReplayActionAssociations,
} from '@/composables/runReplayAdapter'
import {
  createReplayPackReadinessReport,
  discoverReplayPacks,
  evaluateKnownStopGates,
  formatReplayPackReadinessMarkdown,
  inspectReplayPack,
} from '../../../scripts/lib/replay-pack-readiness.mjs'
import type { ReplayAdapterApi, ReplayPackReadinessRow } from '../../../scripts/lib/replay-pack-readiness.mjs'

const adapterApi = { adaptRunReplay, assertRunReplayCalculatorReady, bindRunReplayEnemyPreset, summarizeReplayActionAssociations } as unknown as ReplayAdapterApi
const temporary: string[] = []
afterEach(() => {
  while (temporary.length) rmSync(temporary.pop()!, { recursive: true, force: true })
})

function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'replay-pack-readiness-'))
  temporary.push(root)
  return root
}

function syntheticConfig(source: 'derived' | 'modeled' | 'observed' | 'unknown' = 'modeled'): Record<string, any> {
  return {
    format: 'calculator-config/1',
    EnemyConfig: {
      bodySize: { value: 'large', source, affectedRows: source === 'modeled' ? 12 : undefined },
    },
    GlobalBuffRow: [],
    CharacterConfig: [{ slot: 1, agentId: '1541' }],
    nullPolicy: { rejectOnModeled: ['bodySize'] },
  }
}

function syntheticReplay(source: 'derived' | 'modeled' | 'observed' | 'unknown' = 'modeled') {
  return {
    format: 'calculator-replay/1',
    meta: { provenance: { derived: source === 'derived' ? ['enemy.bodySize'] : [], modeled: source === 'modeled' ? ['enemy.bodySize'] : [] } },
    openGaps: source === 'modeled' ? [{ kind: 'modeled', message: 'modeled value at enemy.bodySize', affectedRows: 12 }] : [],
    axis: { actionInstances: [
      { identityStatus: 'resolved', agentId: '1541', slot: 0, countUnit: 'cast', castMoveId: 1541001, fullActionBounds: true, startBasis: 'event', endBasis: 'event' },
      { identityStatus: 'resolved', agentId: '1541', slot: 0, countUnit: 'cast', castMoveId: null, fullActionBounds: false, startBasis: 'event', endBasis: 'event' },
    ] },
    summary: { totalDamage: 30, byOwner: { alpha: { hits: 2, damage: 30 } } },
  }
}


function syntheticX51Pack(battle: 'B41' | 'B38') {
  const spec = battle === 'B41'
    ? { hits: 2456, totalDamage: 271269657, actions: 182, casts: 178, openGaps: 25, proxies: ['ex-Vivian-1', 'ex-Vivian-2', 'ex-Vivian-3', 'ex-Vivian-6'] }
    : { hits: 2441, totalDamage: 260398886, actions: 172, casts: 166, openGaps: 26, proxies: ['ex-Vivian-0', 'ex-Vivian-1', 'ex-Vivian-2', 'ex-Vivian-3', 'ex-Vivian-5', 'ex-Vivian-6'] }
  const team = [
    { agentId: '1541', slot: 0 },
    { agentId: '1331', slot: 1 },
    { agentId: '1411', slot: 2 },
  ]
  const config = syntheticConfig()
  config.CharacterConfig = team.map(row => ({ ...row }))
  config.EnemyConfig.bodySize.affectedRows = spec.hits
  const replay = syntheticReplay() as Record<string, any>
  replay.team = team.map(row => ({ ...row }))
  replay.openGaps = Array.from({ length: spec.openGaps }, (_, index) => index === 0
    ? { kind: 'modeled', message: 'modeled value at enemy.bodySize', affectedRows: spec.hits }
    : { kind: 'capture-missing', message: 'synthetic gap ' + index })
  replay.axis.actionInstances = Array.from({ length: spec.actions }, (_, index) => {
    const cast = index < spec.casts
    const proxy = cast ? null : spec.proxies[index - spec.casts]
    return {
      instanceId: cast ? 'cast-' + index : proxy,
      identityStatus: 'resolved',
      agentId: cast ? '1541' : '1331',
      slot: cast ? 0 : 1,
      countUnit: cast ? 'castInstance' : 'resourceSpend',
      castMoveId: cast ? 1541001 : null,
      fullActionBounds: cast,
      startBasis: 'event',
      endBasis: 'event',
    }
  })
  replay.summary = { totalDamage: spec.totalDamage, byOwner: { alpha: { hits: spec.hits, damage: spec.totalDamage } } }
  if (battle === 'B41') enrichSyntheticX72B41(replay)
  const save = { source: { sha256: 'selected-save-sha', evidence: {
    status: 'bracketed-identical',
    consistentWithBattle: true,
    reason: 'synthetic new save evidence',
    captureStart: '2026-12-03T10:13:44.480000Z',
    captureEnd: '2026-12-03T10:17:50.898000Z',
    before: { path: 'F:/before.bin', mtime: '2026-12-03T05:06:44.082000Z' },
    after: { path: 'F:/after.bin', mtime: '2026-12-03T15:21:56.706000Z' },
  } } }
  return { config, replay, save, spec }
}

function enrichSyntheticX72B41(replay: Record<string, any>) {
  replay.meta.battle = '2026-12-03 Battle 41'
  replay.hits = Array.from({ length: 2456 }, (_, index) => ({ seq: index + 1 }))
  const specs = [
    { id: 'ex-Vivian-1', start: 65.917, hitSeqs: [812, 814, 816, 817, 819, 820, 821, 822, 824] },
    { id: 'ex-Vivian-2', start: 77.903, hitSeqs: [968, 970, 972, 977, 979, 980, 981, 982, 984] },
  ]
  for (const spec of specs) {
    const action = replay.axis.actionInstances.find((row: any) => row.instanceId === spec.id)
    Object.assign(action, {
      hitSeqs: spec.hitSeqs,
      start_s: spec.start,
      resourceSpend_s: spec.start,
      startBasis: 'resource-spend',
      moveId: '1331010',
      moveIdBasis: 'linked-positive-hit-majority',
      moveIdRole: 'linked-hit-candidate-not-cast-id',
      castMoveId: null,
      castMoveIdBasis: 'unavailable-no-reader-cast',
      castStart_s: null,
      castEnd_s: null,
      fullActionBounds: false,
    })
    for (const seq of spec.hitSeqs) {
      Object.assign(replay.hits[seq - 1], { moveId: '1331010', skill_id: 1331010, damage_owner_id: '1331' })
    }
  }
}

function writePack(root: string, suffix: string, config: unknown, replay?: unknown, save?: unknown) {
  const configPath = join(root, '.zc', suffix, 'calculator-config.json')
  mkdirSync(dirname(configPath), { recursive: true })
  writeFileSync(configPath, JSON.stringify(config))
  if (replay !== undefined) writeFileSync(join(dirname(configPath), 'calculator-replay.json'), JSON.stringify(replay))
  if (save !== undefined) writeFileSync(join(dirname(configPath), 'loadout-snapshot.json'), JSON.stringify(save))
  return configPath
}

function inspect(root: string, suffix: string, config: unknown, replay?: unknown, save?: unknown) {
  const path = writePack(root, suffix, config, replay, save)
  return inspectReplayPack(path, { baseDir: root, adapterApi })
}

function gate(row: ReplayPackReadinessRow) {
  return evaluateKnownStopGates([row])
}

describe('replayPackReadiness 已知停止门（全合成包）', () => {
  it('B41 同时保留 modeled bodySize 与诊断 slot 冲突，且不修改原配置', () => {
    const root = workspace()
    const config = syntheticConfig()
    config.interactionInputs = [{ agentId: '1541', slot: 0, source: 'observed' }]
    const row = inspect(root, 'replay-pvy-b41/pack', config, syntheticReplay(), {
      source: { evidence: { status: 'unproven', consistentWithBattle: false, reason: 'synthetic' } },
    })
    expect(row.path).toBe('.zc/replay-pvy-b41/pack/calculator-config.json')
    expect(row.teamIds).toEqual(['1541'])
    expect(row.strictRejectionPaths).toEqual(['bodySize'])
    expect(row.diagnostic.error).toContain('teamOrder slot=0 与 CharacterConfig slot=1 冲突')
    expect(row.inputGaps).toBeNull()
    expect(row.actionAssociations).toMatchObject({ total: 2, castMoveIdPresent: 1, fullActionBounds: 1 })
    expect(row.saveEvidence).toMatchObject({ status: 'unproven' })
    expect(gate(row).map(row => [row.key, row.state])).toEqual([
      ['B41.bodySize', 'passed'],
      ['B41.slotConflict', 'passed'],
    ])
    expect(config.nullPolicy.rejectOnModeled).toEqual(['bodySize'])
    expect(config.interactionInputs[0].slot).toBe(0)
  })

  it('B41 缺任一门都 FAIL；不会把具名诊断当成生产导入', () => {
    const root = workspace()
    const row = inspect(root, 'replay-pvy-b41/pack', syntheticConfig(), syntheticReplay())
    const gates = gate(row)
    expect(gates.find(row => row.key === 'B41.bodySize')?.state).toBe('passed')
    expect(gates.find(row => row.key === 'B41.slotConflict')?.state).toBe('blocked')
    expect(row.diagnostic.adjustment).toContain('no slot edits')
  })

  it('followup B43 derived bodySize 通过，modeled 回退会被拒绝', () => {
    const root = workspace()
    const derived = inspect(root, 'replay-p0-followup/after/B43/pack', syntheticConfig('derived'), syntheticReplay('derived'))
    expect(derived.strictError).toBeNull()
    expect(derived.bodySize.source).toBe('derived')
    expect(gate(derived)).toEqual([expect.objectContaining({ key: 'B43.derivedBodySize', state: 'passed' })])

    const modeled = inspect(root, 'replay-p0-followup/after/B43/pack', syntheticConfig(), syntheticReplay())
    expect(gate(modeled)).toEqual([expect.objectContaining({ key: 'B43.derivedBodySize', state: 'blocked' })])
  })

  it('旧 B27/B42/B35/B32 接受 modeled 或相应 openGap，其他 B27 不冒充旧场', () => {
    const root = workspace()
    for (const battle of ['B27', 'B42', 'B35', 'B32']) {
      const row = inspect(root, 'replay-pack-probe/' + battle + '/pack', syntheticConfig(), syntheticReplay())
      expect(gate(row)).toEqual([expect.objectContaining({ key: 'oldBodySize:replay-pack-probe/' + battle, state: 'passed' })])
    }
    const openGapOnly = syntheticReplay('unknown') as Record<string, any>
    openGapOnly.openGaps = [{ kind: 'derivation-unidentifiable', field: 'enemy.bodySize', message: 'enemy.bodySize unresolved' }]
    const gapRow = inspect(root, 'replay-p0-followup/after/B27/pack', syntheticConfig('unknown'), openGapOnly)
    expect(gapRow.bodySize.source).toBe('unavailable')
    expect(gate(gapRow)[0].state).toBe('passed')

    const unrelated = inspect(root, 'replay-pack-ylyq/B27/pack', syntheticConfig('derived'), syntheticReplay('derived'))
    expect(gate(unrelated)).toEqual([])
    expect(evaluateKnownStopGates([], { requireAll: true })).toHaveLength(33)
  })
})


describe('replayPackReadiness x51 新旧历史门分离（全合成包）', () => {
  it('x51 B41/B38 各保留四门，B41 另叠加 X72 十门且不复用旧门名', () => {
    const root = workspace()
    for (const battle of ['B41', 'B38'] as const) {
      const pack = syntheticX51Pack(battle)
      const row = inspect(root, 'replay-final-x51/' + battle + '/pack', pack.config, pack.replay, pack.save)
      const gates = gate(row)
      expect(gates).toHaveLength(battle === 'B41' ? 14 : 4)
      expect(gates.every(row => row.state === 'passed')).toBe(true)
      expect(gates.map(row => row.key).filter(key => key.startsWith('X51.'))).toEqual([
        'X51.' + battle + '.bodySize',
        'X51.' + battle + '.counts',
        'X51.' + battle + '.save',
        'X51.' + battle + '.teamOrder',
      ])
      if (battle === 'B41') expect(gates.filter(row => row.key.startsWith('X72.B41.'))).toHaveLength(10)
      expect(row.diagnostic).toMatchObject({ attempted: true, stage: 'complete', error: null })
      expect(row.replayCounts).toEqual({
        hits: pack.spec.hits,
        totalDamage: pack.spec.totalDamage,
        actions: pack.spec.actions,
        casts: pack.spec.casts,
        openGaps: pack.spec.openGaps,
      })
      expect(row.packSlotAlignment).toMatchObject({ status: 'observed', checked: 6 + pack.spec.actions, mismatches: [] })
      if (battle === 'B41') {
        expect(row.packSlotAlignment.proxies).toEqual(pack.spec.proxies.map(instanceId => ({ instanceId, agentId: '1331', slot: 1 })))
      }
      expect(gates.some(row => row.key === 'B41.slotConflict')).toBe(false)
    }
  })

  it('x51 包内 slot 回退或显式诊断冲突都阻断 teamOrder，而不改旧门', () => {
    const root = workspace()
    const pack = syntheticX51Pack('B41')
    pack.config.CharacterConfig[0].slot = 2
    const row = inspect(root, 'replay-final-x51/B41/pack', pack.config, pack.replay, pack.save)
    expect(row.packSlotAlignment.mismatches?.length).toBeGreaterThan(0)
    expect(row.diagnostic.error).toBeNull()
    expect(gate(row).find(row => row.key === 'X51.B41.teamOrder')?.state).toBe('blocked')
    expect(gate(row).find(row => row.key === 'X51.B41.bodySize')?.state).toBe('passed')
    expect(gate(row).some(row => row.key === 'B41.slotConflict')).toBe(false)

    const diagnostic = syntheticX51Pack('B41')
    diagnostic.config.interactionInputs = [{ agentId: '1541', slot: 2, source: 'observed' }]
    const diagnosticRow = inspect(root, 'replay-final-x51/B41/pack', diagnostic.config, diagnostic.replay, diagnostic.save)
    expect(diagnosticRow.diagnostic.error).toMatch(/slot=|冲突|mismatch/i)
    expect(gate(diagnosticRow).find(row => row.key === 'X51.B41.teamOrder')?.state).toBe('blocked')
  })

  it('x51 bodySize/save/关联计数各自有反例，不能用其他绿门抵消', () => {
    const root = workspace()
    const body = syntheticX51Pack('B41')
    body.config.nullPolicy.rejectOnModeled = []
    const bodyRow = inspect(root, 'replay-final-x51/B41/pack', body.config, body.replay, body.save)
    expect(gate(bodyRow).find(row => row.key === 'X51.B41.bodySize')?.state).toBe('blocked')

    const save = syntheticX51Pack('B41')
    save.save.source.evidence = { ...save.save.source.evidence, status: 'unproven', consistentWithBattle: false, reason: 'synthetic save 反例' }
    const saveRow = inspect(root, 'replay-final-x51/B41/pack', save.config, save.replay, save.save)
    expect(gate(saveRow).find(row => row.key === 'X51.B41.save')?.state).toBe('blocked')

    const counts = syntheticX51Pack('B41')
    counts.replay.axis.actionInstances[0].castMoveId = null
    const countsRow = inspect(root, 'replay-final-x51/B41/pack', counts.config, counts.replay, counts.save)
    expect(gate(countsRow).find(row => row.key === 'X51.B41.counts')?.state).toBe('blocked')
  })
})

describe('replayPackReadiness X72 字段不可互替', () => {
  it('B41 EX1/EX2 各九条 parent 缺口保留 absent/null 差异，owner 不代替 parent', () => {
    const root = workspace()
    const suffix = 'replay-final-x51/B41/pack'
    const pack = syntheticX51Pack('B41')
    const row = inspect(root, suffix, pack.config, pack.replay, pack.save)
    expect(row.x72?.saveHeads).toMatchObject({
      status: 'bracketed-identical', consistentWithBattle: true,
      beforePresent: true, afterPresent: true, beforeSha256Present: false, afterSha256Present: false,
      pathsDistinct: true, mtimeOrderValid: true,
    })
    expect(gate(row).find(row => row.key === 'X72.B41.saveHeads')?.state).toBe('passed')
    expect(gate(row).find(row => row.key === 'X72.B41.saveSha')?.state).toBe('passed')
    for (const [id, start] of [['ex-Vivian-1', 65.917], ['ex-Vivian-2', 77.903]] as const) {
      const proxy = row.x72?.proxies[id]
      expect(proxy).toMatchObject({
        start_s: start, resourceSpend_s: start, countUnit: 'resourceSpend',
        castMoveId: null, castStart_s: null, castEnd_s: null, fullActionBounds: false,
        moveId: '1331010', moveIdRole: 'linked-hit-candidate-not-cast-id', linkedHits: 9,
        parentHitSeq: { rows: 9, absent: 9, null: 0, nonNull: 0 },
        castInstanceId: { rows: 9, absent: 9, null: 0, nonNull: 0 },
      })
    }

    const nullable = syntheticX51Pack('B41')
    for (const action of nullable.replay.axis.actionInstances) {
      for (const seq of action.hitSeqs ?? []) nullable.replay.hits[seq - 1].parent_hit_seq = null
    }
    const nullRow = inspect(root, suffix, nullable.config, nullable.replay, nullable.save)
    expect(nullRow.x72?.proxies['ex-Vivian-1'].parentHitSeq).toEqual({ rows: 9, absent: 0, null: 9, nonNull: 0 })
    expect(gate(nullRow).filter(row => row.key.endsWith('.parentHitSeq')).every(row => row.state === 'passed')).toBe(true)

    const forged = syntheticX51Pack('B41')
    forged.replay.hits[812 - 1].parent_hit_seq = '811'
    forged.replay.hits[812 - 1].damage_owner_id = '1331'
    const forgedGates = gate(inspect(root, suffix, forged.config, forged.replay, forged.save))
    expect(forgedGates.find(row => row.key === 'X72.B41.EX1.parentHitSeq')?.state).toBe('blocked')
    expect(forgedGates.find(row => row.key === 'X72.B41.EX1.moveIdCandidate')?.state).toBe('passed')
    expect(forgedGates.find(row => row.key === 'X72.B41.EX2.parentHitSeq')?.state).toBe('passed')
  })

  it('B41 supplied 双头路径/时间链与逐头 SHA 各自阻断冒充', () => {
    const root = workspace()
    const suffix = 'replay-final-x51/B41/pack'
    const state = (pack: ReturnType<typeof syntheticX51Pack>) => gate(inspect(root, suffix, pack.config, pack.replay, pack.save))

    const sha = syntheticX51Pack('B41')
    ;(sha.save.source.evidence.before as any).sha256 = 'pretend-exact-head'
    const shaGates = state(sha)
    expect(shaGates.find(row => row.key === 'X72.B41.saveSha')?.state).toBe('blocked')
    expect(shaGates.find(row => row.key === 'X72.B41.saveHeads')?.state).toBe('passed')

    const proven = syntheticX51Pack('B41')
    proven.save.source.evidence.status = 'observed'
    const provenGates = state(proven)
    expect(provenGates.find(row => row.key === 'X72.B41.saveSha')?.state).toBe('blocked')
    expect(provenGates.find(row => row.key === 'X72.B41.saveHeads')?.state).toBe('blocked')

    const heads = syntheticX51Pack('B41')
    ;(heads.save.source.evidence as any).after = null
    const headGates = state(heads)
    expect(headGates.find(row => row.key === 'X72.B41.saveHeads')?.state).toBe('blocked')
    expect(headGates.find(row => row.key === 'X72.B41.saveSha')?.state).toBe('passed')
  })

  it('B41 代理时间、cast 身份与 hit moveId candidate 分别阻断冒充', () => {
    const root = workspace()
    const suffix = 'replay-final-x51/B41/pack'
    const state = (pack: ReturnType<typeof syntheticX51Pack>) => gate(inspect(root, suffix, pack.config, pack.replay, pack.save))
    const action = (pack: ReturnType<typeof syntheticX51Pack>, id: string) => pack.replay.axis.actionInstances.find((row: any) => row.instanceId === id)

    const proxy = syntheticX51Pack('B41')
    action(proxy, 'ex-Vivian-1').resourceSpend_s = 0
    const proxyGates = state(proxy)
    expect(proxyGates.find(row => row.key === 'X72.B41.EX1.proxyTime')?.state).toBe('blocked')
    expect(proxyGates.find(row => row.key === 'X72.B41.EX1.castIdentity')?.state).toBe('passed')

    const cast = syntheticX51Pack('B41')
    action(cast, 'ex-Vivian-1').castStart_s = 65.917
    const castGates = state(cast)
    expect(castGates.find(row => row.key === 'X72.B41.EX1.castIdentity')?.state).toBe('blocked')
    expect(castGates.find(row => row.key === 'X72.B41.EX1.proxyTime')?.state).toBe('passed')
    expect(castGates.find(row => row.key === 'X72.B41.EX1.moveIdCandidate')?.state).toBe('passed')

    const nativeInstance = syntheticX51Pack('B41')
    nativeInstance.replay.hits[812 - 1].cast_instance_id = 'pretend-native'
    const instanceGates = state(nativeInstance)
    expect(instanceGates.find(row => row.key === 'X72.B41.EX1.castIdentity')?.state).toBe('blocked')
    expect(instanceGates.find(row => row.key === 'X72.B41.EX1.parentHitSeq')?.state).toBe('passed')

    const exact = syntheticX51Pack('B41')
    action(exact, 'ex-Vivian-2').moveIdRole = 'reader-cast-exact'
    const exactGates = state(exact)
    expect(exactGates.find(row => row.key === 'X72.B41.EX2.moveIdCandidate')?.state).toBe('blocked')
    expect(exactGates.find(row => row.key === 'X72.B41.EX2.castIdentity')?.state).toBe('passed')
    expect(exactGates.find(row => row.key === 'X72.B41.EX1.moveIdCandidate')?.state).toBe('passed')
  })
})

describe('replayPackReadiness preset 身份绑定', () => {
  it('木桩双指纹由本仓 preset 填真值后 complete；non-dummy 仍在原 assert 拒绝', () => {
    const root = workspace()
    const dummy = syntheticConfig('unknown')
    Object.assign(dummy.EnemyConfig, {
      initialHp: Math.fround(3347325000),
      stunValue: 17582.7,
      anomalyBase: { state: 'unavailable', value: null },
    })
    const row = inspect(root, 'replay-synthetic/dummy/pack', dummy, syntheticReplay('unknown'))
    expect(row.enemyPresetBinding).toMatchObject({
      status: 'bound', presetId: 'training-dummy', valueSource: 'internal-preset',
      resolvedBlocks: ['enemy.anomalyBase'],
    })
    expect(row.enemyPresetBinding?.filledPaths).toContain('enemy.hp')
    expect(row.strictStage).toBe('complete')
    expect(row.strictError).toBeNull()

    const nonDummy = syntheticConfig('unknown')
    nonDummy.EnemyConfig.hp = null
    const rejected = inspect(root, 'replay-synthetic/non-dummy/pack', nonDummy, syntheticReplay('unknown'))
    expect(rejected.enemyPresetBinding?.status).toBe('unmatched')
    expect(rejected.strictStage).toBe('assert')
    expect(rejected.strictError).toContain('enemy.hp')
  })
})


describe('replayPackReadiness 只读发现与 unknown 保留', () => {
  it('递归只发现 replay-* 下的 pack config，并输出三列 provenance 与完整检查', () => {
    const root = workspace()
    writePack(root, 'replay-pvy-b41/pack', {
      ...syntheticConfig(),
      interactionInputs: [{ agentId: '1541', slot: 0, source: 'observed' }],
    }, syntheticReplay())
    writePack(root, 'replay-p0-followup/after/B43/pack', syntheticConfig('derived'), syntheticReplay('derived'))
    writePack(root, 'replay-p0-association/after/B42/nested/pack', syntheticConfig(), syntheticReplay())
    writePack(root, 'not-replay/B27/pack', syntheticConfig(), syntheticReplay())
    expect(discoverReplayPacks(join(root, '.zc'))).toHaveLength(3)
    const report = createReplayPackReadinessReport({
      root: join(root, '.zc'),
      adapterApi,
      check: true,
      requireAllKnownGates: false,
    })
    expect(report.packCount).toBe(3)
    expect(report.check).toMatchObject({ checked: 3, passed: 3, failed: 0, ok: true })
    const b43 = report.packs.find(row => row.path.includes('/B43/'))!
    expect(b43.provenance.derived?.map(row => row.path)).toEqual(['enemy.bodySize'])
    expect(b43.provenance.modeled).toEqual([])
    expect(b43.provenance.observed).toEqual([])
    const markdown = formatReplayPackReadinessMarkdown(report)
    expect(markdown).toContain('| path | team IDs | strictError | inputGaps | actionAssociations | save证据 | owner可用性 | derived | modeled | observed | bodySize |')
    expect(markdown).toContain('result=PASS scope=known-stop-gates-only importability=not-required')
  })

  it('缺 replay/actions/save/owner/provenance 时为 unavailable，不补 0', () => {
    const root = workspace()
    const row = inspect(root, 'replay-synthetic/missing/pack', syntheticConfig('observed'))
    expect(row.actionAssociations).toBeNull()
    expect(row.saveEvidence).toBeNull()
    expect(row.owner).toMatchObject({ status: 'unavailable', hits: null, damage: null, owners: null })
    expect(row.provenance.derived).toBeNull()
    expect(row.provenance.modeled).toBeNull()
    expect(row.provenance.observed?.map(row => row.path)).toEqual(['enemy.bodySize'])
    expect(row.inputGaps?.join('\n')).toContain('未提供 calculator-replay.json')
    expect(row.readErrors[0]).toContain('calculator-replay.json')
    const output = formatReplayPackReadinessMarkdown({ format: 'replay-pack-readiness/1', root, packCount: 1, packs: [row], check: null })
    expect(output).toContain('unavailable')
    expect(output).not.toContain('totalDamage=0')
    expect(JSON.parse(readFileSync(join(root, '.zc/replay-synthetic/missing/pack/calculator-config.json'), 'utf8'))).toEqual(syntheticConfig('observed'))
  })

  it('owner 任一数值未知时聚合为 unavailable，原始 0 仍保留', () => {
    const root = workspace()
    const replay = {
      ...syntheticReplay('derived'),
      summary: { totalDamage: null, byOwner: { alpha: { hits: null, damage: 10 }, beta: { hits: 0, damage: null } } },
    }
    const row = inspect(root, 'replay-synthetic/owner/pack', syntheticConfig('derived'), replay)
    expect(row.owner).toMatchObject({ status: 'observed', totalDamage: null, hits: null, damage: null })
    expect(row.owner.owners).toEqual([
      { owner: 'alpha', hits: null, damage: 10 },
      { owner: 'beta', hits: 0, damage: null },
    ])
    const output = formatReplayPackReadinessMarkdown({ format: 'replay-pack-readiness/1', root, packCount: 1, packs: [row], check: null })
    expect(output).toContain('hits=unavailable')
    expect(output).toContain('beta(hits=0,damage=unavailable)')
  })
})
