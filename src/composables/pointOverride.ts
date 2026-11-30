/**
 * **点覆盖（局部修改）的旋钮白名单 + 纯函数**（用户 2026-11-29 需求）。
 *
 * > 「可以对已经计算的内容进行局部修改，然后局部重算画出新的图。修改包括所有东西」
 *
 * ## 为什么是「白名单旋钮」而不是「随便填一个路径」
 *
 * 直接把 `config.$state` 的任意路径开放给 UI 是最省事的写法，也是**最坏**的写法：
 * ① 用户改了什么没人说得清（要标注「该图做了哪些修改」，就不能有影子写入）；
 * ② 少一个 `Math.min/max` 就是引擎里的静默越界（影画 0–6、精炼 1–5、覆盖率 0–100）；
 * ③ 路径拼错零报错（`team.0.cinema` 写进去了，引擎读的是 `cinemaLevel`）。
 * ⇒ 每个可调项都在 `POINT_KNOBS` 里登记一次：**路径模板 + 类型 + 值域 + 人话标签**。
 * 加一项 = 往表里加一行（与 `freeCompare/metrics.ts` / `freeCompare/axes.ts` 同一套「注册表」思路）。
 *
 * ## 与「页面自己的编辑控件」的关系
 *
 * 本模块只负责**「点级」**——即「只改这一个计算点，不改这次的全局现场」；
 * 全局现场继续用 `stores/config.ts` 的 setter（那是页面的正常编辑）。覆盖是在
 * **该点的重放场景**里最后写的一层（见 `types/pointOverride.ts` 的解释），
 * 用户点「恢复原值」⇒ 覆盖清空 ⇒ 回到分析器原本算出来的那个点。
 *
 * ## 判据
 *
 * `__tests__/pointOverride.test.ts`：白名单闭包（每个 knob 的路径都能落到 config 上）/
 * 值域钳制 / upsert 去重 / 应用后重放现场逐键写入 / 字符串类只接受 catalog 里存在的 id。
 */
import {
  ACTION_COUNT_BOUNDS,
  clampActionCount,
  type ActionCountField,
  type EvalConfig,
} from '@/stores/config'
import type { PointKnobParamOption, PointKnobValueOption, PointOverride, PointOverrideControl, PointOverrideScope } from '@/types/pointOverride'
import type { PointScene } from '@/types/configDelta'

/**
 * 一类可调旋钮。
 *
 * `pathOf` 接受调用方给的参数（槽位号 / 机制设置 id / buff id…），返回 `config.$state` 的点路径；
 * 返回 `null` = 该参数组合不可覆盖（空槽、未知 id），UI 侧就不该把它列出来。
 */
export interface PointKnob {
  /** 旋钮 id（= 覆盖条目 id 的前缀；同一点内唯一） */
  id: string
  label: string
  scope: PointOverrideScope
  /** 参数 → config 点路径（`null` = 该参数组合不可覆盖） */
  pathOf(param: string): string | null
  /** 值域钳制（`null` = 该值不合法，拒绝写入） */
  clamp(param: string, value: number): number | null
  /** 值类型；json = 对象/数组/可空值的完整替换，不是 patch。 */
  kind: 'int' | 'float' | 'percent' | 'bool' | 'string' | 'json'
  /** 展示分组与可选值/参数选项（加法元数据，不改变既有调用方）。 */
  group?: string
  options?: readonly PointKnobValueOption[]
  paramsOf?: (baseline: Record<string, unknown>) => readonly PointKnobParamOption[]
  sampleParam?: string
  allowCustomParam?: boolean
  jsonShape?: PointOverrideControl['jsonShape']
  /** 应用覆盖时的附加形状校验。 */
  validate?: (value: unknown) => boolean
  /** 单位后缀（展示用；无单位省略） */
  unit?: string
  /** 标签里的参数说明（如「槽位」/「机制」）；省略 = 该旋钮无参数 */
  paramLabel?: string
}

/** 影画 0–6（与 `stores/config.ts#setCinemaLevel` 的钳制同源） */
const CINEMA_MIN = 0
const CINEMA_MAX = 6
/** 精炼 1–5（游戏里没有精炼 0；「无专武」是换一件音擎，不是把精炼降到 0） */
const MOD_MIN = 1
const MOD_MAX = 5

/** 槽位路径（0/1/2）；越界返回 null —— 不静默钳到 0（那会把「槽位填错」变成「改了主 C」） */
function slotPath(slot: number, field: string): string | null {
  if (!Number.isInteger(slot) || slot < 0 || slot > 2) return null
  return `team.${slot}.${field}`
}

/** 动态 id 是单个路径段；点号也必须编码，否则引擎按原 id 读取时会静默落空。 */
function pathSegment(raw: string): string | null {
  if (!raw || raw.includes('\0')) return null
  return encodeURIComponent(raw).replace(/\./g, '%2E')
}

function decodeSegment(raw: string): string | null {
  try {
    const value = decodeURIComponent(raw)
    return value === '__proto__' || value === 'prototype' || value === 'constructor' ? null : value
  } catch {
    return null
  }
}

function staticParams(): readonly PointKnobParamOption[] {
  return [{ value: '', label: '' }]
}

function slotParams(baseline: Record<string, unknown>): readonly PointKnobParamOption[] {
  const team = Array.isArray(baseline.team) ? baseline.team : []
  return team.map((raw, slot) => {
    const agentId = (raw as Record<string, unknown> | null)?.agentId
    return { value: String(slot), label: `槽位 ${slot + 1}${agentId ? `·${String(agentId)}` : ''}` }
  })
}

/**
 * **可调项注册表**（唯一事实源）。
 *
 * 分四段：① 队伍 / 配装；② 敌人；③ 机制与覆盖率；④ 战斗口径标量。
 * 字符串类（音擎 id / 套装 id / 驱动盘主词条）也要过白名单——它们是「换装备」，不是自由文本。
 */
export const POINT_KNOBS: ReadonlyArray<PointKnob> = [
  // ── ① 队伍 / 配装 ──
  {
    id: 'agent', label: '角色', scope: 'team', kind: 'string', group: '队伍与配装', paramLabel: '槽位', sampleParam: '0', paramsOf: slotParams,
    pathOf: p => slotPath(Number(p), 'agentId'),
    clamp: () => null,
  },
  {
    id: 'cinema', label: '影画', scope: 'team', kind: 'int', unit: '命', paramLabel: '槽位',
    pathOf: p => slotPath(Number(p), 'cinemaLevel'),
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(CINEMA_MIN, Math.min(CINEMA_MAX, Math.round(v))) : null),
  },
  {
    id: 'wengineMod', label: '音擎精炼', scope: 'team', kind: 'int', unit: '精', paramLabel: '槽位',
    pathOf: p => slotPath(Number(p), 'wEngineModLevel'),
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(MOD_MIN, Math.min(MOD_MAX, Math.round(v))) : null),
  },
  {
    id: 'wengine', label: '音擎', scope: 'team', kind: 'string', paramLabel: '槽位',
    pathOf: p => slotPath(Number(p), 'wEngineId'),
    clamp: () => null,
  },
  {
    id: 'potentialLevel', label: '潜能等级', scope: 'team', kind: 'int', unit: '级', paramLabel: '槽位',
    pathOf: p => slotPath(Number(p), 'potentialLevel'),
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(1, Math.min(6, Math.round(v))) : null),
  },
  {
    id: 'potentialEnabled', label: '潜能开关', scope: 'team', kind: 'bool', paramLabel: '槽位',
    pathOf: p => slotPath(Number(p), 'potentialEnabled'),
    clamp: (_p, v) => (v === 0 ? 0 : 1),
  },
  {
    id: 'fourPieceSet', label: '四件套', scope: 'team', kind: 'string', paramLabel: '槽位',
    pathOf: p => slotPath(Number(p), 'driveDisc.fourPieceSetId'),
    clamp: () => null,
  },
  {
    id: 'twoPieceSet', label: '二件套', scope: 'team', kind: 'string', paramLabel: '槽位',
    pathOf: p => slotPath(Number(p), 'driveDisc.twoPieceSetId'),
    clamp: () => null,
  },
  {
    id: 'thirdTwoPieceSet', label: '第三件二件套', scope: 'team', kind: 'string', paramLabel: '槽位',
    pathOf: p => slotPath(Number(p), 'driveDisc.thirdTwoPieceSetId'),
    clamp: () => null,
  },
  {
    id: 'mainStat', label: '驱动盘主词条', scope: 'team', kind: 'string', paramLabel: '槽位·号位',
    /** `param` 形态 = `<slot>.<4|5|6>`（如 `1.5` = 槽位 1 的 5 号位） */
    pathOf: p => {
      const [slotRaw, posRaw] = p.split('.')
      const pos = Number(posRaw)
      if (pos !== 4 && pos !== 5 && pos !== 6) return null
      return slotPath(Number(slotRaw), `driveDisc.mainStats.${pos}`)
    },
    clamp: () => null,
  },
  {
    id: 'actionCount', label: '交互次数', scope: 'team', kind: 'int', unit: '次', paramLabel: '槽位·字段',
    pathOf: p => {
      const [slotRaw, field] = p.split('.')
      if (!field || !(field in ACTION_COUNT_BOUNDS)) return null
      return slotPath(Number(slotRaw), field)
    },
    clamp: (p, v) => {
      const field = p.split('.')[1]
      if (!field || !(field in ACTION_COUNT_BOUNDS) || !Number.isFinite(v)) return null
      return clampActionCount(field as ActionCountField, Math.round(v))
    },
  },

  {
    id: 'globalBuffs', label: '全局 Buff（整表）', scope: 'buffs', kind: 'json', group: '全局 Buff', jsonShape: 'array', sampleParam: '',
    pathOf: p => (p === '' ? 'globalBuffs' : null),
    clamp: () => null,
    validate: value => Array.isArray(value),
  },

  // ── ② 敌人 ──
  {
    id: 'enemyHp', label: '敌人血量', scope: 'enemy', kind: 'float',
    pathOf: () => 'enemy.hp',
    clamp: (_p, v) => (Number.isFinite(v) && v >= 0 ? v : null),
  },
  {
    id: 'battleTime', label: '战斗时间', scope: 'enemy', kind: 'float', unit: 's',
    pathOf: () => 'enemy.battleTime',
    clamp: (_p, v) => (Number.isFinite(v) && v > 0 ? v : null),
  },
  {
    id: 'stunCountLock', label: '锁定失衡次数', scope: 'enemy', kind: 'int', unit: '次',
    pathOf: () => 'enemy.stunCountLock',
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(-1, Math.round(v)) : null),
  },

  // ── ③ 机制 / 覆盖率 / 队友 Buff ──
  {
    id: 'mechanic', label: '机制滑块', scope: 'mechanics', kind: 'float', paramLabel: '设置 id',
    pathOf: p => { const id = pathSegment(p); return id ? `mechanicSettings.${id}` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? v : null),
  },
  {
    id: 'teamMechanic', label: '队伍机制', scope: 'mechanics', kind: 'float', paramLabel: '设置 id',
    pathOf: p => { const id = pathSegment(p); return id ? `teamMechanicSettings.${id}` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? v : null),
  },
  {
    id: 'teammateBuffEnabled', label: '队友 Buff 开关', scope: 'teammateBuff', kind: 'bool', paramLabel: 'buff id',
    pathOf: p => { const id = pathSegment(p); return id ? `teammateBuffSelections.${id}.enabled` : null },
    clamp: (_p, v) => (v === 0 ? 0 : 1),
  },
  {
    id: 'teammateBuffCoverage', label: '队友 Buff 覆盖率', scope: 'teammateBuff', kind: 'percent', unit: '%', paramLabel: 'buff id',
    pathOf: p => { const id = pathSegment(p); return id ? `teammateBuffSelections.${id}.coverage` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null),
  },
  {
    id: 'wEngineCoverage', label: '音擎效果覆盖率', scope: 'coverage', kind: 'percent', unit: '%', paramLabel: '效果 id',
    pathOf: p => { const id = pathSegment(p); return id ? `wEngineEffectCoverages.${id}` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null),
  },
  {
    id: 'discCoverage', label: '驱动盘效果覆盖率', scope: 'coverage', kind: 'percent', unit: '%', paramLabel: '效果 id',
    pathOf: p => { const id = pathSegment(p); return id ? `discEffectCoverages.${id}` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null),
  },
  {
    id: 'anomalyRate', label: '异常利用率', scope: 'anomaly', kind: 'percent', unit: '%', paramLabel: '角色 id',
    pathOf: p => { const id = pathSegment(p); return id ? `anomalyUtilizationRates.${id}` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null),
  },

  // ── ④ 战斗口径标量 ──
  {
    id: 'interactionsLocked', label: '交互锁定', scope: 'misc', kind: 'bool',
    pathOf: () => 'interactionsLocked',
    clamp: (_p, v) => (v === 0 ? 0 : 1),
  },
  {
    id: 'timeWeightStrategy', label: '平A权重策略', scope: 'misc', kind: 'string',
    pathOf: () => 'timeWeightStrategy',
    clamp: () => null,
  },
]

/** knob id → 定义（诊断 / 反查标签用） */
export const POINT_KNOB_BY_ID: ReadonlyMap<string, PointKnob> = new Map(POINT_KNOBS.map(k => [k.id, k]))

/**
 * 允许被覆盖的 `$state` 根键（白名单）。
 *
 * 只收「用户在点级真的会改」的那几个根：`team` 决定配装、`enemy` 决定尺子、
 * `mechanicSettings` / 覆盖率 / 队友 buff 决定拐力。**不收** `appliedBoss` / `stunAxes` 这类
 * 结构复杂且没有单点语义的键（要换轴请换轴预设，别在点里改一半）。
 */
export const POINT_OVERRIDE_ROOTS: ReadonlySet<string> = new Set([
  'team',
  'globalBuffs',
  'enemy',
  'mechanicSettings',
  'teamMechanicSettings',
  'teammateBuffSelections',
  'wEngineEffectCoverages',
  'discEffectCoverages',
  'anomalyUtilizationRates',
  'anomalySettlementShares',
  'interactionsLocked',
  'timeWeightStrategy',
])


type JsonCloneResult = { ok: true; value: unknown } | { ok: false }

/** PointOverride.value 的 JSON 边界：拒绝 undefined/NaN/函数与原型污染键。 */
function cloneJsonValue(value: unknown): JsonCloneResult {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return { ok: true, value }
  if (typeof value === 'number') return Number.isFinite(value) ? { ok: true, value } : { ok: false }
  if (Array.isArray(value)) {
    const out: unknown[] = []
    for (const item of value) {
      const cloned = cloneJsonValue(item)
      if (!cloned.ok) return { ok: false }
      out.push(cloned.value)
    }
    return { ok: true, value: out }
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (key === '__proto__' || key === 'prototype' || key === 'constructor') return { ok: false }
      const cloned = cloneJsonValue(item)
      if (!cloned.ok) return { ok: false }
      out[key] = cloned.value
    }
    return { ok: true, value: out }
  }
  return { ok: false }
}

function jsonShapeAccepts(shape: PointOverrideControl['jsonShape'], value: unknown): boolean {
  if (!shape || shape === 'any') return true
  if (shape === 'array') return Array.isArray(value)
  if (shape === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value)
  if (shape === 'object-or-null') return value === null || (typeof value === 'object' && !Array.isArray(value))
  if (shape === 'number-or-null') return value === null || (typeof value === 'number' && Number.isFinite(value))
  return true
}

function cloneValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(item => cloneValue(item)) as T
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) out[key] = cloneValue(item)
  return out as T
}

/** 旧调用方手写的覆盖没有 knobId/param，只允许首版已经公开的这些精确叶路径。 */
const LEGACY_OVERRIDE_PATHS: ReadonlyArray<readonly [RegExp, PointKnob['kind']]> = [
  [/^team\.[0-2]\.(cinemaLevel|wEngineModLevel|potentialLevel|potentialEnabled|parryCount|dodgeCounterCount|blockCount|perfectBlockCount|dualCounterCount|assaultOrderCount)$/, 'float'],
  [/^team\.[0-2]\.wEngineId$/, 'string'],
  [/^team\.[0-2]\.driveDisc\.(fourPieceSetId|twoPieceSetId|thirdTwoPieceSetId)$/, 'string'],
  [/^team\.[0-2]\.driveDisc\.mainStats\.[456]$/, 'string'],
  [/^enemy\.(hp|battleTime|stunCountLock)$/, 'float'],
  [/^(mechanicSettings|teamMechanicSettings|wEngineEffectCoverages|discEffectCoverages|anomalyUtilizationRates)\.[^.]+$/, 'float'],
  [/^teammateBuffSelections\.[^.]+\.(enabled|coverage)$/, 'float'],
  [/^interactionsLocked$/, 'bool'],
  [/^timeWeightStrategy$/, 'string'],
  [/^globalBuffs$/, 'json'],
]

function valueAccepted(kind: PointKnob['kind'], value: unknown, knob?: PointKnob): boolean {
  if (kind === 'string') return typeof value === 'string'
  if (kind === 'json') {
    const cloned = cloneJsonValue(value)
    return cloned.ok && jsonShapeAccepts(knob?.jsonShape, cloned.value) && knob?.validate?.(cloned.value) !== false
  }
  return typeof value === 'number' && Number.isFinite(value)
}

function isWhitelistedOverride(o: PointOverride): boolean {
  if (o.knobId) {
    const knob = POINT_KNOB_BY_ID.get(o.knobId)
    return !!knob && knob.pathOf(o.param ?? '') === o.path && valueAccepted(knob.kind, o.value, knob)
  }
  return LEGACY_OVERRIDE_PATHS.some(([pattern, kind]) => pattern.test(o.path) && valueAccepted(kind, o.value))
}

/** 把 PointScene 合并成只读语义的深拷贝；delta 根键仍是完整值。 */
export function stateOfPointScene(scene: PointScene): Record<string, unknown> {
  const state = cloneValue(scene.base)
  for (const [key, value] of Object.entries(scene.delta)) state[key] = cloneValue(value)
  return state
}

/** 一条覆盖的稳定 id（同一点内唯一：同一 config 路径只留一条） */
export function overrideIdOf(path: string): string {
  return `ov:${path}`
}

/**
 * 新增 / 覆盖一条（**按 config 路径去重**：同一路径只留最后一条）。
 *
 * `value` 为 `string` 时不做数值钳制（字符串类旋钮的合法值由调用方按 catalog 校验，见 `isKnownWEngineId`）。
 * 返回**新数组**（调用方当不可变值用，便于 watch / 快照）。
 */
export function upsertOverride(
  list: readonly PointOverride[],
  knob: PointKnob,
  param: string,
  value: unknown,
  opts: { source?: PointOverride['source']; label?: string } = {},
): PointOverride[] {
  const path = knob.pathOf(param)
  if (!path) return [...list]
  const rootKey = path.split('.')[0]!
  if (!POINT_OVERRIDE_ROOTS.has(rootKey)) {
    throw new Error(`[pointOverride] 旋钮「${knob.id}」产出了不在白名单内的路径「${path}」`)
  }
  let normalized: unknown
  if (knob.kind === 'string') {
    if (typeof value !== 'string') return [...list]
    normalized = value
  } else if (knob.kind === 'json') {
    const cloned = cloneJsonValue(value)
    if (!cloned.ok || !jsonShapeAccepts(knob.jsonShape, cloned.value) || knob.validate?.(cloned.value) === false) return [...list]
    normalized = cloned.value
  } else {
    if (value === null || value === '') return [...list]
    normalized = clampKnobValue(knob, param, Number(value))
  }
  if (normalized === null) return [...list]
  const next: PointOverride = {
    id: overrideIdOf(path),
    path,
    value: normalized,
    scope: knob.scope,
    label: opts.label ?? (param ? `${knob.label}·${param}` : knob.label),
    source: opts.source ?? 'user',
    knobId: knob.id,
    param,
    ...(knob.unit ? { unit: knob.unit } : {}),
  }
  const rest = list.filter(o => o.path !== path)
  rest.push(next)
  return rest
}

/** 数值钳制入口（非法值返回 `null`，调用方据此**不写**而不是写 0） */
export function clampKnobValue(knob: PointKnob, param: string, value: number): number | null {
  if (knob.kind === 'string' || knob.kind === 'json') return null
  return knob.clamp(param, value)
}

/** 删除某条覆盖（按 id） */
export function removeOverride(list: readonly PointOverride[], id: string): PointOverride[] {
  return list.filter(o => o.id !== id)
}

/** 清空（恢复原值） */
export function clearOverrides(): PointOverride[] {
  return []
}

/** 覆盖条目的展示文案（图注 / tooltip 共用同一份，避免两处措辞漂移） */
export function describeOverride(o: PointOverride): string {
  const unit = o.unit ?? ''
  const rendered = typeof o.value === 'object' ? JSON.stringify(o.value) : String(o.value)
  const value = typeof o.value === 'boolean' ? (o.value ? '开' : '关') : `${rendered}${unit}`
  return `${o.label} → ${value}`
}

/** 一句话摘要（图注用；超过 `max` 条时截断并写「等 N 项」） */
export function summarizeOverrides(list: readonly PointOverride[], max = 3): string {
  if (list.length === 0) return ''
  const shown = list.slice(0, max).map(describeOverride).join('；')
  return list.length > max ? `${shown}；等 ${list.length} 项` : shown
}

/**
 * 把覆盖写进**一份现场**（`config.$state` 的可写视图）。
 *
 * 逐键命中：路径里遇到不存在的中间对象就就地建（`teammateBuffSelections.<id>.enabled` 第一次写时
 * 需要先有 `<id>` 这个对象）。数组下标按数字当键写（`team.0.cinemaLevel`）。
 *
 * ⚠ 只写 config 现场，**不读不写 UI store**：调用方必须在 `withAnalysisScenario` 的场景里调它
 * （见 `pointRecompute`），否则会把分析结果泄进用户正在编辑的配置。
 *
 * @returns 实际写入条数（路径非法 / 根键不在白名单的条目被跳过并计数）
 */
export function applyOverridesToState(
  state: Record<string, unknown>,
  overrides: readonly PointOverride[],
): { applied: number; skipped: string[] } {
  let applied = 0
  const skipped: string[] = []
  for (const o of overrides) {
    const segments = o.path.split('.').filter(Boolean)
    const rootKey = segments[0]
    if (!rootKey || !POINT_OVERRIDE_ROOTS.has(rootKey) || !isWhitelistedOverride(o)) { skipped.push(o.path); continue }
    const ok = writePath(state, segments, o.value)
    if (ok) applied++
    else skipped.push(o.path)
  }
  return { applied, skipped }
}

/** 在隔离 config 上应用覆盖；角色等结构性变化走同一套 setter/同步动作。 */
export function applyOverridesToConfig(
  config: EvalConfig,
  overrides: readonly PointOverride[],
): { applied: number; skipped: string[] } {
  const state = config.$state as unknown as Record<string, unknown>
  const valid: PointOverride[] = []
  const skipped: string[] = []
  for (const o of overrides) {
    const root = o.path.split('.')[0]
    if (!root || !POINT_OVERRIDE_ROOTS.has(root) || !isWhitelistedOverride(o)) skipped.push(o.path)
    else valid.push(o)
  }
  let applied = 0
  const structural = valid.filter(o => o.knobId === 'agent' || o.knobId === 'team' || o.knobId === 'teamMember')
  for (const o of structural) {
    let ok = false
    if (o.knobId === 'agent') {
      const slot = Number(o.param)
      if (Number.isInteger(slot) && slot >= 0 && slot <= 2 && typeof o.value === 'string') {
        config.setAgent(slot, o.value)
        ok = config.team[slot]?.agentId === o.value
      }
    } else {
      ok = writePath(state, o.path.split('.').filter(Boolean), o.value)
    }
    if (ok) applied++
    else skipped.push(o.path)
  }
  if (structural.length > 0) config.syncTeammateBuffsFromTeam()

  for (const o of valid) {
    if (structural.includes(o)) continue
    const slot = Number(o.param?.split('.')[0])
    let ok = true
    switch (o.knobId) {
      case 'cinema': config.setCinemaLevel(slot, Number(o.value)); break
      case 'wengineMod': config.setWEngineModLevel(slot, Number(o.value)); break
      case 'potentialLevel': config.setPotentialLevel(slot, Number(o.value)); break
      case 'potentialEnabled': config.setPotentialEnabled(slot, Boolean(o.value)); break
      case 'wengine': config.setWEngine(slot, String(o.value)); break
      case 'fourPieceSet': config.setFourPieceSet(slot, String(o.value)); break
      case 'twoPieceSet': config.setTwoPieceSet(slot, String(o.value)); break
      case 'thirdTwoPieceSet': config.setThirdTwoPieceSet(slot, String(o.value)); break
      case 'mainStat': {
        const position = Number(o.param?.split('.')[1])
        if (position !== 4 && position !== 5 && position !== 6) { ok = false; break }
        config.setMainStat(slot, position, String(o.value)); break
      }
      case 'actionCount': {
        const field = o.param?.split('.')[1] as ActionCountField | undefined
        if (!field || !(field in ACTION_COUNT_BOUNDS)) { ok = false; break }
        config.setActionCount(slot, field, Number(o.value)); break
      }
      case 'teammateBuffEnabled': config.toggleTeammateBuff(o.param ?? '', Boolean(o.value)); break
      case 'teammateBuffCoverage': config.setTeammateBuffCoverage(o.param ?? '', Number(o.value)); break
      case 'timeWeightStrategy': config.setTimeWeightStrategy(o.value as Parameters<EvalConfig['setTimeWeightStrategy']>[0]); break
      default: {
        const knob = o.knobId ? POINT_KNOB_BY_ID.get(o.knobId) : undefined
        const value = knob?.kind === 'bool' ? Boolean(o.value) : o.value
        ok = writePath(state, o.path.split('.').filter(Boolean), value)
      }
    }
    if (ok) applied++
    else skipped.push(o.path)
  }
  return { applied, skipped }
}

/** 按路径写值（返回是否写成功） */
function writePath(root: Record<string, unknown>, segments: string[], value: unknown): boolean {
  let node: unknown = root
  for (let i = 0; i < segments.length - 1; i++) {
    const key = decodeSegment(segments[i]!)
    if (!key || node === null || typeof node !== 'object') return false
    const record = node as Record<string, unknown>
    const current = record[key]
    if (current === null || typeof current !== 'object') {
      // 中间对象缺失 ⇒ 就地建（对象 / 数组按下一段是不是纯数字决定）
      record[key] = /^\d+$/.test(segments[i + 1]!) ? [] : {}
    }
    node = record[key]
  }
  const last = decodeSegment(segments[segments.length - 1]!)
  if (!last || node === null || typeof node !== 'object') return false
  ;(node as Record<string, unknown>)[last] = cloneValue(value)
  return true
}

/** 读路径（测试 / 诊断用；读不到返回 `undefined`） */
export function readPath(root: unknown, path: string): unknown {
  let node: unknown = root
  for (const raw of path.split('.').filter(Boolean)) {
    const key = decodeSegment(raw)
    if (!key || node === null || typeof node !== 'object') return undefined
    node = (node as Record<string, unknown>)[key]
  }
  return node
}

/**
 * 从冻结的点级 state 物化面板控件。返回的每个值都深拷贝，调用方改它不会反写 scene。
 * 没有 paramsOf 的旋钮是无参数控件；动态参数枚举由注册表自己的 paramsOf 提供。
 */
export function buildPointOverrideControls(
  baseline: Record<string, unknown>,
  overrides: readonly PointOverride[] = [],
): PointOverrideControl[] {
  const byPath = new Map(overrides.map(o => [o.path, o]))
  const out: PointOverrideControl[] = []
  for (const knob of POINT_KNOBS) {
    const params = knob.paramsOf?.(baseline) ?? staticParams()
    for (const param of params) {
      const path = knob.pathOf(param.value)
      if (!path) continue
      const override = byPath.get(path)
      const baselineValue = cloneValue(readPath(baseline, path))
      out.push({
        knobId: knob.id,
        param: param.value,
        path,
        group: knob.group ?? knob.scope,
        scope: knob.scope,
        kind: knob.kind,
        label: param.label ? `${knob.label}·${param.label}` : knob.label,
        ...(knob.paramLabel ? { paramLabel: knob.paramLabel } : {}),
        ...(knob.unit ? { unit: knob.unit } : {}),
        baselineValue,
        value: override ? cloneValue(override.value) : cloneValue(baselineValue),
        overridden: override !== undefined,
        ...(knob.options ? { options: knob.options } : {}),
        ...(knob.allowCustomParam ? { allowCustomParam: true } : {}),
        ...(knob.jsonShape ? { jsonShape: knob.jsonShape } : {}),
      })
    }
  }
  return out
}

/**
 * 覆盖清单是否等价（内容比较，用于「有没有改动」判断与 watch 去重）。
 * 不比较 `source` / `label`——它们是展示元数据，改动不影响重算结果。
 */
export function overridesEqual(a: readonly PointOverride[], b: readonly PointOverride[]): boolean {
  if (a.length !== b.length) return false
  const byPath = new Map(b.map(o => [o.path, o.value]))
  return a.every(o => byPath.has(o.path) && JSON.stringify(byPath.get(o.path)) === JSON.stringify(o.value))
}
