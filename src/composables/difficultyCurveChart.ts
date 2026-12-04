/**
 * 难度曲线的纯图表模型：把引擎求值行转换为可画的点、刻度与标注布局。
 *
 * 本模块不读 store、不触发求值，也不定义第二套阶梯或快照模型；输入仍是
 * computeDifficultyCurves 产出的 DifficultyCurveRow / LadderResult。
 * 计算搜索与引擎快照留在 difficultyCurve.ts，图表语义在本模块只有一份实现。
 */
import { axisKindLabel, type AxisState } from '@/composables/difficultyAxis'
import {
  summarizeLadder,
  type AxisTruncatedPoint, type KnobPointName, type LadderPoint, type LadderPointScene, type LadderResult,
} from '@/composables/difficultyLadder'
import type { ContinuousStunProgress } from '@/core/continuousStun'
import { TIME_BUDGET_TOLERANCE_SECONDS } from '@/core/resource'

/** 一条道（预设 × 期）的阶梯结果（展示层行） */
/**
 * **道键**（唯一事实源）：自身实力模式 = `presetId`（一队一道）；环境模式 = `${presetId}::${periodKey}`
 * （一队 × 每期一道）。页面构造道、`CurveSeries.laneKey`、图表认 series 三处**必须同一口径**——
 * 各写一份就会漂移（实机踩到：图表按 `presetId` 找 series，环境模式下同一队的多条道**全落回第一条**，
 * 图上只剩一条线，其余道画出重复的同一形状）。
 */
export function laneKeyOf(presetId: string, periodKey: string | null): string {
  return periodKey === null ? presetId : `${presetId}::${periodKey}`
}

/**
 * 道 → 它的 series。先按 `laneKey` 精确匹配（环境模式必须走这条），再退回 `presetId`
 * （版本轴口径：一个预设只有一条 series，`laneKey` 就是 `presetId`）。
 *
 * ⚠ 返回 `undefined` 而不是「随便给一条」：认不到就是认不到，让调用方跳过（画错线比不画更糟）。
 */
export function seriesForLane<T extends { laneKey: string; presetId: string }>(
  series: readonly T[],
  lane: { presetId: string; laneKey?: string },
): T | undefined {
  const key = lane.laneKey ?? lane.presetId
  return series.find(x => x.laneKey === key) ?? series.find(x => x.laneKey === lane.presetId)
}

export interface DifficultyCurveRow {
  presetId: string
  name: string
  ladder: LadderResult
  /**
   * 该道**求值起点的整份 config 现场**（值快照；本次运行的基线，所有道共用一份）。
   *
   * 与 `LadderPoint.scene.delta` 配对使用：`restoreStateDelta(config, base, delta)` ⇒ 现场回到落点那刻
   * （判据 `configDelta.test.ts` ③ 往返逐字节相同）。展示层据此**按需重算**该档的完整资源池，
   * 而不是随点携带 41.5KB 的整份引擎结果（实测：整份结果 41.5KB/点 vs 差分 2.1KB/点）。
   *
   * 缺省不采（`opts.sceneOf` 未给）⇒ 该字段缺席，页面显示「该档未采现场」而不是编一个。
   */
  sceneBase?: Record<string, unknown>
  /**
   * 该道的期键（环境模式 = 调用方给的道 key；**自身实力模式 = null**，行数 = 预设数）。
   * 调用方靠它把行认回自己的道（一个预设可以有多行 —— 环境模式下每期一行）。
   */
  periodKey: string | null
  /** 该道的期 id（`periodKey === null` 时为 null） */
  periodId: string | null
  /** 该道的展示标签（自身实力模式 = 预设名；环境模式 = 该期 label） */
  label: string
  /**
   * 该道的 Boss 血量（环境模式 = **该期**的血量；自身实力模式 = `options.phase.hp`）。
   * 行的 ratio = `dmg / hp` ⇒ 血量必须**逐行**带出，否则「逐期血量不同」在图上会被最后一行
   * 的血量统一掉（用户 2026-10-13 要的正是「不同期数的血量膨胀」）。
   */
  hp: number
  /**
   * **曲线外的补充点**（用户口径 2026-10-14，逐字）：
   * > 「**10大就是选择与否，同 x 难度的不同 y，是难度曲线外面的补充点**。」
   *
   * 即：在**同一个难度 x** 上，「换不换这条轴」给出**不同的 y**。它**不进** `ladder.points`
   * ——曲线仍守「每队 1~4 点」的判据（T140c 卡 §6.2），补充点单列在曲线**外面**。
   *
   * ⚠ **与「难度曲线的延伸」的区别**（用户同一次口径的另一半）：
   * > 「**5嗔火涉及交互填充，是不同 x 的不同 y，是难度曲线的延伸**。」
   * ⇒ 5嗔火（极限点）是**不同 x 不同 y**（曲线延伸，将来进 `points`）；
   *   10大轴是**同 x 不同 y**（曲线外补充点，在本字段）。两者形态不同，**不许混用同一个容器**。
   *
   * 本求值器返回空数组的条件 = 未声明/为空 `altAxes`、缺少 ④（max）落点，或声明的轴预设 id 全部未命中；
   * 每个命中的 `altAxes` 档由 `computeAltAxisPoints` 产出 1 点（全库仅 `banyue-liuyin-lucia` 一条）。
   */
  altPoints: AltAxisPoint[]
  /**
   * **极限点**（用户口径 2026-10-14「自动上调合轴率只为算一个特殊值」）—— 见 `LimitPointResult`。
   * `null` = 本队没有角色声明 `limitPoint`（**绝大多数队**；全库现仅般岳 1471）。
   */
  limitPoint: LimitPointResult | null
}

/**
 * **曲线外的补充点**（`DifficultyCurveRow.altPoints` 的元素）—— 用户口径见该字段头注释。
 *
 * 「同 x」的取法：按 `ladder.maxEntry` 复现 **④（max，纯收益拉满 + 交互取最优）实际胜出入口**的旋钮现场，再换轴重算。
 * 为什么取 ④ 而不是 ①：④ 是曲线的天花板，也是「这支队真正打起来」的那一档；
 * 在 ①（全 0 交互）上比换轴，比的是一个玩家不会用的配置。
 */
export interface AltAxisPoint {
  /** `TeamAltAxis.id`（如 `fury5-ult10`） */
  id: string
  /** `TeamAltAxis.name`（如 `10大轴`） */
  name: string
  /** `TeamAltAxis.note`（达成条件说明，页面直接显示） */
  note: string
  /** 该补充点的操作难度（换轴后实测；以 ④ 为对照，时间压力变化时 x 可能不同） */
  x: number
  /** 该补充点的伤害（**不同 y**） */
  dmg: number
  /** 伤害 / Boss 血量 × 100% */
  ratio: number
  /** 轴态（唯一事实源 `difficultyAxis.ts#axisStateOf`，与曲线点同一把尺） */
  axis: AxisState
  /**
   * 与 ④（max）曲线点的伤害差（**换轴值不值**的直接读数）。
   * 正 = 换这条轴更赚；负 = 更亏。页面按符号上色。
   */
  gainVsCurve: number
}

/** 极限点的展示数据；搜索实现留在 difficultyCurve.ts。 */
export interface LimitPointResult {
  /** 该极限目标的展示名（模块声明，如「5嗔火10大」） */
  name: string
  /** 目标值（般岳 = 5 次怒相） */
  targetValue: number
  /** 是否找到「目标达成且轴成立」的组合 */
  found: boolean
  /** 达成时的操作难度（x）——「不同 x 不同 y」的 x；未找到 = null */
  x: number | null
  /** 达成时的伤害（y）；未找到 = null */
  dmg: number | null
  /** 达成时的轴态；未找到 = null */
  axis: AxisState | null
  /** 达成时的合轴率（用户口径点名的那个旋钮） */
  absorb: number | null
  /** 达成时各交互杠杆的取值（如 `{ dualCounterCount: 14 }`） */
  levers: Record<string, number>
  /** 过程中读到的**最大目标值**（未找到时说明「最多推到几」——如实，不编造） */
  bestTarget: number
}

export interface DmgSourceChange {
  label: string
  delta: number
}

/** 相邻两档的伤害来源差分（按 Δ 降序：正贡献在前，被挤掉的负贡献在后） */
export function diffDmgBySource(
  prev: Record<string, number> | undefined,
  next: Record<string, number> | undefined,
): DmgSourceChange[] {
  if (!prev || !next) return []
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)])
  const out: DmgSourceChange[] = []
  for (const label of keys) {
    const delta = (next[label] ?? 0) - (prev[label] ?? 0)
    if (Math.abs(delta) > 1e-6) out.push({ label, delta })
  }
  return out.sort((a, b) => b.delta - a.delta)
}

/**
 * 次数 ↔ 伤害来源的**同类对照表**（`大招` 那一档看终结技系伤害变化了多少）。
 *
 * ⚠️ 这是**同档同类来源 Δ，不是因果声明**：一处次数跃迁与同类伤害行在同一档一起变，
 * 但伤害同时受权重/易伤/覆盖率影响。所以展示端一律写成「终结技系 Δ +x」而不是「因为大招+1 所以 +x」。
 * 匹配口径沿用仓库既有约定（`ResourceResultCard#ACTION_ROW_DEFS` 也是按这些招式名前缀分类）。
 */
const COUNT_DMG_CATEGORY: { count: string; label: string; match: (src: string) => boolean }[] = [
  { count: '大招', label: '终结技系', match: s => s.includes('终结技') },
  { count: '强特', label: '强化特殊技系', match: s => s.includes('强化特殊技') },
  { count: '连携', label: '连携技系', match: s => s.includes('连携技') },
  { count: '紊乱', label: '紊乱', match: s => s === '紊乱' || s === '极性紊乱' },
  { count: '乱流', label: '乱流', match: s => s === '乱流' },
]

export interface CountDmgLink {
  /** 同类来源的展示名（如 `终结技系`） */
  label: string
  delta: number
}

/** 给一处次数跃迁找**同档同类来源**的伤害 Δ；没有对应类别（失衡/异常触发/角色专属）返回 null */
export function linkCountToDmg(countLabel: string, dmgChanges: DmgSourceChange[]): CountDmgLink | null {
  const def = COUNT_DMG_CATEGORY.find(d => d.count === countLabel)
  if (!def) return null
  const delta = dmgChanges.filter(c => def.match(c.label)).reduce((s, c) => s + c.delta, 0)
  return Math.abs(delta) > 1e-6 ? { label: def.label, delta } : null
}

export interface DmgAttribution {
  /** 正贡献 top N（按 Δ 降序） */
  top: DmgSourceChange[]
  /** 被挤掉最狠的 top M（**最负的在前**；`dmgChanges` 自身是 Δ 降序，负贡献那一头是反的） */
  squeezed: DmgSourceChange[]
  /** 没被 top / squeezed 列出的其余来源 Δ 合计（含符号；用来把账对齐到 totalDelta） */
  restDelta: number
  /** 本档总 Δ（≡ Σ 全部 dmgChanges） */
  totalDelta: number
}

/**
 * 把差分压成可展示的归因摘要（页面与探针共用，避免各自写一套取数逻辑）。
 * `restDelta` 保证「top + squeezed + rest ≡ totalDelta」，展示端不会漏账。
 *
 * ## 「挤掉」的来源：**交互重分配**，不是合轴吸收（用户 2026-10-12 纠正 + 实测确认）
 *
 * 用户口径（原文）：
 * > 「合轴吸收**不会少打**，是**提高队友合轴率让多余的招式不再截断**，而是**正确打出来**。」
 *
 * **两个旋钮必须拆开归因**（实测 `.zc/perf/T140cAbsorb.perf.ts` 的四臂 A/B/C/D）：
 *
 * | 臂 | 只动什么 | 结果 |
 * |---|---|---|
 * | **B = A + 吸收拉满**（交互原样） | **时间旋钮** | 伤害大涨、**「合轴节省」0 → 70s 量级**、`axisFallback` Y→n；下跌项几乎全是**行消失/摊薄**，**真少打 ≈ 0** |
 * | **C = A + joint 交互最优**（吸收仍 0） | **操作旋钮** | ①→② 那些下跌项**逐项复现**（15 项 / 11 项） |
 *
 * 实测（`auto-1461-1521-1491` / `banyue-norma-lucia`）：
 * - **A→B（只抬吸收）**：`+27.527M` / `+11.406M`，节省 `0→71.6s` / `0→69.2s`，**弃轴 → 不弃轴**。
 *   这就是用户说的「让多余的招式**正确打出来**」——吸收把队友前台让出来，原本装不下的招式不再被截断。
 * - **A→C（只做 joint）**：跌项与曲线 ①→② 步**完全同源**（`auto-1521-1481-1311` 跌 15 项、
 *   `auto-1521-1251-1311` 跌 11 项）⇒ **「挤掉」来自交互重分配**：joint 会**减少**低效交互
 *   （实测次数 Δ：大招 −2/−3、紊乱 −2，同时强特 +2/+1、蛇影 +12/+10）——它按伤害边际重排了
 *   「哪些招式值得打」，被砍掉的是**性价比低的那部分**。
 *
 * ⚠ **别再把「挤掉」归因给合轴吸收**（本文件 2026-10-12 一度这么写过，是错的）：
 * 上表 B 臂就是反证——吸收单独作用时「真少打」为 0，且它带来的正是「不再截断」。
 *
 * 残留的极少数真少打：实测 4 队里只有 1 例（`banyue-norma-lucia` 的 `普通攻击：星轨连击 #5`
 * 3→2 次、−0.016M，占该队该步收益 **0.14%**），是轴成立后轴内块重排的二阶效应，不是杠杆语义。
 *
 * **故本函数如实列出 `squeezed` 而不把它藏进 `restDelta`**：读者要能看到「这一点的净收益里，
 * 哪部分是重分配挪过来的」（同卡 §4 口径：「下降是引擎的实情，藏起来才是骗人」）。
 */
export function attributeDmgChanges(changes: DmgSourceChange[], topN = 3, squeezeN = 2): DmgAttribution {
  const totalDelta = changes.reduce((s, c) => s + c.delta, 0)
  const top = changes.filter(c => c.delta > 0).slice(0, topN)
  const squeezed = changes.filter(c => c.delta < 0).slice(-squeezeN).reverse()
  const shown = new Set([...top, ...squeezed].map(c => c.label))
  const restDelta = changes.reduce((s, c) => (shown.has(c.label) ? s : s + c.delta), 0)
  return { top, squeezed, restDelta, totalDelta }
}

export interface KeyCountChange {
  /** 可读标签（= 快照键） */
  label: string
  /**
   * 方向（T183）：`'up'` = 变多、`'down'` = **变少**。
   *
   * 用户 2026-11-02：「关键变化可以分为多列，**多的少的分别说**。有回退之类的也要说明。」
   * ⇒ 「关键变化」面板**变多/变少分列**；**图上标注仍只取变多**（`majorChanges`），
   * 免得把抖动当成果。
   */
  dir: 'up' | 'down'
  from: number
  to: number
  delta: number
  /**
   * **「多了一次」** = `delta ≥ 1`（变少侧对称取 `|delta| ≥ 1`，T183）：玩家确实多/少拿到一次离散动作/事件（大招/强特/失衡/紊乱…）。
   * 引擎的次数常带小数（覆盖率折算/外层不动点），+0.09 这种微调**不算**关键变化 ⇒
   * 图上的标注与「关键变化」面板只显示 `major`，原始 from→to 仍在 tooltip / 数据里。
   */
  major: boolean
}

/**
 * 相邻两档做差，**只标注「变多」的项**（用户口径：「难度上升到关键变化后可以标注，比如大招多了一次」）。
 * 变少 / 缺席不标注（避免把抖动当成果）；阈值 1e-6 防浮点噪声。
 */
export function diffKeyCounts(
  prev: Record<string, number> | undefined,
  next: Record<string, number> | undefined,
): KeyCountChange[] {
  if (!prev || !next) return []
  const out: KeyCountChange[] = []
  for (const [label, to] of Object.entries(next)) {
    const from = prev[label]
    if (from === undefined) continue
    const delta = to - from
    if (delta > 1e-6) out.push({ label, from, to, delta, major: delta >= 1 - 1e-6, dir: 'up' })
  }
  return out
}

/**
 * **双向**差分（T183）：变多与变少都出来（`dir` 标明方向；`major` = `|Δ| ≥ 1`）。
 *
 * 与 `diffKeyCounts` 的分工：那个只给「变多」（**图上标注**与 tooltip 的既有口径，逐位不变）；
 * 本函数给「关键变化」面板 —— 用户 2026-11-02「多的少的分别说…有回退之类的也要说明」。
 * 缺席（`undefined`）的项不报：键集以两边并集为准但只报**两边都有**的项（新出现的键没有「从多少变来」）。
 */
export function diffKeyCountsBoth(
  prev: Record<string, number> | undefined,
  next: Record<string, number> | undefined,
): KeyCountChange[] {
  if (!prev || !next) return []
  const out: KeyCountChange[] = []
  for (const [label, to] of Object.entries(next)) {
    const from = prev[label]
    if (from === undefined) continue
    const delta = to - from
    if (Math.abs(delta) <= 1e-6) continue
    out.push({ label, from, to, delta, major: Math.abs(delta) >= 1 - 1e-6, dir: delta > 0 ? 'up' : 'down' })
  }
  return out
}

/** 只留「多了一次」量级的跃迁（**图上标注**用；面板分列见 `diffKeyCountsBoth`） */
export function majorChanges(changes: KeyCountChange[]): KeyCountChange[] {
  return changes.filter(c => c.major && c.dir === 'up')
}

/**
 * 图上标标注防重叠：按 x 从左到右贪心**分道**（返回每条标注的道号，0 = 最靠近点，越大越往上抬）。
 *
 * 为什么需要：金档/更多目标会让一条曲线上出现 6+ 处跃迁，文字标注会叠在一起
 * （实机点通实测 1 对重叠）。宽度由调用方按「字数 × 经验字宽」估（渲染前拿不到真实宽），
 * 估宽偏小最多退化成轻微重叠，不会崩。
 */
export function assignLabelLanes(items: { x: number; width: number }[], maxLanes = 3): number[] {
  const lanes = new Array<number>(items.length).fill(0)
  const laneRight: number[] = [] // 每道当前占用的最右端
  const order = items.map((it, i) => ({ i, x: it.x, half: Math.max(1, it.width) / 2 })).sort((a, b) => a.x - b.x)
  for (const it of order) {
    let lane = laneRight.findIndex(right => right < it.x - it.half - 2)
    if (lane === -1) {
      if (laneRight.length < maxLanes) {
        lane = laneRight.length
        laneRight.push(0)
      } else {
        // 道满了：退回「当前最空」的那道（宁可轻微重叠，也不把标注甩出画面）
        lane = laneRight.indexOf(Math.min(...laneRight))
      }
    }
    lanes[it.i] = lane
    laneRight[lane] = it.x + it.half
  }
  return lanes
}

/**
 * 贪心挑**互不重叠**的标注（按 `priority` 从高到低录取；返回 keep 掩码）。
 *
 * 为什么需要：分道只能解决「同一行放不下」，道数与行高有限（G5 之后一条曲线能有 7+ 处跃迁），
 * 实测仍会叠。这里用**估宽当上界的轴对齐矩形**做碰撞剔除——宁可少标两个，也不让文字糊成一团
 * （完整清单始终在「关键变化」面板与 tooltip 里）。
 */
export function pickNonOverlapping(
  boxes: { x: number; width: number; y: number; height: number }[],
  priority: number[],
): boolean[] {
  const keep = new Array<boolean>(boxes.length).fill(false)
  const order = boxes.map((_, i) => i).sort((a, b) => (priority[b] ?? 0) - (priority[a] ?? 0))
  const kept: typeof boxes = []
  for (const i of order) {
    const b = boxes[i]!
    const hit = kept.some(k =>
      b.x - b.width / 2 < k.x + k.width / 2 && k.x - k.width / 2 < b.x + b.width / 2
      && b.y - b.height / 2 < k.y + k.height / 2 && k.y - k.height / 2 < b.y + b.height / 2)
    if (hit) continue
    keep[i] = true
    kept.push(b)
  }
  return keep
}

/** 标注文字估宽（font-size 9 + 加粗：中日韩 ≈10.5px/字，其余 ≈6.5px；宁可高估，低估会漏判重叠） */
export function estimateLabelWidth(text: string): number {
  let w = 0
  for (const ch of text) w += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 10.5 : 6.5
  return w + 8
}

// ========== 图表数据（纯函数） ==========

export interface CurveDatum {
  /** 该点的操作难度（该队自己的 x） */
  cost: number
  /**
   * 该点**难度构成的明细**（仅当引擎侧采了才在）：「哪几项交互 × 多少次 × 什么权重 + 时间压力秒」
   * ——悬停 tooltip 显示，回答用户 2026-11-03 的「**他的默认操作模式算什么难度**」。
   * 单一来源 = `teamCompare#computeDifficulty` 的 `detail`（与散点页横轴同一函数、同一把尺）。
   */
  costDetail?: string
  dmg: number
  /** 伤害 / Boss 血量 × 100% */
  ratio: number
  /** 这一点的**点名**（`baseline` / `axis` / `progress` / `max`，见 `difficultyLadder.ts`） */
  point: KnobPointName
  /** 这一点的**旋钮取值**（交互配置 + 吸收率绝对值）——用户 §1(2)「只需少量计算某些旋钮值」 */
  knobs: LadderPoint['knobs']
  /**
   * 这一点的**轴态**（唯一事实源 = `difficultyAxis.ts#axisStateOf`）。
   * UI「轴态」列直接读它，**不**各自读 `axisFallback` 拼语义。
   */
  axis: AxisState
  /**
   * 这一点的**交互量**（R10 第 3 条「并排显示交互次数」的数据源）。
   * `filled` = 手填（缩前）、`played` = 实打（缩后），都来自 `LadderPoint` 同一次求值。
   * 缺失 = 该档没采交互量快照（`capture` 未给）——**不写 0**（0 是测到 0）。
   */
  interactions?: { filled: number; played: number }
  /** 相对上一点**变多**的关键次数（空 = 这一点没有次数跃迁）；**图上标注只取它** */
  changes: KeyCountChange[]
  /**
   * 相对上一点**变少**的关键次数（`major` = |Δ|≥1，T183）。
   *
   * 用户 2026-11-02：「关键变化可以分为多列，**多的少的分别说**。有回退之类的也要说明。」
   * ⇒ 面板「变少」列 = 它 ∩ `major`；**图上不标**（免得把抖动当成果）。
   */
  downChanges: KeyCountChange[]
  /**
   * 这一点相对上一点**难度回落**（x 变小；`back` = 白拿的优化，图上那一段画虚线）。
   * 面板据它在「备注」列说明 —— 用户 2026-11-02「有回退之类的也要说明」。
   * 首点恒 `false`。
   */
  back: boolean
  /**
   * 相对上一点的**伤害归因**（按 Δ 降序，正贡献在前、被挤掉的在后）；
   * Σ `delta` ≡ 本点伤害 − 上一点伤害（伤害池按来源分组求和 == 总伤害，故精确）。
   */
  dmgChanges: DmgSourceChange[]
  /**
   * **截断提醒**（用户 2026-10-06 口径）：本点交互被砍时，给出「要达到手填的交互要求至少需要多少难度」。
   * null = 本点没被砍（交互足量交付、时间线也没截断）。口径见 `truncationHintAt`。
   */
  hint: TruncationHint | null
  /**
   * **连续失衡进度**（2026-10-23）：本档离下一次完整失衡还差多少。
   * UI 据此标注「再加点配置或交互就能达到完整失衡，进入下一阶段」。缺省 = 不采。
   */
  stunProgress?: ContinuousStunProgress
  /**
   * 这一点的**现场差分**（仅当 `DifficultyCurveOptions.collectScenes` 开着才在）——
   * 页面「点曲线上的点 → 看那一档资源池」的数据源（重放现场 + 重算，不随点携带 41.5KB 的整份结果）。
   * 判据：`difficultyCurve.test.ts::★ 重放每点现场 ⇒ 重算伤害与该点 dmg 逐位相等`。
   */
  scene?: LadderPointScene
  /**
   * 这一点的**非轴参照**（仅当 `DifficultyCurveOptions.collectNoAxis` 开着才在）——
   * 用户口径 2026-10-16：「我本意是想展示**非轴模式**的数据的，表示**模拟均匀战斗**而不是
   * **集中利用失衡易伤**」。图上与轴点成对画（灰色空心圆 + 虚线），直接读出「集中利用」多赚多少。
   */
  noAxis?: { dmg: number; cost: number }
}

/** 被砍的爬梯点：`hint` 必有、`point !== 'baseline'`（`CurveSeries.truncated` 的元素） */
export type TruncatedDatum = CurveDatum & { hint: TruncationHint }

/**
 * **被轴砍掉的档**（`CurveSeries.axisTruncated` 的元素）= 引擎的 `AxisTruncatedPoint` + 图上要的 `ratio`。
 *
 * 为什么不在引擎层加 `ratio`：`ratio = dmg / hp` 依赖**该道的血量**（环境模式下同期不同队血量不同），
 * 是展示层的口径（`buildCurveChart` 已有 `safeHp`）⇒ 在展示层算才算得对。
 * 用户口径 2026-10-16：「低难度的计算点要说明其是**自动轴（非轴）**，高难度的计算点就是**完整轴模式**，
 * 要能让人看出来**难度提升、轴、和伤害提升的大致关系**」——`ratio` 就是那个「伤害」轴。
 */
/**
 * **非轴参照点**（`CurveSeries.noAxisPoints` 的元素）。
 *
 * 与 `CurveDatum` 的区别：只有图上要的三个量（难度 / 伤害 / 比例）与它配对的点名——
 * 它**不是**一个「关键旋钮点」（没有旋钮、没有轴态、没有跃迁归因），故不塞进 `points`。
 */
export interface NoAxisDatum {
  /** 配对的关键点（与 `CurveDatum.point` 同一套点名，用于 tooltip 与对照） */
  point: KnobPointName
  /** 非轴时的操作难度（同一把 `costOf` 尺） */
  cost: number
  dmg: number
  /** 伤害 / 本道血量 × 100%（与曲线点同一个 y 轴口径） */
  ratio: number
}

/**
 * **「这条轴比不打轴还差」的诊断**（用户口径 2026-10-16）：
 *
 * > 「你说非轴恒 ≤ 轴，这个是我**预设的好轴**才有的关系。如果**轴内捏一些垃圾招**，
 * >  可能**还不如非轴**。」
 *
 * ⇒ 「轴 ≥ 非轴」是**好轴的属性，不是引擎不变量**。本函数把它当**信号**而不是判据：
 * 返回 > 0 表示该点「打轴反而亏这么多伤害」⇒ 该预设的轴值得复查（轴内是不是掺了垃圾招）。
 *
 * ⚠ **不要把它写成断言/护栏**：一旦有人录入烂轴预设，断言会红而**代码没错**——
 * 那会诱导下一个人去改引擎（本仓最危险的形态）。它是**给用户的提示**，不是给 CI 的门。
 */
export function axisWorseThanNoAxis(p: Pick<CurveDatum, 'dmg' | 'noAxis'>): number | null {
  if (!p.noAxis) return null
  const deficit = p.noAxis.dmg - p.dmg
  return deficit > 1e-6 ? deficit : null
}

export interface CurveTruncatedPoint extends AxisTruncatedPoint {
  /** 伤害 / 本道血量 × 100%（与曲线点同一个 y 轴口径） */
  ratio: number
}

export interface CurveSeries {
  presetId: string
  name: string
  /**
   * **道的唯一键**：自身实力模式 = `presetId`（一队一条）；环境模式 = `${presetId}::${periodKey}`
   * （一队 × 每期一条）⇒ 图与图例按它认道，别再假设「一个 presetId 只有一条曲线」。
   */
  laneKey: string
  /** 该道的期 id（自身实力模式 = null；摘要表不直接显示它，显示 `periodLabel`） */
  periodId: string | null
  /** 该期的**可读**标签（如「3.2 · 2026-10-09」；自身实力模式 = ''）——摘要表「期数」列用它 */
  periodLabel: string
  /** 该道的展示标签（期 label / 预设名） */
  label: string
  /** 该道的 Boss 血量（该期血量；图上 ratio = dmg / hp） */
  hp: number
  points: CurveDatum[]
  base: number
  final: number
  /** 提升倍数（终点 / 起点，1 = 无提升） */
  gainX: number
  gainPct: number
  totalCost: number
  /** % / 难度点（代价 0 时按总增益，除零保护见 summarizeLadder） */
  slope: number
  /** 本队曲线的点名序列（`baseline` 恒首、`max` 恒末；②③ 可缺失） */
  steps: KnobPointName[]
  /**
   * ②「刚好实现轴模式」**缺失**（本队轴在任何难度下都不成立）⇒ UI 在 ③ 位置如实标注。
   * 见 `LadderResult.axisPointMissing`。
   */
  axisPointMissing: boolean
  /**
   * **轴要求未满足而被截断的档位**（用户口径 2026-10-15：「轴模式已经限定了资源要求了……
   * 你不算不就行了吗」）——这些档**不在 `points` 里**，因为它们不算轴模式的结果。
   *
   * ⚠ 与 `truncated`（交互被时间线砍）**不是一回事**：那个是「打了但被砍短」，这个是「整档不成立」。
   * 本字段是「曲线从哪个难度起才成立」的唯一数据源；`points` 为空 = 这条曲线一个点都不成立。
   */
  axisTruncated: CurveTruncatedPoint[]
  /**
   * **非轴参照曲线**（用户口径 2026-10-16）：与 `points` **逐点配对**（同 `point` 点名），
   * 表示「同一支队关掉轴、失衡易伤按时间**均匀摊**」时的难度-伤害。
   *
   * 空数组 = 没采（`collectNoAxis` 未开）或所有点都没采到。
   * ⚠ 与 `axisTruncated` **不是一回事**：那个是「轴没打完的残缺档」（用户明确说**不该展示**），
   * 本项是**同一难度上的另一种打法**（非轴），数值完整可比。
   */
  noAxisPoints: NoAxisDatum[]
  /**
   * 该道的**求值起点现场**（值快照；本次运行所有道共用一份）。与每个点的 `scene.delta` 配对重放。
   * 仅当 `collectScenes` 开着才在（缺省 undefined ⇒ 页面显示「该档未采现场」而不是编一个）。
   */
  sceneBase?: Record<string, unknown>
  /** ④ 相对 ① 的伤害增量（「难度上升 ⇒ 总伤上升」的机器判据；实测可为负，如实上报不隐藏） */
  gain: number
  /** 曲线只有起点一点（②③ 都缺失且 ④ 无增益）：没有可优化的空间 */
  flat: boolean
  /**
   * **关键次数跃迁点**（只含 `major` = 「多了一次」的点）：图上标注与「关键变化」面板的唯一数据源。
   * 空数组 = 这条曲线爬升过程中没有出现「多放一次大招 / 多一次紊乱」这类台阶。
   */
  jumps: CurveDatum[]
  /**
   * **有截断的爬梯点**（`points` 里 `hint !== null` 且 `point !== 'baseline'` 的那些）：图上截断提醒与「截断提醒」面板的数据源。
   * **全关起点不进**（用户实测 2026-10-06）：起点是曲线的基准（杠杆全关 + 预设声明的交互），不是沿曲线
   * 往上爬的某一点；混进来会制造「起点难度更高却砍得更狠」的荒谬对照。起点自己的截断仍在它的 `hint`，
   * 展示层只在本数组为空时用它说明「只有起点被砍」。空数组 = 没有被砍的爬梯点。
   */
  truncated: TruncatedDatum[]
  /**
   * 全曲线**最大实打交互次数**（`interactionsPlayed` 的最大值；没有采到交互量时 null）。
   * 「曲线内无法达到」时用它说明「这条曲线最多只能打到 N 次」——不给一个编出来的 x。
   */
  maxPlayed: number | null
  /**
   * **曲线外的补充点**（用户口径 2026-10-14「同 x 难度的不同 y，是难度曲线外面的补充点」）——
   * 从 `DifficultyCurveRow.altPoints` 原样带出（`ratio` 已按本道血量算好）。
   * 空数组 = 该道没有补充点（绝大多数队）。
   */
  altPoints: AltAxisPoint[]
  /**
   * **极限点**（用户口径 2026-10-14「自动上调合轴率只为算一个特殊值」）——
   * 从 `DifficultyCurveRow.limitPoint` 原样带出。`null` = 该道没有极限点（绝大多数队）。
   */
  limitPoint: LimitPointResult | null
}

// ========== 截断提醒：要达到手填的交互要求至少需要多少难度（用户 2026-10-06 口径） ==========

/**
 * 一档的**截断提醒**（用户 2026-10-06 口径：「把难度曲线上截断的做个提醒就行，表示要达到手动交互
 * 要求至少需要多少难度，也就是曲线的右边部分」）。
 *
 * ## 口径（实测确定，不是拍脑袋）
 *
 * **「手填的交互要求」= 本档快照里的 `interactionsFilled`**（`liveInteractions` 不缩 = 缩前量），
 * **「实际打到」= `interactionsPlayed`**（同一次求值、同一份 `rr` 缩后量）。两者都是**Σ 各类型交互次数**，
 * 与 x 轴的交互项同一个量纲（只是没乘权重）⇒ 单位可比。
 *
 * 为什么用「本档自己」的手填量、而不是「全关档」的：实测（全库 104 队，2026-10-06 普查）**77 队**
 * 的逐档手填量不同（G2 联合策略会改弹刀、般岳补交互、切轴档会换轴需求）⇒ 拿全关档当目标会在
 * 那些队上张冠李戴。目标随档走，问题「这一档被砍到不够用」才有意义。
 *
 * ## 「达标所需 x」= 曲线右边第一个实打 ≥ 该目标的档的 x
 *
 * 即：**沿这条曲线继续往上爬，第一个能把这 N 次真打出来的档**。取 `min(x)` 是因为
 * 实测 x **不保证单调**（有杠杆减交互 ⇒ 难度降伤害升，见 `@fact engine:难度曲线/x轴`），
 * 「至少需要多少难度」按最省的那个达标的档算。
 *
 * **整条曲线都达不到 ⇒ `neededX = null`**，展示层如实写「曲线内无法达到（最多 N 次）」，
 * **不硬编一个数**（实测 20 个有截断的队里 15 个如此——这恰恰是本提醒最有价值的信息：
 * 该队在当前曲线里根本没有能兑现手填交互的档）。
 *
 * ## 什么算「有截断」（提醒的触发条件）
 *
 * `interactionsFilled − interactionsPlayed ≥ INTERACTION_CUT_MIN`（**整整 1 次**）**或**
 * `overflow > TIME_BUDGET_TOLERANCE_SECONDS`（时间线真砍了秒）。
 * 1 次的阈值与引擎的量化地板同源（`TIME_BUDGET_TOLERANCE_SECONDS`，见 `containRatioOf` 的容差说明）：
 * 交互次数是整数、缩后取 2 位小数，亚次差异是量化残差不是「被砍」。
 * 实测（2026-10-06 全库 104 队 × 326 档）：按「差 ≥ 1 次」筛出 **20 队 / 49 档**；
 * 若改按「差 > 0」会多筛出 `auto-1531-1481-1451` 那类 0.43~0.64 次的量化残差档（21 队 / 55 档）。
 */
export const INTERACTION_CUT_MIN = 1

export interface TruncationHint {
  /** 这一档**配置的（缩前）**交互总次数（逐档随杠杆变化，不是用户手填的要求） */
  filled: number
  /** 这一档**实打（缩后）**的交互总次数 = 引擎真交付的 */
  played: number
  /** 被砍掉的次数（`filled − played`，恒 ≥ 0） */
  cut: number
  /** 这一档的时间线截断秒数（引擎 `overflowSeconds`；0 = 时间装得下，只是降配缩了交互） */
  overflow: number
  /**
   * **达标所需 x**：曲线右边第一个「实打 ≥ filled」的档的操作难度；
   * `null` = **整条曲线都达不到**手填要求（展示层写「曲线内无法达到」，不编数）。
   */
  neededX: number | null
  /** `neededX === null` 时：全曲线能达到的**最大实打次数**（说清「最多只能打到 N 次」） */
  maxPlayed: number | null
}

/**
 * 算一档的截断提醒（纯函数）。`points` = 该队**全部**档位（要往后找达标的档），`index` = 当前档下标。
 *
 * 返回 null = 这一档没被砍（提醒不出现）——没采到交互量的档（`capture` 未给）也返回 null，
 * 因为「砍没砍」无从判断，宁可不提示也不误报。
 */
/**
 * 摘要表「轴态」列的文本（**唯一事实源**；页面 `axisColumnText` 直接调它）。
 *
 * ## ⚠ 2026-10-15 口径变更：轴要求未满足的档位**不出数**（用户裁决）
 *
 * 用户逐字：「**轴模式已经限定了资源要求了**，你没达到要求来问我能不能通融，**你不算不就行了吗**。
 * 我要的是你**达到资源要求然后计算**」。
 * ⇒ `series.points` 只含**轴成立**的点；被砍掉的档位在 `series.axisTruncated` 里（带理由）。
 * 本函数必须把两者都读出来——只读 `points` 会在整条曲线被截断时显示**空白**，
 * 而用户要的是「低难度**不该算**」，不是「低难度**看不见**」。
 *
 * 为什么住这里（而不是留在页面里）：与 `truncationHintAt` 同层——**展示口径要有机器判据**
 * （规则 5），住页面就只能靠实机点通看，改坏了没人拦。
 */
export function axisColumnText(s: Pick<CurveSeries, 'points' | 'axisTruncated' | 'axisPointMissing'>): string {
  const seen = new Map<string, number>()
  for (const p of s.points) {
    const label = axisKindLabel(p.axis)
    seen.set(label, (seen.get(label) ?? 0) + 1)
  }
  const body = [...seen.entries()].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(' · ')
  // 被截断的档位：说清「几档不算」+ 首档理由（列宽有限，逐档明细不进这里）
  const cut = s.axisTruncated
  const cutText = cut.length > 0 ? `⛔ ${cut.length} 档不出数（${cut[0]!.reason}）` : ''
  const head = [body, cutText].filter(Boolean).join(' · ') || '—'
  return s.axisPointMissing ? `${head}（② 轴在任何难度下都不成立）` : head
}

export function truncationHintAt(
  points: Pick<LadderPoint, 'x' | 'overflow' | 'interactionsFilled' | 'interactionsPlayed'>[],
  index: number,
): TruncationHint | null {
  const here = points[index]
  if (!here) return null
  const filled = here.interactionsFilled
  const played = here.interactionsPlayed
  if (filled === undefined || played === undefined) return null // 没采到交互量 ⇒ 不判断
  const overflow = here.overflow ?? 0
  const cut = filled - played
  // 触发条件：整整 1 次交互被砍，或时间线真砍了秒（与引擎量化地板同源）
  if (cut < INTERACTION_CUT_MIN - 1e-9 && overflow <= TIME_BUDGET_TOLERANCE_SECONDS) return null
  // 达标所需 x = 曲线右边第一个实打 ≥ 本档手填要求的档（取 min x：x 不保证单调，按最省的算）
  const reached = points.filter(p => (p.interactionsPlayed ?? -Infinity) >= filled - 1e-9)
  const neededX = reached.length > 0 ? Math.min(...reached.map(p => p.x)) : null
  const playedAll = points.map(p => p.interactionsPlayed).filter((v): v is number => v !== undefined)
  return {
    filled, played, cut: Math.max(0, cut), overflow,
    neededX,
    maxPlayed: neededX === null && playedAll.length > 0 ? Math.max(...playedAll) : null,
  }
}

export interface CurveChartData {
  series: CurveSeries[]
  costMax: number
  ratioMax: number
  costTicks: number[]
}

/** 曲线数据 → 图表（x = 操作难度，y = 伤害/血量%）；空输入返回可画的空图 */
export function buildCurveChart(rows: DifficultyCurveRow[], hp: number): CurveChartData {
  const fallbackHp = hp > 0 ? hp : 1
  const series: CurveSeries[] = rows.map(r => {
    /**
     * ⚠ **血量逐行取**（`r.hp`），不用调用方那一个 `hp`：环境模式下同一队在**不同期**的血量不同
     * （这正是「不同期数的血量膨胀」要表达的东西）——统一用当期血量会把逐期差异抹平。
     * `hp` 参数保留为**自身实力模式**的口径与缺省兜底（`r.hp` 缺失/非正时用）。
     */
    const safeHp = Number.isFinite(r.hp) && r.hp > 0 ? r.hp : fallbackHp
    const s = summarizeLadder(r.ladder)
    const points: CurveDatum[] = r.ladder.points.map((p, i) => ({
      cost: p.x,
      // 难度构成（哪几项交互×多少×什么权重 + 时间压力）；缺省不带（`costDetailOf` 未给）
      ...(p.costDetail ? { costDetail: p.costDetail } : {}),
      dmg: p.dmg,
      ratio: (p.dmg / safeHp) * 100,
      point: p.point,
      knobs: p.knobs,
      axis: p.axis,
      ...(p.interactionsFilled !== undefined && p.interactionsPlayed !== undefined
        ? { interactions: { filled: p.interactionsFilled, played: p.interactionsPlayed } }
        : {}),
      changes: diffKeyCounts(r.ladder.points[i - 1]?.counts, p.counts),
      downChanges: diffKeyCountsBoth(r.ladder.points[i - 1]?.counts, p.counts).filter(c => c.dir === 'down'),
      back: i > 0 && p.x < (r.ladder.points[i - 1]?.x ?? p.x) - 1e-9,
      dmgChanges: diffDmgBySource(r.ladder.points[i - 1]?.dmgBySource, p.dmgBySource),
      hint: truncationHintAt(r.ladder.points, i),
      ...(p.stunProgress ? { stunProgress: p.stunProgress } : {}),
      ...(p.scene ? { scene: p.scene } : {}),
      ...(p.noAxis ? { noAxis: p.noAxis } : {}),
    }))
    return {
      presetId: r.presetId,
      name: r.name,
      laneKey: laneKeyOf(r.presetId, r.periodKey),
      periodId: r.periodId,
      // 期标签从行 label 里剥出队名（行 label = `${队名} · ${期标签}`）——摘要表分两列显示更清楚
      periodLabel: r.periodKey === null ? '' : r.label.slice(r.name.length + 3),
      label: r.label,
      hp: safeHp,
      points,
      jumps: points
        .filter(p => p.changes.some(c => c.major))
        .map(p => ({ ...p, changes: majorChanges(p.changes) })),
      // 有截断的爬梯点：截断提醒面板与图上标记的数据源（全关起点不进，见 `CurveSeries.truncated`）
      truncated: points.filter((p): p is TruncatedDatum => p.hint !== null && p.point !== 'baseline'),
      // 全曲线最大实打次数（「曲线内无法达到」时说明「最多只能打到 N 次」；没采到交互量 = null）
      maxPlayed: (() => {
        const v = r.ladder.points.map(p => p.interactionsPlayed).filter((n): n is number => n !== undefined)
        return v.length > 0 ? Math.max(...v) : null
      })(),
      base: s.base,
      final: s.final,
      gainX: r.ladder.base > 0 ? r.ladder.final / r.ladder.base : 1,
      gainPct: s.gainPct,
      totalCost: s.totalCost,
      slope: s.slope,
      steps: r.ladder.points.map(p => p.point),
      axisPointMissing: r.ladder.axisPointMissing,
      // 轴要求未满足而被截断的档位（不在 points 里）——「曲线从哪个难度起才成立」的数据源。
      // ratio 按本道血量算（与曲线点同一个 y 口径，用户要求「看出难度↔轴↔伤害的关系」）。
      axisTruncated: r.ladder.axisTruncated.map(t => ({ ...t, ratio: (t.dmg / safeHp) * 100 })),
      // 非轴参照曲线（用户 2026-10-16）：与 points 逐点配对，ratio 按本道血量算（同 y 口径）
      noAxisPoints: r.ladder.points
        .filter(p => p.noAxis)
        .map(p => ({
          point: p.point,
          cost: p.noAxis!.cost,
          dmg: p.noAxis!.dmg,
          ratio: (p.noAxis!.dmg / safeHp) * 100,
        })),
      ...(r.sceneBase ? { sceneBase: r.sceneBase } : {}),
      gain: r.ladder.gain,
      // 「平坦」= ②③ 都缺失且 ④ 无实质增益（此时曲线只有 ①④ 两点且同高）
      flat: r.ladder.points.length <= 2 && Math.abs(r.ladder.gain) <= 1e-6,
      /**
       * 曲线外的补充点：`ratio` 在这里**按本道血量重算**（`computeAltAxisPoints` 用的是
       * `lane.phase.hp`，二者在自身实力模式下同值；环境模式下也同源 ⇒ 重算只是防御性统一）。
       */
      altPoints: r.altPoints.map(a => ({ ...a, ratio: (a.dmg / safeHp) * 100 })),
      limitPoint: r.limitPoint,
    }
  })
  /**
   * x 轴上限 = **所有点 x 的最大值**（不是「末点 x 的最大值」——那是 bug，2026-10-12 修）。
   *
   * ⚠ 为什么不能用 `s.totalCost`（= 末点 x）：口径明写 **x 不保证单调**（有的杠杆减少交互次数
   * ⇒ 难度降、伤害升 = 白拿的优化，贪心优先做，见本文件顶部 @fact）。实测（全库 97 队）
   * **72 队**的 `max(x) > 末点 x`，其中 **3 队**的 `max(x)` 超过「末点 x 的最大值」
   * ⇒ 那些点算出的 `cx = padL + (x/costMax)*plotW` **超出绘图区右边界**、被 SVG 裁掉。
   * 用户症状（2026-10-12）：「难度曲线右边的图像看不见，只能看见低难度的部分」。
   * **筛成单队时最严重**：某队 maxX=61.26 而末点 x=23.4
   * ⇒ cx=2763（viewBox 宽仅 1100）= 整条右半段完全画到画布外。
   *
   * 与**同文件 y 轴**（`ratioMax` 取 `Math.max(...points.map(p => p.ratio))`）和
   * **散点图 x 轴**（`teamCompareScatter#xMax` 取 `Math.max(...points.map(p => p.difficulty))`）
   * 同口径：轴上限必须覆盖**所有要画的点**，不是「最后一个点」。
   */
  const costMax = Math.max(1, ...series.flatMap(s => s.points.map(p => p.cost)))
  const ratioMax = Math.max(100, Math.ceil(Math.max(...series.map(s => Math.max(...s.points.map(p => p.ratio), 0)), 150) / 50) * 50)
  const costStep = Math.max(1, Math.ceil(costMax / 5))
  const costTicks: number[] = []
  for (let v = 0; v <= costMax; v += costStep) costTicks.push(v)
  // 末刻度补上真实轴上限：最后一段间隔会小于其它段（实测 0/22/44/66/88/108.44），
  // 这是**有意**的——末刻度必须标出轴上限，否则最右那批点落在两刻度之间无从读数。
  if (costTicks[costTicks.length - 1] !== costMax) costTicks.push(costMax)
  return { series, costMax, ratioMax, costTicks }
}
