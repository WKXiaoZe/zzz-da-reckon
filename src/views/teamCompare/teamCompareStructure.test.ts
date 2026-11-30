import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const read = (path: string) => readFileSync(root + path, 'utf8')
const shell = read('src/views/TeamComparePage.vue')
const controller = read('src/views/teamCompare/controller.ts')
const modules = ['pointPool', 'curveDisplay', 'uplift', 'configurationGenerator']
  .map(name => read(`src/views/teamCompare/${name}.ts`))
const implementation = [controller, ...modules].join('\n')
const modes = ['ScatterMode', 'CurveMode', 'SweepMode'] as const

describe('TeamComparePage 三模式结构拆分', () => {
  it('页面壳只负责共享状态、模式切换与组合，不再承载图表和求值函数', () => {
    expect(shell).toContain('useTeamCompareController()')
    for (const mode of modes) expect(shell).toContain(`./teamCompare/${mode}.vue`)
    expect(shell).not.toMatch(/computeTeamComparePoints|runDifficultyCurves|useSlotSweep/)
    expect(shell).not.toMatch(/<svg|<ChartTable|async function runCompare/)
    expect(shell.split('\n').length).toBeLessThan(100)
  })

  it('三种模式各自使用 controller 的窄接口，共享编辑器保持独立', () => {
    for (const mode of modes) {
      const source = read(`src/views/teamCompare/${mode}.vue`)
      expect(source).toContain("import type { TeamCompareController } from './controller'")
      expect(source).toContain('= props.c')
      expect(source).not.toContain('useTeamCompareController()')
      expect(source).toContain('<style scoped src="../comparePage/team-compare-page.css"></style>')
    }
    expect(read('src/views/teamCompare/SharedEditor.vue')).toContain('CustomTeamsEditor')
    expect(read('src/views/teamCompare/PointEditor.vue')).toContain('ResourcePoolView')
  })

  it('保留固定配置散点、曲线、选人和自动生成配置的既有求值入口', () => {
    for (const snippet of [
      'computeTeamComparePoints(scenario, {',
      'goldLevels: [],',
      'fixedConfigurations: true,',
      'slotOverrides: comparisonOverrides(p),',
      'runDifficultyCurves({',
      'useSlotSweep({ catalogStore, selectedBoss, selectedPhase, progress, computing })',
      'generateGoldConfigurations(scenario, source, {',
      "'zzz-compare-difficulty-weights'",
      'computeInteractionTierRows(s, {',
    ]) expect(implementation).toContain(snippet)
  })

  it('controller 只组合拥有真实状态的模块，不再堆点池与图表实现', () => {
    expect(controller.split('\n').length).toBeLessThan(1400)
    expect(modules[0]).toContain('const poolPick = ref<ComparePoolPick | null>(null)')
    expect(modules[0]).toContain('async function runTierComparison()')
    expect(modules[1]).toContain('const curveSeriesPx = computed(() =>')
    expect(modules[2]).toContain('async function runUpliftGrid()')
    expect(modules[3]).toContain('async function generateConfigurations(copyOnly: boolean)')
  })

  it('共享点编辑器在曲线摘要之前，其余模式仍在结果表之前', () => {
    const curve = read('src/views/teamCompare/CurveMode.vue')
    expect(curve.indexOf('<slot />')).toBeLessThan(curve.indexOf('曲线摘要'))
    const sharedEditor = `<PointEditor v-if="chartMode !== 'curve'"`
    expect(shell.indexOf(sharedEditor)).toBeLessThan(shell.indexOf('<SweepMode'))
    expect(shell.indexOf(sharedEditor)).toBeLessThan(shell.indexOf('<UpliftMode'))
  })
})
