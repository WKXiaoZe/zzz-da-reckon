/**
 * 人工记录板 · 图表几何（纯计算，不碰 Vue / 引擎 / store）。
 *
 * 图型：x = **版本节点全序**（复用 `data/versionTimeline` 的 37 个节点 + `versionChartGeometry#versionXOf`，
 * 与时间图表页的版本轴**同一把尺**）；y = 队伍 DPS。
 *
 * ## 口径（每条都在页面上有可见后果）
 * ① **点 = 一个队伍的一次读数**：圆心 = DPS，上下须 = `± dpsDeviation`（偏差，用户口径「像 ai 榜单一样
 *    只展示值和偏差」）。偏差为 0 时不画须，也不把「没记偏差」画成「偏差为 0」以外的样子。
 * ② **线 = 同一主 C 的版本序**：分组在 `manualBoard#groupByMain`（那边只管数据，这边只管像素）。
 *    同版本同主 C 的多个点会重叠 ⇒ 按到达顺序左右错开 12px（与 Chart 3/7 同族手法），
 *    否则「同一版本又换了一个队友」会被画成一个点、用户以为少录了。
 * ③ **y 轴贴合可见范围**（±8% 边距 + 1/2/5 优美步长），**不强制 0 起底**：本图是同强度队伍的横向比较，
 *    0 起底会把 90k vs 100k 压成一条平线（Chart 7 的伤害对比同此口径，见 `versionChartGeometry`）。
 * ④ **版本未知的点不画**：`versionNodeId` 为空或不在 `VERSION_NODES` 里的点进 `unknownVersion`，
 *    页面单列出来。猜一个 x 位等于给用户一条假的趋势线。
 * ⑤ **版本带**只在「有数据的版本」上画（浅色竖带）：版本轴有 37 个节点，若在每个节点都画带，
 *    整张图会变成条纹底噪；只在有样本的版本上标出「这里有一批记录」，扫视时能定位。
 */
import { VERSION_NODES, nodeIndexOf, releaseNodeOf } from '@/data/versionTimeline'
import { niceStep, versionXOf, versionXTicksOf } from './versionChartGeometry'
import type { PlotBox } from './hpRatioAxis'
import { coveredPointIds, latestReleaseNodeOf, membersOf, type BoardLine, type BoardPoint, type ReleaseAxis } from './manualBoard'

export interface ManualBoardLayout extends PlotBox {
  padL: number
  padR: number
  padT: number
  padB: number
  plotW: number
  /** 绘图区底边 y（= padT + plotH） */
  bottom: number
}

export const MANUAL_BOARD_LAYOUT: Omit<ManualBoardLayout, 'plotW' | 'bottom'> = {
  padL: 62,
  padR: 20,
  padT: 18,
  padB: 40,
  plotH: 340,
}

export interface BoardYAxis {
  min: number
  max: number
  step: number
  /** 网格线数值（升序） */
  ticks: number[]
}

/**
 * y 轴范围：贴合 `values`（已含 ± 偏差的上下沿）并留 8% 边距，向两侧取整到优美步长。
 * 退化（只有一个值或全部相同）时向两侧撑开一个步长，避免除零与「所有点压在一条线上」。
 */
export function boardYAxisOf(values: ReadonlyArray<number>): BoardYAxis {
  const vals = values.filter(v => Number.isFinite(v))
  if (vals.length === 0) return { min: 0, max: 1, step: 1, ticks: [0, 1] }
  let low = Math.min(...vals)
  let high = Math.max(...vals)
  if (high - low < 1e-9) {
    const pad = Math.max(Math.abs(high) * 0.1, 1)
    low -= pad
    high += pad
  }
  const margin = (high - low) * 0.08
  const step = niceStep(Math.max((high - low + margin * 2) / 5, 1e-6))
  const min = Math.floor((low - margin) / step) * step
  const max = Math.ceil((high + margin) / step) * step
  const ticks: number[] = []
  for (let v = min; v <= max + step * 1e-9; v += step) ticks.push(Number(v.toFixed(6)))
  return { min, max, step, ticks }
}

/** DPS 值 → y 像素（min 贴底、max 贴顶） */
export function boardYOf(v: number, axis: BoardYAxis, box: PlotBox): number {
  const span = axis.max - axis.min
  if (!(span > 0)) return box.padT + box.plotH / 2
  return box.padT + box.plotH - ((v - axis.min) / span) * box.plotH
}

/** 头像组的 SVG 落点，以及是否整体翻到点的左侧。 */
interface AvatarAnchor {
  x: number
  y: number
  flip: boolean
}

/** 图上画出来的一个点 */
export interface PlottedPoint {
  point: BoardPoint
  x: number
  y: number
  /** 偏差下沿（y 更大 = 更低）；无偏差时为 `null` */
  devLow: number | null
  /** 偏差上沿 */
  devHigh: number | null
  /** 是否派生点（有基点 ⇒ 页面上画菱形并标「做了哪些修改」） */
  derived: boolean
  /** 覆盖本点的点 id（同主 C 内更早且 DPS 不低于本点；`null` = 没被覆盖） */
  coveredById: string | null
  /** 队伍三人（主 C 在前）的头像槽：`src` 为 null = 缺图，页面画首字圆点 */
  avatars: AvatarSlot[]
  /** 头像组的落点（SVG 坐标；已排好左右避让）。页面只管画，不再自己算位置 */
  avatarAnchor: AvatarAnchor
}

/** 点旁的小头像槽（缺图回落首字圆点，不留空白） */
export interface AvatarSlot {
  agentId: string
  /** 图片地址；`null` = 没有图（数据没配 / 配了但空串） */
  src: string | null
}

/** 一条线的绘制数据 */
export interface PlottedLine {
  id: string
  label: string
  points: PlottedPoint[]
  /** 折线 points 串（单点线为空串 = 不画线） */
  linePoints: string
}

/** 版本带（有数据的版本） */
export interface VersionBand {
  index: number
  label: string
  x0: number
  x1: number
}

export interface ManualBoardChartModel {
  layout: ManualBoardLayout
  axis: BoardYAxis
  yTicks: Array<{ v: number; y: number }>
  xTicks: Array<{ x: number; label: string }>
  bands: VersionBand[]
  lines: PlottedLine[]
  /** 版本未知 / 未知节点的点（不画，页面单列） */
  unknownVersion: BoardPoint[]
  /** 画进图的点数（判空态用） */
  plottedCount: number
  /** 斩杀线（`null` = 没开这个视角或没有 Boss 参数） */
  killLine: KillLine | null
}

/** 斩杀线：DPS ≥ value 才算「打得死」 */
export interface KillLine {
  value: number
  /** 线的 y 像素；`null` = 值在纵轴范围之外（页面画「在画面之上/之下」的提示条） */
  y: number | null
  /** 说明（如「Boss 血 3.34 亿 ÷ 180s」），页面直接显示，不在这里拼文案 */
  note: string
}

export interface ManualBoardChartInput {
  /** 按主 C 分好组的线（`manualBoard#groupByMain`） */
  lines: ReadonlyArray<BoardLine>
  width: number
  /** 主 C → 展示名（线的图例名；缺省用 id。颜色由页面按线的 id 取 `teamColors`，本模块不引色板） */
  nameOf?: (mainAgentId: string) => string
  /** 版本轴查询（算「谁覆盖谁」要版本下标）；缺省用 data/versionTimeline */
  axis?: ReleaseAxis
  /** 斩杀线 DPS（缺省 = 不画）；值来自 manualBoard#killLineDpsOf */
  killLineDps?: number | null
  /** 斩杀线说明文案（页面拼 Boss 名 / 血量 / 时长） */
  killLineNote?: string
}

/** 同版本同主 C 的横向错开间距（px） */
export const SAME_NODE_SPACING = 12

/** 小头像半径（SVG 单位；viewBox 1200 宽下约等于屏上 6~7px） */
export const AVATAR_RADIUS = 6.5
/** 头像组与点心的横向间距 */
export const AVATAR_GAP = 8
/** 头像之间的重叠量（负 = 相接；贴纸式叠一点点更紧凑） */
const AVATAR_OVERLAP = 1

/**
 * 头像组落点：默认排点的右侧，**靠右边框时整体翻到左侧**（不出画）。
 * 竖直压在点的水平线上、略上移，避免与偏差须重叠。
 */
function avatarAnchorOf(x: number, y: number, count: number, plotRight: number): AvatarAnchor {
  const width = count > 0 ? count * AVATAR_RADIUS * 2 - (count - 1) * AVATAR_OVERLAP : 0
  const flip = x + AVATAR_GAP + width > plotRight
  const startX = flip ? x - AVATAR_GAP - width : x + AVATAR_GAP
  return { x: startX, y: y - AVATAR_RADIUS - 4, flip }
}

/** x 轴版本标签上限（抽稀；37 个节点全标会糊成一团）。页内不给这个旋钮：标签密度是排版决定，不是用户选项 */
const MAX_X_TICKS = 12

/**
 * 组装整张图（纯函数：线数据 + 宽度 → 可直绘的坐标）。
 *
 * @param input.lines 已按主 C 分组、组内按版本升序（顺序即绘制顺序）
 */
/**
 * 一个点在版本轴上的节点下标（-1 = 版本未知，不画）。
 *
 * **`versionNodeId` 留空 = 让看板按「队伍里最新成员的 UP 版本」自动定位** —— 这条是模型层的承诺
 * （`manualBoard.ts` 头注释 ① 与 `BoardPoint.versionNodeId` 注释都写着），
 * 但 2026-11-29 之前本函数只读 `p.versionNodeId` ⇒ 留空的点**永远进 unknownVersion**，
 * 用户实报「菲维丹没画进图」。修法 = 在这里回落 `latestReleaseNodeOf`（模型层已实现的同一函数），
 * 不新增第二套定位规则。
 */
function versionIndexOf(p: BoardPoint, axis: ReleaseAxis | undefined): number {
  const a = axis ?? defaultAxis()
  const explicit = p.versionNodeId ? a.nodeIndexOf(p.versionNodeId) : -1
  if (explicit >= 0) return explicit
  const auto = latestReleaseNodeOf(membersOf(p), a)
  return auto ? a.nodeIndexOf(auto) : -1
}

export function buildManualBoardChart(input: ManualBoardChartInput): ManualBoardChartModel {
  const layout: ManualBoardLayout = {
    ...MANUAL_BOARD_LAYOUT,
    plotW: Math.max(160, input.width - MANUAL_BOARD_LAYOUT.padL - MANUAL_BOARD_LAYOUT.padR),
    bottom: MANUAL_BOARD_LAYOUT.padT + MANUAL_BOARD_LAYOUT.plotH,
  }
  const total = VERSION_NODES.length

  // ① 位置：能定位到版本节点的点才进图；顺序先定，错开量依赖「同节点同主 C 的个数」
  const positioned: Array<{ line: BoardLine; point: BoardPoint; index: number; offset: number }> = []
  const unknownVersion: BoardPoint[] = []
  for (const line of input.lines) {
    const perNode = new Map<number, number>()
    for (const p of line.points) {
      const idx = versionIndexOf(p, input.axis)
      if (idx >= 0) perNode.set(idx, (perNode.get(idx) ?? 0) + 1)
    }
    const seen = new Map<number, number>()
    for (const p of line.points) {
      const idx = versionIndexOf(p, input.axis)
      if (idx < 0) {
        unknownVersion.push(p)
        continue
      }
      const n = perNode.get(idx) ?? 1
      const k = seen.get(idx) ?? 0
      seen.set(idx, k + 1)
      positioned.push({ line, point: p, index: idx, offset: (k - (n - 1) / 2) * SAME_NODE_SPACING })
    }
  }

  // ② y 轴：把 ± 偏差一起算进范围（否则须会被裁出界）
  const spread: number[] = []
  for (const item of positioned) {
    spread.push(item.point.dps)
    if (item.point.dpsDeviation > 0) {
      spread.push(item.point.dps + item.point.dpsDeviation)
      spread.push(Math.max(0, item.point.dps - item.point.dpsDeviation))
    }
  }
  const axis = boardYAxisOf(spread)

  // ③ 坐标（颜色由页面按线的 id 取，本模块不引色板依赖）
  const nameOf = input.nameOf ?? ((id: string) => id)
  // 「谁覆盖谁」：同主 C 内更早且 DPS 不低于本点 ⇒ 本点右下角那块已经被占了（用户 2026-11-29 口径）
  const covered = coveredPointIds(positioned.map(item => item.point), input.axis ?? defaultAxis())
  const byLine = new Map<string, PlottedPoint[]>()
  for (const item of positioned) {
    const x = versionXOf(item.index, total, layout.padL, layout.plotW) + item.offset
    const dev = item.point.dpsDeviation
    const plotted: PlottedPoint = {
      point: item.point,
      x,
      y: boardYOf(item.point.dps, axis, layout),
      devLow: dev > 0 ? boardYOf(Math.max(0, item.point.dps - dev), axis, layout) : null,
      devHigh: dev > 0 ? boardYOf(item.point.dps + dev, axis, layout) : null,
      derived: item.point.derivedFrom !== null,
      coveredById: covered.get(item.point.id) ?? null,
      avatars: membersOf(item.point).map(agentId => ({
        agentId,
        src: item.point.avatars?.[agentId] ?? null,
      })),
      avatarAnchor: avatarAnchorOf(
        x, boardYOf(item.point.dps, axis, layout),
        membersOf(item.point).length,
        layout.padL + layout.plotW,
      ),
    }
    const list = byLine.get(item.line.mainAgentId)
    if (list) list.push(plotted)
    else byLine.set(item.line.mainAgentId, [plotted])
  }

  const lines: PlottedLine[] = []
  for (const line of input.lines) {
    const pts = byLine.get(line.mainAgentId)
    if (!pts || pts.length === 0) continue
    lines.push({
      id: line.mainAgentId,
      label: nameOf(line.mainAgentId),
      points: pts,
      // 单点不画线（一段都没有）：polyline 只有 1 个坐标时浏览器什么都不画，但判空态与测试要看得出区别
      linePoints: pts.length < 2 ? '' : pts.map(p => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join(' '),
    })
  }
  // ④ 版本带（只有样本的版本）
  const usedIdx = [...new Set(positioned.map(p => p.index))].sort((a, b) => a - b)
  const half = SAME_NODE_SPACING * 1.4
  const bands: VersionBand[] = usedIdx.map(idx => {
    const x = versionXOf(idx, total, layout.padL, layout.plotW)
    return { index: idx, label: VERSION_NODES[idx]?.label ?? '', x0: x - half, x1: x + half }
  })

  return {
    layout,
    axis,
    yTicks: axis.ticks.map(v => ({ v, y: boardYOf(v, axis, layout) })),
    xTicks: versionXTicksOf(VERSION_NODES, MAX_X_TICKS).map(t => ({
      x: versionXOf(t.index, total, layout.padL, layout.plotW),
      label: t.label,
    })),
    bands,
    lines,
    unknownVersion,
    plottedCount: positioned.length,
    killLine: killLineOf(input.killLineDps, input.killLineNote, axis, layout),
  }
}

/** 斩杀线：值在纵轴范围内才给 y（否则页面画「在画面之上/之下」的提示条，不硬贴一条假线） */
function killLineOf(
  value: number | null | undefined,
  note: string | undefined,
  axis: BoardYAxis,
  layout: ManualBoardLayout,
): KillLine | null {
  if (value == null || !Number.isFinite(value) || value <= 0) return null
  const inside = value >= axis.min && value <= axis.max
  return {
    value,
    y: inside ? boardYOf(value, axis, layout) : null,
    note: note ?? '',
  }
}

/** 缺省版本轴（data/versionTimeline）：输入没注入时用它，保证纯函数可独立调用 */
function defaultAxis(): ReleaseAxis {
  return { nodeIndexOf: (id: string) => nodeIndexOf(id), releaseNodeOf: (id: string) => releaseNodeOf(id) }
}

/** svg 宽度（= viewBox 宽；页面 CSS 负责缩放，与血量膨胀图同款做法） */
export const MANUAL_BOARD_SVG_WIDTH = 1200

/** svg 高度（含 x 轴标签区） */
export function manualBoardSvgHeight(layout: ManualBoardLayout = {
  ...MANUAL_BOARD_LAYOUT,
  plotW: 0,
  bottom: MANUAL_BOARD_LAYOUT.padT + MANUAL_BOARD_LAYOUT.plotH,
}): number {
  return layout.padT + layout.plotH + layout.padB
}
