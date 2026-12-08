import { describe, expect, it } from 'vitest'
// @ts-expect-error -- scripts 纯 JS 模块，沿用既有测试约定：不为它新建手写 .d.mts
import { analyzeTestDrift, computeEntriesFingerprint, formatTestDriftReport } from '../../../scripts/check-test-drift.mjs'

const a = 'src/a/__tests__/same.test.ts'
const b = 'src/b/__tests__/other.test.ts'

function analyze(baseline: Record<string, number>, current: Record<string, number>, allPaths = [a, b], ratio = 3) {
  return analyzeTestDrift({ baseline, current, allPaths, ratio })
}

describe('check-test-drift 纯分析核心', () => {
  it('① 负控：basename 基线遇到路径键当前表，全部 unresolvable 且退出非 0', () => {
    const result = analyze(
      { 'same.test.ts': 1, 'other.test.ts': 2 },
      { [a]: 10, [b]: 20 },
    )
    expect(result.unresolvable).toEqual(['same.test.ts', 'other.test.ts'])
    expect(result.unresolvable).toHaveLength(2)
    expect(result.compared).toBe(0)
    expect(result.exitCode).toBe(1)
    expect(formatTestDriftReport(result)).toContain('same.test.ts')
    expect(formatTestDriftReport(result)).toContain('基线键与当前表格式不兼容（basename → 路径换尺？）→ 重生成 baseline')
  })

  it('② 同格式且无漂移时 compared 全覆盖并 exit 0', () => {
    const result = analyze({ [a]: 2, [b]: 4 }, { [a]: 3, [b]: 5 })
    expect(result).toMatchObject({ compared: 2, total: 2, unresolvable: [], removed: [], drift: [], exitCode: 0 })
    expect(formatTestDriftReport(result)).toContain('No test-duration drift at or above 3x.')
  })

  it('③ 同格式 3.1× 触发 exit 1 并点名文件', () => {
    const result = analyze({ [a]: 1 }, { [a]: 3.1 }, [a])
    expect(result.drift).toEqual([{ file: a, oldSeconds: 1, newSeconds: 3.1, multiplier: 3.1 }])
    expect(result.exitCode).toBe(1)
    expect(formatTestDriftReport(result)).toContain(`- ${a}: 1s -> 3.1s (3.10x)`)
  })

  it('④ 同格式 2.9× 低于阈值，exit 0', () => {
    const result = analyze({ [a]: 1 }, { [a]: 2.9 }, [a])
    expect(result.drift).toEqual([])
    expect(result.compared).toBe(1)
    expect(result.exitCode).toBe(0)
  })

  it('⑤ 已删除基线文件进入 removed，不导致 exit 1', () => {
    const result = analyze({ 'gone.test.ts': 1, [a]: 1 }, { [a]: 1 }, [a])
    expect(result.removed).toEqual(['gone.test.ts'])
    expect(result.unresolvable).toEqual([])
    expect(result.exitCode).toBe(0)
    expect(formatTestDriftReport(result)).toContain('Removed baseline files (1; not failures):')
  })

  it('⑥ 输出覆盖率自证行，compared + unresolvable + removed === total', () => {
    const result = analyze(
      { [a]: 1, 'other.test.ts': 1, 'gone.test.ts': 1 },
      { [a]: 1, [b]: 1 },
    )
    const output = formatTestDriftReport(result)
    expect(output).toContain('compared 1 / total 3 keys（unresolvable 1, removed 1）')
    expect(result.compared + result.unresolvable.length + result.removed.length).toBe(result.total)
  })

  it('⑦ 重名 basename 不猜身份；两个精确路径键仍可比较', () => {
    const duplicate = 'src/b/__tests__/same.test.ts'
    const result = analyze(
      { 'same.test.ts': 1, [a]: 1, [duplicate]: 1 },
      { [a]: 1, [duplicate]: 1 },
      [a, duplicate],
    )
    expect(result.unresolvable).toEqual(['same.test.ts'])
    expect(result.compared).toBe(2)
    expect(result.total).toBe(3)
    expect(result.exitCode).toBe(1)
  })

  it('⑧ 任一表指纹不符都 exit 1，并明确提示可能被手改', () => {
    const result = analyzeTestDrift({
      baseline: { [a]: 1 },
      current: { [a]: 1 },
      allPaths: [a],
      currentFingerprint: '0000000000000000',
    })
    expect(result.compared).toBe(1)
    expect(result.drift).toEqual([])
    expect(result.fingerprintErrors).toHaveLength(1)
    expect(result.fingerprintErrors[0].table).toBe('current')
    expect(result.exitCode).toBe(1)
    expect(formatTestDriftReport(result)).toContain('✗ fingerprint 不符（表被手改过？）')
  })

  it('⑨ 合法 64 位指纹通过；entries 篡改后同一指纹必须失败', () => {
    const entries = { [a]: 1 }
    const currentFingerprint = computeEntriesFingerprint(entries)
    expect(currentFingerprint).toMatch(/^[0-9a-f]{64}$/)

    const valid = analyzeTestDrift({
      baseline: entries,
      current: entries,
      allPaths: [a],
      currentFingerprint,
    })
    expect(valid.fingerprintErrors).toEqual([])
    expect(valid.exitCode).toBe(0)

    const tamperedEntries = { [a]: 2 }
    const tampered = analyzeTestDrift({
      baseline: entries,
      current: tamperedEntries,
      allPaths: [a],
      currentFingerprint,
    })
    expect(tampered.fingerprintErrors).toEqual([{
      table: 'current',
      expected: currentFingerprint,
      actual: computeEntriesFingerprint(tamperedEntries),
    }])
    expect(tampered.exitCode).toBe(1)
  })
})
