/**
 * 代理人六维比较图·纯函数层（2026-11-12）。
 *
 * 用户口径（2026-11-12）：
 * >「其他的都是比 01 标准情况就行，而且是静态值不用现场算」
 * >「通常每一场 buff 只能上一个队来打最高分，拿这个当他的环境实际增量」
 * >操作简易度：「本期留空占位」
 *
 * 因此本模块**不跑引擎**：它只做「从已有读数取数 + 归一化 + 雷达几何」。
 * 需要引擎的维度（属性 / 环境 / 加金 / 性价比）由静态产物 `agent-profiles.json` 提供
 * （生成器见 `scripts/gen-agent-profiles.mjs`），本模块只消费、不重算——这与
 * `positionCompare` / `charIncrement` 的「展示层不重算」纪律一致。
 *
 * ## 六个维度各自的事实源��宁可留 null 也不编 0）
 *
 * | 维度 | 原始量 | 单位 | 来源 | 现状 |
 * |---|---|---|---|---|
 * | 倍率 | 已录干净招式的秒均伤害倍率 | %/s | `multiplierCoefficients#deriveCoefficientReport`（catalog 纯静态） | 直接可算 |
 * | 属性 | 01 标准配装下的伤害属性区 | 倍率 | 引擎（静态产物） | 待生成 |
 * | 环境 | 当期 layerBuffs 只喂最高分队时的实际增量 | % | 引擎（静态产物，差分法） | 待生成 |
 * | 加金 | 逐级命座每万菲林收益 | %/万菲林 | `cinemaUpliftCost#cinemaFilmCostOf`（静态产物） | 待生成 |
 * | 操作 | —— | —— | 无（用户裁决本期留空） | 占位 |
 * | 性价比 | 每卡本地窗口（首 UP 日起 4 期 / 卡池只放该卡）的每万菲林价值 | 分/万菲林 | `pullPlanner#cardValuePer10kFilm`（静态产物） | 待生成 |
 *
 * ⚠ **null 与 0 必须可区分**（本仓三态纪律）：`raw: null` = 该维度没有数据（未生成 / 不适用），
 * `raw: 0` = 真的量到 0。归一化对 null 继续返回 null，绝不填 0——否则雷达图会把「没有数据」
 * 画成「最弱」，那是比不画更坏的误导。
 *
 * ## 归一化为什么用固定基准而不是 min-max
 *
 * min-max 让形状取决于「这次比了哪几个角色」：换一批角色图就变，同一个角色的轴会忽长忽短，
 * 无法跨图比较。用户要的是「比 01 标准情况」，那是一个**绝对参照**，所以每维给一条固定标尺
 * （`PROFILE_SCALES`），超出上界钳到 100、低于下界钳到 0。
 *
 * ⚠ 标尺的 low/high 是**实测分位数**（不是拍脑袋的量级）：四个引擎维按 2026-11-12 全量产物
 * 扫了一遍，取 p10 ≈ 弱端 / p90 ≈ 强端（见各条 note 的实测数字）。倍率维同法扫 catalog。
 * 判据 `agentProfile.test.ts` 钉住「标尺的量级与产物实测分位同阶」——标尺写错量级（例如把
 * attrRegion 的千位量级写成个位）会让整条轴恒 0 或恒 100，那是**假图**，必须红而不是看图说话。
 * 页面同时显示原始值，读者可自行判断。
 */
import type { Agent, AgentSkills } from '@/types/catalog'
import {
  deriveCoefficientReport,
  isCleanVerticalType,
  type CoefficientReport,
} from '@/composables/multiplierCoefficients'

/** 六个维度（顺序 = 雷达轴序，与图例/表列同序） */
export const AGENT_PROFILE_DIMENSIONS = [
  'multiplier',
  'attribute',
  'environment',
  'gold',
  'ease',
  'value',
] as const

export type AgentProfileDimension = (typeof AGENT_PROFILE_DIMENSIONS)[number]

/** 轴标签（页面与单测共用一份，避免两处各写一遍中文） */
export const DIMENSION_LABELS: Record<AgentProfileDimension, string> = {
  multiplier: '倍率',
  attribute: '属性',
  environment: '环境',
  gold: '加金能力',
  ease: '操作简易度',
  value: '价值性价比',
}

/** 一条归一化标尺：raw <= low 记 0，raw >= high 记 100，中间线性 */
export interface DimensionScale {
  low: number
  high: number
  unit: string
  /** 为什么取这个量级（骨架期初值的依据，精调时替换） */
  note: string
}

// @fact ui:六维图/价值性价比轴 口径: value 轴 = 每卡本地窗口（起点 = 该卡首 UP 日、其后 4 期、卡池只放这一张、免费池当队友、DC-LNS + VCG 反事实；分母 = 该卡在最优轨迹里实际花掉的菲林）= 「买这张卡自己的档位值不值」，**不是**「一次 4 期规划跑全库」（旧口径实测 n=2、标尺 1200~1500 无统计意义），**也不是**「和别的卡抢预算时谁更值」；实测覆盖 27/44 张可购卡 | 据 交接《规划器与六维图》§3.1 + 实测@2026-11-16（旧 n=2 → 新 n=27；与加金轴 Spearman −0.128 ⇒ 不是加金轴复述） | 验 src/composables/__tests__/agentProfile.test.ts | 锚 src/composables/agentProfile.ts#PROFILE_SCALES + src/test/agentProfilesGen.ts#collectValuePerCard | 信 高
// ⟳复核: 期轴前移（出现 2024-12 之前的 defense 期）或 3.2~3.4 转正式版后，value 覆盖应与可购卡数同步上升——届时重跑生成器并重测 PROFILE_SCALES.value 的 p10/p90 | 到期 2027-03-31
/**
 * 固定基准表（**唯一事实源**：页面不另抄数字）。
 *
 * ## low/high 怎么来的（**实测**，不是拍脑袋）
 *
 * 2026-11-12 首次全量生成后，按 64 个可玩角色的产物实测分位（脚本 = `scripts/tmp-multdist.mjs` 同法）：
 *
 * | 维度 | p10 | p25 | 中位 | p75 | p90 | 样本 |
 * |---|---|---|---|---|---|---|
 * | multiplier | 503.1 | 552.4 | 611.8 | 670.2 | 761.4 | 64 |
 * | attribute | 2723.9 | 3568.3 | 7733.4 | 11346.3 | 13447.2 | 64 |
 * | environment | 0 | 13.8 | 17.5 | 24.0 | 27.6 | 36 |
 * | gold | 3.27 | 5.31 | 7.34 | 9.91 | 13.28 | 64 |
 * | value | 924.3 | 2677.7 | 4457.9 | 6605.6 | 7936.2 | 27 |
 *
 * low = p10、high = p90（取整到有意义的位数）。选择 p10/p90 而不是 min/max：
 * 极值来自个别机制特殊的角色（environment max 92.8、gold max 70.5），用它们当上界会把
 * 其余 60 多个角色全压到 0~30 分，图上失去分辨力。p10/p90 让中间 80% 铺满 0~100。
 *
 * ⚠ **骨架期标尺**：这是「当前目录的分布」，不是行业分位，也不是评分线——新角色/新数据进来后
 * 分布会漂，届时应重测并更新本表（单测 `agentProfile.test.ts` 钉住了「标尺与产物分布同量级」，
 * 跑偏即红）。精调参数时只改这张表，不动算法。
 *
 * `value` 行是 **2026-11-16 口径修正后**的实测（每卡本地窗口，见 `collectValuePerCard`）：n=27。
 * 旧口径（一次 4 期规划跑全库）只有 2 个样本、标尺 1200~1500 无统计意义——那次教训是「样本量不足时标尺 = 假图」，
 * 现在覆盖 27/44 张可购卡，判据 ⑥ 钉住「不许退回个位数」。仍缺的 17 张：15 张首 UP 窗口内没有期轴
 *（8 张早于期轴起点 2024-12-20、6 张只有测试服期 3.2~3.4、1 张 13 天短池恰好跨过期轴）、
 * 2 张窗口内有期但最优策略没买（1321 / 1381：买了不涨分，`spentInPlan` 0 ⇒ 每万菲林无分母）。
 */
export const PROFILE_SCALES: Record<AgentProfileDimension, DimensionScale> = {
  // 秒均伤害倍率：干净招式（排除强特/招架/反制系/未分类）的总伤害倍率 / 总动作时间
  multiplier: { low: 500, high: 760, unit: '%/s', note: '干净招式秒均倍率（p10~p90 实测 503~761），未计资源与轴，故强端低于循环 DPS' },
  // 属性区 = 总伤害 / (总倍率/100)：它是「每 100% 倍率能打出多少伤害」，量级在千位
  //（实测 p10~p90 = 2724~13447），**不是**无量纲的 0.8~2.5——首版标尺按后者拍，三个数量级全错。
  attribute: { low: 2700, high: 13400, unit: '分/100%倍率', note: '01 标准配装下的伤害属性区 = 总伤害÷(总倍率/100)（p10~p90 实测 2724~13447）' },
  // 环境增量 = 当期 layerBuffs 只喂最高分队时，该队相对无 buff 的伤害提升率
  environment: { low: 0, high: 28, unit: '%', note: '当期关卡固有 buff 的实际增量（p10~p90 实测 0~27.6），0 = 吃不到' },
  // 加金 = 逐级命座的每万菲林收益
  gold: { low: 3, high: 13, unit: '%/万菲林', note: '六级的逐级每万菲林收益均值（p10~p90 实测 3.3~13.3）' },
  // 操作简易度：本期留空（用户裁决），标尺先占位，避免以后换单位时忘记填
  ease: { low: 0, high: 100, unit: '分', note: '本期留空占位（用户 2026-11-12 裁决）' },
  // 性价比 = VCG 价值 / 实际增量菲林
  value: { low: 920, high: 7900, unit: '分/万菲林', note: '每卡本地窗口：该卡首 UP 日起 4 期、卡池只放这一张、免费池当队友 ⇒ 买它的档位每万菲林换多少分（p10~p90 实测 924~7936，n=27/44；不是「和别的卡抢预算时谁更值」）' },
}

/** 一维读数：原始值 + 归一化值 + 出处；三者一起展示才不会被归一化误导 */
export interface DimensionReading {
  /** 原始量（null = 没有数据，不是 0） */
  raw: number | null
  /** 0~100（null 跟随 raw） */
  normalized: number | null
  unit: string
  /** 这个数从哪来（页面「口径」列直接印，规则 11：不重算） */
  source: string
  /** 尚未生成的维度写出待办：缺什么、谁生成 */
  pending?: string
}

export interface AgentProfileRow {
  agentId: string
  name: string
  rarity: string
  specialty: string
  dims: Record<AgentProfileDimension, DimensionReading>
}

/**
 * 静态产物里可能出现的维度（**不含 multiplier**：那一维由 catalog 直接算，不需要预生成；
 * **不含 ease**：本期留空）——生成器只写这四个键，消费端也只读这四个。
 */
export const GENERATED_DIMENSIONS = ['attribute', 'environment', 'gold', 'value'] as const
export type GeneratedDimension = (typeof GENERATED_DIMENSIONS)[number]

/** 静态产物形态（`public/static/agent-profiles.json`，JSON 契约见 scripts/lib/json-contract.mjs） */
export interface AgentProfileFile {
  generatedAt: string
  /** 口径摘要（产物自带，避免读产物的人不知道它是怎么算的） */
  note: string
  /** agentId -> 各维原始量（缺键 = 该维没量到） */
  agents: Record<string, Partial<Record<GeneratedDimension, number | null>>>
}

/** 线性归一化；null 透传（三态纪律：没数据 ≠ 0） */
export function normalizeByScale(raw: number | null, scale: DimensionScale): number | null {
  if (raw === null || !Number.isFinite(raw)) return null
  if (scale.high <= scale.low) return null
  const pct = ((raw - scale.low) / (scale.high - scale.low)) * 100
  return Math.max(0, Math.min(100, pct))
}

/** 秒均倍率的源说明（页面直接印，避免页面自己编口径文字） */
export const MULTIPLIER_SOURCE = 'catalog 干净招式：sum(伤害倍率)/sum(动作时间)'

/**
 * 倍率维的原始量：该角色**干净类型**招式（`isCleanVerticalType`）的秒均伤害倍率（%/s）。
 *
 * 为什么是这个量：`AgentVerticalRow.coefficients` 是相对标准表的**比值**（≈100% 上下浮动），
 * 它回答「这一招比标准招式强多少」，不回答「这个角色每秒能打多少」；后者才是雷达图「倍率」轴
 * 想让读者比较的东西。而 `directDamage` 是支援突击锚点（多数角色 ≈1），也不适合当强度轴。
 *
 * 诚实边界：这是**已录招式的秒均**，不是循环 DPS——不含资源循环、不含轴、不含命座。
 * 招式录得少 / 缺动作时间的角色会偏低，故页面与产物都必须标「秒均倍率」而不是「伤害」。
 */
export function multiplierRawOf(report: CoefficientReport, agentId: string): number | null {
  let damage = 0
  let time = 0
  for (const move of report.moves) {
    if (move.agentId !== agentId) continue
    if (!isCleanVerticalType(move.moveType)) continue
    if (move.t === null || move.t <= 0) continue
    const cell = move.cells.find((c) => c.rowId === 'damage')
    if (!cell || cell.dataGap) continue
    damage += cell.actual
    time += move.t
  }
  if (time <= 0) return null
  return damage / time
}

/** 倍率维读数（纯静态，catalog 即可算出，不需要静态产物） */
export function multiplierReadingOf(report: CoefficientReport, agentId: string): DimensionReading {
  const raw = multiplierRawOf(report, agentId)
  return {
    raw,
    normalized: normalizeByScale(raw, PROFILE_SCALES.multiplier),
    unit: PROFILE_SCALES.multiplier.unit,
    source: MULTIPLIER_SOURCE,
  }
}

/** 生成产物维度的源说明（一维一句；页面直接印） */
export const GENERATED_SOURCES: Record<GeneratedDimension, string> = {
  attribute: '引擎：01 标准配装下的伤害属性区（静态产物）',
  environment: '引擎差分：当期 layerBuffs 只喂最高分队时的实际增量（静态产物）',
  gold: 'cinemaUpliftCost：逐级命座每万菲林收益（静态产物）',
  value: 'pullPlanner：每卡本地窗口（首 UP 日起 4 期 / 卡池只放该卡 / 免费池当队友）的每万菲林价值（静态产物）',
}

/** 未生成时的待办文案（页面照印，读者知道缺的是哪一环） */
export const GENERATED_PENDING: Record<GeneratedDimension, string> = {
  attribute: '待生成：scripts/gen-agent-profiles.mjs（引擎求值）',
  environment: '待生成：scripts/gen-agent-profiles.mjs（引擎差分）',
  gold: '待生成：scripts/gen-agent-profiles.mjs（命座分析）',
  value: '待生成或不可测：scripts/gen-agent-profiles.mjs（每卡本地窗口抽卡规划）。无值有四类成因——首 UP 早于期轴起点（2024-12-20，8 张）/ 只有测试服期（3.2~3.4，6 张）/ 短池恰好跨过期轴（1471）/ 窗口内有期但最优策略没买（1321、1381）',
}

export interface ComputeAgentProfileInput {
  agents: readonly Agent[]
  agentSkills: readonly AgentSkills[]
  /** 静态产物（缺省 = 只有倍率维有数，其余如实 null） */
  generated?: AgentProfileFile | null
  /** 只算这些 agentId（缺省 = 全部；A 级/队友专用已在内部按可玩角色过滤） */
  agentIds?: readonly string[]
}

/** 该角色是否进图：排除队友专用（`isTeammateOnly`） */
function isPlayable(agent: Agent): boolean {
  return !agent.isTeammateOnly
}

/**
 * 组装六维读数（**纯函数**，不碰 store / 不跑引擎）。
 *
 * 每个维度独立取数：某维缺数据只让那一维是 null，不影响其它维——这正是「骨架」要的：
 * 先让六条轴各自接上可验证的事实源，再逐维精调标尺。
 */
export function computeAgentProfiles(input: ComputeAgentProfileInput): AgentProfileRow[] {
  const report = deriveCoefficientReport([...input.agents], [...input.agentSkills])
  const want = input.agentIds ? new Set(input.agentIds) : null
  const generated = input.generated?.agents ?? {}
  const rows: AgentProfileRow[] = []
  for (const agent of input.agents) {
    if (!isPlayable(agent)) continue
    const agentId = String(agent.id)
    if (want && !want.has(agentId)) continue
    const g = generated[agentId] ?? {}
    const dims = {} as Record<AgentProfileDimension, DimensionReading>
    dims.multiplier = multiplierReadingOf(report, agentId)
    for (const dim of GENERATED_DIMENSIONS) {
      const raw = g[dim] ?? null
      dims[dim] = {
        raw,
        normalized: normalizeByScale(raw, PROFILE_SCALES[dim]),
        unit: PROFILE_SCALES[dim].unit,
        source: GENERATED_SOURCES[dim],
        ...(raw === null ? { pending: GENERATED_PENDING[dim] } : {}),
      }
    }
    dims.ease = {
      raw: null,
      normalized: null,
      unit: PROFILE_SCALES.ease.unit,
      source: '本期留空（用户 2026-11-12 裁决）',
      pending: '定义待定：交互扫描曲线平坦度 / 手填旋钮数 / 暂不提供',
    }
    rows.push({
      agentId,
      name: agent.name.zhCN || agent.name.en || agentId,
      rarity: agent.rarity,
      specialty: agent.specialty,
      dims,
    })
  }
  return rows.sort((a, b) => a.agentId.localeCompare(b.agentId))
}

// ========== 雷达几何（自绘 SVG，零图表库） ==========

export interface RadarCenter {
  cx: number
  cy: number
  /** 半径（100 分对应的像素/单位长度） */
  r: number
}

export interface RadarPoint {
  x: number
  y: number
}

/**
 * 第 index 条轴、归一化值 value（0~100）的坐标。
 *
 * 轴从 12 点方向起顺时针均分（`-PI/2` 起）：读者习惯「第一维在正上方」，
 * 且顺时针与图例/表列同序，不会出现「图上是顺时针、表是逆时针」的错位。
 * value 允许传 null（未生成）——调用方据此跳过该顶点而不是画到圆心。
 */
export function radarPoint(index: number, count: number, value: number, center: RadarCenter): RadarPoint {
  const angle = -Math.PI / 2 + (Math.PI * 2 * index) / Math.max(1, count)
  const radius = (center.r * Math.max(0, Math.min(100, value))) / 100
  return { x: center.cx + Math.cos(angle) * radius, y: center.cy + Math.sin(angle) * radius }
}

/** 轴端点（满值 100 的位置），画轴线与轴标签用 */
export function radarAxisEnd(index: number, count: number, center: RadarCenter): RadarPoint {
  return radarPoint(index, count, 100, center)
}

/** 刻度环的顶点数组（level = 25/50/75/100），画网格用 */
export function radarRing(level: number, count: number, center: RadarCenter): RadarPoint[] {
  const out: RadarPoint[] = []
  for (let i = 0; i < count; i++) out.push(radarPoint(i, count, level, center))
  return out
}

/** 点数组 → SVG polygon points 串（统一一位小数，避免长浮点噪声进 DOM） */
export function toPolygonPoints(points: readonly RadarPoint[]): string {
  return points.map((p) => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ')
}

/**
 * 一个角色的雷达折线点（**未生成的轴整条跳过**——不画到圆心）。
 *
 * 为什么要「跳过」而不是「画 0」：把缺数据的轴画成圆心 = 声称「这一维最弱」，
 * 与「还没有这一维」是两件事（三态纪律）。返回 `null` 表示该角色一根完整的轴都没有，
 * 调用方应显示「无数据」而不是画一个空心多边形。
 */
export function profilePolygon(
  row: AgentProfileRow,
  center: RadarCenter,
  dims: readonly AgentProfileDimension[] = AGENT_PROFILE_DIMENSIONS,
): RadarPoint[] | null {
  const points: RadarPoint[] = []
  let any = false
  for (let i = 0; i < dims.length; i++) {
    const value = row.dims[dims[i]].normalized
    if (value === null) continue
    any = true
    points.push(radarPoint(i, dims.length, value, center))
  }
  return any ? points : null
}

/** 有数据的维度数（页面用它显示「4/6 维已就绪」，也是单测的反空洞判据） */
export function readyDimensionCount(row: AgentProfileRow): number {
  return AGENT_PROFILE_DIMENSIONS.filter((d) => row.dims[d].normalized !== null).length
}
