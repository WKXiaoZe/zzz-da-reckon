import { describe, expect, it } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../../..')
const shellPath = resolve(root, 'src/views/TimeChartsPage.vue')
const tabPath = (name: string) => resolve(root, `src/views/timeCharts/${name}Tab.vue`)

const shell = readFileSync(shellPath, 'utf8')
const timelineTab = readFileSync(tabPath('Timeline'), 'utf8')
const tabSources = Object.fromEntries(
  ['DirectDamage', 'NewCharacter', 'SlotCompare', 'FilmSim', 'PullPlanner'].map(name => [
    name,
    readFileSync(tabPath(name), 'utf8'),
  ]),
)

describe('TimeCharts 标签壳（纯搬移拆分）', () => {
  it('六个标签按旧纵向顺序注册，默认队伍演变', () => {
    expect(shell).toContain("const activeTab = ref('timeline')")
    const tabNames = [...shell.matchAll(/<n-tab-pane name="([^"]+)"/g)].map(m => m[1])
    expect(tabNames).toEqual([
      'timeline',
      'directDamage',
      'newCharacter',
      'slotCompare',
      'filmSim',
      'pullPlanner',
    ])
  })

  it('壳只挂载六个标签组件，共享参数与持久化键保持原样', () => {
    for (const name of ['Timeline', 'DirectDamage', 'NewCharacter', 'SlotCompare', 'FilmSim', 'PullPlanner']) {
      expect(shell).toContain(`<${name}Tab`)
      expect(shell).not.toContain(`@/components/charts/${name}Chart.vue`)
    }
    expect(shell).toContain('v-model:main-agent-id="mainAgentId"')
    expect(shell).toContain('v-model:selected-boss-id="selectedBossId"')
    expect(shell).toContain('v-model:budget="budget"')
    expect(shell).toContain('v-model:candidate-pool="candidatePool"')
    expect(shell).toContain("const CANDIDATE_POOL_KEY = 'zzz-timeline-candidate-pool'")
    expect(shell).not.toContain('useRoute')
    expect(shell).not.toContain('useRouter')
    expect(shell).not.toContain('队伍强度随版本演变')
    expect(shell).not.toContain('多队并存强度')
    expect(shell).not.toContain('各版本节点明细')
  })

  it('其余五个标签各自挂载原图组件并拥有自己的布局', () => {
    const chartNames = {
      DirectDamage: 'DirectDamageChart',
      NewCharacter: 'NewCharacterChart',
      SlotCompare: 'SlotCompareChart',
      FilmSim: 'FilmSimChart',
      PullPlanner: 'PullPlannerChart',
    }
    for (const [tab, chart] of Object.entries(chartNames)) {
      expect(tabSources[tab]).toContain(`<${chart}`)
      expect(tabSources[tab]).toContain('timelineSvgWidth')
    }
    expect(tabSources.DirectDamage).toContain('buildDirectDamageTimeline')
    expect(tabSources.NewCharacter).toContain(':phase="phase"')
    expect(tabSources.SlotCompare).toContain(':selected-boss-id="selectedBossId"')
    expect(tabSources.FilmSim).toContain(':axis-nodes="axisNodes"')
    expect(tabSources.PullPlanner).toContain(':bosses="bosses"')
  })

  it('队伍演变标签保留 Chart 1 / Chart 2 / 明细表三块原模板', () => {
    expect(timelineTab).toContain('title="队伍强度随版本演变"')
    expect(timelineTab).toContain('多队并存强度')
    expect(timelineTab).toContain('title="各版本节点明细"')
    expect(timelineTab).toContain('<ChartHoverCard')
    expect(timelineTab).toContain('<ChartLegend')
    expect(timelineTab).toContain('<ChartTable')
    expect(timelineTab).toContain('buildTimelineChart')
    expect(timelineTab).toContain('computeStrengthBands')
  })

  it('队伍演变标签样式随组件走，壳样式只剩容器', () => {
    expect(existsSync(resolve(root, 'src/views/timeCharts/timeline-tab.css'))).toBe(true)
    const shellCss = readFileSync(resolve(root, 'src/views/timeCharts/TimeChartsPage.css'), 'utf8')
    expect(shellCss).toContain('.time-charts-page')
    expect(shellCss).not.toContain('.strength-label')
    const tabCss = readFileSync(resolve(root, 'src/views/timeCharts/timeline-tab.css'), 'utf8')
    expect(tabCss).toContain('.strength-label')
    expect(tabCss).toContain('.swap-line')
  })
})
