import { beforeEach, describe, expect, it } from 'vitest'
import { mockStaticFetch, newPinia, setupHarness } from '@/test/harness'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { computeDifficultyCurves, type DifficultyCurveOptions } from '@/composables/difficultyCurve'
import { teamPresets } from '@/data/teamPresets'
import type { BossPresetPhase, PhaseBuffCard } from '@/types/bossPreset'
import { FAKE_BOSS, FAKE_PHASE } from './difficultyCurveFixture'

beforeEach(() => {
  newPinia()
  mockStaticFetch()
})

describe('computeDifficultyCurves · 环境模式（用户 2026-10-13：勾了环境 = 看综合实力）', () => {
  const CARD: PhaseBuffCard = {
    title: '凛冽',
    testOnly: false,
    effects: [{ stat: 'critDmg', value: 40 }],
    unparsed: [],
  }

  it('环境 OFF（缺省）与传 `environment: undefined` 逐位相同：不吃 buff、全部队同一期', async () => {
    const { catalog } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'auto-1521-1481-1311')!
    const base = { presets: [preset], boss: FAKE_BOSS, phase: FAKE_PHASE }
    const [a] = await withAnalysisScenario(s => computeDifficultyCurves(s, base))
    const [b] = await withAnalysisScenario(s => computeDifficultyCurves(s, { ...base, environment: undefined }))
    // 两次调用逐位相同（本函数是纯求值器：同输入同输出）
    expect(b!.ladder.points.map(p => p.dmg)).toEqual(a!.ladder.points.map(p => p.dmg))
    expect(b!.ladder.base).toBe(a!.ladder.base)
  }, 300_000)

  it('★ 环境 ON：每队用**自己那一期**的敌人数值（换期 ⇒ 伤害真的变，证明 periodOf 被应用）', async () => {
    const { catalog } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'auto-1521-1481-1311')!
    /**
     * ⚠ 分期必须让**影响伤害的敌人数值**不同，否则这条判据是空的（本会话踩过一次）：
     * 血量只进 `ratio`（图上纵轴），**不进伤害** ⇒ 只换 `hp` 的「两期」跑出来逐位相同，
     * 断言 `base` 不同会失败、而断言「都 ≥ 2 点」恒真（vacuous）。
     * 这里改用**防御**（953 → 1906）——它进减伤乘区，是真正可观测的差。
     */
    const SOFT = { ...FAKE_PHASE, phaseId: 'p-soft', defense: 953, hp: 8_000_000 }
    const HARD = { ...FAKE_PHASE, phaseId: 'p-hard', defense: 1906, hp: 32_000_000 }
    const run = (phases: BossPresetPhase[]) => withAnalysisScenario(s => computeDifficultyCurves(s, {
      presets: [preset], boss: FAKE_BOSS, phase: FAKE_PHASE,
      environment: {
        lanesOf: () => phases.map((p, i) => ({ key: `k${i}`, phase: p, buffs: [] })),
        buffMode: 'none',
      },
    }))
    // ★ 一个预设 × 两期 ⇒ **两行**（道 = 预设 × 期；这正是「从版本细到期数」的落地形态）
    const two = await run([SOFT, HARD])
    expect(two).toHaveLength(2)
    expect(two.map(r => r.periodId)).toEqual(['p-soft', 'p-hard'])
    expect(two.map(r => r.periodKey)).toEqual(['k0', 'k1'])
    const [soft, hard] = two
    // ★ 换期 ⇒ 伤害真的不同（期被应用的最硬证据）
    expect(hard!.ladder.base).not.toBeCloseTo(soft!.ladder.base, 3)
    expect(hard!.ladder.base).toBeLessThan(soft!.ladder.base) // 防御翻倍 ⇒ 伤害更低
    // label 带队名（同队多期时摘要/图例要能区分），故断言「含该期标签」而不是逐字相等
    expect(hard!.label).toContain(HARD.label)
    expect(hard!.label).toContain(preset.name)
    // ★ lanesOf 返回空数组（该范围里没有可跑的道）⇒ **零行**，不塞假的
    expect(await run([])).toHaveLength(0)
  }, 300_000)

  it('★ buff 三态：auto 取该期伤害最高的牌（≥ 不吃），manual 用指定牌，找不到同名牌 = 不吃', async () => {
    const { catalog } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'auto-1521-1481-1311')!
    const run = (env: NonNullable<DifficultyCurveOptions['environment']>) =>
      withAnalysisScenario(s => computeDifficultyCurves(s, {
        presets: [preset], boss: FAKE_BOSS, phase: FAKE_PHASE, environment: env,
      }))
    const lanesOf = () => [{ key: 'k', phase: FAKE_PHASE, buffs: [CARD] }]
    const [none] = await run({ lanesOf: () => [{ key: 'k', phase: FAKE_PHASE, buffs: [CARD] }], buffMode: 'none' })
    const [auto] = await run({ lanesOf, buffMode: 'auto' })
    const [manual] = await run({ lanesOf, buffMode: 'manual', manualBuffTitle: '凛冽' })
    const [miss] = await run({ lanesOf, buffMode: 'manual', manualBuffTitle: '不存在的牌' })
    // auto 与 manual 都吃上了那张 +40% 暴伤牌 ⇒ 伤害严格高于不吃
    expect(auto!.ladder.base).toBeGreaterThan(none!.ladder.base)
    expect(manual!.ladder.base).toBeGreaterThan(none!.ladder.base)
    // auto 就是「取最高」⇒ 单张牌场景下与 manual 逐位相同
    expect(auto!.ladder.base).toBeCloseTo(manual!.ladder.base, 6)
    // 找不到同名牌 ⇒ **不吃**（不静默退化成别的牌）
    expect(miss!.ladder.base).toBeCloseTo(none!.ladder.base, 6)
  }, 300_000)

  it('buff 现场隔离：环境 ON 吃完牌，下一队不吃时牌必须被清掉（不残留）', async () => {
    const { catalog } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const preset = teamPresets.find(p => p.id === 'auto-1521-1481-1311')!
    const run = (mode: 'none' | 'auto') => withAnalysisScenario(s => computeDifficultyCurves(s, {
      presets: [preset], boss: FAKE_BOSS, phase: FAKE_PHASE,
      environment: { lanesOf: () => [{ key: 'k', phase: FAKE_PHASE, buffs: [CARD] }], buffMode: mode },
    }))
    const [withBuff] = await run('auto')
    const [afterNone] = await run('none')
    // 若牌残留，第二次（none）会与第一次同高 ⇒ 这条判据就是防残留的
    expect(afterNone!.ladder.base).toBeLessThan(withBuff!.ladder.base)
  }, 300_000)
})
