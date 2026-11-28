/**
 * **点覆盖面板的渲染判据**（用户 2026-11-29：「需要标注该图做了哪些修改」）。
 *
 * 判据形态 = SSR 渲染真实 `<script setup>` 面板（与 `archiveDeployUiState.test.ts` 同一手法：
 * 不 mount，避免 naive-ui 在 node 里挂 document）。
 *
 * 锁两件事：
 * ① **改动清单必须渲染出来**（它是「这张图改了什么」的唯一证据，不能被藏进 console / store）；
 * ② **金数等前提翻转必须出现警告条**（「6 金对比里偷偷混进 36 金」的护栏在 UI 侧的最后一道）。
 */
import { describe, expect, it } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { setup as setupCssrSsr } from '@css-render/vue3-ssr'
import PointOverridePanel from '@/components/PointOverridePanel.vue'
import type { PointOverride, PointRecomputeResult } from '@/types/pointOverride'

const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

async function renderPanel(props: Record<string, unknown>): Promise<string> {
  const app = createSSRApp({
    render: () => h(PointOverridePanel as never, props),
  })
  setupCssrSsr(app)
  app.config.warnHandler = () => {}
  return textOf(await renderToString(app))
}

const OVERRIDES: PointOverride[] = [
  { id: 'ov:team.0.cinemaLevel', path: 'team.0.cinemaLevel', value: 6, scope: 'team', label: '影画·0', source: 'user', unit: '命' },
  { id: 'ov:enemy.battleTime', path: 'enemy.battleTime', value: 120, scope: 'enemy', label: '战斗时间', source: 'user', unit: 's' },
]

const RESULT: PointRecomputeResult = {
  damage: 1_234_567_890,
  baseDamage: 1_000_000_000,
  deltaDamage: 234_567_890,
  deltaPct: 0.2346,
  overrideCount: 2,
  ms: 88,
  checks: [
    { id: 'gold', label: '限定金', before: 6, after: 12, changed: true, detail: '金数由 6 变为 12（差 6）：这一档已不是同金对比，图表必须如实标注' },
    { id: 'interactions', label: '交互次数合计', before: 16, after: 16, changed: false },
    { id: 'stunLock', label: '锁定失衡次数', before: -1, after: -1, changed: false },
    { id: 'battleTime', label: '战斗时间', before: 180, after: 120, changed: true, detail: '战斗时间由 180s 变为 120s：DPS / 总分与其它档不在同一把尺上' },
  ],
}

describe('点覆盖面板', () => {
  it('① 没有改动 ⇒ 标「未修改」，并说明改动只作用于这一点', async () => {
    const text = await renderPanel({
      title: '修改这一点 · 测试点', overrides: [], slots: [], enemyHp: null, battleTime: null,
      stunCountLock: null, result: null,
    })
    expect(text).toContain('未修改')
    expect(text).toContain('只作用于')
    expect(text).toContain('重算这一点')
  })

  it('② 有改动 ⇒ 清单逐条渲染（图注的唯一证据），且可逐条撤销', async () => {
    const text = await renderPanel({
      title: '修改这一点 · 测试点', overrides: OVERRIDES, slots: [], enemyHp: null, battleTime: null,
      stunCountLock: null, result: null,
    })
    expect(text).toContain('已修改 2 项')
    expect(text).toContain('影画·0 → 6命')
    expect(text).toContain('战斗时间 → 120s')
    expect(text).toContain('全部撤销')
  })

  it('③ ★ 金数翻转必须出现警告条（不许静默）', async () => {
    const text = await renderPanel({
      title: '修改这一点 · 测试点', overrides: OVERRIDES, slots: [], enemyHp: null, battleTime: null,
      stunCountLock: null, result: RESULT,
    })
    expect(text).toContain('金数由 6 变为 12')
    expect(text).toContain('这次改动动了同场对比的前提')
    expect(text).toContain('限定金')
    expect(text).toContain('战斗时间')
    // 没翻转的项不参与警告条
    expect(text).not.toContain('交互次数合计、')
  })

  it('④ 没有改动但重算过 ⇒ 不出现前提警告（如实说「没变」）', async () => {
    const text = await renderPanel({
      title: '修改这一点 · 测试点', overrides: [], slots: [], enemyHp: null, battleTime: null,
      stunCountLock: null, result: { ...RESULT, overrideCount: 0, checks: RESULT.checks.map(c => ({ ...c, changed: false })) },
    })
    expect(text).not.toContain('这次改动动了同场对比的前提')
  })
})
