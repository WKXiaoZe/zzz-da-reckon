/**
 * 开局空窗（`openingGapSeconds`）：0 → 首次成功施加属性异常之间**没有任何异常状态**的时间。
 *
 * 用户口径（2026-11-29）：
 * > 「燃烧覆盖只需要有个首次触发异常的时间即可，后面可以近似。
 * >   首个时间也许需要用总时间减去最后一个被截断的积蓄，然后分散到每一个求平均积蓄时长得到首次？
 * >   有点复杂，要不然直接做旋钮，前面5-20秒没有异常状态」
 *
 * 为什么不能靠「平均积蓄时长」推：引擎的覆盖率是「Σ(触发次数 × 时长) / 总时长」的**稳态**账，
 * 它对首触时间完全不敏感（触发次数只由总积蓄决定，与分布无关）。所以首触必须**外面给**。
 *
 * ⚠ **这个值是配装/打法相关的输入，不是游戏常数**（用户 2026-11-29：
 *   「无需标注实测，这个值仅仅是当前配置的情况，换个配置就没意义」）。
 * 全库实测跨队从 12s 到 156s 都有 ⇒ 本文件**不锁任何「典型值」**，只锁口径：
 *
 * 口径：**只减不增**（覆盖率先天 ≤ 1，扣空窗不补），且夹在 [0, totalTime]。
 */
import { describe, expect, it } from 'vitest'
import { calcCoverage, dotTicksAfterOpeningGap } from '@/core/anomalyPool/helpers'
import { disorderRemainingTime } from '@/core/anomalyPool/eventWindows'
import { calcDisorderDamage } from '@/core/anomalyPool/damageSummary'
import { emptyPanel } from '@/core/panel'

/** 一管火：10 击 × 10s，总时长 180s ⇒ 稳态覆盖 100/180 = 55.6% */
const FIRE_10 = { fire: 10 }

describe('openingGapSeconds · 开局空窗', () => {
  it('默认 0 = 旧行为逐位不变', () => {
    const c = calcCoverage(FIRE_10, 180, 0, {})
    expect(c.openingGapSeconds).toBe(0)
    expect(c.coverageRate).toBeCloseTo(100 / 180, 10)
  })

  it('扣掉空窗：覆盖率按秒数线性下降', () => {
    const base = calcCoverage(FIRE_10, 180, 0, {})
    const c = calcCoverage(FIRE_10, 180, 0, {}, false, {}, 16)
    expect(c.openingGapSeconds).toBe(16)
    expect(c.coverageRate).toBeCloseTo((100 - 16) / 180, 10)
    expect(c.coverageRate).toBeLessThan(base.coverageRate)
    expect(c.effectiveDoTTime).toBeCloseTo(84, 10)
  })

  it('只减不增：稳态 > 100% 时先 clamp 到 1，空窗扣的是**秒数本身**而不是任意放大', () => {
    // 30 管 × 10s = 300s，稳态 300/180 = 1.667 ⇒ coverageRate 先 clamp 到 1。
    // 空窗扣的是 effectiveDoTTime 的秒数（300 − 20），不是「1 − 20/180」——
    // 覆盖率先天 ≤ 1，扣空窗只会往下走，绝不会被抬到 1 以上。
    const c = calcCoverage({ fire: 30 }, 180, 0, {}, false, {}, 20)
    expect(c.coverageRate).toBe(1)
    expect(c.coverageRate).toBeLessThanOrEqual(1)
    expect(c.effectiveDoTTime).toBeCloseTo(280, 10)
    // 与不扣空窗对比：只能相等或更小
    expect(c.coverageRate).toBeLessThanOrEqual(calcCoverage({ fire: 30 }, 180, 0, {}).coverageRate)
  })

  it('空窗 ≥ 总时长的极端值：夹到总时长，覆盖率落到 0 而不是负数', () => {
    const c = calcCoverage(FIRE_10, 180, 0, {}, false, {}, 9999)
    expect(c.openingGapSeconds).toBe(180)
    expect(c.coverageRate).toBe(0)
    expect(c.effectiveDoTTime).toBe(0)
  })

  it('负值/NaN 当 0（旋钮不会因为输入脏值把覆盖率抬高）', () => {
    for (const bad of [-5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const c = calcCoverage(FIRE_10, 180, 0, {}, false, {}, bad as number)
      expect(c.coverageRate, String(bad)).toBeCloseTo(100 / 180, 10)
    }
  })

  it('与无敌时间叠加扣减（两者都是「这段时间没有 DoT」）', () => {
    const c = calcCoverage(FIRE_10, 180, 10, {}, false, {}, 16)
    expect(c.effectiveDoTTime).toBeCloseTo(100 - 10 - 16, 10)
  })

  it('语义示例（数字仅为演示，不是「典型值」）：148s/180s 稳态 82.2%，扣 15.8s 空窗后 73.4%', () => {
    // 148s 在烧 = fire 14.8 管（10s/管）。空窗取 15.8s 只是为了让算式好读——
    // 真实取值由用户按本场标注，全库跨队范围 12s ~ 156s。
    const c = calcCoverage({ fire: 14.8 }, 180, 0, {}, false, {}, 15.8)
    expect(c.coverageRate).toBeCloseTo((148 - 15.8) / 180, 6)
    expect(c.coverageRate * 100).toBeCloseTo(73.4, 1)
  })
})

describe('openingGapSeconds · 有风属性时不扣', () => {
  it('hasWindChar=true ⇒ 空窗被门控成 0（乱流已经把异常吃满，扣了没意义）', () => {
    const noWind = calcCoverage({ fire: 10 }, 180, 0, {}, false, {}, 20)
    const withWind = calcCoverage({ fire: 10 }, 180, 0, {}, true, {}, 20)
    expect(withWind.openingGapSeconds, '风队不扣空窗').toBe(0)
    expect(withWind.coverageRate, '与不传空窗逐位相同').toBeCloseTo(
      calcCoverage({ fire: 10 }, 180, 0, {}, true, {})
        .coverageRate, 12,
    )
    expect(noWind.openingGapSeconds, '风队对照：无风时才扣').toBe(20)
    expect(noWind.coverageRate).toBeLessThan(withWind.coverageRate)
  })

  it('风队里即使传了巨大值也不扣（不是把值夹小，而是整条不生效）', () => {
    const c = calcCoverage({ fire: 10 }, 180, 0, {}, true, {}, 9999)
    expect(c.openingGapSeconds).toBe(0)
    expect(c.effectiveDoTTime).toBeCloseTo(100, 10)
  })
})

describe('openingGapSeconds · 参与紊乱 T（不只是覆盖率显示）', () => {
  it('紊乱 T = (d − 空窗/N) × α：按**异常实例数**摊，不是按紊乱事件数', () => {
    const elements = [
      { element: 'fire', triggerCount: 10, totalBuildUp: 7000, applierSlot: 0 },
      { element: 'physical', triggerCount: 2, totalBuildUp: 3000, applierSlot: 1 },
    ]
    // fire 占比 0.7 ⇒ α = 0.3 ⇒ αd = 10×0.3 = 3.0s
    expect(disorderRemainingTime(elements, 'fire', 10, 0, false)).toBeCloseTo(3.0, 10)
    // 空窗 2s 摊到 **10 个实例** ⇒ 有效时长 10−0.2 = 9.8 ⇒ T = 9.8×0.3 = 2.94s
    expect(disorderRemainingTime(elements, 'fire', 10, 2, false)).toBeCloseTo(2.94, 10)
    // ⚠ 反例（曾写错）：若按「紊乱事件数 2」摊 ⇒ T = (10−1)×0.3 = 2.7；按更大空窗会直接扣到 0
    expect(disorderRemainingTime(elements, 'fire', 10, 2, false)).toBeGreaterThan(2.7)
    // 空窗 ≥ 整管时长 ⇒ 有效时长 0 ⇒ T = 0（钳住，不乱扣成负数）
    expect(disorderRemainingTime(elements, 'fire', 10, 999, false)).toBe(0)
    // 有风属性 ⇒ 恒等于不扣
    expect(disorderRemainingTime(elements, 'fire', 10, 2, true)).toBeCloseTo(3.0, 10)
  })

  it('端到端：calcDisorderDamage 的 T 与总伤随空窗下降', () => {
    const elements = [
      { element: 'fire', triggerCount: 10, totalBuildUp: 7000, applierSlot: 0 },
      { element: 'physical', triggerCount: 2, totalBuildUp: 3000, applierSlot: 1 },
    ]
    const panels = [{ ...emptyPanel(), atk: 3000, anomalyProficiency: 400, anomalyMastery: 150 }, { ...emptyPanel(), atk: 3000, anomalyProficiency: 400, anomalyMastery: 150 }]
    const config = {
      enemyDefense: 953, enemyDefReduction: 0, enemyResistances: {}, enemyResReduction: 0,
      stunned: 0, stunMultiplier: 1.5, globalAnomalyMultiplier: 1,
    } as any
    const noGap = calcDisorderDamage(elements, 4, panels, config)!
    const withGap = calcDisorderDamage(elements, 4, panels, config, 8, false)!
    const fireNo = noGap.details.find(d => d.element === 'fire')!
    const fireGap = withGap.details.find(d => d.element === 'fire')!
    expect(fireGap.remainingTime, 'T 被空窗扣小').toBeLessThan(fireNo.remainingTime)
    expect(withGap.totalDamage, '总伤随之下降').toBeLessThan(noGap.totalDamage)
    // 有风属性 ⇒ 逐位相同
    expect(calcDisorderDamage(elements, 4, panels, config, 8, true)!.totalDamage).toBeCloseTo(noGap.totalDamage, 6)
  })

  it('DoT 跳数也扣同一份空窗（不是只扣紊乱）', () => {
    // 火 10s / 0.5s = 20 跳；空窗 4s 摊到 2 个实例 ⇒ 每实例丢 round(2/0.5)=4 跳
    expect(dotTicksAfterOpeningGap('fire', 20, 2, 4, false)).toBe(16)
    // 无空窗 = 原跳数
    expect(dotTicksAfterOpeningGap('fire', 20, 2, 0, false)).toBe(20)
    // 有风属性不扣
    expect(dotTicksAfterOpeningGap('fire', 20, 2, 4, true)).toBe(20)
    // 空窗巨大 ⇒ 钳 0
    expect(dotTicksAfterOpeningGap('fire', 20, 2, 9999, false)).toBe(0)
    // 单实例：空窗 3s ⇒ 丢 6 跳
    expect(dotTicksAfterOpeningGap('fire', 20, 1, 3, false)).toBe(14)
  })
})
