/**
 * 自由对比页「轴与指标」布局契约：控件使用独立网格，长提示不再进入 ctl-field。
 * 回归锚点：1600px 下全局 .ctl-hint 的 280px flex-basis 曾把轴块撑到 410.2px。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const pageSource = readFileSync(new URL('../FreeComparePage.vue', import.meta.url), 'utf8')
const lineChartSource = readFileSync(new URL('../../components/charts/FreeCompareLineChart.vue', import.meta.url), 'utf8')
const sectionStart = pageSource.indexOf('<!-- ===== x / y ===== -->')
const sectionEnd = pageSource.indexOf('<!-- ===== 高级条件', sectionStart)
const axisSection = pageSource.slice(sectionStart, sectionEnd)

describe('FreeComparePage 轴与指标布局', () => {
  it('控件在专属 grid，axisHint / sliceHint 各自独占说明行', () => {
    expect(sectionStart).toBeGreaterThan(-1)
    expect(sectionEnd).toBeGreaterThan(sectionStart)
    expect(axisSection).toContain('class="ctl-block axis-metrics-block"')
    expect(axisSection).toContain('class="axis-controls-grid"')
    expect(axisSection).toContain('class="axis-explanations"')
    expect(axisSection).not.toContain('class="ctl-field ctl-hint"')

    const gridEnd = axisSection.indexOf('class="axis-explanations"')
    const controls = axisSection.slice(0, gridEnd)
    const explanations = axisSection.slice(gridEnd)
    expect(controls).not.toContain('{{ axisHint }}')
    expect(controls).not.toContain('{{ sliceHint }}')
    expect(explanations).toContain('<p class="ctl-hint axis-explanation">{{ axisHint }}</p>')
    expect(explanations).toContain('<p class="ctl-hint axis-explanation">{{ sliceHint }}</p>')
  })

  it('全部 v-model、disabled/title 与 setupCode 条件保持原样', () => {
    for (const binding of [
      'v-model:value="axisId"',
      'v-model:value="metricId"',
      'v-model:value="sliceKey"',
      'v-model:value="cinemaMax"',
      'v-model:value="setupCodesText"',
    ]) expect(axisSection).toContain(binding)

    expect(axisSection).toContain(':disabled="!cinemaMaxLive"')
    expect(axisSection).toContain(`:title="cinemaMaxLive ? 'x = 影画 时枚举到几命；充当「切片 = 某角色影画」时也用它当上限' : '当前 x 维度与切片都不用这个上限（只在「x = 影画」或「切片 = 某角色影画」时生效）'"`)
    expect(axisSection).toContain(`v-if="axisId === 'setupCode'"`)
    expect(axisSection).toContain('v-if="!cinemaMaxLive" class="ctl-hint">当前不用</span>')
  })

  it('局部覆盖全局 hint 的 flex 基线，不改全局 token 或共享控件样式', () => {
    expect(pageSource).toMatch(/\.axis-controls-grid\s*\{[^}]*display:\s*grid/)
    expect(pageSource).toMatch(/\.axis-controls-grid \.ctl-hint\s*\{[^}]*flex:\s*none;[^}]*min-width:\s*0;/s)
    expect(pageSource).toMatch(/\.axis-explanations\s*\{[^}]*display:\s*grid/)
  })
})

describe('FreeComparePage 折线视角接缝', () => {
  it('页面只声明结果投影与显示开关，不再保留 SVG 几何', () => {
    expect(pageSource).toContain("import FreeCompareLineChart from '@/components/charts/FreeCompareLineChart.vue'")
    const start = pageSource.indexOf('<FreeCompareLineChart')
    const declaration = pageSource.slice(start, pageSource.indexOf('/>', start) + 2)
    expect(start).toBeGreaterThan(-1)
    for (const binding of [
      'v-else-if="viewMode === \'line\'"',
      ':levels="result.levels"',
      ':series="visibleSeries"',
      ':format="formatValue"',
      ':higher-better="resultDef.higherBetter"',
      ':show-step-gain="showStepGain"',
      ':step-label-all="stepLabelAll"',
    ]) expect(declaration).toContain(binding)
    expect(pageSource).not.toContain('<svg :viewBox=')
    expect(pageSource).not.toContain('const visibleLines = computed')
    expect(pageSource).not.toContain('const stepLabels = computed')
  })

  it('折线模块承接原坐标、线型、点标题与逐档标注实现', () => {
    for (const snippet of [
      '<svg :viewBox=',
      'const yRange = computed',
      'const visibleLines = computed',
      'const stepLabels = computed',
      'scYRangeOf(',
      'scYGridOf(',
      'scYOf(',
      ':stroke-dasharray="s.buffTitle ? \'6 4\' : undefined"',
      '{{ s.label }} · {{ levels[i]?.label }}：{{ p.text }}',
      'layoutStepLabels(points, opts)',
      'bestStepIndexByLevel(gains, props.higherBetter)',
      'return props.format(v)',
    ]) expect(lineChartSource).toContain(snippet)
  })
})
