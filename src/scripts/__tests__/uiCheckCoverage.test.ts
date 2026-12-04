/** P0-1：覆盖契约 fail-closed 与统一生产体检的回归。真实 DOM 负控由 --self-test 执行。 */
import { describe, expect, it } from 'vitest'
import {
  assessCoverage,
  assessUiReport,
  defaultDifficultyContract,
  resolveCoverageContract,
  selfTestContract,
  usage,
  type UiHealthReportInput,
} from '../../../scripts/lib/ui-check-coverage.mjs'

const curveArgv = [
  '--tab', '队伍对比', '--radio', '难度曲线', '--main-c',
  '--click', '计算曲线', '--wait-for', '.curve-seg',
]
const hierarchicalCurveArgv = [
  '--tab', '对比与规划/队伍对比', '--radio', '难度曲线', '--main-c',
  '--click', '计算曲线', '--wait-for', '.curve-seg',
]

function healthyReport(contract = selfTestContract()) {
  return {
    coverageSamples: contract.expectations.map((e) => ({
      name: e.name, selector: e.selector, declaredMin: e.min, matched: e.min, actual: e.min,
    })),
    labelOverlaps: [],
    tableOverflowX: [0],
  }
}

describe('P0-1 UI 覆盖契约', () => {
  it.each([
    ['旧别名', curveArgv],
    ['新完整路径', hierarchicalCurveArgv],
  ])('默认难度曲线%s自动带非零控件/摘要表/标注或曲线段/关键文本', (_label, argv) => {
    const contract = resolveCoverageContract(argv)!
    expect(contract.name).toBe('default-difficulty-curve')
    expect(contract.expectations).toHaveLength(3)
    expect(contract.requiredTexts).toEqual(['难度曲线', '计算曲线', '曲线摘要'])
    expect(contract.expectations.every((e) => e.min >= 1)).toBe(true)
    expect(contract.expectations[0].selector).toContain('.n-button')
    expect(contract.expectations[1].ancestorText).toBe('曲线摘要')
    expect(contract.expectations[2].selector).toContain('.curve-jump-label')
    expect(contract.expectations[2].selector).toContain('.curve-seg')
  })

  it('通用 step 用可重复 expect/expect-text，选择器末尾冒号前可含伪类', () => {
    const contract = resolveCoverageContract([
      '--step', 'tab:队伍配置', '--step', 'wait:时间截断',
      '--expect', '.n-button:not([disabled]):2', '--expect', '.detail-table-wrap:1',
      '--expect-text', '时间截断', '--expect-text', '队伍配置',
    ])!
    expect(contract.name).toBe('generic-steps')
    expect(contract.expectations.map((e) => [e.selector, e.min])).toEqual([
      ['.n-button:not([disabled])', 2], ['.detail-table-wrap', 1],
    ])
    expect(contract.requiredTexts).toEqual(['时间截断', '队伍配置'])
  })

  it.each([
    ['只有 step', ['--step', 'wait:任意文本']],
    ['缺必须文本', ['--step', 'wait:任意文本', '--expect', '.n-button:1']],
    ['缺可见选择器', ['--step', 'wait:任意文本', '--expect-text', '任意文本']],
    ['非默认固定流程', ['--tab', '复盘']],
    ['旧别名但非默认动作', ['--tab', '队伍对比']],
    ['层级 step 仍须显式契约', ['--step', 'tab:对比与规划/队伍对比']],
  ])('缺覆盖契约 fail-closed 并给迁移示例：%s', (_label, argv) => {
    expect(() => resolveCoverageContract(argv)).toThrow(/缺覆盖契约[\s\S]*--expect ".n-button:1"/)
  })

  it.each(['.n-button:0', '.n-button:-1', ':1', '.n-button:x'])('拒绝零/非法下限：%s', raw => {
    expect(() => resolveCoverageContract(['--step', 'wait:x', '--expect', raw, '--expect-text', 'x']))
      .toThrow(/覆盖契约/)
  })

  it('契约计数报告声明数与实测数；达标时生产退出码为 0', () => {
    const contract = defaultDifficultyContract()
    const report = healthyReport(contract)
    const result = assessUiReport(report, '难度曲线 计算曲线 曲线摘要', contract)
    expect(result.exitCode).toBe(0)
    expect(result.coverage.expectations.map((e) => [e.declaredMin, e.actual])).toEqual([[1, 1], [1, 1], [1, 1]])
    expect(result.coverage.texts.every((e) => e.actual === 1)).toBe(true)
  })

  it('选择器空集、不可见元素、缺文本与零下限全部 FAIL', () => {
    const contract = {
      name: 'bad', requiredTexts: ['存在', '缺失'],
      expectations: [
        { name: '空集', selector: '.missing', min: 1 },
        { name: '隐藏', selector: '.hidden', min: 1 },
        { name: '零下限', selector: '.zero', min: 0 },
      ],
    }
    const result = assessCoverage(contract, [
      { name: '空集', matched: 0, actual: 0 },
      { name: '隐藏', matched: 2, actual: 0 },
      { name: '零下限', matched: 2, actual: 2 },
    ], '只有存在')
    expect(result.failures.join('\n')).toContain('选择器空集')
    expect(result.failures.join('\n')).toContain('可见实测=0')
    expect(result.failures.join('\n')).toContain('下限必须 >=1')
    expect(result.failures.join('\n')).toContain('缺少必须文本')
  })

  it('help 明示最小数、缺契约 FAIL、层级新路径与 self-test', () => {
    expect(usage()).toContain('--tab 对比与规划/队伍对比')
    expect(usage()).toContain('--expect ".n-button:1"')
    expect(usage()).toContain('缺契约会 FAIL')
    expect(usage()).toContain('--self-test')
  })
})

describe('统一 DOM 生产判定', () => {
  const body = '难度曲线 计算曲线 曲线摘要'
  const injectionCases: [string, UiHealthReportInput, string][] = [
    ['表格横向溢出', { tableOverflowX: [4] }, '表格横向溢出 4px'],
    ['标注重叠', { labelOverlaps: [['甲', '乙']] }, '图上标注重叠 1 对'],
    ['原始浮点', {}, '页面显示未格式化的数值 1 处'],
  ]
  it.each(injectionCases)('%s 注入进入同一个 assessUiReport 且 exit=1', (_label, patch, expected) => {
    const contract = selfTestContract()
    const report = { ...healthyReport(contract), ...patch }
    const injectedBody = _label === '原始浮点' ? body + ' 2.7757914099116654' : body
    const result = assessUiReport(report, injectedBody, contract)
    expect(result.exitCode).toBe(1)
    expect(result.failures.join('\n')).toContain(expected)
    const restored = assessUiReport(healthyReport(contract), body, contract)
    expect(restored.exitCode).toBe(0)
  })
})
