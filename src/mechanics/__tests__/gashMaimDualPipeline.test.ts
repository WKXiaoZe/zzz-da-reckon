/**
 * 双锋御队**管线级**判据：真的组一支 1601 + 1611 的队，跑完整资源环，
 * 确认①两个锋御都有毁伤（计算逻辑没缺失）②总毁伤数不被池翻倍 ③池确实合并了。
 *
 * 与 `gashMaimDualSharpen.test.ts` 的分工：那里测纯函数，这里测**接线**
 * （`buildResourceResult` 暴露申报 → `nextRoundFeedback` → `converge` 写回 cfg）。
 */
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useConfigStore } from '@/stores/config'
import { useResourceCalc } from '@/composables/useResourceCalc'

function sharpenSlots(rr: any) {
  const out: Array<{ slot: number; points: number; layers: number; maim: number; kind: string }> = []
  for (const ch of rr.characters) {
    const sun: any = ch.sunbringerGashSource
    const cl: any = ch.claretSharpResourceSource
    if (sun) out.push({ slot: ch.slot, points: Number(sun.points), layers: Number(sun.gashLayers), maim: Number(sun.maimCount), kind: 'sun' })
    if (cl) out.push({ slot: ch.slot, points: Number(cl.gashValuePct), layers: Number(cl.gashStacks), maim: Number(cl.maimCount), kind: 'claret' })
  }
  return out
}

describe('[1601/1611] 双锋御队管线', () => {
  it('双锋御：两家都算出毁伤，池共享且不翻倍', async () => {
    await setupHarness(['', '', ''])
    const c = useConfigStore()
    c.setAgent(0, '1601'); c.setAgent(1, '1611'); c.setAgent(2, '1661')
    // Legacy shared-pool invariants are the explicit 0% proportional baseline.
    c.setMechanicSetting('gash.maimPriorityBias', 0)
    const calc = useResourceCalc()
    const rr = calc.resourceResult.value!
    const slots = sharpenSlots(rr)
    expect(slots.length, '两个锋御槽都要暴露申报').toBe(2)

    // ① 计算逻辑没缺失：两家都有毁伤
    for (const s of slots) {
      expect(s.maim, `${s.kind} 槽${s.slot} 的毁伤次数不能为 0`).toBeGreaterThan(0)
    }

    // ② 不翻倍：总毁伤 ≤ 池总层数（各槽自己那次申报的层数之和不超过合并池）
    const totalMaim = slots.reduce((a, s) => a + s.maim, 0)
    const poolLayers = Math.floor(slots.reduce((a, s) => a + s.points, 0) / 600)
    expect(totalMaim, '总毁伤不能超过合并池层数（否则就是各算各的）').toBeLessThanOrEqual(poolLayers)

    // ③ 池确实合并了：合并层数 ≥ 各自 floor 之和
    const sumOfFloors = slots.reduce((a, s) => a + Math.floor(s.points / 600), 0)
    expect(poolLayers).toBeGreaterThanOrEqual(sumOfFloors)
  }, 120000)

  // ⚠ 3.4.5 Rev.20691792：招架支援残痕减半（1601206/7/8 5664/9914/9914 → 2832/4957/9914）
  //   ⇒ 挽昼贡献的残痕层减少，比例档下克拉蕾毁伤 14→13、总伤害随之下降；本文件期望按实测重锚。
  it('滑块端点贯穿克拉蕾自动强袭、平A时间与队伤，但不改挽昼循环次数', async () => {
    const run = async (bias?: number) => {
      await setupHarness(['', '', ''])
      const c = useConfigStore()
      c.setAgent(0, '1601'); c.setAgent(1, '1611'); c.setAgent(2, '1661')
      if (bias !== undefined) c.setMechanicSetting('gash.maimPriorityBias', bias)
      const calc = useResourceCalc()
      const rr = calc.resourceResult.value!
      const cl = rr.characters.find(ch => ch.agentId === '1611')! as any
      const sun = rr.characters.find(ch => ch.agentId === '1601')! as any
      const clSource = cl.claretSharpResourceSource
      const sunSource = sun.sunbringerGashSource
      const burialRows = cl.executions.filter((e: any) => e.moveId === '1611014') as Array<{count:number;actionTime:number;totalTime:number}>
      const clMaimRows = cl.executions.filter((e: any) => e.moveId === '1611013') as Array<{count:number}>
      const sunMaimRows = sun.executions.filter((e: any) => e.moveId === '1601114') as Array<{count:number}>
      const basicRow = cl.executions.find((e: any) => e.moveId === 'basic_attack') as {totalTime:number} | undefined
      const damageRows = calc.damagePoolRows.value.filter(r => ['1611013','1611014','1601114'].includes(r.moveId ?? ''))
      return {clSource,sunSource,burialRows,clMaimRows,sunMaimRows,basicTime:basicRow?.totalTime,rows:damageRows,totalDamage:calc.teamTotalDamage.value,exCount:sun.sunbringerLoopSource.exCount,chainCount:sun.sunbringerLoopSource.chainCount}
    }
    const priority = await run()
    const proportional = await run(0)
    expect(priority.clSource.maimPriorityBias).toBe(100)
    expect(priority.sunSource.maimPriorityBias).toBe(100)
    expect(priority.clSource.maimDamageRank).toBeGreaterThan(priority.sunSource.maimDamageRank)
    expect(priority.clSource.maimCount).toBe(priority.clSource.gashStacks)
    expect(priority.sunSource.maimCount).toBe(0)
    expect(priority.clMaimRows.reduce((sum, row) => sum + row.count, 0)).toBe(31)
    expect(priority.sunMaimRows).toHaveLength(0)
    expect(priority.clSource.autoBurialCasts).toBe(11)
    expect(priority.burialRows.reduce((sum, row) => sum + row.count, 0)).toBe(11)
    expect(priority.burialRows[0]?.actionTime).toBeCloseTo(2.884, 6)
    expect(priority.burialRows[0]?.totalTime).toBeCloseTo(31.724, 6)
    expect(proportional.clSource.maimCount).toBe(13)
    expect(proportional.sunSource.maimCount).toBe(11)
    expect(proportional.clMaimRows.reduce((sum, row) => sum + row.count, 0)).toBe(13)
    expect(proportional.sunMaimRows.reduce((sum, row) => sum + row.count, 0)).toBe(11)
    expect(proportional.clSource.autoBurialCasts).toBe(5)
    expect(proportional.burialRows.reduce((sum, row) => sum + row.count, 0)).toBe(5)
    expect(proportional.burialRows[0]?.totalTime).toBeCloseTo(14.42, 6)
    expect(priority.basicTime).toBeGreaterThan(proportional.basicTime!)
    expect(priority.exCount).toBe(proportional.exCount)
    expect(priority.chainCount).toBe(proportional.chainCount)
    expect(priority.rows.some(row => row.moveId === '1611014' && row.count === 11)).toBe(true)
    expect(proportional.rows.some(row => row.moveId === '1601114' && row.count === 11)).toBe(true)
    expect(priority.totalDamage).toBeCloseTo(17860765.29693092, 5)
    expect(proportional.totalDamage).toBeCloseTo(16317345.673376767, 5)
    expect(priority.totalDamage).toBeGreaterThan(proportional.totalDamage)
  }, 120000)

  it('单锋御：不启用团队池（granted 缺省，走私有池）', async () => {
    await setupHarness(['', '', ''])
    const c = useConfigStore()
    c.setAgent(0, '1601'); c.setAgent(1, '1621'); c.setAgent(2, '1661')
    const calc = useResourceCalc()
    const rr = calc.resourceResult.value!
    const slots = sharpenSlots(rr)
    expect(slots.length).toBe(1)
    const sun = slots[0]!
    expect(sun.kind).toBe('sun')
    // 单锋御：池层数 = 自己点数的 floor（没人和他分）
    expect(sun.layers).toBe(Math.floor(sun.points / 600))
    expect(sun.maim).toBeGreaterThan(0)
  }, 120000)
})