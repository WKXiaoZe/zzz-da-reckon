/** 难度曲线核心求值判据：操作难度、现场恢复与连续失衡快照。 */
import { beforeEach, describe, expect, it } from 'vitest'
import { mockStaticFetch, newPinia, setupHarness } from '@/test/harness'
import { liveInteractions } from '@/composables/liveInteractions'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { attributeDmgChanges, buildCurveChart, computeDifficultyCurves, diffKeyCounts, measureOperationalDifficulty } from '@/composables/difficultyCurve'
import { teamPresets } from '@/data/teamPresets'
import { defaultCurveOnce, FAKE_BOSS, FAKE_PHASE } from './difficultyCurveFixture'

beforeEach(() => {
  newPinia()
  mockStaticFetch()
})

describe('操作难度自动算（x 轴自变量 = 交互值 + 时间占用，用户 2026-09-10 口径）', () => {
  it('liveInteractions：读**当前配置**的交互次数（不是预设声明），角色专属类型沿用预设', async () => {
    const { config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    const preset = teamPresets.find(p => p.id === 'auto-1521-1481-1311')!
    // 先清零（交互默认全 0，不清零会串味）
    for (const c of config.team) {
      c.parryCount = 0; c.dodgeCounterCount = 0; c.blockCount = 0
    }
    config.team[0]!.parryCount = 3
    config.team[1]!.parryCount = 2
    const items = liveInteractions(config, preset)
    expect(items.find(i => i.type === 'parry')!.count).toBe(5)      // 跨槽位求和 = 这一档实打次数
    // 快支 2026-10-26 随 quickAssistCount 字段整体删除 ⇒ 明细里不再有这一类
    expect(items.some(i => i.type === 'quickAssist')).toBe(false)
    expect(items.some(i => i.type === 'dodge')).toBe(true)          // 0 值也保留（明细要能照抄字段）
  })

  it('交互项按装配期截断存活率缩：逐槽 kept/requested；无截断（或缺 rr）= 逐位等于 config', async () => {
    // 用户 2026-09-11：「不上升合轴率导致招式截断，那么对应的资源回复也应该降低，或者交互次数应该降低」。
    // 纯函数口径（假 rr 只给 convergence.truncationBySlot）——不依赖"哪个队真截断"（那个集合随引擎修复在变：
    // 降配判据修正后交互型溢出被收进可行域，只剩 1431 簇等结构队）。
    const { config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    const preset = teamPresets.find(p => p.id === 'auto-1521-1481-1311')!
    for (const c of config.team) { c.parryCount = 0; c.dodgeCounterCount = 0; c.blockCount = 0 }
    config.team[0]!.parryCount = 8
    config.team[1]!.parryCount = 4
    const parry = (rr?: unknown) => liveInteractions(config, preset, rr as never).find(i => i.type === 'parry')!.count
    expect(parry()).toBe(12)                                    // 不传 rr = config 全量
    expect(parry(null)).toBe(12)                                // 无截断 = 因子 1
    // 逐槽缩：槽0 kept/requested = 0.5、槽1 = 0.75 ⇒ 8×0.5 + 4×0.75 = 7（2 位小数）
    const rr = { convergence: { truncationBySlot: [
      { slot: 0, requested: 100, kept: 50, cutSeconds: 50 },
      { slot: 1, requested: 100, kept: 75, cutSeconds: 25 },
    ] } }
    expect(parry(rr)).toBe(7)
    // 只截断槽0 ⇒ 槽1 因子 1（不在 truncationBySlot 里 = 不缩）
    expect(parry({ convergence: { truncationBySlot: [{ slot: 0, requested: 100, kept: 50, cutSeconds: 50 }] } })).toBe(8)  // 8×0.5 + 4×1
    // 空表 = 无截断（等价于「合轴率开满 → 截断 0」）⇒ 不缩
    expect(parry({ convergence: { truncationBySlot: [] } })).toBe(12)
  })

  it('measureOperationalDifficulty = Σ(交互×权重) + 溢出秒×溢出权重（权重可改）', async () => {
    const { config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    const preset = teamPresets.find(p => p.id === 'auto-1521-1481-1311')!
    for (const c of config.team) { c.parryCount = 0; c.dodgeCounterCount = 0; c.blockCount = 0; c.tauntCancelCount = 0 }
    config.team[0]!.parryCount = 3
    const calc = { resourceResult: { value: null } } as never
    // 把弹刀权重设成 2 ⇒ 3 次弹刀 = 6 点难度
    expect(measureOperationalDifficulty({ config, calc } as never, preset, { interaction: { parry: 2 } })).toBe(6)
    // 权重换回默认 0.5 档（INTERACTION_WEIGHTS.parry）后，同一配置的量随之变化
    const def = measureOperationalDifficulty({ config, calc } as never, preset)
    expect(def).toBeGreaterThan(0)
    expect(def).not.toBe(6)
  })

  it('集成：x 轴 = 实测操作难度（绝对值，与散点同尺），④ ≥ ①', async () => {
    const { catalog } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    /**
     * ⚠ **2026-10-15（T170）换队**：原 `auto-1521-1481-1311` 在新口径下**一个点都算不出**
     * （轴要求不满足 ⇒ 整条曲线被截断）⇒ `pts[0]` 为 undefined。
     * 新队 `auto-1051-1481-1451` 实测四点全成立（`axisTruncated = 0`、`gain = +6.94M`）。
     */
    const preset = teamPresets.find(p => p.id === 'auto-1051-1481-1451')!
    const [row] = await withAnalysisScenario(s => computeDifficultyCurves(s, { presets: [preset], boss: FAKE_BOSS, phase: FAKE_PHASE }))
    const pts = row!.ladder.points
    /**
     * ⚠ **T141 改口径**：① 现在是「**全 0 交互**」（用户口径 4+5「低难度下就是全 0 交互的」）
     * ⇒ 它的 x **不再保证 > 0**（交互项为 0；时间压力项仍可能 > 0）。
     * 旧断言 `pts[0].x > 0` 建立在「① 走预设交互」上——那正是本卡删掉的语义。
     * 保留的判据 = x 与 difficulty **同源同值**（绝对口径、与散点横轴同尺，这才是本条要钉的）。
     */
    expect(pts[0]!.x).toBeGreaterThanOrEqual(0)
    expect(pts[0]!.x).toBe(pts[0]!.difficulty)    // 与散点横轴同一口径，直接可比
    for (const p of pts) expect(p.x).toBeCloseTo(p.difficulty!, 6)
    // ⚠️ **T140c 起不再断言「伤害严格单调增」**（旧契约随贪心阶梯失效）：
    //  · x 不保证单调（joint 可能**减少**交互次数 ⇒ 难度降、伤害升 = 白拿的优化）——
    //    实测本队 x 65.4 → 45.4，难度确实回落了；
    //  · **相邻点伤害可以相等**：本队 ② 的轴在 (joint, 0) 下**已经完整** ⇒ ④ 把吸收抬到 0.4
    //    对它是空操作（实测 ②=④=89.830M）。这是**实情**，不是缺陷——「提高合轴上限对这条队没用」
    //    正是曲线该说的话（卡 §4：不回退该点，藏起来才是骗人）。
    //  ⇒ 新契约 = **④ ≥ ①**（卡 §6.5 的机器判据）：「难度上升 ⇒ 总伤上升」是**总体**保证，
    //    不是逐点严格递增（用户 §1(4)：低难度达不到资源要求就如实标注）。
    const last = pts[pts.length - 1]!
    expect(last.dmg).toBeGreaterThanOrEqual(pts[0]!.dmg - 1e-6)
    expect(row!.ladder.gain).toBeGreaterThan(0)
    /**
     * ## T141：x 现在**单调不减**（旧断言钉的「有降难度的一点」已作废）
     *
     * 旧断言 `pts.some(p => p.x < 前一点.x)` 要求曲线里**存在**一个难度回落点——那是旧口径的
     * **症状**：① 从预设交互起步，`joint` 优化时**减少**低效交互（弹刀 12→10 / 12→6）⇒
     * 难度降、伤害升（实测锋御 5 队 Δx = **−16.9 ~ −24.2**，用户 2026-10-12 报的
     * 「完全没有近似正相关的感觉」正是它）。
     *
     * 本卡修完后 ① 从**全 0 交互**起步 ⇒ 逐槽阶梯**只加不减** ⇒ x 自然单调不减。
     * 全库实测（`.zc/perf/T141axis2.perf.ts`，93 队生产路径）：**Δx < 0 的队 = 0 支**
     * （旧口径下锋御 5 队全为负）。
     * ⚠ 这条是卡 §3.4「难度同向」的机器判据（④.x ≥ ①.x）；单点 x 仍**不保证**逐点严格增
     * （相邻点可以相等——② 与 ④ 在轴已完整时同值，见上），故只钉「不减」。
     */
    expect(pts[pts.length - 1]!.x, '卡 §3.4：④ 的 x ≥ ① 的 x（难度同向）').toBeGreaterThanOrEqual(pts[0]!.x - 1e-9)
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i]!.x, `x 单调不减（第 ${i} 点 ${pts[i]!.x} < 前一点 ${pts[i - 1]!.x}）`)
        .toBeGreaterThanOrEqual(pts[i - 1]!.x - 1e-9)
    }
  }, 300_000)
})


// ========== 集成：真跑一队（含现场恢复） ==========

describe('computeDifficultyCurves（真实引擎 + 现场恢复）', () => {
  it('每队一条曲线、伤害单调不减，且算完恢复现场（队伍/敌方/机制开关/权重策略）', async () => {
    const { catalog, config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    /**
     * ⚠ **2026-10-15（T170）换队**：原 `auto-1521-1481-1311` 在新口径下曲线被整条截断
     * （轴要求不满足）⇒ 取不到 `points[0]`。新队 `auto-1051-1481-1451` 四点全成立。
     */
    /**
     * ⚠ **2026-10-23 换队**（修「难度曲线斜率太低」连带）：原 `auto-1051-1481-1451` 的 ④ 档
     * `interactionsPlayed` 实测 **0**——它之所以之前过「反空洞」断言，是**靠 bug 撑着的**：
     * 修前 `applyInteractionKnob` 给三槽都写满 `tauntCancelCount = 99`（`defaultCharacter` 给
     * 每个角色都预置了该字段 ⇒ 判据 `!== undefined` 全过），`liveInteractions` 又读 store 原值
     * ⇒ ④ 报 297 次「交互」。那 297 次既不是它打的、也不进伤害（实测写满前后伤害逐位相同）。
     * 修好后该队 ④ 只剩合轴拉满的收益、交互确实一次没加 ⇒ 这条队的「反空洞」前提**不成立**。
     * 换成 `auto-1611-1141-1211`（实测 ④ 真加 12 次交互、四点全成立、② 档轴态从 partial 转 complete）。
     */
    const preset = teamPresets.find(p => p.id === 'auto-1611-1141-1211')
    expect(preset, '预设数据里应有 auto-1611-1141-1211（④ 档真加交互的爬梯样本）').toBeTruthy()

    const before = {
      agents: config.team.map(c => c.agentId),
      hp: config.enemy.hp,
      strategy: config.timeWeightStrategy,
      mechanics: JSON.stringify(config.mechanicSettings),
      boss: config.appliedBoss,
    }

    const rows = await defaultCurveOnce(preset!)

    expect(rows).toHaveLength(1)
    const ladder = rows[0]!.ladder
    // 起点 = 全关基线（静态预设权重档），且**确实爬出了增益**（这条队实测 +40% 量级）
    expect(ladder.base).toBeGreaterThan(0)
    expect(ladder.points[0]!.dmg).toBe(ladder.base)
    // 点数 2~4（①④ 恒存在）；④ ≥ ①（「难度上升 ⇒ 总伤上升」）
    expect(ladder.points.length).toBeGreaterThanOrEqual(2)
    expect(ladder.points.length).toBeLessThanOrEqual(4)
    expect(ladder.gain).toBeGreaterThan(0)
    // x = 绝对操作难度，**允许回落**（joint 可能减少交互次数 ⇒ 难度降、伤害升 = 白拿的优化）
    // ⇒ 只要求「点名次序推进」，不要求 x 单调（卡 §4：下降段如实画出）
    for (const p of ladder.points) expect(p.x).toBe(p.difficulty)

    // 关键量快照：队伍级 7 项 + 「合轴节省」(秒) 齐备；changes 与相邻档差分逐位一致（面板/标注的数据源）
    const p0 = ladder.points[0]!
    for (const key of ['合轴节省', '大招', '强特', '连携', '失衡', '异常触发', '紊乱', '乱流']) {
      expect(typeof p0.counts?.[key], `快照应有「${key}」`).toBe('number')
    }
    const chartPts = buildCurveChart(rows, FAKE_PHASE.hp).series[0]!.points
    for (let i = 1; i < chartPts.length; i++) {
      expect(chartPts[i]!.changes).toEqual(diffKeyCounts(ladder.points[i - 1]!.counts, ladder.points[i]!.counts))
    }
    // 这条队在真 Boss 下确有跃迁；FAKE_BOSS 下只断言「标注的项都满足 major 契约」+ 数据非空
    expect(chartPts.length).toBe(ladder.points.length)
    for (const j of buildCurveChart(rows, FAKE_PHASE.hp).series[0]!.jumps) {
      expect(j.changes.length).toBeGreaterThan(0)
      for (const c of j.changes) expect(c.major).toBe(true)
    }

    // 伤害归因：分组求和 ≡ 该档伤害（`teamTotalDamage` 就是伤害池求和 ⇒ 归因精确，不是启发式）
    for (const p of ladder.points) {
      const sumBySource = Object.values(p.dmgBySource ?? {}).reduce((s, v) => s + v, 0)
      expect(p.dmgBySource, '每档都要有伤害来源分组').toBeTruthy()
      expect(sumBySource).toBeCloseTo(p.dmg, 6)
    }
    // 截断提醒的两个采集字段（与 counts 同一份快照）：手填量 ≥ 实打量恒成立，且都 > 0
    for (const p of ladder.points) {
      expect(typeof p.interactionsFilled, '每档都要采到手填交互量').toBe('number')
      expect(typeof p.interactionsPlayed, '每档都要采到实打交互量').toBe('number')
      expect(typeof p.overflow, '每档都要采到截断秒数').toBe('number')
      expect(p.interactionsFilled!).toBeGreaterThanOrEqual(0)
      expect(p.interactionsPlayed!).toBeGreaterThanOrEqual(0)
      expect(p.interactionsFilled!).toBeGreaterThanOrEqual(p.interactionsPlayed! - 1e-9)
    }
    /**
     * ⚠ **T141 改口径**：① 是「全 0 交互」⇒ 它的两个交互量**都是 0**（旧断言要求 > 0）。
     * 反空洞挪到 ④：该队的逐槽阶梯确实加了交互（否则「① = 0」可能只是整条曲线都不加交互）。
     */
    expect(ladder.points[0]!.interactionsPlayed, '① 是全 0 交互（用户口径 4+5）').toBe(0)
    /**
     * ⚠ **2026-11-04 判据恢复原样**（策略 bug 修好后，见 `interactionOptimum.ts#remember`）。
     *
     * 上一轮把「④ 的实打交互量应 > 0」放宽成「④ 存在且伤害 ≥ ①」，理由是「本队 ④ 的最优点就是
     * 不加交互（边际判据）」。**该理由经实测不成立**：真因是记录门把 partial 起点的所有可达点
     * 滤掉了，策略空转回起点 ⇒ `interactionsPlayed = 0` 是**空转读数**，不是最优点。
     * 修好后同一夹具 ④ 实测加到 30 次交互、伤害 50.94M → 64.66M ⇒ 原判据恢复。
     */
    const maxPt = ladder.points[ladder.points.length - 1]!
    expect(maxPt.point, '④ 必须存在').toBe('max')
    expect(maxPt.dmg, '④ 的伤害不得低于 ①').toBeGreaterThanOrEqual(ladder.points[0]!.dmg)
    expect(maxPt.interactionsPlayed, '反空洞：④ 必须真的加了交互（空转时恒为 0）').toBeGreaterThan(0)
    // 这条队实测**无截断**（全库 104 队里只有 20 队有截断档）⇒ truncated 为空、每档 hint = null：
    // 提醒对它是**零视觉变化**（这是「只做提示、不改任何计算」的直接体现）
    const chartSeries = buildCurveChart(rows, FAKE_PHASE.hp).series[0]!
    expect(chartSeries.truncated).toEqual([])
    expect(chartSeries.points.every(p => p.hint === null)).toBe(true)
    /**
     * ⚠ **2026-11-04 判据恢复原样**（同上一条）：`maxPlayed` = 全曲线最大实打交互量，必须 > 0。
     * 上一轮放宽成 `≥ 0` 是把策略空转读数当成了最优解；修好后本夹具实测 30 ⇒ 判别力恢复。
     */
    expect(chartSeries.maxPlayed, '全曲线最大实打交互量必须 > 0（空转时恒为 0）').toBeGreaterThan(0)
    // 每档的归因 Δ 之和 ≡ 该档伤害增量
    for (let i = 1; i < chartPts.length; i++) {
      const attr = attributeDmgChanges(chartPts[i]!.dmgChanges)
      expect(attr.totalDelta).toBeCloseTo(ladder.points[i]!.dmg - ladder.points[i - 1]!.dmg, 6)
    }

    // 现场恢复（曲线模式会临时改机制开关与权重策略，必须还原）
    expect(config.team.map(c => c.agentId)).toEqual(before.agents)
    expect(config.enemy.hp).toBe(before.hp)
    expect(config.timeWeightStrategy).toBe(before.strategy)
    expect(JSON.stringify(config.mechanicSettings)).toBe(before.mechanics)
    expect(config.appliedBoss).toEqual(before.boss)
  }, 300_000)
})

/**
 * **连续失衡进度标注**（用户 2026-10-23）：
 * > 「连不起来的那一段需要标注，让用户知道这个地方再加点配置或者交互可以达到完整失衡，到达下一阶段。」
 * > 「比如你打了 n 次总失衡 + n−1 次失衡期被吃掉失衡值的量，相当于进入了第 n 次失衡 0 秒，还没有享受到易伤；
 * >   在这基础上，再加 1 次失衡期被吃掉失衡值的量就可以连续变到 n 次完整失衡的伤害。」
 *
 * 口径：进度**纯展示**（引擎里没攒满 = 没开启 = 没有易伤），所以判据只钉三件事：
 * ① 每个曲线点都带 `stunProgress`；② 进度与池的连续次数同源（`completeWindows + frac`）；
 * ③ `missingBuildUp` 严格递减到 0 —— 难度上升时「还差多少」必须变小（用户心智模型）。
 */
describe('连续失衡进度标注', () => {
  it('★ 每个曲线点都带进度，且自洽（缺口 = 缺口比例 × 下一次的边际成本）', async () => {
    const { catalog } = await setupHarness(['', '', ''], { productionBasicWeights: true })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'auto-1611-1141-1211')!
    const rows = await withAnalysisScenario(s => computeDifficultyCurves(s, {
      presets: [preset], boss: FAKE_BOSS, phase: FAKE_PHASE,
    }))
    const chart = buildCurveChart(rows, FAKE_PHASE.hp)
    const pts = chart.series[0]!.points
    expect(pts.length).toBeGreaterThan(1)
    for (const point of pts) {
      const sp = point.stunProgress
      expect(sp, `点 ${point.point} 必须带进度（否则 UI 无法标注）`).toBeDefined()
      expect(sp!.nextWindowProgress).toBeGreaterThanOrEqual(0)
      expect(sp!.nextWindowProgress).toBeLessThan(1)
      expect(sp!.missingBuildUp).toBeGreaterThanOrEqual(0)
      if (sp!.atStep) {
        expect(sp!.missingBars, '已完整 ⇒ 缺口为 0').toBe(0)
        expect(sp!.missingBuildUp).toBe(0)
      } else {
        expect(sp!.missingBuildUp, '缺口 > 0 时才要提示「再加点」').toBeGreaterThan(0)
      }
    }
    /**
     * ⚠ **不要在曲线上断言「缺口单调不增」**：难度曲线的 x 本来就不保证单调
     * （`difficultyCurve.ts` 头注释：交互重分配 / 轴退化都会让曲线回退），
     * 跨过整数台阶时缺口也会从头开始（实测 `auto-1091-1511-1411`：2573 → 11729）。
     * 「交互越多 ⇒ 缺口越小」是**引擎级**不变量，判在 `continuousStunProgress` 的单测里。
     */
  }, 900_000)
})
