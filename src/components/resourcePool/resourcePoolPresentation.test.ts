import { beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { setupHarness } from '@/test/harness'
import type { ResourcePoolSnapshot } from '@/composables/resourcePoolView'
import {
  RESOURCE_POOL_DETAIL_TABS,
  resourcePoolAxisSummary,
  resourcePoolConvergenceSummary,
} from './presentation'

function snapshotWith(options: {
  stack?: ResourcePoolSnapshot['axisStack']
  fallback?: boolean
  inner?: boolean
  time?: boolean
  outer?: boolean
} = {}): ResourcePoolSnapshot {
  return {
    resourceResult: {
      converged: options.inner ?? true,
      iterations: 3,
      convergence: {
        timeBudgetConverged: options.time ?? true,
        outerConverged: options.outer,
        axisFallback: options.fallback ?? false,
      },
    },
    axisStack: options.stack === undefined ? { skipped: [] } : options.stack,
  } as unknown as ResourcePoolSnapshot
}

describe('resourcePoolPresentation', () => {
  beforeEach(async () => { await setupHarness(['', '', ''], { loadTeammateBuffs: false }) })

  it('六类详情默认不选，分类入口完整且顺序固定', () => {
    expect(RESOURCE_POOL_DETAIL_TABS.map(t => t.key)).toEqual(['time', 'stun', 'anomaly', 'damage', 'axis', 'details'])
    const vue = readFileSync(new URL('../ResourcePoolView.vue', import.meta.url), 'utf8')
    expect(vue).toContain('const activeDetail = ref<ResourcePoolDetailKey | null>(null)')
    expect(vue).toContain('data-testid="resource-pool-expand"')
    for (const tab of RESOURCE_POOL_DETAIL_TABS) {
      expect(vue, tab.key).toContain(`v-if="activeDetail === '${tab.key}'"`)
    }
  })

  it('轴态明确区分无轴、完成、跳过和退化，弃轴优先于空轴栈', () => {
    expect(resourcePoolAxisSummary(snapshotWith({ stack: null })).label).toBe('无轴')
    expect(resourcePoolAxisSummary(snapshotWith()).label).toBe('轴完成')
    expect(resourcePoolAxisSummary(snapshotWith({
      stack: { skipped: [{ reason: 'energy' }, { reason: 'time' }] } as ResourcePoolSnapshot['axisStack'],
    })).label).toBe('轴跳过 2 招')
    expect(resourcePoolAxisSummary(snapshotWith({ stack: null, fallback: true })).label).toBe('轴退化')
  })

  it('收敛摘要保留未采与失败的差异', () => {
    expect(resourcePoolConvergenceSummary(snapshotWith()).ok).toBe(true)
    expect(resourcePoolConvergenceSummary(snapshotWith()).detail).toContain('失衡外层 未采')
    expect(resourcePoolConvergenceSummary(snapshotWith({ outer: true })).ok).toBe(true)
    expect(resourcePoolConvergenceSummary(snapshotWith({ outer: false })).ok).toBe(false)
    expect(resourcePoolConvergenceSummary(snapshotWith({ inner: false })).ok).toBe(false)
    expect(resourcePoolConvergenceSummary(snapshotWith({ time: false })).ok).toBe(false)
  })

  it('原始行循环不截断，图形位于按需分区，长表只在自身容器滚动', () => {
    const vue = readFileSync(new URL('../ResourcePoolView.vue', import.meta.url), 'utf8')
    const template = vue.slice(0, vue.indexOf('<script setup'))
    for (const loop of [
      'v-for="charResult in resourceResult.characters"',
      'v-for="row in vp.rows"',
      'v-for="event in anomalyEventRows"',
      'v-for="b in damageSourceBreakdown"',
      'v-for="row in damagePoolRows"',
    ]) expect(template).toContain(loop)
    expect(template).not.toMatch(/(?:damagePoolRows|anomalyEventRows|damageSourceBreakdown).(?:slice|filter)/)
    expect(template).toMatch(/data-detail-section="axis"[\s\S]*?<AxisWindowChart/)
    expect(template).toMatch(/data-detail-section="damage"[\s\S]*?<TeamDamage3DChart/)

    const css = readFileSync(new URL('./resource-pool-view.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.event-table-wrap\.expanded\s*\{[^}]*max-height:\s*min\(70vh, 720px\);[^}]*overflow:\s*auto;/s)
    expect(css).toMatch(/\.damage-pool-table\s*\{[^}]*max-height:\s*min\(70vh, 720px\);[^}]*overflow:\s*auto;/s)
    expect(css).toMatch(/\.damage-source-table\s*\{[^}]*max-height:\s*min\(70vh, 720px\);[^}]*overflow:\s*auto;/s)
    expect(css).toMatch(/\.card-row\s*\{[^}]*max-height:\s*min\(70vh, 720px\);[^}]*overflow-y:\s*auto;/s)
    expect(css).not.toMatch(/\.event-table-wrap\.expanded\s*\{[^}]*overflow:\s*visible;/s)
  })
})
