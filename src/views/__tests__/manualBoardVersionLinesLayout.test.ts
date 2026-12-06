/**
 * P5 版本持续线 UI 布局与接缝契约。
 * 继承/来源语义由 composables/__tests__/versionScenarioLines.test.ts 覆盖；
 * 这里锁定页面确实接到同一 adapter / store / 21Y 投影 / 求值与图表，而非再造一套。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { METRICS, metricOptions } from '@/composables/freeCompare/metrics'

const pageSource = readFileSync(new URL('../ManualBoardPage.vue', import.meta.url), 'utf8')
const panelSource = readFileSync(new URL('../../components/manualBoard/VersionScenarioLinesPanel.vue', import.meta.url), 'utf8')

describe('人工对账操作台 · 版本持续线布局', () => {
  it('P4 双场景仍是默认；持续线是同一操作台内的清晰模式，不新建第二套图表', () => {
    expect(pageSource).toContain("const workbenchMode = ref<'dual' | 'versionLines'>('dual')")
    expect(pageSource).toContain('data-testid="workbench-view-mode"')
    expect(pageSource).toContain('<n-radio-button value="dual">双场景对比（默认）</n-radio-button>')
    expect(pageSource).toContain('<n-radio-button value="versionLines">版本持续线</n-radio-button>')
    expect(pageSource).toContain("v-if=\"workbenchMode === 'dual' && workbenchDraft\"")
    expect(pageSource).toContain("v-else-if=\"workbenchMode === 'versionLines'\"")
    expect(pageSource).toContain("import VersionScenarioLinesPanel from '@/components/manualBoard/VersionScenarioLinesPanel.vue'")
    expect(pageSource).toContain("import FreeCompareLineChart from '@/components/charts/FreeCompareLineChart.vue'")
    expect(pageSource).toContain("import ChartLegend from '@/components/charts/ChartLegend.vue'")
    expect(pageSource).toContain(':series="workbenchVisibleSeries"')
    expect(pageSource).toContain("v-if=\"workbenchMode === 'dual'\">\n            <h3>delta 图")
    expect(pageSource).not.toContain('WorkbenchChartHost')
    expect(panelSource).not.toContain('<svg')
  })

  it('锚角色 / 生态位 metadata / 既有完整三人队伍点可建线；同点同版本保持独立 id', () => {
    for (const snippet of [
      'data-testid="version-line-anchor"',
      '生态位 metadata',
      'data-testid="version-line-point"',
      'data-testid="add-version-line"',
      'membersOf(point).length === 3',
      'Boolean(point.poolScene ?? point.scene)',
      'versionScenarioLineFromPoint(point, {',
      'const id = newLineId()',
      'globalThis.crypto?.randomUUID?.()',
      'store.saveVersionLine(line)',
      'store.removeVersionLine(line.id)',
      '再次点击可对同一点 / 同版本继续新增',
    ]) expect(panelSource).toContain(snippet)
    expect(panelSource).not.toContain('sourcePointId].id')
    expect(panelSource).not.toContain('baseVersionId].id')
  })

  it('生态位筛选与分组只过滤显示，不改配置、继承或求值集合', () => {
    expect(panelSource).toContain('data-testid="version-line-niche-filter"')
    expect(panelSource).toContain('data-testid="version-line-group"')
    expect(panelSource).toContain('props.nicheFilter.includes(line.niche)')
    expect(panelSource).toContain("const niche = line.niche || '未标生态位'")
    expect(pageSource).toContain('const versionSchedule = computed(() => adaptVersionScenarioLines(store.versionLines))')
    expect(pageSource).toContain('const projected = activeWorkbenchCachedResult.value')
    expect(pageSource).toContain('versionNicheFilter.value.includes(line.niche)')
    expect(pageSource).toContain('@update:niche-filter="versionNicheFilter = $event"')
    expect(pageSource).toContain('@update:group-by-niche="versionGroupByNiche = $event"')
    expect(pageSource).toContain('@changed="markVersionLinesChanged"')
    expect(pageSource).not.toContain('watch(versionNicheFilter')
    expect(pageSource).not.toContain('watch(versionGroupByNiche')
    expect(pageSource.match(/versionRevision\.value \+= 1/g)).toHaveLength(1)
    const changedBlock = pageSource.slice(pageSource.indexOf('function markVersionLinesChanged'), pageSource.indexOf('watch(workbenchMode'))
    expect(changedBlock).not.toContain('versionNicheFilter')
    expect(changedBlock).not.toContain('versionGroupByNiche')
  })

  it('逐版设置 override / 显式缺场景 / 恢复继承均经 adapter helper 与 store 持久化', () => {
    for (const snippet of [
      '目标版本',
      'override 来源（另一既有完整队伍点）',
      'data-testid="set-version-override"',
      'data-testid="set-version-missing"',
      'data-testid="restore-version-inheritance"',
      'store.saveVersionLine(withVersionScenarioOverride(raw, versionId, source))',
      'store.saveVersionLine(withVersionScenarioOverride(raw, versionId, null))',
      'store.saveVersionLine(withVersionScenarioOverride(raw, versionId, undefined))',
    ]) expect(panelSource).toContain(snippet)
  })

  it('逐版实际队伍与 base/override/inherited/missing/before-up 来源直接展示 adapter cells 和 issues', () => {
    expect(pageSource).toContain("import { adaptVersionScenarioLines } from '@/composables/versionScenarioLines'")
    expect(panelSource).toContain('data-testid="version-line-issues"')
    expect(panelSource).toContain('v-for="issue in schedule.issues"')
    expect(panelSource).toContain('v-for="cell in line.cells"')
    expect(panelSource).toContain('data-testid="version-effective-cell"')
    for (const snippet of [
      'cell.status',
      'memberNames(cell.members)',
      'cell.sourceVersionId',
      'cell.sourcePointId',
      'cell.reason',
      'vs-status-missing',
      'vs-status-unknown-up',
      'vs-status-before-up',
      'vs-status-override',
    ]) expect(panelSource).toContain(snippet)
    expect(panelSource).not.toContain('function inherit')
    expect(panelSource).not.toContain('function resolveScenario')
  })

  it('21Y 全部来自 METRICS；切 Y / 图例只 project 同批单元，HP% 与非伤害不交 UI 自算', () => {
    expect(METRICS).toHaveLength(21)
    expect(metricOptions().map(option => option.value)).toEqual(METRICS.map(metric => metric.id))
    expect(pageSource).toContain('const workbenchMetricOptions = metricOptions()')
    expect(pageSource).toContain('projectWorkbenchResult(')
    expect(pageSource).toContain('const workbenchVisibleSeries = computed(() => workbenchLegend.filter')
    expect(pageSource).toContain('formatMetric(workbenchMetricDef.value, value)')
    expect(panelSource).not.toContain('teamTotalDamage')
    expect(panelSource).not.toContain('enemy.hp')
    expect(panelSource).not.toContain('computeWorkbenchFreeCompare')
  })

  it('main / Worker 共用完整求值、取消与 runId 防陈旧；单系列错误不阻塞其它系列', () => {
    expect(pageSource).toContain("import { runWorkbenchComparison } from '@/workers/freeCompareClient'")
    expect(pageSource).toContain('const scenes = cloneConfigState(activeWorkbenchScenes.value)')
    expect(pageSource).toContain('const variable = cloneConfigState(activeWorkbenchVariable.value)')
    expect(pageSource).toContain("preferWorker: workbenchExecution.value === 'worker'")
    expect(pageSource).toContain('const serial = ++workbenchRunSerial')
    expect(pageSource).toContain('if (serial !== workbenchRunSerial || controller.signal.aborted) return')
    expect(pageSource).toContain('workbenchController?.abort()')
    expect(pageSource).toContain('const cached = activeCachedResult.value')
    expect(pageSource).toContain('cached.workbenchErrors ?? {}')
    expect(pageSource).toContain('（N/A，不补 0）')
    expect(pageSource).toContain('versionEvaluatedScenes.value = cloneConfigState(scenes)')
    expect(pageSource).toContain('versionEvaluatedVariable.value = cloneConfigState(variable)')
  })

  it('版本成本只数 adapter scenario 非 null；总格与求值数分开，全 null 禁止运行', () => {
    const costBlock = pageSource.slice(pageSource.indexOf('const workbenchGridCost'), pageSource.indexOf('const workbenchStale'))
    expect(costBlock).toContain('const workbenchGridCost')
    expect(costBlock).toContain('activeWorkbenchScenes.value.length * activeWorkbenchVariable.value.options.length')
    expect(costBlock).toContain('line.cells.filter(cell => cell.scenario !== null).length')
    expect(pageSource).toContain('data-testid="version-evaluation-cost"')
    expect(pageSource).toContain('adapter 有效场景 {{ workbenchCost }} 个，最多 {{ workbenchCost }} 次完整求值')
    expect(pageSource).toContain('UP 前 / missing 不计求值；全 null 禁止运行')
    expect(pageSource).toContain('workbenchCost.value === 0 || workbenchRunning.value')
    expect(pageSource).toContain('workbenchRunning || workbenchCost === 0')
  })

  it('未运行或 stale 的版本持续线不能导出 CSV；dual 既有导出不变', () => {
    expect(pageSource).toContain(':disabled="!workbenchCanExportCsv"')
    const gateBlock = pageSource.slice(pageSource.indexOf('const workbenchCanExportCsv'), pageSource.indexOf('const workbenchMetricDef'))
    expect(gateBlock).toContain('Boolean(versionCachedResult.value)')
    expect(gateBlock).toContain('versionEvaluatedRevision.value >= 0')
    expect(gateBlock).toContain('!workbenchStale.value')
    expect(gateBlock).not.toContain('versionRevision.value >= 0')
    const exportBlock = pageSource.slice(pageSource.indexOf('function exportWorkbenchCsv'), pageSource.indexOf('async function importWorkbenchBoard'))
    expect(exportBlock).toContain('!versionCachedResult.value || versionEvaluatedRevision.value < 0 || workbenchStale.value')
    expect(exportBlock).toContain('尚未完成当前配置的有效求值，不能导出 CSV')
    expect(exportBlock).toContain("versionMode ? 'zzz-version-scenario-lines.csv' : 'zzz-manual-workbench.csv'")
  })

  it('版本分支读取统一 activeWorkbenchCachedResult；切 Y 不 run，stale 只用上次求值快照', () => {
    const activeBlock = pageSource.slice(pageSource.indexOf('const activeWorkbenchCachedResult'), pageSource.indexOf('const workbenchGridCost'))
    expect(activeBlock).toContain('projectWorkbenchResult(')
    expect(activeBlock).toContain('workbenchMetricId.value')
    expect(activeBlock).toContain('workbenchSlots.value.length > 0 ? workbenchSlots.value : undefined')
    expect(activeBlock).toContain('useVersionSnapshot ? versionEvaluatedScenes.value')
    expect(activeBlock).toContain('useVersionSnapshot ? versionEvaluatedVariable.value!')
    const displayStart = pageSource.indexOf('const workbenchDisplayResult')
    const versionBranch = pageSource.slice(displayStart, pageSource.indexOf('  const point = workbenchSourcePoint.value', displayStart))
    expect(versionBranch).toContain('const projected = activeWorkbenchCachedResult.value')
    expect(versionBranch).not.toContain('versionCachedResult')
    expect(versionBranch).not.toContain('runWorkbench(')
    const displayWatchStart = pageSource.indexOf('watch([workbenchRevision, workbenchMetricId, workbenchSlots]')
    const displayWatch = pageSource.slice(displayWatchStart, pageSource.indexOf('const workbenchSplitReason', displayWatchStart))
    expect(displayWatch).not.toContain('runWorkbench(')
    expect(displayWatch).not.toContain('versionRevision')
    expect(displayWatch).not.toContain('versionCachedResult.value = null')
  })

  it('1440×1000 可用响应式网格，新增样式只使用 app/wa 颜色令牌', () => {
    expect(panelSource).toContain('grid-template-columns: minmax(160px, 1fr)')
    expect(panelSource).toContain('min-width: 980px')
    expect(panelSource).toContain('@media (max-width: 1100px)')
    expect(panelSource).toContain('@media (max-width: 640px)')
    expect(pageSource).toContain('.wb-chart-grid.wb-version-chart')
    const style = panelSource.slice(panelSource.indexOf('<style scoped>'))
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/)
    for (const token of style.match(/var\(--([a-z0-9-]+)\)/g) ?? []) {
      expect(token.startsWith('var(--app-') || token.startsWith('var(--wa-') || token.startsWith('var(--radius-')).toBe(true)
    }
  })
})
