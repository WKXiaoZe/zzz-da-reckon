import type { DamagePoolRow } from './helpers'
import { fillCacheStats, resetFillCache, setFillCacheEnabled } from './fillCache'
import { freezeCached } from './freezeCached'
import type { CalcRoundResult } from './roundResult'
/**
 * **calcOutput 记忆化**（2026-09-23 mcp-engine，用户批准高风险引擎优化）。
 *
 * 背景（实测）：引擎一次完整求值 = 外层不动点 × 可行性降配扫描（最多 8 档，每档又是一整个外层不动点），
 * 单队 60–230ms；而**搜索型调用方**（权重分配 B/C、难度爬梯试开/回滚、散点页、合轴松弛）反复「改 → 读 → 改回」，
 * 同一配置被重算多次：难度曲线 G2 爬梯 31 次真重算里只有 12 个不同配置（`.zc/mcp-engine/keys.json`）。
 *
 * 做法：calcOutput 是**确定性纯函数**——输入 = config store 全部 state + 目录数据 + 生效的行融合规则。
 * 以它们为键做小容量 LRU；命中直接返回上次的结果对象（同一引用，下游 computed 正常失效/重算）。
 *
 * 正确性护栏：
 *  - 键 = `config.$state` 的 JSON（**经响应式代理读取**，于是每个字段都建立依赖；不能 toRaw——那样读到的是 ref 对象且不追踪），
 *    **默认全部 state 进键**（漏字段 = 静默错值，这正是高风险所在；宁可多失效）。store 的全部 state ref 都在 `$state` 里（出生态键表逐个登记，见 config.ts）。
 *    **无排除项**：纯界面态（页签 / 选中槽位）已搬到 `stores/ui.ts`（CC-356），config `$state` 只含计算输入。
 *  - 因此**没有手动失效**：任何 state 写入本身就让计算失效。原 `refreshTrigger`/`triggerRefresh()` 与三个「刷新」按钮
 *    已删（CC-354 删内部调用、CC-355 删按钮与字段）。store 外的输入要么是响应式的（行融合规则），要么是测试专用开关。
 *  - 目录数据按**对象身份**进键（`catalog` / `teammateBuffGroups` / `buildRecommendations` 整体替换才会变；
 *    全库无原地改目录的生产代码，已核）。
 *  - **读 `$state` 的每个字段本身就建立了响应式依赖**——键计算让 calcOutput 依赖全部 state，比原来更宽，不会漏失效。
 *  - 求值**无副作用**（`solveTeam` 只读输入、不写 store）⇒ 命中跳过求值是安全的，记忆化没有例外路径；
 *    将来若引入求值内写 store，该路径必须绕过记忆化（命中会跳过那次写）。
 *  - 结果对象被视为只读（全库无对 resourceResult/stunPool/anomalyPool 的原地写，已 grep 核）。
 */
/** 容量 16：难度爬梯单队 G2 实测 12 个不同配置（8 装不下、命中率掉一半）；r707 起全部实例共享这一份 */
const CALC_OUTPUT_MEMO_MAX = 16
/**
 * calcOutput 记忆化 LRU：**模块级，全部实例共享**（r707；此前每个实例各一份）。
 * 键已含全部输入（见上），calcOutput 是键的确定性纯函数（热启动逐位透明，`@fact engine:热启动逐位透明`）
 * ⇒ 同一输入由哪个实例算都逐位相同，共享不改变任何结果，只省掉重复求值。
 * 实测（r707 探针）：每次改队伍配置，页面实例先算一遍，应用级时间权重分配（`useTimeWeightAutoAllocation`）
 * 的基线读的是同一状态——共享后这一遍命中：普通队 2 → 1 遍，重队 4 → 3 遍。
 * ⚠ 共享的前提：实例参数（`createResourceCalc` 的 configStore / catalogStore）只经键里的 `$state` 与目录身份影响结果；
 *   将来新增影响 calcOutput 的实例参数必须一并进键，否则别的实例会命中按另一组参数算出的结果。
 */
const calcOutputMemo = new Map<string, CalcRoundResult>()
/** 同一完整输入键的下游伤害池；与 calcOutput 同步旁路，测试环境深冻结后共享。 */
const damagePoolMemo = new Map<string, DamagePoolRow[]>()
/** 测试/诊断：记忆化命中统计（全局，与 LRU 一样跨实例） */
const calcOutputMemoStats = { hits: 0, misses: 0, bypass: 0 }
export function getCalcOutputMemoStats(): {
  hits: number
  misses: number
  bypass: number
  /** 填充搜索缓存（`resourceCalc/fillCache.ts`）：与外层 hits/misses 同比，用于「命中率 < 30% 就停下」口径 */
  fill: { hits: number; misses: number; bypass: number; candidates: number; baselines: number; evictions: number; size: number }
} {
  return {
    ...calcOutputMemoStats,
    fill: {
      hits: fillCacheStats.hits,
      misses: fillCacheStats.misses,
      bypass: fillCacheStats.bypass,
      candidates: fillCacheStats.candidates,
      baselines: fillCacheStats.baselines,
      evictions: fillCacheStats.evictions,
      size: fillCacheStats.size,
    },
  }
}
/**
 * 全局开关（测试做 A/B 逐位对照用；生产恒开）。
 *
 * `false` 时**三层缓存一起关**：外层 `calcOutputMemo` / 下游伤害池旁路 + 填充搜索缓存清空并旁路——
 * 逐位对拍要的正是「HEAD 的真求值」口径（只看外层关掉的话，填充搜索那层仍可能把上次结果还回来，
 * 对拍会退化成恒等式；判据见 `marginalFill.test.ts` 的零漂移用例）。
 */
let calcOutputMemoEnabled = true
export function setCalcOutputMemoEnabled(on: boolean): void {
  calcOutputMemoEnabled = on
  // 三层一起开关：对拍要的是 HEAD 的「真求值」口径，只关外层的话下游缓存仍会把上次结果还回来，
  // 重复运行类判据（落点唯一 / 历史无关）会退化成恒等式。关 = 顺带清空，免得再打开时命中旧口径的条目。
  setFillCacheEnabled(on)
  if (!on) {
    resetFillCache()
    damagePoolMemo.clear()
  }
}

/** 外层求值的唯一缓存入口；key 惰性读取，关闭时保留原有无 key 依赖语义。 */
export function memoizeCalcOutput(key: () => string, compute: () => CalcRoundResult): CalcRoundResult {
  if (!calcOutputMemoEnabled) {
    calcOutputMemoStats.bypass++
    return freezeCached(compute())
  }
  const resolvedKey = key()
  const hit = calcOutputMemo.get(resolvedKey)
  if (hit !== undefined) {
    calcOutputMemoStats.hits++
    calcOutputMemo.delete(resolvedKey); calcOutputMemo.set(resolvedKey, hit)
    return hit
  }
  calcOutputMemoStats.misses++
  const out = freezeCached(compute())
  calcOutputMemo.set(resolvedKey, out)
  if (calcOutputMemo.size > CALC_OUTPUT_MEMO_MAX) {
    const oldest = calcOutputMemo.keys().next().value
    if (oldest !== undefined) calcOutputMemo.delete(oldest)
  }
  return out
}

/** 伤害池与 calcOutput 共用输入键；关闭或未命中外层求值时保持原样重算。 */
export function memoizeDamagePoolRows(
  key: () => string,
  calcOutput: () => CalcRoundResult | null,
  compute: () => DamagePoolRow[],
): DamagePoolRow[] {
  if (calcOutputMemoEnabled && calcOutput()) {
    const resolvedKey = key()
    const hit = damagePoolMemo.get(resolvedKey)
    if (hit !== undefined) { damagePoolMemo.delete(resolvedKey); damagePoolMemo.set(resolvedKey, hit); return hit }
    const rows = freezeCached(compute())
    damagePoolMemo.set(resolvedKey, rows)
    if (damagePoolMemo.size > CALC_OUTPUT_MEMO_MAX) {
      const oldest = damagePoolMemo.keys().next().value
      if (oldest !== undefined) damagePoolMemo.delete(oldest)
    }
    return rows
  }
  return compute()
}
