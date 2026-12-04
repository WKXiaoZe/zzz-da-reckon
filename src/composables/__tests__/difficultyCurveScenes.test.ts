import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { mockStaticFetch, newPinia, setupHarness } from '@/test/harness'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { restoreStateDelta } from '@/composables/configDelta'
import { buildCurveChart, computeDifficultyCurves } from '@/composables/difficultyCurve'
import { teamPresets } from '@/data/teamPresets'
import type { BossPreset } from '@/types/bossPreset'
import { defaultCurveOnce, FAKE_BOSS, FAKE_PHASE, HEAVY_CURVE_TEST_TIMEOUT_MS } from './difficultyCurveFixture'

beforeEach(() => {
  newPinia()
  mockStaticFetch()
})

/**
 * **逐点现场差分**（T181，用户 2026-10-16「能显示其资源池吗」「我本来想看看有没有 4 失衡，伤害为什么低」）。
 *
 * 展示层要「点曲线上的点 → 看那一档的资源池」，而随点携带整份引擎结果 = 41.5KB/点（实测，LRU 24 键
 * × 10 队 × 6 档 ≈ 38MB）。改为：每点只带**现场差分**（实测 2.1KB/点），展开时重放现场 + 重算一次
 * （50–120ms）。这组判据钉住那条链的**全部前提**：
 *  ① 开了 `collectScenes` ⇒ 每行有 `sceneBase`、每点有 `scene`（**含被轴砍掉的档**）；
 *  ② **重放 + 重算出来的伤害与该点的 `dmg` 逐位相等**——这是「按需重算的资源池 = 那个点的资源池」的全部依据；
 *  ③ 关着（缺省）⇒ 不带 `sceneBase`/`scene`（载荷与行为与改动前一致）。
 */
describe('逐点现场差分（collectScenes）', () => {
  it('★ 重放每点现场 ⇒ 重算伤害与该点 dmg 逐位相等（含被轴砍掉的档）', async () => {
    const { catalog } = await setupHarness([{ agentId: '1611' }, { agentId: '1141' }, { agentId: '1211' }], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'auto-1611-1141-1211')!
    const rows = await withAnalysisScenario(s => computeDifficultyCurves(s, {
      presets: [preset], boss: FAKE_BOSS, phase: FAKE_PHASE, collectScenes: true,
    }))
    const row = rows[0]!
    expect(row.sceneBase, '开了 collectScenes ⇒ 每行带运行基线').toBeTruthy()

    /** 重放一档现场并重算（= 页面展开明细时要跑的那条链） */
    const recompute = async (scene: { base: Record<string, unknown>; delta: Record<string, unknown> }) =>
      withAnalysisScenario(s => {
        restoreStateDelta(s.config, scene.base, scene.delta)
        return s.calc.teamTotalDamage.value
      })

    const allPoints = [
      ...row.ladder.points,
      // ⚠ 被轴砍掉的档**也有现场**：用户问的「有没有 4 失衡」往往正是这些档
      ...row.ladder.axisTruncated,
    ]
    expect(allPoints.length, '本队至少要有若干档可查').toBeGreaterThan(0)
    for (const p of allPoints) {
      expect(p.scene, '每档都要带现场差分').toBeTruthy()
      const dmg = await recompute(p.scene as { base: Record<string, unknown>; delta: Record<string, unknown> })
      expect(dmg, `${p.point} 档重算伤害必须与落点读数逐位相等`).toBe(p.dmg)
    }
  }, 600_000)

  /**
   * ★ 用户口径 2026-10-16：「**低难度的计算点要说明其是自动轴（非轴）**，高难度的计算点就是
   * **完整轴模式**，要能让人看出来**难度提升、轴、和伤害提升的大致关系**」。
   *
   * ⇒ 被轴砍掉的档必须**能落图**：需要 `x`（图上横坐标）与 `ratio`（纵坐标）。
   * 缺了它们页面只能显示一个汇总列，画不出「难度 ↔ 轴 ↔ 伤害」的关系。
   */
  it('★ 被轴砍掉的档带 x 与 ratio ⇒ 能画在图上', async () => {
    const { catalog } = await setupHarness([{ agentId: '1471' }, { agentId: '1251' }, { agentId: '1451' }], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    /**
     * ⚠ 用**真实 Boss 期**（熔狱行赭 3.3）而不是 `FAKE_BOSS`：实测本队在合成 Boss 下四点全成立、
     * `axisTruncated` 为空 ⇒ 断言会因「夹具不产生该形态」而假红（踩过）。
     * ⚠ `collectScenes` 不开（本用例只关心 x/ratio 两个展示量，不需要现场差分）。
     *
     * ⚠ **2026-10-30 再换队（规则 10 四步）**：T172 选的 `auto-1461-1521-1491` 现在三点全 `complete`
     *   （partial=0、trunc=0）⇒ 反空洞断言又红。
     *   ① 量 delta：全库 102 支三人队扫描（临时用例，`computeDifficultyCurves` 单期单 Boss）——
     *      **20 支仍有 `partial` 档，但 `axisTruncated` 全库为 0**；1461-1521-1491 = partial 0。
     *   ② 根因：该队的交互补齐/轴装配在 2026-10-29~30 的轴系列改动（`53e18fb7` 轴块标签、
     *      `05470098`/`219386f9` 明王按实例结算等）之后装得下整轴 ⇒ 残疾轴消失，紧接着「被砍档」
     *      也随之消失（全库零）。③ 确认有意：这些改动都是用户裁决的轴口径，不是回退。
     *   ④ 处置：换成扫描里仍稳定的 `auto-1041-1161-1311`（3 点全 `partial`），判据保持条件式。
     */
    const bossFile = JSON.parse(readFileSync(new URL('../../../public/static/boss-presets.json', import.meta.url), 'utf8')) as { bosses: BossPreset[] }
    const realBoss = bossFile.bosses.find(b => b.id === '30052')!
    const realPhase = realBoss.phases.find(p => p.phaseId === '690501')!
    /**
     * ⚠ **T172：原样本队 `banyue-qingyi-lucia` 不再产生「被砍档」⇒ 换队 + 判据改条件式**（规则 10 四步）。
     *
     * ① 量 delta：该队阶梯四点由「有被砍档」变成全 `complete`
     *    （`.zc/perf/banyueQingyiLadder.perf.ts`：`kind=[complete,complete,complete,complete]`、`axisTruncated=0`）
     *    ⇒ 反空洞断言红。
     * ② 根因：**交互补齐的 2-环被修掉**（`computeBanyueInteractionTopUp` 的缺口不再把「已装那 N 刀
     *    自己产的喧响」当成既有收入）⇒ 该队不再落进环内成员、轴装得下了 ⇒ 被砍档消失。
     *    这是修复的**副作用方向**（轴从残缺变完整），不是判据失效。
     * ③ 确认有意：用户 2026-10-19「取消后摇纯给你送前台可利用时间也会降低吗」。
     * ④ 处置：本用例锁的是「展示层对两种形态都不撒谎」，与哪支队无关 ⇒ 取仍产生 `partial` 档的队
     *    （`.zc/perf/findTruncatedTeam.perf.ts` 扫描：`auto-1461-1521-1491` 三点全 `partial`），
     *    判据改条件式（有被砍档就逐档验 x/ratio；无则验 partial 档满足易伤判据）。
     */
    const scanPreset = teamPresets.find(p => p.id === 'auto-1041-1161-1311')!
    const [row] = await withAnalysisScenario(s => computeDifficultyCurves(s, { presets: [scanPreset], boss: realBoss, phase: realPhase }))
    const ladder = row!.ladder
    // 反空洞：本队要么有被砍档、要么有放行的残疾轴档（否则本判据对两种形态都零判别力）
    const partialPoints = ladder.points.filter(p => p.axis.kind === 'partial')
    expect(
      ladder.axisTruncated.length + partialPoints.length,
      '反空洞：本队要么有被砍的档、要么有放行的残疾轴档',
    ).toBeGreaterThan(0)
    for (const p of partialPoints) {
      expect(p.axis.kind, `${p.point} 档被放行但轴态不是 partial`).toBe('partial')
      expect(p.axis.skippedTotal, `${p.point} 档标着 partial 却零跳过`).toBeGreaterThan(0)
    }
    for (const t of ladder.axisTruncated) {
      expect(typeof t.x, `被砍档 ${t.point} 必须带 x（否则落不了图）`).toBe('number')
      expect(t.x!).toBeGreaterThanOrEqual(0)
    }
    // 展示层转换：补上 ratio（图上 y 轴口径）
    const series = buildCurveChart([row!], realPhase.hp).series[0]!
    expect(series.axisTruncated.length).toBe(ladder.axisTruncated.length)
    for (const t of series.axisTruncated) {
      expect(typeof t.ratio, '被砍档必须带 ratio（图上 y 轴）').toBe('number')
      expect(t.ratio).toBeCloseTo((t.dmg / realPhase.hp) * 100, 6)
    }
  }, 600_000)

  /**
   * ★ 用户口径 2026-10-16（二次澄清，推翻我上一版）：
   * > 「原来是砍掉了，**砍掉是正确的**，因为**残缺的数值不适合展示**。我本意是想展示**非轴模式**的数据的，
   * >   表示**模拟均匀战斗**而不是集中利用失衡易伤。」
   *
   * ⇒ 图上要画的是「同一支队**关掉轴**」的参照曲线（不是残缺档）。本用例钉三件事：
   * ① 缺省不算（载荷不变）；② 开启后每点都有配对；③ **非轴恒 ≤ 轴**（集中利用失衡易伤必然不亏——
   * 这正是用户要看的「多赚多少」；反过来说明参照值有意义）。
   */
  it('★ 非轴参照曲线：缺省不采 / 开启后逐点配对 / 数值有限', async () => {
    const { catalog } = await setupHarness([{ agentId: '1471' }, { agentId: '1251' }, { agentId: '1451' }], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'banyue-qingyi-lucia')!
    const bossFile = JSON.parse(readFileSync(new URL('../../../public/static/boss-presets.json', import.meta.url), 'utf8')) as { bosses: BossPreset[] }
    const boss = bossFile.bosses.find(b => b.id === '30052')!
    const phase = boss.phases.find(p => p.phaseId === '690501')!
    // ① 缺省：不算、载荷与改动前一致
    const off = await withAnalysisScenario(s => computeDifficultyCurves(s, { presets: [preset], boss, phase }))
    const sOff = buildCurveChart(off, phase.hp).series[0]!
    expect(sOff.noAxisPoints, '缺省 ⇒ 空数组').toEqual([])
    for (const p of sOff.points) expect(p.noAxis, '缺省 ⇒ 点不带 noAxis').toBeUndefined()
    // ② 开启：点亮时逐点配对
    const on = await withAnalysisScenario(s => computeDifficultyCurves(s, { presets: [preset], boss, phase, collectNoAxis: true }))
    const sOn = buildCurveChart(on, phase.hp).series[0]!
    expect(sOn.noAxisPoints.length, '开启 ⇒ 每个亮着的点都有配对').toBe(sOn.points.length)
    expect(sOn.noAxisPoints.map(p => p.point)).toEqual(sOn.points.map(p => p.point))
    for (const p of sOn.noAxisPoints) {
      expect(Number.isFinite(p.cost), '带 x（难度）').toBe(true)
      expect(p.dmg, '带伤害').toBeGreaterThan(0)
      expect(p.ratio).toBeCloseTo((p.dmg / phase.hp) * 100, 6)
    }
    /**
     * ③ **不设「非轴 ≤ 轴」的不变量**（用户口径 2026-10-16 纠正，勿回退）：
     *
     * > 「你说非轴恒 ≤ 轴，这个是我**预设的好轴**才有的关系。如果**轴内捏一些垃圾招**，
     * >  可能**还不如非轴**。」
     *
     * ⇒ 「轴 ≥ 非轴」是**好轴的属性，不是引擎保证**（引擎如实执行你捏的轴，含垃圾招）。
     * 把它写成断言 = 把「用户的轴质量」当成引擎不变量 ⇒ 一旦有人录入一条烂轴预设，
     * 这条测试会红而**代码没错**，下一个人可能因此去改引擎（**这是最危险的形态**）。
     *
     * 正确做法 = 把它当**诊断信号**：轴 < 非轴 ⇒ 该预设的轴值得复查（由 `axisWorseThanNoAxis` 判）。
     */
    for (const p of sOn.noAxisPoints) {
      const axisPt = sOn.points.find(x => x.point === p.point)!
      // 只断言「两个数都是有限正数」（采集正确性），不断言大小关系
      expect(Number.isFinite(p.dmg) && p.dmg > 0, `${p.point}：非轴伤害应为有限正数`).toBe(true)
      expect(Number.isFinite(axisPt.dmg) && axisPt.dmg > 0, `${p.point}：轴伤害应为有限正数`).toBe(true)
    }
  }, HEAVY_CURVE_TEST_TIMEOUT_MS)

  it('缺省不采 ⇒ 无 sceneBase / scene（载荷与改动前一致）', async () => {
    const { catalog } = await setupHarness([{ agentId: '1611' }, { agentId: '1141' }, { agentId: '1211' }], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'auto-1611-1141-1211')!
    const [row] = await defaultCurveOnce(preset)
    expect(row!.sceneBase).toBeUndefined()
    for (const p of row!.ladder.points) expect(p.scene).toBeUndefined()
  }, 300_000)
})
