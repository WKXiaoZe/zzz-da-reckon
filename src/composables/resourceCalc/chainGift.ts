/**
 * 装配后「赠送连携」编排簇（CC-35d-A 2026-09-27 由 `normaHatChain.ts#applyNormaHatChain` 通用化）。
 *
 * 提供者 = 首个实现模块能力 `chainGift` 的在队槽位（现唯一实现：诺姆「膛温换连携」——帽子把戏触发
 * 上一位角色的快速支援→替换为该队友本人的连携技）。本文件不认角色：次数 / 招式名后缀 / 说明文案都由能力返回。
 * 引擎侧时间预留走 crossAgentSupply 的 `gift-chain:chain` 通道（core/resource/helpers.ts 的 chainGift*），两者须同源。
 */
import { allocateChainEventCounts, findChainAttack } from '@/core/resource/moveLookup'
import { fusedRowReader, findMoveById, fusedRowValue, getRowValue } from '@/data/moveTableQueries'
import { supplyTargetTeamSlot } from '@/core/resource/crossAgentSupply'
import type { CharacterOperationConfig, TeamResourceResult } from '@/types/resource'
import type { ConfigModel } from '@/stores/config'
import type { SkillMove } from '@/types/catalog'
import type { useCatalogStore } from '@/stores/catalog'
import { getAgentMechanic } from '@/mechanics'
import { buildGiftRow } from '@/core/resource/giftRows'

/**
 * 赠送连携：提供者给落点队友赠送 N 次其本人连携技，连携归属该队友。落点 = `supplyTargetTeamSlot`（与引擎时间预留
 * 同一函数、同一份 cfg；`configs` = `resourceConfig.characters`，CC-294）。
 * 诺姆 C4 的 +200 不可分享喧响不在这里（资源池 calcDecibelSource 已计入）。
 */
export function resolveChainGiftState(
  targetCfg: CharacterOperationConfig | undefined,
  eventIndex: number,
  lastChainMoveId?: string,
  selectedStates?: readonly string[],
): string {
  const selected = selectedStates?.[eventIndex]
  if (selected) return selected
  const explicit = targetCfg?.chainEventStates?.[eventIndex]
  if (explicit) return explicit
  for (const [state, info] of Object.entries(targetCfg?.chainVariants ?? {})) {
    if (info.moveId === lastChainMoveId) return state
  }
  return 'default'
}

/** 赠链与普通物化共用同一份变体表和 chain category 查找。 */
export function resolveChainGiftAttack(
  targetSkills: Parameters<typeof findChainAttack>[0],
  targetCfg: CharacterOperationConfig | undefined,
  eventIndex: number,
  lastChainMoveId?: string,
) {
  const state = resolveChainGiftState(targetCfg, eventIndex, lastChainMoveId)
  const moveId = targetCfg?.chainVariants?.[state]?.moveId
  return findChainAttack(targetSkills, fusedRowReader, moveId ? { moveId } : {})
}

export function applyChainGift(
  base: TeamResourceResult,
  configStore: ConfigModel,
  catalogStore: ReturnType<typeof useCatalogStore>,
  configs: readonly CharacterOperationConfig[],
): TeamResourceResult {
  // CC-422：`base` 恒非 null（唯一调用点 convergence 传 applyUltimatePromote 的结果），返回也恒非 null。
  // 提供者槽位 = 首个实现 `chainGift` 的在队模块（CC-35d-A；原按身份 findSlotByIdentity(['1571'])，
  // 本库 teammateBuffId 均等于自身 id，按 agentId 派发与之等价）
  const providerSlot = configStore.team.findIndex(m => !!m.agentId && !!getAgentMechanic(m.agentId)?.chainGift)
  if (providerSlot < 0) return base
  const providerResult = base.characters.find(c => c.slot === providerSlot)
  const gift = providerResult ? getAgentMechanic(configStore.team[providerSlot].agentId)?.chainGift?.(providerResult) ?? null : null
  if (!gift) return base
  const hatCount = Math.max(0, Math.floor(gift.count))
  // 引擎占位行（阶段1 ②）以**池口径**为准：hatCount = 0 时撤掉占位行（同 applyUltimatePromote）
  if (hatCount <= 0) {
    if (!base.characters.some(c => c.executions.some(e => e.chainGift))) return base
    return {
      ...base,
      characters: base.characters.map(c => ({
        ...c,
        executions: c.executions.filter(e => !e.chainGift),
      })),
    }
  }

  // 落点与引擎预留同源（CC-294）：提供者模块的 crossAgentSupply.targetSlot 作用在提供者自己的 cfg 上
  const providerCfg = configs.find(c => c.slot === providerSlot)
  if (!providerCfg) return base
  const targetSlot = supplyTargetTeamSlot(providerCfg, configs.map(c => c.slot))
  // 帽子把戏替换的是「上一位队友的快速支援→该队友本人的连携技」（用户口径：赠送连携给上一位队友打，
  // 不是诺姆替打自己的 1571018）——连携招式 id/倍率/时长全部取目标队友技能表。
  // C4 喧响（诺姆+队友各 200×次数）已由模块 chainGift 声明的 decibelPerUnit 经
  // crossAgentSupply#giftDecibelForCfg 计入喧响收入（真实影响终结技次数），
  // applyChainGift 只做连携赠送，不再重复注入喧响。
  // 赠送连携行需自带倍率表值（applyChainGift 在 enrich 之后执行，不走 enrich 回填；
  // 缺倍率则伤害池按 damageMultiplier≤0 跳过、失衡池无 baseDaze——带上后伤害/失衡才进池）
  const targetAgentId = configStore.team[targetSlot]?.agentId ?? ''
  const targetSkills = catalogStore.agentSkillsByAgentMap.get(targetAgentId)
  if (!targetSkills) return base
  const targetCfg = configs.find(c => c.slot === targetSlot)
  const targetResult = base.characters.find(c => c.slot === targetSlot)
  const stunChains = targetResult?.executions.filter(e => e.source === 'stun' && !e.chainGift && e.count > 0) ?? []
  const lastChainMoveId = stunChains[stunChains.length - 1]?.moveId
  const firstEventIndex = Math.max(0, Math.ceil(targetResult?.chainCountTotal ?? 0))
  const allocations = allocateChainEventCounts(hatCount, index =>
    resolveChainGiftState(targetCfg, firstEventIndex + index, lastChainMoveId, targetResult?.chainEventStates))
  const giftPlans: Array<{
    chainInfo: NonNullable<ReturnType<typeof findChainAttack>>
    giftedMove: SkillMove | null
    count: number
    damage: number
    daze: number
    anomaly: number
  }> = []
  for (const allocation of allocations) {
    const moveId = targetCfg?.chainVariants?.[allocation.state]?.moveId
    const chainInfo = findChainAttack(targetSkills, fusedRowReader, moveId ? { moveId } : {})
    if (!chainInfo) return base
    const giftedMove = findMoveById(targetSkills, chainInfo.moveId)
    // 赠送的是「一次完整连携」：多段招式必须取整段倍率，与主执行同一 fusedRowReader。
    const fusedOf = (rowId: string) =>
      fusedRowValue(targetSkills, chainInfo.moveId, rowId)
      ?? getRowValue(giftedMove, rowId)
    giftPlans.push({
      chainInfo,
      giftedMove,
      count: allocation.count,
      damage: fusedOf('damage'),
      daze: fusedOf('daze'),
      anomaly: fusedOf('anomaly_buildup'),
    })
  }
  if (giftPlans.length === 0) return base

  return {
    ...base,
    characters: base.characters.map(char => {
      if (char.slot !== targetSlot) return char
      // 上一位队友：连携次数 +hatCount、执行计划补其本人连携技执行（C4 喧响在资源池）
      //
      // 阶段1 ②（2026-09-10）：**行由引擎物化**（存在/行序），本函数补倍率 + 连携计数，并把
      // 计数/时长**以池为准**写回；找不到行时兜底追加。
      // CC-336：按 `e.chainGift` 精确定位诺姆赠链占位行（避免同槽存在琉音 `source === 'gift'` 赠大行时误覆写），
      // 统一经 `buildGiftRow` 构造行字段，消除补丁与兜底追加两套 13 字段重复。
      const giftIdx = char.executions.findIndex(e => Boolean(e.chainGift))
      const giftRows = giftPlans.map(plan => buildGiftRow({
        moveId: plan.chainInfo.moveId,
        moveName: `${plan.giftedMove?.name.zhCN || '连携技'}（${gift.label}）`,
        count: plan.count,
        actionTime: plan.chainInfo.actionTime,
        comboAlignRatio: plan.chainInfo.comboAlignRatio,
        decibelRecovery: plan.chainInfo.decibelRecovery,
        damageMultiplier: plan.damage,
        dazeMultiplier: plan.daze,
        anomalyBuildUp: plan.anomaly,
        skillTableNote: gift.note,
        chainGift: true,
      }))
      const withoutGifts = char.executions.filter(e => !e.chainGift)
      const insertAt = giftIdx < 0 ? withoutGifts.length : char.executions.slice(0, giftIdx).filter(e => !e.chainGift).length
      const executions = [
        ...withoutGifts.slice(0, insertAt),
        ...giftRows,
        ...withoutGifts.slice(insertAt),
      ]
      return {
        ...char,
        chainCountTotal: char.chainCountTotal + hatCount,
        executions,
      }
    }),
  }
}
