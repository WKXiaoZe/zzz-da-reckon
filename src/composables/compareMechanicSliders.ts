/**
 * 对比页「局内滑块」清单（2026-11-18，用户口径：「我修改一条难度曲线他的所有内置局内滑块」）。
 *
 * ## 清单 = 本图型「可能进场的角色」声明过的机制滑块并集
 * - 散点 / 难度曲线 / 命座提升率：勾选队伍的成员；
 * - 选第三人：固定两槽 + 手选候选（候选池可能几十人，全铺出来只会淹没真正要调的那几个）。
 *
 * ## 为什么是「并集 + 首见优先」
 * 与 `agentMechanicView#teamMechanicSettings` 同一口径（id 去重、先出现者优先）：
 * 同一 id 被多个模块声明时只出一行，否则同一物理滑块会有两个入口、写入互相打脸。
 *
 * 换算（0..1 ↔ 0..100、清空回落、「已改」判定）在 `mechanicSettingDisplay`（两页共用）。
 */
import { getAgentMechanic } from '@/mechanics'
import type { MechanicSetting } from '@/types/resource'

/** 一行 = 一个可编辑滑块 + 它来自哪些角色（展示「这是谁的滑块」） */
export interface CompareSliderRow {
  setting: MechanicSetting
  /** 声明该滑块的 agentId（按首次出现顺序；通常 1 个） */
  ownerAgentIds: string[]
}

/** 汇总清单：`teamLists` = 每一组「可能进场的 agentId」（每支队伍一组，顺序即展示顺序）。 */
export function compareSliderRows(
  teamLists: ReadonlyArray<ReadonlyArray<string | null | undefined>>,
): CompareSliderRow[] {
  const rows: CompareSliderRow[] = []
  const index = new Map<string, number>()
  for (const team of teamLists) {
    for (const rawId of team) {
      const agentId = rawId ?? ''
      if (!agentId) continue
      for (const setting of getAgentMechanic(agentId)?.settings ?? []) {
        const at = index.get(setting.id)
        if (at === undefined) {
          index.set(setting.id, rows.length)
          rows.push({ setting, ownerAgentIds: [agentId] })
        } else {
          const row = rows[at]!
          if (!row.ownerAgentIds.includes(agentId)) row.ownerAgentIds.push(agentId)
        }
      }
    }
  }
  return rows
}

