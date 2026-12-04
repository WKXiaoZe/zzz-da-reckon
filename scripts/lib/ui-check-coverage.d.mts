/** scripts/lib/ui-check-coverage.mjs 的精确声明；运行时导出由 check-guards 14-C 对账。 */

export interface UiCoverageExpectation {
  name: string
  selector: string
  min: number
  ancestorSelector?: string
  ancestorText?: string
}

export interface UiCoverageContract {
  name: string
  expectations: UiCoverageExpectation[]
  requiredTexts: string[]
}

export interface UiCoverageSampleInput {
  name: string
  selector?: string
  declaredMin?: number
  matched?: number
  actual?: number
}

export interface UiCoverageExpectationResult {
  name: string
  selector?: string
  declaredMin: number
  matched: number
  actual: number
}

export interface UiCoverageTextResult {
  text: string
  declaredMin: number
  actual: number
}

export interface UiCoverageAssessment {
  name: string
  expectations: UiCoverageExpectationResult[]
  texts: UiCoverageTextResult[]
  failures: string[]
}

export type UiLabelPair = [textA: string | null, textB: string | null]

export interface UiCardMeasurement {
  title: string
  w: number
  h: number
}

export interface UiTableOverflowMeasurement {
  card: string
  overflowX: number
  widestCell: number
}

export interface UiDomReport {
  coverageSamples: UiCoverageExpectationResult[]
  polylines: number
  curveSegments: number
  dots: number
  jumpLabels: (string | null)[]
  labelOverlaps: UiLabelPair[]
  cards: UiCardMeasurement[]
  tableOverflow: UiTableOverflowMeasurement[]
  tableOverflowX: number[]
  summaryHeader: string[] | null
  goldSelectText: string | null
  firstSummaryGoldCell: string | null
  summaryFirstRow: string[] | null
  curveNote: string | null
  costNote: string | null
  errs: string[]
}

/** assessUiReport 只读取这三组体检字段，允许单元测试传最小报告。 */
export interface UiHealthReportInput {
  coverageSamples?: UiCoverageSampleInput[]
  labelOverlaps?: UiLabelPair[]
  tableOverflowX?: number[]
}

export interface UiAssessment {
  coverage: UiCoverageAssessment
  leaks: string[]
  failures: string[]
  exitCode: number
}

export interface UiInspectionReport extends UiDomReport {
  coverage: UiCoverageAssessment
  rawNumberLeaks: string[]
}

export interface UiInspection extends UiAssessment {
  bodyText: string
  report: UiInspectionReport
}

export declare function defaultDifficultyContract(): UiCoverageContract
export declare function selfTestContract(): UiCoverageContract
export declare function resolveCoverageContract(argv: string[]): UiCoverageContract | null
export declare function usage(): string
export declare function collectUiReport(contract: UiCoverageContract | null): UiDomReport
export declare function assessCoverage(
  contract: UiCoverageContract | null | undefined,
  samples: UiCoverageSampleInput[] | null | undefined,
  bodyText: string,
): UiCoverageAssessment
export declare function assessUiReport(
  report: UiHealthReportInput | null | undefined,
  bodyText: string,
  contract: UiCoverageContract | null,
): UiAssessment
export declare function inspectUi(
  evaluate: (expression: string) => Promise<UiDomReport | string>,
  contract: UiCoverageContract | null,
): Promise<UiInspection>
