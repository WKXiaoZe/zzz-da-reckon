/**
 * check-tokens 的扫描面闭合：没有真实候选时，0 违规不能冒充 PASS。
 * 该 finalizer 由 runAllChecks 在政策归并后调用；测试也用同一入口做负向注入。
 */
const COVERAGE_DETAIL_RE = /^  [·✗] coverage(?:-fail)? /

const printable = value => {
  if (value === undefined) return '<missing>'
  if (typeof value === 'number' && Number.isNaN(value)) return 'NaN'
  return String(value)
}

/**
 * 保留正常判据的 name/ok/detail 语义，只追加覆盖读数。
 * 覆盖失败是工具链自身失效，必须越过 inventory/changed 降级而阻断。
 */
export function finalizeTokenCheckCoverage(results) {
  return results.map(result => {
    const coverage = result.coverage
    const unit = typeof coverage?.unit === 'string' ? coverage.unit.trim() : ''
    const actual = coverage?.actual
    const detail = result.detail.filter(line => !COVERAGE_DETAIL_RE.test(line))
    let reason = ''
    if (!coverage || typeof coverage !== 'object') reason = 'coverage missing'
    else if (!unit) reason = 'coverage unit is blank'
    else if (!Number.isFinite(actual)) reason = 'coverage actual is not finite'
    else if (actual < 1) reason = 'coverage actual must be >= 1'

    const reading = `unit=${unit ? JSON.stringify(unit) : '<missing>'} actual=${printable(actual)}`
    if (reason) {
      return {
        ...result,
        ok: false,
        kind: 'semantic',
        blocking: true,
        severity: 'error',
        detail: [...detail, `  ✗ coverage-fail ${reading} (${reason})`],
      }
    }
    return {
      ...result,
      coverage: { ...coverage, unit },
      // 正常覆盖只走 metadata；detail 是失败/债务协议，附加信息会被 ui-check 负控当成 failure。
      detail,
    }
  })
}
