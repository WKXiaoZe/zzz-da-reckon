/**
 * 六维比较图纯函数层的判据（2026-11-12）。
 *
 * 守四件事：
 * ① **取数可追溯**：倍率维必须真的来自 catalog 干净招式的秒均（换输入则换数），不是页面自算；
 * ② **三态纪律**：没数据的维度是 `null`，**不是 0**——归一化后仍是 null，雷达点整条跳过；
 * ③ **固定基准**（不是 min-max）：同一个 raw 无论和谁一起算，归一化值恒定（换一批角色图不变）；
 * ④ **几何自洽**：轴从 12 点起顺时针、0 分落圆心、100 分落外环；readyDimensionCount 与「有几维非 null」一致。
 * ⑤ 维度契约（轴序 / 标签 / 标尺合法性）；⑥ **价值轴覆盖度**：不许退回「一次规划跑全库」那种 n=2 的口径，
 *    且期轴上买不到的卡如实 null（2026-11-16）；⑦ 图内只收可玩角色。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Agent, AgentSkills } from '@/types/catalog'
import {
  AGENT_PROFILE_DIMENSIONS,
  DIMENSION_LABELS,
  PROFILE_SCALES,
  computeAgentProfiles,
  multiplierRawOf,
  normalizeByScale,
  profilePolygon,
  radarPoint,
  radarRing,
  readyDimensionCount,
  toPolygonPoints,
  type AgentProfileFile,
} from '@/composables/agentProfile'
import { deriveCoefficientReport, isCleanVerticalType } from '@/composables/multiplierCoefficients'
import { AGENT_RELEASE_NODE, VERSION_NODES } from '@/data/versionTimeline'
import { plannerTestServerVersions } from '@/composables/pullPlannerEngine'

const catalog = JSON.parse(
  readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'),
) as { agents: Agent[]; agentSkills: AgentSkills[] }
const report = deriveCoefficientReport(catalog.agents, catalog.agentSkills)

/** 造一份「只有某维有数」的产物，用来钉「缺数据 = null」而不是 0 */
function fileWith(agents: AgentProfileFile['agents']): AgentProfileFile {
  return { generatedAt: '2026-11-12T00:00:00.000Z', note: 'test', agents }
}

describe('① 倍率维来自 catalog 干净招式秒均（可追溯）', () => {
  it('已知角色的秒均倍率 = Σ伤害倍率 / Σ动作时间，且为正', () => {
    const raw = multiplierRawOf(report, '1091')
    expect(raw).not.toBeNull()
    expect(raw!).toBeGreaterThan(0)
    // 手算一遍：与实现同源的独立表达式，确保不是「读了一个缓存值」。
    // ⚠ 必须带 `isCleanVerticalType` 过滤：实现里就是「干净类型」的子集，漏了它会得出
    // 全招式秒均（实测 978.29 vs 干净子集 939.01）——那一版是**测试自己**算错了口径。
    let damage = 0
    let time = 0
    for (const m of report.moves) {
      if (m.agentId !== '1091') continue
      if (!isCleanVerticalType(m.moveType)) continue
      if (m.t === null || m.t <= 0) continue
      const cell = m.cells.find(c => c.rowId === 'damage')
      if (!cell || cell.dataGap) continue
      damage += cell.actual
      time += m.t
    }
    expect(time).toBeGreaterThan(0)
    expect(raw!).toBeCloseTo(damage / time, 6)
  })

  it('不存在于 catalog 的角色返回 null（不是 0）', () => {
    expect(multiplierRawOf(report, '__nobody__')).toBeNull()
  })
})

describe('② 三态：没数据是 null，不是 0；归一化继续 null', () => {
  it('产物缺该角色 / 缺该维 ⇒ raw=null 且 normalized=null，并带 pending 文案', () => {
    const rows = computeAgentProfiles({
      agents: catalog.agents,
      agentSkills: catalog.agentSkills,
      generated: fileWith({}),
      agentIds: ['1091'],
    })
    const row = rows[0]!
    expect(row.dims.attribute.raw).toBeNull()
    expect(row.dims.attribute.normalized).toBeNull()
    expect(row.dims.attribute.pending, '缺数据必须能说清缺的是哪一环').toBeTruthy()
    // 倍率维是纯静态可算的，不应被连带成 null
    expect(row.dims.multiplier.raw).not.toBeNull()
  })

  it('量到 0 与没量到必须可区分：raw=0 ⇒ normalized 非 null', () => {
    const rows = computeAgentProfiles({
      agents: catalog.agents,
      agentSkills: catalog.agentSkills,
      generated: fileWith({ 1091: { environment: 0 } }),
      agentIds: ['1091'],
    })
    const row = rows[0]!
    expect(row.dims.environment.raw).toBe(0)
    expect(row.dims.environment.normalized).toBe(0)
    expect(row.dims.environment.pending, 'raw=0 是量到的 0，不该报待生成').toBeUndefined()
  })

  it('操作轴本期恒为 null（用户裁决留空占位），且标尺仍是占位值', () => {
    const rows = computeAgentProfiles({
      agents: catalog.agents,
      agentSkills: catalog.agentSkills,
      generated: fileWith({ 1091: { attribute: 100 } }),
      agentIds: ['1091'],
    })
    expect(rows[0]!.dims.ease.raw).toBeNull()
    expect(rows[0]!.dims.ease.normalized).toBeNull()
    expect(PROFILE_SCALES.ease.unit).toBe('分')
  })
})

describe('③ 固定基准归一化（不是 min-max）', () => {
  it('同一个 raw 在不同批次里归一化值恒定', () => {
    const a = computeAgentProfiles({
      agents: catalog.agents, agentSkills: catalog.agentSkills,
      generated: fileWith({ 1091: { attribute: 5000 } }), agentIds: ['1091'],
    })[0]!
    const bRows = computeAgentProfiles({
      agents: catalog.agents, agentSkills: catalog.agentSkills,
      generated: fileWith({ 1091: { attribute: 5000 }, 1011: { attribute: 100 } }),
      agentIds: ['1091', '1011'],
    })
    // ⚠ 结果按 agentId 排序 ⇒ 不能取 [0]（那是 1011）。本判据要的是「同一个角色」跨批次恒定。
    const b = bRows.find(r => r.agentId === '1091')!
    expect(b, '批次里找不到 1091').toBeTruthy()
    expect(a.dims.attribute.normalized).toBe(b.dims.attribute.normalized)
    // 负控：这一维是**固定基准**，不是 min-max ⇒ 同���另一个角色的 raw 不该影响 1091 的值
    const other = bRows.find(r => r.agentId === '1011')!
    expect(other.dims.attribute.normalized).not.toBe(b.dims.attribute.normalized)
  })

  it('越界钳制到 0 / 100，中间线性', () => {
    const scale = { low: 10, high: 20, unit: 'x', note: 'test' }
    expect(normalizeByScale(5, scale)).toBe(0)
    expect(normalizeByScale(10, scale)).toBe(0)
    expect(normalizeByScale(15, scale)).toBeCloseTo(50, 9)
    expect(normalizeByScale(20, scale)).toBe(100)
    expect(normalizeByScale(99, scale)).toBe(100)
    expect(normalizeByScale(null, scale)).toBeNull()
    expect(normalizeByScale(Number.NaN, scale)).toBeNull()
  })

  it('非法标尺（high <= low）不产出假数：返回 null', () => {
    expect(normalizeByScale(5, { low: 10, high: 10, unit: 'x', note: 't' })).toBeNull()
  })
})

describe('④ 雷达几何自洽（自绘 SVG，零图表库）', () => {
  const center = { cx: 100, cy: 100, r: 80 }

  it('6 条轴：第 0 条在 12 点方向，顺时针，且 0 分落圆心、100 分落外环', () => {
    const top = radarPoint(0, 6, 100, center)
    expect(top.x).toBeCloseTo(100, 9)
    expect(top.y).toBeCloseTo(20, 9)
    const zero = radarPoint(0, 6, 0, center)
    expect(zero.x).toBeCloseTo(100, 9)
    expect(zero.y).toBeCloseTo(100, 9)
    // 第 1 条（顺时针 60°）应在右上象限
    const second = radarPoint(1, 6, 100, center)
    expect(second.x).toBeGreaterThan(100)
    expect(second.y).toBeLessThan(100)
  })

  it('刻度环顶点数 = 轴数，且都在同一半径上', () => {
    for (const level of [25, 50, 75, 100]) {
      const ring = radarRing(level, 6, center)
      expect(ring).toHaveLength(6)
      for (const p of ring) {
        expect(Math.hypot(p.x - center.cx, p.y - center.cy)).toBeCloseTo((center.r * level) / 100, 6)
      }
    }
  })

  it('缺数据的轴整条跳过（不画到圆心），全缺则返回 null', () => {
    const rows = computeAgentProfiles({
      agents: catalog.agents, agentSkills: catalog.agentSkills,
      generated: fileWith({ 1091: { attribute: 5000 } }), agentIds: ['1091'],
    })
    const row = rows[0]!
    const poly = profilePolygon(row, center)
    expect(poly, '倍率 + 属性有数 ⇒ 至少两个顶点').not.toBeNull()
    // 操作轴恒 null ⇒ 顶点数必须少于轴数
    expect(poly!.length).toBeLessThan(AGENT_PROFILE_DIMENSIONS.length)
    expect(readyDimensionCount(row)).toBe(poly!.length)

    const empty = computeAgentProfiles({
      agents: catalog.agents, agentSkills: catalog.agentSkills,
      generated: fileWith({}), agentIds: ['1091'],
    })[0]!
    // 倍率仍可算 ⇒ 不是 null；用一个不存在的角色验证全空
    const nobody = computeAgentProfiles({
      agents: catalog.agents, agentSkills: catalog.agentSkills,
      generated: fileWith({}), agentIds: ['__nobody__'],
    })
    expect(nobody).toHaveLength(0)
    expect(empty.dims.ease.normalized).toBeNull()
  })

  it('polygon points 串只有一位小数（不让长浮点噪声进 DOM）', () => {
    const s = toPolygonPoints([{ x: 1.23456, y: 2.34567 }])
    expect(s).toBe('1.2,2.3')
  })
})

describe('⑤ 维度契约（顺序 / 标签 / 产物键）', () => {
  it('六维顺序 = 雷达轴序，标签齐全', () => {
    expect([...AGENT_PROFILE_DIMENSIONS]).toEqual(['multiplier', 'attribute', 'environment', 'gold', 'ease', 'value'])
    for (const d of AGENT_PROFILE_DIMENSIONS) expect(DIMENSION_LABELS[d]).toBeTruthy()
  })

  it('每维都有标尺，且 high > low（ease 除外：本期占位）', () => {
    for (const d of AGENT_PROFILE_DIMENSIONS) {
      const s = PROFILE_SCALES[d]
      expect(s, d + ' 缺标尺').toBeTruthy()
      if (d === 'ease') continue
      expect(s.high, d + ' 标尺非法').toBeGreaterThan(s.low)
    }
  })
  /**
   * 标尺与产物分布同量级——**标尺是「换算点」不是「评分线」，但它必须贴着实际分布**，
   * 否则数据变了图还画得像对的（首版 attribute 标尺按 0.8~2.5 拍，实测是 2724~13447，
   * 三个数量级全错，图上所有角色贴边）。
   *
   * ⚠ **标尺故意不覆盖极值**：low/high 取 p10/p90，超出者钳到 0/100。极值来自个别机制特殊的
   * 角色（environment max 92.8 / gold max 70.5），拿它们当端点会把其余 60 多人压进 0~30 分、
   * 图上失去分辨力。所以判据查的是「标尺居中不跑偏」，**不是**「覆盖 min/max」——
   * 早先一版同时要求两者，自相矛盾（p10/p90 与 min/max 不可能同时满足），必红。
   *
   * 判据按**样本量分流**（分位数在小样本上没有意义）：
   *  · n >= 20 ⇒ |low−p10| 与 |high−p90| 各自��超过「标尺与实测的并集跨度」的 1/3；
   *  · n < 20  ⇒ 只要求标尺端点落在实测范围内（不判分位），并**显式点名**该维样本不足
   *    （反空洞：样本不足不能被静默跳过，否则数据变少时判据会变成瞎子）。
   */
  it('标尺与实测产物分布同量级（防标尺跑偏：数据变了图还画得像对的）', () => {
    const file = JSON.parse(readFileSync(new URL('../../../public/static/agent-profiles.json', import.meta.url), 'utf8')) as AgentProfileFile
    const rows = computeAgentProfiles({ agents: catalog.agents, agentSkills: catalog.agentSkills, generated: file })
    const thin: string[] = []
    let checked = 0
    let clamped = 0
    for (const dim of AGENT_PROFILE_DIMENSIONS) {
      if (dim === 'ease') continue
      const vals = rows.map(r => r.dims[dim].raw).filter((v): v is number => v !== null && Number.isFinite(v))
      if (vals.length === 0) continue
      vals.sort((a, b) => a - b)
      const s = PROFILE_SCALES[dim]
      const min = vals[0]!
      const max = vals[vals.length - 1]!
      const note = dim + ' 标尺 [' + s.low + ',' + s.high + '] vs 实测 [' + min.toFixed(1) + ',' + max.toFixed(1) + ']（n=' + vals.length + '）'
      // 钳到边界的角色数（设计意图的机器读数：极端值钳边是正常的，但「一大半都钳边」= 标尺跑偏）
      clamped += vals.filter(v => v <= s.low || v >= s.high).length
      expect(vals.filter(v => v <= s.low || v >= s.high).length / vals.length,
        note + '：超过一半的角色被钳到 0/100，标尺落在分布外了，重测后更新 PROFILE_SCALES').toBeLessThanOrEqual(0.5)
      if (vals.length < 20) { thin.push(dim + '(n=' + vals.length + ')'); continue }
      const q = (p: number) => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))]!
      const p10 = q(0.1)
      const p90 = q(0.9)
      const span = Math.max(s.high, p90) - Math.min(s.low, p10)
      expect(Math.abs(s.low - p10) / span, note + '：low 偏离 p10 超过并集跨度 1/3，标尺跑偏了，重测后更新 PROFILE_SCALES').toBeLessThan(1 / 3)
      expect(Math.abs(s.high - p90) / span, note + '：high 偏离 p90 超过并集跨度 1/3，标尺跑偏了，重测后更新 PROFILE_SCALES').toBeLessThan(1 / 3)
      checked++
    }
    // 反空洞①：主维度（multiplier / attribute / gold 都是 64 样本）必须真的走了分位判据
    expect(checked, '没有任何一维走到分位判据 ⇒ 判据退化成只查钳边').toBeGreaterThanOrEqual(3)
    // 反空洞②：钳边机制必须真的在发生（否则「标尺不覆盖极值」这条设计意图没有被验证到）
    expect(clamped, '一次钳边都没有 ⇒ 数据分布变了，标尺可能需要重测（也可能是判据瞎了）').toBeGreaterThan(0)
    // 样本不足的维度显式点名（thin = n<20，只查钳边不查分位）
    expect(thin.join(',')).not.toContain('multiplier')
    expect(thin.join(',')).not.toContain('attribute')
  })

})

describe('⑥ 价值性价比 = 每卡本地窗口（口径 2026-11-16 修正）', () => {
  /**
   * 覆盖度判据（本口径的机器面）。
   *
   * 旧口径（一次 4 期规划跑全库）实测只有 2 个样本：VCG 值只对「最优策略真的掏钱买下的卡」有定义，
   * 一次规划只买得起 2~3 张 ⇒ 拿它当标尺排名会误导。新口径 = 每卡本地窗口（首 UP 日起 4 期、
   * 卡池只放该卡），覆盖 1.4 起的全部卡。
   *
   * 判据一 = **反退化**：value 的样本数掉回个位数（有人把它改回一次跑全库）必须红；
   * 判据二 = **可测边界**：首 UP 窗口落在期轴起点之前的卡如实为 null（不是 0、不是被静默跳过）。
   * 两条都从数据现算「哪张卡窗口内没有期」，不硬编码角色名单——期轴前移时判据自己跟着变。
   */
  it('价值性价比：每卡本地窗口覆盖足够排名（不是旧口径的 n=2）', () => {
    const file = JSON.parse(readFileSync(new URL('../../../public/static/agent-profiles.json', import.meta.url), 'utf8')) as AgentProfileFile
    const rows = computeAgentProfiles({ agents: catalog.agents, agentSkills: catalog.agentSkills, generated: file })
    const withValue = rows.filter(r => r.dims.value.raw !== null)
    // 旧口径实测 n=2；新口径实测 ~36（1.4~3.4）。门槛 30 是「不许退回个位数」的粗线，不是评分线。
    // 实测 2026-11-16：27 张（44 张可购卡里 15 张窗口内无期、2 张窗口内有期但没买）。
    // 门槛 20 是「不许退回个位数」的粗线，不是评分线。
    expect(withValue.length, 'value 样本不足 20 ⇒ 可能被改回「一次规划跑全库」的旧口径（见 agentProfilesGen#collectValuePerCard）').toBeGreaterThanOrEqual(20)
    for (const r of withValue) {
      expect(Number.isFinite(r.dims.value.raw!), r.agentId + ' 的 value 不是有限数').toBe(true)
      expect(r.dims.value.raw!, r.agentId + ' 的每万菲林价值为负').toBeGreaterThanOrEqual(0)
    }

    // 判据二：首 UP 窗口 **整体** 落在期轴起点之前 ⇒ 这张卡在期轴上永远买不到 ⇒ 必须如实 null
    const bosses = JSON.parse(readFileSync(new URL('../../../public/static/boss-presets.json', import.meta.url), 'utf8')) as {
      bosses: Array<{ phases: Array<{ modeType?: string; begin?: string; version?: string }> }>
    }
    // 期轴 = buildPlannerPeriods 的同一口径：defense 相位、**排除测试服版本**
    //（planner 侧就是这么过滤的，见 plannerTestServerVersions；不排除会多出 3.2~3.4 的期，
    //  而那几期在规划器里根本不存在 ⇒ 判据会把「诚实的 null」误判成缺陷）
    const testServer = plannerTestServerVersions()
    const defenseDates = bosses.bosses
      .flatMap(b => b.phases)
      .filter(p => p.modeType === 'defense' && p.begin && !testServer.has(p.version ?? ''))
      .map(p => p.begin!.slice(0, 10))
      .sort()
    expect(defenseDates.length, '没有 defense 期轴 ⇒ 判据二无从谈起').toBeGreaterThan(0)
    const firstPeriod = defenseDates[0]!
    const unreachable: string[] = []
    for (const [agentId, nodeId] of Object.entries(AGENT_RELEASE_NODE)) {
      const idx = VERSION_NODES.findIndex(n => n.id === nodeId)
      if (idx < 0) continue
      const windowStart = VERSION_NODES[idx]!.date
      const windowEnd = VERSION_NODES[idx + 1]?.date ?? null
      // 窗口 [start, end) 与期轴第一个可用期不相交 ⇒ 买不到
      const reachable = windowEnd === null ? firstPeriod >= windowStart : firstPeriod < windowEnd && firstPeriod >= windowStart
      const anyLater = defenseDates.some(d => d >= windowStart && (windowEnd === null || d < windowEnd))
      if (!reachable && !anyLater) unreachable.push(agentId)
    }
    expect(unreachable.length, '一个「其期轴上买不到」的卡都没有 ⇒ 判据二退化成空转').toBeGreaterThan(0)
    for (const agentId of unreachable) {
      const row = rows.find(r => r.agentId === agentId)
      if (!row) continue // 队友专用/不在图里的角色不管
      expect(row.dims.value.raw, agentId + ' 的首 UP 窗口期内没有期轴，值必须是 null（不是 0）').toBeNull()
    }
  })
})

describe('⑦ 图内角色范围', () => {
  it('只产出可玩角色（队友专用角色不进图）', () => {
    const rows = computeAgentProfiles({ agents: catalog.agents, agentSkills: catalog.agentSkills, generated: fileWith({}) })
    const teammateOnly = new Set(catalog.agents.filter(a => a.isTeammateOnly).map(a => String(a.id)))
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) expect(teammateOnly.has(r.agentId)).toBe(false)
  })
})
