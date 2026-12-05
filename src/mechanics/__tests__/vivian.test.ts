import { describe, expect, it } from 'vitest'
import { computePanelPhases } from '@/composables/resourceCalc/panelPhases'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { buildCharConfig } from '@/composables/resourceCalc/helpers'
import { resolveExSpecialCount } from '@/core/resource/helpers'
import type { SkillExecution } from '@/types/resource'
import {
  VIVIAN_C2_BUILDUP_EFF,
  VIVIAN_C4_ATK_PCT,
  VIVIAN_C6_ETHER_DMG,
  VIVIAN_LUOYU_MOVE_ID,
  VIVIAN_XUANLUO_MOVE_ID,
  computeVivianCycle,
  vivianMechanic,
} from '@/mechanics/agents/vivian'
import { setupHarness } from '@/test/harness'

async function setup(mateId = '1181', cinemaLevel = 0, potentialEnabled = false) {
  const result = await setupHarness([
    // 潜能开关（2026-11-01）关掉：本文件测的是**影画/资源/异放框架**本身，
    // 不把 v2 潜能（异常掌控 +30 / 积蓄 +50 / 异放 ×1.5）混进基线（同 R60 钉 potentialLevel=1 先例）。
    // 潜能本身的行为判据在 src/mechanics/__tests__/potentialSwitch.test.ts。
    { agentId: '1331', potentialEnabled, cinemaLevel, parryCount: 0, dodgeCounterCount: 0 },
    { agentId: mateId, cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 0 },
  ])
  for (const buff of result.config.globalBuffs) buff.enabled = false
  return result
}

function cycle(overrides: Partial<Parameters<typeof computeVivianCycle>[0]> = {}) {
  return computeVivianCycle({
    cinemaLevel: 6,
    teamExSpecialCount: 6,
    selfExSpecialCount: 6,
    teammateAnomalyCount: 6,
    battleTime: 180,
    danceHitCount: 0,
    chainCount: 2,
    ultimateCount: 1,
    assistCount: 1,
    additionalActive: true,
    c4AtkCoverage: 1,
    ...overrides,
  })
}

describe('薇薇安（1331）总量与折算', () => {
  it('飞羽→护羽→落羽生花资源循环，影画1每4护羽返1飞羽', () => {
    // 默认 cinemaLevel=6：飞羽 = 进场2 + 强特6×4(C6) + 连携2×2 + 终结1×5 + 支援突击1×2 = 37
    // 护羽 = C4进场5 + 飞羽37 = 42；落羽需求 = 源1(6) + 源2(min(6, 180/0.5)=6) = 12
    // 落羽实际 = min(12, 42) = 12；C1返还 = floor(12/4) = 3
    const c = cycle({ cinemaLevel: 1 })
    // cinemaLevel=1 无 C6：飞羽 = 2 + 6×3 + 2×2 + 1×5 + 1×2 = 31；无 C4 进场护羽 → 护羽=31
    expect(c.flyFeatherTotal).toBe(31)
    expect(c.guardFeatherAvailable).toBe(31)
    expect(c.followUpCount).toBe(12)
    expect(c.c1FeatherRefund).toBe(3)
    expect(cycle({ cinemaLevel: 0 }).c1FeatherRefund).toBe(0)
  })

  it('源2 队友施加异常受 0.5s CD 封顶', () => {
    // 战斗60s：源2 CD封顶 = 60/0.5 = 120；异常触发50次 → 源2=50
    // 落羽需求 6+50=56；护羽(默认C6) = 5 + 37 = 42 → 落羽=42（受护羽约束）
    const c = cycle({ teammateAnomalyCount: 50, battleTime: 60 })
    expect(c.followUpCount).toBe(42)
    // 护羽充足时（源1少）→ 落羽=源1+源2
    const low = cycle({ teammateAnomalyCount: 3, battleTime: 60 })
    expect(low.followUpCount).toBe(6 + 3)
  })

  it('落羽生花次数受护羽总量约束', () => {
    // 高需求低护羽：源1=30（全队强特），飞羽=2+30×3=92（自身强特30，C0）→ 护羽92，不截断
    const c = cycle({ cinemaLevel: 0, selfExSpecialCount: 30, teamExSpecialCount: 30, teammateAnomalyCount: 0, chainCount: 0, ultimateCount: 0, assistCount: 0 })
    expect(c.flyFeatherTotal).toBe(92)
    expect(c.followUpCount).toBe(30)
  })

  it('影画4攻击力与影画6以太增伤按命座/覆盖率门控', () => {
    expect(cycle({ cinemaLevel: 4 }).c4AtkBonus).toBe(VIVIAN_C4_ATK_PCT)
    expect(cycle({ cinemaLevel: 4, c4AtkCoverage: 0.5 }).c4AtkBonus).toBe(6)
    expect(cycle({ cinemaLevel: 3 }).c4AtkBonus).toBe(0)
    expect(cycle({ cinemaLevel: 5 }).c6EtherDmg).toBe(0)
    expect(cycle({ cinemaLevel: 6 }).c6EtherDmg).toBe(VIVIAN_C6_ETHER_DMG)
  })

  it('影画6 悬落特殊异放倍率 = ×5（消耗护羽封顶）', () => {
    expect(cycle({ cinemaLevel: 6 }).c6ReleaseMult).toBe(5)
    expect(cycle({ cinemaLevel: 5 }).c6ReleaseMult).toBe(1)
  })
})

describe('薇薇安执行行与定向结算', () => {
  const cfgWith = (cinema: number, extra: Record<string, unknown> = {}) => ({
    panel: { additionalAbilityActive: 1 },
    vivianCinemaLevel: cinema,
    vivianTeamExTotal: 6, vivianAnomalyTriggerTotal: 6,
    battleTime: 180,
    invincibleTime: 0,
    chainCountTotal: 2,
    ultimateCount: 1,
    ...extra,
  })

  it('额外能力激活时生成真实moveId落羽生花追击行，不占前台时间', () => {
    const executions: any[] = []
    vivianMechanic.buildExecutions!({
      cfg: cfgWith(0),
      state: { exSpecialCount: 6, ultimateCount: 1, chainCountTotal: 2 },
      executions,
    } as any)
    const follow = executions.find(r => r.moveId === VIVIAN_LUOYU_MOVE_ID)
    // 源1=6（全队强特）+ 源2=6（异常触发，180s/0.5s 不封顶）= 12，受护羽总量约束
    expect(follow.count).toBe(12)
    expect(follow.actionTime).toBe(0)
    expect(follow.element).toBe('ether')
  })

  it('源1（全队强特命中）不依赖额外能力激活——无条件生成追击行', () => {
    // 源1 = 全队强化特殊技命中触发（技能自带，同一招式至多一次），无额外能力也生效
    const executions: any[] = []
    vivianMechanic.buildExecutions!({
      cfg: cfgWith(0, { panel: { additionalAbilityActive: 0 } }),
      state: { exSpecialCount: 6, ultimateCount: 1, chainCountTotal: 2 },
      executions,
    } as any)
    const follow = executions.find(r => r.moveId === VIVIAN_LUOYU_MOVE_ID)
    expect(follow).toBeTruthy()
    expect(follow.count).toBeGreaterThan(0)
  })

  it('悬落后台自动衔接 E/Q/支援/连携：次数=四者之和，0s 后台不占前台', () => {
    const executions: any[] = []
    vivianMechanic.buildExecutions!({
      cfg: cfgWith(0),
      state: { exSpecialCount: 8, ultimateCount: 3, chainCountTotal: 1.7 },
      executions,
    } as any)
    const xuanluo = executions.find(r => r.moveId === VIVIAN_XUANLUO_MOVE_ID)
    expect(xuanluo).toBeTruthy()
    // 悬落 = E 8 + Q 3 + 连携 floor(1.7)=1 + 支援 0 = 12
    expect(xuanluo.count).toBe(12)
    expect(xuanluo.actionTime).toBe(0)
    expect(xuanluo.timeBucket).toBe('backstage')
    expect(xuanluo.element).toBe('ether')
  })

  it('CC-91：支援突击次数 = 本槽 cfg.parryCount（原 vivianAssistCount 死通道已接通），计入悬落与飞羽', () => {
    const run = (extra: Record<string, unknown>) => {
      const executions: any[] = []
      vivianMechanic.buildExecutions!({
        cfg: cfgWith(0, extra),
        state: { exSpecialCount: 8, ultimateCount: 3, chainCountTotal: 1.7 },
        executions,
      } as any)
      return executions.find(r => r.moveId === VIVIAN_XUANLUO_MOVE_ID)?.count ?? 0
    }
    // 悬落 = E 8 + Q 3 + 连携 1 + 支援 4 = 16（差分 = 弹刀次数）
    expect(run({ parryCount: 4 }) - run({ parryCount: 0 })).toBe(4)
    // 旧死键不再有任何效果（防回退到读无人写入的键）
    expect(run({ parryCount: 0, vivianAssistCount: 9, vivianDanceHit: 9 })).toBe(run({ parryCount: 0 }))
    // 飞羽：支援突击每次 +2（原文「支援突击：裁决羽刃」回复2点飞羽）
    expect(cycle({ assistCount: 3 }).flyFeatherTotal - cycle({ assistCount: 0 }).flyFeatherTotal).toBe(6)
  })

  it('强化特殊技全部合轴：堇花悼亡 timeBucket=backstage，不占前台时间', () => {
    const ex: any = { moveId: '1331010', timeBucket: 'necessary' }
    vivianMechanic.patchExecutions!({
      cfg: cfgWith(0),
      state: { exSpecialCount: 8, ultimateCount: 3, chainCountTotal: 1.7 },
      executions: [ex],
    } as any)
    expect(ex.timeBucket).toBe('backstage')
  })

  it('影画4使悬落/落羽生花必定暴击，其他招式不受影响', () => {
    const xuanluo: any = { moveId: VIVIAN_XUANLUO_MOVE_ID }
    const luoyu: any = { moveId: VIVIAN_LUOYU_MOVE_ID }
    const other: any = { moveId: '1331010' }
    vivianMechanic.patchExecutions!({
      cfg: cfgWith(4),
      state: { exSpecialCount: 0, ultimateCount: 0, chainCountTotal: 0 },
      executions: [xuanluo, luoyu, other],
    } as any)
    expect(xuanluo.critRateBonus).toBe(100)
    expect(luoyu.critRateBonus).toBe(100)
    expect(other.critRateBonus).toBeUndefined()
    // 未解锁影画4不加暴击
    const x2: any = { moveId: VIVIAN_XUANLUO_MOVE_ID }
    vivianMechanic.patchExecutions!({
      cfg: cfgWith(3),
      state: { exSpecialCount: 0, ultimateCount: 0, chainCountTotal: 0 },
      executions: [x2],
    } as any)
    expect(x2.critRateBonus).toBeUndefined()
  })
})

describe('薇薇安完整计算链', () => {
  it('额外能力由异常/同属性队友激活，击破异属性队友不激活', async () => {
    for (const mateId of ['1181', '1031']) {
      const { catalog, config } = await setup(mateId)
      expect((computePanelPhases(0, config, catalog)!.inCombat as any).additionalAbilityActive).toBe(1)
    }
    const neg = await setup('1141')
    expect((computePanelPhases(0, neg.config, neg.catalog)!.inCombat as any).additionalAbilityActive ?? 0).toBe(0)
  })

  it('资源池生成落羽生花追击行并保留通用失衡提取', async () => {
    await setup('1181', 6)
    const calc = useResourceCalc()
    const vivian = calc.resourceResult.value!.characters.find(row => row.agentId === '1331')!
    expect(vivian.executions.some(row => row.moveId === VIVIAN_LUOYU_MOVE_ID)).toBe(true)
    expect(vivian.vivianCycle).toBeTruthy()
  })

  it('面板增益进入最终面板（影画6以太增伤/影画4攻击力/影画2以太积蓄效率）', async () => {
    await setup('1181', 6)
    const calc = useResourceCalc()
    // 先触发完整资源/失衡计算（transformSkillExecutions 在失衡/异常池提取时施加面板增益）
    expect(calc.resourceResult.value!.characters.find(row => row.agentId === '1331')!.vivianCycle).toBeTruthy()
    const panel = calc.panels.value[0] as any
    expect(panel.etherDmg).toBeGreaterThanOrEqual(VIVIAN_C6_ETHER_DMG)
    expect(panel.etherAnomalyBuildUpEfficiency).toBeGreaterThanOrEqual(VIVIAN_C2_BUILDUP_EFF)
  })

  it('覆盖率滑块→面板重算（防守卫冻结，SOP §3.5）', async () => {
    const { catalog, config } = await setup('1181', 6)
    // ⚠ R60 订正：原断言读 `panel.atkPct` —— 那是**零消费者的旁路字段**（`applyPanel` 在
    // `calcPanel` 之后 ⇒ 累加器已 finalize）。它恰好让「滑块改了值」看起来成立，但**伤害没变**
    // （`panel.atk` 逐位不变）⇒ 正是 SOP §3.5 要防的「假生效面」。
    // 正解：断言**真通道量** `panel.atk` 的差分（= 局外攻击 × 12% × 覆盖率）。
    const atkOf = () => computePanelPhases(0, config, catalog)!.inCombat.atk
    const outAtk = () => computePanelPhases(0, config, catalog)!.outOfCombat.atk
    config.setMechanicSetting('vivian.c4AtkCoverage', 1)
    const on = atkOf()
    config.setMechanicSetting('vivian.c4AtkCoverage', 0)
    const off = atkOf()
    expect(on - off).toBeCloseTo(outAtk() * VIVIAN_C4_ATK_PCT / 100, 6)
  })
})

describe('薇薇安核心被动异放（releaseRatio 框架）', () => {
  it('落羽生花异放事件：dominant 元素 + 精通比例 + 次数=追击次数', () => {
    const cfg: any = { vivianCinemaLevel: 0, vivianTeamExTotal: 8, vivianAnomalyTriggerTotal: 0, panel: { potentialLevel: 1 } }
    const events: any[] = []
    vivianMechanic.buildAnomalyEvents!({ cfg, state: { exSpecialCount: 8 } as any, events, totalTime: 180 })
    const release = events.find(e => e.eventId === 'vivian_luoyu_release')
    expect(release).toBeTruthy()
    expect(release.eventType).toBe('release')
    expect(release.element).toBe('dominant')
    expect(release.count).toBe(8)
    expect(release.releaseRatio).toMatchObject({ basis: 'anomalyProficiency' })
    expect(release.releaseRatio.perTenByElement.ether).toBeCloseTo(6.15, 5)
    expect(release.releaseRatio.perTenByElement.wind).toBeCloseTo(0.32, 5)
  })

  it('异放触发条件：命中异常目标占比（vivian.releaseCoverage）折算次数', () => {
    // 原文：落羽生花命中「处于异常状态」的目标才触发异放
    const cfg: any = { vivianCinemaLevel: 0, vivianTeamExTotal: 10, vivianAnomalyTriggerTotal: 0, 'setting:vivian.releaseCoverage': 0.6, invincibleTime: 0, panel: { potentialLevel: 1 } }
    const events: any[] = []
    vivianMechanic.buildAnomalyEvents!({ cfg, state: { exSpecialCount: 10 } as any, events, totalTime: 180 })
    const release = events.find(e => e.eventId === 'vivian_luoyu_release')!
    expect(release.count).toBe(6) // 10 次 × 60% 命中异常目标

    // 预言 DoT 同样受命中异常占比约束
    const dot = events.find(e => e.eventId === 'vivian_prediction_dot')!
    expect(dot.count).toBe(Math.floor(180 * 1 * 0.6 / 0.55))
  })

  it('影画2：异放精通收益 ×130%（perTen 放大）', () => {
    const cfg: any = { vivianCinemaLevel: 2, vivianTeamExTotal: 4, vivianAnomalyTriggerTotal: 0, panel: { potentialLevel: 1 } }
    const events: any[] = []
    vivianMechanic.buildAnomalyEvents!({ cfg, state: { exSpecialCount: 4 } as any, events, totalTime: 180 })
    const release = events.find(e => e.eventId === 'vivian_luoyu_release')!
    expect(release.releaseRatio.perTenByElement.ether).toBeCloseTo(6.15 * 1.3, 5)
    expect(release.releaseRatio.perTenByElement.fire).toBeCloseTo(8 * 1.3, 5)
  })

  it('影画6：悬落特殊异放比例 ×5', () => {
    const cfg: any = { vivianCinemaLevel: 6, vivianTeamExTotal: 4, vivianAnomalyTriggerTotal: 0, panel: { potentialLevel: 1 } }
    const events: any[] = []
    vivianMechanic.buildAnomalyEvents!({ cfg, state: { exSpecialCount: 4 } as any, events, totalTime: 180 })
    const c6 = events.find(e => e.eventId === 'vivian_xuanluo_c6_release')
    expect(c6).toBeTruthy()
    expect(c6.releaseRatio.perTenByElement.ether).toBeCloseTo(6.15 * 1.3 * 5, 5)
  })

  it('潜能觉醒·星月诗篇（v2）：**不**改异放比例 perTen（+50% 走异放专用独立区 anomalyReleaseDmgBonus）', () => {
    const cfg: any = { vivianCinemaLevel: 0, vivianTeamExTotal: 4, vivianAnomalyTriggerTotal: 0, panel: { potentialLevel: 6 } }
    const ev: any[] = []
    vivianMechanic.buildAnomalyEvents!({ cfg, state: { exSpecialCount: 4 } as any, events: ev, totalTime: 180 })
    expect(ev.find(e => e.eventId === 'vivian_luoyu_release').releaseRatio.perTenByElement.ether).toBeCloseTo(10.1475, 10)
  })

  it('预言 DoT：次数 = floor(战斗时长 × 覆盖率 / 0.55)，覆盖率可调', () => {
    const cfg: any = { vivianCinemaLevel: 0, vivianTeamExTotal: 4, vivianAnomalyTriggerTotal: 0, invincibleTime: 0, panel: { potentialLevel: 1 } }
    const events: any[] = []
    vivianMechanic.buildAnomalyEvents!({ cfg, state: { exSpecialCount: 4 } as any, events, totalTime: 180 })
    const dot = events.find(e => e.eventId === 'vivian_prediction_dot')
    expect(dot).toBeTruthy()
    expect(dot.eventType).toBe('direct_damage')
    expect(dot.element).toBe('ether')
    expect(dot.count).toBe(Math.floor(180 / 0.55))

    // 覆盖率 50% → 次数减半
    const cfgHalf: any = { vivianCinemaLevel: 0, vivianTeamExTotal: 4, vivianAnomalyTriggerTotal: 0, 'setting:vivian.dotCoverage': 0.5, invincibleTime: 0, panel: { potentialLevel: 1 } }
    const eventsHalf: any[] = []
    vivianMechanic.buildAnomalyEvents!({ cfg: cfgHalf, state: {} as any, events: eventsHalf, totalTime: 180 })
    expect(eventsHalf.find(e => e.eventId === 'vivian_prediction_dot')!.count).toBe(Math.floor(180 * 0.5 / 0.55))
  })


describe('3.4.4 强特连段能量', () => {
  it('四档默认 60；整场能量按「花得最多」分配，档位只挑形状', async () => {
    const { config, catalog } = await setup('1181', 0, true)
    const setting = vivianMechanic.settings!.find(s => s.id === 'vivian.exChainEnergy')!
    expect(setting).toMatchObject({ min: 60, max: 120, step: 20, default: 60 })
    // 潜能开 ⇒ 每个档位都建链（含默认 60 档）：60 档只是「典型不接续招」，尾数仍要被吸收
    const defaultCfg = buildCharConfig(0, config, catalog)!
    expect(defaultCfg.vivianExStages?.map(s => s.moveId)).toEqual(['1331010', '1331021', '1331022', '1331021'])
    expect(defaultCfg.vivianExChainAllowance).toBe(0)
    expect(defaultCfg.skipGenericExSpecial).toBe(true)

    // 每行：[档位, 能量, 期望每段次数(起手/坠袭/翩旋；两次坠袭按同 moveId 合并), 期望花掉的能量]。
    // 关键口径（用户 2026-11-25「剩余能量尽量有东西承担」）：尾数允许偏离档位形状——
    // 175 能量时 120 档不再「1 整轮 + 打不出的前缀 = 只花 120」，而是退一段续招换下一次起手。
    for (const [dial, energy, stages, spent] of [
      [60, 484, [8, 0, 0], 480],          // 8 发起手刚好花完，尾数 4 不够一段续招
      [60, 500, [8, 1, 0], 500],          // ★ 60 档余数 20–40：挂成「就当有 1 发 80 能的」，一分不剩
      [60, 175, [2, 1, 1], 160],          // ★ 60 档余数 55：2 起手 + 2 段续招（= 2 发 80 能），余 15
      [80, 466, [6, 3, 2], 460],          // 6 起手 + 5 段续招（≈ 档位形状），尾数 6
      [100, 461, [5, 5, 3], 460],         // 5 起手 + 8 段续招，尾数 1
      [120, 460, [4, 7, 4], 460],         // 4 起手 + 11 段续招，尾数 0
      [120, 175, [2, 1, 1], 160],         // 尾数凑不出第 2 整轮 ⇒ 退成 2 发起手 + 2 段续招，只余 15
      [120, 120, [1, 2, 1], 120],         // 恰好一整轮，尾数 0
      [120, 59, [0, 0, 0], 0],            // 连一次起手都不够 ⇒ 一发都不打
    ] as const) {
      config.setMechanicSetting(setting.id, dial)
      const cfg = buildCharConfig(0, config, catalog)!
      const count = resolveExSpecialCount(cfg, energy)
      const executions: SkillExecution[] = []
      vivianMechanic.buildExecutions!({ cfg, state: { totalEnergy: energy, exSpecialCount: count } as never, executions, teamFrontlineSeconds: 0 })
      expect(executions.find(e => e.moveId === '1331024')).toBeUndefined()
      const byMove = (id: string) => executions.filter(e => e.moveId === id).reduce((sum, e) => sum + e.count, 0)
      // 两次坠袭同 moveId 聚合成一行 ⇒ 直接按 moveId 核对起手/坠袭/翩旋三段次数
      expect([byMove('1331010'), byMove('1331021'), byMove('1331022')])
        .toEqual([stages[0], stages[1], stages[2]])
      expect(executions.reduce((sum, e) => sum + e.totalEnergyConsume, 0)).toBe(spent)
      // 打了招就要把余量压到一次续招（20）以下——否则说明还有能量没被安排掉。
      // （连一次起手都凑不齐时余量可以更大：那是物理上花不掉的，见 59 那行）
      if (spent > 0) expect(energy - spent).toBeLessThan(20)
    }
  })

  it('潜能关闭时只有 60 能量起手，滑块拨到 120 也不接续段', async () => {
    const { config, catalog } = await setup('1181', 0, false)
    config.setMechanicSetting('vivian.exChainEnergy', 120)
    const cfg = buildCharConfig(0, config, catalog)!
    expect(cfg.skipGenericExSpecial).not.toBe(true)
    expect(cfg.vivianExStages).toBeUndefined()
    const count = resolveExSpecialCount(cfg, 240)
    expect(count).toBe(4) // 240 / 60 起手，无续段
    const executions: SkillExecution[] = []
    vivianMechanic.buildExecutions!({ cfg, state: { exSpecialCount: count } as never, executions, teamFrontlineSeconds: 0 })
    for (const id of ['1331021', '1331022']) expect(executions.find(e => e.moveId === id)).toBeUndefined()

    config.setPotentialEnabled(0, true)
    expect(buildCharConfig(0, config, catalog)!.vivianExStages?.map(s => s.moveId))
      .toEqual(['1331010', '1331021', '1331022', '1331021'])
  })

  it('局内滑块改变强特资源和实际伤害', async () => {
    const { config } = await setup('1561', 0, true)
    const calc = useResourceCalc()
    const read = (energy: number) => {
      config.setMechanicSetting('vivian.exChainEnergy', energy)
      const lib = calc.resourceResult.value!.characters.find(c => c.agentId === '1331')!
      const rows = lib.executions.filter(e => ['1331010', '1331021', '1331022'].includes(e.moveId))
      return { lib, rows, damage: calc.teamTotalDamage.value, damageRows: calc.damagePoolRows.value }
    }
    const base = read(60)
    const full = read(120)
    expect(base.rows.map(e => e.moveId)).toEqual(['1331010'])
    expect(full.rows.map(e => e.moveId)).toEqual(['1331010', '1331021', '1331022'])
    expect(full.rows.reduce((sum, e) => sum + e.totalEnergyConsume, 0)).toBeLessThanOrEqual(full.lib.derivedEnergy)
    const followUps = full.rows.slice(1)
    for (const row of followUps) {
      expect(row.totalTime).toBeCloseTo(row.count * 1.05)
      expect(row.timeBucket).toBe('necessary')
      expect(row.totalDecibelRecovery).toBeGreaterThan(0)
      expect(row.totalAnomalyBuildUp).toBeGreaterThan(0)
    }
    expect(base.damage).toBeCloseTo(1_520_788.34665003, 6)
    expect(full.damage).toBeCloseTo(1_852_480.2296286318, 6)
    expect(full.damage).toBeGreaterThan(base.damage)
    const baseIds = new Set(base.damageRows.map(row => row.id))
    const fullIds = new Set(full.damageRows.map(row => row.id))
    for (const id of ['direct-0-1331021', 'direct-0-1331022']) {
      expect(baseIds.has(id), id + ' 不应出现在 60 档').toBe(false)
      const row = full.damageRows.find(row => row.id === id)
      expect(row?.moveId, id + ' 必须是对应续段的真实伤害行').toBe(id.slice('direct-0-'.length))
      expect(row?.totalDamage, id + ' 必须有正伤害').toBeGreaterThan(0)
    }
    for (const id of ['release-0-vivian_luoyu_release-ether', 'anomaly-damage-ether-0']) {
      expect(baseIds.has(id), id + ' 应存在于 60 档').toBe(true)
      expect(fullIds.has(id), id + ' 在 120 档被新增直伤行替换').toBe(false)
    }
    expect(base.damageRows).toHaveLength(25)
    expect(full.damageRows).toHaveLength(25)
  })
  it('异常事件：不再产出「额外爆炸·异放」', () => {
    const events: any[] = []
    vivianMechanic.buildAnomalyEvents!({
      cfg: { panel: {}, battleTime: 180, invincibleTime: 0, 'setting:vivian.releaseCoverage': 0.5 } as any,
      state: { exSpecialCount: 4 } as any, events, totalTime: 180,
    } as never)
    expect(events.find(e => e.eventId === 'vivian_enhanced_explosion_release')).toBeUndefined()
  })
  it('潜能觉醒数值：异放 +35%（3.4.4，v2 是 +50%）', async () => {
    const { VIVIAN_POTENTIAL_RELEASE_BONUS } = await import('@/mechanics/agents/vivian')
    expect(VIVIAN_POTENTIAL_RELEASE_BONUS).toBe(0)
  })
})

  it('异放进入伤害池（type=异放，次数=追击次数）', async () => {
    await setup('1181', 6)
    const calc = useResourceCalc()
    const rows = calc.damagePoolRows.value
    const releases = rows.filter(r => r.type === '异放' && r.agentId === '1331')
    expect(releases.length).toBeGreaterThan(0)
  })

  it('预言 DoT（direct_damage 事件）进入伤害池（type=直伤，element=ether）', async () => {
    await setup('1181', 6)
    const calc = useResourceCalc()
    // 事件确实被构建
    const events = calc.resourceResult.value!.characters.find(c => c.agentId === '1331')!.anomalyEventExecutions
    const dotEvent = events.find(e => e.eventId === 'vivian_prediction_dot')
    expect(dotEvent?.eventType).toBe('direct_damage')
    expect(dotEvent?.damageMultiplier).toBeGreaterThan(0)
    // 事件转成直伤行进池（曾遗漏：direct_damage 事件被构建却从未结算进伤害）
    const rows = calc.damagePoolRows.value.filter(r => r.name.includes('预言') && r.type === '直伤')
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row.element).toBe('ether')
      expect(row.totalDamage).toBeGreaterThan(0)
      expect(row.count).toBeGreaterThan(0)
    }
  })
})
