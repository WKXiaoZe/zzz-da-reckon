/**
 * 「每 N 秒最多一次」的整局机会上限：第一次机会在 0 秒即可触发，之后每 N 秒一次。
 * 结算区间右端用极小量排除，避免 180/30 这类整数边界把下一次窗口提前算入。
 */

// @fact engine:cooldownTriggerCap 口径: CD上限=1+floor(max(0,t-1e-9)/CD)，不白等首次CD且右端不重复；只算机会上限，不替代逐次时点 | 据 原文+Battle35/Battle40@2026-12-03 | 验 src/mechanics/__tests__/cooldown.test.ts#首次机会 | 锚 src/mechanics/cooldown.ts#cooldownTriggerCap | 信 确认
// ⟳复核: 逐次事件轴接入或CD语义变为完整等待时重对 | 到期 2027-06-30
export function cooldownTriggerCap(combatTime: number, cooldown: number): number {
  const t = Math.max(0, Number(combatTime) || 0)
  const cd = Math.max(0, Number(cooldown) || 0)
  if (cd <= 0) return 0
  return 1 + Math.floor(Math.max(0, t - 1e-9) / cd)
}
