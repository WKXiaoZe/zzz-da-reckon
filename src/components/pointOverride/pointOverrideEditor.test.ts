import { describe, expect, it } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { setup as setupCssrSsr } from '@css-render/vue3-ssr'
import PointOverridePanel from '@/components/PointOverridePanel.vue'
import PointJsonValue from '@/components/pointOverride/PointJsonValue.vue'
import { buildPointOverrideControls, describeOverride } from '@/composables/pointOverride'
import {
  buildEditorFields, filterEditorFields, resetEditorValue, setEditorValue, type PointOverrideControl,
} from '@/components/pointOverride/editorModel'
import type { PointOverride, PointRecomputeResult } from '@/types/pointOverride'

const BASELINE: Record<string, unknown> = {
  team: [{
    agentId: '1021', cinemaLevel: 0, wEngineModLevel: 1, potentialLevel: 1, potentialEnabled: true,
    wEngineId: '14102', driveDisc: { fourPieceSetId: '31200', twoPieceSetId: '', mainStats: { 4: 'critRate' } },
  }],
  enemy: { hp: 10_000_000, battleTime: 180, stunCountLock: -1 },
  globalBuffs: [{ id: 'g1', name: '测试 Buff', stat: 'atkPct', value: 10, enabled: true, targetSkillType: 'all' }],
  mechanicSettings: { 'time.comboAlignAbsorbRatio': 0.5 },
  teamMechanicSettings: {}, teammateBuffSelections: {}, wEngineEffectCoverages: {}, discEffectCoverages: {},
  anomalyUtilizationRates: { '1021': 0.5 }, anomalySettlementShares: { 'physical:1021': 0.5 },
  useStunAxis: false, stunAxes: [], stunAxisPlans: [],
}
const controls = () => buildPointOverrideControls(BASELINE) as PointOverrideControl[]
function field(knobId: string, overrides: PointOverride[] = []) {
  const hit = buildEditorFields({ controls: controls(), overrides, slots: [], enemyHp: null, battleTime: null, stunCountLock: null })
    .find(item => item.control.knobId === knobId)
  if (!hit) throw new Error(`缺少 ${knobId} 字段`)
  return hit
}
async function render(component: never, props: Record<string, unknown>): Promise<string> {
  const app = createSSRApp({ render: () => h(component, props) })
  setupCssrSsr(app)
  app.config.warnHandler = () => {}
  return renderToString(app)
}
function panelProps(overrides: PointOverride[], result: PointRecomputeResult | null = null) {
  return {
    title: '修改这一点 · 编辑器测试', overrides, controls: controls(), result,
    slots: [{ slot: 0, name: '测试角色', cinema: 0, mod: 1, potential: 1 }],
    enemyHp: 10_000_000, battleTime: 180, stunCountLock: -1,
  }
}

describe('点覆盖完整编辑器 · 六类白名单输入写入口', () => {
  const cases = [
    { name: '命座', knobId: 'cinema', raw: 6, expected: 6 },
    { name: '敌人战斗时间', knobId: 'battleTime', raw: 120, expected: 120 },
    { name: '全局 Buff', knobId: 'globalBuffEnabled', raw: false, expected: 0 },
    { name: '机制滑块', knobId: 'mechanic', raw: 80, expected: 80 },
    { name: '异常参数', knobId: 'anomalyRate', raw: 75, expected: 0.75 },
    { name: '轴开关', knobId: 'useStunAxis', raw: true, expected: 1 },
  ] as const
  for (const testCase of cases) {
    it(`${testCase.name}：控件来自真实 controls，写入 overrides 后可单项恢复`, async () => {
      const target = field(testCase.knobId)
      const next = setEditorValue([], target, testCase.raw)
      expect(next).toHaveLength(1)
      expect(next[0]).toMatchObject({ path: target.control.path, value: testCase.expected, knobId: testCase.knobId })
      const html = await render(PointOverridePanel as never, panelProps(next))
      expect(html).toContain('已修改')
      expect(html).toContain(describeOverride(next[0]!))
      expect(resetEditorValue(next, target)).toEqual([])
    })
  }

  it('异常百分比与机制标量不走同一个缩放', () => {
    expect(field('anomalyRate').percentScale).toBe(100)
    expect(field('mechanic').percentScale).toBe(1)
  })

  it('伤害结果只在父组件重算后更新；底栏复用 checks', async () => {
    const target = field('battleTime')
    const overrides = setEditorValue([], target, 120)
    const result: PointRecomputeResult = {
      damage: 1_120_000, baseDamage: 1_000_000, deltaDamage: 120_000, deltaPct: 0.12,
      overrideCount: 1, ms: 5,
      checks: [{ id: 'battleTime', label: '战斗时间', before: 180, after: 120, changed: true, detail: '尺子已改变' }],
    }
    const html = await render(PointOverridePanel as never, panelProps(overrides, result))
    expect(html).toContain('1,120,000')
    expect(html).toContain('尺子已改变')
    expect(html).toContain('非同等条件')
  })
})

describe('点覆盖完整编辑器 · 查找与结构值', () => {
  it('搜索、槽位与只看已修改是实际过滤，不只是装饰控件', () => {
    const cinema = field('cinema')
    const battle = field('battleTime')
    const overrides = setEditorValue(setEditorValue([], cinema, 6), battle, 120)
    const all = buildEditorFields({ controls: controls(), overrides, slots: [], enemyHp: null, battleTime: null, stunCountLock: null })
    const searched = filterEditorFields(all, { region: 'outer', query: '战斗时间', onlyModified: false, activeSlot: 0 })
    expect(searched.map(item => item.control.path)).toEqual(['enemy.battleTime'])
    const modified = filterEditorFields(all, { region: 'outer', query: '', onlyModified: true, activeSlot: 0 })
    expect(modified.map(item => item.control.path).sort()).toEqual(['enemy.battleTime', 'team.0.cinemaLevel'])
    const otherSlot = filterEditorFields(all, { region: 'outer', query: '', onlyModified: false, activeSlot: 1 })
    expect(otherSlot.some(item => item.control.path.startsWith('team.0.'))).toBe(false)
  })

  it('搜索、局外/局内、槽位、只看已修改和清空均有真实控件', async () => {
    const html = await render(PointOverridePanel as never, panelProps([]))
    for (const text of ['搜索参数', '局外', '局内', '角色槽位', '只看已修改', '全部清空', '恢复原值']) expect(html).toContain(text)
  })

  it('全局 Buff 整表是结构化行编辑，没有 JSON textarea', async () => {
    const target = field('globalBuffs')
    const rows = [
      { id: 'g1', name: '测试 Buff', stat: 'atkPct', value: 10, enabled: true },
      { id: 'g2', name: '第二行', stat: 'critRate', value: 25, enabled: true },
    ]
    const overrides = setEditorValue([], target, rows)
    expect(overrides[0]?.value).toEqual(rows)
    const html = await render(PointJsonValue as never, { value: rows, name: '全局 Buff', path: 'globalBuffs' })
    expect(html).toContain('添加一行')
    expect(html).toContain('删除')
    expect(html).not.toContain('<textarea')
  })
})
