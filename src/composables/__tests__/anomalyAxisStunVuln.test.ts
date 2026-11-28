import { describe, it, expect } from 'vitest'
import { setupHarness, TRAINING_DUMMY_ENEMY } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'

/**
 * 锁：标准异常行的失衡易伤口径（用户 2026-11-28 裁决）
 *
 * 用户口径：「风化如果是强击那种一次异常事件，那显然在易伤内才会吃易伤」+
 * 「想完全精确，一定要轴模式」+「要接线前面说的失衡轴模式的异常计算」
 *
 * ⇒ 轴模式：stunned = inWindowFraction(element)（轴内触发占比）
 * ⇒ 非轴模式：stunned = stunCoverage（池级时间覆盖率，均匀分布假设）
 *
 * 反证：把 damagePoolAnomaly.ts 的 eventStunCoverage 改回 stunCoverage，
 *      本测试「轴模式 ≠ 池级覆盖率」断言即红。
 */

const TEAM = [
  { agentId: '1641', cinemaLevel: 2, chainCountPerStun: 2, wEngineId: '14164',
    driveDisc: { fourPieceSetId: '31300', twoPieceSetId: '33000', mainStats: { '4': 'anomalyProficiency', '5': 'fireDmg', '6': 'anomalyMastery' },
      subStatAllocation: { atkPct: 13, defPct: 1, anomalyProficiency: 21, penFlat: 5, critRate: 4, hpPct: 3, atkFlat: 3 } } },
  { agentId: '1561', cinemaLevel: 2, chainCountPerStun: 2, wEngineId: '14156',
    driveDisc: { fourPieceSetId: '33900', twoPieceSetId: '33400', mainStats: { '4': 'anomalyProficiency', '5': 'penRatio', '6': 'energyRegen' },
      subStatAllocation: { atkPct: 16, anomalyProficiency: 18, penFlat: 5, defPct: 5, defFlat: 4, hpPct: 2, critDmg: 1 } } },
  { agentId: '1581', cinemaLevel: 0, chainCountPerStun: 2, wEngineId: '14158',
    driveDisc: { fourPieceSetId: '34100', twoPieceSetId: '31300', mainStats: { '4': 'anomalyProficiency', '5': 'atkPct', '6': 'atkPct' },
      subStatAllocation: { hpFlat: 1, anomalyProficiency: 21, atkPct: 9, defPct: 4, atkFlat: 6, defFlat: 1, penFlat: 2, hpPct: 4 } } },
]

// 只把菲欧妮普攻放进轴：火积蓄大量落轴内、风积蓄几乎全在轴外 ⇒ 两个元素的入窗率必须不同
const AXIS = [{ name: 'W1', kind: 'fixed', count: 1, basicFillerSlot: 0,
  actions: [
    { slot: 0, moveId: '1641003', count: 6 },
    { slot: 0, moveId: '1641004', count: 4 },
  ] }]

const standardAnomalyRows = (calc: any) =>
  (calc.damagePoolRows.value as any[]).filter(r =>
    ['灼烧', '感电', '侵蚀', '强击', '碎冰', '风化'].includes(String(r.type)))

describe('标准异常行的失衡易伤口径（轴模式 = 轴内触发占比 / 非轴 = 池级覆盖率）', () => {
  it('轴模式用 inWindowFraction，且不等于池级覆盖率', async () => {
    const { config } = await setupHarness(TEAM as any, { productionBasicWeights: true,
      fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
    config.setAxisState({ stunAxes: AXIS as any, stunAxisPlans: [], useStunAxis: true })
    await new Promise(r => setTimeout(r, 250))
    const calc = useResourceCalc() as any
    const ctx = calc.damagePoolContext.value as any
    const poolCov = ctx.stunCoverage as number
    const rows = standardAnomalyRows(calc)
    expect(rows.length, '轴模式下应至少产出一条标准异常行').toBeGreaterThan(0)

    const is = ctx.inStunAnomalyState as any
    expect(is, '轴模式下必须有 inStunAnomalyState（否则会回落池级覆盖率）').toBeTruthy()

    // 每一行的 stunWindowCoverage 必须等于该元素自己的 inWindowFraction，而不是池级覆盖率
    // 分子必须用 triggerCountTotal（整场口径）—— triggerCount 是代表窗口径，count>1 时会少算 N 倍
    const inFrac = (el: string) => {
      const tot = (ctx.anomalyPoolResult.perElement as any[]).find((p: any) => p.element === el)?.triggerCount ?? 0
      const entry = (is.elements as any[]).find((e: any) => e.element === el)
      const inside = entry?.triggerCountTotal ?? entry?.triggerCount ?? 0
      return tot > 0 ? Math.max(0, Math.min(1, inside / tot)) : 0
    }
    for (const r of rows) {
      const expected = inFrac(String(r.element))
      expect(Number(r.stunWindowCoverage), `行 ${r.id} 的易伤覆盖应为 ${expected}（元素 ${r.element} 的轴内触发占比）`)
        .toBeCloseTo(expected, 6)
    }

    // 反证面：至少一个元素的入窗率必须**不同于**池级覆盖率（否则这条接线等于没接）
    const distinct = rows.some(r => Math.abs(Number(r.stunWindowCoverage) - poolCov) > 1e-6)
    expect(distinct, '轴模式下标准异常行的易伤覆盖必须区别于池级覆盖率（接线生效的反证面）').toBe(true)
  }, 120_000)

  it('非轴模式保持池级覆盖率', async () => {
    const { config } = await setupHarness(TEAM as any, { productionBasicWeights: true,
      fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
    config.setAxisState({ stunAxes: [], stunAxisPlans: [], useStunAxis: false })
    await new Promise(r => setTimeout(r, 250))
    const calc = useResourceCalc() as any
    const poolCov = calc.damagePoolContext.value.stunCoverage as number
    const rows = standardAnomalyRows(calc)
    expect(rows.length, '非轴模式应有标准异常行').toBeGreaterThan(0)
    for (const r of rows) {
      expect(Number(r.stunWindowCoverage), `非轴行 ${r.id} 应回落池级覆盖率`).toBeCloseTo(poolCov, 6)
    }
  }, 120_000)

  /**
   * windowAlloc 锁：条目 count>1 时只跑**一个代表窗**，整场口径必须按 windowAlloc 乘回。
   * 读的是 inStunAnomalyState.elements[].triggerCountTotal（= inWindowFraction 的分子）。
   * 反证：把 inWindowFraction 的分子改回 triggerCount，a.total 会退化成代表窗口径（差 count 倍）。
   */
  it('条目 count>1 的整场轴内触发次数必须等于「代表窗 × windowAlloc」', async () => {
    const ACT = [{ slot: 0, moveId: '1641008', count: 30 }]
    const one = [{ name: 'A', kind: 'fixed', count: 3, basicFillerSlot: 0, actions: ACT }]
    const three = [1, 2, 3].map(i => ({ name: 'W' + i, kind: 'fixed', count: 1, basicFillerSlot: 0, actions: ACT }))
    const read = async (axes: any[]) => {
      const { config } = await setupHarness(TEAM as any, { productionBasicWeights: true,
        fixtures: { enemy: { ...TRAINING_DUMMY_ENEMY }, globalBuffs: [] } } as any)
      config.setAxisState({ stunAxes: axes as any, stunAxisPlans: [], useStunAxis: true })
      await new Promise(r => setTimeout(r, 250))
      const calc = useResourceCalc() as any
      const is = calc.damagePoolContext.value.inStunAnomalyState
      const el = ((is?.elements ?? []) as any[]).find((e: any) => e.element === 'fire')
      return { rep: Number(el?.triggerCount ?? 0), total: Number(el?.triggerCountTotal ?? 0), alloc: is?.windowAlloc, windows: is?.windows }
    }
    const a = await read(one)
    const b = await read(three)
    expect(a.windows, '1 条目只跑 1 个代表窗').toBe(1)
    expect(b.windows, '3 条目跑多个代表窗').toBeGreaterThanOrEqual(1)
    // 核心断言：整场口径 = 代表窗口径 × 该窗代表的失衡窗数
    expect(a.total, 'count=3 的整场口径 = 代表窗 × windowAlloc').toBe(a.rep * (a.alloc?.[0] ?? 1))
    // 多代表窗时 rep 已经是跨窗合计 ⇒ 只需保证 total ≥ rep（每窗 alloc ≥ 1）
    expect(b.total, '多代表窗时整场口径不得小于代表窗合计').toBeGreaterThanOrEqual(b.rep)
    // 不得停在代表窗口径（反证面：count>1 时 total 必须大于 rep）
    expect(a.total, '不得停在代表窗口径').toBeGreaterThan(a.rep)
  }, 120_000)
})
