/**
 * 招式行取值簇（自 `resourceCalc/helpers.ts` 整段迁出 —— R22 熵批 2 / R22-S2 刀 B，**纯搬迁**）。
 *
 * 职责（一个域：**从 `AgentSkills` 的倍率表里取值**）：
 *   ① 行值提取 `getRowValue` / 倍率融合 `fusedRowValue` / 招式查找 `findMoveById` / 平A第 3 段挑选
 *      `pickThirdNamedBasicSegment` 这 4 个纯查询的**定义在 `data/moveTableQueries.ts`**（2026-09-19 round 37
 *      下沉，理由见下），调用方直接从那里导入；本文件只 import 自用的 `getRowValue` / `pickThirdNamedBasicSegment`。
 *   ② 平A基准段 `getBasicComboMoves` / `averageBasicRows`（按英文名查招式的 findMoveByEnglishName 已于 CC-273 删除：招式一律按 moveId 认）
 *   ③ 行分类与派生量 `isHealingRow` / `getHealingAmount` / `getSpecialResourceRecovery`
 *   ④（已删，CC-224）元素 → 面板键映射表：现为 `@/utils/elementStatKeys`
 *
 * ⚠ 落点必须是 `resourceCalc/` **目录直属**的 `.ts`：子目录会整类逃出
 * `listAgentBranchFiles()` 的 agentId 棘轮度量面（`scripts/check-guards.mjs`；R22 分诊 §3 闸门 4 实测）。
 * ⚠ 与 `./helpers` 的关系：`./helpers` 从本文件 import `getHealingAmount` / `getSpecialResourceRecovery` /
 * `getBasicComboMoves` / `averageBasicRows`；**本文件对 `./helpers` 零出边** ⇒ 无环、无 TDZ 风险。
 *
 * ⚠ 为什么 4 个纯查询要再下沉一层到 `src/data/`（round 37，OPEN-ITEMS R35-J2）：录入层
 * `mechanics/agents/claret.ts` 需要 `pickThirdNamedBasicSegment` / `fusedRowValue`，而录入层
 * **值导入编排层**是全仓唯一一条反向边（8 模块 SCC）。`src/data/` 是三层都可依赖的公共底
 * （先例 `sharpCritMultiplier`），判据 19 `layer-inversion` 盯着录入层不再值导入 `composables`。
 */
import type { useCatalogStore } from '@/stores/catalog'
import type { AgentSkills, SkillMove, SkillRow } from '@/types/catalog'
import type { SkillExecution } from '@/types/resource'

import { getRowValue, pickThirdNamedBasicSegment } from '@/data/moveTableQueries'
import { isNumberedBasicSegment } from '@/data/basicSegment'

// ---- 元素 → 面板字段名：CC-224 起单一来源 `@/utils/elementStatKeys`（原 3 张表与本壳已删，不要在此重建） ----

export function isHealingRow(row: SkillRow): boolean {
  const id = String(row.id).toLowerCase()
  const kind = String(row.kind).toLowerCase()
  const label = `${row.label?.zhCN ?? ''}${row.label?.en ?? ''}`.toLowerCase()
  return id.includes('heal') || id.includes('hp_recover') || id.includes('hp_recovery')
    || kind.includes('heal') || label.includes('治疗') || label.includes('回血') || label.includes('生命回复')
}

export function getHealingAmount(move: SkillMove): number {
  let total = 0
  for (const row of move.rows) {
    if (!isHealingRow(row)) continue
    // CC-240：吃逻辑编辑器行规则（按 row.id 取；catalog 1352 招行 id 唯一、无缺 id）
    total += getRowValue(move, row.id)
  }
  return total
}

export function getSpecialResourceRecovery(move: SkillMove): number {
  // 专属资源回复：attack_data_0（kind=special 第一行 = 席德钢能/比利决意/青衣电压/普罗米娅寒蚀）。
  // attack_data_1/2… 是其他通道（如回血），不混入本字段；观察：attack_data_0 秒均 ≈ 11（钢能）。
  for (const row of move.rows) {
    if (String(row.kind) === 'special') {
      return getRowValue(move, row.id) // CC-240：吃逻辑编辑器行规则
    }
  }
  // 兜底：非标准 recovery 行（旧式专属回复）求和
  let total = 0
  for (const row of move.rows) {
    const id = String(row.id)
    if (!id.includes('recovery')) continue
    if (id === 'energy_recovery' || id === 'decibel_recovery') continue
    if (isHealingRow(row)) continue
    total += getRowValue(move, row.id) // CC-240
  }
  return total
}

/**
 * 无 #N 段时的整套普攻聚合：同名且 actionTime > 0 的段构成一个连段，动作时长为 0 的协同段不参与。
 * 返回行的 values = 整套合计、actionTime = 整套秒数；调用方再相除得到 Σ各段数值 / Σ动作时长，
 * 等价于按 actionTime 加权平均各段秒均值。名字不同的多套招式无法推断循环，仍需显式 basicBenchmarkMoveId。
 */
function aggregateUnnumberedBasicCombo(moves: readonly SkillMove[]): SkillMove | null {
  const timed = moves.filter(m => (m.actionTime ?? 0) > 0)
  if (timed.length === 0) return null
  if (timed.length === 1) return timed[0]
  const first = timed[0]
  if (!timed.every(m => m.name.zhCN === first.name.zhCN && m.name.en === first.name.en)) return null

  const rows = new Map<string, SkillRow>()
  for (const move of timed) {
    for (const row of move.rows) {
      const value = getRowValue(move, row.id)
      const previous = rows.get(row.id)
      if (previous) previous.values[0] += value
      else rows.set(row.id, { ...row, values: [value] })
    }
  }
  return {
    // 聚合段不是任何单一真实招式：空 id 让汇总行保持无 benchmarkMoveId，避免单段专属 buff 错配整套。
    id: '',
    name: { zhCN: `${first.name.zhCN}（整套聚合）`, en: `${first.name.en} (full combo)` },
    damageElement: first.damageElement,
    skillType: first.skillType,
    timeType: 'normal',
    actionTime: timed.reduce((sum, m) => sum + (m.actionTime ?? 0), 0),
    rows: [...rows.values()],
  }
}

// @fact engine:平A/无#N整套聚合 口径: 显式 basicBenchmarkMoveId 与 #N 基准段都不可解析时，同名且 actionTime>0 的普攻段合成整套；秒均值=Σ段值/ΣactionTime，actionTime=0 的协同段不参与；辅助默认权重0不变，手动要算时可算且不NaN | 据 用户@2026-12-03「平a占比为0，通常不打。一定要算平a的话可以把普攻聚合一个平均值」 | 验 src/composables/__tests__/basicBenchmarkMatchCc193.test.ts | 锚 src/composables/resourceCalc/skillRows.ts#getBasicComboMoves | 信 确认
// ⟳复核: 若新增角色既无显式 basicBenchmarkMoveId 又无法按 #N 解析，或出现「同名普攻段时长差异极大（聚合秒均失真）」的角色，重核聚合口径（是否该按段数而非 actionTime 加权） | 到期 2027-06-30
/**
 * 获取平A秒均基准（通常为单段；无 #N 时可返回整套聚合段）。
 * 优先：catalog agent.basicBenchmarkMoveId（数据配置，在全部普攻招式里找，不受 #N 命名约束）→ 默认第 3 段（#3）；不足 3 段取最后一段。
 * 最终兜底：无 #N 段时聚合同名整套普攻（用户 2026-12-03：辅助默认不打；一定要算时聚合一个平均值）。
 * CC-321：原有第二来源 `BASIC_BENCHMARK_OVERRIDE`（代码内硬编码表，自建立起一直为空）已删——基准段裁决只写 catalog 数据字段。
 */
export function getBasicComboMoves(
  skills: AgentSkills | undefined,
  agentId?: string,
  catalogStore?: ReturnType<typeof useCatalogStore>,
): SkillMove | null {
  const basic = skills?.categories.find(c => c.id === 'basic')
  if (!basic) return null

  // 0. 数据配置（catalog agent.basicBenchmarkMoveId）是显式裁决，在全部有动作时长的普攻招式里找，
  //    **不受下方 #N 命名启发式约束**（CC-193：1631/1641 新版 catalog 普攻段名不带 #N ⇒ 旧写法连数据配置都被否决，
  //    汇总平A行无倍率 ⇒ 普攻伤害恒 0）。
  if (agentId && catalogStore) {
    const dataId = catalogStore.agentsMap.get(agentId)?.basicBenchmarkMoveId
    if (dataId) {
      const found = basic.moves.find(m => m.id === dataId && (m.actionTime ?? 0) > 0)
      if (found) return found
    }
  }

  // 1. 收集所有 #N 段（排除 dash/dodge），数组顺序 = 原始顺序（#1,#2,#3...）
  const all: SkillMove[] = []
  for (const move of basic.moves) if (isNumberedBasicSegment(move)) all.push(move) // CC-320
  if (all.length === 0) return aggregateUnnumberedBasicCombo(basic.moves)

  // 4. 默认第 3 段（index 2），不足取末尾
  return pickThirdNamedBasicSegment(all)
}

export function averageBasicRows(
  skills: AgentSkills | undefined,
  agentId?: string,
  catalogStore?: ReturnType<typeof useCatalogStore>,
): Partial<SkillExecution> {
  const move = getBasicComboMoves(skills, agentId, catalogStore)
  if (!move) return {}
  const at = move.actionTime ?? 1

  const s = (rowId: string) => getRowValue(move, rowId) / at
  return {
    damageMultiplier: s('damage'),
    dazeMultiplier: s('daze'),
    anomalyBuildUp: s('anomaly_buildup'),
    specialResourceRecovery: getSpecialResourceRecovery(move) / at,
    healingAmount: getHealingAmount(move) / at,
    skillTableResolved: true,
    skillTableNote: move.id
      ? '平A按基准段（默认#3）秒均 × 平A时间计算（只打该段）。'
      : '平A按整套连段秒均（各段合计 ÷ 动作时长合计）× 平A时间计算。',
  }
}
