import { computed, ref, type ComputedRef, type Ref } from 'vue'
import {
  assignLabelLanes, attributeDmgChanges, estimateLabelWidth, pickNonOverlapping, linkCountToDmg,
  buildCurveChart, majorChanges, axisWorseThanNoAxis, type DifficultyCurveRow, type KeyCountChange,
} from '@/composables/difficultyCurve'
import { axisKindLabel } from '@/composables/difficultyAxis'
import { axisCutMarkerOf, axisMarkerOf } from '@/composables/axisMarker'
import { planCurveViewport, X_COMPRESS_DEFAULTS, type LaneXRange } from '@/composables/curveViewport'
import type { KnobPointName } from '@/composables/difficultyLadder'
import { useSeriesFilter } from '@/composables/seriesFilter'
import { fmt, compact } from '@/utils/format'
import type { BossPresetPhase } from '@/types/bossPreset'

/** 曲线结果的图例、几何、表格与悬浮视图状态；不负责发起求值。 */
export function useTeamCompareCurveDisplay(deps: {
  curveRows: Ref<DifficultyCurveRow[]>
  curveEnv: Ref<boolean>
  selectedPhase: ComputedRef<BossPresetPhase | null>
  colorOf: (presetId: string) => string
  padL: number
  padT: number
  plotW: ComputedRef<number>
  plotH: number
  svgW: ComputedRef<number>
  canInspectPoint: (point: { scene?: unknown }) => boolean
}) {
  const { curveRows, curveEnv, selectedPhase, colorOf, padL, padT, plotW, plotH, svgW, canInspectPoint } = deps
const laneKeyOf = (r: DifficultyCurveRow): string => (r.periodKey === null ? r.presetId : `${r.presetId}::${r.periodKey}`)
/**
 * 表格的「期数/该期血量」列按**数据**决定（行里有没有期），**不按当前开关**——
 * 否则「切了开关但还没重算」时，旧结果会被套上新列，显示成「期数 — / 血量 206M」这种
 * 半新半旧的假象（实机点通实测到）。
 */
const curveRowsHavePeriod = computed(() => curveRows.value.some(r => r.periodKey !== null))
/**
 * 本批可见曲线里**有没有曲线外补充点**（用户口径 2026-10-14「10大就是选择与否，同 x 难度的
 * 不同 y，是难度曲线外面的补充点」）——没有就**不渲染那一列**（全库只有 1 条预设声明 altAxes，
 * 给 90+ 队常驻一个空列是纯噪声）。
 */
const curveHasAltPoints = computed(() => curveData.value?.series.some(s => s.altPoints.length > 0) ?? false)
/**
 * 本批可见曲线里**有没有极限点**（用户口径 2026-10-14「自动上调合轴率只为算一个特殊值」）——
 * 没有就**不渲染那一列**（全库只有般岳声明 `limitPoint`）。
 */
const curveHasLimitPoints = computed(() => curveData.value?.series.some(s => s.limitPoint !== null) ?? false)
/** 曲线摘要表的动态列（期数/极限点/曲线外补充点只在有数据时出现） */
const curveSummaryColumns = computed(() => {
  const cols = [{ key: 'team', label: '队伍' }]
  if (curveRowsHavePeriod.value) {
    cols.push({ key: 'period', label: '期数' }, { key: 'hp', label: '该期血量' })
  }
  cols.push(
    { key: 'start', label: '全关' }, { key: 'end', label: '终点' },
    { key: 'gain', label: '提升' }, { key: 'x', label: '倍数' },
    { key: 'cost', label: '操作难度' }, { key: 'perCost', label: '收益/难度' },
    { key: 'knob', label: '关键点' }, { key: 'axis', label: '轴态' },
  )
  if (curveHasLimitPoints.value) cols.push({ key: 'limit', label: '极限点' })
  if (curveHasAltPoints.value) cols.push({ key: 'alt', label: '曲线外补充点' })
  return cols
})
/** 极限点杠杆的可读文案（字段名 → 「双反 ×N」；字段名住在声明里，页面只做展示映射） */
function limitLeverText(levers: Record<string, number>): string {
  const label: Record<string, string> = { dualCounterCount: '双反', blockCount: '金身', parryCount: '弹刀', dodgeCounterCount: '闪反' }
  return Object.entries(levers).filter(([, v]) => v > 0).map(([k, v]) => `${label[k] ?? k} ×${v}`).join('、') || '无'
}
/** 结果与当前环境设置不一致（改过开关/buff 态/期数范围但没重算）⇒ 如实提示，不假装结果是最新的 */
const curveRowsStale = computed(() => curveRows.value.length > 0 && curveRowsHavePeriod.value !== curveEnv.value)
const curveLegend = useSeriesFilter(() => curveRows.value.map(r => ({
  id: laneKeyOf(r),
  // 环境模式下同道多期：显示名带上期标签，否则图例里出现几个同名项无法区分
  name: r.periodKey === null ? r.name : `${r.name} · ${r.label}`,
})))
const curveCounts = curveLegend.counts
/** 可见曲线阶梯行（喂给 buildCurveChart，使其轴上限/刻度只按可见队算） */
const visibleCurveRows = computed(() => curveRows.value.filter(r => curveLegend.isVisible(laneKeyOf(r))))


const curveJumpTableColumns = [
  { key: 'team', label: '队伍' }, { key: 'cost', label: '操作难度' }, { key: 'point', label: '关键点' },
  { key: 'stun', label: '失衡（连续·完整窗）' },
  { key: 'up', label: '变多（次数）' }, { key: 'down', label: '变少（次数）' },
  { key: 'note', label: '时间 / 备注' },
  { key: 'damage', label: '伤害' },
  { key: 'attr', label: '伤害归因（相对上一档）' },
  { key: 'pool', label: '资源池' },
]
const curveTruncTableColumns = [
  { key: 'team', label: '队伍' }, { key: 'cost', label: '操作难度' }, { key: 'point', label: '关键点' },
  { key: 'hint', label: '本档交互 → 实打' }, { key: 'cut', label: '被砍' },
  { key: 'needed', label: '达标所需难度' },
  { key: 'pool', label: '资源池' },
]

// ========== 难度曲线图表（x = 自动算的操作难度，y = 伤害/血量%） ==========
// 只喂可见行 ⇒ costMax/ratioMax/costTicks 全部按可见队算（② 筛选传导到轴）
const curveData = computed(() =>
  visibleCurveRows.value.length > 0 ? buildCurveChart(visibleCurveRows.value, selectedPhase.value?.hp ?? 1) : null,
)
/** 图例要展示**含隐藏队**的完整清单（否则隐藏后图例项消失，点不回来）；数字仍用可见集算的 gainX/gainPct */
const curveAllSeries = computed(() => (curveRows.value.length > 0 ? buildCurveChart(curveRows.value, selectedPhase.value?.hp ?? 1).series : []))
const curveLegendItems = computed(() => curveAllSeries.value.map(s => ({
  id: s.laneKey,
  label: s.label + '（' + fmt(s.gainX, 2) + '× · +' + fmt(s.gainPct, 1) + '%）',
  color: colorOf(s.presetId),
  title: s.label + '：点击' + (curveLegend.isVisible(s.laneKey) ? '隐藏' : '显示') + '（隐藏后不参与坐标轴与明细表）',
})))
/**
 * **曲线取值域**（用户 2026-10-25「xy 轴的标尺合理修改一下」）——唯一事实源 = `curveViewport.ts`。
 * 两个独立病灶：① Y 上界贴合数据（击杀线改「域外锚点」，不再为了它把数据压扁）；
 * ② X 轴只在「某条道占了大部分跨度、中间有大片真空」时压掉空白，并如实画断口。
 */
const curveViewport = computed(() => {
  const series = curveData.value?.series ?? []
  const ratios: number[] = []
  const costs: number[] = []
  const laneRanges: LaneXRange[] = []
  for (const s of series) {
    let min = Infinity; let max = -Infinity
    for (const p of s.points) { ratios.push(p.ratio); costs.push(p.cost); min = Math.min(min, p.cost); max = Math.max(max, p.cost) }
    for (const t of s.axisTruncated) if (t.x !== undefined) { costs.push(t.x); min = Math.min(min, t.x); max = Math.max(max, t.x) }
    if (Number.isFinite(min) && Number.isFinite(max)) laneRanges.push({ laneKey: s.laneKey, min, max })
  }
  // 阈值走导出常量（单一来源）；将来若要给用户旋钮，改这里一处即可
  return planCurveViewport({ ratios, costs, laneRanges, xThresholds: X_COMPRESS_DEFAULTS })
})
/** 归一化位置 → 像素（x 走可能压缩的分段映射，y 走线性） */
function curveXOf(v: number): number {
  return padL + curveViewport.value.x.project(v) * plotW.value
}
function curveYOf(v: number): number {
  const { min, max } = curveViewport.value.y
  const span = max - min
  if (!(span > 0)) return padT + plotH
  return padT + plotH - ((Math.min(max, Math.max(min, v)) - min) / span) * plotH
}
const curveYTicks = computed(() => curveViewport.value.y.ticks)
/** X 刻度：按原值取整齐档，但位置走压缩映射（刻度标的是**真实点数**，不是压缩后位置） */
const curveXTicks = computed(() => {
  const domain = curveViewport.value.x
  if (domain.breaks.length === 0) return (curveData.value?.costTicks ?? [0]).map(c => ({ x: curveXOf(c), label: c }))
  // 压缩时不用等距刻度（等距会切在断口里），改画「每个数据段的两端 + 断口两端」
  const values = new Set<number>()
  for (const b of domain.breaks) { values.add(b.from); values.add(b.to) }
  values.add(domain.min); values.add(domain.max)
  return [...values].sort((a, b) => a - b).map(c => ({ x: curveXOf(c), label: c }))
})
/** 次数显示：整数直接写，小数保留 1 位（引擎次数常带小数，见 difficultyCurve.ts） */
function cntNum(v: number): string {
  return Number.isInteger(v) ? String(v) : fmt(v, 1)
}
/** 「合轴节省」是**秒**不是次数 ⇒ 文案带单位，免得「+91.5」看不出是什么 */
const SECONDS_LABEL = '合轴节省'
const unitOf = (label: string) => (label === SECONDS_LABEL ? 's' : '')

/** 图上标注用短文案：`大招+1` / `合轴节省+91.5s` */
function cntDelta(c: KeyCountChange): string {
  return `${c.label}+${cntNum(c.delta)}${unitOf(c.label)}`
}
/** 面板/tooltip 用完整文案：`大招 7→8` / `合轴节省 0→91.5s` */
function cntRange(c: KeyCountChange): string {
  return `${c.label} ${cntNum(c.from)}→${cntNum(c.to)}${unitOf(c.label)}`
}
/**
 * 关键变化文案（同档同类来源对照）：`大招 7→8（终结技系 Δ +78.00万）`。
 * **不是因果声明**——只是这一档里同类伤害行一起变了多少（见 linkCountToDmg 头注释）。
 */
function cntRangeWithDmg(c: KeyCountChange, dmgChanges: { label: string; delta: number }[]): string {
  const link = linkCountToDmg(c.label, dmgChanges)
  return `${cntRange(c)}${link ? `（${link.label} Δ ${signedDmg(link.delta)}）` : ''}`
}

/**
 * 「变多 / 变少」单元格文案（T183）：只列 **Δ≥1 量级**，且**次数整数化**。
 *
 * - 两端都近整数（失衡 2→3）⇒ 直接写区间 —— 一眼看出「到第几次了」；
 * - 带小数（连携 3.4→4.7）⇒ 只写 `+1`（原值在单元格 `title` 里）—— 用户 2026-11-02「交互次数写的太乱」。
 */
function cntCellsText(items: KeyCountChange[]): string {
  const major = items.filter(c => c.major)
  if (major.length === 0) return '—'
  return major.map(c => {
    const intish = Math.abs(c.from - Math.round(c.from)) < 5e-2 && Math.abs(c.to - Math.round(c.to)) < 5e-2
    return intish
      ? `${c.label} ${Math.round(c.from)}→${Math.round(c.to)}`
      : `${c.label} ${c.delta > 0 ? '+' : '−'}${Math.max(1, Math.round(Math.abs(c.delta)))}`
  }).join('、')
}
/** 同上单元格的 `title`：原始区间（`连携 3.4→4.7`），小数细节不丢 */
function cntCellsTitle(items: KeyCountChange[]): string {
  const major = items.filter(c => c.major)
  return major.length === 0 ? '' : major.map(cntRange).join('、')
}
/** 伤害增量带符号：`+683.00万` / `−12.00万` */
function signedDmg(v: number): string {
  return `${v >= 0 ? '+' : '−'}${compact(Math.abs(v))}`
}
/**
 * 轴态形状用的小 path 生成器（R10）。**只做几何**，语义映射住 `axisMarker.ts`。
 *
 * ⚠ 为什么不用 `<circle :fill="...">`：① 半实心要跨两个形状（一个圆 + 半个扇形）才能表达；
 * ② SVG 呈现属性会被类选择器压掉（UI_THEME_GUIDE §4）。故统一走 `path d` + `:fill`/`:style`。
 */
function dotPath(cx: number, cy: number, r: number): string {
  return `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0`
}
/** 半实心：右半圆填充 + 整圆描边（"轴打了一半"的字面表达，且与空心圆/实心圆都能区分） */
function halfPath(cx: number, cy: number, r: number): string {
  return `M ${cx} ${cy - r} a ${r} ${r} 0 0 1 0 ${2 * r} Z`
}
/** 被砍档的打叉（曲线下方，不连线）——与曲线点形状互斥，见 `axisMarker.ts` 文件头表 */
function crossPath(cx: number, cy: number, r: number): string {
  return `M ${cx - r} ${cy - r} L ${cx + r} ${cy + r} M ${cx + r} ${cy - r} L ${cx - r} ${cy + r}`
}

const curveSeriesPx = computed(() => {
  const series = (curveData.value?.series ?? []).map(s => ({
    ...s,
    color: colorOf(s.presetId),
    pts: s.points.map(p => {
      const m = axisMarkerOf(p.axis)
      return { ...p, cx: curveXOf(p.cost), cy: curveYOf(p.ratio), axisShape: m.shape, axisLegend: m.legend }
    }),
    /**
     * **非轴参照点**（用户口径 2026-10-16 二次澄清）：
     * > 「原来是砍掉了，**砍掉是正确的**，因为**残缺的数值不适合展示**。我本意是想展示**非轴模式**的数据的，
     * >   表示**模拟均匀战斗**而不是集中利用失衡易伤。」
     *
     * ⇒ 图上要画的是「同一支队**关掉轴**时的难度-伤害」，而不是「轴没打完的残缺档」。
     * 数据源 = `series.noAxisPoints`（引擎在同一现场关轴重算，见 `difficultyCurve.ts`）。
     */
    noAxisPts: s.noAxisPoints.map(p => ({
      ...p,
      cx: curveXOf(p.cost),
      cy: curveYOf(p.ratio),
    })),
    // 线段化（而不是一条 polyline）：难度**回落**的那段画虚线，一眼看出「白拿的优化」
    segs: s.points.slice(1).map((p, i) => {
      const prev = s.points[i]!
      return {
        x1: curveXOf(prev.cost), y1: curveYOf(prev.ratio),
        x2: curveXOf(p.cost), y2: curveYOf(p.ratio),
        back: p.cost < prev.cost - 1e-9,
      }
    }),
    /**
     * **曲线外的补充点**（用户口径 2026-10-14「同 x 难度的不同 y，是难度曲线外面的补充点」）：
     * 画成**空心菱形**（与曲线点的实心圆区分），不与曲线连线（它不在曲线上）。
     * 空数组 = 该队没有补充点（绝大多数队）。
     */
    altPts: s.altPoints.map(a => ({
      ...a,
      cx: curveXOf(a.x),
      cy: curveYOf(a.ratio),
      color: colorOf(s.presetId),
      text: `${a.name} ${signedDmg(a.gainVsCurve)}`,
    })),
    jumpPts: s.jumps.map(j => ({
      ...j,
      cx: curveXOf(j.cost),
      cy: curveYOf(j.ratio),
      // 图上只显示前 2 项（长标签会互压；完整清单在「关键变化」面板与 tooltip 里）
      text: j.changes.map(cntDelta).slice(0, 2).join('·') + (j.changes.length > 2 ? '…' : ''),
    })),
    // 截断档（用户 2026-10-06）：图上只标「被砍得最狠的前 2 档」（同跃迁标注的取舍口径——
    // 一条曲线能有 5 档被砍，全标必叠；完整清单在「截断提醒」面板与 tooltip 里）。
    /**
     * **被轴砍掉的档**（R10）：画在曲线**下方**、不连线、打叉。
     * 与 `truncPts`（交互被时间线砍，空心方框）是**两个容器**，图形与文案都不许混。
     * 只有该档量到 x（`costOf` 给了）且能在图上定位时才画——没有 x 就是没有可画的坐标，不编一个。
     */
    cutPts: s.axisTruncated
      .filter(t => t.x !== undefined && Number.isFinite(t.x) && t.x >= 0)
      .map(t => ({
        ...t,
        cx: curveXOf(t.x!),
        cy: curveYOf(t.ratio),
        legend: axisCutMarkerOf(t.axis).detail,
      })),
    truncPts: s.truncated.map(t => ({
      ...t,
      cx: curveXOf(t.cost),
      cy: curveYOf(t.ratio),
      text: t.hint.neededX !== null
        ? `还差${fmt(t.hint.cut, 0)}次→需${fmt(t.hint.neededX, 0)}点`
        : `还差${fmt(t.hint.cut, 0)}次→曲线内达不到`,
    })),
  }))
  // 图上标注只保留**每队伤害增量最大的前 2 处**（G5 之后一条曲线能有 7+ 处跃迁，全标必叠；
  // 完整清单在「关键变化」面板与 tooltip 里），再跨队分道 + 碰撞剔除（宁可少标，不糊成一团）。
  const seriesTop = series.map(s => {
    const rank = [...s.jumpPts].sort((a, b) => (b.dmg - s.base) - (a.dmg - s.base))
    return new Set(rank.slice(0, 2))
  })
  // 截断标注：按「砍得最狠」排序取前 2 档（与跃迁同一取舍逻辑：宁可少标，不糊成一团）
  const truncTop = series.map(s => new Set([...s.truncPts].sort((a, b) => b.hint.cut - a.hint.cut).slice(0, 2)))
  const flat: { j: (typeof series)[number]['jumpPts'][number]; base: number }[] = []
  const offsets: number[] = []
  series.forEach((s, si) => {
    offsets.push(flat.length)
    for (const j of s.jumpPts) if (seriesTop[si]!.has(j)) flat.push({ j, base: s.base })
  })
  /**
   * **跃迁标注与截断标注一起分道 + 一起做碰撞剔除**（关键）：两套标注画在同一张图上，
   * 各算各的道必然互压——实测 `ui-check` 的标注重叠体检就是这么抓的。
   * 优先级 = 伤害增量（跃迁）/ 砍掉的次数（截断）——同一把「这一档多重要」的尺。
   */
  const truncFlat: { t: (typeof series)[number]['truncPts'][number]; base: number }[] = []
  series.forEach((s, si) => {
    for (const t of s.truncPts) if (truncTop[si]!.has(t)) truncFlat.push({ t, base: s.base })
  })
  const allBoxes = [
    ...flat.map(f => ({ x: f.j.cx, width: estimateLabelWidth(f.j.text) })),
    ...truncFlat.map(f => ({ x: f.t.cx, width: estimateLabelWidth(f.t.text) })),
  ]
  const lanes = assignLabelLanes(allBoxes, 6)
  const boxes = [
    ...flat.map((f, i) => ({ x: f.j.cx, y: f.j.cy - 11 - (lanes[i] ?? 0) * 15, width: estimateLabelWidth(f.j.text), height: 13 })),
    ...truncFlat.map((f, i) => ({ x: f.t.cx, y: f.t.cy - 11 - (lanes[flat.length + i] ?? 0) * 15, width: estimateLabelWidth(f.t.text), height: 13 })),
  ]
  const priorities = [
    ...flat.map(f => f.j.dmg - f.base),
    ...truncFlat.map(f => f.t.hint!.cut),
  ]
  const keepMask = pickNonOverlapping(boxes, priorities)
  const slotOf = new Map(flat.map((f, gi) => [f.j, gi]))
  const truncSlotOf = new Map(truncFlat.map((f, gi) => [f.t, flat.length + gi]))
  return series.map(s => ({
    ...s,
    jumpPts: s.jumpPts.map(j => {
      const gi = slotOf.get(j)
      return gi === undefined
        ? { ...j, lane: 0, labeled: false }
        : { ...j, lane: lanes[gi] ?? 0, labeled: keepMask[gi] ?? false }
    }),
    truncPts: s.truncPts.map(t => {
      const gi = truncSlotOf.get(t)
      return gi === undefined
        ? { ...t, lane: 0, labeled: false }
        : { ...t, lane: lanes[gi] ?? 0, labeled: keepMask[gi] ?? false }
    }),
  }))
})
/** 关键变化面板的行（跨队铺平；数据源 = 各队已过滤过 major 的 `jumps`） */
const curveJumpRows = computed(() =>
  curveSeriesPx.value.flatMap((s, si) =>
    /**
     * 行源（T184，用户 2026-11-02「**纯变少的档也可以列**」）：`s.points` 里**任一侧有 major**（|Δ|≥1）
     * 的档 —— 不再只看「变多」。图上标注仍只取变多（`s.jumpPts` 不动），面板则把「这一步变少了什么」
     * 也摆出来（含整档只有变少的那类）。
     */
    s.points.filter(p => p.changes.some(c => c.major) || p.downChanges.some(c => c.major))
      .map((j, ji) => {
        /**
         * 三类内容分开说（用户 2026-11-02「交互次数写的太乱…多的少的分别说」）：
         * 变多（次数）/ 变少（次数）/ 秒量（合轴节省，单位 s）——秒量不再混进次数列。
         */
        const up = j.changes.filter(c => c.label !== SECONDS_LABEL)
        const down = j.downChanges.filter(c => c.label !== SECONDS_LABEL)
        const saved = [...j.changes, ...j.downChanges].filter(c => c.label === SECONDS_LABEL)
        /**
         * 失衡列（用户 2026-11-02「失衡能显示更清楚更好」）：本档**已完整 N 次** + 相对上一档的 Δ。
         * 读数 = `continuousStunProgress`（与图上「已完整 N 次」同一读数）；没采到 ⇒ 如实空（不编 0）。
         */
        const idx = s.points.indexOf(j)
        const prevWindows = idx > 0 ? s.points[idx - 1]!.stunProgress?.completeWindows : undefined
        const windows = j.stunProgress?.completeWindows
        const stunDelta = windows !== undefined && prevWindows !== undefined ? windows - prevWindows : undefined
        return {
          key: `${s.presetId}-${si}-${ji}`,
          team: s.name,
          color: s.color,
          cost: j.cost,
          dmg: j.dmg,
          ratio: j.ratio,
          point: j.point,
          laneKey: s.laneKey,
          /** 该档曲线点本体（点开资源池时 `inspectCurvePoint` 要 `p.scene`）；只买指针，不复制数据 */
          datum: j,
          canOpen: canInspectPoint(j),
          /**
           * 展示**过渡区间**（用户 2026-11-02「把完整几到几标注清楚还是可以」）：有台阶写 `完整 2→3`，
           * 没有台阶写 `完整 3`（该档维持上一档的完整窗数）。
           */
          stunText: windows === undefined
            ? '—'
            : (prevWindows !== undefined && Math.abs(stunDelta ?? 0) >= 1 - 1e-6
              /** 升降都标出来（用户 2026-11-02「难度提高还给我失衡次数降低咋回事…有标注吗」）：
               * **降低也如实标 ▼** —— ② 那一档是「轴成立」的台阶，轴会把资源/时间账重排，
               * 完整窗与若干次数**可能比上一档少**（引擎实况，不是显示 bug）。 */
              ? '完整 ' + prevWindows + '→' + windows + ((stunDelta ?? 0) > 0 ? ' ▲' : ' ▼')
              : '完整 ' + windows),
          stunTitle: j.stunProgress
            ? `已完整 ${windows} 次；距下一次完整失衡 ${fmt((j.stunProgress.nextWindowProgress ?? 0) * 100, 0)}%，再攒 ${fmt(j.stunProgress.missingBuildUp ?? 0, 0)} 点失衡值`
            : '该档没采到连续失衡读数',
          upText: cntCellsText(up),
          upTitle: cntCellsTitle(up),
          downText: cntCellsText(down),
          downTitle: cntCellsTitle(down),
          noteText: [
            ...saved.map(cntRange),
            ...(j.back ? ['难度回落（白拿的优化）'] : []),
          ].join(' · ') || '—',
          attr: attributeDmgChanges(j.dmgChanges),
        }
      }),
  ),
)
/**
 * 关键旋钮点 → 可读标签（tooltip / 面板 / 摘要表共用，**单一措辞来源**）。
 * 点名本身是机器可判定的四态（`KnobPointName`），这里只负责措辞。
 */
const POINT_LABELS: Record<KnobPointName, string> = {
  baseline: '① 最低（全关）',
  axis: '② 刚好实现轴模式',
  progress: '③ 重大进步',
  max: '④ 最高（拉满）',
}
function pointLabel(p: KnobPointName): string {
  return POINT_LABELS[p] ?? p
}
/**
 * 截断提醒面板的行（跨队铺平；数据源 = 各队 `truncated`）。
 * 队内按操作难度升序（沿曲线读），队间保持可见顺序——与图上「曲线的右边部分」读法一致。
 */
const curveTruncRows = computed(() =>
  curveSeriesPx.value.flatMap((s, si) =>
    [...s.truncPts]
      .sort((a, b) => a.cost - b.cost)
      .map((t, ti) => ({
        key: `${s.presetId}-${si}-t${ti}`,
        team: s.name,
        color: s.color,
        cost: t.cost,
        point: t.point,
        hint: t.hint,
        /** 被砍的档**也有完整现场**（用户 2026-10-16「我本来想看看有没有 4 失衡，伤害为什么低」）
         * ⇒ 与曲线点同一条 `inspectCurvePoint` 链，行内一个按钮就能展开它的资源池。 */
        laneKey: s.laneKey,
        datum: t,
        canOpen: canInspectPoint(t),
      })),
  ),
)
/**
 * 只有全关起点被砍的队（`truncated` 为空、起点 `hint` 非空）：起点不进表，但不让该队静默消失——
 * 截断表给它一行说明（本档交互 → 实打，如实给数）。
 */
const curveTruncBaseOnly = computed(() =>
  curveSeriesPx.value.flatMap((s, si) => {
    const hint = s.truncated.length === 0 ? s.points.find(p => p.point === 'baseline')?.hint : null
    return hint ? [{ key: `${s.presetId}-${si}-base`, team: s.name, color: s.color, hint }] : []
  }),
)

const curveHover = ref<{ si: number; pi: number } | null>(null)
const curveHoverPt = computed(() => {
  const h = curveHover.value
  if (!h) return null
  const s = curveSeriesPx.value[h.si]
  const point = s?.pts[h.pi]
  return s && point ? { series: s, point } : null
})
const curveTtW = 260
/**
 * tooltip 高度：最多 7 行（队名 / 难度+伤害 / 本档Δ / 本档新开 / 跃迁 / **截断提醒** / 录取累计），
 * 13px 行距 + 8px 内边距 ⇒ 99；取 110 留余量（截断提醒那一行只有被砍的档才有，故是上界不是常态）。
 */
const curveTtH = 110
const curveTtX = computed(() =>
  curveHoverPt.value ? Math.min(curveHoverPt.value.point.cx + 10, svgW.value - curveTtW - 20) : 0,
)
const curveTtY = computed(() =>
  curveHoverPt.value ? Math.max(0, Math.min(curveHoverPt.value.point.cy - 20, padT + plotH - curveTtH - 10)) : 0,
)
/**
 * 截断提醒的一行文案（tooltip 与面板共用，**同一份口径**）：
 * 「此档交互被砍到 X 次（本档交互 N）· 达标需难度 ≈ Z」/ 曲线内达不到时如实写「曲线内无法达到（最多 M 次）」。
 */
function truncHintText(h: { filled: number; played: number; cut: number; overflow: number; neededX: number | null; maxPlayed: number | null }): string {
  const cut = `此档交互被砍到 ${cntNum(h.played)} 次（本档交互 ${cntNum(h.filled)}${h.cut > 1e-6 ? `，少 ${cntNum(h.cut)} 次` : ''}${h.overflow > 1 ? `，截断 ${fmt(h.overflow, 1)}s` : ''}）`
  const reach = h.neededX !== null
    ? `达标需难度 ≈ ${fmt(h.neededX, 0)} 点`
    : `曲线内无法达到（最多 ${cntNum(h.maxPlayed ?? 0)} 次）`
  return `${cut} · ${reach}`
}
const curveHoverTips = computed(() => {
  const p = curveHoverPt.value
  if (!p) return []
  const { series: s, point } = p
  const band = `${pointLabel(point.point)} · 轴态 ${axisKindLabel(point.axis)}`
    + (point.point === 'baseline'
      ? '（静态权重、无保底、投影 off）'
      : `（交互 ${point.knobs.interactions === 'joint' ? '取最优分配' : '默认'} · 合轴吸收 ${fmt(point.knobs.absorb * 100, 0)}%）`)
  const major = majorChanges(point.changes)
  const minor = point.changes.length - major.length
  const attr = point.dmgChanges.length > 0 ? attributeDmgChanges(point.dmgChanges, 3, 1) : null
  /**
   * 非轴对照 + 坏轴提示（用户口径 2026-10-16）：
   * · 非轴参照 = 「同一支队关掉轴、易伤按时间均匀摊」的伤害（用户要的「模拟均匀战斗」对照）；
   * · 轴 < 非轴 ⇒ **这条轴比不打轴还差**（用户原话：「如果轴内捏一些垃圾招，可能还不如非轴」）——
   *   提示用户复查这条轴，**不是引擎缺陷**（见 `axisWorseThanNoAxis` 头注释）。
   */
  const na = point.noAxis
  const worse = axisWorseThanNoAxis(point)
  const vsNoAxis = na && na.dmg > 0
    ? (point.dmg >= na.dmg
        ? `｜非轴参照 ${compact(na.dmg)}（集中利用多赚 ${fmt((point.dmg / na.dmg - 1) * 100, 1)}%）`
        : `｜非轴参照 ${compact(na.dmg)}（⚠ 打轴反而亏 ${fmt((1 - point.dmg / na.dmg) * 100, 1)}%）`)
    : ''
  return [
    s.name,
    `操作难度 ${fmt(point.cost, 0)} 点 · 伤害 ${compact(point.dmg)}（${fmt(point.ratio, 1)}%）${vsNoAxis}`,
    // 难度**构成**（用户 2026-11-03「他的默认操作模式算什么难度」）：哪几项交互×多少×什么权重 + 时间压力秒。
    // 单一来源 = 引擎侧 `computeDifficulty.detail`（与散点页同一把尺），页面不复算。
    ...(point.costDetail ? [`难度构成：${point.costDetail}`] : []),
    attr
      ? `较上一档 Δ ${signedDmg(attr.totalDelta)} ← ${attr.top.map(c => `${c.label} ${signedDmg(c.delta)}`).join('、') || '（无正贡献）'}${attr.squeezed.length > 0 ? `｜挤掉 ${attr.squeezed.map(c => `${c.label} ${signedDmg(c.delta)}`).join('、')}` : ''}`
      : '本点无伤害变化（全关起点）',
    band,
    major.length > 0
      ? `跃迁：${major.map(c => cntRangeWithDmg(c, point.dmgChanges)).join('、')}${minor > 0 ? `（另有 ${minor} 项小数级微调）` : ''}`
      : (minor > 0 ? `仅小数级微调 ${point.changes.map(cntRange).join('、')}` : '本档无次数变化'),
    // 坏轴提示（用户 2026-10-16：「轴内捏一些垃圾招，可能还不如非轴」）——提示复查预设，不是引擎缺陷
    ...(worse ? [`⚠ 这条轴比不打轴还差 ${compact(worse)}（轴内可能有低收益招式）⇒ 建议复查该预设的轴`] : []),
    // 截断提醒（用户 2026-10-06）：只有被砍的档才有这一行
    ...(point.hint ? [`⚠ ${truncHintText(point.hint)}`] : []),
    // 连续失衡进度（用户 2026-10-23）：「再加点配置或交互就能达到完整失衡，进入下一阶段」
    ...(point.stunProgress && !point.stunProgress.atStep
      ? [`失衡进度 ${fmt(point.stunProgress.nextWindowProgress * 100, 0)}% —— 已完整 ${point.stunProgress.completeWindows} 次，`
        + `再攒 ${fmt(point.stunProgress.missingBuildUp, 0)} 点失衡值即可达到完整 ${point.stunProgress.completeWindows + 1} 次`
        + (point.stunProgress.missingInEatenWindows != null
          ? `（≈ 再多打 ${fmt(point.stunProgress.missingInEatenWindows, 2)} 个失衡窗的量）`
          : '')]
      : []),
    s.flat
      ? '无优化空间（④ 与 ① 同值）'
      : `关键点 ${s.steps.map(pointLabel).join(' → ')}${s.axisPointMissing ? '｜② 轴在任何难度下都不成立' : ''}`,
  ]
})


  return {
    visibleCurveRows, curveRowsHavePeriod, curveHasAltPoints, curveHasLimitPoints, curveSummaryColumns,
    limitLeverText, curveRowsStale, curveLegend, curveCounts, curveJumpTableColumns, curveTruncTableColumns,
    curveData, curveAllSeries, curveLegendItems, curveViewport, curveXOf, curveYOf, curveYTicks, curveXTicks,
    cntNum, signedDmg, dotPath, halfPath, crossPath, curveSeriesPx, curveJumpRows, pointLabel,
    curveTruncRows, curveTruncBaseOnly, curveHover, curveHoverPt, curveTtW, curveTtH, curveTtX, curveTtY,
    curveHoverTips,
  }
}
