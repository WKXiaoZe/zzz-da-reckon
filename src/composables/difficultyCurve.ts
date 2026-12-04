/**
 * 难度曲线展示层：把 `climbDifficultyLadder` 的**关键旋钮点**变成可画、可比的形状。
 *
 * 用户 2026-10-12 口径（改这里前先读，取代 2026-09-10 的「五档贪心阶梯」）：
 *  ① **x 轴 = 每队自己的优化路径**，纵轴伤害、**x 是「自动算的操作难度」绝对值**
 *     （= Σ交互次数×权重 + **时间压力秒×权重**，与散点页横轴同一把尺）；**交互次数按装配期截断存活率缩**
 *     （`kept/requested`，见 `liveInteractions`）——**各队起点/走向不齐是特性**，
 *     对比看的是形状（起点 / 斜率 / 天花板 / 提升倍数）；
 *     ⚠️ 时间压力 = 硬溢出 + 合轴抵扣 **一笔秒数**，只挂一个权重；x 仍**不保证单调**；
 *  ② 点 = **少量关键旋钮点**（`最低 / 刚好实现轴模式 / 重大进步 / 最高`，见 `difficultyLadder.ts` 文件头），
 *     **不再是按性价比竞争的贪心路径**；
 *  ③ 每点如实报**轴态**（完整轴 / 跳过 N 招 / 轴不可行 / 非轴队）——用户口径：「达不到资源要求而弃轴
 *     或者跳过部分招式了，**标注没正常打完就行**」。
 *
 * **口径（与散点页对齐，别各自发明）**：
 *  · 全关基线 = `help teamCompare#applyTeamToStore`（预设声明的静态权重 / 交互 / 音擎 / 驱动盘）
 *    + `clearDifficultyLevers`（保底关、计数投影 off）+ `timeWeightStrategy='static'`（不跑自动分配）；
 *  · Boss / 期数 = 当前选中的期数视图（与散点同一入口）；
 *  · 金档可调（走 `applyGoldSteps`，缺省 = 该队基础金）；**不含 buff、不含「最优加金 / 自动下位」**
 *    （曲线要的是跨队同口径的形状）⇒ 起点 ≠ 散点页某个点，页面已注明。
 *
 * **关键次数标注**（用户 2026-09-10 口径：「难度上升到关键变化后可以标注，比如大招多了一次，
 * 毁伤多一次，异常角色就紊乱多一次乱流多一次」）：每点采一次 `captureKeyCounts` 快照，
 * 相邻点差分后**只标注 Δ≥1 的跃迁**（引擎次数常带小数，+0.1 的微调不算"多一次"，只进 tooltip）；
 * 另加一项**「合轴节省」（秒）**——合轴率优化解放出来的前台时间。
 * 队伍级 7 项来自引擎字段，角色专属项来自模块自己的 `resourceSections` 展示行（`<数> 次`）——
 * **不在这里硬编码角色**，新增角色只要模块有那行就自动被标注。
 *
 * **伤害归因**：同一份快照里还采「伤害按来源分组」（直伤行用招式名、异常行用行 `type`），
 * 相邻点差分 → 「这一点 +N 伤害是谁贡献的，又被谁挤掉了」。**Σ 分组 ≡ 该点总伤害**
 * （`teamTotalDamage` 就是 `damagePoolRows` 求和）⇒ 归因是精确账，不是启发式；判据测试按这条不变量钉住。
 *
 * `buildCurveChart` 是纯函数（不碰 store / 引擎），实现与判据分别在 `difficultyCurveChart.ts` 与其同名单测。
 *
 * @fact engine:难度曲线/环境模式 口径: `environment` 缺省 = **自身实力**（全部队用 `options.phase`、不吃 buff，与改动前逐位相同）；传了 = **综合实力**（每条道 =（预设 × 该队版本内**该 Boss 上岗的每一期**），各吃**该期血量 + 该期 buff**）。buff 三态 `none`/`auto`（该期牌里伤害最高，硬算）/`manual`（同名找不到 = 不吃，不静默换牌）；`lanesOf` 返回空 ⇒ **零行**，不塞假道 | 据 用户@2026-10-13（「勾选了环境……就是想看在不同期数的血量膨胀上也可以选择对应期数的 buff 作为增幅的综合实力」+「并不是每期一个点，而是有 boss 的期数才会有点」+「压力会变成 1-3 倍」）·复核@2026-12-02 | 验 difficultyCurveEnvironment.test.ts::★ 环境 ON：每队用**自己那一期**的敌人数值 | 锚 src/composables/difficultyCurve.ts#computeDifficultyCurves | 信 确认
 * ⟳复核: 若引擎改为「伤害也吃 Boss 血量」（如按血量百分比结算的机制），重核「只换 hp 的判据是 vacuous」这条注释是否仍成立 | 到期 2027-04-30
 *
 * @fact engine:难度曲线/x轴 口径: x = **自动算的操作难度绝对值** = `computeDifficulty`(当前点实打交互次数, 时间压力秒, 用户权重) —— 与散点页横轴同一函数同一单位（故可直接对齐比较）；**时间压力 = 硬溢出 overflowSeconds + 合轴抵扣 saved，一笔秒数只挂一个权重**；各队起点不齐是特性，且 x 不保证单调 | 据 用户@2026-09-10·口径合并@2026-09-11·复核@2026-09-25·复核@2026-09-30·复核@2026-10-07·复核@2026-10-12（T140c 改关键点结构，x 口径不变）·复核@2026-12-02 | 验 difficultyCurve.test.ts::集成：x 轴 = 实测操作难度 | 锚 src/composables/difficultyCurve.ts#measureOperationalDifficulty | 信 确认
 * @fact engine:难度曲线/伤害归因 口径: 每点伤害按来源分组（直伤行 = 招式名、异常行 = 行 `type`，同名跨槽位合并），Σ 分组 ≡ 该点总伤害 ⇒ 归因精确；相邻点差分 = 正贡献 top + 被挤掉（最负在前）+ 其余，三段合计 ≡ 总 Δ | 据 实测@2026-09-10·复核@2026-09-25·复核@2026-09-30·复核@2026-10-12 | 验 difficultyCurveChart.test.ts::伤害归因 | 锚 src/composables/difficultyCurveChart.ts#attributeDmgChanges | 信 确认
 * @fact engine:难度曲线/交互项截断缩 口径: x 的交互项按**装配期截断存活率**缩到「180s 里真打的次数」——每槽因子 = `convergence.truncationBySlot` 的 kept/requested（引擎截断是整槽按比例缩，故同比例缩该槽交互）；并先按引擎非轴降配 `interactionScale`（`DOWNSCALED_INTERACTION_FIELDS`，`round(raw×scale)`）缩；截断因子与降配因子都不动时为 1 ⇒ 只有带截断**或**处于非轴降配的队数值会动。近似：按槽缩而没按交互类型精确缩（般岳 金身/双反 共用「冲霄」一行），精确版随 A 项（截断回灌资源循环）落地 | 据 用户@2026-09-11·复核@2026-09-25·复核@2026-09-30·复核@2026-10-07·复核@2026-10-12·复核@2026-12-02 | 验 difficultyCurve.test.ts::交互项按装配期截断存活率缩 + liveInteractionsDownscale.test.ts | 锚 src/composables/liveInteractions.ts#liveInteractions | 信 确认
 * @fact engine:难度曲线/关键次数标注 口径: **图上标注只取「变多」的 Δ≥1 次数跃迁**（`majorChanges`）；**「关键变化」面板 T183 起按方向分列**——「变多」/「变少」两列（`diffKeyCountsBoth`，`major` = |Δ|≥1）+「时间/备注」列放**秒量**（合轴节省，单位 s）与**难度回落**标注（`CurveDatum.back`）；Δ<1 的小数级微调只进 tooltip/单元格 title；关键次数 = 队伍级 7 项（大招/强特/连携/失衡/异常触发/紊乱/乱流，取自引擎结果字段）+ 角色专属「N 次」行（模块 `resourceSections` 自报，零角色硬编码） | 据 用户@2026-09-10·复核@2026-10-12·**改口径@2026-11-02（「交互次数写的太乱」「多的少的分别说」「有回退之类的也要说明」）** | 验 difficultyCurveChart.test.ts::只认「变多」 + difficultyCurveChart.test.ts::★ T183 双向差分：变少进 downChanges、x 回落进 back | 锚 src/composables/difficultyCurveChart.ts#diffKeyCountsBoth | 信 确认
 * ⟳复核: 面板列布局再改（合并变少列 / 秒量回并次数列）时重核本节口径是否仍描述实现 | 到期 2027-06-30
 * @fact engine:难度曲线/全关基线 口径: 「全关」= 散点页口径（`applyTeamToStore` 预设静态权重/交互 + `clearDifficultyLevers` + timeWeightStrategy=static），**不是** `resetDifficultyGoals` 的 agent 默认权重 ⇒ 展示层必须用 `opts.base` 覆盖；不含 buff/加金/自动下位，故曲线起点 ≠ 散点页的点（页面已注明） | 据 用户@2026-09-10·复核@2026-09-25·复核@2026-09-30·复核@2026-10-07·复核@2026-10-12·复核@2026-12-02 | 验 difficultyCurve.test.ts::computeDifficultyCurves | 锚 src/composables/difficultyCurve.ts#computeDifficultyCurves | 信 确认
 * @fact engine:难度曲线/轴上限 口径: 轴上限必须覆盖**所有要画的点**——`costMax` 取 `max(所有点的 x)`、`ratioMax` 取 `max(所有点的 ratio)`（散点图 `teamCompareScatter#xMax` 同口径）。**不得**用「末点 x」（`totalCost`，那是表里「终点难度」列的语义）：x 不保证单调（见上条），末点可能小于中途点 ⇒ 那些点 `cx = padL + (x/costMax)*plotW` 越出绘图区被 SVG 裁掉 | 据 实测@2026-10-12·用户报「难度曲线右边看不见」·复核@2026-12-02 | 验 difficultyCurveChart.test.ts::★ x 轴上限覆盖**所有点** + difficultyCurveChart.test.ts::★ 不变量：任意点集下 | 锚 src/composables/difficultyCurveChart.ts#buildCurveChart | 信 确认
 * ⟳复核: 若新增「按某维度截取/聚合曲线」的图型或改用对数轴，重核「轴上限覆盖所有点」是否仍成立（尤其筛选后只剩 1 队时——那是越界最严重的场景） | 到期 2027-04-30
 */
import { applyBossRoom } from '@/composables/bossRoom'
import { applySlotOverrides, NO_SLOT_OVERRIDES, type SlotOverrides } from '@/composables/presetSlotOverrides'
import { useCatalogStore } from '@/stores/catalog'
import { captureState, restoreStateDelta, stateDeltaOf } from '@/composables/configDelta'
import { type ConfigModel, type EvalConfig } from '@/stores/config'
import type { ResourceCalc } from '@/composables/useResourceCalc'
import { applyInteractionKnob, clearDifficultyLevers, climbDifficultyLadder, type LadderResult, type LadderSnapshot } from '@/composables/difficultyLadder'
import { absorbCapOf } from '@/composables/interactionControls'
import { axisStateOf, axisStands } from '@/composables/difficultyAxis'
import { applyAxisBinding, applyBuffToStore, applyGoldAllocationToStore, applyGoldSteps, applyTeamToStore, baseGoldOf } from '@/composables/teamCompare'
import { computeDifficulty, type DifficultyWeights } from '@/composables/operationalDifficulty'
import { presetBaseEngines } from '@/composables/goldStepsFromCatalog'
import type { AnalysisContext } from '@/composables/analysisScenario'
import { frontlineOccupationBreakdown } from '@/core/resource/timeOccupation'
import { continuousStunCount } from '@/core/stunPool'
import { continuousStunProgress, type ContinuousStunProgress } from '@/core/continuousStun'
import { stunWindowRatioOf } from '@/composables/difficultyRatio'
import { getAgentMechanic, type AgentMechanicModule } from '@/mechanics'
import { liveInteractions } from '@/composables/liveInteractions'
import type { BossPreset, BossPresetPhase, PhaseBuffCard } from '@/types/bossPreset'
import type { AnomalyPoolResult, CharacterResourceResult, StunPoolResult, TeamResourceResult } from '@/types/resource'
import { stunAxisPresets } from '@/data/stunAxisPresets'
import { COMBO_ALIGN_ABSORB_RATIO_SETTING } from '@/data/resourceDefaults'
import type { TeamPreset } from '@/types/teamPreset'
import type { AltAxisPoint, DifficultyCurveRow, LimitPointResult } from '@/composables/difficultyCurveChart'

// 兼容既有计算与展示调用方；以下名字的唯一实现/类型定义都在纯图表模块。
export {
  laneKeyOf, seriesForLane,
  diffDmgBySource, linkCountToDmg, attributeDmgChanges,
  diffKeyCounts, diffKeyCountsBoth, majorChanges,
  assignLabelLanes, pickNonOverlapping, estimateLabelWidth,
  axisWorseThanNoAxis, INTERACTION_CUT_MIN, axisColumnText, truncationHintAt, buildCurveChart,
} from '@/composables/difficultyCurveChart'
export type {
  DifficultyCurveRow, AltAxisPoint, LimitPointResult,
  DmgSourceChange, CountDmgLink, DmgAttribution, KeyCountChange,
  CurveDatum, TruncatedDatum, NoAxisDatum, CurveTruncatedPoint, CurveSeries,
  TruncationHint, CurveChartData,
} from '@/composables/difficultyCurveChart'

type Calc = ResourceCalc

export interface DifficultyCurveOptions {
  presets: TeamPreset[]
  boss: BossPreset
  /** 目标期数（与散点页同一入口：`selectedPhase`） */
  phase: BossPresetPhase
  /**
   * **环境模式**（用户 2026-10-13：「如果勾选了环境，那么就不是看自身实力了，而是想看在不同期数的
   * 血量膨胀上也可以选择对应期数的 buff 作为增幅的综合实力」）。
   *
   * - 不传 / `undefined` = **自身实力**：每个预设出**一条**曲线，用 `options.phase` 的 Boss 数值、
   *   **不吃 buff** ⇒ 与改动前**逐位相同**（回归判据，见 `difficultyCurve.test.ts::环境 OFF`）；
   * - 传了 = **综合实力**：由 `lanesOf(presetId)` 给出该队要跑的**若干条道**，道 = （预设 × 该期）。
   *
   * ## 为什么是「道」而不是「每队一条」
   *
   * 用户第二次回答把粒度说清了：**同版本血量相同、buff 不同** ⇒ 当前口径（不吃 buff）下同版本多期
   * **确实没差别**，所以现在按版本算是对的；**勾了环境（吃该期牌）后期与期才有差别**，必须细到
   * 「有该 Boss 的期」。而且**不是每期都有点**——实测同一 Boss 每版本最多上 2 期（如死路屠夫 3.1 只有
   * 690441/690421 两期）⇒ 道数 = 预设 × 该范围的 1~3 期，压力 1~3 倍。
   *
   * 期数轴的构造与归期仍在展示层（`difficultyCurve3d#derivePeriodAxis` / 页面），本函数只按
   * `lanesOf` 的表求值 ⇒ 保持「输入确定 ⇒ 输出确定」的纯求值器。
   */
  environment?: {
    /**
     * 该预设要跑的若干条道（`key` 只需在本预设内唯一——调用方拿它把结果行认回自己的道，
     * 也是 `CurveRunRequest.environment.lanes` 的序列化单位）。空数组 = 该队本期没有可跑的道
     * （页面如实标注，不静默塞一条假的）。
     */
    lanesOf: (presetId: string) => EnvLane[]
    /**
     * buff 三态：`none` 不吃（缺省）/ `auto` 每条道取该期伤害最高的牌 / `manual` 用 `manualBuffTitle`。
     * ⚠ `auto` 是**硬算**（道 × 牌），把该道的求值成本乘上牌数——用户 2026-10-13
     * 「buff 勾选与不勾选都要能做，你可以让用户自己选，也可以提供硬算功能」。
     */
    buffMode?: 'none' | 'auto' | 'manual'
    /** `manual` 模式的牌名（找不到同名牌 = 不吃，不静默退化成别的牌） */
    manualBuffTitle?: string
  }
  /** 相对门槛（缺省 1e-4）：③「重大进步」判定用（Δ伤害 ≥ 门槛 **且** 有 ≥1 次离散动作增量） */
  minGainRatio?: number
  /**
   * ② 的吸收率扫描步数（缺省 20 = 5% 网格，与 `containRatioOf` 同源）。
   * 单测调小以控成本；生产路径不给 = 全网格。
   */
  axisScanSteps?: number
  /**
   * 操作难度权重（主观量，页面「难度权重」弹层；缺省 = `INTERACTION_WEIGHTS` 默认表 + 时间压力 1 秒 = 1 点）。
   * 直接决定 x 轴：`computeDifficulty` 的 Σ(交互×权重) + 时间压力秒×权重（时间压力 = 硬溢出 + 合轴抵扣）。
   */
  difficultyWeights?: DifficultyWeights
  /**
   * **逐队页面覆盖**（用户 2026-10-26：「我想这里写成操作区，比如我从上面勾选的队伍也能写配置码」）。
   *
   * `presetId → SlotOverrides`：页面写的码压过该预设自带的 `slotCodes`。
   * 缺省不传 ⇒ 逐位不变（只有预设自带 `slotCodes` 生效）。
   *
   * ⚠ 走 `applySlotOverrides(preset, overrides, catalog)`：右位 0（无专武）会解析成
   * **下位表第一件**或用户点名的 `downgradeWEngineId`，所以曲线上「00」不是一个空音擎。
   */
  slotOverridesByPreset?: Record<string, SlotOverrides>
  /**
   * **算「非轴参照曲线」**（用户口径 2026-10-16，逐字）：
   *
   * > 「原来是砍掉了，**砍掉是正确的**，因为**残缺的数值不适合展示**。我本意是想展示**非轴模式**的数据的，
   * >  表示**模拟均匀战斗**而不是集中利用失衡易伤。」
   *
   * ⇒ 每个点上额外给一条「**同一支队、关掉轴**」的难度-伤害参照：非轴时引擎把失衡易伤**按时间均匀摊**
   * （`stunCoverage = min(1, 失衡次数×单窗/有效时长)`，不集中在轴内高倍率招式上）——
   * 这正是用户说的「均匀战斗」。有了它，图上就能直接读出「集中利用失衡易伤」比「均匀摊」多赚多少。
   *
   * ⚠ **不是把被砍的档画出来**（那些是「轴没打完」的残缺读数，用户明确说「残缺的数值不适合展示」）；
   * 本项是**同一难度点上的另一种打法**，与轴态无关。
   *
   * 成本：每个点一次完整求值（关轴 + 清轴状态）。点数为 1~4 ⇒ 每队多 1~4 次求值（现有每队 35~65 次）。
   * 缺省关（`ops.collectNoAxis`）⇒ 载荷与行为与改动前逐字节相同。
   */
  collectNoAxis?: boolean
  /**
   * **采「每档现场差分」**（用户 2026-10-16「能显示其资源池吗」「我本来想看看有没有 4 失衡，伤害为什么低」）。
   *
   * 开了它：每个点（含**被轴砍掉**的档）带 `scene`（现场差分）、每行带 `sceneBase`（运行基线），
   * 展示层可 `restoreStateDelta` + 新建独立场景**按需重算**该档完整资源池。
   * 关着（缺省）：不采 ⇒ 载荷与行为与改动前逐字节相同。
   *
   * 成本：每档一次 `JSON.stringify` 全表比对（实测 ~0.2ms/档，相对 50–120ms 的一次全队求值可忽略）。
   */
  collectScenes?: boolean
  // 注意：这里**没有**金数档参数——曲线口径固定为预设基础金（金数提升属「提升率」类图表，
  // 用户 2026-09-10 口径；2026-09-13 曾发现接口上留过一个从未接线的 goldLevel 死参数，已删）。
  // 也**没有** `goals` / `baseGoals`：T140c 起结构是「四个定点」，不再有可换的目标集
  // （旧 `goals` 参数随贪心阶梯一并删除，别留死参数）。
}

/**
 * 环境模式下的一条道：该预设要跑的**一个期**（`key` 在本预设内唯一）。
 * 三处共用同一形状（本文件的 `lanesOf` / `CurveRunRequest.environment.lanes` 的元素 / 页面的道表），
 * 故起名引用而不是各写一遍字面量（判据 29：同形字面量写两处以上就起名）。
 */
export interface EnvLane {
  key: string
  phase: BossPresetPhase
  buffs: PhaseBuffCard[]
}


/**
 * 逐队算难度曲线（同步）。调用方按队分批调度避免卡 UI（同 `computeTeamComparePoints`）。
 * 计算完成/异常后恢复现场（队伍/敌方/轴/全局 buff + 机制开关 + 权重分配策略）。
 *
 * ## 切轴档（`preset.altAxes`）与爬梯的关系（T140c）
 *
 * 旧结构把 `altAxes` 做成一条贪心目标（`AXIS:*`）。新结构只有四个定点、且卡 §6.2 要求
 * 「每队 1~4 点」⇒ `altAxes` 不进 `ladder.points`，不增加第 5 点。
 * 但「移出爬梯」不等于「无生产消费者」：每道爬梯完成后由 `computeAltAxisPoints`
 * 在 ④（max）现场换轴求值，结果写入 `altPoints`，由 UI 作为曲线外补充点单独渲染。
 * ④ 的轴态仍按实际轴结果上报；当前全库仅 `banyue-liuyin-lucia` 一条预设声明 `altAxes`。
 * 历史否决记录见 `docs/ENGINE_PIPELINE_GUIDE.md` §4（其中旧「空操作」结论已被补充点判据推翻）。
 */
export function computeDifficultyCurves(scenario: AnalysisContext, options: DifficultyCurveOptions): DifficultyCurveRow[] {
  const { config: configStore, calc } = scenario
  /**
   * **求值起点的整份现场**（运行基线）——必须在任何改写之前采（`clearDifficultyLevers` / `applyBossRoom` /
   * 每道的 apply 都在下面），否则差分就不是相对起点、而是相对半路状态（重放会漏掉前面的改动）。
   */
  const sceneBase = options.collectScenes ? captureState(configStore) : null
  const baseAxis = configStore.getAxisState()
  const rows: DifficultyCurveRow[] = []
  applyBossRoom(configStore, options.boss, options.phase)
  // 「全关」= 不跑自动权重分配；②③④ 里的 joint 由阶梯自己显式跑
  configStore.timeWeightStrategy = 'static'
  /**
   * **用户的合轴吸收上限**：必须在**队循环之前**取一次快照并显式传进每个阶梯。
   *
   * 为什么（2026-10-05 实测修）：`climbDifficultyLadder` 的 `ctx.absorbCap` 契约是
   * 「用户在『全关』**之前**的值」，但本函数每队新建 `{ config, calc }` 字面量 ⇒ 该字段恒
   * `undefined` ⇒ `clearDifficultyLevers` 退化成**读当前 setting**，而上一队跑完后
   * setting 停在它自己的档位 ⇒ **下一队把那个残留值当成「用户上限」**，④ 的天花板被压低。
   *
   * 实测（`ysgdecisive.perf.ts`，一次调用传两队）：`auto-1431-1481-1491` 的 `final`
   * 125.22M → **119.33M**（差 5.89M）。⚠ 页面**当前**不受影响（逐队一次 `withAnalysisScenario`，
   * 写入落在场景克隆里不回 UI store）；但这是**潜在**缺陷，且 ④ 承载天花板 ⇒ 一并修掉。
   */
  const userAbsorbCap = absorbCapOf({ config: configStore, calc })
  const env = options.environment
  const buffMode = env?.buffMode ?? 'none'
  /**
   * **一条道 =（预设 × 一个期）**。无环境时每个预设恰好一条道（用 `options.phase`），
   * 与环境 ON 走**同一套循环**——避免「两条路径各写一遍」造成的口径漂移（这正是改动前
   * `environment` 那版实现的问题：OFF 分支和 ON 分支各有一份 apply 顺序）。
   * `key === null` 标记「自身实力」道（调用方按 `presetId` 认领；行里 `periodKey` 为 null）。
   */
  interface Lane { preset: TeamPreset; key: string | null; phase: BossPresetPhase; buffs: PhaseBuffCard[] }
  for (const preset of options.presets) {
    const lanes: Lane[] = env
      ? env.lanesOf(preset.id).map(l => ({ preset, key: l.key, phase: l.phase, buffs: l.buffs }))
      : [{ preset, key: null, phase: options.phase, buffs: [] }]
    for (const lane of lanes) {
      // 逐槽固定配置（2026-10-25）：把「队友 65 丽娜 / 61 克拉蕾」这种**属于这支队**的配置
      // 收敛进 preset —— 剔除固定槽的加金步，好让下面 applyGoldSteps 只动没固定的槽。
      // 无 slotCodes 时原对象引用原样返回（零改动）。
      const { preset: lockedPreset, locked: lockedSlots } = applySlotOverrides(
        preset,
        options.slotOverridesByPreset?.[preset.id] ?? NO_SLOT_OVERRIDES,
        useCatalogStore(),
      )
      applyAxisBinding(configStore, baseAxis, lockedPreset)
      // 每道**先摆房间**：Boss 数值按期取（无环境 = 当期，与改动前同一句、同一顺序）
      applyBossRoom(configStore, options.boss, lane.phase)
      /**
       * **buff 三态**：`auto` = 该道在该期的牌里取伤害最高者（硬算，用户 2026-10-13「提供硬算功能」）；
       * `manual` = 指定牌名（找不到同名牌 = 不吃，**不静默退化成别的牌**）；`none` = 不吃。
       *
       * ⚠ 硬算前必须把现场摆成「全关 + 该队」再比：否则算的是上一道残留现场的伤害
       * （曲线要的基线 = 全关，见 `difficultyCurve.ts` 文件头）。
       * ⚠ 牌按**全关现场**选一次、整条道复用（不随阶梯档位重选）：牌的收益跨难度档基本稳定，
       * 逐档重选会把「挑最好的」噪声引进曲线，且成本翻倍。
       */
      let chosen: PhaseBuffCard | null = null
      if (buffMode === 'manual') {
        chosen = lane.buffs.find(b => b.title === env?.manualBuffTitle) ?? null
      } else if (buffMode === 'auto') {
        const cards = lane.buffs.slice()
        if (cards.length > 0) {
          clearDifficultyLevers({ config: configStore, calc })
          applyTeamToStore(configStore, preset)
          let bestDmg = -1
          for (const card of cards) {
            applyBuffToStore(configStore, card)
            const dmg = calc.teamTotalDamage.value
            if (dmg > bestDmg) { bestDmg = dmg; chosen = card }
          }
        }
      }
      // 无环境时这一句是 `null`（= 清空牌表），与改动前 `computeTeamComparePoints` 的缺省同效；
      // 环境 ON 时把选中的牌写进去（`null` = 不吃）
      applyBuffToStore(configStore, chosen)
      // 配装口径：套该队**预设基础金**的 `applyGoldSteps`（含 standardSteps 常驻步；缺省路径也走它，
      // 否则「预设基础档」会漏掉常驻步而出现两个数）。曲线**不提供**金数档覆盖——金数提升属于
      // 「提升率」类图表，不是难度曲线的事（用户 2026-09-10 口径）。
      /**
       * 基础金与基础音擎都取**合并后**的 `lockedPreset`：
       * 页面写的配置码（如 `00` = 无专武 + 下位件）会改变这支队的基础金，
       * 拿原始 `preset` 算会把「页面写进去的配置」当成不存在（金数标签与实穿不符）。
       */
      const applied = applyGoldSteps(
        lockedPreset.goldSteps,
        baseGoldOf(lockedPreset),
        baseGoldOf(lockedPreset),
        lockedPreset.standardSteps ?? [],
        lockedPreset.wEngines ?? presetBaseEngines(lockedPreset, useCatalogStore()),
      )
      /**
       * `base` 回调每档都会重摆队伍（`applyTeamToStore` + `applyGoldAllocationToStore`），
       * 固定槽必须在那之后再盖上，否则第一档就被加金分配覆盖掉了（实测会静默回落到 0 命 1 精）。
       */
      const lockSlots = (config: ConfigModel): void => {
        for (let s = 0; s < 3; s++) {
          const c = lockedSlots[s]
          if (!c) continue
          config.setCinemaLevel(s, c.cinema)
          // 右位 0（无专武）⇒ 精炼取 1：游戏里没有精炼 0，且音擎已在 `lockedPreset.wEngines`
          // 里换成下位件（指定件 / 下位表第一件），不是"没带武器"。
          config.setWEngineModLevel(s, Math.max(1, c.wengine))
        }
      }
      const ladder = climbDifficultyLadder({ config: configStore, calc, absorbCap: userAbsorbCap }, preset.team, {
        minGainRatio: options.minGainRatio,
        axisScanSteps: options.axisScanSteps,
        capture: ctx => captureLadderSnapshot(ctx.config, ctx.calc),
        // 每档现场差分（含被轴砍掉的档）：展示层按需重算该档资源池，见 `DifficultyCurveOptions.collectScenes`
        // ⚠ 闭包里直接用 `configStore`（= 传给阶梯的那个 `ctx.config` 本身，同引用）：`LadderCtx.config` 的
        // 静态类型 `ConfigModel` 不含 `$state`（差分读它），而 `sceneOf` 的入参类型由阶梯给定 ⇒ 用闭包
        // 而不是改签名，也不必写 `as unknown as` 断言。
        ...(sceneBase
          ? { sceneOf: () => ({ base: sceneBase, delta: stateDeltaOf(sceneBase, captureState(configStore)) }) }
          : {}),
        /**
         * 非轴参照（用户 2026-10-16）：**在同一个落点上关轴重算一次**。
         * `noAxisOf` 由阶梯在「伤害已算好、即将落点」时调用 ⇒ 现场 = 该点现场。
         */
        ...(options.collectNoAxis
          ? { noAxisOf: (ctx: { config: ConfigModel; calc: ResourceCalc }) => measureNoAxisAt(ctx, preset, options.difficultyWeights) }
          : {}),
        // x 轴 = 自动算的操作难度（不是手填代价）
        costOf: ctx => measureOperationalDifficulty(ctx, preset, options.difficultyWeights),
        // 难度**构成明细**（与 costOf 同刻同现场量；悬停 tooltip 显示「算什么难度」）
        costDetailOf: ctx => measureOperationalDifficultyDetail(ctx, preset, options.difficultyWeights).detail,
        base: (ctx, team) => {
          clearDifficultyLevers(ctx)
          applyTeamToStore(ctx.config, lockedPreset)
          // 金步叠加：影画/精炼/音擎（驱动盘与权重/交互已由 applyTeamToStore 套好，金步不碰）
          applyGoldAllocationToStore(ctx.config, applied)
          lockSlots(ctx.config)
          void team
          return ctx.calc.teamTotalDamage.value
        },
      })
      rows.push({
        presetId: preset.id,
        name: preset.name,
        ladder,
        ...(sceneBase ? { sceneBase } : {}),
        periodKey: lane.key,
        periodId: lane.key === null ? null : lane.phase.phaseId,
        // 环境模式带上队名：同一期往往有多支队，只写期标签在图例/摘要里分不出谁是谁
        label: lane.key === null ? preset.name : `${preset.name} · ${lane.phase.label}`,
        hp: lane.phase.hp,
        limitPoint: computeLimitPointFor({
          ctx: { config: configStore, calc },
          preset,
          applied,
          ladder,
          phaseHp: lane.phase.hp,
          weights: options.difficultyWeights,
          baseAxis,
        }),
        /**
         * **曲线外的补充点**（用户口径 2026-10-14「10大就是选择与否，同 x 难度的不同 y，
         * 是难度曲线外面的补充点」）—— 见 `AltAxisPoint` 头注释。
         * 成本：每个 `altAxes` 档 = **1 次全队求值**（全库只有 1 条预设声明它 ⇒ 至多 +1 次/道）。
         */
        altPoints: computeAltAxisPoints({
          ctx: { config: configStore, calc },
          preset,
          ladder,
          applied,
          phaseHp: lane.phase.hp,
          userAbsorbCap,
          weights: options.difficultyWeights,
          baseAxis,
        }),
      })
    }
  }
  return rows
}

// ========== 曲线外的补充点（用户 2026-10-14 口径） ==========

/**
 * **曲线外的补充点**（`DifficultyCurveRow.altPoints`）—— 用户口径逐字：
 * > 「**10大就是选择与否，同 x 难度的不同 y，是难度曲线外面的补充点**。」
 *
 * ## 怎么保证「同 x」
 *
 * 在**曲线 ④（max）的旋钮现场**上换轴重算：
 * ④ 的落点 = 吸收率拉满（`userAbsorbCap`）+ 交互取最优（`slotLadder`），
 * 这正是 `climbDifficultyLadder` 算 ④ 时用的旋钮组合 ⇒ 复现它 = 复现「同一个 x」的前提。
 * 换轴后**只重算伤害与轴态**，**不重算 x** ——
 * 用户要的就是「难度不变、伤害变」（x 由交互次数 + 时间压力决定，换轴不该被算成难度变化）。
 * ⚠ 若换轴后引擎报出不同的时间压力（`overflowSeconds` 变了），x 严格说会动；
 * 本实现**如实把换轴后的实测 x 带出**（`AltAxisPoint.x`），让页面能看出「是否真的同 x」，
 * 而不是伪造一个「与 ④ 相同的 x」。
 *
 * ## 空数组与跳过条件
 *
 * 未声明/为空 `altAxes` 或缺少 ④（max）落点时返回空数组；某个轴预设 id 未命中则跳过该档，
 * 全部未命中时也为空。④ 缺失分支用于不静默编一个落点。
 */
function computeAltAxisPoints(args: {
  /**
   * ⚠ 这里必须是 `EvalConfig`（= `ConfigModel & { $state }`）：T182 的「按 ④ 胜出入口复现现场」
   * 走 `restoreStateDelta`，它差分读 `$state`，而静态类型 `ConfigModel` 不含它
   * （同一原因见本文件 `sceneOf` 处的闭包写法）。
   */
  ctx: { config: EvalConfig; calc: Calc }
  preset: TeamPreset
  ladder: LadderResult
  /** 该道已应用的加金步骤（与阶梯同一份现场，换轴时不能丢） */
  applied: ReturnType<typeof applyGoldSteps>
  phaseHp: number
  userAbsorbCap: number
  weights?: DifficultyWeights
  /** 进入本道时的轴现场（用于还原） */
  baseAxis: ReturnType<ConfigModel['getAxisState']>
}): AltAxisPoint[] {
  const { ctx, preset, ladder, applied, phaseHp, userAbsorbCap, weights, baseAxis } = args
  const alts = preset.altAxes
  if (!alts || alts.length === 0) return []
  const maxPoint = ladder.points.find(p => p.point === 'max')
  if (!maxPoint) return []
  const safeHp = Number.isFinite(phaseHp) && phaseHp > 0 ? phaseHp : 1

  const out: AltAxisPoint[] = []
  try {
    for (const alt of alts) {
      const axisPreset = stunAxisPresets.find(p => p.id === alt.stunAxisPresetId)
      if (!axisPreset) continue // 找不到预设 = 不静默换一条别的轴（与 buffMode 'manual' 同款纪律）
      // 复现 ④ 的现场：**按 ④ 实际胜出的入口**（T182，见 `LadderResult.maxEntry`）——
      // ④ 现在有两条入口臂（① / ③），摆错那条就不是「同一个 x」了。
      if (ladder.maxEntry === 'progress' && maxPoint.scene) {
        // 精确路径：直接用 ④ 那一档的现场差分（含 ③ 入口臂的全部写入，含轴修扫的字段）
        restoreStateDelta(ctx.config, maxPoint.scene.base, maxPoint.scene.delta)
      } else {
        // ① 入口（T141 口径，逐位同旧）；也是「没采到现场」时的退路
        clearDifficultyLevers(ctx)
        applyTeamToStore(ctx.config, preset)
        applyGoldAllocationToStore(ctx.config, applied)
        ctx.config.setMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, userAbsorbCap)
        applyInteractionKnob(ctx, 'zero')
        applyInteractionKnob(ctx, 'slotLadder')
      }
      // 换轴：以该预设自己的轴绑定为底，再套 altAxes 指定的轴预设
      applyAxisBinding(ctx.config, baseAxis, preset)
      ctx.config.applyStunAxisPreset(axisPreset)
      out.push({
        id: alt.id,
        name: alt.name,
        note: alt.note ?? '',
        x: measureOperationalDifficulty(ctx, preset, weights),
        dmg: ctx.calc.teamTotalDamage.value,
        ratio: (ctx.calc.teamTotalDamage.value / safeHp) * 100,
        axis: axisStateOf(ctx.calc),
        gainVsCurve: ctx.calc.teamTotalDamage.value - maxPoint.dmg,
      })
    }
  } finally {
    // 现场恢复：本函数只负责**探测**（与 `climbDifficultyLadder` 同款契约）
    ctx.config.setAxisState(baseAxis)
  }
  return out
}

// ========== 极限点（用户 2026-10-14 口径：「自动上调合轴率只为算一个特殊值」） ==========

/**
 * **极限点**（`DifficultyCurveRow.limitPoint`）—— 用户口径逐字：
 * > 「受时间约束，但这个作为**特殊设置的难度点**，**可以上调合轴率试试能存活吗**。
 * >   他和一般计算不同，**这本来就是一种非常极限的情况**，所以我们要**自动上调合轴率只为算一个特殊值**。」
 *
 * ## 它**不是**难度曲线上的点
 *
 * 曲线守「每队 1~4 点」（T140c 卡 §6.2）；极限点是**特殊值**（「这条队的极限在哪」），单列在此。
 * 与 10大轴补充点的区别见用户口径：10大轴 = **同 x 不同 y**；**5嗔火 = 不同 x 不同 y**
 * （「**是难度曲线的延伸**」）⇒ 它**会**移动 x，故落点时一并报出 x。
 *
 * ## ★ 搜索是**二维**的（实测推翻了卡 §4 的一维设想）
 *
 * 卡 §4 设想「自动上调合轴率试试能存活」。**实测证伪**（`.zc/perf/T166x1~x4.perf.ts`）：
 * 只上调合轴率**不够** —— 命中点 = **金身 0 / 双反 14 / 合轴率 0.60**（怒相 5、轴 partial、90.905M）；
 * 而 `金身>0` 时即便 r 拉到 0.85/1.0 仍 `infeasible`。
 * ⇒ 本函数搜两个维度：**（模块声明的交互杠杆，合轴率）**。
 *
 * ## ★ 成本纪律（**粗到细**，不是全笛卡尔积）
 *
 * 暴力 = `Π(档位数) × 吸收网格`。单杠杆 28 档 × 20 网格 = **580 次全队求值/道** ——
 * 而曲线本身才 ~45-65 次 ⇒ 不可接受（难点在于 `scanAbsorbGrid` 明写**不能二分**：网格非单调）。
 * 故两阶段：
 *   ① **粗扫**（杠杆步长 3、吸收 0.15 网格）取**首个**命中；
 *   ② **细扫**（在①命中点邻域 ±3 档、±0.15 内按原始精度回扫）取**最小可行**杠杆值。
 * 实测命中点（杠杆 14、r 0.60）落在①网格（12→15 覆盖 14；0.60 是 0.15 的倍数）⇒ ①即中，
 * ②只做局部确认。**最坏**成本 ≈ (28/3+1) × 7 + 局部 ≈ 81 次，与曲线同量级。
 *
 * ⚠ **只对有 `limitPoint` 声明的队付这个成本**（全库仅般岳 ⇒ 绝大多数道零开销）。
 */

/**
 * 极限点的合轴率**天花板 = 1.0**（不是用户的常规上限 `userAbsorbCap`）。
 *
 * 用户裁决（PROMPT-T166 §4 逐字）：
 * > 「可以**上调合轴率**试试能存活吗…**自动上调合轴率只为算一个特殊值**。」
 * > 「这个点**允许突破常规难度轴**，用**自动上调的合轴率**单独求解，作为『极限情况』展示。」
 *
 * ⇒ 卡 §4 明写「**允许突破常规难度轴**」⇒ 本求解器扫到 **1.0**，不受用户设置的 0.4 限制。
 * ⚠ 实测这就是全部差别：同样条件在 r≤0.4 下**无解**（`bestTarget` 只到 4），
 * 而放到 0.60 立刻命中 5 怒相（`.zc/perf/T166x3.perf.ts`）。
 */
const LIMIT_ABSORB_CEILING = 1

/** 粗扫步长（成本纪律；细扫在命中邻域回到原始精度） */
const LIMIT_COARSE_LEVER_STEP = 3
const LIMIT_COARSE_ABSORB_STEPS = 7   // (0, cap] 上等分 ⇒ 步长 ≈ cap/7 ≈ 0.057（cap 0.4 时）
const LIMIT_FINE_LEVER_RADIUS = 3
const LIMIT_FINE_ABSORB_RADIUS = 0.15
const LIMIT_FINE_ABSORB_STEPS = 6

/**
 * 求一队的**极限点**（同步）。调用方按队分批调度避免卡 UI。
 *
 * @param decl 该槽模块声明的 `limitPoint`（**由调用方注入**：本函数不直接遍历 registry，
 *   与 `computeAltAxisPoints` 同款解耦；调用方按「谁声明了就用谁的」查找）。
 * @param slot 该声明所属**槽位**（读结果时按 `slot` 身份 `.find`，⚠ 不按下标 —— `characters`
 *   按位置压缩，AGENTS §2）。
 */
/**
 * **找本队的极限点声明并求解**（编排层门面，判据 26：编排层不认字段名/角色 id）。
 *
 * 按槽位顺序找**第一个**声明了 `limitPoint` 的角色（与 `findInteractionTopUpSlot` 同款：
 * 「能力存在即声明」，谁实现就用谁的）。找不到 ⇒ 返回 `null`（**不**为不支持的队编一个极限点）。
 */
function computeLimitPointFor(args: {
  /** `EvalConfig` 的必要性见 `computeAltAxisPoints` 的注释 */
  ctx: { config: EvalConfig; calc: Calc }
  preset: TeamPreset
  applied: ReturnType<typeof applyGoldSteps>
  /** 本道的阶梯结果（T182：极限点要按 ④ 胜出的入口复现现场） */
  ladder: LadderResult
  phaseHp: number
  weights?: DifficultyWeights
  baseAxis: ReturnType<ConfigModel['getAxisState']>
}): LimitPointResult | null {
  const { ctx, preset, applied, ladder, weights, baseAxis } = args
  // ⚠ 按槽位顺序查（预设 team 数组 = 槽位序），取第一个声明者
  for (let slot = 0; slot < preset.team.length; slot++) {
    const agentId = preset.team[slot]
    if (!agentId) continue
    const decl = getAgentMechanic(agentId)?.limitPoint
    if (!decl) continue
    /**
     * 极限点的名字（如「5嗔火10大」）里点名的轴 = `preset.altAxes` 里名字**被它包含**的那条。
     *
     * ⚠ 匹配方向实测踩过：`decl.name`（`5嗔火10大`）**不包含** `altAxis.name`（`10大轴`）——
     * 逐字比对两边永远不成立（首次实现写成 `decl.name.includes(a.name)` ⇒ 静默退回默认轴，
     * 求出的 42.006M 是**另一条轴**，与用户口径「5嗔火10大」不是同一件事）。
     * 正确方向 = 拿 `altAxis.name` 的**核心词**（去掉「轴」后缀）去 `decl.name` 里找：
     * `decl.name.includes('10大')` ⇒ true。
     * 匹配不到 ⇒ null（跑预设默认绑定轴），**不静默换一条别的轴**（与 buffMode 'manual' 同款纪律）。
     */
    const targetAxisPresetId = preset.altAxes?.find(a => decl.name.includes(a.name.replace(/轴$/, '')))?.stunAxisPresetId ?? null
    return computeLimitPoint({ ctx, preset, applied, ladder, weights, baseAxis, decl, slot, targetAxisPresetId })
  }
  return null
}

function computeLimitPoint(args: {
  /** `EvalConfig` 的必要性见 `computeAltAxisPoints` 的注释 */
  ctx: { config: EvalConfig; calc: Calc }
  preset: TeamPreset
  applied: ReturnType<typeof applyGoldSteps>
  /** 本道的阶梯结果（T182：按 ④ 胜出的入口复现现场） */
  ladder: LadderResult
  weights?: DifficultyWeights
  baseAxis: ReturnType<ConfigModel['getAxisState']>
  decl: NonNullable<AgentMechanicModule['limitPoint']>
  slot: number
  /** 极限点要跑的轴预设 id（`preset.altAxes` 里与 `decl` 同名的那条；缺省用预设默认绑定轴） */
  targetAxisPresetId: string | null
}): LimitPointResult {
  const { ctx, preset, applied, ladder, weights, baseAxis, decl, slot, targetAxisPresetId } = args
  const out: LimitPointResult = {
    name: decl.name, targetValue: decl.target.value,
    found: false, x: null, dmg: null, axis: null, absorb: null,
    levers: {}, bestTarget: 0,
  }
  const levers = decl.levers ?? []
  const zeroed = decl.zeroed ?? []
  /** 读该槽当前的目标值（模块声明的读法；结果里没有该量 ⇒ null） */
  const readTarget = (): number | null => {
    const rr = ctx.calc.resourceResult.value
    if (!rr) return null
    const ch = rr.characters.find(c => c.slot === slot) // ⚠ 按 slot 身份查，不按下标
    return ch ? decl.target.read(ch) : null
  }
  /**
   * 把现场摆成「④ 的旋钮组合」（与 `computeAltAxisPoints` 同一套），供每档重来。
   *
   * ⚠ **轴必须取用户点名的那个**：极限点的名字（般岳「5嗔火**10大**」）里的「10大」
   * 指的是 `preset.altAxes` 声明的那条轴，**不是**预设的默认绑定轴。
   * 实测（`.zc/perf/T166limit.perf.ts`）：跑默认轴时求解器也「找到」了一个 5 怒相点，
   * 但那是 42.006M 的**另一条轴**，与用户口径「5嗔火10大」不是同一件事
   * （对照：10大轴上同条件 90.905M）。⇒ 用 `targetAxisPresetId` 显式指定。
   */
  const resetScene = () => {
    /**
     * 复现 ④ 的现场（T182）：**按 ④ 实际胜出的入口**——④ 现在有两条入口臂（① / ③），
     * 摆错那条就不是「同一个旋钮组合」了。④ 未落点 / 没采到现场 ⇒ 退回 ① 入口的旧配方（逐位同旧）。
     */
    const maxScene = ladder.points.find(p => p.point === 'max')?.scene
    if (ladder.maxEntry === 'progress' && maxScene) {
      restoreStateDelta(ctx.config, maxScene.base, maxScene.delta)
    } else {
      clearDifficultyLevers(ctx)
      applyTeamToStore(ctx.config, preset)
      applyGoldAllocationToStore(ctx.config, applied)
      applyInteractionKnob(ctx, 'zero')
      applyInteractionKnob(ctx, 'slotLadder')
    }
    applyAxisBinding(ctx.config, baseAxis, preset)
    if (targetAxisPresetId) {
      const ap = stunAxisPresets.find(p => p.id === targetAxisPresetId)
      if (ap) ctx.config.applyStunAxisPreset(ap)
    }
  }
  /** 摆一档：清 `zeroed`、设各杠杆值、设吸收率 */
  const setCombo = (vals: number[], r: number) => {
    for (const f of zeroed) ctx.config.setActionCount(slot, f, 0)
    const appliedLevers: Record<string, number> = {}
    levers.forEach((l, i) => {
      ctx.config.setActionCount(slot, l.field, vals[i]!)
      appliedLevers[l.field] = vals[i]!
    })
    ctx.config.setMechanicSetting(COMBO_ALIGN_ABSORB_RATIO_SETTING, r)
    return appliedLevers
  }
  /** 判一档是否命中（目标达成 **且** 轴成立），顺带更新 bestTarget */
  const hitAt = (): boolean => {
    const t = readTarget()
    if (t !== null && t > out.bestTarget) out.bestTarget = t
    if (t === null || t < decl.target.value) return false
    return axisStands(axisStateOf(ctx.calc))
  }
  /** 落点：把当前现场写成结果 */
  const land = (r: number, appliedLevers: Record<string, number>) => {
    out.found = true
    out.x = measureOperationalDifficulty(ctx, preset, weights)
    out.dmg = ctx.calc.teamTotalDamage.value
    out.axis = axisStateOf(ctx.calc)
    out.absorb = r
    out.levers = appliedLevers
  }
  try {
    if (levers.length === 0) return out
    /** 第一根杠杆（本仓唯一形态；多杠杆时应改成笛卡尔积 —— 见函数头注释的成本纪律） */
    const maxV = levers[0]!.max
    /**
     * ⚠ **成本纪律的关键**：`resetScene()` 会跑一次 `slotLadder`（~96 次全队求值），
     * 而 `setCombo` 只是在那之上覆写几个字段 + 吸收率。
     * ⇒ **每个杠杆档只 reset 一次**，吸收率在该档内扫（原实现每探一格都 reset ⇒ 实测 38.5s）。
     */
    const scanAbsorbInScene = (v: number, from: number, to: number, steps: number): boolean => {
      for (let i = 0; i <= steps; i++) {
        const r = Math.round((from + (to - from) * i / steps) * 1e4) / 1e4
        const appliedLevers = setCombo([v], r)
        if (!hitAt()) continue
        land(r, appliedLevers)
        return true
      }
      return false
    }
    /**
     * ① **粗扫**：杠杆步长 `LIMIT_COARSE_LEVER_STEP`、吸收 `LIMIT_COARSE_ABSORB_STEPS` 等分。
     * 两个循环都**从小到大** ⇒ 首个命中即**最小粗档**（用户要的是「能存活吗」= 存在性；
     * 取最小而非最大，是因为「用更少交互达成同一目标」严格更优）。
     */
    let bestV = -1
    let bestR = -1
    coarse: for (let v = 0; v <= maxV; v += LIMIT_COARSE_LEVER_STEP) {
      resetScene() // ← 每个杠杆档只做一次（见上）
      for (let i = 1; i <= LIMIT_COARSE_ABSORB_STEPS; i++) {
        const r = Math.round((LIMIT_ABSORB_CEILING * i / LIMIT_COARSE_ABSORB_STEPS) * 1e4) / 1e4
        const appliedLevers = setCombo([v], r)
        if (!hitAt()) continue
        bestV = v; bestR = r
        land(r, appliedLevers)
        break coarse
      }
    }
    /**
     * ② **细扫**（仅在①命中后）：在粗档**下方**半径内找**更省**的杠杆值，再在同一杠杆档上
     * 收窄吸收率。两步都只做**收窄** ⇒ 不改变「是否 found」的结论（细扫没找到更优解时，
     * ①的落点**保持有效**，不会回退成「未找到」）。
     */
    if (bestV >= 0) {
      const fineLo = Math.max(0, bestV - LIMIT_FINE_LEVER_RADIUS)
      for (let v = fineLo; v < bestV; v++) {
        resetScene()
        const lo = Math.max(0, bestR - LIMIT_FINE_ABSORB_RADIUS)
        if (scanAbsorbInScene(v, lo, bestR, LIMIT_FINE_ABSORB_STEPS)) { bestV = v; break }
      }
      // 同一杠杆档上收窄吸收率（现场需重摆：上面可能已经跑过别的 v）
      resetScene()
      const lo2 = Math.max(0, bestR - LIMIT_FINE_ABSORB_RADIUS)
      for (let i = 0; i <= LIMIT_FINE_ABSORB_STEPS; i++) {
        const r = Math.round((lo2 + (bestR - lo2) * i / LIMIT_FINE_ABSORB_STEPS) * 1e4) / 1e4
        if (r >= bestR) continue
        const appliedLevers = setCombo([bestV], r)
        if (!hitAt()) continue
        bestR = r
        land(r, appliedLevers)
        break
      }
    }
  } finally {
    // 现场恢复：本函数只负责**探测**（与 `climbDifficultyLadder` / `computeAltAxisPoints` 同款契约）
    ctx.config.setAxisState(baseAxis)
  }
  return out
}

/**
 * 在**当前现场**关轴重算一次，返回「非轴模式的难度-伤害」（用户 2026-10-16 口径）。
 *
 * ## 怎么关（三条都要，缺一不算真非轴）
 *
 * 1. 清手动轴（`stunAxes` / `stunAxisPlans`）+ 关总开关（`useStunAxis = false`）；
 * 2. **关自动轴**（`autoYidhariAxis = false`）——否则引擎会按槽位重新命中预设轴；
 * 3. 不碰别的东西：交互 / 权重 / 配装 / 合轴吸收率全部沿用该点现场
 *    （用户要的是「同配置下换打法」，不是「另一套配置」）。
 *
 * ## 为什么用 `calc.teamTotalDamage.value` 就够
 *
 * 引擎的轴态是 `resolvedAxes.length` 派生的（`axisActive`）⇒ 清完轴状态后重读即得非轴结果，
 * **不需要**另跑一条管线（且手搓管线会与生产路径分叉，见 `analysisScenario` 的纪律）。
 *
 * ⚠ 本函数**只读现场**（调用方负责把现场摆成该点）；轴状态由调用方在调用后恢复
 * （`climbDifficultyLadder` 的 `restore` 契约）。
 */
export function measureNoAxisAt(
  ctx: { config: ConfigModel; calc: Calc },
  preset: Pick<TeamPreset, 'interactions' | 'team'>,
  weights?: DifficultyWeights,
): { dmg: number; cost: number } {
  const savedAxis = ctx.config.getAxisState()
  try {
    ctx.config.setAxisState({ stunAxes: [], stunAxisPlans: [], useStunAxis: false })
    ctx.config.autoYidhariAxis = false
    const dmg = ctx.calc.teamTotalDamage.value
    return { dmg, cost: measureOperationalDifficulty(ctx, preset, weights) }
  } finally {
    ctx.config.setAxisState(savedAxis)
    ctx.config.autoYidhariAxis = true
  }
}

// ========== 操作难度：自动算的 x 轴（用户 2026-09-10 口径） ==========
/**
 * **自动算的操作难度**（x 轴自变量）＝ 既有单一事实源 `teamCompare#computeDifficulty`：
 *   Σ(交互次数 × 权重) + **时间压力秒 × 权重**
 * 其中「交互次数」取**当前档的实打次数**；「时间压力」= 引擎 `overflowSeconds`（合轴抵扣后仍装不下、
 * 被时间线截断掉的秒数）+ `frontlineOccupationBreakdown().saved`（合轴把队友前台压出去、解放成可用前台的秒数）。
 * **这两个是同一笔秒数**（用户 2026-09-11 口径：「允许溢出一部分的原因是队友可以合轴，而合轴的效果是
 * 总动作时间可以溢出一部分」）⇒ `computeDifficulty` 相加后只乘一个权重，不再各挂一个。
 * 权重是主观量、可改（页面「难度权重」弹层，localStorage），优先级见该函数注释。
 *
 * ⚠️ 与散点页**同一个函数、同一个单位** ⇒ 两张图的 x 轴可对齐比较（这正是难度曲线要解决的对比问题）。
 */
export function measureOperationalDifficultyDetail(
  ctx: { config: ConfigModel; calc: Calc },
  preset?: Pick<TeamPreset, 'interactions' | 'team'>,
  weights?: DifficultyWeights,
): { difficulty: number; detail: string } {
  const rr = ctx.calc.resourceResult.value
  const overflow = rr?.overflowSeconds ?? 0
  // 合轴抵扣出去的秒数：与硬溢出同属「必做前台超出 180s」这一笔，故交给 computeDifficulty 合成一项
  const saved = rr ? frontlineOccupationBreakdown(rr).saved : 0
  const team = preset?.team ?? ctx.config.team.map(c => c.agentId)
  return computeDifficulty(
    liveInteractions(ctx.config, preset, rr), team, overflow, weights, saved,
    stunWindowRatioOf(ctx.calc, ctx.config.enemy),
  )
}

/**
 * 只要数值（既有调用点不变）。
 *
 * 与 `measureOperationalDifficultyDetail` **同一实现**（不复制算式）——用户 2026-11-03 问
 * 「他的默认操作模式算什么难度」时暴露的缺口：曲线点的 `cost` 只有**总数**，**构成**
 * （哪几项交互 × 多少次 × 什么权重 + 时间压力秒）此前无处可读 ⇒ 悬停 tooltip 现显示它
 * （`detail` 的单一来源 = `teamCompare#computeDifficulty`，与散点页同一把尺）。
 */
export function measureOperationalDifficulty(
  ctx: { config: ConfigModel; calc: Calc },
  preset?: Pick<TeamPreset, 'interactions' | 'team'>,
  weights?: DifficultyWeights,
): number {
  return measureOperationalDifficultyDetail(ctx, preset, weights).difficulty
}


// ========== 伤害归因：这一档 +N 伤害是谁贡献的（同一份快照里采） ==========

/**
 * 伤害按来源分组：**键 = 直伤行的招式名 / 异常行（非直伤）的 `type`**，
 * 值 = 该来源的伤害合计。Σ 值 == 该档总伤害（`teamTotalDamage` 就是 `damagePoolRows` 求和，
 * 所以归因是**精确**的、不是启发式）——判据测试按这条不变量钉住。
 *
 * 口径说明：同名招式跨槽位合并（同一招在两槽各打一次 = 一个来源），异常行按类型分
 * （乱流/紊乱/异放/灼烧/…），不再按角色拆——难度曲线关心的是「这一档买了什么伤害」。
 */
export function captureDmgBySource(calc: Calc): Record<string, number> {
  const rows = calc.damagePoolRows.value
  const out: Record<string, number> = {}
  for (const r of rows) {
    const key = r.type === '直伤' ? (r.name || r.source || '直伤') : r.type
    out[key] = (out[key] ?? 0) + (r.totalDamage || 0)
  }
  return out
}


/**
 * **本档的加权失衡易伤**（Σ行伤害×行覆盖率 / Σ行伤害）。
 *
 * 用户口径 2026-10-18：「这个**残疾轴的综合易伤超过非轴的默认均匀易伤**后，就可以认为残疾轴
 * 也是有轴易伤上的贡献，可以不隐藏。」⇒ 判据 `difficultyAxis#partialAxisContributes` 的左边。
 *
 * 与 `captureDmgBySource` 同源（同一份 `damagePoolRows`），只是按行覆盖率加权——
 * `stunCoverage` 是引擎最终的每行读数（轴内=1 / 轴外=0 / 未进轴槽位=全局覆盖率），**不重算**。
 */
/** **连续失衡进度**（只读池的四个字段，零求值影响）：本档离下一次完整失衡还差多少。 */
/**
 * @fact engine:难度曲线/连续失衡标注 口径: 每个曲线点带 `stunProgress`（= `core/continuousStun.ts#continuousStunProgress` 的读数：已完整 N 次 / 距下一次进度 / 缺口失衡值），UI 据此标注「再加点配置或交互就能达到完整失衡，进入下一阶段」。**它是标注不是折算**：没攒满的那一窗在引擎里不给易伤（用户 2026-10-21 §33 裁决「没攒满 = 没开启」，且 `cont(K)≈K` 使该区间在自由收敛下恒空），所以本条**零求值影响** | 据 用户@2026-10-23（「连不起来的那一段需要标注，让用户知道这个地方再加点配置或者交互可以达到完整失衡，到达下一阶段」+「打了 n 次总失衡 + n−1 次被吃掉的量，再加 1 次的量就能连续变到完整 n 次失衡」） | 验 difficultyCurve.test.ts::连续失衡进度标注 + continuousStun.test.ts::「离下一次完整失衡还差多少」标注 | 锚 src/composables/difficultyCurve.ts#stunProgressOf | 信 确认
 * ⟳复核: 若引擎改为允许「窗内也攒条」或把 `kStar` 换成小数计划，重核「标注而非折算」这条前提是否仍成立 | 到期 2027-04-30
 */
export function stunProgressOf(calc: Calc): ContinuousStunProgress {
  const pool = calc.stunPoolResult.value
  return continuousStunProgress({
    builtWindows: pool ? continuousStunCount(pool) : 0,
    bossStunValue: pool?.bossStunValue ?? 0,
    stunRefundRatio: pool?.stunRefundRatio ?? 0,
    /**
     * 用户口径的计量单位 = 「一个失衡窗里被吃掉的失衡值」
     * （`inAxisStunTotal / stunCount`；失衡窗口内吃易伤但不攒条 ⇒ 那段时间本该攒的条被吃掉）。
     * 给不出（无窗 / 读数为 0）⇒ 函数自己回 `null`，UI 退回显示裸失衡值。
     */
    eatenPerWindow: pool && pool.stunCount > 0 ? pool.inAxisStunTotal / pool.stunCount : 0,
  })
}

export function captureWeightedStunCoverage(calc: Calc): number {
  let num = 0
  let den = 0
  for (const row of calc.damagePoolRows.value) {
    const dmg = row.totalDamage || 0
    if (dmg <= 0) continue
    den += dmg
    num += dmg * (row.stunCoverage ?? 0)
  }
  return den > 0 ? num / den : 0
}

/** 一档快照（构成 = 关键次数 + 伤害来源 + 截断/交互量 + 加权易伤），交给 `climbDifficultyLadder#opts.capture` */
function captureLadderSnapshot(config: ConfigModel, calc: Calc): LadderSnapshot {
  // ⚠️ 全部字段读**同一份** `resourceResult.value`（同一次求值的结果）——分两次读会与档位错配
  const rr = calc.resourceResult.value
  return {
    counts: captureKeyCounts(calc),
    dmgBySource: captureDmgBySource(calc),
    weightedStunCoverage: captureWeightedStunCoverage(calc),
    overflow: rr?.overflowSeconds ?? 0,
    // 交互量两读口：`preset` 传 undefined ⇒ 只用**当前配置**（与 x 轴同源；预设声明只补引擎没有的类型，
    // 而 `liveInteractions` 内部已按 `preset.interactions` 补过，见该函数）。rr 缺省 = 不缩 = 手填量。
    // filled = 缩前量（不吃降配/截断），但仍吃引擎物理 clamp —— 见 sumInteractions 注释
    interactionsFilled: sumInteractions(config, rr, { shrink: false }),
    interactionsPlayed: sumInteractions(config, rr),
    /**
     * **连续失衡进度**（2026-10-23，用户口径）：本档离下一次完整失衡还差多少失衡值。
     * 只读一个纯函数（`core/continuousStun.ts#continuousStunProgress`），零求值影响——
     * 它是标注「再加点就能到完整下一档」的唯一数据源。
     */
    stunProgress: stunProgressOf(calc),
  }
}

/**
 * 交互总量（Σ 各类型次数）。
 *
 * 两个读口必须分清（2026-10-23 修，用户实报「斜率太低」连带发现的截断提醒误报）：
 * - `played` = 交给引擎的 `rr` ⇒ 降配缩 + 截断存活率缩 + 引擎 clamp（= 真打出来的）；
 * - `filled`（本函数） = **不缩**，但**引擎物理 clamp 照吃**（`shrink: false`）。
 *   为什么不能连 clamp 都不吃：般岳嘲讽取消 store 写 99 = 「拉到后摇归零」，实际只有个位数；
 *   若 filled 取 99，截断提醒会报「被砍 92 次」——那是**把物理上限说成时间截断**。
 */
function sumInteractions(
  config: ConfigModel,
  rr: TeamResourceResult | null | undefined,
  opts?: { shrink?: boolean },
): number {
  let s = 0
  for (const it of liveInteractions(config, undefined, rr, opts)) s += it.count || 0
  return s
}

// ========== 关键次数：采集 + 差分（用户 2026-09-10 口径：难度上升到关键变化要标注） ==========

/**
 * 队伍级「关键次数」7 项（单一来源 = 引擎结果字段，不在这里复制口径）。
 * 玩家看得懂的跃迁就是这些：多放一次大招 / 多打一次强特 / 多一次失衡连携 /
 * 异常角色多一次紊乱、多一次乱流。
 */
const TEAM_KEY_COUNTS: { label: string; pick: (i: KeyCountInput) => number }[] = [
  { label: '大招', pick: i => sumBy(i.characters, c => c.ultimateCount) },
  { label: '强特', pick: i => sumBy(i.characters, c => c.exSpecialCount) },
  { label: '连携', pick: i => sumBy(i.characters, c => c.chainCountTotal) },
  { label: '失衡', pick: i => i.stun?.stunCount ?? 0 },
  { label: '异常触发', pick: i => i.anomaly?.totalTriggerCount ?? 0 },
  { label: '紊乱', pick: i => i.anomaly?.disorderCount ?? 0 },
  { label: '乱流', pick: i => sumBy(i.anomaly?.perSlotTurbulenceTriggers ?? [], n => n) },
]

interface KeyCountInput {
  characters: CharacterResourceResult[]
  stun: StunPoolResult | null
  anomaly: AnomalyPoolResult | null
}

function sumBy<T>(arr: T[], pick: (t: T) => number): number {
  let s = 0
  for (const t of arr) s += pick(t) || 0
  return s
}

/** 角色专属「N 次」行：`毁伤触发 3 次` 这类由模块自报的展示行（唯一来源 = 模块 resourceSections） */
const AGENT_COUNT_ROW = /^(-?\d+(?:\.\d+)?)\s*次$/

/**
 * 采一档「关键次数」快照。键 = **可读标签**（`大招` / `克拉蕾·毁伤触发`），值 = 次数。
 *
 * 角色专属项**不在这里硬编码角色**：模块自己的 `resourceSections` 展示行里，
 * 凡是 `value` 形如 `<数> 次` 的行就是模块自报的次数口径（毁伤触发/剑意/嗔火…），
 * 直接拿来当关键次数——新增角色只要模块有这行就自动被标注。
 */
export function captureKeyCounts(calc: Calc): Record<string, number> {
  const input: KeyCountInput = {
    characters: calc.resourceResult.value?.characters ?? [],
    stun: calc.stunPoolResult.value ?? null,
    anomaly: calc.anomalyPoolResult.value ?? null,
  }
  const out: Record<string, number> = {}
  // 「合轴节省」放最前：用户口径「队友合轴率本来就是把队友招式的时间节约出来给主c…只需管合轴了多少时间出来」。
  // 单位是**秒**（不是次数）——标签自带限定词，读起来不歧义。
  out['合轴节省'] = calc.resourceResult.value ? frontlineOccupationBreakdown(calc.resourceResult.value).saved : 0
  for (const def of TEAM_KEY_COUNTS) out[def.label] = def.pick(input)
  const names = calc.agentNames.value
  for (const c of input.characters) {
    const sections = getAgentMechanic(c.agentId)?.resourceSections?.({ result: c, anomalyPoolResult: input.anomaly }) ?? []
    // 展示名优先取 catalog 中文名（引擎结果里的 agentName 是 id，见 core/resource.ts「名称由上层填充」）
    const who = names[c.agentId] || c.agentName || c.agentId
    for (const s of sections) {
      for (const row of s.rows) {
        const m = AGENT_COUNT_ROW.exec(row.value.trim())
        if (m) out[`${who}·${row.label}`] = Number(m[1])
      }
    }
  }
  return out
}
