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
} from '@/stores/config'
import type { PointOverride, PointOverrideScope } from '@/types/pointOverride'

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
  /** 数值类型（决定输入控件与展示格式） */
  kind: 'int' | 'float' | 'percent' | 'bool' | 'string'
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

/**
 * **可调项注册表**（唯一事实源）。
 *
 * 分四段：① 队伍 / 配装；② 敌人；③ 机制与覆盖率；④ 战斗口径标量。
 * 字符串类（音擎 id / 套装 id / 驱动盘主词条）也要过白名单——它们是「换装备」，不是自由文本。
 */
export const POINT_KNOBS: ReadonlyArray<PointKnob> = [
  // ── ① 队伍 / 配装 ──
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
    pathOf: p => (p ? `mechanicSettings.${p}` : null),
    clamp: (_p, v) => (Number.isFinite(v) ? v : null),
  },
  {
    id: 'teamMechanic', label: '队伍机制', scope: 'mechanics', kind: 'float', paramLabel: '设置 id',
    pathOf: p => (p ? `teamMechanicSettings.${p}` : null),
    clamp: (_p, v) => (Number.isFinite(v) ? v : null),
  },
  {
    id: 'teammateBuffEnabled', label: '队友 Buff 开关', scope: 'teammateBuff', kind: 'bool', paramLabel: 'buff id',
    pathOf: p => (p ? `teammateBuffSelections.${p}.enabled` : null),
    clamp: (_p, v) => (v === 0 ? 0 : 1),
  },
  {
    id: 'teammateBuffCoverage', label: '队友 Buff 覆盖率', scope: 'teammateBuff', kind: 'percent', unit: '%', paramLabel: 'buff id',
    pathOf: p => (p ? `teammateBuffSelections.${p}.coverage` : null),
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null),
  },
  {
    id: 'wEngineCoverage', label: '音擎效果覆盖率', scope: 'coverage', kind: 'percent', unit: '%', paramLabel: '效果 id',
    pathOf: p => (p ? `wEngineEffectCoverages.${p}` : null),
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null),
  },
  {
    id: 'discCoverage', label: '驱动盘效果覆盖率', scope: 'coverage', kind: 'percent', unit: '%', paramLabel: '效果 id',
    pathOf: p => (p ? `discEffectCoverages.${p}` : null),
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null),
  },
  {
    id: 'anomalyRate', label: '异常利用率', scope: 'anomaly', kind: 'percent', unit: '%', paramLabel: '角色 id',
    pathOf: p => (p ? `anomalyUtilizationRates.${p}` : null),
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
  value: number | string,
  opts: { source?: PointOverride['source']; label?: string } = {},
): PointOverride[] {
  const path = knob.pathOf(param)
  if (!path) return [...list]
  const rootKey = path.split('.')[0]!
  if (!POINT_OVERRIDE_ROOTS.has(rootKey)) {
    throw new Error(`[pointOverride] 旋钮「${knob.id}」产出了不在白名单内的路径「${path}」`)
  }
  const normalized = knob.kind === 'string' ? value : clampKnobValue(knob, param, Number(value))
  if (normalized === null) return [...list]
  const next: PointOverride = {
    id: overrideIdOf(path),
    path,
    value: normalized,
    scope: knob.scope,
    label: opts.label ?? (param ? `${knob.label}·${param}` : knob.label),
    source: opts.source ?? 'user',
    ...(knob.unit ? { unit: knob.unit } : {}),
  }
  const rest = list.filter(o => o.path !== path)
  rest.push(next)
  return rest
}

/** 数值钳制入口（非法值返回 `null`，调用方据此**不写**而不是写 0） */
export function clampKnobValue(knob: PointKnob, param: string, value: number): number | null {
  if (knob.kind === 'string') return null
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
  const value = typeof o.value === 'boolean' ? (o.value ? '开' : '关') : `${String(o.value)}${unit}`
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
    if (!rootKey || !POINT_OVERRIDE_ROOTS.has(rootKey)) { skipped.push(o.path); continue }
    const ok = writePath(state, segments, o.value)
    if (ok) applied++
    else skipped.push(o.path)
  }
  return { applied, skipped }
}

/** 按路径写值（返回是否写成功） */
function writePath(root: Record<string, unknown>, segments: string[], value: unknown): boolean {
  let node: unknown = root
  for (let i = 0; i < segments.length - 1; i++) {
    const key = segments[i]!
    if (node === null || typeof node !== 'object') return false
    const record = node as Record<string, unknown>
    const current = record[key]
    if (current === null || typeof current !== 'object') {
      // 中间对象缺失 ⇒ 就地建（对象 / 数组按下一段是不是纯数字决定）
      record[key] = /^\d+$/.test(segments[i + 1]!) ? [] : {}
    }
    node = record[key]
  }
  const last = segments[segments.length - 1]!
  if (node === null || typeof node !== 'object') return false
  ;(node as Record<string, unknown>)[last] = value
  return true
}

/** 读路径（测试 / 诊断用；读不到返回 `undefined`） */
export function readPath(root: unknown, path: string): unknown {
  let node: unknown = root
  for (const key of path.split('.').filter(Boolean)) {
    if (node === null || typeof node !== 'object') return undefined
    node = (node as Record<string, unknown>)[key]
  }
  return node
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
