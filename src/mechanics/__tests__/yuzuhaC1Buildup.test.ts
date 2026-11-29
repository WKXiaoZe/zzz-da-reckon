/**
 * 柚叶（1411）影画一：**只放大「属性异常伤害 / 紊乱」两条，不放大积蓄效率**。
 *
 * 原文（`data/raw/audit/1411.json` talent[1]「幸运体质」，逐字）：
 * > 柚叶进入战场时，回复30点能量…；处于[甜蜜惊吓]状态下的敌人全属性伤害抗性降低10%；
 * > **[额外能力]中属性异常伤害和[紊乱]伤害增益效果提升至原本的130%。**
 *
 * 原文只列两条。本条判据钉住「第三条不存在」——它曾被误加（把「属性异常伤害」
 * 读成「属性异常积蓄效率」），而该字段直接乘每一击的积蓄 ⇒ 影响全队异常触发次数。
 *
 * 实战反证（B27 日志 2026-11-27 / CNBetaWin3.4.5）：柚叶 171 掌控下
 * `buildup_multiplier` 实测 **1.2920** = 额外能力 (171−100)×0.2%=14.20% + 蕾米 Prismatic 15%；
 * 若 C1 放大则为 14.20×1.3 + 15 = 33.46% ⇒ 1.3346，与实测差 4.3 个百分点。
 * 同一条日志里 C1 的抗性 −10% 确实生效（`res_multiplier` 1.0→1.1，首次 5.362s）
 * ⇒ C1 装着、生效着，只是不碰积蓄效率。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'

const TB = JSON.parse(readFileSync(new URL('../../../public/static/teammate-buffs.json', import.meta.url), 'utf8'))
const YUZUHA = TB.find((g: any) => String(g.id) === '1411')
const C1 = YUZUHA.buffs.find((b: any) => b.id === '1411.cinema_1.amplify_additional_ability')

describe('柚叶影画一（幸运体质）', () => {
  it('数据层：buffModifiers 恒为 2 条，且都不指向积蓄效率', () => {
    expect(C1, 'C1 条目存在').toBeTruthy()
    const mods = C1.buffModifiers ?? []
    expect(mods, '原文两条：属性异常伤害 + 紊乱伤害').toHaveLength(2)

    const targets = mods.flatMap((m: any) => m.targetEffectIds ?? [])
    expect(targets).toContain('youye_additional_anomaly_damage_bonus')
    expect(targets).toContain('youye_additional_disorder_damage_bonus')
    // 积蓄效率那条误加的修正：id 与目标双保险
    expect(mods.map((m: any) => m.id)).not.toContain('youye_cinema1_amplify_buildup_efficiency')
    expect(targets).not.toContain('youye_additional_buildup_efficiency_bonus')
  })

  async function panelsAt(cinemaLevel: number) {
    await setupHarness([
      { agentId: '1641', cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 },
      { agentId: '1411', cinemaLevel, parryCount: 0, dodgeCounterCount: 0 },
      { agentId: '1581', cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 },
    ] as any, { productionBasicWeights: true })
    await new Promise(r => setTimeout(r, 320))
    const calc = useResourceCalc() as any
    return (calc.panels.value as any[]).map(p => ({
      slot: p.slot,
      eff: p.anomalyBuildUpEfficiency as number,
      anomalyDmg: p.anomalyDmgBonus as number,
      disorder: p.disorderDamageBonus as number,
    }))
  }

  it('端到端：C0→C1 抬高异常伤害与紊乱，积蓄效率**逐位不变**', async () => {
    const p0 = await panelsAt(0)
    const p1 = await panelsAt(1)
    expect(p1.length).toBe(p0.length)
    for (let i = 0; i < p0.length; i++) {
      expect(p1[i].eff, '积蓄效率不受 C1 影响（slot ' + p0[i].slot + '）').toBeCloseTo(p0[i].eff, 6)
      expect(p1[i].anomalyDmg, '异常伤害 ×1.3').toBeCloseTo(p0[i].anomalyDmg * 1.3, 6)
      expect(p1[i].disorder, '紊乱伤害 ×1.3').toBeCloseTo(p0[i].disorder * 1.3, 6)
    }
  }, 120_000)
})
