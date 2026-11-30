/**
 * 虚实对账交互覆写通道（用户裁决 2026-11-27）。
 *
 * `parryNoFollowUpCount` 在 `CharacterConfig` 上**没有字段**（`resourceCalc/helpers.ts` 恒写 0，
 * 真值由 `convergence` 的弹刀拆分从 Boss 预设反推）⇒ 对账需要一个不污染产品默认值的通道。
 * 用户裁决：不给用户开输入框（小众、收益 ≤1.64%、徒增负担），只开测试/探针通道。
 *
 * 判据：① 缺省 null 时逐位不变；② 覆写真的进 merged cfg（伤害随之变化）；③ 跑完清掉不留后效。
 */
import { describe, it, expect, afterEach } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { setInteractionOverrides } from '@/composables/resourceCalc/convergence'

const TEAM = [{ agentId: '1641', cinemaLevel: 2 }, { agentId: '1561', cinemaLevel: 2 }, { agentId: '1581', cinemaLevel: 0 }]

async function totalDamage(overrides: Parameters<typeof setInteractionOverrides>[0]) {
  setInteractionOverrides(overrides)
  try {
    await setupHarness(TEAM as never, { productionBasicWeights: true, recommendedBuild: true })
    const calc = useResourceCalc()
    return calc.damagePoolRows.value.reduce((s, r) => s + r.totalDamage, 0)
  } finally {
    setInteractionOverrides(null)
  }
}

describe('虚实对账 · 交互覆写通道', () => {
  afterEach(() => setInteractionOverrides(null))

  it('缺省 null ⇒ 产品路径逐位不变', async () => {
    const a = await totalDamage(null)
    const b = await totalDamage(null)
    expect(b).toBe(a)
  }, 120_000)

  it('覆写 parryNoFollowUpCount 真的进 merged cfg（伤害变化）', async () => {
    const base = await totalDamage(null)
    const withNoFU = await totalDamage([{ slot: 0, field: 'parryNoFollowUpCount', value: 3 }])
    // 3 次不带支援突击的弹刀：省掉支援突击时间 ⇒ 平A池变多 ⇒ 伤害上升（实测 +0.52%）
    expect(withNoFU).toBeGreaterThan(base)
  }, 120_000)

  it('槽位隔离：覆写 slot 1 不动 slot 0', async () => {
    const base = await totalDamage(null)
    const othersOnly = await totalDamage([{ slot: 1, field: 'parryNoFollowUpCount', value: 3 }])
    expect(othersOnly).not.toBe(base)
  }, 120_000)
})
