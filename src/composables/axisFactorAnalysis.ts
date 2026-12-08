import type { EvalConfig } from '@/stores/config'
import { cloneConfigState } from '@/composables/analysisScenario'
import { IMPACT_VARIABLES, type ImpactVariable } from '@/core/impactVars'
import { compareAxisSequences, type AxisSequenceCompareInput } from '@/composables/axisSequenceComparison'
import type { FreeCompareResult, FreeCompareSeries, FreeCompareSlice } from '@/composables/freeCompare/engine'
import type { AxisLevel } from '@/composables/freeCompare/axes'

export interface AxisFactorVariable extends ImpactVariable<EvalConfig> {}

const CINEMA_VARIABLES: AxisFactorVariable[] = [0, 1, 2].map(slot => ({
  id: `axisCinema:${slot}`,
  label: `槽 ${slot + 1} 命座（0–6）`,
  group: '轴对比 · 命座',
  defaultRange: [0, 6],
  suffix: '命',
  read: config => config.team[slot]?.cinemaLevel ?? 0,
  write: (config, value) => {
    const char = config.team[slot]
    if (char) char.cinemaLevel = Math.max(0, Math.min(6, Math.round(value)))
  },
}))

/**
 * 轴对比固定窗口形状，Boss 原始失衡时长由操作板统一换算，不能再作为扫描变量形成假维度。
 * 其它变量直接复用伤害影响分析的同一份读写表。
 */
const ENVIRONMENT_VARIABLES: AxisFactorVariable[] = IMPACT_VARIABLES
  .filter(variable => variable.id !== 'stunTime')
  .map(variable => ({
    ...variable,
    read: config => variable.read(config),
    write: (config, value) => variable.write(config, value),
  }))

export const AXIS_FACTOR_VARIABLES: readonly AxisFactorVariable[] = [
  ...CINEMA_VARIABLES,
  ...ENVIRONMENT_VARIABLES,
]

export const DEFAULT_AXIS_FACTOR_X = 'axisCinema:0'
export const DEFAULT_AXIS_FACTOR_Y = 'stunVulnerability'
export const DEFAULT_AXIS_FACTOR_X_VALUES = [0, 1, 2, 3, 4, 5, 6]
export const DEFAULT_AXIS_FACTOR_Y_VALUES = [1, 1.25, 1.5, 1.75, 2]

export function axisFactorVariable(id: string): AxisFactorVariable {
  const variable = AXIS_FACTOR_VARIABLES.find(candidate => candidate.id === id)
  if (!variable) throw new Error(`未知的轴因素变量：${id}`)
  return variable
}

function validateAxisFactorValues(variable: AxisFactorVariable, values: readonly number[]): void {
  if (!variable.id.startsWith('axisCinema:')) return
  const [min, max] = variable.defaultRange
  const invalid = values.find(value => !Number.isInteger(value) || value < min || value > max)
  if (invalid !== undefined) {
    throw new Error(`${variable.label}采样必须是 ${min}–${max} 的整数，收到 ${invalid}`)
  }
}

// @fact ui:轴对比/012采样 口径: 连续文本 012 按 Number 解析为单一数值 12，不拆成 0/1/2；合法 0,1,2 经分隔符解析、Set 去重与排序后仍是三个独立采样 | 据 总工@2026-12-09·复核@2026-12-09 | 验 src/composables/__tests__/axisFactorAnalysis.test.ts（5条） | 锚 src/composables/axisFactorAnalysis.ts#parseAxisFactorValues | 信 确认 | ⟳复核: 采样解析变化时，重跑axisFactorAnalysis，确认012=12且0/1/2保持三个独立采样 | 到期 2027-03-31
export function parseAxisFactorValues(text: string, integer = false): number[] {
  const values = [...new Set(text.split(/[，,\s]+/).filter(Boolean).map(token => {
    const value = Number(token)
    if (!Number.isFinite(value)) throw new Error(`采样值“${token}”不是有限数字`)
    return integer ? Math.round(value) : value
  }))].sort((a, b) => a - b)
  if (values.length === 0) throw new Error('至少填写一个采样值')
  if (values.length > 20) throw new Error('单个维度最多 20 个采样值（二维总格数会按轴数继续放大）')
  return values
}

/**
 * @fact ui:轴对比/二维采样文本 口径: 输入中保留中间态，失焦/Enter/生成提交时按既有解析结果规范显示前导零与科学计数法；连续数字不拆分，排序去重语义不变 | 据 总工@2026-12-09·复核@2026-12-09 | 验 src/composables/__tests__/axisFactorAnalysis.test.ts | 锚 src/composables/axisFactorAnalysis.ts#normalizeAxisFactorValuesText | 信 确认 | ⟳复核: 采样文本提交逻辑变化时，重跑规范化断言，确认前导零与科学计数法规范化且排序去重不变 | 到期 2027-03-31
 */
export function normalizeAxisFactorValuesText(text: string, integer = false): string {
  return parseAxisFactorValues(text, integer).join(', ')
}

export interface AxisFactorAnalysisOptions {
  xId: string
  xValues: readonly number[]
  yId: string
  yValues: readonly number[]
  signal?: AbortSignal
  onProgress?: (completed: number, total: number) => void
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('已取消二维因素分析', 'AbortError')
}

function levelLabel(variable: AxisFactorVariable, value: number): string {
  if (variable.id.startsWith('axisCinema:')) return `${value} 命`
  return `${value}${variable.suffix ?? ''}`
}

/**
 * @fact ui:轴对比/二维因素分析 口径: X/Y 复用 impactVars 并补三槽 0–6 命变量；每个 (X,Y) 格完整求值当前全部轴，Z=各轴 totalDamage；结果直接复用 FreeCompareResult，3D/切片/表格只是同一结果的投影，不另写伤害估算 | 据 用户@2026-11-29「伤害计算可以给个二维因素分析……x是6命座，y是boss不同的失衡易伤，z就是伤害」·复核@2026-12-02 | 验 src/composables/__tests__/axisFactorAnalysis.test.ts | 锚 src/composables/axisFactorAnalysis.ts#computeAxisFactorAnalysis | 信 确认
 * ⟳复核: 若自由对比结果契约改为任意维度原生输入，或轴引擎支持批量网格，重核自定义 axisId 与逐格求值路径 | 到期 2027-06-30
 * 每个 (x,y) 格都完整求值全部轴；图表只读本函数产出的 FreeCompareResult。
 */
export async function computeAxisFactorAnalysis(
  input: AxisSequenceCompareInput,
  options: AxisFactorAnalysisOptions,
): Promise<FreeCompareResult> {
  if (options.xId === options.yId) throw new Error('X 与 Y 不能选择同一个因素')
  if (options.xValues.length === 0 || options.yValues.length === 0) throw new Error('X 与 Y 都至少需要一个采样值')
  const axes = input.axes && input.axes.length > 0 ? input.axes : [input.beforeAxis, input.afterAxis]
  if (axes.length === 0) throw new Error('请先添加至少一条轴')
  // 固定整轮基准：否则扫描途中改主界面会让后面的格子混用另一份队伍/怪物配置。
  const frozenInput: AxisSequenceCompareInput = {
    ...input,
    source: { ...input.source, $state: cloneConfigState(input.source.$state) },
  }
  const xVariable = axisFactorVariable(options.xId)
  const yVariable = axisFactorVariable(options.yId)
  const xValues = [...options.xValues]
  const yValues = [...options.yValues]
  validateAxisFactorValues(xVariable, xValues)
  validateAxisFactorValues(yVariable, yValues)
  const started = Date.now()
  const matrix: Array<Array<Array<number | null>>> = []
  const total = xValues.length * yValues.length
  let completed = 0
  options.onProgress?.(0, total)
  for (const y of yValues) {
    const row: Array<Array<number | null>> = []
    for (const x of xValues) {
      throwIfAborted(options.signal)
      const comparison = await compareAxisSequences({
        ...frozenInput,
        axes,
        configureScenario(config) {
          input.configureScenario?.(config)
          xVariable.write(config, x)
          yVariable.write(config, y)
        },
      })
      row.push(comparison.sides.map(side => side.totalDamage))
      completed += 1
      options.onProgress?.(completed, total)
    }
    matrix.push(row)
  }
  throwIfAborted(options.signal)
  const slices: FreeCompareSlice[] = yValues.map((y, yi) => {
    const series: FreeCompareSeries[] = axes.map((axis, ai) => ({
      id: `axis:${ai}`,
      baseId: `axis:${ai}`,
      label: axis.name || `轴 ${ai + 1}`,
      buffTitle: null,
      values: xValues.map((_, xi) => matrix[yi]?.[xi]?.[ai] ?? null),
      skipped: 0,
      shortLabel: axis.name || `轴 ${ai + 1}`,
    }))
    return { id: `factor:${options.yId}:${y}`, label: levelLabel(yVariable, y), series }
  })
  const levels: AxisLevel[] = xValues.map(x => ({ x, label: levelLabel(xVariable, x), override: {} }))
  return {
    axisId: options.xId,
    axisLabel: xVariable.label,
    levels,
    series: slices[0]?.series ?? [],
    slices,
    sliceLabel: yVariable.label,
    metricId: 'teamTotalDamage',
    metricLabel: '轴总伤（含修正）',
    durationMs: Date.now() - started,
    evaluations: total * axes.length,
    skipped: 0,
    pickEvaluations: 0,
    environmentSummary: `${axes.length} 条轴 · ${total} 个 (X,Y) 网格 · 每格独立整队求值；分时段 Buff 与窗口规则沿用当前操作板`,
  }
}
