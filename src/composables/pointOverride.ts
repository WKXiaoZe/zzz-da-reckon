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
import { getAgentMechanic, getRegisteredMechanicSettings } from '@/mechanics'
import { STANDARD_ENEMY_DEBUFF_ELEMENTS } from '@/utils/damageElements'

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
  return field ? `team.${slot}.${field}` : `team.${slot}`
}

/** 动态 id 是单个路径段；点号也必须编码，否则引擎按原 id 读取时会静默落空。 */
function pathSegment(raw: string): string | null {
  if (!raw || raw.includes('\0') || raw === '__proto__' || raw === 'prototype' || raw === 'constructor') return null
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


const BOOL_OPTIONS = [
  { value: 0, label: '关' },
  { value: 1, label: '开' },
] as const

function fixedPath(path: string): (param: string) => string | null {
  return param => (param === '' ? path : null)
}

function finite(_param: string, value: number): number | null {
  return Number.isFinite(value) ? value : null
}

function nonNegative(_param: string, value: number): number | null {
  return Number.isFinite(value) && value >= 0 ? value : null
}

function nonNegativeInt(_param: string, value: number): number | null {
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : null
}

function ratio(_param: string, value: number): number | null {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : null
}

function percent(_param: string, value: number): number | null {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null
}

function mapParams(root: string): (baseline: Record<string, unknown>) => readonly PointKnobParamOption[] {
  return baseline => {
    const value = baseline[root]
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return []
    return Object.keys(value as Record<string, unknown>).map(key => ({ value: key, label: key }))
  }
}

function indexedParams(root: string): (baseline: Record<string, unknown>) => readonly PointKnobParamOption[] {
  return baseline => {
    const value = baseline[root]
    return Array.isArray(value)
      ? value.map((_row, index) => ({ value: String(index), label: `第 ${index + 1} 行` }))
      : []
  }
}

function mainStatParams(baseline: Record<string, unknown>): readonly PointKnobParamOption[] {
  return slotParams(baseline).flatMap(slot => [4, 5, 6].map(position => ({
    value: `${slot.value}.${position}`,
    label: `${slot.label}·${position} 号位`,
  })))
}

function actionParams(baseline: Record<string, unknown>): readonly PointKnobParamOption[] {
  return slotParams(baseline).flatMap(slot => Object.keys(ACTION_COUNT_BOUNDS).map(field => ({
    value: `${slot.value}.${field}`,
    label: `${slot.label}·${field}`,
  })))
}

function teamAgentParams(baseline: Record<string, unknown>): readonly PointKnobParamOption[] {
  const team = Array.isArray(baseline.team) ? baseline.team : []
  return team.flatMap((raw, slot) => {
    const agentId = (raw as Record<string, unknown> | null)?.agentId
    return typeof agentId === 'string' && agentId ? [{ value: agentId, label: `槽位 ${slot + 1}·${agentId}` }] : []
  })
}

const COMMON_MECHANIC_IDS = [
  'optimizer.substatCap', 'optimizer.totalSteps2', 'optimizer.totalSteps3', 'optimizer.totalSteps4',
  'guarantee.stun', 'guarantee.fury', 'time.comboAlignAbsorbRatio', 'stunVuln.noAxisVulnShare',
  'wind.infectionCoverage', 'wind.infectionTargetSlot', 'boss.counterAssistReplace', 'boss.counterAssistSlot',
] as const

function mechanicParams(baseline: Record<string, unknown>): readonly PointKnobParamOption[] {
  const current = baseline.mechanicSettings
  const ids = new Set<string>(COMMON_MECHANIC_IDS)
  if (current && typeof current === 'object' && !Array.isArray(current)) Object.keys(current).forEach(id => ids.add(id))
  for (const setting of getRegisteredMechanicSettings()) ids.add(setting.id)
  return [...ids].sort().map(id => ({ value: id, label: id }))
}


function teamMechanicParams(baseline: Record<string, unknown>): readonly PointKnobParamOption[] {
  const ids = new Set<string>()
  const current = baseline.teamMechanicSettings
  if (current && typeof current === 'object' && !Array.isArray(current)) Object.keys(current).forEach(id => ids.add(id))
  const team = Array.isArray(baseline.team) ? baseline.team : []
  team.forEach((raw, ownerSlot) => {
    const agentId = (raw as Record<string, unknown> | null)?.agentId
    const drop = typeof agentId === 'string' ? getAgentMechanic(agentId)?.teammateDrop : undefined
    if (!drop) return
    for (let slot = 0; slot < 3; slot++) {
      if (slot !== ownerSlot) ids.add(`${drop.settingPrefix}:${slot}`)
    }
  })
  return [...ids].sort().map(id => ({ value: id, label: id }))
}

function anomalySettlementParams(baseline: Record<string, unknown>): readonly PointKnobParamOption[] {
  const current = baseline.anomalySettlementShares
  const ids = new Set<string>()
  if (current && typeof current === 'object' && !Array.isArray(current)) Object.keys(current).forEach(id => ids.add(id))
  for (const agent of teamAgentParams(baseline)) {
    for (const element of STANDARD_ENEMY_DEBUFF_ELEMENTS) ids.add(`${element}:${agent.value}`)
  }
  return [...ids].sort().map(id => ({ value: id, label: id }))
}

function resistanceParams(): readonly PointKnobParamOption[] {
  return (['damage', 'stun', 'anomaly'] as const).flatMap(kind =>
    STANDARD_ENEMY_DEBUFF_ELEMENTS.map(element => ({ value: `${kind}.${element}`, label: `${kind}·${element}` })),
  )
}

function resistanceTableParams(): readonly PointKnobParamOption[] {
  return ['damage', 'stun', 'anomaly'].map(kind => ({ value: kind, label: kind }))
}

function comboAlignParams(baseline: Record<string, unknown>): readonly PointKnobParamOption[] {
  const table = baseline.comboAlignOverrides
  if (!table || typeof table !== 'object' || Array.isArray(table)) return []
  return Object.entries(table as Record<string, unknown>).flatMap(([agentId, moves]) => {
    if (!moves || typeof moves !== 'object' || Array.isArray(moves)) return []
    return Object.keys(moves).map(moveId => ({ value: `${agentId}:${moveId}`, label: `${agentId}·${moveId}` }))
  })
}

function axisActionParams(baseline: Record<string, unknown>): readonly PointKnobParamOption[] {
  const axes = baseline.stunAxes
  if (!Array.isArray(axes)) return []
  return axes.flatMap((raw, axisIndex) => {
    const actions = (raw as Record<string, unknown> | null)?.actions
    if (!Array.isArray(actions)) return []
    return actions.map((_action, actionIndex) => ({ value: `${axisIndex}.${actionIndex}`, label: `轴 ${axisIndex + 1}·动作 ${actionIndex + 1}` }))
  })
}

function jsonKnob(
  id: string,
  label: string,
  scope: PointOverrideScope,
  path: string | ((param: string) => string | null),
  jsonShape: PointOverrideControl['jsonShape'],
  extra: Partial<PointKnob> = {},
): PointKnob {
  return {
    id, label, scope, kind: 'json', jsonShape,
    pathOf: typeof path === 'string' ? fixedPath(path) : path,
    clamp: () => null,
    ...extra,
  }
}

function numericKnob(
  id: string,
  label: string,
  scope: PointOverrideScope,
  path: string | ((param: string) => string | null),
  clamp: PointKnob['clamp'] = nonNegative,
  extra: Partial<PointKnob> = {},
): PointKnob {
  return { id, label, scope, kind: 'float', pathOf: typeof path === 'string' ? fixedPath(path) : path, clamp, ...extra }
}

function enemyNumericKnobs(): PointKnob[] {
  const rows: Array<[string, string, string, PointKnob['clamp']?]> = [
    ['enemyStunValue', '失衡值', 'stunValue', nonNegative],
    ['enemyStunTime', '失衡时间', 'stunTime', nonNegative],
    ['enemyStunVuln', '失衡易伤倍率', 'stunVuln', nonNegative],
    ['enemyDefense', '怪物防御', 'defense', nonNegative],
    ['enemyLevel', '怪物等级', 'level', nonNegativeInt],
    ['enemyAnomalyCoeff', '异常条系数', 'anomalyCoeff', nonNegative],
    ['enemyBossAnomalyCoeff', '危局异常系数', 'bossAnomalyCoeff', nonNegative],
    ['enemyBossStunGift', 'Boss 赠送失衡', 'bossStunGift', finite],
    ['enemyShieldCount', '秽盾数量', 'shieldCount', nonNegativeInt],
    ['enemyEnergyShield', '能量盾数量', 'energyShield', nonNegativeInt],
    ['enemyInvincibleTime', 'Boss 无敌时间', 'invincibleTime', nonNegative],
  ]
  return rows.map(([id, label, field, clamp]) => numericKnob(id, label, 'enemy', `enemy.${field}`, clamp, { group: '敌人与抗性', ...(field === 'stunTime' || field === 'invincibleTime' ? { unit: 's' } : {}) }))
}

function isObject(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validTeam(value: unknown): boolean {
  return Array.isArray(value) && value.length === 3 && value.every((member, slot) =>
    isObject(member) && (member as Record<string, unknown>).slot === slot && typeof (member as Record<string, unknown>).agentId === 'string',
  )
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
  jsonKnob('team', '队伍（三人完整数组）', 'team', 'team', 'array', { group: '队伍与配装', validate: validTeam }),
  jsonKnob('teamMember', '队伍成员（完整对象）', 'team', p => slotPath(Number(p), ''), 'object', {
    group: '队伍与配装', paramsOf: slotParams, sampleParam: '0', paramLabel: '槽位', validate: isObject,
  }),
  jsonKnob('driveDisc', '驱动盘配置（完整对象）', 'team', p => slotPath(Number(p), 'driveDisc'), 'object', {
    group: '队伍与配装', paramsOf: slotParams, sampleParam: '0', paramLabel: '槽位', validate: isObject,
  }),
  jsonKnob('subStatAllocation', '副词条分配（完整表）', 'team', p => slotPath(Number(p), 'driveDisc.subStatAllocation'), 'object', {
    group: '队伍与配装', paramsOf: slotParams, sampleParam: '0', paramLabel: '槽位', validate: isObject,
  }),
  {
    id: 'cinema', label: '影画', scope: 'team', kind: 'int', unit: '命', paramLabel: '槽位', group: '队伍与配装', paramsOf: slotParams, sampleParam: '0',
    pathOf: p => slotPath(Number(p), 'cinemaLevel'),
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(CINEMA_MIN, Math.min(CINEMA_MAX, Math.round(v))) : null),
  },
  {
    id: 'wengineMod', label: '音擎精炼', scope: 'team', kind: 'int', unit: '精', paramLabel: '槽位', group: '队伍与配装', paramsOf: slotParams, sampleParam: '0',
    pathOf: p => slotPath(Number(p), 'wEngineModLevel'),
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(MOD_MIN, Math.min(MOD_MAX, Math.round(v))) : null),
  },
  {
    id: 'wengine', label: '音擎', scope: 'team', kind: 'string', paramLabel: '槽位', group: '队伍与配装', paramsOf: slotParams, sampleParam: '0',
    pathOf: p => slotPath(Number(p), 'wEngineId'),
    clamp: () => null,
  },
  {
    id: 'potentialLevel', label: '潜能等级', scope: 'team', kind: 'int', unit: '级', paramLabel: '槽位', group: '队伍与配装', paramsOf: slotParams, sampleParam: '0',
    pathOf: p => slotPath(Number(p), 'potentialLevel'),
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(1, Math.min(6, Math.round(v))) : null),
  },
  {
    id: 'potentialEnabled', label: '潜能开关', scope: 'team', kind: 'bool', paramLabel: '槽位', group: '队伍与配装', paramsOf: slotParams, sampleParam: '0', options: BOOL_OPTIONS,
    pathOf: p => slotPath(Number(p), 'potentialEnabled'),
    clamp: (_p, v) => (v === 0 ? 0 : 1),
  },
  {
    id: 'fourPieceSet', label: '四件套', scope: 'team', kind: 'string', paramLabel: '槽位', group: '队伍与配装', paramsOf: slotParams, sampleParam: '0',
    pathOf: p => slotPath(Number(p), 'driveDisc.fourPieceSetId'),
    clamp: () => null,
  },
  {
    id: 'twoPieceSet', label: '二件套', scope: 'team', kind: 'string', paramLabel: '槽位', group: '队伍与配装', paramsOf: slotParams, sampleParam: '0',
    pathOf: p => slotPath(Number(p), 'driveDisc.twoPieceSetId'),
    clamp: () => null,
  },
  {
    id: 'thirdTwoPieceSet', label: '第三件二件套', scope: 'team', kind: 'string', paramLabel: '槽位', group: '队伍与配装', paramsOf: slotParams, sampleParam: '0',
    pathOf: p => slotPath(Number(p), 'driveDisc.thirdTwoPieceSetId'),
    clamp: () => null,
  },
  {
    id: 'mainStat', label: '驱动盘主词条', scope: 'team', kind: 'string', paramLabel: '槽位·号位', group: '队伍与配装', paramsOf: mainStatParams, sampleParam: '0.4',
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
    id: 'actionCount', label: '交互次数', scope: 'team', kind: 'int', unit: '次', paramLabel: '槽位·字段', group: '交互与战斗口径', paramsOf: actionParams, sampleParam: '0.parryCount',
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

  jsonKnob('globalBuffRow', '全局 Buff 行（完整对象）', 'buffs', p => /^\d+$/.test(p) ? `globalBuffs.${p}` : null, 'object', {
    group: '全局 Buff', paramsOf: indexedParams('globalBuffs'), sampleParam: '0', paramLabel: '行号', validate: isObject,
  }),
  numericKnob('globalBuffValue', '全局 Buff 数值', 'buffs', p => /^\d+$/.test(p) ? `globalBuffs.${p}.value` : null, finite, {
    group: '全局 Buff', paramsOf: indexedParams('globalBuffs'), sampleParam: '0', paramLabel: '行号',
  }),
  {
    id: 'globalBuffEnabled', label: '全局 Buff 开关', scope: 'buffs', kind: 'bool', group: '全局 Buff',
    paramsOf: indexedParams('globalBuffs'), sampleParam: '0', paramLabel: '行号', options: BOOL_OPTIONS,
    pathOf: p => /^\d+$/.test(p) ? `globalBuffs.${p}.enabled` : null,
    clamp: (_p, v) => (v === 0 ? 0 : 1),
  },
  ...(['name', 'stat', 'targetSkillType'] as const).map(field => ({
    id: `globalBuff${field === 'targetSkillType' ? 'TargetSkill' : field[0]!.toUpperCase() + field.slice(1)}`,
    label: `全局 Buff ${field}`, scope: 'buffs' as const, kind: 'string' as const, group: '全局 Buff',
    paramsOf: indexedParams('globalBuffs'), sampleParam: '0', paramLabel: '行号',
    pathOf: (p: string) => /^\d+$/.test(p) ? `globalBuffs.${p}.${field}` : null,
    clamp: () => null,
  })),
  jsonKnob('globalBuffCond', '全局 Buff 条件（完整值）', 'buffs', p => /^\d+$/.test(p) ? `globalBuffs.${p}.cond` : null, 'any', {
    group: '全局 Buff', paramsOf: indexedParams('globalBuffs'), sampleParam: '0', paramLabel: '行号',
  }),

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

  jsonKnob('enemyConfig', '敌人（完整对象）', 'enemy', 'enemy', 'object', { group: '敌人与抗性', validate: isObject }),
  ...enemyNumericKnobs(),
  {
    id: 'enemyBodySize', label: '敌人体型', scope: 'enemy', kind: 'string', group: '敌人与抗性',
    options: [{ value: 'small', label: '小' }, { value: 'medium', label: '中' }, { value: 'large', label: '大' }],
    pathOf: fixedPath('enemy.bodySize'), clamp: () => null,
  },
  jsonKnob('enemyWeakness', '敌人弱点（完整数组）', 'enemy', 'enemy.weakness', 'array', { group: '敌人与抗性' }),
  jsonKnob('enemyResistanceTable', '敌人抗性表（完整对象）', 'enemy', p =>
    p === 'damage' || p === 'stun' || p === 'anomaly' ? `enemy.${p}Resistances` : null, 'object', {
    group: '敌人与抗性', paramsOf: resistanceTableParams, sampleParam: 'damage', paramLabel: '通道', validate: isObject,
  }),
  numericKnob('enemyResistance', '敌人单元素抗性', 'enemy', p => {
    const [kind, element] = p.split('.')
    if ((kind !== 'damage' && kind !== 'stun' && kind !== 'anomaly') || !element) return null
    if (!STANDARD_ENEMY_DEBUFF_ELEMENTS.some(e => e === element)) return null
    return `enemy.${kind}Resistances.${element}`
  }, finite, { group: '敌人与抗性', paramsOf: resistanceParams, sampleParam: 'damage.physical', paramLabel: '通道·元素' }),
  jsonKnob('appliedBoss', 'Boss 预设现场（完整对象或 null）', 'enemy', 'appliedBoss', 'object-or-null', { group: '敌人与抗性' }),
  jsonKnob('counterAssistGroups', 'Boss 控制技组（完整数组）', 'enemy', 'appliedBoss.counterAssistGroups', 'array', { group: '敌人与抗性' }),

  // ── ③ 机制 / 覆盖率 / 队友 Buff ──
  {
    id: 'mechanic', label: '机制滑块', scope: 'mechanics', kind: 'float', paramLabel: '设置 id', group: '机制与队伍机制', paramsOf: mechanicParams, sampleParam: 'time.comboAlignAbsorbRatio', allowCustomParam: true,
    pathOf: p => { const id = pathSegment(p); return id ? `mechanicSettings.${id}` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? v : null),
  },
  {
    id: 'teamMechanic', label: '队伍机制', scope: 'mechanics', kind: 'float', paramLabel: '设置 id', group: '机制与队伍机制', paramsOf: teamMechanicParams, sampleParam: 'team.someKey', allowCustomParam: true,
    pathOf: p => { const id = pathSegment(p); return id ? `teamMechanicSettings.${id}` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? v : null),
  },
  {
    id: 'teammateBuffEnabled', label: '队友 Buff 开关', scope: 'teammateBuff', kind: 'bool', paramLabel: 'buff id', group: '队友 Buff', paramsOf: mapParams('teammateBuffSelections'), sampleParam: 'buff-a', allowCustomParam: true, options: BOOL_OPTIONS,
    pathOf: p => { const id = pathSegment(p); return id ? `teammateBuffSelections.${id}.enabled` : null },
    clamp: (_p, v) => (v === 0 ? 0 : 1),
  },
  {
    id: 'teammateBuffCoverage', label: '队友 Buff 覆盖率', scope: 'teammateBuff', kind: 'percent', unit: '%', paramLabel: 'buff id', group: '队友 Buff', paramsOf: mapParams('teammateBuffSelections'), sampleParam: 'buff-a', allowCustomParam: true,
    pathOf: p => { const id = pathSegment(p); return id ? `teammateBuffSelections.${id}.coverage` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null),
  },
  {
    id: 'wEngineCoverage', label: '音擎效果覆盖率', scope: 'coverage', kind: 'percent', unit: '%', paramLabel: '效果 id', group: '装备覆盖率', paramsOf: mapParams('wEngineEffectCoverages'), sampleParam: 'effect-a', allowCustomParam: true,
    pathOf: p => { const id = pathSegment(p); return id ? `wEngineEffectCoverages.${id}` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null),
  },
  {
    id: 'discCoverage', label: '驱动盘效果覆盖率', scope: 'coverage', kind: 'percent', unit: '%', paramLabel: '效果 id', group: '装备覆盖率', paramsOf: mapParams('discEffectCoverages'), sampleParam: 'effect-a', allowCustomParam: true,
    pathOf: p => { const id = pathSegment(p); return id ? `discEffectCoverages.${id}` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null),
  },
  {
    id: 'anomalyRate', label: '异常利用率', scope: 'anomaly', kind: 'percent', unit: '%', paramLabel: '角色 id', group: '异常与资源利用率', paramsOf: teamAgentParams, sampleParam: '1021', allowCustomParam: true,
    pathOf: p => { const id = pathSegment(p); return id ? `anomalyUtilizationRates.${id}` : null },
    clamp: (_p, v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null),
  },

  jsonKnob('mechanicSettings', '机制设置（完整表）', 'mechanics', 'mechanicSettings', 'object', { group: '机制与队伍机制', validate: isObject }),
  jsonKnob('teamMechanicSettings', '队伍机制设置（完整表）', 'mechanics', 'teamMechanicSettings', 'object', { group: '机制与队伍机制', validate: isObject }),
  jsonKnob('teammateBuffSelections', '队友 Buff 选择（完整表）', 'teammateBuff', 'teammateBuffSelections', 'object', { group: '队友 Buff', validate: isObject }),
  jsonKnob('teammateBuffSelection', '队友 Buff 选择项（完整对象）', 'teammateBuff', p => {
    const id = pathSegment(p); return id ? `teammateBuffSelections.${id}` : null
  }, 'object', { group: '队友 Buff', paramsOf: mapParams('teammateBuffSelections'), sampleParam: 'buff-a', allowCustomParam: true, paramLabel: 'buff id', validate: isObject }),
  jsonKnob('teammateBuffManualCoverages', '队友 Buff 手调覆盖率（完整表）', 'teammateBuff', 'teammateBuffManualCoverages', 'object', { group: '队友 Buff', validate: isObject }),
  numericKnob('teammateBuffManualCoverage', '队友 Buff 手调覆盖率', 'teammateBuff', p => {
    const id = pathSegment(p); return id ? `teammateBuffManualCoverages.${id}` : null
  }, percent, { group: '队友 Buff', paramsOf: mapParams('teammateBuffManualCoverages'), sampleParam: 'buff-a', allowCustomParam: true, paramLabel: 'buff id', unit: '%' }),
  jsonKnob('wEngineEffectCoverages', '音擎效果覆盖率（完整表）', 'coverage', 'wEngineEffectCoverages', 'object', { group: '装备覆盖率', validate: isObject }),
  jsonKnob('discEffectCoverages', '驱动盘效果覆盖率（完整表）', 'coverage', 'discEffectCoverages', 'object', { group: '装备覆盖率', validate: isObject }),
  jsonKnob('resourceUtilization', '资源利用率（完整表）', 'resource', 'resourceUtilization', 'object', { group: '异常与资源利用率', validate: isObject }),
  jsonKnob('resourceUtilizationEntry', '资源利用率项（完整对象）', 'resource', p => {
    const id = pathSegment(p); return id ? `resourceUtilization.${id}` : null
  }, 'object', { group: '异常与资源利用率', paramsOf: mapParams('resourceUtilization'), sampleParam: '1021:basic_attack', allowCustomParam: true, paramLabel: '角色:动作', validate: isObject }),
  numericKnob('resourceRate', '资源释放率', 'resource', p => {
    const id = pathSegment(p); return id ? `resourceUtilization.${id}.rate` : null
  }, ratio, { group: '异常与资源利用率', paramsOf: mapParams('resourceUtilization'), sampleParam: '1021:basic_attack', allowCustomParam: true, paramLabel: '角色:动作' }),
  jsonKnob('resourceCap', '资源释放上限', 'resource', p => {
    const id = pathSegment(p); return id ? `resourceUtilization.${id}.cap` : null
  }, 'number-or-null', { group: '异常与资源利用率', paramsOf: mapParams('resourceUtilization'), sampleParam: '1021:basic_attack', allowCustomParam: true, paramLabel: '角色:动作' }),
  jsonKnob('anomalyUtilizationRates', '异常利用率（完整表）', 'anomaly', 'anomalyUtilizationRates', 'object', { group: '异常与资源利用率', validate: isObject }),
  numericKnob('anomalyOpeningGapSeconds', '异常开局空窗', 'anomaly', 'anomalyOpeningGapSeconds', nonNegative, { group: '异常与资源利用率', unit: 's' }),
  jsonKnob('anomalySettlementShares', '异常结算占比（完整表）', 'anomaly', 'anomalySettlementShares', 'object', { group: '异常与资源利用率', validate: isObject }),
  numericKnob('anomalySettlementShare', '异常结算占比', 'anomaly', p => {
    const id = pathSegment(p); return id ? `anomalySettlementShares.${id}` : null
  }, ratio, { group: '异常与资源利用率', paramsOf: anomalySettlementParams, sampleParam: 'physical:1021', allowCustomParam: true, paramLabel: '元素:角色' }),
  jsonKnob('comboAlignOverrides', '合轴率（完整表）', 'mechanics', 'comboAlignOverrides', 'object', { group: '机制与队伍机制', validate: isObject }),
  numericKnob('comboAlignOverride', '单招式合轴率', 'mechanics', p => {
    const separator = p.indexOf(':')
    if (separator <= 0 || separator === p.length - 1) return null
    const agent = pathSegment(p.slice(0, separator))
    const move = pathSegment(p.slice(separator + 1))
    return agent && move ? `comboAlignOverrides.${agent}.${move}` : null
  }, ratio, { group: '机制与队伍机制', paramsOf: comboAlignParams, sampleParam: '1021:basic_attack', allowCustomParam: true, paramLabel: '角色:招式' }),
  jsonKnob('stunAxes', '固定失衡轴（完整数组）', 'axis', 'stunAxes', 'array', { group: '失衡轴与 plans' }),
  jsonKnob('stunAxis', '单条固定失衡轴（完整对象）', 'axis', p => /^\d+$/.test(p) ? `stunAxes.${p}` : null, 'object', {
    group: '失衡轴与 plans', paramsOf: indexedParams('stunAxes'), sampleParam: '0', paramLabel: '轴下标', validate: isObject,
  }),
  jsonKnob('stunAxisAction', '失衡轴动作（完整对象）', 'axis', p => {
    const [axis, action] = p.split('.').map(Number)
    return Number.isInteger(axis) && axis >= 0 && Number.isInteger(action) && action >= 0 ? `stunAxes.${axis}.actions.${action}` : null
  }, 'object', { group: '失衡轴与 plans', paramsOf: axisActionParams, sampleParam: '0.0', paramLabel: '轴·动作', validate: isObject }),
  jsonKnob('stunAxisPlans', '条件轴 plans（完整数组）', 'axis', 'stunAxisPlans', 'array', { group: '失衡轴与 plans' }),
  jsonKnob('stunAxisPlan', '单个条件轴 plan（完整对象）', 'axis', p => /^\d+$/.test(p) ? `stunAxisPlans.${p}` : null, 'object', {
    group: '失衡轴与 plans', paramsOf: indexedParams('stunAxisPlans'), sampleParam: '0', paramLabel: 'plan 下标', validate: isObject,
  }),
  {
    id: 'useStunAxis', label: '启用失衡轴', scope: 'axis', kind: 'bool', group: '失衡轴与 plans', options: BOOL_OPTIONS,
    pathOf: fixedPath('useStunAxis'), clamp: (_p, v) => (v === 0 ? 0 : 1),
  },
  {
    id: 'autoYidhariAxis', label: '伊德海莉自动轴', scope: 'axis', kind: 'bool', group: '失衡轴与 plans', options: BOOL_OPTIONS,
    pathOf: fixedPath('autoYidhariAxis'), clamp: (_p, v) => (v === 0 ? 0 : 1),
  },
  jsonKnob('subStatAllocationManual', '副词条手调标记（完整表）', 'team', 'subStatAllocationManual', 'object', { group: '队伍与配装', validate: isObject }),

  // ── ④ 战斗口径标量 ──
  {
    id: 'interactionsLocked', label: '交互锁定', scope: 'misc', kind: 'bool', group: '交互与战斗口径', options: BOOL_OPTIONS,
    pathOf: () => 'interactionsLocked',
    clamp: (_p, v) => (v === 0 ? 0 : 1),
  },
  {
    id: 'timeWeightStrategy', label: '平A权重策略', scope: 'misc', kind: 'string', group: '交互与战斗口径', options: [
      { value: 'static', label: '静态' }, { value: 'balanced', label: '边际均衡' }, { value: 'joint', label: '联合策略' },
      { value: 'zero', label: '零交互' }, { value: 'interaction-optimum', label: '自动最优交互' }, { value: 'max', label: '最高操作难度' },
    ],
    pathOf: () => 'timeWeightStrategy',
    clamp: () => null,
  },
]

/** knob id → 定义（诊断 / 反查标签用） */
export const POINT_KNOB_BY_ID: ReadonlyMap<string, PointKnob> = new Map(POINT_KNOBS.map(k => [k.id, k]))

/** 用户在点级可改的真实 $state 根；叶路径仍须由 POINT_KNOBS + knobId/param 反解校验。 */
export const POINT_OVERRIDE_ROOTS: ReadonlySet<string> = new Set([
  'team', 'globalBuffs', 'teammateBuffSelections', 'teammateBuffManualCoverages',
  'wEngineEffectCoverages', 'discEffectCoverages', 'subStatAllocationManual',
  'resourceUtilization', 'mechanicSettings', 'teamMechanicSettings',
  'anomalyUtilizationRates', 'anomalyOpeningGapSeconds', 'anomalySettlementShares',
  'enemy', 'comboAlignOverrides', 'stunAxes', 'stunAxisPlans', 'useStunAxis', 'autoYidhariAxis',
  'interactionsLocked', 'timeWeightStrategy', 'appliedBoss',
])


type JsonCloneResult = { ok: true; value: unknown } | { ok: false }

/** PointOverride.value 的 JSON 边界：拒绝 undefined/NaN/函数与原型污染键。 */
function cloneJsonValue(value: unknown): JsonCloneResult {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return { ok: true, value }
  if (typeof value === 'number') return Number.isFinite(value) ? { ok: true, value } : { ok: false }
  if (Array.isArray(value)) {
    const out: unknown[] = []
    for (const item of value) {
      if (item === undefined) { out.push(null); continue }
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
      if (item === undefined) continue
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

/** 这些队伍设置由 UI 写 teamMechanicSettings、角色面板却读 mechanicSettings；隔离场景须同步双表。 */
function mirrorsIntoPanelSettings(key: string): boolean {
  return key.startsWith('remielle.drop:')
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
  const structural = valid
    .filter(o => o.knobId === 'agent' || o.knobId === 'team' || o.knobId === 'teamMember')
    .sort((a, b) => a.path.split('.').length - b.path.split('.').length)
  let structuralApplied = 0
  for (const o of structural) {
    let ok = false
    const slot = Number(o.param)
    if (o.knobId === 'agent') {
      if (Number.isInteger(slot) && slot >= 0 && slot <= 2 && typeof o.value === 'string') {
        config.setAgent(slot, o.value)
        ok = config.team[slot]?.agentId === o.value
      }
    } else if (o.knobId === 'team' && validTeam(o.value)) {
      const next = cloneValue(o.value) as EvalConfig['team']
      next.forEach((member, index) => {
        if (config.team[index]?.agentId !== member.agentId) config.setAgent(index, member.agentId)
      })
      ok = writePath(state, ['team'], next)
    } else if (o.knobId === 'teamMember' && isObject(o.value)) {
      const member = o.value as Record<string, unknown>
      if (Number.isInteger(slot) && slot >= 0 && slot <= 2 && member.slot === slot && typeof member.agentId === 'string') {
        if (config.team[slot]?.agentId !== member.agentId) config.setAgent(slot, member.agentId)
        ok = writePath(state, ['team', String(slot)], member)
      }
    }
    if (ok) { applied++; structuralApplied++ }
    else skipped.push(o.path)
  }
  if (structuralApplied > 0) config.syncTeammateBuffsFromTeam()

  const remaining = valid.filter(o => !structural.includes(o)).sort((a, b) => a.path.split('.').length - b.path.split('.').length)
  for (const o of remaining) {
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
      case 'subStatAllocation': config.setSubStatAllocation(slot, o.value as Record<string, number>); break
      case 'enemyResistance': {
        const [kind, element] = (o.param ?? '').split('.')
        if ((kind !== 'damage' && kind !== 'stun' && kind !== 'anomaly') || !element) { ok = false; break }
        config.setResistance(kind, element as import('@/utils/damageElements').StandardEnemyDebuffElement, Number(o.value))
        break
      }
      case 'stunAxes': config.setAxisState({ ...config.getAxisState(), stunAxes: cloneValue(o.value) as EvalConfig['stunAxes'] }); break
      case 'stunAxisPlans': config.setAxisState({ ...config.getAxisState(), stunAxisPlans: cloneValue(o.value) as EvalConfig['stunAxisPlans'] }); break
      case 'useStunAxis': config.setAxisState({ ...config.getAxisState(), useStunAxis: Boolean(o.value) }); break
      case 'counterAssistGroups': config.setCounterAssistGroups(cloneValue(o.value) as number[]); break
      case 'teamMechanicSettings': {
        ok = writePath(state, ['teamMechanicSettings'], o.value)
        if (ok && isObject(o.value)) {
          for (const [key, value] of Object.entries(o.value as Record<string, unknown>)) {
            if (mirrorsIntoPanelSettings(key) && typeof value === 'number') config.setMechanicSetting(key, value)
          }
        }
        break
      }
      case 'teamMechanic': {
        const key = o.param ?? ''
        ok = writePath(state, o.path.split('.').filter(Boolean), o.value)
        if (ok && mirrorsIntoPanelSettings(key)) config.setMechanicSetting(key, Number(o.value))
        break
      }
      case 'timeWeightStrategy': config.setTimeWeightStrategy(o.value as Parameters<EvalConfig['setTimeWeightStrategy']>[0]); break
      default: {
        const knob = o.knobId ? POINT_KNOB_BY_ID.get(o.knobId) : undefined
        const value = knob?.kind === 'bool' ? Boolean(o.value) : o.value
        ok = writePath(state, o.path.split('.').filter(Boolean), value)
      }
    }
    if (ok && (o.knobId === 'stunAxis' || o.knobId === 'stunAxisAction' || o.knobId === 'stunAxisPlan')) {
      config.setAxisState(config.getAxisState())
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
