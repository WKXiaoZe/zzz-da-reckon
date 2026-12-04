import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeTypes, parse as parseTemplate, type ElementNode, type RootNode, type TemplateChildNode } from '@vue/compiler-dom'
import { parse as parseSfc } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

interface ChartCounts {
  roots: number
  texts: number
  value: number
  reference: number
  tooltip: number
  axis: number
}

interface ChartAudit {
  counts: ChartCounts
  issues: string[]
}

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))

function staticAttr(node: ElementNode, name: string): string | undefined {
  const prop = node.props.find(candidate => candidate.type === NodeTypes.ATTRIBUTE && candidate.name === name)
  if (prop?.type !== NodeTypes.ATTRIBUTE) return undefined
  return prop.value?.content ?? ''
}

/** 与生产模板共用同一份源码：负向 fixture 只变异内存字符串，不改生产文件。 */
function auditChartSource(source: string, filename = 'fixture.vue'): ChartAudit {
  const counts: ChartCounts = { roots: 0, texts: 0, value: 0, reference: 0, tooltip: 0, axis: 0 }
  const issues: string[] = []
  const parsed = parseSfc(source, { filename })
  issues.push(...parsed.errors.map(error => error.message))
  if (!parsed.descriptor.template) {
    return { counts, issues: [...issues, 'missing template'] }
  }

  const ast = parseTemplate(parsed.descriptor.template.content)
  const rootNames = new Set<string>()

  function visit(node: RootNode | TemplateChildNode, inheritedRoot: string | null): void {
    if (node.type !== NodeTypes.ROOT && node.type !== NodeTypes.ELEMENT) return

    let currentRoot = inheritedRoot
    if (node.type === NodeTypes.ELEMENT) {
      if (node.tag === 'svg') {
        counts.roots += 1
        currentRoot = staticAttr(node, 'data-chart-root') || null
        if (!currentRoot) {
          issues.push('<svg> missing data-chart-root')
        } else if (rootNames.has(currentRoot)) {
          issues.push(`duplicate data-chart-root: ${currentRoot}`)
        } else {
          rootNames.add(currentRoot)
        }
      }

      if (node.tag === 'text') {
        counts.texts += 1
        const hasLabel = staticAttr(node, 'data-chart-label') !== undefined
        const kind = staticAttr(node, 'data-chart-label-kind')
        const hasAxis = staticAttr(node, 'data-chart-axis') !== undefined

        if (!currentRoot) issues.push('<text> without data-chart-root')
        if (hasLabel) {
          if (kind === 'value' || kind === 'reference' || kind === 'tooltip') {
            counts[kind] += 1
          } else {
            issues.push('<text> has missing/invalid data-chart-label-kind')
          }
        } else if (hasAxis) {
          counts.axis += 1
        } else {
          issues.push('unclassified <text>: expected data-chart-label or data-chart-axis')
        }

        if (hasAxis && hasLabel) issues.push('axis text cannot also be chart label')
        if (!hasLabel && kind !== undefined) issues.push('data-chart-label-kind without data-chart-label')
      }
    }

    for (const child of node.children) visit(child, currentRoot)
  }

  visit(ast, null)
  return { counts, issues }
}

const expectedFiles: Array<{ file: string } & ChartCounts> = [
  { file: 'src/components/ImpactChart.vue', roots: 1, texts: 4, value: 1, reference: 0, tooltip: 1, axis: 2 },
  { file: 'src/views/teamCompare/CurveMode.vue', roots: 2, texts: 11, value: 3, reference: 3, tooltip: 1, axis: 4 },
  { file: 'src/views/teamCompare/ScatterMode.vue', roots: 1, texts: 7, value: 0, reference: 2, tooltip: 1, axis: 4 },
  { file: 'src/components/charts/DirectDamageChart.vue', roots: 1, texts: 4, value: 1, reference: 1, tooltip: 0, axis: 2 },
  { file: 'src/components/charts/NewCharacterChart.vue', roots: 1, texts: 3, value: 0, reference: 1, tooltip: 0, axis: 2 },
  { file: 'src/components/charts/SliceGridChart.vue', roots: 1, texts: 2, value: 0, reference: 0, tooltip: 0, axis: 2 },
  { file: 'src/components/charts/SlotCompareChart.vue', roots: 1, texts: 2, value: 0, reference: 0, tooltip: 0, axis: 2 },
  { file: 'src/components/charts/SubstatCurveChart.vue', roots: 1, texts: 4, value: 0, reference: 1, tooltip: 0, axis: 3 },
  { file: 'src/components/charts/FilmSimChart.vue', roots: 1, texts: 4, value: 0, reference: 1, tooltip: 0, axis: 3 },
  { file: 'src/components/charts/PullPlannerChart.vue', roots: 1, texts: 6, value: 2, reference: 0, tooltip: 0, axis: 4 },
]

function readChart(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8')
}

describe('P0-3a chart label source contract', () => {
  for (const expected of expectedFiles) {
    it(`classifies every SVG text in ${expected.file}`, () => {
      const { counts, issues } = auditChartSource(readChart(expected.file), expected.file)
      expect(issues).toEqual([])
      expect(counts).toEqual({
        roots: expected.roots,
        texts: expected.texts,
        value: expected.value,
        reference: expected.reference,
        tooltip: expected.tooltip,
        axis: expected.axis,
      })
    })
  }

  it('locks the non-zero 11-root / 47-text inventory and all label kinds', () => {
    const total = expectedFiles.reduce<ChartCounts>((sum, expected) => {
      const { counts, issues } = auditChartSource(readChart(expected.file), expected.file)
      expect(issues).toEqual([])
      for (const key of ['roots', 'texts', 'value', 'reference', 'tooltip', 'axis'] as const) {
        sum[key] += counts[key]
      }
      return sum
    }, { roots: 0, texts: 0, value: 0, reference: 0, tooltip: 0, axis: 0 })

    expect(total).toEqual({ roots: 11, texts: 47, value: 7, reference: 9, tooltip: 3, axis: 28 })
    expect(total.value + total.reference + total.tooltip).toBe(19)
    expect(total.value).toBeGreaterThan(0)
    expect(total.reference).toBeGreaterThan(0)
    expect(total.tooltip).toBeGreaterThan(0)
    expect(total.axis).toBeGreaterThan(0)
  })

  it('negative fixture: a label missing its chart root is rejected, then restored green', () => {
    const source = readChart('src/components/ImpactChart.vue')
    const mutated = source.replace(' data-chart-root="impact-2d"', '')
    expect(mutated).not.toBe(source)
    expect(auditChartSource(mutated).issues.join('\n')).toContain('missing data-chart-root')
    expect(auditChartSource(source).issues).toEqual([])
  })

  it('negative fixture: an axis tick mislabeled as data is rejected, then restored green', () => {
    const source = readChart('src/components/ImpactChart.vue')
    const mutated = source.replace(
      'data-chart-axis="y-tick"',
      'data-chart-axis="y-tick" data-chart-label data-chart-label-kind="value"',
    )
    expect(mutated).not.toBe(source)
    expect(auditChartSource(mutated).issues.join('\n')).toContain('axis text cannot also be chart label')
    expect(auditChartSource(source).issues).toEqual([])
  })

  it('negative fixture: deleting an existing label marker is rejected, then restored green', () => {
    const source = readChart('src/components/ImpactChart.vue')
    const mutated = source.replace(
      'data-chart-label data-chart-label-kind="value" v-if="cv.maxPt"',
      'v-if="cv.maxPt"',
    )
    expect(mutated).not.toBe(source)
    expect(auditChartSource(mutated).issues.join('\n')).toContain('unclassified <text>')
    expect(auditChartSource(source).issues).toEqual([])
  })
})
