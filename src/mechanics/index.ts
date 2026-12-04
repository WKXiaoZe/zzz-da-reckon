import type { AgentMechanicModule } from './types'
import {
  getRegisteredAgentMechanics as getRegisteredFromRegistry,
  getRegisteredMechanicSettings as getSettingsFromRegistry,
  teamMechanicSlots as teamMechanicSlotsInRegistry,
} from './registry'
import { sortAgentMechanics } from './manifest'

/** 装配实现也按需取；同步查询入口不携带 76 条动态 import 与 spec 解释器。 */
export async function ensureAgentMechanics(agentIds: Iterable<string | null | undefined>): Promise<void> {
  const { ensureAgentMechanics: ensure } = await import('./ensure')
  return ensure(agentIds)
}

export async function ensureAllAgentMechanics(): Promise<void> {
  const { ensureAllAgentMechanics: ensureAll } = await import('./ensure')
  return ensureAll()
}
export * from './registry'
export * from './interactionBaseline'
export * from './types'

/** 已加载子集也按旧静态入口顺序呈现，避免换队先后改变队伍钩子执行序。 */
export function getRegisteredAgentMechanics(): AgentMechanicModule[] {
  return sortAgentMechanics(getRegisteredFromRegistry())
}

/** 与模块查询同序；设置对象本身仍来自 registry 的“首注册优先”唯一映射。 */
export function getRegisteredMechanicSettings() {
  const available = new Map(getSettingsFromRegistry().map(setting => [setting.id, setting]))
  const seen = new Set<string>()
  const out = []
  for (const module of getRegisteredAgentMechanics()) {
    for (const declaration of module.settings ?? []) {
      const setting = available.get(declaration.id)
      if (!setting || seen.has(setting.id)) continue
      seen.add(setting.id)
      out.push(setting)
    }
  }
  for (const setting of getSettingsFromRegistry()) {
    if (!seen.has(setting.id)) out.push(setting)
  }
  return out
}

/** registry 的纯函数版本保留原样；目录消费者统一传 canonical 模块数组。 */
export function teamMechanicSlots(
  team: Parameters<typeof teamMechanicSlotsInRegistry>[0],
  modules?: readonly AgentMechanicModule[],
) {
  return teamMechanicSlotsInRegistry(team, modules ? sortAgentMechanics(modules) : getRegisteredAgentMechanics())
}
