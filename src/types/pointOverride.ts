/**
 * 点覆盖的数据面：重放现场 = 基线 + 运行差分 + 用户完整值覆盖。
 * 覆盖只作用在 withAnalysisScenario 的独立场景，绝不写 UI config store。
 */

/** 覆盖的作用面（展示分组 + 白名单校验用） */
export type PointOverrideScope =
  | 'team'
  | 'enemy'
  | 'buffs'
  | 'mechanics'
  | 'teammateBuff'
  | 'coverage'
  | 'anomaly'
  | 'resource'
  | 'axis'
  | 'misc'

/** 一条覆盖：value 始终是完整值，不是增量。path 只能由 POINT_KNOBS 生成。 */
export interface PointOverride {
  id: string
  path: string
  value: unknown
  scope: PointOverrideScope
  label: string
  source: 'user' | 'seed'
  unit?: string
  /** 生成它的白名单旋钮与原始参数；旧数据可缺省，path 仍会再校验。 */
  knobId?: string
  param?: string
}

export interface PointConstraintCheck {
  id: string
  label: string
  before: number | string | null
  after: number | string | null
  changed: boolean
  detail?: string
}

export interface PointRecomputeResult {
  damage: number
  baseDamage: number
  deltaDamage: number
  deltaPct: number | null
  checks: PointConstraintCheck[]
  overrideCount: number
  ms: number | null
}

export interface PointModLegendRow {
  id: string
  label: string
  text: string
  checks: string[]
  deltaPct: number | null
}

/** 白名单参数的一个人话选项（param 是 pathOf 的入参，不是显示文本）。 */
export interface PointKnobParamOption {
  value: string
  label: string
}

/** 白名单值选项；没有 options 的 string/json 旋钮由面板提供相应输入。 */
export interface PointKnobValueOption {
  value: string | number | boolean
  label: string
}

/**
 * 面板可消费的一个真实点级控件。
 * baselineValue/value 都是脱离 scene 与 UI store 的深拷贝；undefined 表示该完整值可新建。
 */
export interface PointOverrideControl {
  knobId: string
  param: string
  path: string
  group: string
  scope: PointOverrideScope
  kind: 'int' | 'float' | 'percent' | 'bool' | 'string' | 'json'
  label: string
  paramLabel?: string
  unit?: string
  baselineValue: unknown
  value: unknown
  overridden: boolean
  options?: readonly PointKnobValueOption[]
  allowCustomParam?: boolean
  jsonShape?: 'any' | 'object' | 'array' | 'object-or-null' | 'number-or-null'
}
