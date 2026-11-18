/**
 * 机制滑块（`MechanicSetting`）的**屏幕呈现换算**——单一事实源。
 *
 * 为什么要有它（2026-11-18）：同样的换算函数此前**在两个页面各写一份**
 * （`ResourceUtilizationPage` 的 settingDisplayValue / settingMin / settingMax / settingStep /
 * updateMechanicSetting），对比页新增「局内滑块」时又要抄第三份。各写一次正是
 * 「改了上限另一个页面不跟」的来源（规则 11）。现集中在这里，两页只调用。
 *
 * ## 换算口径
 * 声明值域是**引擎口径**：`suffix === '%'` 的滑块声明 `default: 0.4` 表示 40%、
 * `min/max` 也是 0..1。屏幕上是 0..100 的百分数。换算只在本文件做。
 *
 * ## ⚠ 两条实测踩到的坑（别改回去）
 * 1. **清空输入框必须回声明默认，且不能再除一次**：`%` 滑块的 `default` 本来就住在声明值域
 *    （0.4 = 40%）。旧写法「先乘后除」把清空变成了 0.004（清一次滑块，合轴吸收率从 40% 掉成 0.4%）。
 * 2. **屏幕值要抹掉二进制浮点噪声**：`0.07 * 100 = 7.000000000000001`（实测），
 *    直接回给 `n-input-number` 会让用户看到一串尾巴（页面体检的「未格式化数值」也是这么红的）。
 *    抹法 = 六位小数四舍五入（够覆盖 `step` 到 0.0001 的声明），不是 toFixed(2) 硬截。
 *
 * @fact ui:机制滑块/屏幕换算 口径: 机制滑块的声明值域由引擎口径决定（后缀 % 的滑块声明 0..1、屏幕 0..100），换算只在 mechanicSettingDisplay 一处做；屏幕值抹掉二进制浮点噪声（0.07 × 100 = 7.000000000000001 实测）；清空输入框回落**声明值域**的默认（不再除 100，否则 40% 会掉成 0.4%） | 据 用户@2026-11-18（对比页要能改「所有内置局内滑块」）·实测@2026-11-18（实机点通读到 7.000000000000001 / 清空回落差 100 倍） | 验 src/composables/__tests__/compareMechanicSliders.test.ts | 锚 src/composables/mechanicSettingDisplay.ts#mechanicSettingDisplayValue + src/composables/mechanicSettingDisplay.ts#mechanicSettingRawValue | 信 确认
 * ⟳复核: 若出现「值域不是 0..1 的百分比滑块」或别的页面绕过本模块自己换算，重核这条单源是否仍成立 | 到期 2027-06-30
 *
 * @fact ui:对比页/局内滑块清单 口径: 对比页的局内滑块清单 = 本图型**可能进场角色**的 AgentMechanicModule.settings 并集（id 去重、先出现者优先，与 agentMechanicView#teamMechanicSettings 同源）；散点/曲线/提升率 = 勾选队伍成员，选第三人 = 固定两槽 + 手选候选；改动写进页面 config 现场 ⇒ 四张图（含曲线 worker 的 configState 快照）共用同一份 | 据 用户@2026-11-18「我修改一条难度曲线他的所有内置局内滑块」 | 验 src/composables/__tests__/compareMechanicSliders.test.ts | 锚 src/composables/compareMechanicSliders.ts#compareSliderRows | 信 确认
 * ⟳复核: 对比页新增图型或候选池口径改变时，重核「可能进场角色」的取法是否仍覆盖全部入口 | 到期 2027-06-30
 */
import type { MechanicSetting } from '@/types/resource'

/** 抹掉二进制浮点噪声：按给定小数位四舍五入（保留 6 位足够覆盖 `step` 到 0.0001 的声明） */
function tidy(value: number): number {
  const factor = 1e6
  return Math.round(value * factor) / factor
}

/** 声明值 → 屏幕值（`%` 后缀 ×100，并抹掉浮点噪声） */
export function mechanicSettingDisplayValue(setting: MechanicSetting, raw: number): number {
  return setting.suffix === '%' ? tidy(raw * 100) : raw
}

/**
 * 屏幕值 → 声明值（`%` 后缀 ÷100）。
 *
 * ⚠ 清空（`null` / `undefined` / 非有限值）**直接回 `setting.default`**（它已是声明值域），
 * 见文件头坑 1。
 */
export function mechanicSettingRawValue(setting: MechanicSetting, display: number | null | undefined): number {
  if (display === null || display === undefined || !Number.isFinite(display)) return setting.default
  return setting.suffix === '%' ? display / 100 : display
}

/** 屏幕上的下限（`%` 后缀 ×100；未声明 = 0） */
export function mechanicSettingDisplayMin(setting: MechanicSetting): number {
  return setting.suffix === '%' ? tidy((setting.min ?? 0) * 100) : (setting.min ?? 0)
}

/** 屏幕上的上限（`%` 后缀 ×100；未声明 = 100） */
export function mechanicSettingDisplayMax(setting: MechanicSetting): number {
  return setting.suffix === '%' ? tidy((setting.max ?? 100) * 100) : (setting.max ?? 100)
}

/** 屏幕上的步长（`%` 后缀 ×100；未声明 = 1） */
export function mechanicSettingDisplayStep(setting: MechanicSetting): number {
  return setting.suffix === '%' ? tidy((setting.step ?? 1) * 100) : (setting.step ?? 1)
}

/**
 * 该滑块是否被用户改过（≠ 声明默认）。
 *
 * 面板据此如实标出「哪些滑块正在影响结果」、「恢复默认」是否可用——
 * 否则用户不知道自己动过什么（对比页「局内滑块（n/m 已改）」用的就是它）。
 */
export function isMechanicSettingCustomized(setting: MechanicSetting, raw: number | undefined): boolean {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return false
  return Math.abs(raw - setting.default) > 1e-9
}

