import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  adaptRunReplay,
  assertRunReplayCalculatorReady,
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

const adapterApi = { adaptRunReplay, assertRunReplayCalculatorReady, summarizeReplayActionAssociations } as unknown as ReplayAdapterApi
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
    expect(evaluateKnownStopGates([], { requireAll: true })).toHaveLength(15)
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
