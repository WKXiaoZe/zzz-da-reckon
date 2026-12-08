import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { getActivePinia } from 'pinia'
import { setup as setupCssrSsr } from '@css-render/vue3-ssr'
import { setupHarness } from '@/test/harness'
import { useAxisCompareDraft } from '@/composables/axisCompareDraft'
import type { AxisSequenceDraft } from '@/composables/axisSequenceComparison'
import AxisSequenceComparePage from '@/views/AxisSequenceComparePage.vue'

const compareSpy = vi.hoisted(() => vi.fn())
const capturedPage = vi.hoisted(() => ({ instance: null as null | { setupState: unknown } }))
const pageSource = readFileSync(new URL('../AxisSequenceComparePage.vue', import.meta.url), 'utf8')

vi.mock('@/composables/axisSequenceComparison', async importOriginal => {
  const actual = await importOriginal<typeof import('@/composables/axisSequenceComparison')>()
  return { ...actual, compareAxisSequences: compareSpy }
})

vi.mock('naive-ui', async importOriginal => {
  const actual = await importOriginal<typeof import('naive-ui')>()
  return {
    ...actual,
    useMessage: () => ({ info: vi.fn(), warning: vi.fn(), error: vi.fn(), success: vi.fn() }),
  }
})

// Node SSR 只承载 Page 自身；两个子组件不是本测试的交互缝。
vi.mock('@/components/AxisSequenceCompareBoard.vue', async () => {
  const { getCurrentInstance } = await import('vue')
  return {
    default: {
      setup() {
        capturedPage.instance = getCurrentInstance()!.parent as { setupState: unknown } | null as unknown as { setupState: unknown }
        return () => null
      },
    },
  }
})
vi.mock('@/components/AxisFactorAnalysis.vue', () => ({ default: { render: () => null } }))

type PageState = {
  run: () => Promise<void>
  result: unknown
  error: string
  statusText: string
  comparedActionBlockCounts: number[]
  comparedActionBlockCountText: string
}

async function pageWithDrafts(drafts: AxisSequenceDraft[][]): Promise<PageState> {
  await setupHarness(['', '', ''], { loadTeammateBuffs: false })
  const session = useAxisCompareDraft()
  session.drafts = drafts
  session.settings = drafts.map(() => ({}))
  const app = createSSRApp(AxisSequenceComparePage)
  app.use(getActivePinia()!)
  setupCssrSsr(app)
  app.config.warnHandler = () => {}
  await renderToString(app)
  return capturedPage.instance!.setupState as PageState
}

beforeEach(() => {
  compareSpy.mockReset()
  compareSpy.mockResolvedValue({ sides: [] })
})

describe('AxisSequenceComparePage 空序列保护', () => {
  it('两轴均空：不请求引擎、不产出输赢结论，并提示 A/B 各 0 个有效动作块', async () => {
    const page = await pageWithDrafts([[], []])

    await page.run()

    expect(compareSpy, '空序列不得进入比较引擎').not.toHaveBeenCalled()
    expect(page.result, '空序列不得产生结论结果').toBeNull()
    expect(page.error).toContain('至少需要一条有效动作块')
    expect(page.error).toContain('A 0 / B 0')
    expect(page.error).toContain('有效动作块数')
    expect(page.statusText).not.toContain('已计算')
  })

  it.each([
    { empty: 'A', drafts: [[], [{ slot: 0, moveId: 'basic', count: 1, startTime: 0 }]], counts: 'A 0 / B 1' },
    { empty: 'B', drafts: [[{ slot: 0, moveId: 'basic', count: 1, startTime: 0 }], []], counts: 'A 1 / B 0' },
  ])('仅 $empty 轴为空：同样不请求引擎、不产出结论，且不改写输入中间态', async ({ drafts, counts }) => {
    const before = structuredClone(drafts)
    const page = await pageWithDrafts(drafts)

    await page.run()

    expect(compareSpy, '任一轴为空都不得进入比较引擎').not.toHaveBeenCalled()
    expect(page.result).toBeNull()
    expect(page.error).toContain('至少需要一条有效动作块')
    expect(page.error).toContain(counts)
    expect(useAxisCompareDraft().drafts, '校验只读，不得改写用户输入').toEqual(before)
    expect(page.statusText).not.toContain('已计算')
  })

  it('0、负数、NaN、Infinity 均不算有效动作块，且原样保留非法中间态', async () => {
    const drafts: AxisSequenceDraft[][] = [
      [
        { slot: 0, moveId: 'basic', count: 0, startTime: 0 },
        { slot: 0, moveId: 'basic', count: -1, startTime: 1 },
        { slot: 0, moveId: 'basic', count: Number.NaN, startTime: 2 },
        { slot: 0, moveId: 'basic', count: Number.POSITIVE_INFINITY, startTime: 3 },
      ],
      [{ slot: 0, moveId: 'basic', count: 2.5, startTime: 0 }],
    ]
    const before = structuredClone(drafts)
    const page = await pageWithDrafts(drafts)

    await page.run()

    expect(compareSpy).not.toHaveBeenCalled()
    expect(page.result).toBeNull()
    expect(page.error).toContain('A 0 / B 1')
    expect(page.error).toContain('有效动作块数')
    expect(useAxisCompareDraft().drafts).toEqual(before)
  })

  it('有效轴进入非空路径：结论面板按动作块计数，次数小数不折算成多条', async () => {
    compareSpy.mockResolvedValue({
      sides: [],
      delta: { rows: [], netDamage: 0 },
      attribution: [],
      timeBalances: [],
      resourceCheck: { balanced: true, issues: [] },
      warnings: [],
    })
    const page = await pageWithDrafts([
      [
        { slot: 0, moveId: 'basic', count: 2.5, startTime: 0 },
        { slot: 0, moveId: 'basic', count: 1, startTime: 3 },
      ],
      [{ slot: 0, moveId: 'basic', count: 0.25, startTime: 0 }],
    ])
    await page.run()

    expect(compareSpy, '两轴都有有效动作块 ⇒ 非空路径只请求一次').toHaveBeenCalledTimes(1)
    expect(page.result, '有效轴应保留引擎结果').not.toBeNull()
    expect(page.comparedActionBlockCounts).toEqual([2, 1])
    expect(page.comparedActionBlockCountText).toBe('A 2 / B 1 · 合计 3')
    expect(pageSource, '计数绑定必须真的挂在结论面板').toMatch(/verdict-card[\s\S]*参与比较的有效动作块数[\s\S]*comparedActionBlockCountText/)
  })
})
