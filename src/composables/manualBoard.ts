/**
 * 人工记录板 · 数据模型与差异（纯逻辑，无 Vue / 无引擎依赖）。
 *
 * ## 它是什么（用户口径 2026-11-29）
 * 「加个人工记录板 tab，横轴是版本号，纵轴是 dps，其中有点有线：线 = 一个主C连接的不同版本的不同新队友
 *  加进来组成的新队伍；点 = 一个队伍在当前版本（队伍中最新角色的 up 版本）的 dps。其中的点的局外局内参数
 *  由我进行特殊调整并记录为初始值，也可以在此基础上修改然后画出新的点，但需要标注该图做了哪些修改。」
 *
 * 图表始终读取点上存储的 DPS 与偏差；点详情打开时才按该点的结构化 `scene` 在隔离场景重放并运行引擎。
 * 详情重放与点覆盖不会回写 UI store，也不会替换图表中的已存读数。此模块仍只定义记录板数据与纯逻辑。
 *
 * ## 三条建模决定（每条都是用户裁决，改动即口径变更）
 * ① **版本 = 队伍里最新成员的 UP 版本**：不是「记录时间」也不是「手填版本」。未知成员（未收录的四星 /
 *    测试服新号）返回 `null`，该点标「版本未知」而**不猜**位置——猜出来的 x 会让线走向假的方向。
 * ② **修改必须可画**：派生点只存 `derivedFrom`（基点点 id），**改了哪些参数由两侧 params 现算 diff**
 *    （`paramDiff`）。不另存一份「修改清单」——那份清单会和 params 漂移，而图上的标注必须与数据逐位一致。
 *    参数表之外的调整（换套装、特殊手法等）走 `adjustments` 自由文本，同样按行渲染。
 * ③ **线由主 C 分组**：同一 `mainAgentId` 的点按版本节点升序连成一条线。分叉不表达（用户选「按版本自动连」）：
 *    同版本多点会得到一段竖直线段，那是「同一版本内又换了一个队友」，不是画错。
 *
 * ## 为什么不复用 `teamTimeline` 的强度带
 * 那边是**引擎搜出来的**最优队包络（值由求值产生）；这里是**人记的**观测值（值由录入产生）。
 * 两者的数据来源、失效方式、与版本的关系都不同，共用一套数据结构会把「算的」与「记的」混成一份。
 *
 * @fact ui:人工记录板/数据口径 口径: 图表始终只展示人工记录的 DPS 与偏差；打开点详情才按 point.scene 在 withAnalysisScenario 隔离场景重放引擎，点覆盖不回写 UI store；点的 x = 队伍里最新成员的 UP 版本节点（未知则不猜）；派生点修改由 params 现算 diff | 据 用户@2026-11-29 第三轮 | 验 src/composables/__tests__/manualBoardScene.test.ts | 锚 src/composables/manualBoard.ts#pointSceneOf | 信 确认
 * ⟳复核: 若点详情不再按该点 scene 重放，或覆盖开始写回全局现场，复核这条数据口径 | 到期 2027-05-31
 */

import type { StunAxisPreset } from '@/data/stunAxisPresets'
import type { PointScene } from '@/types/configDelta'
import type { StackTraversalResult } from '@/core/stunAxisStack'
import type { SetupCode } from '@/utils/setupCode'
import type { PointOverride } from '@/types/pointOverride'
import type { MetricVector } from '@/composables/freeCompare/metrics'
import type { PointConstraintCheck } from '@/types/pointOverride'
import type { WorkbenchRoomSelection } from '@/composables/bossRoom'
import { normalizeVersionScenarioLines, type VersionScenarioLineConfig } from '@/composables/versionScenarioLineConfig'

export type ParamGroup = 'outOfCombat' | 'inCombat'

/** 参数分组（与全站「局外 / 局内」同义：局外 = 战斗前定死的输入，局内 = 战斗过程可调的杠杆） */
export const PARAM_GROUPS: readonly ParamGroup[] = ['outOfCombat', 'inCombat']

/** 分组展示名（唯一来源：页面与测试都读它，不各写一份） */
export const PARAM_GROUP_LABEL: Record<ParamGroup, string> = {
  outOfCombat: '局外',
  inCombat: '局内',
}

/** 一条参数：键 + 值（值用字符串：既有「56.5%」也有「6 次」这类带单位的量，不做数值化假设） */
export interface ParamEntry {
  group: ParamGroup
  key: string
  value: string
  unit: string
}

/** DPS 的来源（只在展示上区分：引擎算过一次 vs 手记） */
export type DpsSource = 'engine' | 'manual'

/**
 * 一个点的**失衡相关读数**（全部来自引擎的盖章字段，不新增计算路径）。
 *
 * 三段的分工（缺一不可，混起来会读错）：
 * · `poolDps` / `axisDps` —— 同一套夹具下「池口径」与「轴模式」的 DPS（轴模式加成 = 两者之比）
 * · `coverage` —— 时间覆盖率（池口径的 c̄；池模式假设伤害按时间均匀摊）
 * · `axisBaseCoverage` —— 轴模式的**基数加权**窗内占比（`core/stunVulnRow#stunBurstAggregateOf`）
 * · `perSlot` —— 各角色的 B 系数（角色属性，跨队伍可比）
 */
export interface StunProfile {
  /** 池口径 DPS（均匀出伤假设，参数与实际一致） */
  poolDps: number
  /** 轴模式 DPS（同一个轴、同一套参数） */
  axisDps: number
  /** 池口径的 c̄ = 时间覆盖率（0~1） */
  coverage: number
  /** 轴模式的基数加权窗内占比（0~1）；缺省 = 没测 */
  axisBaseCoverage?: number
  /** Boss 失衡易伤（`stunVuln`；木桩 1.5）。算加成预测用 */
  stunVuln: number
  /** 各角色的 B 系数（`角色名 → B`，按伤害占比从大到小） */
  perSlot: Array<{ agentId: string; name: string; b: number; share: number }>
  /**
   * **参数的上下限**（不是实测值）：用户口径 2026-11-29「弹刀也是不需要用实战数据，
   * 而是用难度曲线的上下限表示这里的上下限，中间值也许用一个适度的弹刀数」。
   *
   * 上下限的物理来源 = `core/bossAttackBudget`（全队池 `floor(非失衡/3)` + 单人 `floor(非失衡/4)`），
   * **与难度曲线 ①~④ 用的是同一个模块**，不另造一把尺。
   */
  bounds?: StunParamBounds
  /** 轴模式的轴从哪来（'engine' = 引擎自推；'preset' = 用户预设）。缺省 = 未记 */
  axisSource?: 'engine' | 'preset'
  /** 轴模式使用的固定轴/方案，随点存档；engine 与 preset 来源都不读取运行时当前选择 */
  axisPreset?: Pick<StunAxisPreset, 'id' | 'name' | 'team' | 'note' | 'axes' | 'plans'>
}

/**
 * 一个参数的三态：下限 / 中间值 / 上限。
 *
 * ⚠ **这三个数不是「实测了多少次」，而是「这个配置下合法范围是多少」**：
 * 下限恒 0（可以不打），上限由 boss 出手预算推导，中间值是「适度」假设（待更多数据定）。
 */
export interface StunParamRange {
  /** 参数名（弹刀 / 闪反 / 合轴率 …） */
  key: string
  unit: string
  min: number
  /** 「适度」中间值；缺省 = 还没定（页面显示「待定」，不拿平均值冒充） */
  mid?: number
  max: number
  /** 上限是怎么来的（一行，显示在 tooltip 里） */
  note?: string
}

/** 一组参数的上下限（挂在点上，随点走） */
export interface StunParamBounds {
  ranges: StunParamRange[]
}

/** 21Y 求值读数：所有指标与命中行均复用 FreeCompare 的 MetricVector。 */
export interface BoardEvaluation {
  metrics: MetricVector
  catalogGeneratedAt: string
  engineInstanceId: string
  environmentSummary: string
  declaredOnly: string[]
  checks: PointConstraintCheck[]
  coverageViolations: Array<{ id: string; message: string }>
}

/** 点位来源与差分来源；运行时场景始终完整，归档时才做 base 去重。 */
export interface ScenarioProvenance {
  sceneSource: 'current' | 'archive'
  slotCodes: Record<string, SetupCode>
  room: WorkbenchRoomSelection
  /** false=沿用原场景房间；true=显式应用Boss或dummy，缺省不得把旧点当木桩。 */
  roomApplied?: boolean
  catalogGeneratedAt: string
  engineInstanceId: string
  environmentSummary: string
  declaredOnly: string[]
  overrides: PointOverride[]
  origin?: { presetId?: string; phaseId?: string; cardIndex?: number | null; archiveId?: string }
}

/** 记录板上的一个点 = 一支队伍在某版本的一次读数 */
export interface BoardPoint {
  id: string
  /** 主 C（线的分组键） */
  mainAgentId: string
  /** 队友（不含主 C；顺序无关） */
  teammates: string[]
  /** 点的 x = 队伍里最新成员的 UP 版本节点 id（`VERSION_NODES.id`）；`''` = 版本未知 */
  versionNodeId: string
  /** 展示名（空 = 用成员拼） */
  label: string
  /** 队伍 DPS（录入读数） */
  dps: number
  /** 读数的偏差（±，与 dps 同单位；0 = 未记偏差） */
  dpsDeviation: number
  /** 可重放的完整计算现场；图表不读取其计算结果，只在打开详情时使用 */
  scene?: PointScene
  /** 独立池模拟现场；仅实战轴点需要与 scene 分开。缺省沿用 scene 并清除轴。 */
  poolScene?: PointScene
  /** 多场景图表可选稳定 id；旧点缺省由数据 adapter 确定性生成。 */
  scenarioId?: string
  /** 最近一次通过完整求值入口生成的 21Y 与约束读数。 */
  evaluation?: BoardEvaluation
  /** 生成该现场的可复放来源链。 */
  provenance?: ScenarioProvenance
  /** 本点首次记录的整体口径说明（UPD 版本、防御、次数来源…）；新建派生点时自动抄自基点 */
  params: ParamEntry[]
  /** 相对基点做过的、参数表表达不了的调整（一条一行） */
  adjustments: string[]
  /** 派生自哪个点（`null` = 初始点；基点被删后仍保留 id，diff 显示为「基点已删除」） */
  derivedFrom: string | null
  note: string
  createdAt: string
  dpsSource: DpsSource
  /**
   * **失衡爆发能力读数**（可选；只对「引擎算过一次」的点填）。
   *
   * 用户口径（2026-11-29）：「这个队伍爆发能力可以乘一个失衡易伤之类的系数，得到轴模式和非轴近似的比值」。
   * 口径与算式单源 = `core/stunVulnRow#stunBurstCapacityOf`（B = c̄_轴 / c̄_池，**基数加权**）。
   * 缺省 = 没测过（页面不画这一栏，不当 0）。
   */
  stunProfile?: StunProfile
  /**
   * 成员头像（agentId → 图片地址；可选）。数据侧配了就画头像，没配就画属性色首字圆点。
   * ⚠ 仓库目前几乎没角色图（catalog 66 个角色只有 1 条带 images）⇒ 这必须是**可选**字段，
   * 缺图不是错误，不能拿占位图冒充。
   */
  avatars?: Record<string, string>
}

/** 池模式现场：显式清掉轴状态，绝不与轴视图共用一次重放或覆盖注册结果。 */
export function pointPoolSceneOf(point: Pick<BoardPoint, 'scene' | 'poolScene'>): PointScene | undefined {
  const scene = point.poolScene ?? point.scene
  if (!scene) return undefined
  return {
    base: scene.base,
    delta: { ...scene.delta, stunAxes: [], stunAxisPlans: [], useStunAxis: false },
  }
}

/**
 * 轴模式现场：同一 base/delta 上叠加**随点存档**的轴；axisSource='engine' 也不例外。
 * 不读取用户当前预设；缺轴或轴内容为空时拒绝重放，不拿池结果冒充轴结果。
 */
export function pointAxisSceneOf(point: Pick<BoardPoint, 'scene' | 'stunProfile'>): PointScene | undefined {
  const source = point.scene
  const preset = point.stunProfile?.axisPreset
  if (!source || !preset) return undefined
  const scene: PointScene = {
    base: source.base,
    delta: { ...source.delta, stunAxes: [], stunAxisPlans: [], useStunAxis: false },
  }
  const plans = preset.plans?.length ? preset.plans : []
  const axes = plans.length ? [] : (preset.axes ?? [])
  if (plans.length === 0 && axes.length === 0) return undefined
  return {
    base: scene.base,
    delta: { ...scene.delta, stunAxes: axes, stunAxisPlans: plans, useStunAxis: true },
  }
}

/**
 * 兼容入口：用户预设点沿用轴重放；引擎轴点默认仍是主 point.dps 对应的池模式。
 * 详情的池/轴双视图必须分别调 pointPoolSceneOf / pointAxisSceneOf。
 */
export function pointSceneOf(point: Pick<BoardPoint, 'scene' | 'stunProfile'>): PointScene | undefined {
  return point.stunProfile?.axisSource === 'preset' ? pointAxisSceneOf(point) : pointPoolSceneOf(point)
}

/** 记录板存档（版本号 + 点集合；导出/导入走同一形状） */
export interface BoardState {
  schemaVersion: number
  points: BoardPoint[]
  /** P5 可选持续线配置；缺省字段保持既有 v3/v1 序列化逐位兼容。 */
  versionLines?: VersionScenarioLineConfig[]
}

/** 当前 schema 版本。改结构 ⇒ +1 并在 `normalizeBoardState` 里补迁移。 */
export const BOARD_SCHEMA_VERSION = 3

export function emptyBoardState(): BoardState {
  return { schemaVersion: BOARD_SCHEMA_VERSION, points: [] }
}

export interface SerializedSceneRef {
  baseRef: string
  delta: PointScene['delta']
}
export interface SerializedBoardState {
  schemaVersion: 3
  bases: Record<string, Record<string, unknown>>
  points: Array<Omit<BoardPoint, 'scene' | 'poolScene'> & { scene?: SerializedSceneRef; poolScene?: SerializedSceneRef }>
  versionLines?: VersionScenarioLineConfig[]
}
function cloneBoardValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(item => cloneBoardValue(item)) as T
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value as Record<string, unknown>)) out[key] = cloneBoardValue((value as Record<string, unknown>)[key])
  return out as T
}
function stableSceneJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableSceneJson).join(',')}]`
  if (typeof value === 'object' && value !== null) return `{${Object.keys(value as Record<string, unknown>).sort().map(key => `${JSON.stringify(key)}:${stableSceneJson((value as Record<string, unknown>)[key])}`).join(',')}}`
  return JSON.stringify(value) ?? 'null'
}
function sceneBaseHash(text: string): string {
  let a = 0x811c9dc5
  let b = 0x9e3779b9
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0
  }
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`
}
export function serializeBoardState(state: BoardState): SerializedBoardState {
  const bases: SerializedBoardState['bases'] = {}
  const byJson = new Map<string, string>()
  const refJson = new Map<string, string>()
  const sceneRef = (scene: PointScene | undefined): SerializedSceneRef | undefined => {
    if (!scene) return undefined
    const json = stableSceneJson(scene.base)
    let ref = byJson.get(json)
    if (!ref) {
      const stem = sceneBaseHash(json)
      ref = stem
      for (let n = 2; refJson.has(ref) && refJson.get(ref) !== json; n++) ref = `${stem}-${n}`
      byJson.set(json, ref)
      refJson.set(ref, json)
      bases[ref] = cloneBoardValue(scene.base)
    }
    return { baseRef: ref, delta: cloneBoardValue(scene.delta) }
  }
  return { schemaVersion: 3, bases, points: state.points.map(point => {
    const { scene, poolScene, ...rest } = point
    const serializedScene = sceneRef(scene)
    const serializedPoolScene = sceneRef(poolScene)
    return { ...cloneBoardValue(rest), ...(serializedScene ? { scene: serializedScene } : {}), ...(serializedPoolScene ? { poolScene: serializedPoolScene } : {}) }
  }), ...(state.versionLines !== undefined ? { versionLines: cloneBoardValue(state.versionLines) } : {}) }
}
export function cloneBoardPoint(point: BoardPoint): BoardPoint { return cloneBoardValue(point) }

/** 一个点用到的全部成员（主 C 在前，便于展示与判重） */
export function membersOf(p: Pick<BoardPoint, 'mainAgentId' | 'teammates'>): string[] {
  return [p.mainAgentId, ...p.teammates]
}

/** 队伍身份 = 成员集合（顺序无关），与全站「成员集合才是队伍身份」一致 */
export function pointTeamKey(p: Pick<BoardPoint, 'mainAgentId' | 'teammates'>): string {
  return [...membersOf(p)].sort().join(',')
}

/** 取某分组下的参数（保持录入顺序；同 key 只取第一条——重复键是录入错误，不静默取后者） */
export function paramsInGroup(params: ReadonlyArray<ParamEntry>, group: ParamGroup): ParamEntry[] {
  const seen = new Set<string>()
  const out: ParamEntry[] = []
  for (const e of params) {
    if (e.group !== group) continue
    if (seen.has(e.key)) continue
    seen.add(e.key)
    out.push(e)
  }
  return out
}

/** 一条参数差异（diff 的行） */
export interface ParamDiffRow {
  group: ParamGroup
  key: string
  /** `undefined` = 基点没有这一项（本点新增） */
  before: string | undefined
  /** `undefined` = 本点删掉了这一项 */
  after: string | undefined
  unit: string
}

/** 参数行 → 对齐键（分组 + 键；用可读分隔符，别塞控制字符进源码） */
function paramKeyOf(e: ParamEntry): string {
  return e.group + '::' + e.key
}

/**
 * 派生点相对基点的参数差异（按「分组 + 键」对齐，保持基点的录入顺序，新增项排在后面）。
 *
 * 只比 `key/value/unit` 三项：`unit` 变了（「次数」→「秒」）必须报出来，否则同值不同量会被当成没改。
 * 空差异 = 没改参数（此时派生点与基点只差读数），页面据此不画「修改」标记。
 */
export function paramDiff(
  base: ReadonlyArray<ParamEntry>,
  current: ReadonlyArray<ParamEntry>,
): ParamDiffRow[] {
  const cur = new Map<string, ParamEntry>()
  for (const e of current) if (!cur.has(paramKeyOf(e))) cur.set(paramKeyOf(e), e)
  const baseKeys = new Set<string>()
  const out: ParamDiffRow[] = []
  for (const b of base) {
    const k = paramKeyOf(b)
    if (baseKeys.has(k)) continue
    baseKeys.add(k)
    const a = cur.get(k)
    if (!a) {
      out.push({ group: b.group, key: b.key, before: b.value, after: undefined, unit: b.unit })
      continue
    }
    if (a.value !== b.value || a.unit !== b.unit) {
      out.push({ group: b.group, key: b.key, before: b.value, after: a.value, unit: a.unit })
    }
  }
  for (const a of current) {
    const k = paramKeyOf(a)
    if (baseKeys.has(k)) continue
    baseKeys.add(k)
    out.push({ group: a.group, key: a.key, before: undefined, after: a.value, unit: a.unit })
  }
  return out
}

/** 差异行 → 一行字（图上标注 / 明细表 / 导出共用同一措辞） */
export function diffRowText(row: ParamDiffRow): string {
  const unit = row.unit ? ' ' + row.unit : ''
  if (row.before === undefined) return '+' + row.key + ' = ' + String(row.after) + unit
  if (row.after === undefined) return '-' + row.key + '（原 ' + row.before + unit + '）'
  return row.key + ': ' + row.before + unit + ' → ' + String(row.after) + unit
}

/**
 * 「支配」关系：一个点 A **覆盖**点 B ⇔ A 更早（版本节点更靠前）且 A 的 DPS 不低于 B。
 *
 * 用户口径（2026-11-29）：「表达一个点右下角区域被覆盖的，更晚更低伤害的点不如这个左上角的点」。
 * 即图上以 A 为左上角的那个矩形区域（更晚 × 更低）都已经被 A 证明过了，B 落在里面就没有信息量。
 *
 * 口径要点：
 * ① **同主 C 内比较**：不同主 C 是不同构筑路线，「A 比 B 强」不构成覆盖关系。
 * ② **同版本不算更早**：同版本同 DPS 的两个读数不是互相覆盖（它们是并列观测）。
 * ③ 版本未知的点不参与（没有 x 就没有「更晚」）。
 * ④ 用 `dps` 主值比较，不掺偏差——偏差是读数不确定度，不是强度差。
 */
export function coveringPointOf(
  target: BoardPoint,
  siblings: ReadonlyArray<BoardPoint>,
  axis: ReleaseAxis,
): BoardPoint | null {
  const tIdx = target.versionNodeId ? axis.nodeIndexOf(target.versionNodeId) : -1
  if (tIdx < 0) return null
  let best: BoardPoint | null = null
  let bestIdx = Number.NEGATIVE_INFINITY
  let bestDps = Number.NEGATIVE_INFINITY
  for (const other of siblings) {
    if (other.id === target.id) continue
    // 跨主 C 不构成覆盖（不同构筑路线）：调用方传全量点也不会误判
    if (other.mainAgentId !== target.mainAgentId) continue
    const oIdx = other.versionNodeId ? axis.nodeIndexOf(other.versionNodeId) : -1
    if (oIdx < 0 || oIdx >= tIdx) continue
    if (other.dps < target.dps) continue
    // 最近的那个「更早且更高」更有说服力（同样覆盖，越靠近目标越好解释）
    if (oIdx > bestIdx || (oIdx === bestIdx && other.dps > bestDps)) {
      best = other
      bestIdx = oIdx
      bestDps = other.dps
    }
  }
  return best
}

/** 每个点各自被哪个点覆盖（只在同主 C 内算；没被覆盖的不出现在结果里） */
export function coveredPointIds(
  points: ReadonlyArray<BoardPoint>,
  axis: ReleaseAxis,
): Map<string, string> {
  const byMain = new Map<string, BoardPoint[]>()
  for (const p of points) {
    const list = byMain.get(p.mainAgentId)
    if (list) list.push(p)
    else byMain.set(p.mainAgentId, [p])
  }
  const out = new Map<string, string>()
  for (const siblings of byMain.values()) {
    for (const p of siblings) {
      const cover = coveringPointOf(p, siblings, axis)
      if (cover) out.set(p.id, cover.id)
    }
  }
  return out
}

/**
 * 斩杀线：一局要打死 Boss，需要的**最低 DPS** = 总血量 ÷ 战斗时间。
 * 「斩杀线视角」= 图上多一条横线，线上方 = 这支队伍在这套参数下打得死。
 * 有效时间与引擎同源口径（战斗时间，不扣无敌时间——记录板不重复引擎的扣减规则，
 * 这里只做「够不够」的粗判；页面上明写这是参考线而不是引擎结论）。
 */
export function killLineDpsOf(hp: number, battleTime: number): number | null {
  if (!(hp > 0) || !(battleTime > 0)) return null
  return hp / battleTime
}

/** 版本轴查询注入（`data/versionTimeline` 的口子在 chart 模块，本模块只吃函数） */
export interface ReleaseAxis {
  /** 版本节点 id → 有序下标；未知返回 -1 */
  nodeIndexOf: (nodeId: string) => number
  /** 角色 agentId → 实装版本节点 id；未知返回 null */
  releaseNodeOf: (agentId: string) => string | null
}

/**
 * 队伍里**最新实装**成员的版本节点：取各成员实装节点的最大下标；未知成员不参与。
 * 全未知 ⇒ `null`（点标「版本未知」，不猜位置）。
 */
export function latestReleaseNodeOf(agentIds: ReadonlyArray<string>, axis: ReleaseAxis): string | null {
  let best: string | null = null
  let bestIdx = -1
  for (const id of agentIds) {
    const node = axis.releaseNodeOf(id)
    if (!node) continue
    const idx = axis.nodeIndexOf(node)
    if (idx < 0) continue
    if (idx > bestIdx) {
      bestIdx = idx
      best = node
    }
  }
  return best
}

/** 按主 C 分组后的一条线（`points` 已按版本升序） */
export interface BoardLine {
  mainAgentId: string
  points: BoardPoint[]
}

/** 版本排序键：节点下标；未知版本排最后（同未知按 dps 升序，稳定且可解释） */
function sortOrderOf(p: BoardPoint, axis: ReleaseAxis): [number, number, string] {
  const idx = p.versionNodeId ? axis.nodeIndexOf(p.versionNodeId) : -1
  return [idx < 0 ? Number.MAX_SAFE_INTEGER : idx, p.dps, p.id]
}

/**
 * 按主 C 分组并按版本升序（线 = 同一主 C 的演变）。
 * 组顺序 = 主 C 首次出现的顺序（页面据此取色，同屏顺序稳定）。
 */
export function groupByMain(points: ReadonlyArray<BoardPoint>, axis: ReleaseAxis): BoardLine[] {
  const order: string[] = []
  const map = new Map<string, BoardPoint[]>()
  for (const p of points) {
    let list = map.get(p.mainAgentId)
    if (!list) {
      list = []
      map.set(p.mainAgentId, list)
      order.push(p.mainAgentId)
    }
    list.push(p)
  }
  return order.map(mainAgentId => ({
    mainAgentId,
    points: [...(map.get(mainAgentId) ?? [])].sort((a, b) => {
      const [ai, ad, aid] = sortOrderOf(a, axis)
      const [bi, bd, bid] = sortOrderOf(b, axis)
      if (ai !== bi) return ai - bi
      if (ad !== bd) return ad - bd
      return aid < bid ? -1 : aid > bid ? 1 : 0
    }),
  }))
}

// ---------------------------------------------------------------- 存档解析

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function strList(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map(x => x.trim())
}

function pointSceneValue(v: unknown, bases: Record<string, unknown> = {}): PointScene | undefined {
  if (!isRecord(v) || !isRecord(v.delta)) return undefined
  if (isRecord(v.base)) return { base: v.base, delta: v.delta }
  if (typeof v.baseRef === 'string' && isRecord(bases[v.baseRef])) return { base: bases[v.baseRef] as Record<string, unknown>, delta: v.delta }
  return undefined
}
function evaluationValue(v: unknown): BoardEvaluation | undefined {
  if (!isRecord(v) || !isRecord(v.metrics)) return undefined
  return cloneBoardValue(v) as unknown as BoardEvaluation
}
function provenanceValue(v: unknown): ScenarioProvenance | undefined {
  if (!isRecord(v) || (v.sceneSource !== 'current' && v.sceneSource !== 'archive') || !isRecord(v.room)) return undefined
  return cloneBoardValue(v) as unknown as ScenarioProvenance
}

function axisPresetValue(v: unknown): StunProfile['axisPreset'] {
  if (!isRecord(v)) return undefined
  const id = str(v.id).trim()
  const name = str(v.name).trim()
  const team = Array.isArray(v.team) && v.team.length === 3 && v.team.every(x => typeof x === 'string')
    ? v.team as StunAxisPreset['team']
    : undefined
  const axes = Array.isArray(v.axes) ? v.axes as NonNullable<StunAxisPreset['axes']> : undefined
  const plans = Array.isArray(v.plans) ? v.plans as NonNullable<StunAxisPreset['plans']> : undefined
  if (!id || !name || !team || (!axes?.length && !plans?.length)) return undefined
  return { id, name, team, ...(str(v.note).trim() ? { note: str(v.note) } : {}), ...(axes ? { axes } : {}), ...(plans ? { plans } : {}) }
}

/** 头像表：只收非空字符串；一条都没有 ⇒ undefined（不写空对象，导出往返才稳定） */
function avatarMap(v: unknown): Record<string, string> | undefined {
  if (!isRecord(v)) return undefined
  const out: Record<string, string> = {}
  for (const [key, val] of Object.entries(v)) {
    const id = key.trim()
    const url = str(val).trim()
    if (id && url) out[id] = url
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function paramList(v: unknown): ParamEntry[] {
  if (!Array.isArray(v)) return []
  const out: ParamEntry[] = []
  for (const raw of v) {
    if (!isRecord(raw)) continue
    const group: ParamGroup = raw.group === 'inCombat' ? 'inCombat' : 'outOfCombat'
    const key = str(raw.key).trim()
    if (!key) continue
    out.push({ group, key, value: str(raw.value), unit: str(raw.unit).trim() })
  }
  return out
}

/**
 * 存档解析 = **幂等投影**（非法项丢弃、数值钳位、顺序无关的字段规范化）。
 * 不「尽量保留」：导出→导入往返必须逐字节相同，否则同一份记录每导入一次就变一次。
 */
/**
 * 解析一个点的 `stunProfile`（非法输入返回 null = 当作没填，不造 0）。
 *
 * 判据：`poolDps > 0` 且 `coverage ∈ (0,1]` 才认——两个都是算 B 的分母，缺一个就算不出来。
 * `perSlot` 逐项过滤（只留 b > 0 的），空数组是合法值（只测了队伍级）。
 */
export function stunProfileOf(raw: unknown): StunProfile | null {
  if (!isRecord(raw)) return null
  const poolDps = Math.max(0, num(raw.poolDps))
  const coverage = num(raw.coverage)
  if (!(poolDps > 0) || !(coverage > 0)) return null
  const perSlot: StunProfile['perSlot'] = []
  if (Array.isArray(raw.perSlot)) {
    for (const e of raw.perSlot) {
      if (!isRecord(e)) continue
      const agentId = str(e.agentId).trim()
      const b = num(e.b)
      if (!agentId || !(b > 0)) continue
      perSlot.push({ agentId, name: str(e.name).trim(), b, share: Math.max(0, num(e.share)) })
    }
  }
  perSlot.sort((a, b) => b.share - a.share)
  const axisBaseCoverage = num(raw.axisBaseCoverage)
  const bounds = boundsOf(raw.bounds)
  return {
    poolDps,
    axisDps: Math.max(0, num(raw.axisDps)),
    coverage: Math.min(1, coverage),
    ...(axisBaseCoverage > 0 ? { axisBaseCoverage: Math.min(1, axisBaseCoverage) } : {}),
    stunVuln: num(raw.stunVuln) > 0 ? num(raw.stunVuln) : 1.5,
    perSlot,
    ...(bounds ? { bounds } : {}),
    ...(raw.axisSource === 'engine' || raw.axisSource === 'preset' ? { axisSource: raw.axisSource } : {}),
    ...(axisPresetValue(raw.axisPreset) ? { axisPreset: axisPresetValue(raw.axisPreset) } : {}),
  }
}

/**
 * 解析参数上下限。`max < min` 的项丢掉（那一定是录错了，不静默翻过来）；
 * `mid` 越界钳回 `[min, max]`。全空 ⇒ null（页面不画那一栏）。
 */
export function boundsOf(raw: unknown): StunParamBounds | null {
  if (!isRecord(raw) || !Array.isArray(raw.ranges)) return null
  const ranges: StunParamRange[] = []
  for (const e of raw.ranges) {
    if (!isRecord(e)) continue
    const key = str(e.key).trim()
    if (!key) continue
    const min = num(e.min)
    const max = num(e.max)
    if (max < min) continue
    const rawMid = num(e.mid, Number.NaN)
    const mid = Number.isFinite(rawMid) ? Math.min(max, Math.max(min, rawMid)) : undefined
    ranges.push({
      key, unit: str(e.unit), min, ...(mid === undefined ? {} : { mid }), max,
      ...(str(e.note).trim() ? { note: str(e.note) } : {}),
    })
  }
  return ranges.length > 0 ? { ranges } : null
}

export function normalizeBoardState(raw: unknown): BoardState {
  if (!isRecord(raw) || !Array.isArray(raw.points)) return emptyBoardState()
  if (typeof raw.schemaVersion === 'number' && ![1, 2, 3].includes(raw.schemaVersion)) return emptyBoardState()
  const bases = raw.schemaVersion === 3 && isRecord(raw.bases) ? raw.bases : {}
  const points: BoardPoint[] = []
  const seen = new Set<string>()
  for (const item of raw.points) {
    if (!isRecord(item)) continue
    const id = str(item.id).trim()
    const mainAgentId = str(item.mainAgentId).trim()
    if (!id || !mainAgentId || seen.has(id)) continue
    seen.add(id)
    points.push({
      id,
      mainAgentId,
      teammates: strList(item.teammates).filter(t => t !== mainAgentId),
      versionNodeId: str(item.versionNodeId).trim(),
      label: str(item.label).trim(),
      dps: Math.max(0, num(item.dps)),
      dpsDeviation: Math.max(0, num(item.dpsDeviation)),
      ...(pointSceneValue(item.scene, bases) ? { scene: pointSceneValue(item.scene, bases) } : {}),
      ...(pointSceneValue(item.poolScene, bases) ? { poolScene: pointSceneValue(item.poolScene, bases) } : {}),
      ...(str(item.scenarioId).trim() ? { scenarioId: str(item.scenarioId).trim() } : {}),
      ...(evaluationValue(item.evaluation) ? { evaluation: evaluationValue(item.evaluation) } : {}),
      ...(provenanceValue(item.provenance) ? { provenance: provenanceValue(item.provenance) } : {}),
      params: paramList(item.params),
      adjustments: strList(item.adjustments),
      derivedFrom: str(item.derivedFrom).trim() || null,
      note: str(item.note),
      createdAt: str(item.createdAt),
      dpsSource: item.dpsSource === 'engine' ? 'engine' : 'manual',
      ...(avatarMap(item.avatars) ? { avatars: avatarMap(item.avatars) } : {}),
      ...(stunProfileOf(item.stunProfile) ? { stunProfile: stunProfileOf(item.stunProfile) as StunProfile } : {}),
    })
  }
  const versionLines = normalizeVersionScenarioLines(raw.versionLines)
  return {
    schemaVersion: BOARD_SCHEMA_VERSION,
    points,
    ...(Object.prototype.hasOwnProperty.call(raw, 'versionLines') ? { versionLines } : {}),
  }
}

/**
 * **轴模式加成**（B 系数与预测比）。算式单源 = `core/stunVulnRow`，本函数只做展示层的组装。
 *
 * 返回三件事，页面**必须分开显示**（混起来会读错）：
 * · `capacity` —— B = c̄轴 / c̄池（1.0 = 排轴无收益；>1 = 有储能）
 * · `uplift`   —— 轴/非轴总伤比（含易伤层 + 基数层）
 * · `upliftFromCoverage` —— 只算易伤那一层（与实测的差 = 次数变化）
 */
export interface StunBonusReadout {
  capacity: number
  uplift: number
  upliftFromCoverage: number
  /** 最多再加多少（c̄ 顶到 1.0 时）；用于判断「还有多少空间」 */
  ceiling: number
}

export function stunBonusOf(p: StunProfile): StunBonusReadout {
  const axisCoverage = p.axisBaseCoverage !== undefined ? p.axisBaseCoverage : p.coverage
  const span = Math.max(0, p.stunVuln - 1)
  const upliftFromCoverage = (1 + axisCoverage * span) / (1 + p.coverage * span)
  const ceiling = 1 + span
  const capacity = p.coverage > 0 ? axisCoverage / p.coverage : 1
  const uplift = p.poolDps > 0 ? p.axisDps / p.poolDps : upliftFromCoverage
  return { capacity, uplift, upliftFromCoverage, ceiling }
}

export interface AxisBlockReplayRow {
  window: number
  actionIndex: number
  slot: number
  moveId: string
  declaredStartTime: number
  requestedCount: number
  executedCount: number
  actualStartTimes: number[]
  skippedReasons: Array<StackTraversalResult['skipped'][number]['reason']>
  status: 'zero' | 'executed' | 'partial' | 'skipped' | 'missing'
}

/**
 * 随点固定轴逐块 ↔ 引擎 sequence/skipped。只重排引擎已产出的记录，不重算门控。
 * 同窗同招重复块按声明序与执行序配对；count>1 的块消费对应数量的 sequence 项。
 */
export function axisBlockReplayRows(
  preset: NonNullable<StunProfile['axisPreset']> | undefined,
  stack: Pick<StackTraversalResult, 'sequence' | 'skipped'> | null | undefined,
): AxisBlockReplayRow[] {
  const rows: AxisBlockReplayRow[] = []
  let windowOffset = 0
  for (const axis of preset?.axes ?? []) {
    const repetitions = Math.max(0, Math.floor(axis.count ?? 1))
    for (let repeat = 0; repeat < repetitions; repeat++) {
      const window = windowOffset + repeat + 1
      axis.actions.forEach((action, actionIndex) => rows.push({
        window, actionIndex, slot: action.slot, moveId: action.moveId,
        declaredStartTime: action.startTime ?? 0, requestedCount: action.count,
        executedCount: 0, actualStartTimes: [], skippedReasons: [], status: 'missing',
      }))
    }
    windowOffset += repetitions
  }
  const groups = new Map<string, AxisBlockReplayRow[]>()
  for (const row of rows) {
    const key = row.window + ':' + row.slot + ':' + row.moveId
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }
  for (const [key, group] of groups) {
    const sequence = (stack?.sequence ?? []).filter(item => key === item.window + ':' + item.slot + ':' + item.moveId)
    const skipped = (stack?.skipped ?? []).filter(item => key === item.window + ':' + item.slot + ':' + item.moveId)
    let sequenceCursor = 0
    let skipCursor = 0
    for (const row of group) {
      const expected = Math.max(0, Math.ceil(row.requestedCount))
      const executed = sequence.slice(sequenceCursor, sequenceCursor + expected)
      sequenceCursor += executed.length
      row.executedCount = executed.reduce((sum, item) => sum + item.count, 0)
      row.actualStartTimes = executed.map(item => item.startTime)
      const skippedCount = Math.min(expected - executed.length, skipped.length - skipCursor)
      row.skippedReasons = skipped.slice(skipCursor, skipCursor + skippedCount).map(item => item.reason)
      skipCursor += skippedCount
      row.status = expected === 0 ? 'zero'
        : row.executedCount > 0 && skippedCount > 0 ? 'partial'
          : skippedCount === expected ? 'skipped'
            : row.executedCount > 0 ? 'executed' : 'missing'
    }
  }
  return rows
}

/** 序列化（导出文件；解析→序列化→解析 幂等是判据）。保留既有字符串契约。 */
export function serializeBoard(state: BoardState): string {
  return JSON.stringify(serializeBoardState(state), null, 2)
}
