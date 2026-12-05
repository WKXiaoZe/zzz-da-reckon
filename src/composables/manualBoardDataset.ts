/**
 * 人工记录板 → 自由对比数据契约的纯投影。
 *
 * 每个 BoardPoint 都是独立 scenario / series：即使同版本、同主 C 也不合并。
 * 本模块不重放场景、不求值；21Y 只读 point.evaluation，无 evaluation 的 legacy 点仅允许
 * teamTotalDamage 读人工 point.dps，其余指标保持 null。
 */
import { datasetFromFreeCompare, type AnalysisDataset } from '@/composables/analysis/dataset'
import {
  EMPTY_SERIES_SPEC,
  type AxisLevel,
  type SeriesSpec,
  type WorkBenchVariable,
  type WorkbenchScenario,
} from '@/composables/freeCompare/axes'
import type { FreeCompareResult, FreeCompareSeries } from '@/composables/freeCompare/engine'
import { metricDef } from '@/composables/freeCompare/metrics'
import { deltaPanelsOf, type DeltaPanel } from '@/composables/freeCompare/views'
import { membersOf, type BoardEvaluation, type BoardPoint } from '@/composables/manualBoard'

const UNKNOWN_VERSION_ID = 'unknown'

function versionOptionId(point: Pick<BoardPoint, 'versionNodeId'>): string {
  return point.versionNodeId.trim() || UNKNOWN_VERSION_ID
}

function scenarioIdOf(point: Pick<BoardPoint, 'id' | 'scenarioId'>): string {
  return point.scenarioId || point.id
}

/** 版本 x 档按点首次出现序去重；未定位版本集中显式落在 unknown，不猜版本。 */
export function manualBoardVariable(points: ReadonlyArray<BoardPoint>): WorkBenchVariable {
  const options: WorkBenchVariable['options'] = []
  const seen = new Set<string>()
  for (const point of points) {
    const id = versionOptionId(point)
    if (seen.has(id)) continue
    seen.add(id)
    options.push({ id, label: id === UNKNOWN_VERSION_ID ? '版本未知' : id })
  }
  return { id: 'manualBoardVersion', label: '版本', kind: 'scenario', options }
}

/** 场景与来源链原样透传；没有 scene 的 legacy 点不构造空场景。 */
export function manualBoardSeriesSpec(point: BoardPoint): SeriesSpec {
  const scenarioId = scenarioIdOf(point)
  const scene = point.poolScene ?? point.scene
  const provenance = point.provenance
  const scenario: SeriesSpec['scenario'] = scene
    ? {
        [versionOptionId(point)]: {
          scene,
          ...(provenance
            ? {
                ...(provenance.roomApplied === false ? {} : { room: provenance.room }),
                slotCodes: provenance.slotCodes,
                overrides: provenance.overrides,
                sceneSource: provenance.sceneSource,
                ...(provenance.origin ? { origin: provenance.origin } : {}),
              }
            : {}),
        } satisfies WorkbenchScenario,
      }
    : undefined
  return {
    id: scenarioId,
    label: point.label || point.id,
    kind: 'team',
    members: membersOf(point),
    code: EMPTY_SERIES_SPEC.code,
    ...(scenario ? { scenario } : {}),
    scenarioId,
    sourcePointId: point.id,
  }
}

function projectedValue(point: BoardPoint, metricId: string): number | null {
  const evaluated = point.evaluation?.metrics[metricId]
  if (Number.isFinite(evaluated)) return evaluated as number
  if (!point.evaluation && metricId === 'teamTotalDamage' && Number.isFinite(point.dps)) {
    return point.dps
  }
  return null
}

/** 已有点读数 → FreeCompareResult；结构性缺失与未求值都为 null，绝不填 0。 */
export function manualBoardResultFromPoints(
  points: ReadonlyArray<BoardPoint>,
  metricId: string,
): FreeCompareResult {
  const metric = metricDef(metricId)
  if (!metric) throw new Error(`未知人工记录板指标：${metricId}`)
  const variable = manualBoardVariable(points)
  const levels: AxisLevel[] = variable.options.map((option, x) => ({
    id: option.id,
    label: option.label,
    x,
    override: {},
  }))
  const workbenchEvaluations: NonNullable<FreeCompareResult['workbenchEvaluations']> = {}
  const series: FreeCompareSeries[] = points.map((point, seriesIndex) => {
    const spec = manualBoardSeriesSpec(point)
    const ownVersion = versionOptionId(point)
    const evaluations: Array<BoardEvaluation | null> = variable.options.map(option =>
      option.id === ownVersion ? point.evaluation ?? null : null,
    )
    workbenchEvaluations[spec.id] = evaluations
    const values = variable.options.map(option => option.id === ownVersion ? projectedValue(point, metricId) : null)
    const label = spec.label ?? spec.id
    return {
      id: spec.id,
      baseId: spec.id,
      label,
      shortLabel: label,
      buffTitle: null,
      values,
      skipped: values.filter(value => value === null).length,
      scenarioId: spec.scenarioId ?? spec.id,
      sourcePointId: point.id,
      lineStyle: seriesIndex % 2 === 0 ? 'solid' : 'dashed',
      pointShape: seriesIndex % 2 === 0 ? 'circle' : 'diamond',
      environmentSummary: point.evaluation?.environmentSummary ?? point.provenance?.environmentSummary ?? '',
    }
  })
  const environmentSummary = [...new Set(series.map(row => row.environmentSummary).filter(Boolean))].join(' | ')
  return {
    axisId: variable.id,
    axisLabel: variable.label,
    levels,
    series,
    slices: [{ id: '', label: '', series }],
    sliceLabel: null,
    metricId,
    metricLabel: metric.label,
    durationMs: 0,
    evaluations: 0,
    skipped: series.reduce((sum, row) => sum + row.skipped, 0),
    pickEvaluations: 0,
    environmentSummary,
    workbenchEvaluations,
  }
}

/** 长表仍由通用 dataset 单源投影，人工板不另造行格式。 */
export function manualBoardDataset(result: FreeCompareResult): AnalysisDataset {
  return datasetFromFreeCompare(result)
}

/** 默认以首系列为基准；零基、缺失与隐藏语义全部复用通用 delta 单源。 */
export function manualBoardDeltaPanels(result: FreeCompareResult): DeltaPanel[] {
  return deltaPanelsOf(result, result.series[0]?.id ?? '')
}
