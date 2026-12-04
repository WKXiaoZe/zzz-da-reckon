/** 纯图表模型判据：不启动 Pinia、store 或真实引擎。 */
import { describe, expect, it } from 'vitest'
import {
  INTERACTION_CUT_MIN, assignLabelLanes, attributeDmgChanges, axisColumnText, axisWorseThanNoAxis,
  buildCurveChart, diffDmgBySource, diffKeyCounts, estimateLabelWidth, laneKeyOf, linkCountToDmg,
  majorChanges, pickNonOverlapping, seriesForLane, truncationHintAt, type DifficultyCurveRow,
} from '@/composables/difficultyCurveChart'
import type { LadderPoint, LadderResult } from '@/composables/difficultyLadder'

// ========== 合成阶梯（纯函数判据用，不跑引擎） ==========

/**
 * 把 [操作难度, 伤害] 点列包成 `LadderResult`（T140c 关键点结构）。
 *
 * `points` = 点名序列（缺省 = `baseline → max`；给了就逐点对应）。
 * 轴态缺省 `none`（合成夹具不跑引擎）；需要轴态的用例用 `axisKinds` 指定。
 */
function mkLadder(
  points: [number, number][],
  pointNames: LadderPoint['point'][] = [],
  counts: Record<string, number>[] = [],
  /**
   * 逐点截断量（截断提醒判据用）：`[手填交互, 实打交互, 截断秒]`。
   * 缺省 = 不采（`undefined`）⇒ `truncationHintAt` 一律返回 null（与 `capture` 未给时同口径）。
   */
  trunc: [number, number, number?][] = [],
  axisKinds: LadderPoint['axis']['kind'][] = [],
  gain?: number,
): LadderResult {
  const names: LadderPoint['point'][] = pointNames.length > 0 ? pointNames : ['baseline', 'max']
  const mkAxis = (kind: LadderPoint['axis']['kind']): LadderPoint['axis'] => ({
    kind, skipped: { time: 0, decibel: 0, energy: 0, sway: 0, family: 0 }, skippedTotal: 0, fallback: kind === 'infeasible',
  })
  const pts: LadderPoint[] = points.map(([x, dmg], i) => {
    const name = names[Math.min(i, names.length - 1)]!
    return {
      x, dmg, point: name,
      knobs: {
        interactions: name === 'baseline' ? 'default' : 'joint',
        absorb: name === 'baseline' ? 0 : name === 'max' ? 0.4 : 0.2,
      },
      axis: mkAxis(axisKinds[i] ?? 'none'),
      counts: counts[i],
      ...(trunc[i]
        ? { interactionsFilled: trunc[i]![0], interactionsPlayed: trunc[i]![1], overflow: trunc[i]![2] ?? 0 }
        : {}),
    }
  })
  const base = points[0]![1]
  const final = points[points.length - 1]![1]
  return {
    base,
    final,
    points: pts,
    axisPointMissing: !names.includes('axis'),
    gain: gain ?? final - base,
    // 本夹具直接构造 `points`（不走 `climbDifficultyLadder` 的截断门）⇒ 没有被截断的档位
    axisTruncated: [],
  }
}

/** 合成图行（纯函数判据不关心金档/期数，填占位；`period*`/`label`/`hp` 只在环境模式有意义） */
const HP = 100_000_000
const mkRow = (presetId: string, name: string, ladder: LadderResult, hp = HP): DifficultyCurveRow =>
  // `altPoints` 缺省空数组 = 该预设没声明 altAxes（全库仅 banyue-liuyin-lucia 一条）⇒ 图上没有补充点
  ({ presetId, name, ladder, periodKey: null, periodId: null, label: name, hp, altPoints: [], limitPoint: null })

describe('buildCurveChart（纯函数）', () => {
  it('空输入返回可画的空图（不产生 NaN / 负上界）', () => {
    const c = buildCurveChart([], HP)
    expect(c.series).toEqual([])
    expect(c.costMax).toBe(1)
    // 纵轴下限 150%（与散点页同口径：击杀线 100% 之上留出两倍血量的余量）
    expect(c.ratioMax).toBe(150)
    expect(c.costTicks[0]).toBe(0)
    for (const t of c.costTicks) expect(t).toBeLessThanOrEqual(c.costMax)
  })

  it('比例 = 伤害/血量%；上界为 50 的倍数且 ≥100；刻度覆盖到 costMax', () => {
    const rows: DifficultyCurveRow[] = [
      mkRow('a', 'A', mkLadder([[0, 45_000_000], [3, 90_000_000]], ['baseline', 'max'])),
      mkRow('b', 'B', mkLadder([[0, 20_000_000], [1, 22_000_000], [4, 30_000_000]], ['baseline', 'max', 'max'])),
    ]
    const c = buildCurveChart(rows, HP)
    expect(c.series).toHaveLength(2)
    expect(c.series[0]!.points.map(p => p.ratio)).toEqual([45, 90])
    expect(c.costMax).toBe(4)
    expect(c.ratioMax % 50).toBe(0)
    expect(c.ratioMax).toBeGreaterThanOrEqual(100)
    expect(c.costTicks[c.costTicks.length - 1]).toBe(4)
  })

  it('★ x 轴上限覆盖**所有点**（不是末点）—— 非单调曲线不得越界（2026-10-12 修）', () => {
    // 用户症状：「难度曲线右边的图像看不见，只能看见低难度的部分」。
    // 根因：costMax 原取 `s.totalCost`（= **末点** x），而口径明写 **x 不保证单调**
    // （有的杠杆减少交互 ⇒ 难度降、伤害升 = 白拿的优化，贪心优先做）。
    // ⇒ 末点 x < 中途某点 x 时，那些点的 cx 超出绘图区右边界、被 SVG 裁掉。
    // 实测（全库 97 队）：72 队非单调，3 队越界；筛成单队时最严重
    // （实测样本：某队 maxX=61.26 而末点 x=23.4 ⇒ cx=2763，viewBox 宽仅 1100）。
    const rows: DifficultyCurveRow[] = [
      // 先升后降：末点 x=2，但中途有 x=10 的点（G2 白拿）
      mkRow('a', 'A', mkLadder([[0, 10], [10, 30], [2, 40]], ['baseline', 'max', 'max'])),
    ]
    const c = buildCurveChart(rows, 100)
    expect(c.costMax).toBeGreaterThanOrEqual(10)
    // 不变量：**任何点都不得超出轴上限**（这正是「画到框外看不见」的机器判据）
    for (const s of c.series) {
      for (const p of s.points) expect(p.cost).toBeLessThanOrEqual(c.costMax + 1e-9)
    }
    // 末刻度必须落在轴上限（否则最右那批点无从读数）
    expect(c.costTicks[c.costTicks.length - 1]).toBe(c.costMax)
    // 末点 x 仍如实保留在 totalCost 里（表里「N 点」列用的是它，语义不变）
    expect(c.series[0]!.totalCost).toBe(2)
  })

  it('★ 不变量：任意点集下，所有点 x 都落在 [0, costMax] 内（防越界回归）', () => {
    // 与上一条同源，但用「乱序/回撤/平台」三种形状把不变量钉死——
    // 上一条只覆盖「先升后降」，这条覆盖「回撤多次」「末点最小」等极端。
    const shapes: [number, number][][] = [
      [[0, 10], [5, 20], [3, 25], [8, 30], [1, 35]],       // 多次回撤、末点最小
      [[0, 10], [12, 20], [0, 30]],                         // 回到起点
      [[0, 10], [0, 10], [0, 10]],                          // 全平台
      [[0, 10], [7, 20]],                                   // 单调（对照组）
    ]
    const rows = shapes.map((pts, i) => mkRow(`s${i}`, `S${i}`, mkLadder(pts, [])))
    const c = buildCurveChart(rows, 100)
    const allX = c.series.flatMap(s => s.points.map(p => p.cost))
    expect(c.costMax).toBe(Math.max(1, ...allX))
    for (const x of allX) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(c.costMax + 1e-9)
    }
  })

  it('单调不减 + 提升倍数/斜率：每队自己的 x 不对齐也照样成立', () => {
    const rows: DifficultyCurveRow[] = [
      mkRow('a', 'A', mkLadder([[0, 10], [1, 20], [4, 30], [6, 30]], ['baseline', 'axis', 'progress', 'max'])),
      mkRow('b', 'B', mkLadder([[0, 10], [3, 11]], ['baseline', 'max'])),
    ]
    for (const s of buildCurveChart(rows, 100).series) {
      for (let i = 1; i < s.points.length; i++) {
        expect(s.points[i]!.cost).toBeGreaterThanOrEqual(s.points[i - 1]!.cost)
        expect(s.points[i]!.dmg).toBeGreaterThanOrEqual(s.points[i - 1]!.dmg)
      }
      expect(s.gainX).toBeGreaterThanOrEqual(1)
      expect(s.flat).toBe(false)
    }
    const [a, b] = buildCurveChart(rows, 100).series
    expect(a!.gainX).toBe(3)
    expect(a!.totalCost).toBe(6)
    expect(b!.slope).toBeCloseTo(10 / 3, 6) // (11−10)/10 = +10% ÷ 3 点
  })

  it('平台队（一个目标都没录取）标 flat 且只有起点；代价 0 的目标不塌缩', () => {
    const flat = buildCurveChart([mkRow('f', 'F', mkLadder([[0, 45_000_000]]))], HP)
    expect(flat.series[0]!.flat).toBe(true)
    expect(flat.series[0]!.points).toHaveLength(1)
    expect(flat.series[0]!.gainPct).toBe(0)

    // G4 代价 = 0：两点同 x（0 → 0），仍是两个可画的点
    const zeroCost = buildCurveChart(
      [mkRow('z', 'Z', mkLadder([[0, 50_000_000], [0, 50_500_000]], ['baseline', 'progress']))], HP,
    )
    expect(zeroCost.series[0]!.points).toHaveLength(2)
    expect(zeroCost.series[0]!.points.every(p => p.cost === 0)).toBe(true)
    expect(zeroCost.series[0]!.flat).toBe(false)
  })
})

describe('buildCurveChart · 环境模式：血量**逐行**取（用户 2026-10-13「不同期数的血量膨胀」）', () => {
  const mk = (hp: number) => mkRow('p1', '队', mkLadder([[0, 20_000_000], [10, 40_000_000]]), hp)

  it('同一队两条道（不同期血量）⇒ ratio 各按自己的血量算，不被当期血量统一', () => {
    const c = buildCurveChart([mk(20_000_000), mk(80_000_000)], 20_000_000)
    expect(c.series).toHaveLength(2)
    // 早期期：20M/20M = 100%、40M/20M = 200%
    expect(c.series[0]!.points.map(p => p.ratio)).toEqual([100, 200])
    // 后期期（血量 4 倍）：20M/80M = 25%、40M/80M = 50%
    expect(c.series[1]!.points.map(p => p.ratio)).toEqual([25, 50])
    // ★ 若误用调用方那一个 hp，两条会算出同一组 ratio ⇒ 这条判据就是防它的
    expect(c.series[0]!.points.map(p => p.ratio)).not.toEqual(c.series[1]!.points.map(p => p.ratio))
    expect(c.series[0]!.hp).toBe(20_000_000)
    expect(c.series[1]!.hp).toBe(80_000_000)
  })

  it('道的唯一键：环境模式加期后缀（一个 presetId 可以有多条），自身实力模式 = presetId', () => {
    const envRows: DifficultyCurveRow[] = [
      { ...mk(20_000_000), periodKey: 'k0', periodId: 'pa', label: '早期' },
      { ...mk(20_000_000), periodKey: 'k1', periodId: 'pb', label: '后期' },
    ]
    const c = buildCurveChart(envRows, 20_000_000)
    expect(c.series.map(s => s.laneKey)).toEqual(['p1::k0', 'p1::k1'])
    expect(new Set(c.series.map(s => s.laneKey)).size).toBe(2) // 键唯一 ⇒ 图例/选中不会互相覆盖
    expect(c.series.map(s => s.label)).toEqual(['早期', '后期'])
    expect(buildCurveChart([mk(20_000_000)], 20_000_000).series[0]!.laneKey).toBe('p1')
  })

  it('血量缺失/非正 ⇒ 退回调用方给的血量（自身实力模式的口径），不产生 Infinity/NaN', () => {
    const c = buildCurveChart([mkRow('p1', '队', mkLadder([[0, 10_000_000]]), 0)], 50_000_000)
    expect(c.series[0]!.hp).toBe(50_000_000)
    expect(c.series[0]!.points[0]!.ratio).toBe(20)
  })
})

describe('laneKeyOf / seriesForLane：一队多道时认对 series（实机踩到的回归）', () => {
  const series = [
    { laneKey: 'p1::a1', presetId: 'p1', tag: 'first' },
    { laneKey: 'p1::a2', presetId: 'p1', tag: 'second' },
    { laneKey: 'p2', presetId: 'p2', tag: 'solo' },
  ]

  it('道键：自身实力模式 = presetId；环境模式 = presetId::periodKey', () => {
    expect(laneKeyOf('p1', null)).toBe('p1')
    expect(laneKeyOf('p1', 'a2')).toBe('p1::a2')
  })

  it('★ 同一队的两条道各认到自己的 series（按 presetId 找会全落回第一条）', () => {
    expect(seriesForLane(series, { presetId: 'p1', laneKey: 'p1::a1' })?.tag).toBe('first')
    expect(seriesForLane(series, { presetId: 'p1', laneKey: 'p1::a2' })?.tag).toBe('second')
    // ★ 回归判据：「该传 laneKey 却没传」（接线漏了）⇒ **认不到**，而不是随便落回第一条。
    //   宁可那条道不画，也不要把两条道画成同一条线（画错比不画更难发现）。
    expect(seriesForLane(series, { presetId: 'p1' })).toBeUndefined()
    // 带上 laneKey 后，第二条道**不再**拿到 first（这正是修复要保证的）
    expect(seriesForLane(series, { presetId: 'p1', laneKey: 'p1::a2' })?.tag).not.toBe('first')
  })

  it('版本轴口径（一个预设一条 series）仍能认到；认不到 ⇒ undefined，不瞎给一条', () => {
    expect(seriesForLane(series, { presetId: 'p2' })?.tag).toBe('solo')
    // 该队删了/筛选隐藏 ⇒ 认不到就 undefined（画错线比不画更糟）
    expect(seriesForLane(series, { presetId: 'p9', laneKey: 'p9::x' })).toBeUndefined()
  })
})

describe('关键次数差分（用户口径：难度上升到关键变化要标注）', () => {
  it('只认「变多」；变少 / 缺席 / 浮点噪声不标注；<1 的跃迁算变化但不算 major', () => {
    const changes = diffKeyCounts(
      { 大招: 7, 强特: 19.16, 连携: 8.9, 紊乱: 4, 乱流: 0, 失衡: 2 },
      { 大招: 8, 强特: 20.16, 连携: 9.0, 紊乱: 3, 乱流: 1, 失衡: 2.0000001, 新项: 5 },
    )
    const byLabel = Object.fromEntries(changes.map(c => [c.label, c]))
    expect(byLabel['大招']).toMatchObject({ from: 7, to: 8, delta: 1, major: true })
    expect(byLabel['强特']).toMatchObject({ major: true })          // +1.0：整数台阶
    expect(byLabel['连携']!.major).toBe(false)                      // 只跨了 0.1，不算「多一次」
    expect(byLabel['连携']!.delta).toBeCloseTo(0.1, 6)
    expect(byLabel['乱流']).toMatchObject({ major: true })
    expect(byLabel['失衡']).toBeUndefined()                        // +1e-7 浮点噪声，直接不算变化
    expect(byLabel['紊乱']).toBeUndefined()                        // 变少不标注
    expect(byLabel['新项']).toBeUndefined()                        // 上一档没有该项 = 不标注（防口径漂移）
    expect(majorChanges(changes).map(c => c.label).sort()).toEqual(['乱流', '大招', '强特'])
  })

  it('buildCurveChart：changes = 相邻档差分；jumps 只留「多了一次」的档', () => {
    const rows: DifficultyCurveRow[] = [mkRow('a', 'A', mkLadder(
      [[0, 100], [1, 200], [4, 300]],
      ['baseline', 'progress', 'max'],
      [
        { 大招: 7, 连携: 8.9, 紊乱: 0 },
        { 大招: 8, 连携: 8.95, 紊乱: 0 },  // 大招 +1（major）；连携 +0.05（minor）
        { 大招: 8, 连携: 9.9, 紊乱: 1 },   // 连携 +0.95（minor）；紊乱 +1（major）
      ],
    ))]
    const s = buildCurveChart(rows, 100).series[0]!
    expect(s.points[0]!.changes).toEqual([])
    expect(s.points[1]!.changes.map(c => c.label).sort()).toEqual(['大招', '连携'])
    expect(s.points[2]!.changes.length).toBe(2)
    // jumps = 有 major 的档位（第 2 档的 major 只有大招；第 3 档只留紊乱）
    expect(s.jumps.map(j => j.cost)).toEqual([1, 4])
    expect(s.jumps[0]!.changes.map(c => c.label)).toEqual(['大招'])
    expect(s.jumps[1]!.changes.map(c => c.label)).toEqual(['紊乱'])
  })

  it('★ T183 双向差分：变少进 downChanges、x 回落进 back', () => {
    /**
     * 用户 2026-11-02：「关键变化可以分为多列，**多的少的分别说**。**有回退之类的也要说明**。」
     * ⇒ 数据层给出双向差分（`downChanges`）+ 回退标记（`back`）；
     * **图上标注仍只取变多**（`majorChanges`），面板行 = 有 major **变多** 的档
     * （纯变少的档不算「跃迁」⇒ 不上图也不进面板——这是有意口径，不是漏项）。
     */
    const rows: DifficultyCurveRow[] = [mkRow('a', 'A', mkLadder(
      [[0, 100], [3, 200], [2, 260]],   // 第 3 点 x 回落（3 → 2）= 白拿的优化
      ['baseline', 'progress', 'max'],
      [
        { 大招: 7, 紊乱: 1 },
        { 大招: 8, 紊乱: 1 },          // 大招 +1（major up）
        { 大招: 8, 紊乱: 0 },          // 紊乱 −1（major down；这一步没有任何变多）
      ],
    ))]
    const s = buildCurveChart(rows, 100).series[0]!
    expect(s.points[0]!.downChanges).toEqual([])
    expect(s.points[0]!.back, '首点不算回退').toBe(false)
    // 第 2 点：只有变多
    expect(s.points[1]!.changes.map(c => c.label)).toEqual(['大招'])
    expect(s.points[1]!.downChanges).toEqual([])
    expect(s.points[1]!.back).toBe(false)
    // 第 3 点：只有变少 + x 回落
    expect(s.points[2]!.changes, '变少不进「变多」').toEqual([])
    expect(s.points[2]!.downChanges.map(c => [c.label, c.dir, c.delta, c.major]))
      .toEqual([['紊乱', 'down', -1, true]])
    expect(s.points[2]!.back, 'x 回落 = 回退（图上那段画虚线）').toBe(true)
    // 图上标注仍只认变多 ⇒ 纯变少的档不进 `jumps`（面板行同源）
    expect(majorChanges(s.points[2]!.downChanges), 'majorChanges 只取变多').toEqual([])
    expect(s.jumps.map(j => j.cost)).toEqual([3])
  })
})

describe('图上标注分道（防重叠）', () => {
  it('同 x / 相近的标注分到不同道；离得远的可以共用一道；道号有界', () => {
    const items = [
      { x: 100, width: 60 },  // 与 110 重叠
      { x: 110, width: 60 },
      { x: 400, width: 60 },  // 远的，可回道 0
      { x: 105, width: 60 },  // 与 100/110 重叠 ⇒ 道 2
    ]
    const lanes = assignLabelLanes(items, 3)
    expect(lanes[0]).not.toBe(lanes[1])
    expect(lanes[0]).not.toBe(lanes[3])
    expect(lanes[1]).not.toBe(lanes[3])
    expect(lanes[2]).toBe(0)
    for (const l of lanes) expect(l).toBeLessThan(3)
  })

  it('道满了也不越界（退回最空的道，返回仍在 maxLanes 内）', () => {
    const items = Array.from({ length: 6 }, (_, i) => ({ x: 100 + i, width: 80 }))
    const lanes = assignLabelLanes(items, 2)
    expect(lanes).toHaveLength(6)
    for (const l of lanes) expect(l).toBeLessThan(2)
  })

  it('估宽：中文比数字宽（否则标注会算得过窄而叠上）', () => {
    expect(estimateLabelWidth('大招+1')).toBeLessThan(estimateLabelWidth('希希芙·蛇影层数来源+12'))
  })
})

describe('标注碰撞剔除（分道之后仍会叠）', () => {
  it('同位置只留优先级高的；离得远的都留；留下的两两不重叠', () => {
    const box = (x: number, y: number, width = 60) => ({ x, y, width, height: 13 })
    const keep = pickNonOverlapping([box(100, 100), box(105, 100), box(400, 100)], [1, 5, 3])
    // 三个框：0/1 相撞、2 在远处。优先级 1>0 ⇒ 保留【第 1 个】（挤掉第 0 个），远的第 2 个照留
    expect(keep).toEqual([false, true, true])

    // 不变式：keep 出来的框两两不重叠（含斜对角相邻的情形）
    const boxes = [box(10, 10), box(20, 20), box(12, 12), box(200, 10), box(205, 11), box(300, 40)]
    const mask = pickNonOverlapping(boxes, [3, 6, 9, 1, 2, 0])
    const kept = boxes.filter((_, i) => mask[i])
    for (let i = 0; i < kept.length; i++) {
      for (let j = i + 1; j < kept.length; j++) {
        const a = kept[i]!, b = kept[j]!
        const overlap = a.x - a.width / 2 < b.x + b.width / 2 && b.x - b.width / 2 < a.x + a.width / 2
          && a.y - a.height / 2 < b.y + b.height / 2 && b.y - b.height / 2 < a.y + a.height / 2
        expect(overlap).toBe(false)
      }
    }
    expect(kept.length).toBeGreaterThan(0)
  })
})

describe('伤害归因（这一档 +N 伤害是谁贡献的）', () => {
  it('差分：新增/消失的来源都要算账；浮点噪声丢弃；按 Δ 降序', () => {
    const d = diffDmgBySource(
      { '终结技：A': 100, '乱流': 50, '普通攻击': 30 },
      { '终结技：A': 160, '乱流': 20, '连携技：B': 40, '普通攻击': 30 + 1e-9 },
    )
    expect(d.map(c => c.label)).toEqual(['终结技：A', '连携技：B', '乱流']) // 降序：+60 / +40 / −30
    expect(d[0]!.delta).toBe(60)
    expect(d[2]!.delta).toBe(-30)
    expect(d.some(c => c.label === '普通攻击')).toBe(false) // 1e-9 噪声
  })

  it('次数 ↔ 同类来源对照：按前缀/类型聚合同类伤害 Δ；无对应类别返回 null', () => {
    const dmg = diffDmgBySource(
      { '终结技：爬行恐惧': 10, '连携技：团伙作案': 5, '普通攻击（平A汇总）': 100, '乱流': 0 },
      { '终结技：爬行恐惧': 18.6, '连携技：团伙作案': 5.2, '普通攻击（平A汇总）': 95, '乱流': 3 },
    )
    expect(linkCountToDmg('大招', dmg)).toMatchObject({ label: '终结技系' })
    expect(linkCountToDmg('大招', dmg)!.delta).toBeCloseTo(8.6, 6)
    expect(linkCountToDmg('连携', dmg)!.delta).toBeCloseTo(0.2, 6)
    expect(linkCountToDmg('乱流', dmg)!.delta).toBeCloseTo(3, 6)
    // 「被挤掉」的平A也照样进对照（它是同类伤害行的净变化，不做因果声明）
    expect(linkCountToDmg('强特', dmg)).toBeNull()   // 没有强化特殊技行
    expect(linkCountToDmg('失衡', dmg)).toBeNull()   // 失衡没有对应伤害行（它是易伤窗口）
    expect(linkCountToDmg('克拉蕾·毁伤触发', dmg)).toBeNull() // 角色专属项不猜
  })

  it('摘要：正贡献取 top、被挤掉取**最负的**在前，且三段合计 ≡ 总 Δ（不漏账）', () => {
    const changes = diffDmgBySource(
      { a: 100, b: 100, c: 100, d: 100 },
      { a: 180, b: 60, c: 99, d: 140 }, // +80 / −40 / −1 / +40
    )
    const attr = attributeDmgChanges(changes, 2, 1)
    expect(attr.totalDelta).toBeCloseTo(79, 6)
    expect(attr.top.map(c => c.label)).toEqual(['a', 'd'])      // 正贡献降序
    expect(attr.squeezed.map(c => c.label)).toEqual(['b'])      // 最负的（−40），不是 −1
    expect(attr.squeezed[0]!.delta).toBe(-40)
    const sum = [...attr.top, ...attr.squeezed].reduce((s, c) => s + c.delta, 0) + attr.restDelta
    expect(sum).toBeCloseTo(attr.totalDelta, 6)                 // 其余 = −1，账对得上
  })
})

describe('轴态列文本：轴要求未满足的档位**不出数**（用户 2026-10-15 口径）', () => {
  /**
   * 判据对象 = `axisColumnText`（**展示口径的唯一事实源**，页面直接调它）。
   *
   * ## 为什么单列（这是新口径的**可读性**判据）
   *
   * 用户逐字：「**轴模式已经限定了资源要求了**……**你不算不就行了吗**」。
   * ⇒ 被截断的档位不在 `points` 里，但**必须仍被说出来**——用户要的是「低难度**不该算**」，
   * 不是「低难度**看不见**」。若本函数只读 `points`，整条曲线被截断时会显示**空白**，
   * 用户无从知道是「轴没打完」还是「页面坏了」。
   *
   * ## 负控（删掉被锁行为后本测试确实变红）
   *
   * 把 `axisColumnText` 里的 `cutText` 一行删掉 ⇒ 「截断必须点名」两条断言红。
   */
  const mk = (
    points: { kind: LadderPoint['axis']['kind']; skippedTotal?: number }[],
    axisTruncated: { reason: string }[] = [],
    axisPointMissing = false,
  ) => ({
    points: points.map(p => ({ axis: { kind: p.kind, skippedTotal: p.skippedTotal ?? 0 } })),
    axisTruncated,
    axisPointMissing,
  }) as unknown as Parameters<typeof axisColumnText>[0]

  it('轴成立的档位按标签去重计数；有截断时必须点名档数与首档理由', () => {
    // 全成立 ⇒ 只有标签，无截断提示
    expect(axisColumnText(mk([{ kind: 'complete' }, { kind: 'complete' }]))).toBe('完整轴 ×2')
    // ★ 截断必须点名（含理由）——只读 points 会显示空白，用户以为页面坏了
    const cut = axisColumnText(mk(
      [{ kind: 'complete' }],
      [{ reason: '轴没打完（专属资源不足 4 招）⇒ 资源要求未满足' }],
    ))
    expect(cut, '截断必须报出档数').toContain('⛔ 1 档不出数')
    expect(cut, '截断必须给出理由').toContain('专属资源不足 4 招')
    expect(cut, '成立的点仍要报').toContain('完整轴')
  })

  it('整条曲线被截断 ⇒ 不得显示空白（必须说明有几档不算）', () => {
    const allCut = axisColumnText(mk([], [{ reason: '轴没打完（闪能不足 8 招）⇒ 资源要求未满足' }, { reason: 'x' }]))
    expect(allCut).not.toBe('')
    expect(allCut).not.toBe('—')
    expect(allCut).toContain('⛔ 2 档不出数')
  })

  it('非轴队（无点无截断）显示 —；② 缺失时如实点名', () => {
    expect(axisColumnText(mk([])), '非轴队 = 没有要求要满足，显示占位符').toBe('—')
    expect(axisColumnText(mk([{ kind: 'complete' }], [], true))).toContain('② 轴在任何难度下都不成立')
  })
})

describe('截断提醒：要达到手填的交互要求至少需要多少难度（用户 2026-10-06 口径）', () => {
  it('纯函数：达标所需 x = 曲线右边第一个实打 ≥ 本档手填量的档（x 不单调时取最小）', () => {
    // 逐档 [手填, 实打]：档0 填41→打13（被砍）、档1 填41→打13（仍被砍）、档2 填41→打41（达标）
    const pts = [
      { x: 10, interactionsFilled: 41, interactionsPlayed: 13 },
      { x: 22, interactionsFilled: 41, interactionsPlayed: 13 },
      { x: 61, interactionsFilled: 41, interactionsPlayed: 41 },
    ]
    expect(truncationHintAt(pts, 0)).toMatchObject({ filled: 41, played: 13, cut: 28, neededX: 61 })
    expect(truncationHintAt(pts, 1)!.neededX).toBe(61)
    // 档2 自己没被砍 ⇒ 不提示
    expect(truncationHintAt(pts, 2)).toBeNull()
  })

  it('★ x 不单调时取**最小**的达标 x（「至少需要多少难度」按最省的那个档算）', () => {
    // 实测 x 会回落（杠杆减少交互 ⇒ 难度降伤害升）；达标档出现在更小的 x 上
    const pts = [
      { x: 50, interactionsFilled: 41, interactionsPlayed: 29 },
      { x: 30, interactionsFilled: 41, interactionsPlayed: 41 },  // 达标但 x 更小
      { x: 80, interactionsFilled: 41, interactionsPlayed: 41 },
    ]
    expect(truncationHintAt(pts, 0)!.neededX).toBe(30)
  })

  it('★ 整条曲线都达不到 ⇒ neededX = null + maxPlayed（不硬编一个数）', () => {
    // 实测 20 个有截断的队里 15 个是这一形态（如般岳簇：填 66 次、曲线最多打 45 次）
    const pts = [
      { x: 63.7, interactionsFilled: 66, interactionsPlayed: 45 },
      { x: 45.8, interactionsFilled: 66, interactionsPlayed: 31 },
    ]
    const h = truncationHintAt(pts, 0)!
    expect(h.neededX).toBeNull()
    expect(h.maxPlayed).toBe(45)          // 「最多只能打到 45 次」
    expect(h.cut).toBe(21)
  })

  it('触发条件：整整 1 次交互被砍，或时间线真砍了秒（亚次量化残差不算）', () => {
    expect(INTERACTION_CUT_MIN).toBe(1)
    // 差 0.43 次 = 量化残差（实测 auto-1531-1481-1451）⇒ 不提示
    expect(truncationHintAt([{ x: 36, interactionsFilled: 26, interactionsPlayed: 25.57 }], 0)).toBeNull()
    // 恰好 1 次 ⇒ 提示（阈值含等号）
    expect(truncationHintAt([{ x: 36, interactionsFilled: 26, interactionsPlayed: 25 }], 0)).not.toBeNull()
    // 交互一次没少，但时间线砍了 5s（> 引擎量化地板 1s）⇒ 也要提示
    const ovf = truncationHintAt([{ x: 47.6, interactionsFilled: 34, interactionsPlayed: 33.36, overflow: 5.49 }], 0)!
    expect(ovf.overflow).toBe(5.49)
    expect(ovf.cut).toBeCloseTo(0.64, 6)
    // 亚秒级溢出 = 量化噪声，且交互没少 ⇒ 不提示
    expect(truncationHintAt([{ x: 32, interactionsFilled: 25, interactionsPlayed: 24.93, overflow: 0.5 }], 0)).toBeNull()
  })

  it('没采到交互量的档不判断（capture 未给 ⇒ 宁可不提示也不误报）', () => {
    expect(truncationHintAt([{ x: 10, overflow: 9 }], 0)).toBeNull()
    expect(truncationHintAt([], 0)).toBeNull()
  })

  it('★ buildCurveChart 接线：truncated 只收有截断的爬梯档（全关起点不进），maxPlayed 取全曲线最大实打', () => {
    // 般岳簇形态：全程填 66、实打 45→31→25 ⇒ 每一档都被砍、且曲线内无法达标
    const rows: DifficultyCurveRow[] = [mkRow('b', '般岳', mkLadder(
      [[63.7, 100], [45.8, 200], [33.6, 300]],
      ['baseline', 'progress', 'max'],
      [],
      [[66, 45], [66, 31], [66, 25]],
    ))]
    const s = buildCurveChart(rows, 100).series[0]!
    // 全关起点（63.7，同样被砍）不进：它是曲线基准不是爬梯档，混进来 = 「起点难度更高却砍得更狠」（用户实测 2026-10-06）
    expect(s.truncated.map(p => p.cost)).toEqual([45.8, 33.6])
    expect(s.points[0]!.hint, '起点自己的截断仍在它的 hint').not.toBeNull()
    // 上限信息不靠起点进表：45 次恰是起点自己的实打量，series 与爬梯档的 hint 照样带出
    expect(s.maxPlayed).toBe(45)
    for (const p of s.truncated) {
      expect(p.hint.neededX).toBeNull()
      expect(p.hint.maxPlayed).toBe(45)
    }
    // 只有起点被砍（爬梯档都足量交付）⇒ truncated 空，但起点 hint 在——面板据此给该队一行说明，不静默消失
    const baseOnly = buildCurveChart([mkRow('o', 'O', mkLadder([[98, 10], [21, 20]], ['baseline', 'max'], [], [[41, 30.5], [15, 15]]))], 100).series[0]!
    expect(baseOnly.truncated).toEqual([])
    expect(baseOnly.points[0]!.hint).toMatchObject({ filled: 41, played: 30.5 })
    // 无截断的曲线：truncated 空、hint 全 null（提醒不出现 = 零视觉变化）
    const clean = buildCurveChart([mkRow('a', 'A', mkLadder([[0, 10], [5, 20]], ['baseline', 'max'], [], [[41, 41], [41, 41]]))], 100).series[0]!
    expect(clean.truncated).toEqual([])
    expect(clean.points.every(p => p.hint === null)).toBe(true)
    // 完全不采交互量（capture 未给）⇒ 也不提示
    const noCap = buildCurveChart([mkRow('n', 'N', mkLadder([[0, 10], [5, 20]], ['baseline', 'max']))], 100).series[0]!
    expect(noCap.truncated).toEqual([])
    expect(noCap.maxPlayed).toBeNull()
  })
})

describe('非轴参照诊断（纯函数）', () => {
  /**
   * ★ 用户口径 2026-10-16 纠正：「你说**非轴恒 ≤ 轴**，这个是我**预设的好轴**才有的关系。
   * 如果**轴内捏一些垃圾招**，可能**还不如非轴**。」
   *
   * ⇒ `axisWorseThanNoAxis` 是**诊断信号**（打轴反而亏多少），**不是判据**：
   * 它必须能**同时**返回「无信号」（好轴）与「有信号」（烂轴），否则就是假的。
   * 本用例用合成 datum 直接喂两种情形（不依赖某条预设恰好是好轴/烂轴——那会让用例随数据漂移）。
   */
  it('★ 坏轴信号：好轴无信号、烂轴报缺口（不是断言，是提示）', () => {
    // 好轴：轴 100M > 非轴 80M ⇒ 无信号
    expect(axisWorseThanNoAxis({ dmg: 100, noAxis: { dmg: 80, cost: 10 } }), '好轴不该有信号').toBeNull()
    // 平局（差 < 1e-6，浮点噪声）⇒ 无信号
    expect(axisWorseThanNoAxis({ dmg: 100, noAxis: { dmg: 100, cost: 10 } })).toBeNull()
    // 烂轴：轴 70M < 非轴 90M ⇒ 信号 = 缺口 20M（用户说的「轴里捏垃圾招」）
    expect(axisWorseThanNoAxis({ dmg: 70, noAxis: { dmg: 90, cost: 10 } }), '烂轴应报缺口').toBeCloseTo(20, 6)
    // 没采非轴 ⇒ 不判
    expect(axisWorseThanNoAxis({ dmg: 70 })).toBeNull()
  })
})
