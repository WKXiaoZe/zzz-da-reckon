/**
 * scripts/reconcile-reality.mjs 的类型声明（供 vitest 消费；先例：scripts/test-ring.d.mts）。
 *
 * ⚠ 判据（check-guards 的 dts 漂移）会拿本文件与 .mjs 的运行时导出逐符号对账——
 * 改 reconcile-reality.mjs 的 export 时必须同步改这里。
 */

/** 单场对账读数（口径见 docs/COMBAT_RECONCILE.md §2.2 / §5 / §5.2 / §5.4 / §5.5） */
export interface RealityBattleReport {
  battle: string
  gameVersion: string
  wallSeconds: number
  hitCount: number
  /**
   * 时钟来源（§2.3 ①）：
   *  - `countdown-sidecar`：读到了 `combat-log-countdown-per-hit.json`，`clockSpanSeconds` 是**倒计时秒**
   *  - `wall-fallback`：无侧车、侧车坏了或 clock=wall ⇒ 回落墙钟活跃轴，**该口径已作废**，`warnings` 必有条目
   */
  clockSource: 'countdown-sidecar' | 'wall-fallback'
  /** 末击在统一时钟上的秒数（侧车场恒 ≈180；回落场 = 墙钟） */
  clockSpanSeconds: number
  /** 回落/侧车异常的原因，非空时**不得**把本场的覆盖率/秒均当口径用 */
  warnings: string[]
  /** 侧车元数据（无侧车或不可用时为 null） */
  countdownSidecar: null | {
    scale: number | null
    anchored: boolean | null
    freezeSeconds: number | null
    clock: string | null
    inversions: number
  }
  /** 活跃轴（相邻命中间隔 > 0.8s 视为冻结，从墙钟扣掉；**回落口径**，仅作对照） */
  activeSeconds: number
  luminize: {
    hits: number
    casts: number
    kinds: { assist: number; basic: number; ult: number; rainbow: number; unknown: number }
    dmgM: number
    perHitK: number
    byElement: Record<string, { n: number; perHitK: number }>
    inStunShare: number
  }
  /** 虚曜豆（CurrentLumenBullet）：入 = 正向 sum，出 = 负向 sum，轮次 = −3 事件数 */
  beans: { gain: number; spent: number; rounds: number; events: number }
  stun: {
    windows: number
    totalSeconds: number
    avgSeconds: number
    coverage: number
    lumInWindowShare: number
  }
  parry: { H: number; Auto: number; byOwnerH: Record<string, number> }
  damage: {
    teamTotalM: number
    byOwnerM: Record<string, number>
    /** 主口径（§2.3 ①）：整场（侧车场 = 0→180 倒计时整场） */
    lumWholeM: number
    /** 首个 **0→180 倒计时**窗（侧车场才成立；回落场 = 墙钟首窗，看 clockSource） */
    lumClock180M: number
    /** 回落口径（作废，仅作对照）：C 归一到 180 活跃 */
    lumNorm180M: number
    /** 回落口径（作废，仅作对照）：墙钟活跃轴首窗 */
    lumActive180M: number
  }
}

export interface RealityBattleInspection {
  battle: string
  gameVersion: string
  hitCount: number
  startingMembers: string[]
  build: {
    state: string
    alignment: string
    rows: number
    restoredRows: number
    discsRows: number
    substatRows: number
    agents: { slot: number; agentId: string }[]
    unmatchedStartingMembers: string[]
  }
  clock: { sidecar: boolean; mode: string | null; usableForTime: boolean; invalid: string | null; inversions: number | null }
  casts: { state: string; rows: number }
  pack: boolean
  caveats: string[]
}

/** 只读体检：有表不等于可用，分别报告配装映射、阵容缺员、对齐证明与时钟。 */
export declare function inspectBattle(dir: string): RealityBattleInspection
export declare function listBattleInventory(): (RealityBattleInspection & { id: string })[]

/** 解析一场战斗目录（读 `combat-log.json`），不打印任何东西 */
export declare function analyzeBattle(dir: string): RealityBattleReport
