/**
 * 对比页「局内滑块」**生效判据**（用户口径 2026-11-18：改一条难度曲线要能调它所有内置局内滑块）。
 *
 * 清单判据在 `compareMechanicSliders.test.ts`（纯函数层）；本文件补的是**接线**：
 *  ① 从 UI 那一层写滑块（`configStore.setMechanicSetting`，与页面 `setCompareSlider` 同一入口）
 *     ⇒ 真实管线读数必须变（否则就是「控件在、数值不动」的死滑块）；
 *  ② 改动落在**页面现场**（`configStore.$state`），而曲线 worker 的请求现场
 *     `cloneConfigState(configStore.$state)` 会把它带过去 ⇒ 四张图共用同一份现场。
 *
 * ⚠ 用 `banyue.diDongComboCount` 而不是怒相覆盖率：后者在本夹具下**不改总伤**（实测 Δ=0），
 * 拿它当「有效」判据会得到一个永远红的假判据；这条纯分配滑块的闭式是恒等式，
 * 夹具漂移也不会假红（`mechanicSettingsEffect.test.ts` 同款取法）。
 */
import { describe, expect, it } from 'vitest'
import { setupHarness, type HarnessTeamSlot } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { cloneConfigState } from '@/composables/analysisScenario'
import { getAgentMechanic } from '@/mechanics'
import { compareSliderRows } from '@/composables/compareMechanicSliders'
import { mechanicSettingRawValue } from '@/composables/mechanicSettingDisplay'

/** 喂饱交互的夹具（同 `mechanicSettingsEffect`）：让依赖弹刀/闪反/格挡计数的量表非 0 */
const RICH = {
  cinemaLevel: 6,
  parryCount: 8,
  dodgeCounterCount: 12,
  chainCountPerStun: 2,
  blockCount: 4,
  perfectBlockCount: 5,
}

const BANYUE = '1471'
const SLIDER = 'banyue.diDongComboCount'
const TEAM: HarnessTeamSlot[] = [{ agentId: BANYUE, ...RICH }, { agentId: '1481', cinemaLevel: 6 }, { agentId: '1371', cinemaLevel: 6 }]

describe('局内滑块 · 改了就真的影响计算（不是死滑块）', () => {
  it('般岳「地动山摇连段数」0 vs 8 ⇒ 连段分配真的变（纯分配滑块，闭式恒等式）', async () => {
    const reads: Record<string, { diDong: number; lunDao: number; comboOut: number }> = {}
    for (const v of [0, 8]) {
      const { config } = await setupHarness(TEAM)
      const calc = useResourceCalc()
      config.setMechanicSetting(SLIDER, v)
      await new Promise(r => setTimeout(r, 0))
      const char = calc.resourceResult.value?.characters?.find(c => c.agentId === BANYUE)
      expect(char, '般岳资源结果必须存在（夹具前提）').toBeTruthy()
      const cyc = (char as unknown as { banyueRageCycle?: { diDongOutCount: number; lunDaoOutCount: number; comboOutCount: number } }).banyueRageCycle
      expect(cyc, 'banyueRageCycle 必须存在（夹具前提）').toBeTruthy()
      // 反空洞：comboOut = 0 时本条会退化成恒 0 假绿
      expect(cyc!.comboOutCount, '闪能非 0 才有怒相外连段').toBeGreaterThan(0)
      reads[String(v)] = { diDong: cyc!.diDongOutCount, lunDao: cyc!.lunDaoOutCount, comboOut: cyc!.comboOutCount }
    }
    expect(reads['0']!.diDong).toBe(0)
    expect(reads['8']!.diDong).toBe(Math.min(8, reads['8']!.comboOut))
    expect(reads['8']!.diDong).toBeGreaterThan(reads['0']!.diDong)
    // 纯分配：两种连段之和守恒
    for (const v of ['0', '8']) {
      expect(reads[v]!.diDong + reads[v]!.lunDao).toBe(reads[v]!.comboOut)
    }
  }, 300_000)

  it('清单里出现的滑块 = 该队模块真声明（页面不会凭空造控件、也不会漏掉声明的滑块）', async () => {
    const rows = compareSliderRows([TEAM.map(c => c.agentId)])
    const declared = new Set<string>()
    for (const c of TEAM) for (const s of getAgentMechanic(c.agentId)?.settings ?? []) declared.add(s.id)
    expect(rows.map(r => r.setting.id).sort()).toEqual([...declared].sort())
    expect(rows.some(r => r.setting.id === SLIDER), '般岳连段滑块应可调（夹具前提）').toBe(true)
  })
})

describe('局内滑块 · 改动落在页面现场 ⇒ 四张图共用同一份 configState', () => {
  it('写滑块后 `cloneConfigState(configStore.$state)` 带着新值（曲线 worker 的请求现场同源）', async () => {
    const { config } = await setupHarness(TEAM)
    config.setMechanicSetting(SLIDER, 3)
    const snapshot = cloneConfigState(config.$state) as unknown as { mechanicSettings: Record<string, number> }
    expect(snapshot.mechanicSettings[SLIDER]).toBe(3)
  })

  it('百分比滑块：屏幕 25% ⇒ 现场存 0.25（换算单源，页面不各写一份）', async () => {
    const { config } = await setupHarness(TEAM)
    const row = compareSliderRows([TEAM.map(c => c.agentId)]).find(r => r.setting.id === 'banyue.rageGainCoverage')
    expect(row, '般岳怒相覆盖率滑块应存在（夹具前提）').toBeTruthy()
    expect(row!.setting.suffix, '它是百分比滑块').toBe('%')
    config.setMechanicSetting(row!.setting.id, mechanicSettingRawValue(row!.setting, 25))
    const snapshot = cloneConfigState(config.$state) as unknown as { mechanicSettings: Record<string, number> }
    expect(snapshot.mechanicSettings[row!.setting.id]).toBeCloseTo(0.25, 12)
  })
})

