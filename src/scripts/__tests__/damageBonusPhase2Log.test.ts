import { afterAll, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDamageBonusPhase2JsonlSink } from '../../../scripts/lib/damage-bonus-phase2-log.mjs'
import {
  DamageBonusPhase2ComparisonError,
  runDamageBonusPhase2,
  type DamageBonusCalculation,
  type DamageBonusPhase2Calculate,
  type DamageBonusPhase2DiagnosticEvent,
} from '@/core/damageBonusPhase2Gate'

const tempDir = mkdtempSync(join(tmpdir(), 'damage-bonus-phase2-log-'))
afterAll(() => { rmSync(tempDir, { recursive: true, force: true }) })

function runEvent(callId: string): DamageBonusPhase2DiagnosticEvent {
  return {
    kind: 'run', mode: 'legacy', callId, snapshotId: 'snapshot-A', sourceBuffId: 'buff-1',
    teamId: 'team-1', configId: 'config-1', outcome: 'selected', differenceCount: 0,
  }
}

describe('damage-bonus-phase2 JSONL file adapter', () => {
  it('真实写入 /tmp，查询/汇总且超限只留最新记录', () => {
    const filePath = join(tempDir, 'bounded.jsonl')
    const log = createDamageBonusPhase2JsonlSink({ filePath, limit: 3 })
    for (const callId of ['call-1', 'call-2', 'call-3', 'call-4', 'call-5']) log.sink(runEvent(callId))
    const lines = readFileSync(filePath, 'utf8').trim().split('\n')
    expect(lines).toHaveLength(3)
    expect(log.events().map(event => event.callId)).toEqual(['call-3', 'call-4', 'call-5'])
    expect(log.query({ mode: 'legacy', teamId: 'team-1' })).toHaveLength(3)
    expect(log.summary()).toMatchObject({
      runs: 3, byMode: { legacy: 3, conditional: 0, comparison: 0 }, differences: 0,
    })
    expect(createDamageBonusPhase2JsonlSink({ filePath: join(tempDir, 'default.jsonl') }).limit).toBe(100)
    expect(() => createDamageBonusPhase2JsonlSink({ filePath, limit: 0 })).toThrowError(/limit/)
    console.info(`[damage-bonus-jsonl] path=${filePath} retained=${lines.length} latest=call-5`)
  })

  it('difference 事件以 path/legacy/conditional 真实落盘并可查询', () => {
    const filePath = join(tempDir, 'difference.jsonl')
    const log = createDamageBonusPhase2JsonlSink({ filePath })
    log.sink({
      kind: 'difference', mode: 'comparison', callId: 'call-diff', snapshotId: 'snapshot-A',
      sourceBuffId: 'buff-1', teamId: 'team-1', configId: 'config-1',
      path: 'breakdown[2].formula', legacy: '1 + 10%', conditional: '1 + 20%',
    })
    expect(log.query({ kind: 'difference', callId: 'call-diff' })).toEqual([
      expect.objectContaining({ path: 'breakdown[2].formula', legacy: '1 + 10%', conditional: '1 + 20%' }),
    ])
    expect(log.summary()).toMatchObject({ runs: 0, differences: 1 })
    expect(readFileSync(filePath, 'utf8')).toContain('breakdown[2].formula')
    console.info(`[damage-bonus-jsonl-diff] path=${filePath}`)
  })

  it('真实 JSONL 序列化错误被 core 隔离，不破坏比较错误或后续 legacy 回退', () => {
    const filePath = join(tempDir, 'serialization-fallback.jsonl')
    const log = createDamageBonusPhase2JsonlSink({ filePath })
    const calculate: DamageBonusPhase2Calculate<Record<string, never>, DamageBonusCalculation> = request => {
      if (request.mode === 'comparison') {
        const legacyResult = { damage: 1n, breakdown: [] } as unknown as DamageBonusCalculation
        const conditionalResult = { damage: 2n, breakdown: [] } as unknown as DamageBonusCalculation
        return {
          kind: 'comparison',
          legacy: { mode: 'legacy', callId: request.callId, snapshotId: request.snapshotId, result: legacyResult },
          conditional: { mode: 'conditional', callId: request.callId, snapshotId: request.snapshotId, result: conditionalResult },
        }
      }
      const result = { damage: 120, breakdown: [] }
      return {
        kind: 'single',
        selected: {
          mode: request.mode === 'conditional' ? 'conditional' : 'legacy',
          callId: request.callId, snapshotId: request.snapshotId, result,
        },
      }
    }
    const base = {
      snapshotId: 'snapshot-A', sourceBuffId: 'buff-1', input: {}, calculate,
      diagnostics: { sink: log.sink, teamId: 'team-1', configId: 'config-1' },
    } as const
    expect(() => runDamageBonusPhase2({ ...base, mode: 'comparison', callId: 'call-bigint' }))
      .toThrowError(DamageBonusPhase2ComparisonError)
    const fallback = runDamageBonusPhase2({ ...base, callId: 'call-legacy-after-serde' })
    expect(fallback.mode).toBe('legacy')
    expect(fallback.result.damage).toBe(120)
    expect(log.query({ kind: 'run' }).map(event => event.callId)).toEqual(['call-bigint', 'call-legacy-after-serde'])
    console.info(`[damage-bonus-jsonl-serde] path=${filePath} fallback=legacy`)
  })
})
