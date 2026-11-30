import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createSSRApp } from 'vue'
import { renderToString } from '@vue/server-renderer'
import InteractionTierComparison from '@/components/InteractionTierComparison.vue'
import { INTERACTION_TIERS, teamComparePointId, type InteractionTierRow } from '@/composables/teamComparePointScenes'
import { fmt } from '@/utils/format'

function row(tier: InteractionTierRow['tier'], index: number): InteractionTierRow {
  const damage = 100_000_000 + index * 11_111_111
  const battleTime = 180 - index * 10
  return {
    tier,
    label: tier,
    pointId: 'teamCompare:scatter:run:team:3:' + tier,
    damage,
    dps: damage / battleTime,
    battleTime,
    deltaDamage: index * 1_234_567,
    deltaPct: index * 0.01,
    actualInteractions: index * 7,
    scene: { base: {}, delta: {} },
    warning: index === 0 ? '' : '交互策略与 manual 不同',
  }
}

describe('InteractionTierComparison', () => {
  it('四档表格逐行展示自己的原值/修改值；只有按钮事件请求计算', async () => {
    const rows = INTERACTION_TIERS.map((tier, index) => row(tier, index))
    const modified = rows[2]!
    const html = await renderToString(createSSRApp(InteractionTierComparison, {
      rows,
      activeTier: 'optimal',
      running: false,
      results: {
        [modified.pointId]: {
          damage: modified.damage + 9_876_543,
          baseDamage: modified.damage,
          deltaDamage: 9_876_543,
          deltaPct: 0.05,
          overrideCount: 1,
          ms: 1,
          checks: [{ id: 'battleTime', label: '战斗时间', before: 180, after: 120, changed: true }],
        },
      },
    }))

    for (const item of rows) {
      const start = html.indexOf('data-tier="' + item.tier + '"')
      expect(start, item.tier + ' 行必须渲染').toBeGreaterThanOrEqual(0)
      const tr = html.slice(start, html.indexOf('</tr>', start))
      expect(tr).toContain(fmt(item.damage, 0))
      expect(tr).toContain(fmt(item.dps, 0))
      expect(tr).toContain(fmt(item.actualInteractions, 2))
    }
    const optimalStart = html.indexOf('data-tier="optimal"')
    const optimal = html.slice(optimalStart, html.indexOf('</tr>', optimalStart))
    expect(optimal).toContain(fmt(modified.damage + 9_876_543, 0))
    expect(optimal).toContain('非同等条件')
    expect(optimal).toContain('战斗时间')

    const source = readFileSync(new URL('../InteractionTierComparison.vue', import.meta.url), 'utf8')
    expect(source).toContain('@click="emit(\'run\')"')
    expect(source).toContain('@click="emit(\'select\', row.tier)"')
    expect(source).not.toContain('computeInteractionTierRows')
    expect(source).not.toMatch(/\bonMounted\b|\bwatch\s*\(/)
    expect(source).toContain('点图点不会自动触发这四套引擎求值')
  })

  it('运行与交互档都进入点身份；页面点选本身不调用四档引擎', () => {
    const identity = { kind: 'scatter' as const, runId: 'run-a', presetId: 'team:a/b', goldCount: 3 }
    expect(teamComparePointId(identity, 'manual')).not.toBe(teamComparePointId({ ...identity, runId: 'run-b' }, 'manual'))
    expect(teamComparePointId(identity, 'manual')).toContain('team%3Aa%2Fb')

    const page = readFileSync(new URL('../../views/TeamComparePage.vue', import.meta.url), 'utf8')
    expect(page.match(/computeInteractionTierRows\(/g) ?? []).toHaveLength(1)
    const activate = page.slice(page.indexOf('async function activatePoolPick'), page.indexOf('async function openPointPool'))
    const inspectScatter = page.slice(page.indexOf('async function inspectScatterPoint'), page.indexOf('async function inspectSweepPoint'))
    const inspectCurve = page.slice(page.indexOf('async function inspectCurvePoint'), page.indexOf('async function inspectScatterPoint'))
    for (const path of [activate, inspectScatter, inspectCurve]) expect(path).not.toContain('computeInteractionTierRows')
    expect(page).toContain('@run="runTierComparison"')
  })

  it('未显式计算时保持空态，不伪造四档数值', async () => {
    const html = await renderToString(createSSRApp(InteractionTierComparison, {
      rows: [], activeTier: 'manual', running: false, results: {},
    }))
    expect(html).toContain('尚未计算四档')
    expect(html).not.toContain('data-tier=')
  })
})
