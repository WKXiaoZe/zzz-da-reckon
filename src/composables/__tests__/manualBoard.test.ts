/**
 * 人工记录板的判据（纯逻辑层：模型 / diff / 版本轴 / 图几何）。
 *
 * 每条断言都对应一条**用户口径**（2026-11-29），不是我自己定的期望：
 * ① 图 = 点 + 线：点是一支队的读数，线是同一主 C 的版本序；版本 = 队伍里最新成员的 UP 版本。
 * ② 值 + 偏差：偏差参与 y 轴范围（否则须会被裁掉）；0 偏差不画须。
 * ③ 派生点：只存基点 id，「改了哪些参数」**现算**（改基点会让派生点的 diff 跟着变，这是刻意的）。
 * ④ 存档解析是幂等投影：导出→导入→导出逐字节相同，非法项丢弃。
 */
import { describe, expect, it } from 'vitest'
import {
  BOARD_SCHEMA_VERSION,
  PARAM_GROUP_LABEL,
  diffRowText,
  coveredPointIds,
  coveringPointOf,
  emptyBoardState,
  groupByMain,
  killLineDpsOf,
  latestReleaseNodeOf,
  normalizeBoardState,
  paramDiff,
  paramsInGroup,
  pointTeamKey,
  serializeBoard,
  type BoardPoint,
  type ParamEntry,
  type ReleaseAxis,
} from '@/composables/manualBoard'
import {
  MANUAL_BOARD_LAYOUT,
  SAME_NODE_SPACING,
  boardYAxisOf,
  boardYOf,
  buildManualBoardChart,
  manualBoardSvgHeight,
} from '@/composables/manualBoardChart'
import { VERSION_NODES, nodeIndexOf, releaseNodeOf } from '@/data/versionTimeline'

/** 版本轴注入（页面用同一份数据：`data/versionTimeline`） */
const AXIS: ReleaseAxis = { nodeIndexOf: nodeIndexOf as (id: string) => number, releaseNodeOf }

function params(entries: Array<[ParamEntry['group'], string, string, string]>): ParamEntry[] {
  return entries.map(([group, key, value, unit]) => ({ group, key, value, unit }))
}

function point(patch: Partial<BoardPoint> & Pick<BoardPoint, 'id' | 'mainAgentId'>): BoardPoint {
  return {
    teammates: [],
    versionNodeId: '',
    label: '',
    dps: 0,
    dpsDeviation: 0,
    params: [],
    adjustments: [],
    derivedFrom: null,
    note: '',
    createdAt: '2026-11-29T00:00:00.000Z',
    dpsSource: 'manual',
    ...patch,
  }
}

describe('① 版本轴 = 队伍里最新成员的 UP 版本', () => {
  it('取成员实装节点的最大下标（不是主 C 的）', () => {
    // 仪玄 2.0-1 + 潘引壶 2.0-1 + 卢西娅 2.3-1 ⇒ 2.3-1
    expect(latestReleaseNodeOf(['1371', '1421', '1451'], AXIS)).toBe('2.3-1')
    // 队伍里有 3.4 的角色 ⇒ 版本跟到 3.4-1（最新成员决定 x）
    expect(latestReleaseNodeOf(['1371', '1601'], AXIS)).toBe('3.4-1')
  })

  it('未知成员不参与；全未知 ⇒ null（不猜位置）', () => {
    expect(latestReleaseNodeOf(['1371', '9999'], AXIS)).toBe('2.0-1')
    expect(latestReleaseNodeOf(['9999'], AXIS)).toBeNull()
    expect(latestReleaseNodeOf([], AXIS)).toBeNull()
  })

  it('节点下标单调：越新的版本下标越大（图上的 x 方向与时间一致）', () => {
    const a = nodeIndexOf('2.0-1')
    const b = nodeIndexOf('3.0-1')
    expect(b).toBeGreaterThan(a)
    expect(VERSION_NODES.length).toBeGreaterThan(30)
  })
})

describe('② 线 = 同一主 C 按版本升序', () => {
  it('按主 C 分组，组内按版本节点升序（未知版本排最后）', () => {
    const pts = [
      point({ id: 'b', mainAgentId: '1371', versionNodeId: '3.0-1', dps: 100 }),
      point({ id: 'a', mainAgentId: '1371', versionNodeId: '2.0-1', dps: 90 }),
      point({ id: 'c', mainAgentId: '1371', versionNodeId: '', dps: 80 }),
      point({ id: 'd', mainAgentId: '1601', versionNodeId: '3.4-1', dps: 200 }),
    ]
    const lines = groupByMain(pts, AXIS)
    expect(lines.map(l => l.mainAgentId)).toEqual(['1371', '1601'])
    expect(lines[0]!.points.map(p => p.id)).toEqual(['a', 'b', 'c'])
    expect(lines[1]!.points.map(p => p.id)).toEqual(['d'])
  })

  it('组顺序 = 主 C 首次出现的顺序（同屏取色稳定）', () => {
    const pts = [
      point({ id: '1', mainAgentId: '1601' }),
      point({ id: '2', mainAgentId: '1371' }),
      point({ id: '3', mainAgentId: '1601' }),
    ]
    expect(groupByMain(pts, AXIS).map(l => l.mainAgentId)).toEqual(['1601', '1371'])
  })

  it('队伍身份 = 成员集合（顺序无关）', () => {
    const a = point({ id: 'x', mainAgentId: '1371', teammates: ['1421', '1451'] })
    const b = point({ id: 'y', mainAgentId: '1371', teammates: ['1421', '1451'] })
    expect(pointTeamKey(a)).toBe(pointTeamKey(b))
  })
})

describe('③ 派生点：修改由两侧 params 现算', () => {
  const base = params([
    ['outOfCombat', '攻击力', '2800', ''],
    ['inCombat', '失衡次数', '6', '次'],
    ['inCombat', '连携次数', '2', '次'],
  ])

  it('无改动 ⇒ 空 diff（页面不画「已修改」标记）', () => {
    expect(paramDiff(base, base.map(e => ({ ...e })))).toEqual([])
  })

  it('改值 / 增项 / 删项各出一行，且保持基点录入顺序', () => {
    const cur = params([
      ['outOfCombat', '攻击力', '3100', ''],
      ['inCombat', '失衡次数', '6', '次'],
      ['inCombat', '合轴吸收率', '40', '%'],
    ])
    const diff = paramDiff(base, cur)
    expect(diff.map(d => [d.key, d.before, d.after])).toEqual([
      ['攻击力', '2800', '3100'],
      ['连携次数', '2', undefined],
      ['合轴吸收率', undefined, '40'],
    ])
    expect(diff.map(diffRowText)).toEqual([
      '攻击力: 2800 → 3100',
      '-连携次数（原 2 次）',
      '+合轴吸收率 = 40 %',
    ])
  })

  it('单位变了也算改动（同值不同量不是没改）', () => {
    const cur = params([
      ['outOfCombat', '攻击力', '2800', '点'],
      ['inCombat', '失衡次数', '6', '次'],
      ['inCombat', '连携次数', '2', '次'],
    ])
    const diff = paramDiff(base, cur)
    expect(diff).toHaveLength(1)
    expect(diff[0]!.unit).toBe('点')
  })

  it('分组不同的同名键是两条参数（局外 / 局内不串味）', () => {
    const a = params([['outOfCombat', '生命值', '9000', '']])
    const b = params([['inCombat', '生命值', '12000', '']])
    const diff = paramDiff(a, b)
    expect(diff.map(d => d.group)).toEqual(['outOfCombat', 'inCombat'])
  })

  it('分组取值：只取本组、重复键只认第一条', () => {
    const list = params([
      ['outOfCombat', '攻击力', '2800', ''],
      ['outOfCombat', '攻击力', '9999', ''],
      ['inCombat', '失衡次数', '6', '次'],
    ])
    expect(paramsInGroup(list, 'outOfCombat').map(e => e.value)).toEqual(['2800'])
    expect(PARAM_GROUP_LABEL.inCombat).toBe('局内')
  })
})

describe('④ 存档：幂等投影 + 导出导入往返逐字节相同', () => {
  it('非法项丢弃、数值钳位、顺序无关字段规范化', () => {
    const raw = {
      schemaVersion: 99,
      points: [
        { id: 'a', mainAgentId: '1371', teammates: ['1421', 5, '', '1371'], dps: -5, dpsDeviation: -1 },
        { id: 'a', mainAgentId: '1601' },          // 重复 id ⇒ 丢
        { mainAgentId: '1601' },                    // 缺 id ⇒ 丢
        { id: 'b' },                                // 缺主 C ⇒ 丢
        'not-a-point',
      ],
    }
    const state = normalizeBoardState(raw)
    expect(state.schemaVersion).toBe(BOARD_SCHEMA_VERSION)
    expect(state.points).toHaveLength(1)
    expect(state.points[0]!.teammates).toEqual(['1421']) // 空串丢弃 + 主 C 自身剔除
    expect(state.points[0]!.dps).toBe(0)
    expect(state.points[0]!.dpsSource).toBe('manual')
  })

  it('导出 → 导入 → 导出 逐字节相同', () => {
    const state = normalizeBoardState({
      points: [
        { id: 'a', mainAgentId: '1371', dps: 123456.5, dpsDeviation: 2000, params: [{ group: 'inCombat', key: '失衡次数', value: '6', unit: '次' }] },
        { id: 'b', mainAgentId: '1371', derivedFrom: 'a', dps: 130000 },
      ],
    })
    const once = serializeBoard(state)
    const twice = serializeBoard(normalizeBoardState(JSON.parse(once)))
    expect(twice).toBe(once)
  })

  it('空存档 = 空板（不是 null）', () => {
    expect(normalizeBoardState(null)).toEqual(emptyBoardState())
    expect(normalizeBoardState({ points: 'nope' })).toEqual(emptyBoardState())
  })
})

describe('⑤ 图几何：x 落在版本轴、y 含 ± 偏差、未知版本不画', () => {
  const lines = groupByMain([
    point({ id: 'p1', mainAgentId: '1371', teammates: ['1421'], versionNodeId: '2.0-1', dps: 90000, dpsDeviation: 3000 }),
    point({ id: 'p2', mainAgentId: '1371', teammates: ['1451'], versionNodeId: '2.3-1', dps: 120000, dpsDeviation: 0 }),
    // ⚠ p3 用**时间线里查不到**的角色才代表「版本未知」：`versionNodeId` 留空 ≠ 未知，那是「自动定位」
    point({ id: 'p3', mainAgentId: '9999', versionNodeId: '', dps: 100 }),
    point({ id: 'p4', mainAgentId: '1601', versionNodeId: '3.4-1', dps: 200000 }),
  ], AXIS)

  it('点按版本节点定位；同主 C 一条线；未知版本单列不画', () => {
    const chart = buildManualBoardChart({ lines, width: 1200 })
    expect(chart.plottedCount).toBe(3)
    expect(chart.unknownVersion.map(p => p.id)).toEqual(['p3'])
    expect(chart.lines).toHaveLength(2)
    const first = chart.lines[0]!.points
    expect(first.map(p => p.point.id)).toEqual(['p1', 'p2'])
    // x 随版本节点下标单调增
    expect(first[1]!.x).toBeGreaterThan(first[0]!.x)
    // 单点线不画 polyline（linePoints 为空串），多点线才有
    expect(chart.lines[1]!.linePoints).toBe('')
    expect(chart.lines[0]!.linePoints.split(' ')).toHaveLength(2)
  })

  it('± 偏差进入 y 轴范围（须不会被裁出界）', () => {
    const chart = buildManualBoardChart({ lines, width: 1200 })
    const top = chart.lines[0]!.points[0]!
    expect(top.devLow).not.toBeNull()
    expect(top.devHigh).not.toBeNull()
    expect(top.devHigh!).toBeLessThan(top.devLow!)
    expect(top.devHigh!).toBeGreaterThanOrEqual(chart.layout.padT)
    expect(top.devLow!).toBeLessThanOrEqual(chart.layout.padT + chart.layout.plotH)
  })

  it('0 偏差不画须（null）', () => {
    const chart = buildManualBoardChart({ lines, width: 1200 })
    expect(chart.lines[0]!.points[1]!.devLow).toBeNull()
  })

  it('y 轴贴合可见范围而非 0 起底（同强度队伍不能被压平）', () => {
    const chart = buildManualBoardChart({ lines, width: 1200 })
    expect(chart.axis.min).toBeGreaterThan(0)
    expect(chart.axis.max).toBeGreaterThanOrEqual(200000)
    // 网格线都在绘图区内
    for (const t of chart.yTicks) {
      expect(t.y).toBeGreaterThanOrEqual(chart.layout.padT - 1e-6)
      expect(t.y).toBeLessThanOrEqual(chart.layout.padT + chart.layout.plotH + 1e-6)
    }
  })

  it('versionNodeId 留空 ⇒ **自动定位到队伍里最新成员的 UP 版本**（模型层的承诺，2026-11-29 修）', () => {
    // 用户实报（2026-11-29）：「菲维丹没有画进图」——原因是本函数只读 versionNodeId，
    // 留空的点永远进 unknownVersion，而模型层头注释写的是「留空 = 自动定位」。
    const autoLines = groupByMain([
      // 1371 实装 2.0-1、1421 实装 2.0-1、1451 实装 2.3-1 ⇒ 自动定位到 2.3-1
      point({ id: 'auto', mainAgentId: '1371', teammates: ['1421', '1451'], versionNodeId: '', dps: 100000 }),
    ], AXIS)
    const chart = buildManualBoardChart({ lines: autoLines, width: 1200 })
    expect(chart.unknownVersion).toHaveLength(0)
    expect(chart.plottedCount).toBe(1)
    // 定位到哪：与显式写 2.3-1 的点 x 相同
    const explicitLines = groupByMain([
      point({ id: 'exp', mainAgentId: '1371', teammates: ['1421', '1451'], versionNodeId: '2.3-1', dps: 100000 }),
    ], AXIS)
    const expChart = buildManualBoardChart({ lines: explicitLines, width: 1200 })
    expect(chart.lines[0]!.points[0]!.x).toBeCloseTo(expChart.lines[0]!.points[0]!.x, 6)
  })

  it('显式 versionNodeId 优先于自动定位（显式值不被覆盖）', () => {
    const mixed = groupByMain([
      point({ id: 'm', mainAgentId: '1371', teammates: ['1451'], versionNodeId: '2.0-1', dps: 100000 }),
    ], AXIS)
    const chart = buildManualBoardChart({ lines: mixed, width: 1200 })
    const exp = buildManualBoardChart({ lines: groupByMain([
      point({ id: 'e', mainAgentId: '1371', teammates: ['1451'], versionNodeId: '2.0-1', dps: 100000 }),
    ], AXIS), width: 1200 })
    expect(chart.lines[0]!.points[0]!.x).toBeCloseTo(exp.lines[0]!.points[0]!.x, 6)
  })

  it('退化输入不除零：空 / 单点 / 全同值', () => {
    expect(boardYAxisOf([]).max).toBeGreaterThan(boardYAxisOf([]).min)
    const same = boardYAxisOf([100000, 100000])
    expect(same.max).toBeGreaterThan(same.min)
    expect(boardYOf(100000, same, { padT: 0, plotH: 100 })).toBeGreaterThanOrEqual(0)
    const empty = buildManualBoardChart({ lines: [], width: 800 })
    expect(empty.plottedCount).toBe(0)
    expect(empty.lines).toEqual([])
    expect(empty.axis.max).toBeGreaterThan(empty.axis.min)
  })

  it('同版本同主 C 的点横向错开（不会叠成一个点）', () => {
    const dup = groupByMain([
      point({ id: 'd1', mainAgentId: '1371', teammates: ['1421'], versionNodeId: '2.0-1', dps: 90000 }),
      point({ id: 'd2', mainAgentId: '1371', teammates: ['1451'], versionNodeId: '2.0-1', dps: 91000 }),
    ], AXIS)
    const chart = buildManualBoardChart({ lines: dup, width: 1200 })
    const [a, b] = chart.lines[0]!.points
    expect(Math.abs(a!.x - b!.x)).toBeCloseTo(SAME_NODE_SPACING, 6)
    // 版本带只标「有数据的版本」
    expect(chart.bands).toHaveLength(1)
  })

  it('svh 高度 = 上边距 + 绘图高 + 下边距', () => {
    expect(manualBoardSvgHeight()).toBe(MANUAL_BOARD_LAYOUT.padT + MANUAL_BOARD_LAYOUT.plotH + MANUAL_BOARD_LAYOUT.padB)
  })
})
describe('⑥ 覆盖（支配）关系：更晚 × 更低 ⇒ 不如左上角那个点', () => {
  it('同主 C 内：更早且 DPS 不低于 ⇒ 覆盖；同版本不算', () => {
    const early = point({ id: 'e', mainAgentId: '1371', versionNodeId: '2.0-1', dps: 100 })
    const late = point({ id: 'l', mainAgentId: '1371', versionNodeId: '2.3-1', dps: 90 })
    const sameNode = point({ id: 's', mainAgentId: '1371', versionNodeId: '2.3-1', dps: 95 })
    expect(coveringPointOf(late, [early, late], AXIS)?.id).toBe('e')
    expect(coveringPointOf(sameNode, [early, sameNode], AXIS)?.id).toBe('e')
    // 同版本的两个点互相不覆盖（并列观测）
    expect(coveringPointOf(late, [late, sameNode], AXIS)).toBeNull()
    // 更高更晚的点不被更早更低的点覆盖
    expect(coveringPointOf(early, [early, late], AXIS)).toBeNull()
  })

  it('不同主 C 之间不构成覆盖（不同构筑路线）', () => {
    const a = point({ id: 'a', mainAgentId: '1371', versionNodeId: '2.0-1', dps: 500 })
    const b = point({ id: 'b', mainAgentId: '1601', versionNodeId: '3.4-1', dps: 100 })
    expect(coveringPointOf(b, [a], AXIS)).toBeNull()
    expect(coveredPointIds([a, b], AXIS).size).toBe(0)
  })

  it('版本未知的点不参与（没有 x 就没有「更晚」）', () => {
    const unknown = point({ id: 'u', mainAgentId: '1371', versionNodeId: '', dps: 1 })
    const known = point({ id: 'k', mainAgentId: '1371', versionNodeId: '2.0-1', dps: 2 })
    expect(coveringPointOf(unknown, [unknown, known], AXIS)).toBeNull()
    expect(coveringPointOf(known, [unknown, known], AXIS)).toBeNull()
  })

  it('多个候选覆盖者时取最靠近目标的那个（更好解释）', () => {
    const far = point({ id: 'f', mainAgentId: '1371', versionNodeId: '1.0-1', dps: 300 })
    const near = point({ id: 'n', mainAgentId: '1371', versionNodeId: '2.3-1', dps: 150 })
    const target = point({ id: 't', mainAgentId: '1371', versionNodeId: '2.4-1', dps: 100 })
    expect(coveringPointOf(target, [far, near, target], AXIS)?.id).toBe('n')
  })
})

describe('⑦ 斩杀线 / 三人头像 / 图上的覆盖标记', () => {
  it('斩杀线 DPS = 总血 ÷ 战斗时间；非法入参 ⇒ null', () => {
    expect(killLineDpsOf(3_347_325_000, 180)).toBeCloseTo(18_596_250, 0)
    expect(killLineDpsOf(0, 180)).toBeNull()
    expect(killLineDpsOf(100, 0)).toBeNull()
    expect(killLineDpsOf(Number.NaN, 180)).toBeNull()
  })

  it('斩杀线在图内给 y；超出纵轴范围 ⇒ y = null（页面画「在画面之上/之下」）', () => {
    const lines = groupByMain([
      point({ id: 'k1', mainAgentId: '1371', versionNodeId: '2.0-1', dps: 100 }),
      point({ id: 'k2', mainAgentId: '1371', versionNodeId: '2.3-1', dps: 200 }),
    ], AXIS)
    const inside = buildManualBoardChart({ lines, width: 1200, axis: AXIS, killLineDps: 150 })
    expect(inside.killLine?.value).toBe(150)
    expect(inside.killLine?.y).not.toBeNull()
    const outside = buildManualBoardChart({ lines, width: 1200, axis: AXIS, killLineDps: 10_000_000 })
    expect(outside.killLine?.y).toBeNull()
    const off = buildManualBoardChart({ lines, width: 1200, axis: AXIS })
    expect(off.killLine).toBeNull()
  })

  it('每个点带三人头像槽（主 C 在前）；没配图 ⇒ src 为 null（页面画首字圆点）', () => {
    const lines = groupByMain([
      point({
        id: 'av', mainAgentId: '1371', teammates: ['1421', '1451'], versionNodeId: '2.3-1', dps: 100,
        avatars: { '1421': '/assets/agents/1421.png' },
      }),
    ], AXIS)
    const slots = buildManualBoardChart({ lines, width: 1200, axis: AXIS }).lines[0]!.points[0]!.avatars
    expect(slots.map(s => s.agentId)).toEqual(['1371', '1421', '1451'])
    expect(slots.map(s => s.src)).toEqual([null, '/assets/agents/1421.png', null])
  })

  it('图上的点带 coveredById（同主 C 覆盖；不同主 C 不带）', () => {
    const lines = groupByMain([
      point({ id: 'c1', mainAgentId: '1371', versionNodeId: '2.0-1', dps: 300 }),
      point({ id: 'c2', mainAgentId: '1371', versionNodeId: '2.4-1', dps: 100 }),
      point({ id: 'c3', mainAgentId: '1601', versionNodeId: '3.4-1', dps: 50 }),
    ], AXIS)
    const chart = buildManualBoardChart({ lines, width: 1200, axis: AXIS })
    const flat = chart.lines.flatMap(l => l.points)
    expect(flat.find(p => p.point.id === 'c2')!.coveredById).toBe('c1')
    expect(flat.find(p => p.point.id === 'c1')!.coveredById).toBeNull()
    expect(flat.find(p => p.point.id === 'c3')!.coveredById).toBeNull()
  })

  it('存档解析保留合法头像表、丢掉空值与非字符串', () => {
    const st = normalizeBoardState({
      points: [{ id: 'x', mainAgentId: '1371', avatars: { '1371': '/a.png', '1421': '', '1451': 7 } }],
    })
    expect(st.points[0]!.avatars).toEqual({ '1371': '/a.png' })
    const none = normalizeBoardState({ points: [{ id: 'y', mainAgentId: '1371', avatars: {} }] })
    expect(none.points[0]!.avatars).toBeUndefined()
  })
})
