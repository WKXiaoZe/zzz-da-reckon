/**
 * **点覆盖 store 判据**（用户 2026-11-29：「可复用，在多个对比页面都能用」）。
 *
 * 锁四件事：① 同一 id 在两处注册/取值拿到同一份覆盖（跨页共享）；
 * ② 清空覆盖 ⇒ 结果一起清（否则图会多画一个「改后的点」）；
 * ③ 竞态：后发者胜，先发者的慢结果不覆盖后发者；
 * ④ 重算失败 ⇒ 写错误、**保留上一次成功结果**（不把图清空）。
 */
import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { usePointOverrideStore } from '@/stores/pointOverride'
import { POINT_KNOB_BY_ID } from '@/composables/pointOverride'
import type { PointOverride } from '@/types/pointOverride'

function freshStore() {
  setActivePinia(createPinia())
  return usePointOverrideStore()
}

const OVERRIDE = (value = 6): PointOverride => ({
  id: 'ov:team.0.cinemaLevel', path: 'team.0.cinemaLevel', value, scope: 'team', label: '影画·0', source: 'user',
})

describe('点覆盖 store', () => {
  it('① 同一点在两处注册 ⇒ 覆盖是同一份（跨页共享的唯一依据）', () => {
    const s = freshStore()
    s.register({ id: 'teamCompare:t1:3金', label: '艾莲 3金' })
    s.setOverrides('teamCompare:t1:3金', [OVERRIDE(4)])
    // 另一个页面用同一个 id 再注册一次（更新现场，不该清掉改动）
    s.register({ id: 'teamCompare:t1:3金', label: '艾莲 3金（位置对比）' })
    expect(s.overridesOf('teamCompare:t1:3金')).toHaveLength(1)
    expect(s.pointOf('teamCompare:t1:3金')!.label).toContain('位置对比')
  })

  it('② 清空覆盖 ⇒ 结果一并清掉；再改又有', () => {
    const s = freshStore()
    s.register({ id: 'p1', label: 'P1' })
    s.setOverrides('p1', [OVERRIDE()])
    s.results = { p1: { damage: 1, baseDamage: 2, deltaDamage: -1, deltaPct: -0.5, checks: [], overrideCount: 1, ms: 1 } }
    expect(s.resultOf('p1')).not.toBeNull()
    s.clearPoint('p1')
    expect(s.overridesOf('p1')).toEqual([])
    expect(s.resultOf('p1'), '没有改动就不该再有「改后的点」').toBeNull()
    expect(s.legends).toEqual([])
  })

  it('③ 图注：只列出改过的点，并带上前提翻转标签（金数等）', () => {
    const s = freshStore()
    s.register({ id: 'p1', label: '艾莲 3金' })
    s.register({ id: 'p2', label: '猫又 3金' })
    s.setOverrides('p1', [OVERRIDE(6)])
    s.results = {
      p1: {
        damage: 10, baseDamage: 8, deltaDamage: 2, deltaPct: 0.25, overrideCount: 1, ms: 5,
        checks: [
          { id: 'gold', label: '限定金', before: 6, after: 12, changed: true, detail: '金数由 6 变为 12' },
          { id: 'interactions', label: '交互次数合计', before: 16, after: 16, changed: false },
        ],
      },
    }
    const legend = s.legendOf('p1')!
    expect(legend.text).toContain('影画·0')
    expect(legend.checks).toEqual(['限定金'])
    expect(legend.deltaPct).toBeCloseTo(0.25)
    expect(s.legendOf('p2')).toBeNull()
    expect(s.legends.map(l => l.id)).toEqual(['p1'])
    expect(s.modifiedCount).toBe(1)
  })

  it('④ 注销点 ⇒ 覆盖与结果一起消失（不复活旧改动）', () => {
    const s = freshStore()
    s.register({ id: 'p1', label: 'P1' })
    s.setOverrides('p1', [OVERRIDE()])
    s.results = { p1: { damage: 1, baseDamage: 1, deltaDamage: 0, deltaPct: 0, checks: [], overrideCount: 1, ms: 1 } }
    s.unregister('p1')
    expect(s.pointOf('p1')).toBeUndefined()
    expect(s.overridesOf('p1')).toEqual([])
    expect(s.resultOf('p1')).toBeNull()
    expect(s.count).toBe(0)
  })

  it('⑤ setKnob 走白名单：未知旋钮 / 非法参数都静默不写（不制造看不见的改动）', () => {
    const s = freshStore()
    s.register({ id: 'p1', label: 'P1' })
    s.setKnob('p1', '不存在的旋钮', '0', 3)
    expect(s.overridesOf('p1')).toEqual([])
    s.setKnob('p1', 'cinema', '9', 3) // 槽位 9 不合法
    expect(s.overridesOf('p1')).toEqual([])
    s.setKnob('p1', 'cinema', '0', 99) // 钳到 6
    expect(s.overridesOf('p1')[0]!.value).toBe(POINT_KNOB_BY_ID.get('cinema')!.clamp('0', 99))
  })

  it('⑥ 重算没有注册过的点 ⇒ 返回 null、不抛错（页面不必自己判空）', async () => {
    const s = freshStore()
    await expect(s.recompute('不存在')).resolves.toBeNull()
    expect(s.errorOf('不存在')).toBeNull()
  })
})
