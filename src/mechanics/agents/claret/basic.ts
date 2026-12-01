import type { AgentCharConfigInput } from '@/mechanics/types'
import type { AgentSkills, SkillMove } from '@/types/catalog'
import { pickThirdNamedBasicSegment, findMoveById, getRowValue } from '@/data/moveTableQueries'

/** 招式某行的秒均（行值 / actionTime；无动作时间 → 0）。 */
export function perSeconds(move: SkillMove | null | undefined, rowId: string): number {
  const at = move?.actionTime ?? 0
  return at > 0 ? getRowValue(move, rowId) / at : 0
}

/**
 * 平A两态基准段实测（秒均）：常态 = 血锻四式基准段，猩红铭刻 = 锻星基准段。
 *
 * 为什么需要：引擎 `getBasicComboMoves` 只挑**一个**基准段（默认 basic 第 3 段 = 血锻#3），
 * 但克拉蕾两态打的不是同一套招式（用户口径 2026-09-11），且 gachabase `gash_buildup` 列
 * 显示两态残痕积累也不同（血锻 100/s vs 锻星 120/s）。故本模块自己按两套基准算秒均，
 * 再按铭刻时间占比加权覆盖执行行（见 `applyClaretBasicRows`）。
 */
export function computeClaretBasicPerSec(
  normalMove: SkillMove | null | undefined,
  inscriptionMove: SkillMove | null | undefined,
  inscriptionTimeShare: number,
): { damage: number; daze: number; gash: number; normalDamage: number; inscriptionDamage: number; normalGash: number; inscriptionGash: number; share: number } {
  const share = Math.max(0, Math.min(1, inscriptionTimeShare))
  const perSec = (move: SkillMove | null | undefined, rowId: string) => {
    const at = move?.actionTime ?? 0
    return at > 0 ? getRowValue(move, rowId) / at : 0
  }
  const normalDamage = perSec(normalMove, 'damage')
  const inscriptionDamage = perSec(inscriptionMove, 'damage')
  const normalGash = perSec(normalMove, 'gash_buildup') || perSec(normalMove, 'anomaly_buildup')
  const inscriptionGash = perSec(inscriptionMove, 'gash_buildup') || perSec(inscriptionMove, 'anomaly_buildup')
  // 加权只在两套基准都有值时才混（缺一套 → 用有值的那套，避免半截数据造出 0.6×零）
  const mix = (a: number, b: number) => (a > 0 && b > 0 ? a * (1 - share) + b * share : (a || b))
  return {
    damage: mix(normalDamage, inscriptionDamage),
    daze: mix(perSec(normalMove, 'daze'), perSec(inscriptionMove, 'daze')),
    gash: mix(normalGash, inscriptionGash),
    normalDamage,
    inscriptionDamage,
    normalGash,
    inscriptionGash,
    share,
  }
}

/** 常态平A基准段：catalog `basicBenchmarkMoveId` 优先（缺省无配置），回落引擎同款「第 3 段」= 血锻#3（1611003）。 */
export function resolveNormalBenchmark(skills: AgentSkills | undefined): SkillMove | null {
  const basic = skills?.categories.find(c => c.id === 'basic')
  if (!basic) return null
  return pickThirdNamedBasicSegment(basic.moves)
}

/**
 * 完整的两态加权入口（`buildCharConfig` 与 `buildClaretResourceSource` 共用）：
 * 从已缓存的两套基准 moveId 现算秒均，避免两处各写一遍混合公式。
 */
export function computeClaretBasicPerSecFromCfg(cfg: AgentCharConfigInput['cfg'], share: number) {
  const skills = cfg.claretSkills
  return computeClaretBasicPerSec(
    findMoveById(skills, String(cfg.claretNormalBenchmarkMoveId ?? '')),
    findMoveById(skills, String(cfg.claretInscriptionBenchmarkMoveId ?? '')),
    share,
  )
}

