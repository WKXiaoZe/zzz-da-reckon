/**
 * P0-1b：15 条 token 判据的真实扫描面与统一 fail-closed 负控。
 * finalizer 直接取生产导出；这里不实现第二套覆盖判定逻辑。
 */
import { describe, expect, it } from 'vitest'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import * as tokenChecks from '../../../scripts/check-tokens.mjs'
import type { TokenCheckResult } from '../../../scripts/check-tokens.mjs'

interface TokenCoverage { unit: string; actual: number; source: string }
type CoverageResult = TokenCheckResult & { coverage?: TokenCoverage }

// scripts/check-tokens.d.mts 不在本任务允许改动清单内；用精确结构补上新增 JS 导出的类型。
const finalizeTokenCheckCoverage = (tokenChecks as unknown as {
  finalizeTokenCheckCoverage(results: CoverageResult[]): CoverageResult[]
}).finalizeTokenCheckCoverage

const checkId = (row: TokenCheckResult) => row.name.split(/[ (]/, 1)[0]
const coverageFailure = (row: CoverageResult) => row.detail.find(line => line.includes('coverage-fail'))
const cloneResults = (rows: CoverageResult[]): CoverageResult[] => rows.map(row => ({
  ...row,
  detail: [...row.detail],
  coverage: row.coverage ? { ...row.coverage } : undefined,
}))
const realResults = () => tokenChecks.runAllChecks().results as CoverageResult[]

const EXPECTED_IDS = [
  'tokens-defined', 'theme-parity', 'hardcoded-color', 'font-size', 'contrast',
  'alias', 'font-stack-parity', 'naive-token-reuse', 'scene-contrast',
  'scene-ink-closure', 'tinted-contrast', 'tinted-ink-closure', 'input-contrast',
  'halo-contrast', 'halo-ink-closure',
]

describe('P0-1b check-tokens 真实扫描面', () => {
  it('15 条全部有非空 unit、有限 actual>0 与来源表达式，actual 不取 violations', () => {
    const rows = realResults()
    expect(rows.map(checkId)).toEqual(EXPECTED_IDS)
    expect(rows).toHaveLength(15)
    for (const row of rows) {
      expect(row.coverage, checkId(row)).toBeDefined()
      expect(row.coverage!.unit.trim(), checkId(row)).not.toBe('')
      expect(Number.isFinite(row.coverage!.actual), checkId(row)).toBe(true)
      expect(row.coverage!.actual, checkId(row)).toBeGreaterThan(0)
      expect(row.coverage!.source.trim(), checkId(row)).not.toBe('')
      expect(coverageFailure(row), checkId(row)).toBeUndefined()
      console.log(`COVERAGE_ROW ${checkId(row)} | ${row.coverage!.unit} | ${row.coverage!.actual} | ${row.coverage!.source}`)
    }
    console.log(`BASELINE_COVERAGE_GREEN=${rows.filter(row => !coverageFailure(row)).length}/15`)
    console.log(`BASELINE_SEMANTIC_OK=${rows.filter(row => row.ok).length}/15`)
    for (const row of rows.filter(row => !row.ok)) {
      for (const line of row.detail.filter(line => !line.includes('coverage unit='))) {
        console.log(`SEMANTIC_RED ${checkId(row)} | ${line}`)
      }
    }
  })

  it('15 条逐一 actual=0 与 missing：同一生产 finalizer 只让目标行 coverage-fail，恢复后覆盖 15/15', () => {
    const baseline = realResults()
    for (const [index, original] of baseline.entries()) {
      const id = checkId(original)
      const zeroInput = cloneResults(baseline)
      zeroInput[index] = {
        ...zeroInput[index],
        coverage: { ...original.coverage!, actual: 0 },
      }
      const zeroRows = finalizeTokenCheckCoverage(zeroInput)
      const zeroFailures = zeroRows.filter(coverageFailure)
      expect(zeroFailures, `${id}: zero 必须只失败目标行`).toHaveLength(1)
      expect(checkId(zeroFailures[0]), id).toBe(id)
      expect(zeroRows[index].name, id).toBe(original.name)
      expect(zeroRows[index].ok, id).toBe(false)
      expect(zeroRows[index].blocking, id).toBe(true)
      const zeroText = `  ✗ coverage-fail unit="${original.coverage!.unit}" actual=0 (coverage actual must be >= 1)`
      expect(coverageFailure(zeroRows[index]), id).toBe(zeroText)
      console.log(`ZERO_NEGATIVE ${id} | ${zeroText}`)

      const missingInput = cloneResults(baseline)
      delete missingInput[index].coverage
      const missingRows = finalizeTokenCheckCoverage(missingInput)
      const missingFailures = missingRows.filter(coverageFailure)
      expect(missingFailures, `${id}: missing 必须只失败目标行`).toHaveLength(1)
      expect(checkId(missingFailures[0]), id).toBe(id)
      expect(missingRows[index].ok, id).toBe(false)
      expect(missingRows[index].blocking, id).toBe(true)
      const missingText = '  ✗ coverage-fail unit=<missing> actual=<missing> (coverage missing)'
      expect(coverageFailure(missingRows[index]), id).toBe(missingText)
      console.log(`MISSING_NEGATIVE ${id} | ${missingText}`)
    }

    const restored = finalizeTokenCheckCoverage(cloneResults(baseline))
    expect(restored).toEqual(baseline)
    expect(restored.filter(row => !coverageFailure(row))).toHaveLength(15)
    expect(restored.map(row => row.ok)).toEqual(baseline.map(row => row.ok))
    console.log(`RESTORED_COVERAGE_GREEN=${restored.filter(row => !coverageFailure(row)).length}/15`)
    console.log(`RESTORED_SEMANTIC_OK=${restored.filter(row => row.ok).length}/15`)
  })

  it('非有限 actual 与空白 unit 也统一 fail-closed；正常 coverage 不污染 detail 且重复执行幂等', () => {
    const [original] = realResults()
    for (const actual of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const [row] = finalizeTokenCheckCoverage([{
        ...original,
        coverage: { ...original.coverage!, actual },
      }])
      expect(row.ok).toBe(false)
      expect(coverageFailure(row)).toContain('coverage actual is not finite')
      expect(coverageFailure(row)).toContain(`actual=${String(actual)}`)
    }
    const [blank] = finalizeTokenCheckCoverage([{
      ...original,
      coverage: { ...original.coverage!, unit: '  ' },
    }])
    expect(blank.ok).toBe(false)
    expect(coverageFailure(blank)).toContain('coverage unit is blank')

    const once = finalizeTokenCheckCoverage(cloneResults(realResults()))
    const twice = finalizeTokenCheckCoverage(cloneResults(once))
    expect(twice).toEqual(once)
    for (const row of twice) {
      expect(row.detail.filter(line => line.includes('coverage unit='))).toHaveLength(0)
      expect(row.detail.some(line => line.includes('coverage-fail'))).toBe(false)
    }

    const [failed] = finalizeTokenCheckCoverage([{
      ...once[0],
      coverage: { ...once[0].coverage!, actual: 0 },
    }])
    const [failedTwice] = finalizeTokenCheckCoverage([failed])
    expect(failedTwice).toEqual(failed)
    expect(failedTwice.detail.filter(line => line.includes('coverage-fail'))).toHaveLength(1)
  })

  it('inventory 债务仍非门禁，但三条 inventory 的 coverage-fail 都必须阻断', () => {
    const rows = realResults()
    for (const id of ['hardcoded-color', 'font-size', 'alias']) {
      const original = rows.find(row => checkId(row) === id)!
      expect(original.kind, id).toBe('inventory')
      expect(original.blocking, id).toBe(false)
      expect(original.ok, id).toBe(true)
      const [failed] = finalizeTokenCheckCoverage([{
        ...original,
        coverage: { ...original.coverage!, actual: 0 },
      }])
      expect(failed.kind, id).toBe('semantic')
      expect(failed.blocking, id).toBe(true)
      expect(failed.ok, id).toBe(false)
    }
  })

  it('完整 runAllChecks 空 var 输入：tokens-defined 的真实扫描集合为 0，生产结果直接 FAIL', () => {
    const root = mkdtempSync(join(tmpdir(), 'tokens-empty-var-'))
    try {
      const files: Record<string, string> = {
        'src/App.vue': '<template><main /></template>',
        'src/components/charts/ResponseSurface3D.vue': '<template><div /></template>',
        'src/components/charts/TeamDamage3DChart.vue': '<template><div /></template>',
      }
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        writeFileSync(join(root, path), text)
      }
      mkdirSync(dirname(join(root, 'src/styles/global.css')), { recursive: true })
      copyFileSync(join(tokenChecks.ROOT, 'src/styles/global.css'), join(root, 'src/styles/global.css'))

      const output = tokenChecks.runAllChecks(root)
      const target = output.results.find(row => checkId(row) === 'tokens-defined') as CoverageResult
      expect(target.coverage!.unit).toBe('var-refs')
      expect(target.coverage!.actual).toBe(0)
      expect(target.ok).toBe(false)
      expect(target.blocking).toBe(true)
      expect(output.ok).toBe(false)
      const failure = '  ✗ coverage-fail unit="var-refs" actual=0 (coverage actual must be >= 1)'
      expect(coverageFailure(target)).toBe(failure)
      console.log(`FULL_CHECK_EMPTY_INPUT tokens-defined | ${failure} | production-ok=${output.ok}`)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
