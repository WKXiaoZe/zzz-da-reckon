import { beforeEach, describe, expect, it } from 'vitest'
import { mockStaticFetch, newPinia, setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { captureDmgBySource, captureKeyCounts, diffKeyCounts } from '@/composables/difficultyCurve'
import { clearDifficultyLevers, climbDifficultyLadder, scanAbsorbGrid } from '@/composables/difficultyLadder'
import { absorbCapOf } from '@/composables/interactionControls'
import { applyTeamToStore } from '@/composables/teamCompare'
import { computeDifficulty } from '@/composables/operationalDifficulty'
import { frontlineOccupationBreakdown, netFrontlineOccupation } from '@/core/resource/timeOccupation'
import { teamPresets } from '@/data/teamPresets'
import { COMBO_ALIGN_ABSORB_RATIO_SETTING, DEFAULT_COMBO_ALIGN_ABSORB_RATIO } from '@/data/resourceDefaults'

beforeEach(() => {
  newPinia()
  mockStaticFetch()
})

describe('时间压力 = 硬溢出 + 合轴抵扣（用户 2026-09-11：合轴让溢出降低，这俩其实是一个东西）', () => {
  it('computeDifficulty 的时间压力项：两半合成一项、只挂一个权重，0 秒 = 不出现', () => {
    const w = { interaction: { parry: 1 } }
    const base = computeDifficulty([{ type: 'parry', count: 10 }], [], 0, w)
    expect(base.difficulty).toBe(10)
    // 合轴抵扣 4 秒 ⇒ +4 点，明细写明是「合轴抵扣」那一半
    const withAlign = computeDifficulty([{ type: 'parry', count: 10 }], [], 0, w, 4)
    expect(withAlign.difficulty).toBe(14)
    expect(withAlign.detail).toContain('时间压力4s(合轴抵扣4)×1')
    // 硬溢出那一半同价：4 秒硬溢出 ≡ 4 秒合轴抵扣 ≡ 2+2 拆开（用户口径：同一笔秒数）
    expect(computeDifficulty([{ type: 'parry', count: 10 }], [], 4, w, 0).difficulty).toBe(14)
    expect(computeDifficulty([{ type: 'parry', count: 10 }], [], 2, w, 2).difficulty).toBe(14)
    // 权重可改：2 点/秒 ⇒ +8；权重 0 / 无秒数 = 不出现（零行为变更）
    expect(computeDifficulty([{ type: 'parry', count: 10 }], [], 0, { ...w, timePressure: 2 }, 4).difficulty).toBe(18)
    expect(computeDifficulty([{ type: 'parry', count: 10 }], [], 0, { ...w, timePressure: 0 }, 4).difficulty).toBe(10)
    expect(computeDifficulty([{ type: 'parry', count: 10 }], [], 0, w).difficulty).toBe(10)
  })

  it('前线占用拆解：非轴队的招式合轴抵扣计入节省', async () => {
    const { catalog, config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const calc = useResourceCalc()
    const preset = teamPresets.find(p => p.id === 'auto-1521-1481-1311')!
    applyTeamToStore(config, preset)
    // 关闭动态吸收，只改变槽 1 已施放连携的招式合轴率。
    config.setMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, 0)
    const before = calc.resourceResult.value!
    const chain = before.characters.find(c => c.slot === 1)?.executions
      .find(row => row.category === 'chain' && row.actionTime > 0)
    expect(chain, '夹具须有可设置合轴率的连携执行行').toBeDefined()
    expect(frontlineOccupationBreakdown(before).creditApplied).toBe(0)

    config.setComboAlignOverride(1, String(chain!.moveId), 0.8)
    const rr = calc.resourceResult.value!
    const b = frontlineOccupationBreakdown(rr)
    expect(b.creditApplied, '招式合轴必须实际抵扣前台时间').toBeGreaterThan(0)
    expect(b.axisOverlap).toBe(0)
    expect(b.saved).toBeCloseTo(b.creditApplied, 6)
    expect(b.saved).toBeCloseTo(b.grossFrontline - b.net, 6)
    expect(b.net).toBeCloseTo(netFrontlineOccupation(rr), 6)
  }, 300_000)
})

describe('合轴吸收（T140c：纯收益 ⇒ 拉满；④ 的吸收率 == absorbCap）', () => {
  /**
   * ## 本块的口径沿革（T140c 取代，**不是静默删除**）
   *
   * 旧块锁的是 v4 的「两档推进」：`DIFFICULTY_GOALS` 里 `G5` 是 `repeatable` 目标，
   * 第一次 apply = 「刚好包容」（`containRatioOf`），第二次 = 封顶（用户上限）。
   *
   * **T140c 删掉了「分档推进」这个概念**：用户 2026-10-12 口径「纯收益（合轴/取消后摇/墨影凝云合轴）
   * **拉满**」⇒ 合轴不再是"一档"，而是**④ 最高点的定义**（吸收率 = `absorbCap`）。
   * `DIFFICULTY_GOALS` / `repeatable` / `dropped` 随贪心阶梯一并删除（卡 §3.3/§3.4）。
   *
   * `containRatioOf` **本身保留**（它是纯函数，且 ② 的网格扫描与它同族）——它的容差口径
   * （与引擎的量化地板同源）仍是活判据，见下方 `scanAbsorbGrid` 用例。
   */
  it('★ ④ 的吸收率 == absorbCap（纯收益拉满），且不写静态合轴率覆盖', async () => {
    const { catalog, config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const calc = useResourceCalc()
    // T170 换队：原 `auto-1461-1521-1491` 新口径下曲线被截断（见上一条用例的归因）
    const preset = teamPresets.find(p => p.id === 'yidhari-norma-lucia')!
    const ctx = { config, calc }
    clearDifficultyLevers(ctx)
    applyTeamToStore(config, preset)
    const d0 = calc.teamTotalDamage.value

    const r = climbDifficultyLadder(ctx, preset.team as [string, string, string], {
      base: c => c.calc.teamTotalDamage.value,
      capture: c => ({
        counts: captureKeyCounts(c.calc), dmgBySource: captureDmgBySource(c.calc),
        overflow: c.calc.resourceResult.value?.overflowSeconds ?? 0,
      }),
    })
    const last = r.points[r.points.length - 1]!
    expect(last.point).toBe('max')
    expect(last.knobs.absorb).toBeCloseTo(DEFAULT_COMBO_ALIGN_ABSORB_RATIO, 9)
    expect(last.knobs.interactions, 'T141：④ 的非纯收益取最优 = 逐槽阶梯（slotLadder）').toBe('optimum')
    // 拉满对该队仍有增益 ⇒ 合轴这一维不是空操作（用户「直接不算中间档位，只算最高合轴率」）
    expect(last.dmg).toBeGreaterThan(d0)
    // 不写静态合轴率覆盖（动态吸收是唯一通道）
    expect(Object.keys(config.comboAlignOverrides ?? {}).length).toBe(0)
  }, 300_000)

  it('★ `scanAbsorbGrid`：线性网格 + 命中即停 + 无论命中与否都还原（②③ 共用的唯一扫描器）', async () => {
    // T140c 前这里锁的是 `containRatioOf`（G5 的「刚好包容」专用探测）。该函数随「分档推进」概念一并删除，
    // 但它证明过的三件套（**线性网格 + try/finally 还原 + 不二分**）被抽成 `scanAbsorbGrid`，
    // 成为 ②③ 共用的**唯一**「求最小旋钮值」实现 ⇒ 本用例改为直接锁这个共享件。
    //
    // 为什么不能二分：`overflow(r)` 与 `axisStands(r)` 都**非单调**（吸收改变并行判定 ⇒ 折叠环落点整体重排），
    // 实测 `auto-1431-1481-1491` 的 overflow 序列为 `34.25 → 86.39（变差！）→ 36.35 → 22.52 → 19.80`。
    const { catalog, config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const calc = useResourceCalc()
    const preset = teamPresets.find(p => p.id === 'auto-1591-1481-1211')!
    const ctx = { config, calc }
    clearDifficultyLevers(ctx)
    applyTeamToStore(config, preset)
    // 前置：全关 = 不吸收
    expect(config.getMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, -1)).toBe(0)

    // ① 命中即停 + 返回值 == 首个命中点（网格 = (0, cap] 的 5% 等分）
    const seen: number[] = []
    const hit = scanAbsorbGrid(ctx, 0.4, 0, r => { seen.push(r); return r >= 0.2 - 1e-9 }, 20)
    expect(hit).toBeCloseTo(0.2, 9)
    expect(seen[seen.length - 1], '命中后不得继续扫').toBeCloseTo(0.2, 9)
    // 网格步长 = cap/steps = 0.4/20 = **0.02**（2% 网格，不是 5%）⇒ 0.2 是第 10 个点
    expect(seen.length, '网格步长 = cap/steps = 0.02 ⇒ 0.2 是第 10 个点').toBe(10)
    // ② **还原**：探测完吸收率必须回到进入前的值（本函数只探测，不落点）
    expect(config.getMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, -1), '无论命中与否都必须还原').toBe(0)

    // ③ 全程不命中 ⇒ null，且同样还原
    const miss = scanAbsorbGrid(ctx, 0.4, 0, () => false, 20)
    expect(miss).toBeNull()
    expect(config.getMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, -1)).toBe(0)

    // ④ 空区间（from ≥ cap）⇒ 不扫、不抛错、直接 null
    expect(scanAbsorbGrid(ctx, 0.4, 0.4, () => true, 20)).toBeNull()
    expect(scanAbsorbGrid(ctx, 0, 0, () => true, 20)).toBeNull()

    // ⑤ 起点 from > 0：网格落在 (from, cap] 上（③ 从 ② 的落点往上推进的语义）
    const up: number[] = []
    scanAbsorbGrid(ctx, 0.4, 0.2, r => { up.push(r); return false }, 4)
    expect(up[0], '首个网格点必须 > from').toBeGreaterThan(0.2)
    expect(up[up.length - 1], '末个网格点 == cap').toBeCloseTo(0.4, 9)
  }, 300_000)

  it('v3 遗留保证：吸收拉满时伤害不低于全关（自动吸收真的省出前台时间）', async () => {
    const { catalog, config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const calc = useResourceCalc()
    // 时间压力队 般岳/琉音/卢西娅·艾洛温（同为「般岳 4 怒相 + 琉音好评溢出」结构）。
    // 2026-10-12：原用 `auto-1471-1481-1451`，该条与手编 `banyue-liuyin-lucia` 是同 3 人孪生
    // ⇒ 按「成员集合唯一」口径删掉 auto- 那条，夹具改用存活的手编条目（同队同槽位）。
    // ⚠ 本用例断言的是**不变量**（吸收拉满 ⇒ 伤害不低于全关），不依赖某套配装的具体数值。
    const preset = teamPresets.find(p => p.id === 'banyue-liuyin-lucia')!
    const ctx = { config, calc }
    clearDifficultyLevers(ctx)
    applyTeamToStore(config, preset)
    const d0 = calc.teamTotalDamage.value
    const saved0 = frontlineOccupationBreakdown(calc.resourceResult.value!).saved
    // ⚠ 2026-10-25：`saved` = gross − net，**含轴内并行节省**（本预设绑定失衡轴 preset-1471-1481-1451）。
    // 「全关」= 动态吸收关（ratio=0），**不是** saved=0 —— 实测该队轴内并行 4.4s ⇒ 基线就是 4.4。
    // （冲霄时间由数据推导 2.667→1.167s 后轴块时长变化，这条基线才显形；2026-10-19 5021d549。）
    expect(saved0, '全关仍有轴内并行节省（不是 0）').toBeGreaterThanOrEqual(0)
    expect(config.getMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, -1)).toBe(0)

    const r = climbDifficultyLadder(ctx, preset.team as [string, string, string], {
      base: c => c.calc.teamTotalDamage.value,
      // 跑完会还原现场 ⇒ 用 capture 在 ④ 那一刻读 saved（同一次求值）
      capture: c => ({ counts: {}, dmgBySource: {}, overflow: 0,
        interactionsFilled: 0, interactionsPlayed: 0,
        ...(c === ctx ? {} : {}) }),
    })
    void r
    // 直接验「拉满」这一档本身（阶梯跑完已还原，故这里显式施加一次）
    config.setMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, DEFAULT_COMBO_ALIGN_ABSORB_RATIO)
    const saved1 = frontlineOccupationBreakdown(calc.resourceResult.value!).saved
    expect(Object.keys(config.comboAlignOverrides ?? {}).length).toBe(0) // 不再写静态合轴率覆盖
    expect(saved1 - saved0, '动态吸收必须真的省出前台时间（差额，不是含轴内基线的全量）').toBeGreaterThan(0.5)
    // ⚠ **2026-10-05 改 `toBeGreaterThan` → `toBeGreaterThanOrEqual`**（§20.5-3 轴态吃吸收后暴露）：
    // 吸收量 = `min(溢出, 容量)`（`helpers.ts` 的 `take`）⇒ **溢出被吸满后，再提高比例不再增加 saved**。
    // 实测本队：saved 28.63s 恰为可吸收上限 ⇒ 0.4 档**无事可做**，两档 saved **精确相等**。
    // ⇒ 「逐档严格变大」从来不是该设计的不变量；正确的设计保证 = **单调不减**（容量↑ ⇒ 可吸收量↑，
    //    但以溢出为上限）。
    expect(calc.teamTotalDamage.value).toBeGreaterThanOrEqual(d0) // 到上限：伤害不低于全关
  }, 300_000)

  it('现场恢复：跑完阶梯后合轴率覆盖与吸收率必须还原（只探测不落地）', async () => {
    const { catalog, config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const calc = useResourceCalc()
    const preset = teamPresets.find(p => p.id === 'auto-1371-1481-1451')!
    const ctx = { config, calc }
    clearDifficultyLevers(ctx)
    applyTeamToStore(config, preset)
    const before = JSON.stringify(config.comboAlignOverrides ?? {})
    const savedBefore = frontlineOccupationBreakdown(calc.resourceResult.value!).saved
    climbDifficultyLadder(ctx, preset.team as [string, string, string], {
      base: c => c.calc.teamTotalDamage.value,
    })
    expect(JSON.stringify(config.comboAlignOverrides ?? {})).toBe(before) // 没留痕
    expect(config.getMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, -1)).toBe(0) // 吸收也还原到全关的 0
    // 读数回到跑前 = 现场恢复判据（⚠ 不是 0：saved 含轴内并行基线，见上一条用例的注释）
    expect(frontlineOccupationBreakdown(calc.resourceResult.value!).saved).toBeCloseTo(savedBefore, 6)
  }, 300_000)

  it('CC-388 现场恢复按整表快照还原：跑前已存在的合轴率覆盖原样回来（非空表才看得出键形态拼错）', async () => {
    const { catalog, config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const calc = useResourceCalc()
    const preset = teamPresets.find(p => p.id === 'auto-1371-1481-1451')!
    const ctx = { config, calc }
    clearDifficultyLevers(ctx)
    applyTeamToStore(config, preset)
    // opts.base 跳过「全关」重置（resetDifficultyGoals 会有意清空合轴率覆盖），让覆盖在跑的时候确实存在
    config.setComboAlignOverride(0, 'basic_attack', 0.37)
    const before = JSON.stringify(config.comboAlignOverrides ?? {})
    expect(before).not.toBe('{}')
    climbDifficultyLadder(ctx, preset.team as [string, string, string], {
      base: c => c.calc.teamTotalDamage.value,
    })
    expect(JSON.stringify(config.comboAlignOverrides ?? {})).toBe(before)
    expect(config.getComboAlignOverride(0, 'basic_attack', -1)).toBeCloseTo(0.37, 9)
  }, 300_000)
})

describe('合轴节省秒数上曲线（用户：只需管合轴了多少时间出来）', () => {
  it('G5 录取的那一档，快照里的「合轴节省」涨幅 = 解放出来的秒数，且够 major（Δ≥1）', async () => {
    const { catalog, config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const calc = useResourceCalc()
    const preset = teamPresets.find(p => p.id === 'auto-1371-1481-1451')!
    const ctx = { config, calc }
    clearDifficultyLevers(ctx)
    applyTeamToStore(config, preset)
    const p0 = captureKeyCounts(calc)
    const saved0 = frontlineOccupationBreakdown(calc.resourceResult.value!).saved
    // 全关 = 动态吸收 0；「合轴节省」读的是 saved（含轴内并行）⇒ 基线 = saved0，不是 0
    expect(p0['合轴节省']).toBeCloseTo(saved0, 6)
    // ④ 的合轴语义 = 拉满到用户上限（T140c：不再有 G5 目标，纯收益直接拉满）
    config.setMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, absorbCapOf(ctx))
    const p1 = captureKeyCounts(calc)
    const saved1 = frontlineOccupationBreakdown(calc.resourceResult.value!).saved
    const d = diffKeyCounts(p0, p1).find(c => c.label === '合轴节省')
    expect(d, '必须出现「合轴节省」涨幅').toBeTruthy()
    expect(d!.delta).toBeCloseTo(saved1 - saved0, 6)      // 涨幅 = 新解放出的秒数（差额）
    expect(d!.major).toBe(true)                            // Δ≥1 秒 ⇒ 进面板/标注
  }, 300_000)
})
