/**
 * 推荐配装 · 队友暴击接线（2026-10-29）。
 *
 * 用户口径：「推荐配装接一下队友暴击……接了更真实。不然给别人溢出了别人看着也奇怪。」——默认配装是
 * 别人第一眼看到的东西，队友给的暴击（本 1121 额外能力 +16%）必须进「百暴」基线，否则推荐分配会把
 * 暴击词条填到溢出（实测般岳 + 本：修前 113.8%）。
 *
 * 实现 = 端口注册（store 侧只留一个不依赖编排层的钩子，见 `stores/config.ts#setRecommendationTeamPanelResolver`）：
 * 本模块把**与伤害管线同源**的 `resolveSlotPanelBuffInputs`（5 步加工）包成解析器装上去。
 * 这样 store 内部的所有调用点（`setAgent` / `applyTeamPreset` / 预算 watcher / 默认队伍初始化）
 * 与编排层的装配链（`applyTeamToStore` / `applyTeamPresetConfig` / `applyDeployConfig`）同时生效，
 * 不需要在 7 个调用点各补一次「装配后重算」。
 *
 * 安装点：`src/main.ts`（应用启动）+ `src/test/harness.ts`（判据与生产同口径）。
 * 不安装 = 旧口径（推荐配装只算角色自身面板），行为逐位不变——这是有意保留的降级路径，
 * 免得「没装」与「装了但解析为空」两种状态在读数上不可分辨。
 */
import { getActivePinia } from 'pinia'
import { useCatalogStore } from '@/stores/catalog'
import { setRecommendationTeamPanelResolver, useConfigStore, type ConfigModel } from '@/stores/config'
import { buildMechanicTeamMembers, resolveSlotPanelBuffInputs } from '@/composables/resourceCalc/panelPhases'
import { buildSourcePanelsBySlot } from '@/core/sourcePanels'

type CatalogStore = ReturnType<typeof useCatalogStore>
type RecommendationResolver = NonNullable<Parameters<typeof setRecommendationTeamPanelResolver>[0]>
let installedResolver: RecommendationResolver | null = null

function resolveInputs(slot: number, config: ConfigModel, catalog: CatalogStore) {
  if (!config.team[slot]?.agentId) return undefined
  const setInfo = resolveSlotPanelBuffInputs(slot, config, catalog)
  return {
    teammateBuffs: setInfo.teammateBuffs,
    sourcePanelsByOwner: setInfo.sourcePanelsByOwner,
    effectCoverageMap: setInfo.effectCoverageMap,
    // panelHooks 要的是**槽位键控**的那份视图，与 `computePanelPhases` 同一份表同一实例
    sourcePanels: buildSourcePanelsBySlot(setInfo.sourcePanelsByOwner, buildMechanicTeamMembers(config, catalog)),
  }
}

/**
 * 同步装配段的场景内端口。真实 Worker 没有 main.ts 启动安装；main 的全局端口又属于 UI 队，
 * 两者都不能拿来重放独立场景。run 必须同步，finally 在让出事件循环前恢复原端口。
 * @fact ui:workbench/推荐端口场景隔离 口径: 设置码重放的副词条推荐只读当前分析场景，不读UI队或Worker空端口；全局端口在同步段后恢复 | 据 P5真实B32/B35 Worker/main对拍@2026-12-06·复核@2026-12-08 | 验 versionScenarioLinesWorkerParity | 锚 src/composables/teamAwareRecommendation.ts#withTeamAwareRecommendationResolver | 信 确认
 * ⟳复核: 同步场景端口/finally恢复或Worker/main推荐端口初始化变化时，重跑P5记录线对拍，确认空全局端口不读UI队且direct/Worker逐格一致 | 到期 2027-03-31
 */
export function withTeamAwareRecommendationResolver<T>(config: ConfigModel, catalog: CatalogStore, run: () => T): T {
  const previous = installedResolver
  const scoped: RecommendationResolver = slot => resolveInputs(slot, config, catalog)
  installedResolver = scoped
  setRecommendationTeamPanelResolver(scoped)
  try {
    return run()
  } finally {
    installedResolver = previous
    setRecommendationTeamPanelResolver(previous)
  }
}

/** 幂等安装（重复调用只覆盖同一个解析器） */
export function installTeamAwareBuildRecommendation(): void {
  const resolver: RecommendationResolver = slot => {
    // ⚠ 必须先确认有 active pinia：`createConfigModel` 支持**无 pinia**的显式装配
    // （stores/__tests__/configModel.test.ts「没有 active Pinia 时仍能装配」），那种上下文里
    // `useConfigStore()` 会直接抛 "no active Pinia" 并把整套装配打断。无 pinia ⇒ 退回旧口径
    // （推荐配装只算角色自身面板）——那里本来也取不到目录 / 队友 buff 选择。
    if (!getActivePinia()) return undefined
    return resolveInputs(slot, useConfigStore(), useCatalogStore())
  }
  installedResolver = resolver
  setRecommendationTeamPanelResolver(resolver)
}
