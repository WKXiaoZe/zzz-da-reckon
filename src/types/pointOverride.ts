/**
 * **点覆盖 + 局部重算的数据面**（用户 2026-11-29 需求）。
 *
 * > 「可以对已经计算的内容进行局部修改，然后局部重算画出新的图」「修改包括所有东西」
 * > 「有些对比固定了金数，你这里修改之后就需要正确标注，不能说改了以后别人图表显示 6 金对比，
 * >   结果其中有个悄悄弄成 36 金，就不公平了」
 *
 * ## 一句话
 *
 * 一个**计算点**（散点的一点 / 难度曲线的一档 / 选第三人的一行 / 自由对比的一格 / 记录板的一个点）
 * 的现场本来就是「运行基线 + 差分」（`types/configDelta.ts#PointScene`，重放可逐位复现）。
 * 本类型声明的是**在那一份现场之上再叠一层用户覆盖**：
 *
 * ```
 * 重放现场 = 基线 + 运行差分 + 用户覆盖      ← 覆盖写在最上面，可随时删掉回到原值
 * ```
 *
 * 之所以要「覆盖层」而不是直接改差分：差分是**分析器自己算出来的**（换金档/换命座/换交互），
 * 用户覆盖是**人给的解释**。两者混在一起就再也分不清「这个点是引擎算出来的」还是「我手改的」，
 * 而用户要的恰恰是「**标注该图做了哪些修改**」。
 *
 * ## 三条硬口径
 *
 * 1. **覆盖 = 显式、可枚举、可删**：每一条都记 `source`（用户手动 / 某队导出 / …）与
 *    `label`（人话），展示层原样列出，**不静默生效**。
 * 2. **覆盖只写「该点自己的重放现场」**：`pointRecompute` 在 `withAnalysisScenario` 的独立场景里写，
 *    绝不碰 UI store（`configDelta` / `curvePointPool` 的既有隔离口径）。
 * 3. **金数等「被钉住的东西」一律重算后比对**，翻转就标红 + 写原因（`PointConstraintCheck`）。
 *    禁止让「声明 6 金、实际 36 金」这种假对比混过去。
 */

/** 覆盖的作用面（展示分组 + 白名单校验用） */
export type PointOverrideScope =
  | 'team'          // 角色 / 命座 / 精炼 / 音擎 / 驱动盘 / 交互次数
  | 'enemy'         // 敌人血量 / 失衡 / 防御 / 战斗时间 …
  | 'buffs'         // 全局 Buff 行
  | 'mechanics'     // 机制滑块（合轴吸收率、各角色覆盖率近似…）
  | 'teammateBuff'  // 队友 Buff 开关 / 覆盖率
  | 'coverage'      // 音擎 / 驱动盘效果覆盖率
  | 'anomaly'       // 异常利用率 / 结算占比
  | 'axis'          // 失衡轴 / 轴模式开关
  | 'misc'

/**
 * 一条覆盖：`path` 是相对 `config.$state` 的**点路径**（如 `team.0.cinemaLevel`、`enemy.hp`）。
 *
 * `path` 一律由 `composables/pointOverride` 的白名单旋钮产出——**不接受任意字符串**
 * （任意路径 = 可以把任何 state 改成任何东西，等于给 UI 开后门；也等于用户看不到自己改了什么）。
 */
export interface PointOverride {
  /** 稳定 id（React key / 删除定位用；同一点内唯一） */
  id: string
  /** 相对 `config.$state` 的点路径 */
  path: string
  /** 覆盖后的值（JSON 可表达；必须是**完整值**而不是增量） */
  value: unknown
  /** 分组（展示用；由白名单旋钮决定，不由调用方随便填） */
  scope: PointOverrideScope
  /** 人话标签（如「槽位 1 · 影画」或「机制：合轴吸收率」） */
  label: string
  /** 这个值从哪来：`user` = 用户手填；`seed` = 从某份记录/预设导入的初始值 */
  source: 'user' | 'seed'
  /** 单位后缀（`%` / `s` / `次` …），展示用；无单位省略 */
  unit?: string
}

/**
 * 约束核对的一条：某个「被钉住的东西」在覆盖后是否还成立。
 *
 * 典型 = 金数（用户原话：图表写着「6金对比」，结果其中一队被悄悄改成 36 金）。
 * 同类还有：交互预算（`interactionsLocked`）、锁定失衡次数、声明的战斗时长。
 */
export interface PointConstraintCheck {
  /** 检查项 id（`gold` / `interactions` / `stunLock` / `battleTime` …） */
  id: string
  /** 展示名（如「限定金」） */
  label: string
  /** 覆盖前 / 覆盖后的读数（`null` = 该口径不适用或读不到，如实空着，不编 0） */
  before: number | string | null
  after: number | string | null
  /** 是否翻转（`true` ⇒ UI 必须标红并写 `detail`） */
  changed: boolean
  /** 为什么翻转 / 为什么这一项不适用（人话，写进图注） */
  detail?: string
}

/** 一次局部重算的结果（`composables/pointRecompute` 产出） */
export interface PointRecomputeResult {
  /** 覆盖后的读数 */
  damage: number
  /** 覆盖前的读数（同一口径，来自该点原读数或重放基线） */
  baseDamage: number
  /** 相对基线的伤害差（绝对值；正 = 改完更高） */
  deltaDamage: number
  /** 相对基线的伤害变化率（0.0123 = +1.23%）；基线为 0 时 `null`（不编 Infinity） */
  deltaPct: number | null
  /** 覆盖后重算的约束核对（金数等；顺序稳定，展示直接按序渲染） */
  checks: PointConstraintCheck[]
  /** 覆盖条数（0 = 没有改动，调用方不该展示「已修改」标） */
  overrideCount: number
  /** 该次重算的耗时（ms；`null` = 未测，不编 0） */
  ms: number | null
}

/**
 * **图注的一行**（用户 2026-11-29：「需要标注该图做了哪些修改」）。
 *
 * 单一形状：`stores/pointOverride#legendOf` 产出它、`components/PointModificationLegend`
 * 与 `composables/usePointOverride` 引用它——**不许各自再写一遍**（判据 29：字面量副本）。
 */
export interface PointModLegendRow {
  /** 点 id（跨页唯一） */
  id: string
  /** 点在图上的名字（如「艾莲 C0 R1 · 3金」） */
  label: string
  /** 改动摘要（`summarizeOverrides` 的产物；逐条 = `describeOverride`） */
  text: string
  /**
   * **前提被改掉的项**的展示名（金数 / 交互总数 / 锁失衡 / 战斗时间…）。
   * 非空 ⇒ 这一点已不是同等条件，图上必须标「非同等条件」；空 ⇒ 与其它点可比。
   */
  checks: string[]
  /** 相对原读数的变化率（0.0123 = +1.23%）；没重算过 = `null`（不编 0） */
  deltaPct: number | null
}
