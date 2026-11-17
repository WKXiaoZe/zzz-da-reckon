/**
 * **命座提升率分析必须让出主线程**（用户 2026-11-17 报「挽昼预设队算命座提升率会卡死」的回归判据）。
 *
 * ## 病灶
 * 逐槽逐级分析要跑 `槽 × 级 × (锁窗帧 + 自由帧 + 面板/分解)` 次全量求值：实测挽昼预设队在
 * 「恶名·死路屠夫」这一期上 `C0→C6` 单槽就要 15~20s（C4 起每级 2.5~5s：留白 4.47s 触发边际填充搜索，
 * 每级多跑 2 次顶层求值），整页 3 槽 + 前沿 ≈ 1 分钟、队伍对比的 3×4 网格 ≈ 110s。
 * 而分析器里只有 `await nextTick()`——那是**微任务**，浏览器在微任务清空前不会重绘、不处理点击
 * ⇒ 进度条冻住、取消按钮点不动，用户看到的就是「卡死」（不是崩溃，是没有响应）。
 *
 * ## 锁什么
 * 用「分析期间 setTimeout 能否被调度」证明它确实让出了（同 `interactionSamplerLiveness.test.ts`）：
 * 纯微任务实现下计时器一次都跑不了。⚠ 故意不看耗时（机器快慢无关），只看这个布尔事实。
 */
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { applyBossRoom } from '@/composables/bossRoom'
import { applyTeamToStore } from '@/composables/teamCompare'
import { analyzeCinemaUplift } from '@/composables/cinemaUplift'
import { computeCinemaUpliftGrid, type GridColSpec, type GridRowSpec } from '@/composables/cinemaUpliftGrid'
import { teamPresets } from '@/data/teamPresets'
import type { BossPreset, BossPresetPhase } from '@/types/bossPreset'

/** 用户报的那支队 + 实测最贵的那一期（C4 起触发边际填充搜索） */
const PRESET_ID = 'sunbringer-norma-robin'
const SLOW_BOSS_NAME = '死路屠夫'

/** 分析期间数「计时器被调度的次数」——纯微任务实现恒为 0 */
async function ticksWhile(fn: () => Promise<unknown>): Promise<number> {
  let ticks = 0
  const timer = setInterval(() => { ticks++ }, 0)
  try {
    await fn()
  } finally {
    clearInterval(timer)
  }
  return ticks
}

async function slowFixtures() {
  const { catalog } = await setupHarness(['', '', ''], { productionBasicWeights: true })
  await catalog.loadBuildRecommendations()
  const file = await catalog.loadBossPresets()
  const boss = (file.bosses ?? []).find((b: BossPreset) => b.name.includes(SLOW_BOSS_NAME))!
  expect(boss, `boss-presets.json 里找不到「${SLOW_BOSS_NAME}」——数据管道变了？`).toBeTruthy()
  const phase = (boss.phases ?? [])[0] as BossPresetPhase
  const preset = teamPresets.find(p => p.id === PRESET_ID)!
  return { boss, phase, preset }
}

describe('命座提升率分析：让出主线程（防页面卡死）', () => {
  it('★ 逐槽逐级分析期间主线程可被调度（纯微任务实现下计时器一次都跑不了）', async () => {
    const { boss, phase, preset } = await slowFixtures()
    const ticks = await ticksWhile(() => withAnalysisScenario(async s => {
      applyTeamToStore(s.config, preset)
      applyBossRoom(s.config, boss, phase)
      // 跑到 C4：这是实测最贵的一档（留白 > 1s ⇒ 每级多两条填充候选）
      await analyzeCinemaUplift(s, { targetStunCount: 0, slots: [0], maxLevel: 4, freeform: false })
    }))
    expect(ticks, '逐级分析期间主线程必须被让出（否则页面卡死）').toBeGreaterThan(0)
  }, 600_000)

  it('★ 队伍对比的命座提升率网格同样让出（进度/取消才可用）', async () => {
    const { boss, phase, preset } = await slowFixtures()
    const rows: GridRowSpec[] = [{ boss, phase }]
    const cols: GridColSpec[] = [{ id: 'none', label: '不吃 buff', card: null }]
    const ticks = await ticksWhile(() => withAnalysisScenario(s => computeCinemaUpliftGrid(s, {
      presets: [preset], rows, cols, slots: [0], maxLevel: 1, lockMode: 'grid',
    })))
    expect(ticks, '网格逐格计算期间主线程必须被让出').toBeGreaterThan(0)
  }, 600_000)
})
