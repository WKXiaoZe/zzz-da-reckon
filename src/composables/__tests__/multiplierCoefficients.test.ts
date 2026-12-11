/**
 * 倍率表系数演算记录 —— 引擎口径测试。
 *
 * 数据基线：@/data/standardMultiplierTable 的标准职业稀有度倍率表（1级A级社区标准表 +
 * 等级×2/×1.5 + 限定S×1.1 / 常驻S×1.05 / 命破伤害×0.8 / 锋御伤害×0.96）。
 * 本文件用 catalog.json 全量数据跑 deriveCoefficientReport，钉住已人工验证的角色纵向系数，
 * 防止标准表常数或聚合口径被无意改动：
 *   - 爱丽丝(1401) 失衡 90%（用户给出口径，实测中位 90.2%）
 *   - 伊德海莉(1051，「章鱼」) 喧响 ~49%（用户给出口径 50%）
 *   - 耀嘉音(1311)/琉音(1481) 回能 50%、叶瞬光(1431) 失衡 50% + 喧响 80%、蕾米埃尔(1581) 喧响 50%
 *   - 悠真(1201) 积蓄 70%、薇薇安(1331) 积蓄 80%、南宫羽(1511) 喧响 90%
 *   - 凯撒(1071)/月城柳(1221) 失衡 ~91%/~91%
 *   - 可琳(1061) A 级基线：五列全部 ≈100%；秽盾列全角色无角色系数
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Agent, AgentSkills } from '@/types/catalog'
import { LEVEL1_TO_LEVEL12 } from '@/core/skillLevel'
import {
  COEFFICIENT_ROW_IDS,
  EQUIVALENT_ENERGY,
  EX_ENERGY_CONVERSION,
  MOVE_TYPE_TIME_SCALE,
  RESOURCE_ROW_IDS,
  STANDARD_MULTIPLIER_TABLE,
  STANDARD_ROW_IDS,
  STANDARD_S_AGENT_IDS,
  type CoefficientRowId,
  type MoveType,
} from '@/data/standardMultiplierTable'
import { BASIC_PRICED_MOVES, COUNTER_ASSIST_FOLLOW_UP_EQUIVALENT_ENERGY } from '@/data/standardMultiplierTable'
import { COUNTER_ASSIST_FOLLOW_UP_MOVE_IDS, COUNTER_ASSIST_MOVE_IDS, COUNTER_ASSIST_REGISTRY } from '@/data/counterAssists'
import {
  RECOVERY_CHANNEL_ROW_ID,
  buildDirectDamageTimeline,
  classifyMove,
  deriveCoefficientReport,
  isCleanVerticalType,
  parseEnergyCost,
  recoveryChannelOf,
  type AgentVerticalRow,
  type CoefficientReport,
  type MoveEval,
} from '@/composables/multiplierCoefficients'

const catalogData = JSON.parse(
  readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'),
) as { agents: Agent[]; agentSkills: AgentSkills[] }

const report: CoefficientReport = deriveCoefficientReport(catalogData.agents, catalogData.agentSkills)

function verticalOf(agentId: string): AgentVerticalRow {
  const row = report.vertical.find((v) => v.agentId === agentId)
  expect(row, `角色 ${agentId} 应有纵向系数行`).toBeDefined()
  return row!
}

function coefOf(agentId: string, rowId: string): number {
  const coef = verticalOf(agentId).coefficients[rowId as keyof AgentVerticalRow['coefficients']]
  expect(coef, `角色 ${agentId} 的 ${rowId} 列应有系数（有干净样本）`).toBeDefined()
  return coef!.value
}

function expectNear(actual: number, expected: number, tol: number, label: string): void {
  expect(actual, label).toBeGreaterThan(expected - tol)
  expect(actual, label).toBeLessThan(expected + tol)
}

/** 用户/社区已确认的角色纵向系数（口径钉子） */
const PINNED_COEFFICIENTS: Array<{ agentId: string; agentName: string; rowId: string; value: number; tol: number }> = [
  { agentId: '1401', agentName: '爱丽丝', rowId: 'daze', value: 0.9, tol: 0.02 },
  { agentId: '1401', agentName: '爱丽丝', rowId: 'decibel_recovery', value: 0.7, tol: 0.02 },
  { agentId: '1051', agentName: '伊德海莉(章鱼)', rowId: 'decibel_recovery', value: 0.49, tol: 0.02 },
  { agentId: '1311', agentName: '耀嘉音', rowId: 'energy_recovery', value: 0.5, tol: 0.02 },
  { agentId: '1481', agentName: '琉音', rowId: 'energy_recovery', value: 0.5, tol: 0.02 },
  { agentId: '1431', agentName: '叶瞬光', rowId: 'daze', value: 0.5, tol: 0.02 },
  { agentId: '1431', agentName: '叶瞬光', rowId: 'decibel_recovery', value: 0.8, tol: 0.02 },
  { agentId: '1581', agentName: '蕾米埃尔', rowId: 'decibel_recovery', value: 0.5, tol: 0.02 },
  { agentId: '1201', agentName: '悠真', rowId: 'anomaly_buildup', value: 0.7, tol: 0.02 },
  { agentId: '1331', agentName: '薇薇安', rowId: 'anomaly_buildup', value: 0.8, tol: 0.02 },
  { agentId: '1511', agentName: '南宫羽', rowId: 'decibel_recovery', value: 0.9, tol: 0.02 },
  { agentId: '1071', agentName: '凯撒', rowId: 'daze', value: 0.91, tol: 0.02 },
  { agentId: '1221', agentName: '月城柳', rowId: 'daze', value: 0.91, tol: 0.02 },
  { agentId: '1221', agentName: '月城柳', rowId: 'decibel_recovery', value: 0.9, tol: 0.02 },
]

describe('倍率表系数演算：角色纵向系数', () => {
  it.each(PINNED_COEFFICIENTS)(
    '$agentName($agentId) $rowId ≈ $value',
    ({ agentId, rowId, value, tol }) => {
      expectNear(coefOf(agentId, rowId), value, tol, `${agentId} ${rowId}`)
    },
  )

  it('琉音(1481) 失衡系数 > 1：击破双峰异向取强化群，不被站场普攻拖成削弱', () => {
    // 用户口径：平时主要打强特；强特 daze ratio 1.16~1.47，强化普攻约 1.19，普通普攻 0.72~0.82。
    const value = coefOf('1481', 'daze')
    expect(value).toBeGreaterThan(1)
    expectNear(value, 1.25, 0.1, '琉音强化群应在 1.15~1.35 量级')
  })

  // 2026-12-03：1571 补 FIXED_RECORD_UNITS 四条整链记录（真耗能 40/20）后，纵向 daze 从 1.4778029778
  // 落到 0.7419673736。旧的 1.4778 是 energyCost=null 导致 expected 偏小、ratio 虚大，不是真实失衡能力。
  it('击破仅双峰异向时切换强化群：整体削弱或两群同向仍走原口径', () => {
    expectNear(coefOf('1571', 'daze'), 0.741967, 0.001, '诺姆：耗能补齐后回到默认干净类型中位数（旧 1.4778 是缺耗能假象）')
    // 2026-12-04：1621023 无耗能强特改按普攻式后，强化群 daze 中位数 = 1.0113874826。
    expectNear(coefOf('1621', 'daze'), 1.0113874826, 0.001, '洛克茜：无耗能强特按普攻式后的强化群中位数')
    expectNear(coefOf('1361', 'daze'), 0.8613, 0.001, '扳机：普攻与强特一起削弱，不是双峰异向')
    expectNear(coefOf('1511', 'daze'), 1.0, 0.001, '南宫羽：站场普攻未削弱，不切换')
  })

  it('派派(1281) 引擎转按秒耗能：20/s × 0.467s = 9.34', () => {
    const move = report.moves.find((m) => m.moveId === '1281010')
    expect(move, '派派引擎转应在演算结果中').toBeDefined()
    expect(move!.energy).toEqual({ value: 20 * 0.467, kind: 'energy' })

    // 单段失衡期望（1 级）= 130×0.467 + 4.175×9.34 = 99.7045；Lv12 A 级再 ×1.5。
    const daze = move!.cells.find((c) => c.rowId === 'daze')
    expect(daze, '派派引擎转失衡格应存在').toBeDefined()
    expect(daze!.expected).toBeCloseTo(99.7045 * LEVEL1_TO_LEVEL12.daze, 6)
    // 派派是异常职业，exSpecial 不进纵向系数；必须钉单招 ratio，不能用 coefOf('1281', 'daze')。
    expectNear(daze!.ratio ?? NaN, 1.100585, 0.000001, '派派引擎转按秒算，落在 1.1 量级')
  })

  it('A 级基线角色可琳五列全部 ≈100%', () => {
    for (const rowId of ['daze', 'energy_recovery', 'decibel_recovery', 'anomaly_buildup', 'ether_purify']) {
      expectNear(coefOf('1061', rowId), 1.0, 0.02, `可琳 ${rowId}`)
    }
  })

  it('秽盾列全角色无角色系数（全部 ≈100%）', () => {
    for (const v of report.vertical) {
      const coef = v.coefficients.ether_purify
      if (!coef) continue
      expect(coef.value, `${v.agentName}(${v.agentId}) 秽盾`).toBeGreaterThan(0.97)
      expect(coef.value, `${v.agentName}(${v.agentId}) 秽盾`).toBeLessThan(1.03)
    }
  })

  it('支援突击锚点：全角色直伤系数中位数 ≈1（偏离者是「版本直伤系数」特例）', () => {
    const dd = report.vertical.map((v) => v.directDamage?.value).filter((x): x is number => x != null)
    expect(dd.length).toBeGreaterThan(50)
    const sorted = [...dd].sort((a, b) => a - b)
    const med = sorted[Math.floor(sorted.length / 2)]
    expect(med).toBeGreaterThan(0.95)
    expect(med).toBeLessThan(1.05)
  })

  it('般岳锚点修正后直伤 ≈1（冲霄已改判闪避反击，昂霄为锚点）；苍角分段合并后直伤 ≈1', () => {
    for (const [agentId, label] of [['1471', '般岳'], ['1131', '苍角']] as const) {
      const ddValue = verticalOf(agentId).directDamage?.value
      expect(ddValue, `${label}应有直伤系数`).toBeDefined()
      expectNear(ddValue!, 1.0, 0.015, `${label} 直伤锚点`)
    }
    // 分段合并标记：苍角「席卷打击」合并为一条
    const xijuan = report.moves.find((m) => m.agentId === '1131' && m.moveName === '支援突击：席卷打击')
    expect(xijuan, '席卷打击合并单元应存在').toBeDefined()
    expect(xijuan!.flags).toContain('支援突击分段已合并')
  })

  it('覆盖全部在册角色', () => {
    expect(report.vertical.length).toBeGreaterThanOrEqual(55)
    expect(report.vertical.length).toBeLessThanOrEqual(catalogData.agents.length)
  })

  /**
   * 反制支援专属追击段必须排除在直伤锚点之外（用户口径 2026-10-09）。
   *
   * 背景：克拉蕾的 assist 段有**两条**「支援突击」（EN 同为 `Assist Follow-Up`）——
   * 1611027 无垢熔锋（普通弹刀那条，引擎 `findAssistFollowUp` 取到的就是它）
   * 与 1611030 琢形（**反制支援 1611028 的专属追击**，登记在 `data/counterAssists.ts`）。
   * 两者一起取中位数会得到 206.8% 的假象；排除琢形后 = 122.7%。
   *
   * 本用例防两类回归：① 有人把 `COUNTER_ASSIST_FOLLOW_UP_MOVE_IDS` 过滤删掉（值回到 2.07）；
   * ② 有人「顺手」把过滤扩到所有 n≥2 的角色（1141/1411/1431 的两条支援突击都是**真·两条**，
   * 它们不该被排除 —— 见下方 n=2 的三条断言）。
   */
  it('★克拉蕾(1611) 直伤锚点只算无垢熔锋 127.8%（反制系分类上就不是支援突击）', () => {
    const dd = verticalOf('1611').directDamage
    expect(dd, '克拉蕾应有直伤系数').toBeDefined()
    // 反制本体/专属追击各自独立类型 ⇒ 锚点只剩无垢熔锋一条样本
    expect(dd!.samples, '样本数应为 1（只剩无垢熔锋）').toBe(1)
    // 1.278 = 1611027 比值 ÷ 锋御职业基础 0.96（与命破 ×0.8 同槽位，2026-12-11）
    expectNear(dd!.value, 1.278, 0.005, '克拉蕾 直伤锚点 = 1611027 比值')
    // 反锁：反制系两条都还在演算表里，只是不再是 assistFollowUp
    for (const [moveId, type] of [['1611028', 'counterAssist'], ['1611030', 'counterAssistFollowUp']] as const) {
      const m = report.moves.find((x) => x.moveId === moveId)
      expect(m, `${moveId} 应仍在演算表里`).toBeDefined()
      expect(m!.moveType, `${moveId} 应是反制系独立类型`).toBe(type)
    }
    // 反锁：只排反制系，不误伤同名真·双支援突击角色
    for (const agentId of ['1141', '1411', '1431'] as const) {
      const v = verticalOf(agentId).directDamage
      expect(v, `${agentId} 应有直伤系数`).toBeDefined()
      expect(v!.samples, `${agentId} 的两条支援突击都是真样本，不该被排除`).toBe(2)
    }
  })

  /**
   * 锋御职业基础 0.96 —— **与命破伤害 ×0.8 同一个槽位**（2026-12-11 用户口径「像命破那样默认其96%，
   * 然后直接显示伤害系数就行了，多开了两列的观感不好」）。
   *
   * 所以页面上只有一列「直伤系数」= 标定后的版本档位（挽昼 1.09 / 克拉蕾 1.27），不再单列
   * 职业基础/版本档位两列。反锁两件事：① 0.96 真的进了期望值分母（不是只在页面抹掉一列）；
   * ② 只乘伤害列（失衡/喧响/积蓄/秽盾/回能不受影响）。
   */
  it('★锋御职业基础 0.96 进期望值分母：直伤系数 = 版本档位，别的列不受影响', () => {
    const w = verticalOf('1601').directDamage
    const c = verticalOf('1611').directDamage
    // 0.96 进分母后：挽昼 1.045653→1.089222、克拉蕾 1.227038→1.278164。
    // 与「版本档位 1.09 / 1.27」只差 0.07% / 0.64%——差异是实测残差（0.96 是职业默认值，不是拟合出来的），
    // 所以展示的是**实测直伤系数**本身，不把 1.09/1.27 当精确值反推。
    expect(w?.value).toBeCloseTo(1.0892221570559857, 12)
    expect(c?.value).toBeCloseTo(1.2781642812181315, 12)
    expectNear(w!.value / 1.09, 1, 0.01, '挽昼 直伤系数贴近版本档位 1.09')
    expectNear(c!.value / 1.27, 1, 0.01, '克拉蕾 直伤系数贴近版本档位 1.27')

    // ② 只乘伤害：两人的失衡/喧响/积蓄/秽盾与改前逐位相同
    for (const [agentId, expected] of [
      ['1601', { daze: 1.0, decibel_recovery: 1.05, anomaly_buildup: 1.0, ether_purify: 1.0 }],
      ['1611', { daze: 1.0, decibel_recovery: 1.1, anomaly_buildup: 1.0, ether_purify: 1.0 }],
    ] as const) {
      for (const [rowId, value] of Object.entries(expected)) {
        expectNear(coefOf(agentId, rowId), value, 0.02, `${agentId} ${rowId} 不吃锋御伤害系数`)
      }
    }

    // ③ 不再有理论分解旁路字段：时间线点只带一个 value
    const points = buildDirectDamageTimeline(catalogData.agents, catalogData.agentSkills)
    for (const [agentId, dd] of [['1601', w?.value], ['1611', c?.value]] as const) {
      const point = points.find(p => p.agentId === agentId)
      expect(point?.value, agentId + ' timeline 直伤系数与纵向表同源').toBe(dd)
      expect(Object.keys(point ?? {})).not.toContain('versionModel')
    }
  })

  it('反制支援追击段集合只含登记表的 followUpMoveId（防误伤同名的真·双支援突击）', () => {
    const registered = COUNTER_ASSIST_REGISTRY.map((m) => m.followUpMoveId).sort()
    expect([...COUNTER_ASSIST_FOLLOW_UP_MOVE_IDS].sort()).toEqual(registered)
    // 集合里的每条都必须是 counterAssistFollowUp 分类（否则会混进支援突击锚点样本）
    for (const id of COUNTER_ASSIST_FOLLOW_UP_MOVE_IDS) {
      const m = report.moves.find((x) => x.moveId === id)
      expect(m, `${id} 应在演算表里`).toBeDefined()
      expect(m!.moveType, `${id} 应分类为反制支援专属支援突击`).toBe('counterAssistFollowUp')
    }
    // 本体侧同构：COUNTER_ASSIST_MOVE_IDS 的每条都得是 counterAssist
    for (const id of COUNTER_ASSIST_MOVE_IDS) {
      const m = report.moves.find((x) => x.moveId === id)
      expect(m, `${id} 应在演算表里`).toBeDefined()
      expect(m!.moveType, `${id} 应分类为反制支援`).toBe('counterAssist')
    }
  })
})

describe('反制支援 / 支援突击的「等效能量」口径（2026-10-24 用户裁决 · 2026-10-31 逐招式复核）', () => {
  /**
   * 口径：支援突击系标准式 = 「等效多少能量 × 强特耗能利用率系数」。
   * 支援突击 = 20（弹刀后奖励）、反制支援**本体** = 40（招族价，三家一致）、
   * 反制支援**专属追击** = 逐招式登记（克拉蕾 1611030 琢形 = 80；挽昼 1601205 灯塔 = 20 基线、零奖励）。
   *
   * ⚠ 这里**不抄常数**（const = 等效能量 × 系数 那种断言是同义反复：两边都改就绿，等于没测）。
   * 只钉三件会真出事的事：① 反解能被录入数据复现（口径与 catalog 的桥梁）；
   * ② 反制系不污染支援突击锚点与纵向聚合（分类错了会静默改一串角色的直伤系数）；
   * ③ **同一 MoveType 下价位不同**（2026-10-31 用户提问「灯塔说送了很多等效能量、各项数值却都低」：
   *    套用克拉蕾的 @80 会把她的失衡/喧响/积蓄 压到 0.51~0.59 的假象）。
   */
  it('★反解复现：三家反制支援的失衡/喧响/积蓄独立解出登记价（本体 40；追击 80 / 20）', () => {
    // 这是唯一能把「等效能量」和「catalog 录入值」连起来的东西：
    // 若哪天标准表常数被改动、或这三行被重录，等式立刻不成立 —— 那才是需要人看的地方。
    const LVL: Record<string, number> = { daze: LEVEL1_TO_LEVEL12.daze, decibel_recovery: 1, anomaly_buildup: 1 }
    const RAR: Record<string, number> = { daze: 1.1, decibel_recovery: 1, anomaly_buildup: 1 }
    const rows = [
      { agentId: '1611', moveId: '1611028', t: 3.717, expect: 40 }, // 克拉蕾 本体
      { agentId: '1611', moveId: '1611030', t: 1.117, expect: 80 }, // 克拉蕾 琢形
      { agentId: '1601', moveId: '1601204', t: 3, expect: 40 },     // 挽昼 希望堡垒
      // ⚠ 挽昼 1601205 灯塔**不在反解表里**（3.4.4+20539349）：它的四列整列下调（伤害 899.7→338.4、
      //   失衡 566.9→187、喧响 126.75→32.64、积蓄 367.22→113、秽盾 200→113 ⇒ t 2.0→1.13），
      //   反解出的等效能量 ≈ **−35**（低于标准式的 const 项）⇒ 数据已不再按「支援突击基线 @20」缩放，
      //   也不存在「更小的等效能量」这种表达（负奖励没有语义）。2026-11-17 用户裁决改按**普攻基础式**
      //   评估（standardMultiplierTable#BASIC_PRICED_MOVES），判据见下面「灯塔按普攻式定价」用例。
      { agentId: '1661', moveId: '1661017', t: 3.784, expect: 40 }, // 知更鸟 角力
    ]
    for (const r of rows) {
      const K = {
        daze: verticalOf(r.agentId).coefficients.daze?.value ?? 1,
        decibel_recovery: verticalOf(r.agentId).coefficients.decibel_recovery?.value ?? 1,
        anomaly_buildup: verticalOf(r.agentId).coefficients.anomaly_buildup?.value ?? 1,
      }
      const m = report.moves.find((x) => x.moveId === r.moveId)
      expect(m, `${r.moveId} 应在演算表里`).toBeDefined()
      for (const rowId of ['daze', 'decibel_recovery', 'anomaly_buildup'] as const) {
        const cell = m!.cells.find((c) => c.rowId === rowId)!
        const f = STANDARD_MULTIPLIER_TABLE.assistFollowUp[rowId]!
        const solved = ((cell.actual / (K[rowId] * LVL[rowId] * RAR[rowId])) - (f.const ?? 0) - (f.perT ?? 0) * r.t)
          / EX_ENERGY_CONVERSION[rowId] + EQUIVALENT_ENERGY.assistFollowUp!
        // 容差 0.6：失衡列因角色系数噪声（1.0022）浮 0.2~0.6；其余列 = 实录常数取整残差（≤0.05）
        expectNear(solved, r.expect, 0.6, `${r.moveId}/${rowId} 反解等效能量`)
      }
      // 登记值与反解同源：演算页展示与标准式必须用同一个数（两处各抄一份就失去意义）
      expect(m!.equivalentEnergy, `${r.moveId} 登记的等效能量`).toBe(r.expect)
    }
  })

  /**
   * **挽昼 1601205 灯塔 = 按普攻基础式定价**（用户 2026-11-17 裁决，逐字：
   * 「他的反制支援·专属支援突击的倍率系数都很低，他是否不该使用 20 能量等效的支突公式计算呢，
   *  而是用更弱的一些公式，比如更少等效能量或者平a基础值」）。
   *
   * 为什么不是「更少的等效能量」：反解 e ≈ −35（低于支援突击基线 e=0）——等效能量是「基线 + 奖励」的
   * 记账单位，负奖励没有语义 ⇒ 只能**换尺**。换到普攻式后四列同时归位，这才是「数据按这一档缩放」的证据。
   */
  it('★挽昼 1601205 灯塔：3.4.4 起按普攻基础式定价（四列归位，不再挂等效能量）', () => {
    const m = report.moves.find((x) => x.moveId === '1601205')!
    expect(m.moveType, '仍是反制专属追击（不进直伤锚点/纵向聚合）').toBe('counterAssistFollowUp')
    expect(m.equivalentEnergy, '不再登记等效能量（负奖励没有语义）').toBeNull()
    expect(m.rewardEnergy).toBeNull()
    // 3.4.4+20539349 实测（普攻式 130t / 100t / 27.5t / 100t，t=1.13，含等级/稀有度系数）：
    //   damage 338.4 / (323.18×0.96 锋御职业基础) = 1.091、daze 187 / 186.45 = 1.003、
    //   decibel 32.6425 / 31.075 = 1.050、anomaly 113 / 113 = 1.000（职业基础只乘伤害列）
    const expectedRatio: Record<string, number> = {
      damage: 1.091, daze: 1.003, decibel_recovery: 1.050, anomaly_buildup: 1.000,
    }
    for (const [rowId, expected] of Object.entries(expectedRatio)) {
      expectNear(m.cells.find((c) => c.rowId === rowId)!.ratio!, expected, 0.06, `灯塔 ${rowId} 对普攻式的比值`)
    }
    // 反锁：换尺只对登记过的招式生效——克拉蕾的琢形仍按 @80 计价，希望堡垒/角力仍按 @40
    const claret = report.moves.find((x) => x.moveId === '1611030')!
    expect(claret.equivalentEnergy).toBe(80)
    expect(report.moves.find((x) => x.moveId === '1601204')!.equivalentEnergy).toBe(40)
    expect(BASIC_PRICED_MOVES.has('1601205')).toBe(true)
  })

  it('反制支援追击段：有动作时间的必须定价（等效能量，或显式登记为普攻基础式）', () => {
    for (const id of COUNTER_ASSIST_FOLLOW_UP_MOVE_IDS) {
      const m = report.moves.find((x) => x.moveId === id)
      // 1661019：catalog 无 actionTime（t=0）、只有伤害/失衡两行 ⇒ 反解不了，也没有比值需要标准式
      if (!m || !m.cells.some((c) => c.ratio != null)) continue
      // 两条合法出口：按等效能量定价（@80 …），或显式换尺成普攻基础式（连基线都不到的档）
      expect(
        COUNTER_ASSIST_FOLLOW_UP_EQUIVALENT_ENERGY[id] !== undefined || BASIC_PRICED_MOVES.has(id),
        `${id} 必须登记定价口径（等效能量或 BASIC_PRICED_MOVES）`,
      ).toBe(true)
    }
  })

  it('★反制系不参与纵向聚合/偏差清单（否则用反解出的系数再算系数，污染一串角色）', () => {
    for (const moveId of ['1611028', '1611030']) {
      const m = report.moves.find((x) => x.moveId === moveId)!
      expect(isCleanVerticalType(m.moveType), `${moveId} 不该进纵向聚合`).toBe(false)
      expect(report.deviations.some((d) => d.moveId === moveId), `${moveId} 不该进偏差清单`).toBe(false)
    }
    // 支援突击基线本身仍在聚合里（它是锚点）
    expect(isCleanVerticalType('assistFollowUp')).toBe(true)
  })

  it('等效能量只能挂在支援突击系（别顺手把强特的真耗能也当奖励）', () => {
    for (const m of report.moves) {
      if (m.equivalentEnergy == null) continue
      expect(['assistFollowUp', 'counterAssist', 'counterAssistFollowUp']).toContain(m.moveType)
    }
  })
})

describe('角色专属资源行：残痕积累 / 锐能回复（锋御）与秒均口径（用户 2026-10-29）', () => {
  const moveOf = (moveId: string) => {
    const m = report.moves.find((x) => x.moveId === moveId)
    expect(m, `${moveId} 应在演算结果中`).toBeDefined()
    return m!
  }
  const cellOf = (moveId: string, rowId: CoefficientRowId) => {
    const cell = moveOf(moveId).cells.find((c) => c.rowId === rowId)
    expect(cell, `${moveId} 应有 ${rowId} 格`).toBeDefined()
    return cell!
  }
  /** 与比值列同源的有效时间（quickAssistLegacy 的录制 actionTime 是真实时间的一半） */
  const effT = (moveId: string) => {
    const m = moveOf(moveId)
    return (m.t ?? 0) * (MOVE_TYPE_TIME_SCALE[m.moveType as MoveType] ?? 1)
  }

  it('★克拉蕾(1611)：残痕/锐能随招式产出（此前整列缺失），秒均 = 表值 ÷ t', () => {
    const gash = cellOf('1611001', 'gash_buildup')
    expect(gash.actual).toBeCloseTo(31.51, 4)
    expect(gash.ratio, '无标准式 → 不进纵向聚合/偏差判定').toBeNull()
    expect(gash.expected, '无标准式 → 无期望值').toBeNull()
    expect(gash.perSecond).toBeCloseTo(31.51 / effT('1611001'), 6)
    expect(gash.perSecond).toBeCloseTo(100.03, 0.05) // 常态血锻四式 100/s（claret.ts 单一事实源）
    const sharp = cellOf('1611001', 'sharpness_gain')
    expect(sharp.actual).toBeCloseTo(0.946, 4)
    expect(sharp.perSecond).toBeCloseTo(3.0, 0.01) // 锐能 3.0/s 只长在血锻四式
    // 铭刻态（锻星/强特）残痕 120/s；这些行没有锐能回复列 ⇒ 不合成 0 值格（表里不留「0/s」噪音）
    expect(cellOf('1611010', 'gash_buildup').perSecond).toBeCloseTo(119.99, 0.05)
    expect(moveOf('1611005').cells.some((c) => c.rowId === 'sharpness_gain')).toBe(false)
  })

  it('★挽昼(1601)：强特/连携段残痕可见、普攻两列齐备', () => {
    // 3.4.3 把残痕列整体上调（1601106 200.03→212.53、1601010 197.31→209.64）⇒ 秒均 80.01→85.01
    expect(cellOf('1601106', 'gash_buildup').perSecond).toBeCloseTo(85.01, 0.05)
    expect(cellOf('1601010', 'gash_buildup').perSecond).toBeCloseTo(85.0, 0.05)
    expect(cellOf('1601001', 'sharpness_gain').perSecond).toBeCloseTo(2.0, 0.01)
  })

  it('★资源行一律 ratio=null（不进纵向聚合与偏差清单），且 t 有效时都带秒均', () => {
    let checked = 0
    for (const m of report.moves) {
      for (const c of m.cells) {
        if (!(RESOURCE_ROW_IDS as readonly string[]).includes(c.rowId)) continue
        checked++
        expect(c.expected, `${m.moveId}/${c.rowId} 不该有期望值`).toBeNull()
        expect(c.ratio, `${m.moveId}/${c.rowId} 不该有比值`).toBeNull()
        if (m.t != null && m.t > 0.01) expect(c.perSecond, `${m.moveId}/${c.rowId} 应带秒均`).not.toBeNull()
      }
    }
    expect(checked, '资源行样本数（专属资源 + 锋御残痕/锐能）').toBeGreaterThan(50)
    expect(report.deviations.some((d) => (RESOURCE_ROW_IDS as readonly string[]).includes(d.rowId))).toBe(false)
    for (const v of report.vertical) {
      for (const rowId of RESOURCE_ROW_IDS) {
        expect((v.coefficients as Record<string, unknown>)[rowId], `${v.agentId} 的 ${rowId} 不该有纵向系数`).toBeUndefined()
      }
    }
  })

  it('★锋御没有 energy_recovery 行 ⇒ 回能通道 = 锐能（比值表该列整列去掉，秒均表改名「回锐能」）', () => {
    for (const agentId of ['1601', '1611']) {
      const v = verticalOf(agentId)
      expect(v.coefficients.energy_recovery, `${agentId} 的「回能」列应无样本（锋御的能是锐能）`).toBeUndefined()
      expect(recoveryChannelOf(report.moves.filter((m) => m.agentId === agentId))).toBe('sharpness')
    }
    expect(moveOf('1611001').cells.some((c) => c.rowId === 'sharpness_gain')).toBe(true)
  })

  it('★回能三通道（回能/回闪能/回锐能）按行存在性判定——命破的闪能整列此前不可见（用户 2026-11-19）', () => {
    // 命破的「能」= 闪能：catalog 写 flash_energy_recovery，没有 energy_recovery 行 ⇒ 比值表的回能列整列恒空。
    // 用户 2026-11-19 口径：那一列去掉；闪能秒均进秒均表，表头改「回闪能」。
    const ruptureIds = ['1051', '1371', '1441', '1471', '1531']
    for (const agentId of ruptureIds) {
      const v = verticalOf(agentId)
      expect(v.coefficients.energy_recovery, `${agentId} 不该有普通回能样本（命破的能是闪能）`).toBeUndefined()
      expect(recoveryChannelOf(report.moves.filter((m) => m.agentId === agentId)), `${agentId} 通道`).toBe('flashEnergy')
    }
    // 闪能行必须进演算结果（否则秒均表那一列恒「—」）：般岳平A 4.00/s、支援突击 4.00/s
    expect(cellOf('1471001', 'flash_energy_recovery').perSecond).toBeCloseTo(4.0, 0.02)
    expect(cellOf('1471029', 'flash_energy_recovery').perSecond).toBeCloseTo(4.0, 0.02)
    expect(RECOVERY_CHANNEL_ROW_ID.flashEnergy).toBe('flash_energy_recovery')
    // 普通能量角色不受影响：通道仍是回能，行仍是 energy_recovery
    expect(recoveryChannelOf(report.moves.filter((m) => m.agentId === '1401'))).toBe('energy')
    expect(RECOVERY_CHANNEL_ROW_ID.energy).toBe('energy_recovery')
    expect(RECOVERY_CHANNEL_ROW_ID.sharpness).toBe('sharpness_gain')
  })

  it('★闪能回复列同理是资源行：ratio=null、不进纵向聚合（与锐能/残痕同一契约）', () => {
    // 闪能是「这一招发多少资源」的量，不是普通回能比值 ⇒ 没有标准式，也不许冒充能量系数
    const flashCells = report.moves
      .flatMap((m) => m.cells.filter((c) => c.rowId === 'flash_energy_recovery').map((c) => ({ move: m, cell: c })))
    expect(flashCells.length, '全库应有闪能回复格（5 名命破）').toBeGreaterThan(50)
    for (const { move, cell } of flashCells) {
      expect(cell.expected, `${move.moveId} 闪能不该有期望值`).toBeNull()
      expect(cell.ratio, `${move.moveId} 闪能不该有比值`).toBeNull()
    }
    expect(report.deviations.some((d) => (d.rowId as string) === 'flash_energy_recovery')).toBe(false)
    // 只有命破有这条通道（数据驱动：其余角色不凭空长出闪能行）
    const owners = new Set(flashCells.map(({ move }) => move.agentId))
    expect([...owners].sort()).toEqual(['1051', '1371', '1441', '1471', '1531'])
  })

  it('非锋御角色不凭空长出残痕/锐能列（数据驱动，不按职业硬编码）', () => {
    const kelin = report.moves.filter((m) => m.agentId === '1061')
    expect(kelin.length, '可琳应有演算行').toBeGreaterThan(0)
    for (const m of kelin) {
      expect(m.cells.some((c) => c.rowId === 'gash_buildup' || c.rowId === 'sharpness_gain')).toBe(false)
    }
  })
})

describe('秒均直伤倍率（失衡期内挑高 DPS 招式，用户 2026-11-01）', () => {
  const moveOf = (moveId: string) => {
    const m = report.moves.find((x) => x.moveId === moveId)
    expect(m, `${moveId} 应在演算结果中`).toBeDefined()
    return m!
  }
  const dmgCell = (moveId: string) => {
    const cell = moveOf(moveId).cells.find((c) => c.rowId === 'damage')
    expect(cell, `${moveId} 应有伤害格`).toBeDefined()
    return cell!
  }

  it('★秒均伤害 = 整招伤害倍率 ÷ 有效 t（含类型级时间缩放），不是 ÷ 原始 actionTime', () => {
    // 星见雅翻倍版快支（1091021）：actionTime 0.475s 只录了实际时间的一半，MOVE_TYPE_TIME_SCALE ×2
    // ⇒ 有效 t = 0.95s；伤害 209 / 0.95 = 220.0%/s。误用原始 actionTime 会得 440.0（差 2 倍）
    // ——这正是页面「秒均伤害」列的数据源，列头默认按它降序。
    const cell = dmgCell('1091021')
    expect(cell.actual).toBeCloseTo(209, 4)
    expect(moveOf('1091021').moveType).toBe('quickAssistLegacy')
    expect(cell.perSecond).toBeCloseTo(220.0, 1)
    expect(cell.perSecond).not.toBeCloseTo(440.0, 0)
  })

  it('标准行（含伤害列）在 t 有效时都带秒均，页面秒均列不靠资源行走私', () => {
    let checked = 0
    for (const m of report.moves) {
      const dmg = m.cells.find((c) => c.rowId === 'damage')
      if (!dmg) continue
      checked++
      if (m.t != null && m.t > 0.01) {
        expect(dmg.perSecond, `${m.moveId} 应有秒均伤害`).not.toBeNull()
        expect(dmg.perSecond!).toBeGreaterThan(0)
      }
    }
    expect(checked, '伤害格样本数').toBeGreaterThan(200)
  })
})

describe('倍率表系数演算：招式分类', () => {
  const mkMove = (overrides: Record<string, unknown>) => ({ rows: [], ...overrides }) as unknown as Parameters<typeof classifyMove>[0]

  it('连携/终结按类别与职业分流', () => {
    const chainMove = mkMove({ name: { zhCN: '连携技：春临 #1' }, timeType: 'normal' })
    expect(classifyMove(chainMove, 'chain', 'anomaly')).toBe('chain')

    const ultMove = mkMove({ name: { zhCN: '终结技：名残雪' }, timeType: 'ultimate' })
    expect(classifyMove(ultMove, 'chain', 'anomaly')).toBe('ultimateAnomaly')
    expect(classifyMove(ultMove, 'chain', 'stun')).toBe('ultimateStun')
    expect(classifyMove(ultMove, 'chain', 'attack')).toBe('ultimateAttack')
  })

  it('assist 类按名称前缀分流，招架 #1/#2/#3 对应轻/重/连续', () => {
    expect(classifyMove(mkMove({ name: { zhCN: '快速支援：云闪' } }), 'assist', 'attack')).toBe('quickAssist')
    expect(classifyMove(mkMove({ name: { zhCN: '支援突击：重睹天日' } }), 'assist', 'support')).toBe('assistFollowUp')
    expect(classifyMove(mkMove({ name: { zhCN: '招架支援：铁壁 #1' } }), 'assist', 'defense')).toBe('parryLight')
    expect(classifyMove(mkMove({ name: { zhCN: '招架支援：铁壁 #2' } }), 'assist', 'defense')).toBe('parryHeavy')
    expect(classifyMove(mkMove({ name: { zhCN: '招架支援：铁壁 #3' } }), 'assist', 'defense')).toBe('parryChain')
  })

  it('强化特殊技看 energyCost 或名称前缀；冲刺攻击在 dodge/basic 类都能识别', () => {
    expect(classifyMove(mkMove({ id: 'x1', name: { zhCN: '强化特殊技：飞雪 #1' }, energyCost: { 'Energy Cost': '40' } }), 'special', 'anomaly')).toBe('exSpecial')
    expect(classifyMove(mkMove({ id: 'x2', name: { zhCN: '强化特殊技：归烬·天坠' } }), 'special', 'rupture')).toBe('exSpecial')
    expect(classifyMove(mkMove({ id: 'x3', name: { zhCN: '特殊技：飞雪' } }), 'special', 'anomaly')).toBe('special')
    expect(classifyMove(mkMove({ id: 'x4', name: { zhCN: '冲刺攻击：冬蜂' } }), 'dodge', 'attack')).toBe('dashAttack')
    expect(classifyMove(mkMove({ id: 'x5', name: { zhCN: '普通攻击：扫除开始 #3' }, skillTags: ['dashAttack'] }), 'basic', 'attack')).toBe('dashAttack')
  })

  it('专属资源只属于资源行：标准表不生成该列，evaluateUnit 不重复生成单元格', () => {
    const yisha4 = report.moves.find((m) => m.moveId === '1251004')
    expect(yisha4, '青衣一煞#4 应在演算结果中').toBeDefined()
    const rowIds = yisha4!.cells.map((cell) => cell.rowId)
    expect(rowIds.filter((rowId) => rowId === 'attack_data_0'), '同一招只应有一个专属资源格').toHaveLength(1)
    expect(new Set(rowIds).size, '同一招的 cells 不应有重复 rowId').toBe(rowIds.length)
    expect(STANDARD_ROW_IDS, '无标准式的专属资源不属于标准表列').toEqual([
      'damage',
      'daze',
      'energy_recovery',
      'decibel_recovery',
      'anomaly_buildup',
      'ether_purify',
    ])
    expect(new Set(COEFFICIENT_ROW_IDS).size, '标准行与资源行的全集不应重复').toBe(COEFFICIENT_ROW_IDS.length)
  })

  it('专属资源列（attack_data_0）：无标准式也展示实际值——青衣一煞#4 平A电压可见（用户报告的显示缺口）', () => {
    const yisha4 = report.moves.find((m) => m.moveId === '1251004')
    expect(yisha4, '青衣一煞#4 应在演算结果中').toBeDefined()
    const cell = yisha4!.cells.find((c) => c.rowId === 'attack_data_0')
    expect(cell, '平A电压格应存在（曾整列不显示）').toBeDefined()
    expect(cell!.actual).toBeCloseTo(3.3334, 4)
    expect(cell!.ratio, '无标准式 → 无比值，不进纵向聚合/偏差判定').toBeNull()
    // 终结技电压 80 同样可见
    const ult = report.moves.find((m) => m.moveId === '1251015')
    expect(ult!.cells.find((c) => c.rowId === 'attack_data_0')?.actual).toBeCloseTo(80, 1)
    // 秒均（用户 2026-10-29 口径「专属资源该用秒均数据而不是总数据」）：整招合计 ÷ t。
    // 星徽·比利是最好的例子：动力压制 0.2s / 4 点（20/s）vs 抓地轮毂 2.1s / 8.4 点（4/s）——
    // 整招合计只差 2 倍，秒均差 5 倍，前者才是「这一招发资源快不快」的可比量。
    const powerPress = report.moves.find((m) => m.moveId === '1531006')!
    const pressCell = powerPress.cells.find((c) => c.rowId === 'attack_data_0')!
    expect(pressCell.actual).toBeCloseTo(4, 4)
    expect(pressCell.perSecond).toBeCloseTo(20, 0.01)
    const grab = report.moves.find((m) => m.moveId === '1531009')!.cells.find((c) => c.rowId === 'attack_data_0')!
    expect(grab.actual).toBeCloseTo(8.4014, 3)
    expect(grab.perSecond).toBeCloseTo(4.0, 0.01)
  })

  it('定点分类覆盖：般岳「支援突击：冲霄」实为闪避反击公式（金身格挡后招式）', () => {
    expect(classifyMove(mkMove({ id: '1471029', name: { zhCN: '支援突击：冲霄' } }), 'assist', 'rupture')).toBe('dodgeCounter')
    // 锚点由「支援突击：昂霄」承担：与支援突击公式五列比值 ≈1.000
    const axiao = report.moves.find((m) => m.moveId === '1471026')
    expect(axiao, '昂霄应在演算结果中').toBeDefined()
    for (const rowId of ['damage', 'daze', 'decibel_recovery', 'anomaly_buildup']) {
      const cell = axiao!.cells.find((c) => c.rowId === rowId)
      expect(cell, `昂霄 ${rowId} 格应存在`).toBeDefined()
      expectNear(cell!.ratio ?? NaN, 1.0, 0.01, `昂霄 ${rowId}`)
    }
    // 冲霄有效时间 = 1.167s：**catalog 源头已修正**（2026-10-18：秽盾 266.7 = 积蓄 116.69 + 闪反加成 150
    // ⇒ (秽盾−加成)/100 = 1.167，规则单源 `scripts/lib/type-bonus-time.mjs`）。
    // 修前靠 `MOVE_TIME_ADJUSTMENTS['1471029'] = -1.5` 只在**本页**补时间、资源引擎没接（2.667s），
    // 同一招两个页面两个时间；现两边读同一个 catalog actionTime，本表已清空。
    const cxiao = report.moves.find((m) => m.moveId === '1471029')
    expect(cxiao, '冲霄应在演算结果中').toBeDefined()
    expectNear(cxiao!.t ?? 0, 1.167, 0.001, '冲霄有效时间')
    for (const [rowId, expected] of [['ether_purify', 1.0], ['anomaly_buildup', 1.0], ['decibel_recovery', 1.0], ['damage', 0.94], ['daze', 0.93]] as const) {
      const cell = cxiao!.cells.find((c) => c.rowId === rowId)
      expect(cell, `冲霄 ${rowId} 格应存在`).toBeDefined()
      expectNear(cell!.ratio ?? NaN, expected, 0.01, `冲霄 ${rowId}`)
    }
  })

  it('真斗「孤影·断獠」改判闪避反击：纯 t 列（喧响/积蓄）精确命中，无支援突击锚点', () => {
    // 用户口径：弹刀后连续攻击，结构同闪反（只有 t 项）。喧响 27.5t / 积蓄 100t 两列 ≈1.000；
    // 伤害/失衡/秽盾为各段自有数值。改判后真斗不再有支援突击 → 直伤系数记 null。
    for (const moveId of ['1441024', '1441025']) {
      const move = report.moves.find((m) => m.moveId === moveId)
      expect(move, `断獠段 ${moveId} 应在演算结果中`).toBeDefined()
      expect(move!.moveType).toBe('dodgeCounter')
      for (const rowId of ['decibel_recovery', 'anomaly_buildup']) {
        const cell = move!.cells.find((c) => c.rowId === rowId)
        expect(cell, `断獠 ${moveId} ${rowId} 格应存在`).toBeDefined()
        expectNear(cell!.ratio ?? NaN, 1.0, 0.01, `断獠 ${moveId} ${rowId}`)
      }
    }
    expect(verticalOf('1441').directDamage, '真斗已无支援突击，直伤应为 —').toBeNull()
  })

  it('快速支援两版口径：翻倍版（星见雅）与标准版（照）各自 ≈1', () => {
    // 分版判据 = 喧响速率 ≥40/s；伤害两版同为 200t，分版列 = 失衡/喧响/回能/积蓄
    const yagyu = report.moves.find((m) => m.agentId === '1091' && m.moveType === 'quickAssistLegacy')
    expect(yagyu, '星见雅快支应判为翻倍版').toBeDefined()
    for (const rowId of ['damage', 'daze', 'decibel_recovery']) {
      const cell = yagyu!.cells.find((c) => c.rowId === rowId)
      expect(cell, `星见雅快支 ${rowId} 格应存在`).toBeDefined()
      expectNear(cell!.ratio ?? NaN, 1.0, 0.02, `星见雅快支(翻倍) ${rowId}`)
    }
    const sho = report.moves.find((m) => m.agentId === '1341' && m.moveType === 'quickAssist')
    expect(sho, '照快支应判为标准版').toBeDefined()
    for (const rowId of ['damage', 'daze', 'decibel_recovery']) {
      const cell = sho!.cells.find((c) => c.rowId === rowId)
      expect(cell, `照快支 ${rowId} 格应存在`).toBeDefined()
      expectNear(cell!.ratio ?? NaN, 1.0, 0.02, `照快支(标准) ${rowId}`)
    }
  })

  it('倍率行融合：星见雅飞雪两击与连携三段合计后代入公式 ≈1', () => {
    // 融合后 Σ = nanoka 官方倍率（斩击 788.3%/483.4%、追击 967.2%/608.5%）；
    // 手算斩击：(5.55835×40+140×0.967)×2×1.1 = 786.97 → 788.3/786.97 ≈ 1.0017
    const zhanji = report.moves.find((m) => m.agentId === '1091' && m.moveName.includes('飞雪') && m.moveName.includes('融合'))
    expect(zhanji, '飞雪融合单元应存在').toBeDefined()
    expect(zhanji!.flags.join('')).toContain('倍率行融合')
    for (const [rowId, expected] of [['damage', 1.002], ['daze', 1.001], ['decibel_recovery', 1.0]] as const) {
      const cell = zhanji!.cells.find((c) => c.rowId === rowId)
      expect(cell, `飞雪融合 ${rowId} 格应存在`).toBeDefined()
      expectNear(cell!.ratio ?? NaN, expected, 0.01, `飞雪融合 ${rowId}`)
    }
    // 连携三段合一：(400+100×1.717)×2×1.1 = 1257.74 → 1258.3/1257.74 ≈ 1.0005；喧响精确
    const lianhun = report.moves.find((m) => m.agentId === '1091' && m.moveName.includes('春临') && m.moveName.includes('融合'))
    expect(lianhun, '春临融合单元应存在').toBeDefined()
    const dmgCell = lianhun!.cells.find((c) => c.rowId === 'damage')
    expect(dmgCell).toBeDefined()
    expectNear(dmgCell!.ratio ?? NaN, 1.0005, 0.01, '连携融合 damage')
    const dbCell = lianhun!.cells.find((c) => c.rowId === 'decibel_recovery')
    expect(dbCell).toBeDefined()
    expectNear(dbCell!.ratio ?? NaN, 1.0, 0.005, '连携融合 decibel')
  })

  it('珂蕾妲沸腾熔炉按基础/协同整链评估，不逐段重复计60耗能', () => {
    const rows = report.moves.filter((m) => m.agentId === '1101' && m.flags.some((f) => f.includes('定点整链记录')))
    expect(rows.map((m) => m.moveId)).toEqual(['1101_boiling_furnace', '1101_boiling_furnace_coop'])
    const base = rows.find((m) => m.moveId === '1101_boiling_furnace')!
    const coop = rows.find((m) => m.moveId === '1101_boiling_furnace_coop')!
    expect(base.t).toBeCloseTo(1.45 + 1.366, 6)
    expect(base.energy).toEqual({ value: 60, kind: 'energy' })
    // raw full/1101：#1=打击、#2=引爆，整招只标一次60能量；两段逐算恰好在低/高两端互相抵消。
    expect(base.cells.find((c) => c.rowId === 'damage')!.ratio).toBeCloseTo(1.0, 1)
    expect(base.cells.find((c) => c.rowId === 'daze')!.ratio).toBeCloseTo(1.0, 1)
    // #3 是本在队时替换#2的协同引爆，只提高伤害，不是第三次耗能动作。
    expect(coop.cells.find((c) => c.rowId === 'damage')!.actual).toBeCloseTo(305.2 + 1333.2, 6)
    expect(coop.cells.find((c) => c.rowId === 'damage')!.ratio!).toBeGreaterThan(base.cells.find((c) => c.rowId === 'damage')!.ratio!)
    expect(coop.cells.find((c) => c.rowId === 'daze')!.ratio).toBeCloseTo(1.0, 1)
    for (const id of ['1101104', '1101105', '1101106']) {
      expect(report.moves.find((m) => m.moveId === id), `${id} 应被整链记录替代`).toBeUndefined()
    }
  })

  it('仪玄墨痕化形按交互变体定点整链评估', () => {
    // 仪玄强特（用户口径）按交互变体定点整链记录：单E / 2连 / 3连 × 弹刀与否，替代原
    // 「#1+#2=斩击 / #3+#4=追击」融合（逐段/融合评估得 ~0.46~2.56 假象——追击头行无耗能标注、
    // 拆法与真实强特链不符）。每变体 = 完整一次链：t 与各列数值求和、耗能整链一次计
    // （单E/2连 = 40 闪能、3连 = 60 闪能；弹刀追加免费 #2 不加耗）。
    const yixuanVariants = report.moves.filter(
      (m) => m.agentId === '1371' && m.moveType === 'exSpecial' && m.flags.some((f) => f.includes('定点整链记录')),
    )
    expect(yixuanVariants.length, '应记录 6 个交互变体').toBe(6)
    // 成员行不再单独/融合评估
    for (const mid of ['1371009', '1371024', '1371023', '1371025']) {
      expect(report.moves.find((m) => m.agentId === '1371' && m.moveId === mid), `${mid} 应被定点整链记录替代`).toBeUndefined()
    }
    // 凝云术/墨烬影消仍是独立行（不在变体范围内）
    for (const mid of ['1371022', '1371026']) {
      expect(report.moves.find((m) => m.agentId === '1371' && m.moveId === mid), `${mid} 应保持逐行评估`).toBeDefined()
    }
    // 变体结构：t（弹刀 +0.2s #2）/ 耗能（整链一次计）
    const variant = (name: string) => {
      const v = yixuanVariants.find((m) => m.moveName === name)
      expect(v, `变体 ${name} 应存在`).toBeDefined()
      return v!
    }
    expectNear(variant('强化特殊技：墨痕化形（单E）').t ?? 0, 1.083, 0.001, '单E t')
    expectNear(variant('强化特殊技：墨痕化形（单E·弹刀）').t ?? 0, 1.283, 0.001, '单E·弹刀 t')
    expectNear(variant('强化特殊技：墨痕化形（2连）').t ?? 0, 2.65, 0.001, '2连 t')
    expectNear(variant('强化特殊技：墨痕化形（2连·弹刀）').t ?? 0, 2.85, 0.001, '2连·弹刀 t')
    expectNear(variant('强化特殊技：墨痕化形（3连）').t ?? 0, 3.616, 0.001, '3连 t')
    expectNear(variant('强化特殊技：墨痕化形（3连·弹刀）').t ?? 0, 3.816, 0.001, '3连·弹刀 t')
    for (const v of yixuanVariants) {
      expect(v.energy?.kind, `${v.moveName} 耗能为闪能`).toBe('flashEnergy')
      expect(v.energy?.value, `${v.moveName} 整链耗能一次计`).toBe(v.moveName.includes('3连') ? 60 : 40)
    }
    // 比值钉子（命破限定S：伤害×2×1.1×0.8、失衡×1.5×1.1、喧响/积蓄纯 t+e、秽盾纯 t）：
    const ratioOf = (v: MoveEval, rowId: string) => {
      const cell = v.cells.find((c) => c.rowId === rowId)
      expect(cell, `${v.moveName} ${rowId} 格应存在`).toBeDefined()
      return cell!.ratio ?? NaN
    }
    // 秽盾 = 100t 纯时间列：全部变体 ≈1.000（整链 t 求和精确）
    for (const v of yixuanVariants) expectNear(ratioOf(v, 'ether_purify'), 1.0, 0.005, `${v.moveName} 秽盾`)
    // 单E：伤害 600.6 / (140×1.083 + 5.55835×40×1.2)×1.76 ≈ 0.816（仪玄单段伤害低于标准）
    expectNear(ratioOf(variant('强化特殊技：墨痕化形（单E）'), 'damage'), 0.816, 0.01, '单E 伤害')
    // 3连·弹刀：喧响/积蓄 ≈0.99（接近标准整链调优）、失衡 ~0.947
    expectNear(ratioOf(variant('强化特殊技：墨痕化形（3连·弹刀）'), 'decibel_recovery'), 0.991, 0.01, '3连·弹刀 喧响')
    expectNear(ratioOf(variant('强化特殊技：墨痕化形（3连·弹刀）'), 'anomaly_buildup'), 0.992, 0.01, '3连·弹刀 积蓄')
    expectNear(ratioOf(variant('强化特殊技：墨痕化形（3连·弹刀）'), 'daze'), 0.947, 0.01, '3连·弹刀 失衡')
  })

  it('爱丽丝「星芒圆舞曲」三段回能：双源确认官方为 0，按缺口展示且不参与聚合', () => {
    // nanoka 无普攻能量项；gachabase energy_gain_base=0（scripts/fetch-gachabase-agent.mjs
    // 抓取 data/raw/gachabase/1401.json，其余字段与 catalog 全部互验）——两源一致，官方即 0。
    // 曾按「应為50%」补录过 3.6t×0.5，因与双源矛盾已撤销。
    for (const moveId of ['1401010', '1401011', '1401012']) {
      const move = report.moves.find((m) => m.moveId === moveId)
      expect(move, `${moveId} 应在演算结果中`).toBeDefined()
      expect(move!.flags.join('')).toContain('回能录入为0')
      const cell = move!.cells.find((c) => c.rowId === 'energy_recovery')
      expect(cell, `${moveId} 回能格应合成展示`).toBeDefined()
      expect(cell!.ratio).toBe(0)
      expect(cell!.dataGap).toBe(true)
    }
    // 数据缺口不污染角色系数：爱丽丝回能纵向仍 ≈1
    const enCoef = verticalOf('1401').coefficients.energy_recovery
    if (enCoef) expectNear(enCoef.value, 1.0, 0.02, '爱丽丝回能纵向系数')
  })

  it('普攻回能显式录 0 的数据缺口：合成 0 比值单元格并打标，不参与纵向聚合', () => {
    const gap = report.moves.find((m) => m.agentId === '1411' && m.moveName.includes('狸之帐'))
    expect(gap, '柚叶「狸之帐」应在演算结果中').toBeDefined()
    expect(gap!.flags.join('')).toContain('回能录入为0')
    const cell = gap!.cells.find((c) => c.rowId === 'energy_recovery')
    expect(cell, '回能格应合成展示').toBeDefined()
    expect(cell!.ratio).toBe(0)
    expect(cell!.dataGap).toBe(true)
    // 数据缺口不污染角色系数：柚叶回能纵向仍 ≈1
    const enCoef = verticalOf('1411').coefficients.energy_recovery
    if (enCoef) expectNear(enCoef.value, 1.0, 0.02, '柚叶回能纵向系数')
  })

  it('招架常数数据校准后两段比值中位数 ≈1（主簇中位 95.511/95.178）', () => {
    const medOf = (moveType: string, rowId: string, minSamples: number) => {
      const ratios = report.moves
        .filter((m) => m.moveType === moveType)
        .flatMap((m): number[] => m.cells.filter((c) => c.rowId === rowId && c.ratio != null).map((c) => c.ratio as number))
        .sort((a, b) => a - b)
      expect(ratios.length, `${moveType} ${rowId} 应有样本`).toBeGreaterThan(minSamples)
      return ratios[Math.floor(ratios.length / 2)]
    }
    expectNear(medOf('parryLight', 'daze', 40), 1.0, 0.01, '轻招架失衡')
    expectNear(medOf('parryHeavy', 'daze', 40), 1.0, 0.01, '重招架失衡')
    expectNear(medOf('parryChain', 'daze', 20), 1.0, 0.01, '连续招架失衡')
  })

  it('parseEnergyCost 取首个非持续项数值并区分闪能', () => {
    expect(parseEnergyCost(mkMove({ energyCost: { 'Energy Cost': '60' } }))).toEqual({ value: 60, kind: 'energy' })
    expect(parseEnergyCost(mkMove({ energyCost: { 'Activation Energy Cost': '40', 'Charged Attack Energy Cost': '20 Energy/sec' } }))).toEqual({ value: 40, kind: 'energy' })
    expect(parseEnergyCost(mkMove({ energyCost: { 'Energy Cost': '20 Energy/s' } }))).toBeNull()
    expect(parseEnergyCost(mkMove({ energyCost: { 'Flash Energy Cost': '40' } }))).toEqual({ value: 40, kind: 'flashEnergy' })
  })
})

describe('倍率表系数演算：强化特殊技（逐段评估，不参与纵向聚合）', () => {
  function exMovesOf(agentId: string): MoveEval[] {
    return report.moves.filter((m) => m.agentId === agentId && m.moveType === 'exSpecial')
  }

  it('琉音三段等效能量双列反解与整链守恒', () => {
    type AuditRow = {
      agentId: string
      moveId: string
      moveType: string
      declared: number
      t: number
      q: number
      eDec: number
      eAnom: number
      eEff: number
      relativeDisagreement: number
      consistent: boolean
      deviates: boolean
    }
    type Family = {
      familyId: string
      memberIds: string[]
      deviatingMemberIds: string[]
      contiguous: boolean
      absoluteConservationError: number
    }

    // 输入只取当前 catalog 派生单元，不读取任何 .claude 报告/JSON 作为答案。
    const rows = report.moves.flatMap((m): AuditRow[] => {
      if (m.moveType !== 'exSpecial' || m.energy == null || m.t == null) return []
      const dec = m.cells.find((c) => c.rowId === 'decibel_recovery' && c.actual > 0 && c.expected != null && !c.dataGap)
      const anom = m.cells.find((c) => c.rowId === 'anomaly_buildup' && c.actual > 0 && c.expected != null && !c.dataGap)
      if (!dec || !anom) return []
      const t = m.t! * (MOVE_TYPE_TIME_SCALE[m.moveType] ?? 1)
      const q = m.energy.kind === 'flashEnergy' ? 1.2 : 1
      const eDec = (dec.actual - 41.25 * t) / (1.909 * q)
      const eAnom = (anom.actual - 135 * t) / (4.86 * q)
      const relativeDisagreement = Math.abs(eDec - eAnom) / ((Math.abs(eDec) + Math.abs(eAnom)) / 2)
      const eEff = (eDec + eAnom) / 2
      return [{
        agentId: m.agentId,
        moveId: m.moveId,
        moveType: m.moveType,
        declared: m.energy.value,
        t,
        q,
        eDec,
        eAnom,
        eEff,
        relativeDisagreement,
        consistent: relativeDisagreement < 0.01,
        deviates: Math.abs(eEff - m.energy.value) > 0.5,
      }]
    })
    // 原双快照为127；并行新增角色只会扩充样本，不能改写原报告的41链历史读数。
    expect(rows.length).toBeGreaterThanOrEqual(127)

    const expected = [
      { moveId: '1481011', eDec: 20.016370, eAnom: 20.003086, eEff: 20.009728123443857, approx: 20 },
      { moveId: '1481012', eDec: 25.015060, eAnom: 24.994856, eEff: 25.00495810402102, approx: 25 },
      { moveId: '1481013', eDec: 30.028156, eAnom: 30.015432, eEff: 30.021794100718488, approx: 30 },
    ]
    const anchorRows = expected.map((want) => {
      const row = rows.find((r) => r.moveId === want.moveId)
      expect(row, want.moveId + ' 应取到实际求值单元').toBeDefined()
      expect(row!.declared).toBe(25)
      expect(row!.q).toBe(1)
      expect(row!.relativeDisagreement).toBeLessThan(0.01)
      expect(row!.eDec).toBeCloseTo(want.eDec, 6)
      expect(row!.eAnom).toBeCloseTo(want.eAnom, 6)
      expect(row!.eEff).toBeCloseTo(want.eEff, 6)
      expectNear(row!.eEff, want.approx, 0.03, want.moveId + ' 分段等效能量')
      return row!
    })
    const anchorTotal = anchorRows.reduce((sum, row) => sum + row.eEff, 0)
    expect(anchorTotal).toBeCloseTo(75.036480328, 8)
    expect(Math.abs(anchorTotal - 75)).toBeLessThan(0.5)

    // 与全库分类同一机读口径：同 agent+moveType、最大连续数字 moveId、全部双列一致。
    // 非数字 synthetic ID 单独列为拒绝链；同族自身贴声明成员仍参与家族合计。
    const consistentGroups = new Map<string, AuditRow[]>()
    for (const row of rows.filter((r) => r.consistent)) {
      const groupKey = row.agentId + '/' + row.moveType
      const group = consistentGroups.get(groupKey) ?? []
      group.push(row)
      consistentGroups.set(groupKey, group)
    }
    const families: Family[] = []
    const addFamily = (members: AuditRow[], contiguous: boolean): void => {
      const eEffTotal = members.reduce((sum, row) => sum + row.eEff, 0)
      const declaredTotal = members.reduce((sum, row) => sum + row.declared, 0)
      families.push({
        familyId: 'F' + String(families.length + 1).padStart(3, '0'),
        memberIds: members.map((row) => row.moveId),
        deviatingMemberIds: members.filter((row) => row.deviates).map((row) => row.moveId),
        contiguous,
        absoluteConservationError: Math.abs(eEffTotal - declaredTotal),
      })
    }
    for (const groupKey of [...consistentGroups.keys()].sort((a, b) => a.localeCompare(b))) {
      const group = consistentGroups.get(groupKey)!
      const numeric = group.filter((row) => /^\d+$/.test(row.moveId)).sort((a, b) => Number(a.moveId) - Number(b.moveId))
      let run: AuditRow[] = []
      for (const row of numeric) {
        if (run.length && Number(row.moveId) !== Number(run[run.length - 1].moveId) + 1) {
          addFamily(run, true)
          run = []
        }
        run.push(row)
      }
      if (run.length) addFamily(run, true)
      for (const row of group.filter((r) => !/^\d+$/.test(r.moveId))) addFamily([row], false)
    }
    const CONSERVATION_TOLERANCE = 0.5
    const bucket2At = (tolerance: number): Family[] => families.filter((family) =>
      family.contiguous && family.deviatingMemberIds.length > 0 && family.absoluteConservationError <= tolerance)
    const bucket2 = bucket2At(CONSERVATION_TOLERANCE)
    const controls = families.filter((family) => family.deviatingMemberIds.length === 0)
    const nonconserved = families.filter((family) => family.contiguous
      && family.deviatingMemberIds.length > 0 && family.absoluteConservationError > CONSERVATION_TOLERANCE)
    const rejected = families.filter((family) => !family.contiguous)
    expect(families.length).toBe(controls.length + nonconserved.length + rejected.length + bucket2.length)
    expect(bucket2.map((family) => family.familyId)).toEqual(['F032'])
    expect(bucket2[0].memberIds).toEqual(['1481011', '1481012', '1481013'])

    // 突变护栏：把主容差抄成5.0会误收F038/1601016（误差1.509559），集合断言必红。
    const widened = bucket2At(5.0)
    const originalIds = new Set(bucket2.map((family) => family.familyId))
    expect(widened.map((family) => family.familyId)).toEqual(['F032', 'F038'])
    expect(widened.filter((family) => !originalIds.has(family.familyId)).flatMap((family) => family.memberIds)).toEqual(['1601016'])
  })

  it('露西(A级, 每段独立计60耗能)各段伤害比值 ≈1', () => {
    const dmg = exMovesOf('1151').flatMap((m) => m.cells.filter((c) => c.rowId === 'damage').map((c) => c.ratio))
    expect(dmg.length).toBe(2)
    for (const r of dmg) {
      expect(r).toBeGreaterThan(0.95)
      expect(r).toBeLessThan(1.05)
    }
  })

  it('不做整套合并：妮可 4 段保持逐段记录', () => {
    expect(exMovesOf('1031').length).toBe(4)
  })

  it('缺耗能标注的强特带标记', () => {
    const flagged = report.moves.filter((m) => m.moveType === 'exSpecial' && m.flags.includes('缺耗能标注'))
    expect(Array.isArray(flagged)).toBe(true)
  })

  it('叶瞬光无耗能强特按普攻公式兜底；有耗能的定风波仍按强特公式', () => {
    for (const [moveId, t] of [['1431018', 1.967], ['1431019', 2.533]] as const) {
      const move = report.moves.find((m) => m.moveId === moveId)
      expect(move?.energy).toBeNull()
      const expected: Record<string, number> = {
        daze: 100 * t * LEVEL1_TO_LEVEL12.daze * 1.1,
        decibel_recovery: 27.5 * t,
        anomaly_buildup: 100 * t,
        ether_purify: 100 * t,
      }
      for (const [rowId, value] of Object.entries(expected)) {
        const cell = move?.cells.find((c) => c.rowId === rowId)
        expect(cell?.expected, `${moveId} ${rowId} 应使用普攻标准式`).toBeCloseTo(value, 8)
      }
      expectNear(move?.cells.find((c) => c.rowId === 'daze')?.ratio ?? NaN, 0.5, 0.01, `${moveId} 失衡系数`)
      expectNear(move?.cells.find((c) => c.rowId === 'decibel_recovery')?.ratio ?? NaN, 0.8, 0.01, `${moveId} 喧响系数`)
      expectNear(move?.cells.find((c) => c.rowId === 'anomaly_buildup')?.ratio ?? NaN, 1, 0.01, `${moveId} 积蓄系数`)
    }
    const energized = report.moves.find((m) => m.moveId === '1431016')
    expect(energized?.energy).toEqual({ value: 60, kind: 'energy' })
    expect(energized?.cells.find((c) => c.rowId === 'daze')?.ratio).toBeCloseTo(0.5000962289, 8)
  })

  it('闪能质量×1.2：般岳「山摇」(闪能20) 比值 ≈ 手算值', () => {
    // 手算：伤害 (5.55835×20×1.2 + 140×0.65)×2×1.1×0.8(命破) = 394.94 → 342.9/394.94 ≈ 0.868
    //       喧响 (1.909×20×1.2 + 41.25×0.65) = 72.63 → 53.5425/72.63 ≈ 0.737
    const move = report.moves.find((m) => m.agentId === '1471' && m.moveName === '强化特殊技：山摇')
    expect(move, '般岳山摇应在演算结果中').toBeDefined()
    expect(move!.flags).toContain('闪能消耗(质量×1.2)')
    const ratioOf = (rowId: string) => {
      const cell = move!.cells.find((c) => c.rowId === rowId)
      expect(cell, `山摇 ${rowId} 格应存在`).toBeDefined()
      return cell!.ratio ?? NaN
    }
    expectNear(ratioOf('damage'), 0.868, 0.01, '山摇 damage')
    expectNear(ratioOf('decibel_recovery'), 0.737, 0.01, '山摇 decibel')
  })

  it('真斗锚点：强特(闪能80)代入 ×1.2 规则后五列比值全部 ≈1', () => {
    // 真斗是最接近纯闪能转化的命破角色（用户口径），耗能 80 点经 nanoka param「闪能消耗: 80点」
    // 确认并由 scripts/patch-move-energy-cost.mjs 录入。手算（A 级无稀有度系数、命破伤害×0.8）：
    //   伤害 (5.55835×80×1.2 + 140×2.017)×2×0.8 = 1305.57 → 1306/1305.57 ≈ 1.0003
    //   失衡 (4.175×80×1.2 + 130×2.017)×1.5     = 994.52  → 993.3/994.52 ≈ 0.9988
    //   喧响 (1.909×80×1.2 + 41.25×2.017)       = 266.47  → ≈1.0002；积蓄/秽盾同样 ≈1.000
    const zd = report.moves.find((m) => m.moveId === '1441015')
    expect(zd, '真斗强特 归烬·天坠 应在演算结果中').toBeDefined()
    expect(zd!.flags).toContain('闪能消耗(质量×1.2)')
    expect(zd!.flags).not.toContain('缺耗能标注')
    for (const rowId of ['damage', 'daze', 'decibel_recovery', 'anomaly_buildup', 'ether_purify']) {
      const cell = zd!.cells.find((c) => c.rowId === rowId)
      expect(cell, `真斗强特 ${rowId} 格应存在`).toBeDefined()
      expectNear(cell!.ratio ?? NaN, 1.0, 0.01, `真斗强特 ${rowId}（闪能×1.2 锚点）`)
    }
  })

  it('锋御锐能：挽昼(1601) 四个强特行按 30 点锐能=能量计价（四列贴合、伤害=直伤系数）', () => {
    // 口径：raw「锐能消耗 30点」+ 用户 2026-10-26 裁决「挽昼加进去」；登记在 standardMultiplierTable#EX_SHARPNESS_ENERGY。
    // 手算（限定 S：伤害×2×1.1×0.96(锋御职业基础)、失衡×1.5×1.1；伤害再乘她的版本档位 1.09）：
    //   1601106 失衡 (130×2.5 + 4.175×30)×1.65 = 742.91 → 743.7/742.91 ≈ 1.0011
    //   1601106 伤害 (140×2.5 + 5.55835×30)×2.2×0.96×1.09 = 1189.6 → 1207.6/1189.6 ≈ 1.0151
    // 不接锐能（e=0）时这四行会显示成 伤害 1.39~1.61 / 失衡 1.39 / 喧响 1.56 / 积蓄 1.43 的假偏差。
    for (const id of ['1601106', '1601006', '1601016', '1601115']) {
      const move = report.moves.find((m) => m.moveId === id)
      expect(move, `挽昼 ${id} 应在演算结果中`).toBeDefined()
      expect(move!.energy, `${id} 耗能=锐能 30`).toEqual({ value: 30, kind: 'sharpness' })
      expect(move!.flags).toContain('锐能按能量计价(30/发)')
      expect(move!.flags).not.toContain('缺耗能标注')
      // 「（改）」两行是把伤害与失衡整列 ×1.1（喧响/积蓄/秽盾不动），故先除掉这一档再对强特式
      // ⚠ v2（3.4.2+20049556）打破了 1601106↔1601006 / 1601115↔1601016 的「多形态对称数据」：
      //   v2 只下调了「燃灯·晦尽」两式的失衡（1601006 728.6→658.4、1601016 742.2→665.1），「焚夜」两式未动。
      //   用户 2026-11-01「暂时承认不对称，还是以真实数据为主」⇒ 失衡列逐行取实测比值（其余三列仍 1.0）。
      // ⚠ 3.4.3 又打破了 1601115（燃灯·晦尽（改））的失衡：761.9 → 715.7（−6.1%）⇒ 比值 1.0 → 0.9018。
      //   其余三行不变；同一句「以真实数据为主」的口径继续适用。
      // ⚠ 3.4.4+20539349 再次改动整批数值：1601006 658.4→603.9、1601106 743.7→689.2、
      //   1601016 665.1→645.4、1601115 715.7 不动；伤害整列下调（1601106 1189.4→1042.2 等）
      //   ⇒ 四行失衡比值按实测重锚（「以真实数据为主」继续适用）。
      // ⚠ 3.4.5 Rev.20691792 再改：**伤害整列上调**（1601006 1022.1→1383、1601106 1042.2→1404.8、
      //   1601016 1095.6→1423.3、1601115 1196.2→1524.6，≈×1.28~1.35），两个「（改）」行的失衡同步下调
      //   （1601016 645.4→615.9、1601115 715.7→683），两份非「改」行失衡不变 ⇒ 比值逐行重算：
      //   直伤系数 0.983 → **1.325**（四行同源：1404.8/1059.85 = 1423.3/1.1/1059.85 同值）。
      //   核对过这不是占位值：同招 3.4.4→3.4.5 的秽盾（22504/21000/24000）逐位未变 ⇒ 动作时间不动，
      //   只有伤害/失衡两列改版（「以真实数据为主」口径继续适用）。
      // ⚠ 3.5.0+20904810（正式服）再改 1601106 失衡：689.2→646.7（−6.2%），其余三行失衡不动
      //   ⇒ 1601106 比值 0.9999→**0.9382**；1601006 0.8948 / 1601016 0.8521 / 1601115 0.8606 不变。
      //   （1601016 的积蓄/秽盾同步上调 429.33→450.8 / 210→220.5，后者只改动作时间 2.1→2.205s）
      // ⚠ 3.5.0 还改了 1601016 的**动作时间**（秽盾 210→220.5 ⇒ t 2.1→2.205s，+5%）：失衡/喧响/积蓄都是
      //   perT 速率项，时间拉长 5% 而表值不变 ⇒ 这三个比值整体 ×1/1.05（0.852→0.824 / 1.050→1.019 / 1.0→1.016）。
      //   这是真实数据（同判据「以真实数据为主」口径），不是算式分叉。逐行锚实测：
      //   1601106 0.938 / 1601006 0.895 / 1601016 0.824 / 1601115 0.861
      const dazeExpected = { '1601106': 0.938, '1601006': 0.895, '1601016': 0.824, '1601115': 0.861 } as Record<string, number>
      const variant = id === '1601016' || id === '1601115' ? 1.1 : 1
      const ratioOf = (rowId: string) => move!.cells.find((c) => c.rowId === rowId)?.ratio ?? NaN
      expectNear(ratioOf('daze') / variant, dazeExpected[id], 0.005, `${id} 失衡`)
      // 喧响列：3.4.3 整列 ×1.05 ⇒ 1.050；**3.5.0 又单独改了 1601006**（154.7425→147.3725 ⇒ 回落到 1.000），
      // 且 1601016 的秽盾 210→220.5 把动作时间从 2.1 拉到 2.205s ⇒ 它的喧响比值 1.050→1.019（标准式按时间折算）。
      // ⇒ 逐行锚实测，不再假设四行同值。
      const decibelExpected = { '1601106': 1.050, '1601006': 1.000, '1601016': 1.019, '1601115': 1.050 } as Record<string, number>
      // 积蓄列：3.5.0 给 1601016 的 anomaly 429.33→450.8（+5%，与动作时间同步）×1/1.05 ⇒ 比值仍 ≈1.016
      const anomalyExpected = { '1601106': 1.000, '1601006': 1.000, '1601016': 1.016, '1601115': 1.000 } as Record<string, number>
      expectNear(ratioOf('decibel_recovery'), decibelExpected[id], 0.005, `${id} 喧响`)
      expectNear(ratioOf('anomaly_buildup'), anomalyExpected[id], 0.005, `${id} 积蓄`)
      expectNear(ratioOf('ether_purify'), 1.0, 0.005, `${id} 秽盾`)
      // 直伤系数 = 该行 catalog 伤害 / 标准式（四行同源）⇒ v2 1.09 → 3.4.3 1.046 → 3.4.4 0.983 → **3.4.5 1.325**
      //（3.4.5 伤害整列上调而标准式不变：1601106 1404.8/1059.85 = 1.3255；「改」两行除以 ×1.1 后同值）
      // 3.4.5 四行直伤系数不再同值：÷1.1 后 1601106 1.3255 / 1601006 1.3308 / 1601016 1.2765 / 1601115 1.2531
      // 3.5.0 伤害列本身未变，但 1601016 动作时间 +5% ⇒ 标准式分母跟著变，直伤系数 1.2765→**1.2370**
      //（其余三行 1.3255 / 1.3308 / 1.2531 逐位沿用）
      // 2026-12-11 起锋御职业基础 0.96 进分母（与命破 ×0.8 同槽）⇒ 逐行 ÷0.96：
      // 1.3807 / 1.3862 / 1.2885 / 1.3053（与「直伤系数 = 版本档位 1.09」同源，四行同除同一常数）
      const dmgExpected = { '1601106': 1.3807, '1601006': 1.3862, '1601016': 1.2885, '1601115': 1.3053 } as Record<string, number>
      expectNear(ratioOf('damage') / variant, dmgExpected[id], 0.005, `${id} 伤害系数`) 
    }
  })

  it('锋御锐能：克拉蕾(1611) 不登记锐能耗能，无耗能强特按普攻式兜底', () => {
    // 60 锐能只是[猩红铭刻]门禁，不产生强特能量奖励；2026-12-04 起整行按普攻式。
    // 实测归位：失衡 1.0014 / 喧响 1.1000（她自己的系数）/ 积蓄 0.9998；旧强特式 e=0 为 0.77/0.73/0.74。
    const move = report.moves.find((m) => m.moveId === '1611010')
    expect(move, '克拉蕾强特应在演算结果中').toBeDefined()
    expect(move!.energy).toBeNull()
    expect(move!.flags).toContain('锐能=门禁(不进公式)')
    expect(move!.flags).toContain('无耗能·按普攻式兜底')
    const ratioOf = (rowId: string) => move!.cells.find((c) => c.rowId === rowId)?.ratio ?? NaN
    expectNear(ratioOf('daze'), 1.0014, 0.005, '克拉蕾 失衡（普攻式）')
    expectNear(ratioOf('decibel_recovery'), 1.1, 0.005, '克拉蕾 喧响（普攻式）')
    expectNear(ratioOf('anomaly_buildup'), 0.9998, 0.005, '克拉蕾 积蓄（普攻式）')
  })

  it('普罗米娅「处刑式·重霜/坠霜」= 40 能量奖励：按强特公式带 40 能量评估（用户口径）', () => {
    // 重霜/坠霜实为消耗 40 能量（封喉霜径 1541009 / 匿影）后接的免费招——本质上算作 40 能量
    // 换来的奖励，记录为强特公式 + 40 能量；否则按特殊技公式（无 perE、e=0）得 2.2~3.1 倍
    // 虚高比值（曾污染纵向积蓄系数 125.1%）并充斥偏差清单。
    const reward = report.moves.filter((m) => m.agentId === '1541' && m.flags.some((f) => f.includes('定点整链记录')))
    expect(reward.length, '应记录 2 个 40 能量奖励单元').toBe(2)
    const chuishuang = reward.find((m) => m.moveName.includes('坠霜'))!
    const zhongshuang = reward.find((m) => m.moveName.includes('重霜'))!
    // 成员行不再单独评估；40 能量消耗者（封喉霜径）保留原行
    for (const mid of ['1541010', '1541011', '1541012']) {
      expect(report.moves.find((m) => m.agentId === '1541' && m.moveId === mid), `${mid} 应被定点整链记录替代`).toBeUndefined()
    }
    expect(report.moves.find((m) => m.agentId === '1541' && m.moveId === '1541009'), '封喉霜径应保留（40 能量消耗者）').toBeDefined()
    for (const v of reward) {
      expect(v.moveType, `${v.moveName} 按强特公式评估`).toBe('exSpecial')
      expect(v.energy, `${v.moveName} 带 40 能量奖励`).toEqual({ value: 40, kind: 'energy' })
    }
    // 重霜 #1+#2 合一（#2 子段 24.2%、t=0）：t=2.35
    expectNear(zhongshuang.t ?? 0, 2.35, 0.001, '重霜 t')
    // 比值钉子：重霜伤害 ≈1.023（40 能量口径下命中标准）、坠霜伤害 ≈0.922；秽盾纯 t 列 ≈1.000
    const ratioOf = (v: MoveEval, rowId: string) => {
      const cell = v.cells.find((c) => c.rowId === rowId)
      expect(cell, `${v.moveName} ${rowId} 格应存在`).toBeDefined()
      return cell!.ratio ?? NaN
    }
    expectNear(ratioOf(zhongshuang, 'damage'), 1.023, 0.01, '重霜 伤害')
    expectNear(ratioOf(zhongshuang, 'ether_purify'), 1.0, 0.005, '重霜 秽盾')
    expectNear(ratioOf(chuishuang, 'damage'), 0.922, 0.01, '坠霜 伤害')
    expectNear(ratioOf(chuishuang, 'ether_purify'), 1.0, 0.005, '坠霜 秽盾')
  })
})

describe('倍率表系数演算：等级换算常量', () => {
  it('1级→12级：伤害×2、失衡×1.5（与 core/skillLevel 同源）', () => {
    expect(LEVEL1_TO_LEVEL12.damage).toBeCloseTo(2, 10)
    expect(LEVEL1_TO_LEVEL12.daze).toBeCloseTo(1.5, 10)
  })
})

describe('倍率表系数演算：限定S首次UP × 版本直伤系数（时间图表页数据源）', () => {
  const points = buildDirectDamageTimeline(catalogData.agents, catalogData.agentSkills)

  it('覆盖全部限定 S 角色，常驻 S 不参与', () => {
    const limitedS = catalogData.agents.filter((a) => a.rarity === 'S' && !STANDARD_S_AGENT_IDS.has(String(a.id)))
    expect(points.length).toBe(limitedS.length)
    expect(points.find((p) => p.agentId === '1021'), '猫又是常驻S，不应出现').toBeUndefined()
    expect(points.every((p) => p.nodeIndex >= 0)).toBe(true)
  })

  it('按首次 UP 节点序排序；叶瞬光(2.5 合并池) 直伤 ≈×1.27', () => {
    for (let i = 1; i < points.length; i++) {
      expect(points[i].nodeIndex).toBeGreaterThanOrEqual(points[i - 1].nodeIndex)
    }
    const ysg = points.find((p) => p.agentId === '1431')
    expect(ysg, '叶瞬光应在散点中').toBeDefined()
    expect(ysg!.nodeId).toBe('2.5')
    expectNear(ysg!.value ?? 0, 1.274, 0.02, '叶瞬光直伤系数')
  })

  it('早期角色 ≈ 标准、3.2 测试服节点带备注；佩洛伊斯为 3.0 上半赠送 S', () => {
    const yixuan = points.find((p) => p.agentId === '1371')
    expect(yixuan!.nodeId).toBe('2.0-1')
    expectNear(yixuan!.value ?? 0, 1.0, 0.03, '仪玄直伤系数')
    const peiroysi = points.find((p) => p.agentId === '1551')
    expect(peiroysi, '佩洛伊斯应在散点中').toBeDefined()
    expect(peiroysi!.nodeId).toBe('3.0-1')
    const testServer = points.filter((p) => p.nodeId === '3.2-1')
    expect(testServer.length).toBeGreaterThan(0)
    expect(points.find((p) => p.agentId === '1551' && p.nodeId === '3.2-1')).toBeUndefined()
    expect(testServer.every((p) => (p.nodeNote ?? '').includes('测试服'))).toBe(true)
  })
})
