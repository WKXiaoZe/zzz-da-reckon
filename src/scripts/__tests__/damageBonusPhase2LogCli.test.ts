import { afterAll, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createDamageBonusPhase2JsonlSink } from '../../../scripts/lib/damage-bonus-phase2-log.mjs'
import type { DamageBonusPhase2DiagnosticEvent } from '@/core/damageBonusPhase2Gate'

const tempDir = mkdtempSync(join(tmpdir(), 'damage-bonus-phase2-cli-'))
const cliPath = join(__dirname, '../../../scripts/damage-bonus-phase2-log.mjs')
afterAll(() => { rmSync(tempDir, { recursive: true, force: true }) })

function runCli(filePath: string) {
  return spawnSync(process.execPath, [cliPath, '--file', filePath, '--summary'], { encoding: 'utf8' })
}

function runEvent(
  mode: 'legacy' | 'conditional' | 'comparison',
  callId: string,
  outcome: 'selected' | 'differences',
  differenceCount: number,
): DamageBonusPhase2DiagnosticEvent {
  return {
    kind: 'run', mode, callId, snapshotId: 'snapshot-A', sourceBuffId: 'buff-1',
    teamId: 'team-1401', configId: 'config-c6', outcome, differenceCount,
  }
}

describe('damage-bonus-phase2 只读汇总 CLI', () => {
  it('--summary 输出 mode/outcome/differenceCount 与最近差异的归属、路径和旧新值', () => {
    const filePath = join(tempDir, 'summary.jsonl')
    const log = createDamageBonusPhase2JsonlSink({ filePath })
    log.sink(runEvent('legacy', 'call-legacy', 'selected', 0))
    log.sink(runEvent('conditional', 'call-conditional', 'selected', 0))
    log.sink(runEvent('comparison', 'call-comparison', 'differences', 2))
    for (const [callId, path, legacy, conditional] of [
      ['call-diff-1', 'damage', 120, 121],
      ['call-diff-2', 'breakdown[2].formula', '1 + 10%', '1 + 20%'],
    ] as const) {
      log.sink({
        kind: 'difference', mode: 'comparison', callId, snapshotId: 'snapshot-A', sourceBuffId: 'buff-1',
        teamId: 'team-1401', configId: 'config-c6', path, legacy, conditional,
      })
    }
    const result = runCli(filePath)
    expect(result.status).toBe(0)
    expect(result.stderr).toBe('')
    const output = JSON.parse(result.stdout)
    expect(output).toMatchObject({
      file: filePath,
      status: 'ok',
      runs: 3,
      byMode: { legacy: 1, conditional: 1, comparison: 1 },
      outcomes: { selected: 2, matched: 0, differences: 1, error: 0 },
      differenceCount: 2,
      recordedDifferences: 2,
    })
    expect(output.recentDifferences).toHaveLength(2)
    expect(output.recentDifferences[0]).toEqual({
      teamId: 'team-1401', configId: 'config-c6', callId: 'call-diff-2',
      path: 'breakdown[2].formula', legacy: '1 + 10%', conditional: '1 + 20%',
    })
    expect(output.recentDifferences[1]).toMatchObject({ callId: 'call-diff-1', path: 'damage', legacy: 120, conditional: 121 })
    console.info(`[damage-bonus-cli] path=${filePath} runs=3 differenceCount=2 recent=2`)
  })

  it('文件缺失与空文件均 exit 0、零汇总且状态明确；只读 CLI 不创建缺失文件', () => {
    const missingPath = join(tempDir, 'missing.jsonl')
    const missing = runCli(missingPath)
    expect(missing.status).toBe(0)
    expect(JSON.parse(missing.stdout)).toMatchObject({
      status: 'missing', runs: 0, differenceCount: 0, recordedDifferences: 0, recentDifferences: [],
    })
    expect(existsSync(missingPath)).toBe(false)

    const emptyPath = join(tempDir, 'empty.jsonl')
    writeFileSync(emptyPath, '', 'utf8')
    const empty = runCli(emptyPath)
    expect(empty.status).toBe(0)
    expect(JSON.parse(empty.stdout)).toMatchObject({
      status: 'empty', runs: 0, differenceCount: 0, recordedDifferences: 0, recentDifferences: [],
    })
    console.info(`[damage-bonus-cli-empty] missing=zero empty=zero path=${emptyPath}`)
  })
})
