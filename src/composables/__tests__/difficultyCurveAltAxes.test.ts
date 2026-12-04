import { beforeEach, describe, expect, it } from 'vitest'
import { mockStaticFetch, newPinia, setupHarness } from '@/test/harness'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { computeDifficultyCurves } from '@/composables/difficultyCurve'
import { teamPresets } from '@/data/teamPresets'
import { defaultCurveOnce, FAKE_BOSS, FAKE_PHASE, HEAVY_CURVE_TEST_TIMEOUT_MS } from './difficultyCurveFixture'

beforeEach(() => {
  newPinia()
  mockStaticFetch()
})

describe('computeDifficultyCurves（真实引擎 + 现场恢复）', () => {
  it('切轴档（altAxes）T140c 取代：整条移出曲线（卡 §6.2「每队 1~4 点」不许第 5 点）', async () => {
    // ## 本用例的沿革（**取代**，不是静默删除——卡 §7 要求留痕）
    //
    // 原锁：`preset.altAxes` 被做成一条贪心目标（`AXIS:*`）进入爬梯，录取或如实进 `dropped`。
    // **T140c 让这条判据整体失效**：新结构只有四个定点、且卡 §6.2 要求「每队 1~4 点」
    // ⇒ 第 5 个点会破判据。`altAxes` 表达的是「高难度段换一条轴」，而 ②③④ 已经在同一难度轴上
    // **如实报轴态**（含「跳过 N 招」）⇒ 切轴档要表达的「高难段」由 ④ 的轴态如实承载。
    //
    // ⚠ 这是**有意的行为变更**（全库仅 `banyue-liuyin-lucia` 一条预设声明 altAxes）。
    // 否决记录见 `docs/ENGINE_PIPELINE_GUIDE.md` §4。
    const { catalog, config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'banyue-liuyin-lucia')
    expect(preset?.altAxes, '般琉卢应带 10大轴切轴档（本判据的前提：库里确有声明 altAxes 的预设）').toHaveLength(1)

    const rows = await defaultCurveOnce(preset!)
    const ladder = rows[0]!.ladder
    // ① 点数仍 1~4（**没有**第 5 个切轴点）
    expect(ladder.points.length).toBeLessThanOrEqual(4)
    // ② 点名里不含任何 AXIS:*（该概念随贪心阶梯删除）
    for (const pt of ladder.points) {
      expect(['baseline', 'axis', 'progress', 'max']).toContain(pt.point)
    }
    // ③ 现场恢复：切轴档若真被施加过会改轴状态；跑完必须还原
    expect(config.useStunAxis).toBe(false) // FAKE_BOSS + 该预设：快照轴态是未启用
  }, HEAVY_CURVE_TEST_TIMEOUT_MS)
})

/**
 * **曲线外的补充点**（用户口径 2026-10-14，逐字）：
 * > 「**10大就是选择与否，同 x 难度的不同 y，是难度曲线外面的补充点**。」
 *
 * ## 锁什么
 *
 * ① **形态**：`altPoints` 与 `ladder.points` **分开**（补充点不进曲线 ⇒ 曲线仍守「每队 1~4 点」，
 *    T140c 卡 §6.2 的判据不被破）；
 * ② **「不同 y」不是空操作**：`|altPoint.dmg − ④.dmg| > 0`（这正是 T140c 当时判它「空操作」的
 *    那条理由 —— 那个结论建立在两个缺陷修复**之前**，现已不成立，见卡 §5）；
 * ③ **同 x 的诚实性**：`altPoint.x` 带的是**换轴后实测**的 x（不伪造「与 ④ 相同」）；
 * ④ **无声明 ⇒ 空数组**（不静默造点）。
 *
 * ## 负控（删掉被锁行为后本测试确实变红）
 *
 * - 把 `computeAltAxisPoints` 的返回改成恒 `[]` ⇒ ①②③ 全红；
 * - 把换轴那两行（`applyAxisBinding` + `applyStunAxisPreset`）删掉 ⇒ ② 红（补充点与 ④ 同值 = 空操作）。
 */
describe('曲线外的补充点（altPoints，用户口径 2026-10-14「同 x 不同 y」）', () => {
  it('★ 般琉卢的 10大轴：产出补充点、与 ④ 不同 y、且不进曲线点数组', async () => {
    const { catalog } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'banyue-liuyin-lucia')
    expect(preset?.altAxes, '反空洞：库里必须仍有声明 altAxes 的预设（否则本用例无对象）').toHaveLength(1)

    const [row] = await withAnalysisScenario(s => computeDifficultyCurves(s, { presets: [preset!], boss: FAKE_BOSS, phase: FAKE_PHASE }))
    // ① 曲线本身仍守「1~4 点」，补充点在它外面
    expect(row!.ladder.points.length, '补充点不得混进曲线点数组').toBeLessThanOrEqual(4)
    expect(row!.altPoints, '声明了 altAxes ⇒ 应产出 1 个补充点').toHaveLength(1)

    const alt = row!.altPoints[0]!
    expect(alt.id).toBe('fury5-ult10')
    expect(alt.name).toBe('10大轴')
    expect(alt.x, 'x 是换轴后实测的操作难度（诚实读数，不伪造）').toBeGreaterThan(0)
    expect(alt.ratio).toBeGreaterThan(0)

    // ② 「不同 y」：与同 x 的曲线点（④ max）伤害**不同** —— 这正是 T140c「空操作」结论的反例
    const maxPt = row!.ladder.points.find(p => p.point === 'max')!
    expect(Math.abs(alt.gainVsCurve), '换轴必须真的改变伤害（否则该档是空操作）').toBeGreaterThan(0)
    expect(alt.gainVsCurve, 'gainVsCurve 定义 = alt.dmg − ④.dmg').toBeCloseTo(alt.dmg - maxPt.dmg, 6)
  }, HEAVY_CURVE_TEST_TIMEOUT_MS)

  it('无 altAxes 声明的预设 ⇒ altPoints 为空数组（不静默造点）', async () => {
    const { catalog } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'auto-1521-1481-1311')!
    expect(preset.altAxes, '反空洞：本夹具确实没有 altAxes').toBeFalsy()
    const [row] = await defaultCurveOnce(preset)
    expect(row!.altPoints).toEqual([])
  }, 300_000)
})
