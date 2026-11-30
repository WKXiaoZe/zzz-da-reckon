import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const read = (path: string) => readFileSync(root + path, 'utf8')
const calculator = read('src/views/CalculatorView.vue')
const workbench = read('src/views/WorkbenchPage.vue')

describe('四桶导航与对比规划工作台', () => {
  it('一级导航只有计算、配装、复盘、对比与规划，原顶部工具区保留', () => {
    expect(calculator).toContain('<AppHeader />')
    const goalBlock = calculator.slice(calculator.indexOf('const goals:'), calculator.indexOf('const workbenchPages'))
    expect([...goalBlock.matchAll(/label: '([^']+)'/g)].map(match => match[1])).toEqual([
      '计算', '失衡轴', '轴对比', '资源利用率', '交互扫描', '倍率表', '倍率系数记录',
      '配装', '队伍配置', '属性配置',
      '复盘', '资源池', '收益分析', '属性贡献账', '实战复盘', '代理人六维', '血量膨胀', '人工记录板',
      '对比与规划',
    ])
    expect([...goalBlock.matchAll(/key: '(calculate|loadout|review|workbench)'/g)].map(match => match[1])).toEqual([
      'calculate', 'loadout', 'review', 'workbench',
    ])
    expect(calculator).toContain('.calc-root :deep(.app-header .header-center)')
  })

  it('工作台复用既有页面与抽卡 tab，不引入求值器或新图表容器', () => {
    for (const component of [
      'TeamComparePage', 'FreeComparePage', 'PositionComparePage',
      'CharIncrementPage', 'TimeChartsPage', 'PullPlannerTab',
    ]) {
      expect(workbench).toContain(component)
    }
    expect(workbench).not.toMatch(/computeTeamCompare|computeFreeCompare|computePositionCompare|computeIncrementPass/)
    expect(workbench).not.toMatch(/<svg|<PullPlannerChart|<TeamCompareChart|<PositionCompareChart/)
    expect(workbench).toContain(':boss="selectedBoss"')
    expect(workbench).toContain(':bosses="bossPresets"')
  })

  it.each([
    ['teamCompare', 'teamCompare'],
    ['freeCompare', 'freeCompare'],
    ['breakerCompare', 'breakerCompare'],
    ['positionCompare', 'breakerCompare'],
    ['timeline', 'timeline'],
    ['timeCharts', 'timeline'],
    ['charIncrement', 'charIncrement'],
    ['pullPlanner', 'pullPlanner'],
  ])('旧入口 %s 映射到工作台 %s', (page, tool) => {
    expect(workbench).toContain(`${page}: '${tool}'`)
    expect(calculator).toContain(`'${page}'`)
  })

  it('page/view/tab 书签可恢复，导航只改导航参数并保留其它 query/hash', () => {
    expect(calculator).toContain("params.get('page') ?? params.get('view') ?? params.get('tab')")
    expect(calculator).toContain("url.searchParams.set('page', tab)")
    expect(calculator).toContain("url.searchParams.set('view', tab)")
    expect(calculator).toContain('window.history.replaceState')
    expect(calculator).not.toContain('url.search =')
    expect(calculator).not.toContain('url.hash =')
    expect(workbench).toContain("params.get('tool') ?? params.get('tab')")
    expect(workbench).toContain("url.searchParams.set('page', tool)")
  })

  it('时间图表完整壳和实战复盘仍可独立到达', () => {
    expect(workbench).toContain(`<TimeChartsPage v-else-if="activeTool === 'timeline'" />`)
    expect(calculator).toContain("{ key: 'runArchive', label: '实战复盘' }")
    expect(calculator).toContain("runArchive: lazyPage(() => import('@/views/RunArchivePage.vue'))")
    expect(workbench).not.toContain('RunArchivePage')
  })
})
