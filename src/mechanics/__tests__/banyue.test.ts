import { describe, expect, it } from 'vitest'
import { computeBanyueRageCycle, computeBanyueInteractionTopUp, PARRY_TOPUP_DECIBEL_UNIT } from '@/mechanics/agents/banyue'

describe('computeBanyueRageCycle（嗔火→怒相固定点，用户口径）', () => {
  it('默认（闪反10/招架6/金身20，地动山摇连段0）：怒相 4 次，怒相外 9 组全打论道连段', () => {
    const c = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 0, 0, 180)
    expect(c.rageCount).toBe(4)
    expect(c.comboOutCount).toBe(9) // floor(闪能收入/60) 自动打满
    // 2026-10-19「余数花掉」（用户口径）：收入 580 − 9×60 = 40 ⇒ 余数再打 2 次论道（40 = 2×20）。
    // T168（2026-10-15）：闪能浪费改为**用户可调常数**（默认 50）⇒ 嗔火 = 基础 + (flashSpent − 50) × 0.5
    expect(c.lunDaoSpareCount).toBe(2)
    expect(c.furyTotal).toBeCloseTo(115 + 184 + (9 * 60 + 2 * 20 - 50) * 0.5, 1) // 564
    expect(c.lunDaoRageCount).toBe(8) // 4怒相 × 2连段（固定论道→狮子吼·怒）
    expect(c.shiZiHouNuCount).toBe(8)
    expect(c.lunDaoOutCount).toBe(9) // 全打论道连段
    expect(c.shiZiHouNuOutCount).toBe(9)
    expect(c.diDongComboCount).toBe(0)
    expect(c.diDongOutCount).toBe(0)
    expect(c.shanYaoNuOutCount).toBe(0)
    expect(c.shanYaoRageCount).toBe(0)
    expect(c.swayExCount).toBe(16)
  })

  it('地动山摇连段 2 组：怒相外 9 组里 2 组打地动→山摇·怒，其余 7 组打论道连段', () => {
    const c = computeBanyueRageCycle(10, 6, 20, 0, 2, 0, 0, 0, 180)
    expect(c.comboOutCount).toBe(9)
    expect(c.diDongComboCount).toBe(2)
    expect(c.diDongOutCount).toBe(2)
    expect(c.shanYaoNuOutCount).toBe(2)
    expect(c.lunDaoOutCount).toBe(7)
    expect(c.shiZiHouNuOutCount).toBe(7)
  })

  it('地动山摇连段超过自动连段总数：封顶于总数', () => {
    const c = computeBanyueRageCycle(10, 6, 20, 0, 99, 0, 0, 0, 180)
    expect(c.diDongComboCount).toBe(c.comboOutCount)
    expect(c.lunDaoOutCount).toBe(0)
    expect(c.shiZiHouNuOutCount).toBe(0)
  })

  it('影画2：山威强特额外回 5 闪能 → 闪能收入更高', () => {
    const c0 = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 0, 0, 180)
    const c2 = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 0, 2, 180)
    expect(c2.flashIncome).toBeGreaterThan(c0.flashIncome)
  })

  it('无闪反/招架/金身时：多个自洽点取最大怒相数（rage=3、连段 9 组、嗔火 360）', () => {
    const c = computeBanyueRageCycle(0, 0, 0, 0, 0, 0, 0, 0, 180)
    // 2 怒相（500 闪能/340 嗔火）虽自洽，但 3 怒相也自洽：540 收入/支出 ⇒ 115+(540−50)×0.5=360。
    // 不能在第一个不动点 2 提前停下；最大自洽解才是资源允许的执行计划。
    expect(c.rageCount).toBe(3)
    expect(c.comboOutCount).toBe(9)
    expect(c.lunDaoSpareCount).toBe(0)
    expect(c.flashIncome).toBe(540)
    expect(c.flashSpent).toBe(540)
    expect(c.furyTotal).toBeCloseTo(115 + (9 * 60 - 50) * 0.5, 1) // 360
    expect(c.swayExCount).toBe(12)
  })

  it('怒相内地动山摇连段（轴内捏 banyue-combo-didong）：论道组数让位、山威总额守恒', () => {
    // 4 怒相 × 2 组 = 8 组配额；1 组换地动→山摇·怒 → 论道组 7、地动组 1
    const c = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 0, 0, 180, 1)
    expect(c.rageDiDongComboCount).toBe(1)
    expect(c.diDongRageCount).toBe(1)
    expect(c.shanYaoNuRageCount).toBe(1)
    expect(c.lunDaoRageCount).toBe(7)
    expect(c.shiZiHouNuCount).toBe(7)
    // 山威总额守恒：怒相内 4 强特/怒相（论道+狮吼怒×7 + 地动+山摇·怒×1 = 16 = 4×4）
    expect(c.lunDaoRageCount + c.shiZiHouNuCount + c.diDongRageCount + c.shanYaoNuRageCount).toBe(c.swayExCount)
    expect(c.shanYaoRageCount).toBe(0)
    // 怒相外连段不受影响（怒相外滑块仍 0）
    expect(c.comboOutCount).toBe(9)
    expect(c.diDongComboCount).toBe(0)
  })

  it('怒相内地动山摇组数超过配额：封顶于 2×怒相次数，论道组归 0', () => {
    const c = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 0, 0, 180, 99)
    expect(c.rageDiDongComboCount).toBe(8) // 4怒相 × 2组
    expect(c.diDongRageCount).toBe(8)
    expect(c.shanYaoNuRageCount).toBe(8)
    expect(c.lunDaoRageCount).toBe(0)
    expect(c.shiZiHouNuCount).toBe(0)
    expect(c.diDongRageCount + c.shanYaoNuRageCount).toBe(c.swayExCount)
  })

  it('失衡外连段末尾后摇：默认 = 怒相外连段组数，嘲讽逐次取消、按两类连段占比拆分', () => {
    // 默认（闪反10/招架6/金身20）：怒相外 9 组全打论道连段 → 后摇 9 次
    const c0 = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 0, 0, 180)
    expect(c0.comboOutRecoveryCount).toBe(9)
    expect(c0.lunDaoRecoveryCount).toBe(9)
    expect(c0.diDongRecoveryCount).toBe(0)
    expect(c0.tauntCancelCount).toBe(0)
    // 嘲讽取消 3 次 → 剩 6 次（全论道连段 → 全算论道）
    const c3 = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 0, 0, 180, 0, 3)
    expect(c3.comboOutRecoveryCount).toBe(6)
    expect(c3.lunDaoRecoveryCount).toBe(6)
    expect(c3.diDongRecoveryCount).toBe(0)
    expect(c3.tauntCancelCount).toBe(3)
    // 嘲讽超过连段总数 → 后摇 0
    const c99 = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 0, 0, 180, 0, 99)
    expect(c99.comboOutRecoveryCount).toBe(0)
    expect(c99.lunDaoRecoveryCount).toBe(0)
    expect(c99.diDongRecoveryCount).toBe(0)
    // 地动山摇连段 2 组（怒相外 9 = 论道7 + 地动2）：嘲讽 2 次按占比取消 → 剩 7 = 论道 5 + 地动 2
    const cd = computeBanyueRageCycle(10, 6, 20, 0, 2, 0, 0, 0, 180, 0, 2)
    expect(cd.comboOutCount).toBe(9)
    expect(cd.comboOutRecoveryCount).toBe(7)
    expect(cd.lunDaoRecoveryCount).toBe(5)
    expect(cd.diDongRecoveryCount).toBe(2)
    expect(cd.lunDaoRecoveryCount + cd.diDongRecoveryCount).toBe(7)
  })

  it('轴模式（axisActive）：失衡外后摇 = 闪能连段为主（怒相基本在失衡内打完），轴内耗闪能越多失衡外连段越少', () => {
    // 非轴模式：怒相内连段视为失衡内全取消，只计怒相外自动连段（9 组 → 后摇 9）
    const c0 = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 0, 0, 180, 0, 0, false)
    expect(c0.axisInComboCount).toBe(0)
    expect(c0.outStunComboCount).toBe(9)
    expect(c0.comboOutRecoveryCount).toBe(9)
    // 轴模式：轴内普通强特耗 200 闪能 → 怒相外自动连段降到 6 组；怒相内 8 组（4 怒相×2）全被
    // 轴内捏块覆盖（banyue-combo×6 + banyue-combo-didong×2 = 8）→ 失衡外 = 6 + 未覆盖 0 = 6 组后摇
    const cA = computeBanyueRageCycle(10, 6, 20, 0, 0, 200, 6, 0, 180, 2, 0, true)
    expect(cA.rageCount).toBe(4)
    expect(cA.comboOutCount).toBe(6)
    expect(cA.axisInComboCount).toBe(8)
    expect(cA.outStunComboCount).toBe(6)
    expect(cA.comboOutRecoveryCount).toBe(6)
    // 轴内耗闪能更多（400）→ 失衡外闪能连段降到 3 组（怒相组数不参与失衡外池）
    const cHigh = computeBanyueRageCycle(10, 6, 20, 0, 0, 400, 6, 0, 180, 2, 0, true)
    expect(cHigh.comboOutCount).toBe(3)
    expect(cHigh.outStunComboCount).toBe(3)
    // 轴内未覆盖怒相组：只捏 6 组（4+2）→ 怒相内 8 组剩 2 组未覆盖（最多一组怒相）→ 失衡外 = 6 + 2 = 8
    const cUncov = computeBanyueRageCycle(10, 6, 20, 0, 0, 200, 4, 0, 180, 2, 0, true)
    expect(cUncov.axisInComboCount).toBe(6)
    expect(cUncov.outStunComboCount).toBe(8)
    expect(cUncov.comboOutRecoveryCount).toBe(8)
    // 失衡外 6 组后摇用嘲讽取消 4 次 → 剩 2
    const cT = computeBanyueRageCycle(10, 6, 20, 0, 0, 200, 6, 0, 180, 2, 4, true)
    expect(cT.outStunComboCount).toBe(6)
    expect(cT.comboOutRecoveryCount).toBe(2)
    expect(cT.tauntCancelCount).toBe(4)
  })

  it('怒相内地动山摇连段不耗闪能、不影响嗔火固定点', () => {
    const c0 = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 0, 0, 180)
    const c1 = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 0, 0, 180, 2)
    expect(c1.rageCount).toBe(c0.rageCount)
    expect(c1.flashIncome).toBe(c0.flashIncome)
    expect(c1.flashSpent).toBe(c0.flashSpent)
    expect(c1.furyTotal).toBeCloseTo(c0.furyTotal, 6)
  })
})

describe('computeBanyueRageCycle（轴内普通强特扣闪能 → 自动连段缩水，用户口径）', () => {
  it('轴内强特消耗 300 闪能：怒相 4 次，自动连段缩到 4 组', () => {
    const c = computeBanyueRageCycle(10, 6, 20, 0, 0, 300, 0, 0, 180)
    expect(c.axisExSpend).toBe(300)
    expect(c.comboOutCount).toBe(4)
    // 2026-10-19「余数花掉」：收入 580 − 轴内 300 − 4×60 = 40 ⇒ 余数单发论道 ×2
    // （40 只能换成 2 次论道；40 的狮子吼·怒必须紧跟论道、不能单放）
    expect(c.lunDaoSpareCount).toBe(2)
    // T168（2026-10-15）：闪能浪费改为**用户可调常数**（默认 50 点），不再按 `axisSpend / rage` 均摊
    // ⇒ 嗔火 = 115 + 184 + (300 + 4×60 + 2×20 − 50) × 0.5 = 564
    expect(c.furyTotal).toBeCloseTo(115 + 184 + (300 + 4 * 60 + 2 * 20 - 50) * 0.5, 1) // 564
    expect(c.rageCount).toBe(4)
    expect(c.flashSpent).toBe(300 + 4 * 60 + 2 * 20)
  })

  it('轴内强特耗尽闪能（500）：自动连段缩到 1 组', () => {
    const c = computeBanyueRageCycle(10, 6, 20, 0, 0, 500, 0, 0, 180)
    expect(c.comboOutCount).toBe(1)
    expect(c.rageCount).toBe(4)
    // 2026-10-19「余数花掉」：收入 580 − 轴内 500 − 1×60 = 20 ⇒ 余数单发论道 ×1
    expect(c.lunDaoSpareCount).toBe(1)
    expect(c.flashSpent).toBe(500 + 1 * 60 + 20)
  })

  it('轴内连段块（免费·山威）不耗闪能、不影响怒相外自动连段', () => {
    const c = computeBanyueRageCycle(10, 6, 20, 0, 0, 0, 2, 0, 180)
    expect(c.axisComboCount).toBe(2)
    expect(c.axisExSpend).toBe(0) // 连段块不计闪能
    expect(c.comboOutCount).toBe(9) // 怒相外自动连段不受轴内免费连段块影响
    // 2026-10-19「余数花掉」：收入 580 − 9×60 = 40 ⇒ 余数单发论道 ×2（与本档默认一致）
    expect(c.lunDaoSpareCount).toBe(2)
    // T168：闪能浪费 = 固定 50（用户可调），与轴内是否捏免费连段块无关
    expect(c.furyTotal).toBeCloseTo(115 + 184 + (9 * 60 + 2 * 20 - 50) * 0.5, 1) // 564
  })

  it('轴内普通强特耗闪能并回复嗔火，免费连段块不回复', () => {
    // T168：300 闪能普通强特 ⇒ 嗔火 = 115 + 184 + (300 + 4组连段×60 − 50)×0.5 = 544
    const c = computeBanyueRageCycle(10, 6, 20, 0, 0, 300, 0, 0, 180)
    expect(c.axisExSpend).toBe(300)
    // 2026-10-19「余数花掉」：收入 580 − 300 − 4×60 = 40 ⇒ 余数单发论道 ×2
    expect(c.flashSpent).toBe(300 + 4 * 60 + 2 * 20)
    expect(c.furyTotal).toBeCloseTo(115 + 184 + (300 + 4 * 60 + 2 * 20 - 50) * 0.5, 1)
    // 同 300 但加 2 个免费连段块：连段块不产嗔火、不耗闪能，怒相外自动连段仍 4 组
    const c2 = computeBanyueRageCycle(10, 6, 20, 0, 0, 300, 2, 0, 180)
    expect(c2.axisComboCount).toBe(2)
    expect(c2.comboOutCount).toBe(4)
    expect(c2.flashSpent).toBe(300 + 4 * 60 + 2 * 20)
    expect(c2.furyTotal).toBeCloseTo(115 + 184 + (300 + 4 * 60 + 2 * 20 - 50) * 0.5, 1)
  })

  /**
   * **T168：闪能浪费是「用户可调常数」，不是怒相次数的函数**（用户口径 2026-10-15）。
   *
   * 负控：把 `wastedFlash` 参数改回 `axisSpend / rage` 均摊 ⇒ 本用例红
   * （怒相 4 与 3 两种情形会得到**不同**的扣除量，而下面的等式要求两者扣除量相同）。
   */
  it('闪能浪费是常数项：同一 wastedFlash 下扣除量与怒相次数无关', () => {
    // 同参、只改 autoTrim 让怒相数不同：两者扣除量必须相同（都扣 50）
    const base = [10, 6, 20, 0, 0, 300, 0, 0, 180] as const
    const c0 = computeBanyueRageCycle(...base)                                   // 怒相 4
    const cTrim = computeBanyueRageCycle(...base, 0, 0, true, 0, 3)              // 削 3 组
    const furyBaseOf = (c: { flashSpent: number; furyTotal: number }) => c.flashSpent * 0.5 + 299 - c.furyTotal
    // 反空洞：两种情形的 flashSpent 确实不同（否则下面的等式是同义反复）
    expect(c0.flashSpent).not.toBe(cTrim.flashSpent)
    expect(furyBaseOf(c0), '怒相 4 时扣除 25 点嗔火（= 50 闪能×0.5）').toBeCloseTo(25, 6)
    expect(furyBaseOf(cTrim), '削连段后扣除量**不变**（常数项，不随怒相数变化）').toBeCloseTo(25, 6)
    // 用户填 0 = 不计此惩罚（更容易打出高嗔火）
    const cZero = computeBanyueRageCycle(...base, 0, 0, true, 0, 0, 0)
    expect(furyBaseOf(cZero), '填 0 时惩罚项本身为 0，不假设它与默认档怒相数相同').toBeCloseTo(0, 6)
    // 无惩罚时更高的 5 怒相也自洽：620 闪能 ⇒ 299+620×0.5=609 嗔火。
    expect(cZero.rageCount).toBe(5)
    expect(cZero.furyTotal).toBe(609)
  })
})

describe('computeBanyueInteractionTopUp（轴模式自动补齐，保底语义）', () => {
  const axis8 = { 'banyue-combo': 8 } // 4 窗口 × 2 组连段块 = 4 次怒相

  it('资源充足（默认交互次数）：不补齐', () => {
    const t = computeBanyueInteractionTopUp({
      battleTime: 180, dodgeCount: 10, parryCount: 6, blockCount: 20, dualCounterCount: 5, cinemaLevel: 0,
      axisEx: axis8, ultimateCountNeeded: 4, ultimateCost: 3000, decibelHave: 20000,
    })
    expect(t).toMatchObject({ parry: 0, dual: 0, illegal: false })
  })

  it('嗔火不足 → 抬双反；喧响不足 → 抬弹刀（分别按缺口 ÷ 10 / ÷ 反推单价 向上取整）', () => {
    const t = computeBanyueInteractionTopUp({
      battleTime: 180, dodgeCount: 0, parryCount: 0, blockCount: 0, dualCounterCount: 0, cinemaLevel: 0,
      axisEx: axis8, ultimateCountNeeded: 4, ultimateCost: 3000, decibelHave: 8000,
    })
    // 零交互最大自洽解为 3 次怒相 → 距轴内需求 4 次只差 120 嗔火 → 双反 ceil(120/10) = 12
    expect(t.dual).toBe(12)
    // 4 终结技 × 3000 = 12000 − 8000 = 4000 → 弹刀 ceil(4000 / 301.35) = 14
    // （T129：分母由 215 改为「一次弹刀完整链」实测收益 301.35，见 PARRY_TOPUP_DECIBEL_UNIT；
    //   旧口径 ceil(4000/215) = 19 系统性高估 5 刀）
    expect(t.parry).toBe(14)
  })

  it('轴内连段块不是 2 的倍数：怒相次数向上取整；无终结技需求 → 不补弹刀', () => {
    const t = computeBanyueInteractionTopUp({
      battleTime: 180, dodgeCount: 0, parryCount: 0, blockCount: 0, dualCounterCount: 0, cinemaLevel: 0,
      axisEx: { 'banyue-combo': 6 }, ultimateCountNeeded: 0, ultimateCost: 3000, decibelHave: 0,
    })
    // 6 组块 = 3 次怒相；零交互最大自洽解已经为 3，无需再补双反
    expect(t.dual).toBe(0)
    expect(t.parry).toBe(0)
  })

  /**
   * ## T172：缺口必须对「已装补齐」不动（反 2-环）
   *
   * 用户 2026-10-19 报「取消后摇纯送前台时间、伤害反而掉」⇒ 根因不在后摇，而在这里：
   * `decibelHave` 是**含已装那 N 刀自己喧响**的读数，旧式把它当"已有收入"直接减
   * ⇒ **装得越多、算出的总需求越小** ⇒ 反推落进 2-环（taunt=1 实测 已装1→算出4 / 已装4→算出1），
   * 而外层环内选点取"最后一轮" ⇒ 选中谁取决于环相位 ⇒ taunt 一改就换成员 ⇒ 伤害乱跳。
   *
   * 判据 = **不动点性质**：把任意 `appliedParryCount` 喂进去，函数给出的总刀数 N 必须满足
   * 「N 刀装进去后正好够」即 `D(N) >= 需求` 且 `D(N−1) < 需求`（D = 已读喧响 + N×单刀收益）。
   * 下面的桩用一个**线性** D 直接表达该恒等式，从而把「反推与已装无关」钉成纯函数不变量。
   */
  it('T172：反推总刀数与「已装补齐」无关（不动点唯一，不会 装N→算0→再装N）', () => {
    const unit = PARRY_TOPUP_DECIBEL_UNIT
    const need = 15000
    /** 桩：装 N 刀时引擎读数 = 基础 10000 + N×单刀收益（即「已装自己产喧响」） */
    const decibelAt = (n: number) => 10000 + n * unit
    const base = {
      battleTime: 180, dodgeCount: 0, parryCount: 0, blockCount: 0, dualCounterCount: 0, cinemaLevel: 0,
      axisEx: {}, ultimateCountNeeded: 5, ultimateCost: 3000,
    }
    // 从「假装没装」起步，逐轮按上一轮结果重算（模拟外层不动点迭代）
    let applied = 0
    const trace: number[] = []
    for (let i = 0; i < 6; i++) {
      applied = computeBanyueInteractionTopUp({
        ...base, decibelHave: decibelAt(applied), appliedParryCount: applied,
      }).parry
      trace.push(applied)
    }
    // 不动点：连续两轮不再变化（旧实现在这里会 4↔1 / 5↔2 地摆）
    expect(trace[trace.length - 1], `迭代轨迹 ${trace.join('→')} 必须收敛`).toBe(trace[trace.length - 2])
    // 且收敛值就是「真正够用」的最小刀数
    const need16 = need - 10000
    expect(trace[trace.length - 1]).toBe(Math.ceil(need16 / unit))
    // 反空洞：不是恒 0
    expect(trace[trace.length - 1]).toBeGreaterThan(0)
  })

  /**
   * **最关键的不变量**（配合上一条）：读数 `decibelHave` **已经含**已装那 N 刀自己的喧响，
   * 所以「自洽总刀数」应当**与已装无关**——它只由「(读数 − 已装×单价) 还差多少」决定。
   *
   * 代数：设读数 `D = base + applied×U`（每刀自己产 U），目标是 `D >= need`：
   * `parry = ceil((need + applied×U − D)/U) = ceil((need − base)/U)` ⇒ **与 applied 无关**。
   * 这正是"不动点唯一"的来源（旧实现少了 `+applied×U`，于是 parry 随 applied 变小 ⇒ 2-环）。
   *
   * ⚠ 试过并否决的另一种写法：把已装从读数里**减掉**（`D − applied×U`）——那等于每轮都当"还没装"，
   * 实测无界累加 5→11→16→…→69 刀（`.zc/perf/tauntAfterFix.perf.ts`）。
   */
  it('T172：自洽总刀数与已装无关（读数已含已装 ⇒ 不变量不随 applied 漂移）', () => {
    const U = PARRY_TOPUP_DECIBEL_UNIT
    const base = 10000
    const at = (applied: number) => computeBanyueInteractionTopUp({
      battleTime: 180, dodgeCount: 0, parryCount: 0, blockCount: 0, dualCounterCount: 0, cinemaLevel: 0,
      axisEx: {}, ultimateCountNeeded: 5, ultimateCost: 3000,
      decibelHave: base + applied * U, appliedParryCount: applied,
    }).parry
    const truth = Math.ceil((15000 - base) / U)
    /**
     * ⚠ **2026-10-19 起「与已装无关」只在 `applied <= truth` 一侧成立**（规则 10 四步归因）。
     *
     * ① 量 delta：`applied = truth + 5` 时代码返回 `applied`（= 22）而不是 `truth`（= 17）。
     * ② 根因：同批加入的「**补到够就停**」夹子 `parry = max(applied, 旧式)`（见
     *    `computeBanyueInteractionTopUp` 内该注释）——`applied > truth` 表示计划里**装多了**，
     *    此时 301.35 反推会给一个更小的数、下一轮再算回来 ⇒ 三相环（实测 `banyue-trigger-lucia`
     *    `dec 14804 -> 15156 -> 15411 -> 14804`）。夹子让「够了就不再往回砍」，与
     *    与 convergence 侧（历史上那条已删除的「保底 4 喧响」弹刀线程，2026-10-23 移除）同一处置。
     * ③ 确认有意：不变量原句写的是「**自洽总刀数**与已装无关」，而夹子只在**已装超过真需求**
     *    的档位上生效——那正是「不补才对」的档位，函数返回「不再新增」是正确语义。
     * ④ 本条按新口径改为**单侧**不等式，并保留 `applied <= truth` 一侧逐位相等。
     */
    for (const applied of [0, 3, 6, truth, truth + 5]) {
      expect(at(applied), `已装 ${applied} 刀时应仍判定总需 ${truth} 刀`).toBe(truth)
    }
    // ⚠ `truth + 5` 档**必须仍然削回 truth**：这正是「无条件单调夹住上一轮」那条否决记录的
    // 判据载体——夹子若生效，本档会返回 22（首轮超补被永久锁死，`timeFillRatchet` 实测
    // 留白 0 → 4.4s）。本批最终**没有**加任何夹子（见 `banyue.ts` 的 ⛔ 否决记录），
    // 真正落地的反环手段是「实测饱和 ⇒ 不再往回砍」那一支（要求斜率 <= 0），本档斜率正常
    // ⇒ 走常数单价常数削回。
    // 缺省（不传）= 按「计划里没有补齐」算（旧行为兼容）
    expect(at(0)).toBe(computeBanyueInteractionTopUp({
      battleTime: 180, dodgeCount: 0, parryCount: 0, blockCount: 0, dualCounterCount: 0, cinemaLevel: 0,
      axisEx: {}, ultimateCountNeeded: 5, ultimateCost: 3000, decibelHave: base,
    }).parry)
  })
})
