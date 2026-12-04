import { describe, expect, it } from 'vitest'
import { AUTO_TOPUP_TIME_LIMIT_SEC, computeBanyueInteractionTopUp } from '@/mechanics/agents/banyue'
import { useCatalogStore } from '@/stores/catalog'
import { useConfigStore } from '@/stores/config'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { getAgentMechanic } from '@/mechanics'
import { baseConfig, setupBanyueTest } from './banyueTestSetup'

setupBanyueTest()

describe('资源池迭代口径（闪能/20 修复）', () => {
  it('calcEnergySource 计入般岳山威回闪能；state.exSpecialCount 用怒相循环强特总数（非 闪能/20）', async () => {
    const { calcTeamResources } = await import('@/core/resource')
    const catalog = useCatalogStore()
    await catalog.load()
    const config = useConfigStore()
    config.team[0] = { slot: 0, agentId: '1471', cinemaLevel: 0, ...baseConfig } as any
    config.team[1] = { slot: 1, agentId: '', cinemaLevel: 0, ...baseConfig } as any
    config.team[2] = { slot: 2, agentId: '', cinemaLevel: 0, ...baseConfig } as any
    const { buildCharConfig } = await import('@/composables/resourceCalc/helpers')
    const cfg = buildCharConfig(0, config, catalog)!
    const rr = calcTeamResources({ characters: [cfg], totalTime: 180, stunCount: 3 } as any)
    const c0 = rr.characters[0]
    // 山威回闪能走**行级**（「闪能·招式回复」= Σ 行级能量收入，rowEnergyTotal 单一事实源）：
    // rage=4 → 16 发山威强特 × 10 = 160，落在各自执行行上（不再有 banyueSwayRefund 平行字段）。
    const swayRows = (c0.executions ?? []).filter(r => (r.energyRecovery ?? 0) === 10)
    expect(swayRows.reduce((s, r) => s + r.count, 0)).toBe(16)
    expect(swayRows.reduce((s, r) => s + (r.totalEnergyRecovery ?? 0), 0)).toBe(160)
    expect(c0.energySource.skillRegen).toBeGreaterThanOrEqual(160)
    expect('banyueSwayRefund' in c0.energySource).toBe(false)
    // 强特总数 = 怒相内（rage4 × 4 山威强特 = 16）+ 怒相外连段（2×9 = 18）+ 余数单发论道 2 = 36，
    // 而非 闪能/20。⚠ **余数单发必须计入次数**（2026-10-19 用户口径「只能打 0-2 次 20 能量的了」）：
    // 它同样是真打出来的强特，漏计会让执行行/时间账/伤害池三处与资源次数不同源。
    const cycleForCount = c0.banyueRageCycle!
    expect(c0.exSpecialCount).toBe(34 + cycleForCount.lunDaoSpareCount)
    expect(cycleForCount.lunDaoSpareCount).toBeGreaterThan(0) // 反空洞：本夹具的余数确实花掉了
  })

  it('资源卡片文案：怒相内免费强特明写「不耗闪能 ⇒ 不产嗔火」，回能指向「闪能·招式回复」', async () => {
    const catalog = useCatalogStore()
    await catalog.load()
    const config = useConfigStore()
    config.team[0] = { slot: 0, agentId: '1471', cinemaLevel: 0, ...baseConfig } as any
    config.team[1] = { slot: 1, agentId: '', cinemaLevel: 0, ...baseConfig } as any
    config.team[2] = { slot: 2, agentId: '', cinemaLevel: 0, ...baseConfig } as any
    const calc = useResourceCalc()
    await new Promise(r => setTimeout(r, 80))
    const c0 = calc.resourceResult.value!.characters[0]
    const sections = getAgentMechanic('1471')?.resourceSections?.({ result: c0 }) ?? []
    const txt = JSON.stringify(sections)
    expect(txt).toContain('怒相内免费强特')
    expect(txt).not.toContain('怒相内强特')      // 旧标签会读成「嗔火来源 = 怒相内强特」（用户 2026-09-11 发现）
    expect(txt).toContain('不产嗔火')
    expect(txt).toContain('闪能·招式回复')
    expect(txt).toContain('怒相内不产嗔火')
  })
})

describe('般岳交互板块（扬砾/昂霄/冲霄 招式映射，用户确认）', () => {
  it('通用路径：闪避→扬砾、弹刀→昂霄（与所有角色一致）；般岳专属：金身+双反→不动如山+冲霄', async () => {
    const banyueModule = await import('@/mechanics/agents/banyue') as any
    const banyueMechanic = banyueModule.banyueMechanic
    const cfg: any = {
      dodgeCounterCount: 10, parryCount: 6, blockCount: 20, dualCounterCount: 5,
      dodgeCounterMoveId: '1471019', // 通用 findDodgeCounter 已正确选中扬砾（timeType=dodgeCounter）
      dodgeCounterActionTime: 1, defensiveAssistActionTime: 1, assistFollowUpActionTime: 1,
      dodgeCounterDecibelRecovery: 0, defensiveAssistDecibelRecovery: 0, assistFollowUpDecibelRecovery: 0,
    }
    const state: any = { basicAttackTime: 0, exSpecialCount: 0, ultimateCount: 0, chainCountTotal: 0 }
    const executions: any[] = []
    // 模拟通用 buildExecutions 生成的行：扬砾（闪避反击）+ 昂霄（支援突击）
    executions.push({ moveId: '1471019', moveName: '闪避反击（Dodge Counter）', category: 'dodge', count: cfg.dodgeCounterCount, actionTime: 1, comboAlignRatio: 0, totalTime: 10, totalComboAlignTime: 0, energyConsume: 0, totalEnergyConsume: 0, decibelRecovery: 0, totalDecibelRecovery: 0, energyRecovery: 0, totalEnergyRecovery: 0 })
    executions.push({ moveId: '1471026', moveName: '支援突击（Assist Follow-Up）', category: 'assist', count: cfg.parryCount, actionTime: 1, comboAlignRatio: 0, totalTime: 6, totalComboAlignTime: 0, energyConsume: 0, totalEnergyConsume: 0, decibelRecovery: 0, totalDecibelRecovery: 0, energyRecovery: 0, totalEnergyRecovery: 0 })
    banyueMechanic.patchExecutions?.({ cfg, state, executions })
    const yangLi = executions.find(e => e.moveId === '1471019')
    expect(yangLi).toBeDefined()
    expect(yangLi!.count).toBe(10) // 通用：闪避次数 → 扬砾
    const angXiao = executions.find(e => e.moveId === '1471026')
    expect(angXiao!.count).toBe(6) // 通用：普通弹刀 → 昂霄
    const chongXiao = executions.find(e => e.moveId === '1471029')
    expect(chongXiao).toBeDefined()
    expect(chongXiao!.count).toBe(25) // 般岳专属：金身20 + 双反5 → 冲霄
    const buDong = executions.find(e => e.moveId === '1471011')
    expect(buDong).toBeDefined()
    expect(buDong!.count).toBe(25)
    expect(buDong!.actionTime).toBeGreaterThan(0)
  })
})

describe('自动补齐的时间合法性（用户口径 2026-09-01：>200s 即非法填充）', () => {
  const axis8 = { 'banyue-combo': 8 }
  const base = {
    battleTime: 180, dodgeCount: 0, parryCount: 0, blockCount: 0, dualCounterCount: 0, cinemaLevel: 0,
    axisEx: axis8, ultimateCost: 3000, decibelHave: 0,
  }

  it('不传单次时长 = 不做判定（宁可不管，也不用假时长把合法补齐判非法）', () => {
    const t = computeBanyueInteractionTopUp({ ...base, ultimateCountNeeded: 6 })
    expect(t.parry).toBeGreaterThan(0)
    expect(t.requiredSeconds).toBe(0)
    expect(t.illegal).toBe(false)
  })

  it('自动轴要 9 次大 → 补齐 90 刀 × 2.4s = 216s > 200s → 判非法并清零（这正是无限加招架的刹车）', () => {
    // T129：分母 215 → 301.35 后，同样的「次数需求」对应更少刀 ⇒ 要把需求抬到 9 次大
    // （缺口 27000 → 90 刀 × 2.4s = 216s）才仍能压过 200s 上限。本用例锁的「刹车」语义不变：
    // 原始动作时间合计 > 200s ⇒ illegal 且次数清零（不是截断成半套）。
    const t = computeBanyueInteractionTopUp({ ...base, ultimateCountNeeded: 9, perParrySeconds: 2.4 })
    expect(t.requiredSeconds).toBeGreaterThan(AUTO_TOPUP_TIME_LIMIT_SEC)
    expect(t.illegal).toBe(true)
    expect(t.parry).toBe(0)
    expect(t.dual).toBe(0)
  })

  it('刚好压线不判非法（判据是严格大于，边界可用）', () => {
    // 5 次大、无供给 → 缺口 15000 → ceil(15000/301.35) = 50 刀；50 × 4 = 200s，**恰好**等于上限
    // ⇒ 严格大于判据下仍合法（T129 顺带把边界从「196 接近」改成「200 精确压线」，判据更贴字面）。
    const t = computeBanyueInteractionTopUp({ ...base, ultimateCountNeeded: 5, perParrySeconds: 4 })
    expect(t.parry).toBe(50)
    expect(t.requiredSeconds).toBeCloseTo(200, 6)
    expect(t.illegal).toBe(false)
  })

  it('上限是常量单一来源（规则 11），不是散落的字面量', () => {
    expect(AUTO_TOPUP_TIME_LIMIT_SEC).toBe(200)
  })
})
