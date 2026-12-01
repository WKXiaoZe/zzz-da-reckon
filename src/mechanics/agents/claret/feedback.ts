import type { AgentNextRoundFeedbackInput, AgentTeamConfigInput, ModuleFeedback } from '@/mechanics/types'
import { collectSharpenGashClaims, resolveTeamGashPool } from '@/mechanics/gashMaim'
import { CLARET_INFECTION_DECIBEL, CLARET_INFECTION_DECIBEL_CD_SECONDS } from './constants'

/**
 * 额外能力·血裔传承的浸染回响：「全队代理人触发[浸染]时，克拉蕾回复 300 点喧响值，18 秒内最多触发 1 次」。
 *
 * **用户口径 2026-10-26**：「克拉蕾这个浸染有事件了吧？洛克茜还能净化，让你多次浸染，
 * 一次风化获得多次喧响」⇒ 触发次数 = **风化触发次数**（一次风化窗口内可多次浸染；洛克茜的
 * 恕不远送会把[浸染]还原成[风化]（= 净化），从而能再浸染 ⇒ 多次），按 18s CD 钳制。
 *
 * 为什么不按「每元素浸染次数」精确建模：引擎的异常池是**总量口径**，`perElement[].triggerCount`
 * 记的是「该元素异常触发次数」而不是「浸染事件数」。浸染的触发源 = 风化窗口内经其他属性伤害，
 * 在总量口径下每个风化窗口至少 1 次浸染、上限受该窗口内其他元素触发次数约束 ⇒
 * 取 `min(其他元素触发次数, 风化触发次数 × 单窗可浸染上限)` 无法在不引入逐事件时间轴的前提下确定。
 * 故按**风化触发次数**（= 每次风化必然产生至少一次浸染/净化循环）作为下界计数，再按 18s CD 钳制——
 * 这是所有自洽读法的共同下界（不会高估），且与用户「一次风化获得多次喧响」的方向一致（CD 才是真闸）。
 */
export function claretNextRoundFeedback({ anomalyPool, combatTime, adjustedResult }: AgentNextRoundFeedbackInput): ModuleFeedback {
  // 双锋御队：本槽对团队残痕池的申报（单锋御 = null ⇒ 不写该键，逐位不变）。
  // 与挽昼模块算的是**同一份**表（同一输入 ⇒ 同一输出）⇒ Object.assign 后写覆盖先写无害。
  const claims = collectSharpenGashClaims(adjustedResult.characters)
  const gash = claims ? { gashPoolClaims: claims } : {}
  const windTriggers = anomalyPool.perElement.find(p => p.element === 'wind')?.triggerCount ?? 0
  if (!(windTriggers > 0)) return gash
  // 18s CD ⇒ 整局至多 floor(战斗时间 / 18) 次（不足一次也给 1 次：首触发不受 CD 限制）
  const maxByCd = Math.max(1, Math.floor(combatTime / CLARET_INFECTION_DECIBEL_CD_SECONDS))
  const triggers = Math.min(Math.floor(windTriggers), maxByCd)
  if (triggers <= 0) return gash
  return { ...gash, claretInfectionDecibel: triggers * CLARET_INFECTION_DECIBEL }
}

export function applyClaretTeamConfig({ cfg, phase, threads }: AgentTeamConfigInput): void {
    if (phase !== 'converge' || !threads) return
    /**
     * **团队残痕池写回**（双锋御队）：把上一轮全队申报核定出的本槽份额写进 cfg。
     * - 只有 `gashPoolClaims` 存在（= 上一轮确有两个锋御槽申报）才动手；
     * - `resolveTeamGashPool` 返回 null（申报不足 2 槽）⇒ 不写 ⇒ 资源解回落私有池，单锋御逐位不变；
     * - 写**绝对量**（不是 +=）：cfg 每轮从 base.characters 重新克隆，写回只在当轮有效。
     */
    const claims = threads.moduleFeedback.gashPoolClaims
    if (claims) {
      const pool = resolveTeamGashPool(claims)
      if (pool) {
        cfg.gashPoolGrantedLayers = pool.bySlot[cfg.slot] ?? 0
        cfg.gashPoolTotalLayers = pool.layers
      }
    }
    const add = Math.max(0, Math.floor(threads.moduleFeedback.claretInfectionDecibel ?? 0))
    if (add > 0) cfg.extraSelfDecibelReward = Math.max(0, cfg.extraSelfDecibelReward) + add
}
