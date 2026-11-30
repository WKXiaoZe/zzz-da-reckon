/**
 * scripts/extract-battle-fixture.mjs 的类型声明（供 vitest 消费；先例：scripts/reconcile-reality.d.mts）。
 *
 * ⚠ 判据（check-guards 的 dts 漂移）会拿本文件与 .mjs 的运行时导出逐符号对账——
 * 改 extract-battle-fixture.mjs 的 export 时必须同步改这里。
 *
 * 口径见 docs/COMBAT_RECONCILE.md §2.4。
 */

/** 单个槽位的配装（引擎 `HarnessTeamSlot` 可直接消费） */
export interface BattleFixtureSlot {
  slot: number
  agentId: string
  cinemaLevel: number
  wEngineId: string
  wEngineModLevel: number
  driveDisc: {
    fourPieceSetId: string
    twoPieceSetId: string
    /** 4/5/6 号位主词条（来自 buildDiscs） */
    mainStats: Record<number, string>
    /** 副词条 = **步数**（不是原始百分点；百分比词条已除 100） */
    subStatAllocation: Record<string, number>
  }
}

export interface BattleFixture {
  battle: string
  gameVersion: string
  /** null = 本场没有 build 表（2026-11-26 三场就是），不是「默认配装」 */
  team: BattleFixtureSlot[] | null
  /** true 仅表示 build 表每行都成功映射；整队是否缺员另看 unmatchedStartingMembers。 */
  teamAvailable: boolean
  buildRowCount: number
  startingMembers: string[]
  /** startingStats 有、build 没有的成员；可能是邦布等非代理人，也可能是缺配装。 */
  unmatchedStartingMembers: string[]
  rosterCountMatches: boolean
  /** capability.entries['build.alignment']；unavailable/unspecified 不得宣称已证明是当局配装。 */
  buildAlignment: string
  /** 敌人夹具：只收日志自证的量（defense / stunValue） */
  enemy: { defense?: number; stunValue?: number }
  /** 逐击 `def_multiplier` 反解出的敌方防御（校验用，不是输入） */
  defenseBackSolve: { n: number; median: number; min: number; max: number } | null
  caveats: string[]
}

/**
 * `member` 名 → 槽位号。来源 = `startingStats` 的行序（日志自证），**不写死角色名**——
 * 旧实现写 `{ Phoenix: 0, Velina: 1, Remielle: 2 }`，别的队伍整队被静默丢弃且顺序也错。
 */
export declare function slotMapOf(j: unknown): Map<string, number>
/** 从 combat-log 的 build 表还原配装；无表返回 null（不猜） */
export declare function extractBuild(j: unknown): BattleFixtureSlot[] | null
/** 敌人夹具：只取 `defenseState: observed` 的实测防御 */
export declare function extractEnemy(j: unknown): { defense?: number; stunValue?: number }
/** 逐击 def_multiplier 反解敌方防御（校验 extractEnemy 用） */
export declare function backSolveDefense(j: unknown): { n: number; median: number; min: number; max: number } | null
/** 已解析 combat-log JSON 的完整夹具（批量体检时避免重复读盘） */
export declare function fixtureFromJson(j: unknown): BattleFixture
/** 一场战斗目录的完整夹具 */
export declare function extractFixture(dir: string): BattleFixture
