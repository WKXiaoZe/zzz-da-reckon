/**
 * scripts/derive-axis-from-log.mjs 的类型声明（供 vitest 消费；先例：extract-battle-fixture.d.mts）。
 *
 * ⚠ 判据（check-guards 的 dts 漂移）会拿本文件与 .mjs 的运行时导出逐符号对账——
 * 改 derive-axis-from-log.mjs 的 export 时必须同步改这里。
 *
 * 口径见文件头注释 + docs/COMBAT_RECONCILE.md。
 */

/** 轴内一块：`countFrac` 是「该招在本窗的命中占比 0~1」，消费方乘引擎池 count 得轴块 count */
export interface DerivedAxisAction {
  slot: number
  moveId: string
  /** 本窗命中数 / 整场该招命中数（0~1，三位小数） */
  countFrac: number
  /** 相对本窗起点的首次命中秒 */
  startTime: number
}

export interface DerivedAxisWindow {
  name: string
  actions: DerivedAxisAction[]
}

export interface DerivedAxisBattle {
  battle: string
  windows: Array<{ start: number; end: number; len: number }>
  axes: DerivedAxisWindow[]
}

/**
 * 从一场战斗目录推导失衡轴。
 *
 * 前置：`combat-log.json` + `combat-log-countdown-per-hit.json`（后者缺失直接抛错——
 * 墙钟活跃轴口径已作废，不允许用它推轴时刻）。
 */
export declare function deriveAxis(dir: string): DerivedAxisBattle
