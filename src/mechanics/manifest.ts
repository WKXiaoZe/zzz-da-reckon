import type { AgentMechanicModule } from './types'
import { agentSpecs } from '@/specs/registry'

export interface MechanicManifestEntry {
  readonly moduleId: string
  readonly agentIds: readonly string[]
  readonly requires?: readonly string[]
}

/** 轻量 canonical 清单：同步查询只读元数据，不含任何角色/spec 解释器代码。 */
export const mechanicManifest: readonly MechanicManifestEntry[] = [
  { moduleId: 'agent:velina', agentIds: ['1561'] },
  { moduleId: 'agent:alice', agentIds: ['1401'] },
  { moduleId: 'agent:roxy', agentIds: ['1621'] },
  { moduleId: 'agent:claret', agentIds: ['1611'] },
  { moduleId: 'agent:sunbringer', agentIds: ['1601'], requires: ['1611'] },
  { moduleId: 'agent:robin', agentIds: ['1661'] },
  { moduleId: 'agent:secilia', agentIds: ['1671'] },
  { moduleId: 'agent:hugie', agentIds: ['1691'] },
  { moduleId: 'agent:jane', agentIds: ['1261'] },
  { moduleId: 'agent:burnice', agentIds: ['1171'] },
  { moduleId: 'agent:yuzuha', agentIds: ['1411'] },
  { moduleId: 'agent:nangong', agentIds: ['1511'] },
  { moduleId: 'agent:remielle', agentIds: ['1581'] },
  { moduleId: 'agent:yidhari', agentIds: ['1051'] },
  { moduleId: 'agent:grace', agentIds: ['1181'] },
  { moduleId: 'agent:nekomata', agentIds: ['1021'] },
  { moduleId: 'agent:piper', agentIds: ['1281'] },
  { moduleId: 'agent:hugo', agentIds: ['1291'] },
  { moduleId: 'agent:1351', agentIds: ['1351'] },
  { moduleId: 'agent:billy', agentIds: ['1081'] },
  { moduleId: 'agent:ellen', agentIds: ['1191'] },
  { moduleId: 'agent:evelyn', agentIds: ['1321'] },
  { moduleId: 'agent:vivian', agentIds: ['1331'] },
  { moduleId: 'agent:harumasa', agentIds: ['1201'] },
  { moduleId: 'agent:sigrid', agentIds: ['1591'] },
  { moduleId: 'agent:qianxia', agentIds: ['1491'] },
  { moduleId: 'agent:pan_yinhu', agentIds: ['1421'] },
  { moduleId: 'agent:trigger', agentIds: ['1361'] },
  { moduleId: 'agent:xixifu', agentIds: ['1521'] },
  { moduleId: 'agent:tsukishiro_yanagi', agentIds: ['1221'] },
  { moduleId: 'agent:orphie_magusa', agentIds: ['1301'] },
  { moduleId: 'agent:juhufu', agentIds: ['1241'] },
  { moduleId: 'agent:seed', agentIds: ['1461'] },
  { moduleId: 'agent:koleda', agentIds: ['1101'] },
  { moduleId: 'agent:1011', agentIds: ['1011'] },
  { moduleId: 'agent:corin', agentIds: ['1061'] },
  { moduleId: 'agent:miyabi', agentIds: ['1091'] },
  { moduleId: 'agent:liuyin', agentIds: ['1481'] },
  { moduleId: 'agent:norma', agentIds: ['1571'] },
  { moduleId: '1651', agentIds: ['1651'] },
  { moduleId: 'agent:1441', agentIds: ['1441'] },
  { moduleId: 'agent:anton', agentIds: ['1111'] },
  { moduleId: 'agent:yeshuguang', agentIds: ['1431'] },
  { moduleId: 'agent:lucy', agentIds: ['1151'] },
  { moduleId: 'agent:rina', agentIds: ['1211'] },
  { moduleId: 'agent:lighter', agentIds: ['1161'] },
  { moduleId: 'agent:yaojiayin', agentIds: ['1311'] },
  { moduleId: 'agent:nicole', agentIds: ['1031'] },
  { moduleId: 'agent:soukaku', agentIds: ['1131'] },
  { moduleId: 'agent:caesar', agentIds: ['1071'] },
  { moduleId: 'agent:zhao', agentIds: ['1341'] },
  { moduleId: 'agent:ben', agentIds: ['1121'] },
  { moduleId: 'agent:aire', agentIds: ['1501'] },
  { moduleId: 'agent:promia', agentIds: ['1541'] },
  { moduleId: 'agent:severian', agentIds: ['1631'] },
  { moduleId: 'agent:phoenix', agentIds: ['1641'] },
  { moduleId: 'agent:peiluo_prominence', agentIds: ['1551'] },
  { moduleId: 'agent:seth', agentIds: ['1271'] },
  { moduleId: 'agent:anby_zero', agentIds: ['1381'] },
  { moduleId: 'agent:jufufu_tiger_roar', agentIds: ['1391'] },
  { moduleId: 'agent:qingyi', agentIds: ['1251'] },
  { moduleId: 'agent:lucia_elowen', agentIds: ['1451'] },
  { moduleId: 'agent:banyue', agentIds: ['1471'] },
  { moduleId: 'agent:starlight_billy', agentIds: ['1531'] },
  { moduleId: 'agent:yixuan', agentIds: ['1371'] },
  { moduleId: 'agent:1141', agentIds: ['1141'] },
  { moduleId: 'agent:soldier11', agentIds: ['1041'] },
  { moduleId: 'agent:1601v1', agentIds: ['1601v1'] },
  { moduleId: 'agent:1601v2', agentIds: ['1601v2'] },
  { moduleId: 'agent:1601v3', agentIds: ['1601v3'], requires: ['1611', '1601'] },
  { moduleId: 'agent:1601v4', agentIds: ['1601v4'], requires: ['1611', '1601'] },
  { moduleId: 'agent:1601v5', agentIds: ['1601v5'], requires: ['1611', '1601'] },
  { moduleId: '1651v1', agentIds: ['1651v1'] },
  { moduleId: 'agent:1661v1', agentIds: ['1661v1'], requires: ['1661'] },
  { moduleId: 'agent:1661v2', agentIds: ['1661v2'], requires: ['1661'] },
  { moduleId: 'agent:1661v3', agentIds: ['1661v3'], requires: ['1661'] },
  { moduleId: 'agent:1661v4', agentIds: ['1661v4'], requires: ['1661'] },
]

const entryOrder = new Map(mechanicManifest.map((entry, order) => [entry, order]))
const entryByAgent = new Map<string, MechanicManifestEntry>()
for (const entry of mechanicManifest) {
  for (const agentId of entry.agentIds) entryByAgent.set(agentId, entry)
}

function orderOf(module: AgentMechanicModule): number {
  for (const agentId of module.agentIds) {
    const entry = entryByAgent.get(agentId)
    if (entry) return entryOrder.get(entry)!
  }
  const specOrder = agentSpecs.findIndex(spec => spec.id === module.id)
  return mechanicManifest.length + (specOrder < 0 ? agentSpecs.length : specOrder)
}

/** 已加载子集按原静态注册序输出；未知/测试模块保持原相对顺序。 */
export function sortAgentMechanics<T extends AgentMechanicModule>(modules: readonly T[]): T[] {
  return modules.map((module, index) => ({ module, index, order: orderOf(module) }))
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map(item => item.module)
}
