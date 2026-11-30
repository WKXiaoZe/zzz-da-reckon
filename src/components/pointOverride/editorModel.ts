import {
  POINT_KNOB_BY_ID,
  overrideIdOf,
  upsertOverride,
  type PointKnob,
} from '@/composables/pointOverride'
import { MAIN_STAT_CANDIDATES } from '@/composables/mainStatMarginal'
import type {
  PointKnobValueOption,
  PointOverride,
  PointOverrideControl as PublicPointOverrideControl,
  PointOverrideScope,
} from '@/types/pointOverride'

/** 正式公共面 + 可选展示元数据；value 可由 controls 或 overrides 提供。 */
export interface PointOverrideControl extends Omit<PublicPointOverrideControl, 'value'> {
  value?: unknown
  min?: number
  max?: number
  step?: number
  description?: string
  itemTemplate?: unknown
}

export type PointOverrideOption = PointKnobValueOption

export interface EditorSlotRow {
  slot: number
  name: string
  cinema: number | null
  mod: number | null
  potential: number | null
  potentialEnabled?: boolean | null
  mainStats?: Partial<Record<4 | 5 | 6, string>>
}

export type EditorRegion = 'outer' | 'inner'
export type EditorGroup = 'team' | 'equipment' | 'enemy' | 'buffs' | 'mechanics' | 'coverage' | 'anomaly' | 'axis' | 'misc'
export type EditorControlKind = 'number' | 'slider' | 'switch' | 'select' | 'text' | 'json'

export interface EditorField {
  key: string
  control: PointOverrideControl
  knob: PointKnob
  region: EditorRegion
  group: EditorGroup
  controlKind: EditorControlKind
  label: string
  originalValue: unknown
  value: unknown
  override?: PointOverride
  modified: boolean
  options: PointOverrideOption[]
  min?: number
  max?: number
  step?: number
  /** 比率型百分比：UI 显示 0–100，写回 0–1。 */
  percentScale: 1 | 100
}

export interface EditorModelInput {
  overrides: readonly PointOverride[]
  slots: readonly EditorSlotRow[]
  enemyHp: number | null
  battleTime: number | null
  stunCountLock: number | null
  controls?: readonly PointOverrideControl[]
}

export const EDITOR_GROUP_LABELS: Record<EditorGroup, string> = {
  team: '队伍', equipment: '配装词条', enemy: '敌人', buffs: 'Buff',
  mechanics: '机制', coverage: '覆盖率', anomaly: '异常', axis: '轴', misc: '其它',
}

const OUTER_SCOPES = new Set<PointOverrideScope>(['team', 'enemy', 'buffs'])

export function editorGroupOf(scope: PointOverrideScope, group = ''): EditorGroup {
  const key = group.toLowerCase()
  if (key.includes('equip') || key.includes('配装') || key.includes('词条')) return 'equipment'
  if (key.includes('buff') || key.includes('增益')) return scope === 'teammateBuff' ? 'coverage' : 'buffs'
  if (key.includes('cover') || key.includes('覆盖')) return 'coverage'
  if (key.includes('anomal') || key.includes('异常')) return 'anomaly'
  if (key.includes('axis') || key.includes('轴')) return 'axis'
  if (key.includes('mechan') || key.includes('机制')) return 'mechanics'
  if (key.includes('enemy') || key.includes('敌')) return 'enemy'
  if (key.includes('team') || key.includes('队伍') || key.includes('角色')) return 'team'
  if (scope === 'team') return 'team'
  if (scope === 'enemy') return 'enemy'
  if (scope === 'buffs') return 'buffs'
  if (scope === 'coverage' || scope === 'teammateBuff') return 'coverage'
  if (scope === 'anomaly') return 'anomaly'
  if (scope === 'axis') return 'axis'
  if (scope === 'mechanics') return 'mechanics'
  return 'misc'
}

function normalizeOptions(options: PointOverrideControl['options']): PointOverrideOption[] {
  return (options ?? []).map(option => ({ label: String(option.label), value: option.value }))
}

function isRatioPercent(control: PointOverrideControl): boolean {
  if (control.kind !== 'percent') return false
  if (control.max === 1 || control.knobId === 'anomalyRate' || /settlement|share/i.test(control.knobId)) return true
  return typeof control.baselineValue === 'number' && control.baselineValue >= 0 && control.baselineValue <= 1
    && control.min === 0 && control.max === 1
}

function fieldFromControl(
  control: PointOverrideControl,
  knob: PointKnob,
  override: PointOverride | undefined,
): EditorField {
  const teamLevelKnobs = new Set(['agent', 'team', 'teamSlot', 'cinema', 'potentialLevel', 'potentialEnabled', 'actionCount'])
  const describedGroup = editorGroupOf(control.scope, control.group)
  const group = control.scope === 'team' && describedGroup === 'equipment' && teamLevelKnobs.has(control.knobId) ? 'team' : describedGroup
  const options = normalizeOptions(control.options)
  const controlKind: EditorControlKind = control.kind === 'json'
    ? 'json'
    : control.kind === 'bool'
      ? 'switch'
      : control.kind === 'string'
        ? (options.length > 0 ? 'select' : 'text')
        : (control.kind === 'percent' || control.knobId === 'mechanic' || control.knobId === 'teamMechanic')
          ? 'slider'
          : 'number'
  const percentScale = isRatioPercent(control) ? 100 : 1
  const numericBaseline = typeof control.baselineValue === 'number' ? control.baselineValue : null
  const sliderMax = control.max ?? (control.kind === 'percent'
    ? 100
    : numericBaseline !== null && numericBaseline >= 0 && numericBaseline <= 1 ? 1 : 100)
  return {
    key: control.path,
    control,
    knob,
    region: OUTER_SCOPES.has(control.scope) ? 'outer' : 'inner',
    group,
    controlKind,
    label: control.label,
    originalValue: control.baselineValue,
    value: override ? override.value : control.baselineValue,
    ...(override ? { override } : {}),
    modified: control.overridden || override !== undefined,
    options,
    ...(control.min !== undefined ? { min: control.min } : controlKind === 'slider' ? { min: 0 } : {}),
    ...(control.max !== undefined ? { max: control.max } : controlKind === 'slider' ? { max: sliderMax } : {}),
    ...(control.step !== undefined ? { step: control.step } : controlKind === 'slider' ? { step: control.kind === 'percent' ? (percentScale === 100 ? 0.01 : 1) : 0.01 } : {}),
    percentScale,
  }
}

function legacyControl(
  knob: PointKnob,
  param: string,
  baselineValue: unknown,
  group: string,
  options?: PointOverrideControl['options'],
): PointOverrideControl | null {
  const path = knob.pathOf(param)
  if (!path) return null
  return {
    knobId: knob.id, param, path, group, scope: knob.scope, kind: knob.kind,
    label: param ? `${knob.label}·${param}` : knob.label, ...(knob.paramLabel ? { paramLabel: knob.paramLabel } : {}),
    ...(knob.unit ? { unit: knob.unit } : {}), baselineValue,
    ...(options ? { options } : {}), overridden: false,
  }
}

/** 旧 props 的兼容面；只生成已有白名单旋钮，不读取当前全局 config。 */
function legacyFields(input: EditorModelInput, knobs: ReadonlyMap<string, PointKnob>): EditorField[] {
  const byPath = new Map(input.overrides.map(override => [override.path, override]))
  const controls: PointOverrideControl[] = []
  for (const row of input.slots) {
    const slot = String(row.slot)
    const entries: Array<[string, unknown, string]> = [
      ['cinema', row.cinema, 'team'],
      ['wengineMod', row.mod, 'equipment'],
      ['potentialLevel', row.potential, 'team'],
      ['potentialEnabled', row.potentialEnabled ?? null, 'team'],
    ]
    for (const [knobId, value, group] of entries) {
      const knob = knobs.get(knobId)
      const control = knob ? legacyControl(knob, slot, value, group) : null
      if (control) controls.push(control)
    }
    const mainStat = knobs.get('mainStat')
    if (mainStat) {
      for (const pos of [4, 5, 6] as const) {
        const param = `${slot}.${pos}`
        const options = MAIN_STAT_CANDIDATES[pos].map(value => ({ value, label: value }))
        const control = legacyControl(mainStat, param, row.mainStats?.[pos] ?? null, 'equipment', options)
        if (control) controls.push(control)
      }
    }
  }
  for (const [knobId, value] of [
    ['enemyHp', input.enemyHp], ['battleTime', input.battleTime], ['stunCountLock', input.stunCountLock],
  ] as const) {
    const knob = knobs.get(knobId)
    const control = knob ? legacyControl(knob, '', value, 'enemy') : null
    if (control) controls.push(control)
  }

  // 旧 overrides 里可能已有机制/覆盖率等参数：即使还没有 controls，也必须可找、可撤销。
  for (const override of input.overrides) {
    if (controls.some(control => control.path === override.path)) continue
    for (const knob of knobs.values()) {
      const param = override.label.startsWith(`${knob.label}·`) ? override.label.slice(knob.label.length + 1) : ''
      if (knob.pathOf(param) !== override.path) continue
      controls.push({
        knobId: knob.id, param, path: override.path, group: override.scope, scope: override.scope,
        kind: knob.kind, label: override.label, ...(override.unit ? { unit: override.unit } : {}),
        baselineValue: null, overridden: true,
      })
      break
    }
  }
  return controls.flatMap(control => {
    const knob = knobs.get(control.knobId)
    return knob ? [fieldFromControl(control, knob, byPath.get(control.path))] : []
  })
}

export function buildEditorFields(
  input: EditorModelInput,
  knobs: ReadonlyMap<string, PointKnob> = POINT_KNOB_BY_ID,
): EditorField[] {
  if (!input.controls || input.controls.length === 0) return legacyFields(input, knobs)
  const byPath = new Map(input.overrides.map(override => [override.path, override]))
  const fields = input.controls.flatMap(control => {
    const knob = knobs.get(control.knobId)
    // controls 也是白名单投影；路径与 knob 不一致时宁可不渲染，不开放任意路径。
    if (!knob || knob.pathOf(control.param) !== control.path) return []
    return [fieldFromControl(control, knob, byPath.get(control.path))]
  })
  // A 的 controls 未覆盖的旧字段仍可撤销；正常完整 controls 不会触发这一分支。
  const known = new Set(fields.map(field => field.key))
  const missing = legacyFields({ ...input, controls: undefined }, knobs).filter(field => !known.has(field.key) && field.modified)
  return [...fields, ...missing]
}

/** 所有写入仍经 POINT_KNOBS；json 由 A 扩充后的 upsertOverride 接收完整结构值。 */
export function setEditorValue(
  overrides: readonly PointOverride[],
  field: EditorField,
  value: unknown,
): PointOverride[] {
  if (field.controlKind === 'select' && field.options.length > 0
    && !field.options.some(option => option.value === value)) return [...overrides]
  if (field.controlKind === 'switch') value = value ? 1 : 0
  if (field.controlKind === 'slider' || field.controlKind === 'number') {
    if (value === null || value === '') return overrides.filter(override => override.path !== field.key)
    const numeric = Number(value)
    if (!Number.isFinite(numeric)) return [...overrides]
    value = numeric / field.percentScale
  }
  const label = field.control.label
  return upsertOverride(
    overrides,
    field.knob,
    field.control.param,
    value as never,
    { label: label.includes('·') ? label : (field.control.param ? `${label}·${field.control.param}` : label) },
  )
}

export function resetEditorValue(overrides: readonly PointOverride[], field: EditorField): PointOverride[] {
  return overrides.filter(override => override.path !== field.key)
}

export interface EditorFieldFilter {
  region: EditorRegion
  query: string
  onlyModified: boolean
  activeSlot: number | null
}

export function filterEditorFields(fields: readonly EditorField[], filter: EditorFieldFilter): EditorField[] {
  const needle = filter.query.trim().toLowerCase()
  return fields.filter(field => {
    if (field.region !== filter.region) return false
    if (filter.onlyModified && !field.modified) return false
    if (filter.region === 'outer' && filter.activeSlot !== null && field.control.scope === 'team'
      && !field.control.path.startsWith(`team.${filter.activeSlot}.`)) return false
    if (!needle) return true
    return [field.label, field.control.param, field.control.path, EDITOR_GROUP_LABELS[field.group]]
      .some(text => String(text ?? '').toLowerCase().includes(needle))
  })
}

export function fieldValueText(value: unknown, unit = '', percentScale: 1 | 100 = 1): string {
  if (value === null || value === undefined || value === '') return '未采集'
  if (typeof value === 'boolean' || value === 0 || value === 1 && unit === '') {
    if (typeof value === 'boolean') return value ? '开' : '关'
  }
  if (typeof value === 'number') {
    const shown = value * percentScale
    return `${Number.isInteger(shown) ? String(shown) : shown.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}${unit}`
  }
  if (typeof value === 'object') {
    if (Array.isArray(value)) return `${value.length} 行`
    return `${Object.keys(value as Record<string, unknown>).length} 个字段`
  }
  return `${String(value)}${unit}`
}

export function cloneStructured<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T
}

export { overrideIdOf }
