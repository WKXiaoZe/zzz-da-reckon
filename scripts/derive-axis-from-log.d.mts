/**
 * scripts/derive-axis-from-log.mjs 的类型声明（供 vitest 消费；先例：extract-battle-fixture.d.mts）。
 *
 * ⚠ 判据（check-guards 的 dts 漂移）会拿本文件与 .mjs 的运行时导出逐符号对账——
 * 改 derive-axis-from-log.mjs 的 export 时必须同步改这里。
 *
 * 口径见文件头注释 + docs/COMBAT_RECONCILE.md。
 */

/** 轴内一块：hitCount 是日志行数，rowCalls 是完整伤害倍率行调用数，两者不得混用 */
export interface DerivedAxisAction {
  slot: number
  moveId: string
  /** 合成机制对应的原始日志 moveId；无别名时省略，原始 id 不被覆盖 */
  sourceMoveIds?: string[]
  /** 本窗正伤日志行数（不是施放次数，也不是倍率行调用数） */
  hitCount: number
  /** 本窗 Σhit_split：完整伤害倍率行调用数；允许为非整数，不补未兑现倍率 */
  rowCalls: number
  /** 本窗 rowCalls / 整场该招 rowCalls（0~1，三位小数）；消费方乘引擎池 count 得轴块 count */
  countFrac: number
  /** 相对本窗起点的首次命中秒 */
  startTime: number
}

export interface DerivedMoveRowCalls {
  slot: number
  moveId: string
  /** 合成机制对应的原始日志 moveId；无别名时省略 */
  sourceMoveIds?: string[]
  /** 整场正伤日志行数 */
  hitCount: number
  /** 整场完整伤害倍率行调用数 = Σhit_split */
  rowCalls: number
  /** damage_mv_pct/hit_split 经容差校验后匹配到的 catalog 伤害倍率；合成机制走别名证据，无 catalog 单行 */
  catalogDamageMultiplier?: number
}

export interface DerivedAxisWindow {
  name: string
  actions: DerivedAxisAction[]
}

export interface DerivedAxisBattle {
  battle: string
  windows: Array<{ start: number; end: number; len: number }>
  /** 每招的 hit / 倍率行对照；不输出 cast，施放成本与时间账另取证据 */
  moves: DerivedMoveRowCalls[]
  axes: DerivedAxisWindow[]
}

/**
 * 从一场战斗目录推导失衡轴。
 *
 * 前置：`combat-log.json` + `combat-log-countdown-per-hit.json`（后者缺失直接抛错——
 * 墙钟活跃轴口径已作废，不允许用它推轴时刻）。
 */
export interface CalculatorMoveAlias {
  moveId: string
  damageMvPctPerRowCall: number
}

export declare function calculatorMoveAlias(
  agentId: string | number | null | undefined,
  moveId: string | number | null | undefined,
): CalculatorMoveAlias | null

export declare function deriveAxis(dir: string): DerivedAxisBattle
