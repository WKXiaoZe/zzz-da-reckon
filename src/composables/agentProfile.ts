/**
 * 代理人六维比较·原始读数层（2026-11-18 重做）。
 *
 * 页面不把不同单位的指标压成共同分数：倍率、属性区、环境增量、命座收益与抽卡价值回答的是
 * 不同问题，只允许在同一指标内对比。横条由当前所选者的最大原始值缩放，只作相对位置提示。
 *
 * 用户口径（2026-11-12）：除价值性价比轴外按 0 命 + 专武 1 精标准静态取值；环境轴按
 * 归档房间顶分队分别开关关卡 layerBuffs 取差；操作难度本期留空。四个引擎维度消费静态产物，
 * 页面不现场跑引擎。
 *
 * ## 六个维度各自的事实源（宁可留 null 也不编 0）
 *
 * | 维度 | 原始量 | 单位 | 来源 |
 * |---|---|---|---|
 * | 倍率 | 已录干净招式的秒均伤害倍率 | %/s | multiplierCoefficients（catalog 纯静态） |
 * | 属性 | 01 标准配装下的伤害属性区 | 分/100%倍率 | 引擎静态产物 |
 * | 环境 | 归档层 buff 的实际伤害增量 | % | 引擎差分静态产物 |
 * | 加金 | 逐级命座每万菲林收益均值 | %/万菲林 | cinemaUpliftCost 静态产物 |
 * | 操作 | 未定义 | — | 当前不评分 |
 * | 性价比 | 每卡本地窗口的每万菲林价值 | 分/万菲林 | pullPlanner 静态产物 |
 *
 * null 表示没有数据，0 表示确实测得 0。比较条不参与模型、不产生总分。
 */
import type { Agent, AgentSkills } from '@/types/catalog'
import {
  deriveCoefficientReport,
  isCleanVerticalType,
  type CoefficientReport,
} from '@/composables/multiplierCoefficients'

/** 六项指标及矩阵中的固定次序 */
export const AGENT_PROFILE_DIMENSIONS = [
  'multiplier',
  'attribute',
  'environment',
  'gold',
  'ease',
  'value',
] as const

export type AgentProfileDimension = (typeof AGENT_PROFILE_DIMENSIONS)[number]

export const DIMENSION_LABELS: Record<AgentProfileDimension, string> = {
  multiplier: '倍率',
  attribute: '属性区',
  environment: '环境增量',
  gold: '命座收益',
  ease: '操作难度',
  value: '抽卡性价比',
}

/** 每项显示自己的原始单位；不同单位之间不折算、不排名 */
export const DIMENSION_UNITS: Record<AgentProfileDimension, string> = {
  multiplier: '%/s',
  attribute: '分/100%倍率',
  environment: '%',
  gold: '%/万菲林',
  ease: '未定义',
  value: '分/万菲林',
}

// @fact ui:六维对比/价值性价比列 口径: value 原始值 = 每卡本地窗口（起点 = 该卡首 UP 日、其后 4 期、卡池只放这一张、免费池当队友、DC-LNS + VCG 反事实；分母 = 该卡在最优轨迹里实际花掉的菲林）=「买这张卡自己的档位值不值」，不是「一次 4 期规划跑全库」或「和别的卡抢预算谁更值」；实测覆盖 27/46 张可购卡 | 据 交接《规划器与六维图》§3.1 + 实测@2026-11-16（旧 n=2 → 新 n=27；与加金轴 Spearman −0.128）·复核@2026-12-02 | 验 src/composables/__tests__/agentProfile.test.ts | 锚 src/composables/agentProfile.ts#GENERATED_SOURCES + src/test/agentProfilesGen.ts#collectValuePerCard | 信 高
// ⟳复核: 期轴前移（出现 2024-12 之前的 defense 期）或 3.2~3.4 转正式版后，value 覆盖应与可购卡数同步上升——届时重跑生成器并重测覆盖 | 到期 2027-03-31

export interface DimensionReading {
  /** 原始量（null = 没有数据，不是 0） */
  raw: number | null
  unit: string
  /** 实际读数的来源；页面直接展示，不在 UI 层重算 */
  source: string
  /** 尚未生成 / 无法测量时说明缺失原因 */
  pending?: string
}

export interface AgentProfileRow {
  agentId: string
  name: string
  rarity: string
  specialty: string
  attribute: string
  dims: Record<AgentProfileDimension, DimensionReading>
}

/** 静态产物维度（倍率从 catalog 得出，操作难度未定义） */
export const GENERATED_DIMENSIONS = ['attribute', 'environment', 'gold', 'value'] as const
export type GeneratedDimension = (typeof GENERATED_DIMENSIONS)[number]

export interface AgentProfileFile {
  generatedAt: string
  note: string
  agents: Record<string, Partial<Record<GeneratedDimension, number | null>>>
}

/** 秒均倍率的源说明（页面直接印） */
export const MULTIPLIER_SOURCE = 'catalog 干净招式：sum(伤害倍率)/sum(动作时间)'

/** 秒均倍率 = 干净招式伤害总和 / 有效动作时间总和 */
export function multiplierRawOf(report: CoefficientReport, agentId: string): number | null {
  let damage = 0
  let time = 0
  for (const move of report.moves) {
    if (move.agentId !== agentId) continue
    if (!isCleanVerticalType(move.moveType)) continue
    if (move.t === null || move.t <= 0) continue
    const cell = move.cells.find((candidate) => candidate.rowId === 'damage')
    if (!cell || cell.dataGap) continue
    damage += cell.actual
    time += move.t
  }
  if (time <= 0) return null
  return damage / time
}

export const GENERATED_SOURCES: Record<GeneratedDimension, string> = {
  attribute: '引擎：01 标准配装下的伤害属性区（静态产物）',
  environment: '引擎差分：归档房间 layerBuffs 开关增量（静态产物）',
  gold: 'cinemaUpliftCost：逐级命座每万菲林收益（静态产物）',
  value: 'pullPlanner：每卡本地窗口每万菲林价值（静态产物）',
}

export const GENERATED_PENDING: Record<GeneratedDimension, string> = {
  attribute: '待生成：scripts/gen-agent-profiles.mjs（引擎求值）',
  environment: '待生成：scripts/gen-agent-profiles.mjs（引擎差分）',
  gold: '待生成：scripts/gen-agent-profiles.mjs（命座分析）',
  value: '待生成或不可测：每卡本地窗口内无期轴，或最优策略未购买该卡。',
}

export interface ComputeAgentProfileInput {
  agents: readonly Agent[]
  agentSkills: readonly AgentSkills[]
  /** 静态产物（缺省 = 只有倍率维有数，其余如实 null） */
  generated?: AgentProfileFile | null
  /** 只算这些 agentId（缺省 = 全部；队友专用角色在内部过滤） */
  agentIds?: readonly string[]
}

function isPlayable(agent: Agent): boolean {
  return !agent.isTeammateOnly
}

/** 组装原始读数；某项缺失不影响其它项 */
export function computeAgentProfiles(input: ComputeAgentProfileInput): AgentProfileRow[] {
  const report = deriveCoefficientReport([...input.agents], [...input.agentSkills])
  const want = input.agentIds ? new Set(input.agentIds) : null
  const generated = input.generated?.agents ?? {}
  const rows: AgentProfileRow[] = []

  for (const agent of input.agents) {
    if (!isPlayable(agent)) continue
    const agentId = String(agent.id)
    if (want && !want.has(agentId)) continue
    const values = generated[agentId] ?? {}
    const dims = {} as Record<AgentProfileDimension, DimensionReading>
    const multiplier = multiplierRawOf(report, agentId)
    dims.multiplier = {
      raw: multiplier,
      unit: DIMENSION_UNITS.multiplier,
      source: MULTIPLIER_SOURCE,
    }

    for (const dimension of GENERATED_DIMENSIONS) {
      const raw = values[dimension] ?? null
      dims[dimension] = {
        raw,
        unit: DIMENSION_UNITS[dimension],
        source: GENERATED_SOURCES[dimension],
        ...(raw === null ? { pending: GENERATED_PENDING[dimension] } : {}),
      }
    }

    dims.ease = {
      raw: null,
      unit: DIMENSION_UNITS.ease,
      source: '当前未定义，不评分、不排序',
      pending: '缺少统一、可验证的操作难度测量口径。',
    }

    rows.push({
      agentId,
      name: agent.name.zhCN || agent.name.en || agentId,
      rarity: agent.rarity,
      specialty: agent.specialty,
      attribute: agent.attribute,
      dims,
    })
  }

  return rows.sort((a, b) => a.agentId.localeCompare(b.agentId))
}

/**
 * 当前选择内的原始值比例，仅用于同一指标横条。它不是评分，选人变化时会变化。
 * 输入仅允许有限的非负原始值；缺值、零最大值和无效值均不画成非零条。
 */
export function relativeComparisonWidth(raw: number | null, maximum: number | null): number {
  if (raw === null || maximum === null || !Number.isFinite(raw) || !Number.isFinite(maximum)) return 0
  if (raw <= 0 || maximum <= 0) return 0
  return Math.max(0, Math.min(100, (raw / maximum) * 100))
}
