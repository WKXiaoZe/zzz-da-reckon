/**
 * 位置对比（按号位，使用队伍配置）测试：
 * - 预设队固定基础配置，自定义队使用自己的逐槽配置码
 * - 位置按队伍槽位识别
 * - 失衡值/占比来自失衡池逐槽统计；积蓄量/占比按「异属性赠送归接收人」口径逐槽归因
 * - 主C 自身总伤构成自洽：直伤 + 异放 + 紊乱 + 其他异常 ≡ selfDamage
 */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { useCatalogStore } from '@/stores/catalog'
import { useConfigStore } from '@/stores/config'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { setupHarness } from '@/test/harness'
import { computePositionCompare, type ComparePosition, type PositionCompareProgress } from '@/composables/positionCompare'
import * as batchTask from '@/composables/batchTask'
import * as teamCompare from '@/composables/teamCompare'
import { teamPresets } from '@/data/teamPresets'
import type { BossPreset, BossPresetFile } from '@/types/bossPreset'

const bossData = JSON.parse(readFileSync(new URL('../../../public/static/boss-presets.json', import.meta.url), 'utf8')) as BossPresetFile

/**
 * 位置对比（T180：**按号位**，用户口径 2026-10-16）。
 *
 * > 「位置对比中，分的职业，但是如果**多个同职业角色在同队就不能分辨了，不智能**，
 * >   希望改成**几号位的自由对比**。」
 *
 * ⚠ 本文件的**语义已从「职业」改为「号位」**（`ComparePosition = 0 | 1 | 2`）。
 * 原用例的 `'main'/'breaker'/'support'` 与 `banyue-liuyin-lucia` 的槽位**恰好一一对应**
 * （般岳=槽0 主C / 琉音=槽1 击破 / 卢西娅=槽2 辅助）⇒ 改号位后断言的角色名**不变**，
 * 只是**选人方式**从「按职业猜第一个匹配」变成「直接点名号位」（无歧义）。
 */
describe('位置对比（1/2/3 号位，使用队伍配置）', () => {
  async function runPosition(presetId: string, position: ComparePosition) {
    const preset = teamPresets.find(p => p.id === presetId)
    expect(preset).toBeDefined()
    const boss = bossData.bosses[0] as BossPreset
    const phase = boss.phases[0]
    await setupHarness([
      { agentId: preset!.team[0] },
      { agentId: preset!.team[1] },
      { agentId: preset!.team[2] },
    ])
    const catalog = useCatalogStore()
    await catalog.load()
    await catalog.loadTeammateBuffs()
    const calc = useResourceCalc()
    return computePositionCompare({ config: useConfigStore(), calc }, [preset!], boss, phase, { position })
  }

  it('自定义队使用保存的配置码，预设队使用固定基础配置', async () => {
    const preset = teamPresets.find(p => p.id === 'banyue-liuyin-lucia')!
    const boss = bossData.bosses[0]
    await setupHarness(preset.team.map(agentId => ({ agentId })))
    const catalog = useCatalogStore()
    await catalog.load()
    await catalog.loadTeammateBuffs()
    const config = useConfigStore()
    const scenario = { config, calc: useResourceCalc() }
    const custom = { ...preset, id: 'custom-1', goldSteps: [], slotCodes: [{ cinema: 2, wengine: 1 }, null, null] }
    const rows = await computePositionCompare(scenario, [preset, custom], boss, boss.phases[0], { position: 0 })
    expect(rows.map(row => row.agentId)).toEqual([preset.team[0], preset.team[0]])
    expect(config.team[0].cinemaLevel).toBe(2)
    expect(rows[1].goldCount).toBeGreaterThan(rows[0].goldCount)
    expect(rows[1].totalDamage).toBeGreaterThan(rows[0].totalDamage)
    await computePositionCompare(scenario, [preset], boss, boss.phases[0], { position: 0 })
    expect(config.team.map(slot => slot.cinemaLevel)).toEqual([0, 0, 0])
  })

  it('2 号位（击破）：号位识别与失衡值/占比输出', async () => {
    const [row] = await runPosition('banyue-liuyin-lucia', 1)
    expect(row.position).toBe(1)
    expect(row.agentName).toBe('琉音')
    expect(row.isMain).toBe(false)
    expect(row.daze).toBeGreaterThanOrEqual(0)
    expect(row.dazeShare).toBeGreaterThan(0)
    expect(row.dazeShare).toBeLessThanOrEqual(100)
  }, 120000)

  it('3 号位（辅助）：卢西娅可识别，积蓄/失衡占比落在合理区间', async () => {
    const rows = await runPosition('banyue-liuyin-lucia', 2)
    expect(rows).toHaveLength(1)
    const r = rows[0]
    expect(r.position).toBe(2)
    expect(r.agentName).toContain('卢西娅')
    expect(r.buildUpShare).toBeGreaterThanOrEqual(0)
    expect(r.buildUpShare).toBeLessThanOrEqual(100)
    expect(r.dazeShare).toBeLessThanOrEqual(100)
  }, 120000)

  it('1 号位（主C）：号位识别 + 自身总伤构成自洽（直伤+异放+紊乱+其他异常）+ 占比区间', async () => {
    const rows = await runPosition('banyue-liuyin-lucia', 0)
    expect(rows).toHaveLength(1)
    const r = rows[0]
    expect(r.position).toBe(0)
    expect(r.agentName).toBe('般岳') // 队内 rupture 主C
    expect(r.selfDamage).toBeGreaterThan(0)
    // 自身总伤构成自洽（浮点容差）
    const composed = r.directDamage + r.releaseDamage + r.disorderDamage + r.anomalyOtherDamage
    expect(Math.abs(composed - r.selfDamage)).toBeLessThan(Math.max(1, r.selfDamage * 1e-9))
    expect(r.buildUpShare).toBeGreaterThanOrEqual(0)
    expect(r.buildUpShare).toBeLessThanOrEqual(100)
    expect(r.dazeShare).toBeGreaterThanOrEqual(0)
    expect(r.dazeShare).toBeLessThanOrEqual(100)
  }, 120000)

  it('★ T180：同队**两个同职业**也能分别对比（修前只认第一个匹配槽位）', async () => {
    /**
     * ## 锁什么（用户 2026-10-16 报的缺陷）
     *
     * > 「位置对比中，分的职业，但是如果**多个同职业角色在同队就不能分辨了，不智能**，
     * >   希望改成**几号位的自由对比**。」
     *
     * 修前 `findPositionSlot` 按职业遍历 + **返回第一个匹配** ⇒ 同职业时永远只认第一个。
     * 实测该缺陷真实存在：全库 **28+ 支预设队含同职业重复**。
     *
     * 本用例取 `auto-1541-1561-1581`（三人职业**全是 `anomaly`**，即主C系）
     * ⇒ 按号位点 0 与 1 必须得到**两个不同角色**（修前两者都会解析到槽 0 = 同一人）。
     *
     * ## 负控（改回按职业取第一个后本测试确实变红）
     *
     * 把 `findPositionSlot` 改回「按职业遍历返回首个」⇒ 槽0 与槽1 都会解析到 1541 ⇒ 红。
     */
    const preset = teamPresets.find(p => p.id === 'auto-1541-1561-1581')
    expect(preset, '夹具队必须存在').toBeDefined()
    const boss = bossData.bosses[0] as BossPreset
    const phase = boss.phases[0]
    await setupHarness([
      { agentId: preset!.team[0] },
      { agentId: preset!.team[1] },
      { agentId: preset!.team[2] },
    ])
    const catalog = useCatalogStore()
    await catalog.load()
    await catalog.loadTeammateBuffs()
    const [r0] = await computePositionCompare({ config: useConfigStore(), calc: useResourceCalc() }, [preset!], boss, phase, { position: 0 })
    const [r1] = await computePositionCompare({ config: useConfigStore(), calc: useResourceCalc() }, [preset!], boss, phase, { position: 1 })
    expect(r0.position).toBe(0)
    expect(r1.position).toBe(1)
    expect(r0.agentId, '★ 1 号位必须是该槽的人').toBe(preset!.team[0])
    expect(r1.agentId, '★ 2 号位必须是该槽的人（修前会和 1 号位解析到同一人）').toBe(preset!.team[1])
    expect(r0.agentId, '★ 两个同职业号位必须给出**不同**角色').not.toBe(r1.agentId)
  }, 300000)

  it('CC-339：2/3 号位拐力差分后不误开未解锁命座 buff，三号位失衡次数与失衡/积蓄占比总和同源一致', async () => {
    const [mainRow] = await runPosition('banyue-liuyin-lucia', 0)
    const [breakerRow] = await runPosition('banyue-liuyin-lucia', 1)
    const [supportRow] = await runPosition('banyue-liuyin-lucia', 2)
    expect(breakerRow.stunCount).toBe(mainRow.stunCount)
    expect(supportRow.stunCount).toBe(mainRow.stunCount)
    expect(breakerRow.totalDamage).toBeCloseTo(mainRow.totalDamage, 5)
    expect(supportRow.totalDamage).toBeCloseTo(mainRow.totalDamage, 5)
    expect(mainRow.dazeShare + breakerRow.dazeShare + supportRow.dazeShare).toBeCloseTo(100, 1)
  }, 120000)

  it('进度从 0 到 N，队间异步让步耗时不同仍按预设原序', async () => {
    const preset = teamPresets.find(p => p.id === 'banyue-liuyin-lucia')!
    const boss = bossData.bosses[0]
    await setupHarness(preset.team.map(agentId => ({ agentId })))
    const catalog = useCatalogStore()
    await catalog.load()
    await catalog.loadTeammateBuffs()
    const presets = ['first', 'second', 'third'].map(id => ({ ...preset, id }))
    const progress: PositionCompareProgress[] = []
    const yieldSpy = vi.spyOn(batchTask, 'yieldToMacrotask')
      .mockImplementationOnce(() => new Promise(resolve => setTimeout(resolve, 20)))
      .mockImplementationOnce(() => Promise.resolve())
    try {
      const rows = await computePositionCompare(
        { config: useConfigStore(), calc: useResourceCalc() },
        presets,
        boss,
        boss.phases[0],
        { position: 0, onProgress: next => progress.push(next) },
      )
      expect(rows.map(row => row.presetId)).toEqual(['first', 'second', 'third'])
      expect(progress.map(next => next.completed)).toEqual([0, 1, 2, 3])
      expect(progress.every(next => next.total === 3)).toBe(true)
      expect(progress[progress.length - 1].stage).toBe('逐队求值完成')
      expect(yieldSpy).toHaveBeenCalledTimes(2)
    } finally {
      yieldSpy.mockRestore()
    }
  }, 120000)

  it('首队完成后取消：只实际求值一队，不再进入下一队', async () => {
    const preset = teamPresets.find(p => p.id === 'banyue-liuyin-lucia')!
    const boss = bossData.bosses[0]
    await setupHarness(preset.team.map(agentId => ({ agentId })))
    const catalog = useCatalogStore()
    await catalog.load()
    await catalog.loadTeammateBuffs()
    const presets = ['first', 'second', 'third'].map(id => ({ ...preset, id }))
    const controller = new AbortController()
    const progress: PositionCompareProgress[] = []
    const applySpy = vi.spyOn(teamCompare, 'applyTeamToStore')
    try {
      const rows = await computePositionCompare(
        { config: useConfigStore(), calc: useResourceCalc() },
        presets,
        boss,
        boss.phases[0],
        {
          position: 0,
          signal: controller.signal,
          onProgress: next => {
            progress.push(next)
            if (next.completed === 1) controller.abort()
          },
        },
      )
      expect(rows.map(row => row.presetId)).toEqual(['first'])
      expect(progress.map(next => next.completed)).toEqual([0, 1])
      expect(applySpy).toHaveBeenCalledTimes(1)
    } finally {
      applySpy.mockRestore()
    }
  }, 120000)
})
