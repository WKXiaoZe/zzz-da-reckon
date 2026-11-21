import { describe, expect, it } from 'vitest'
import { matchStunAxisPresets } from '@/data/stunAxisPresets'

/**
 * 轴对比页「从预设轴载入」的选项构造：只列固定轴（plans-only 预设没有确定的单条轴可当底稿）。
 */
function axisPresetOptionsFor(team: string[]) {
  return matchStunAxisPresets(team).flatMap(p => {
    const axes = p.axes ?? []
    return axes.map((a, i) => ({
      label: axes.length > 1 ? `${p.name} · ${a.name}` : p.name,
      value: `${p.id}#${i}`,
    }))
  })
}

describe('轴对比·预设轴选择器', () => {
  it('挽昼队能列出双投/单投两条固定轴，且不列只有 plans 的预设', () => {
    const opts = axisPresetOptionsFor(['1601', '1621', '1661'])
    expect(opts.length).toBeGreaterThan(0)
    expect(opts.some(o => o.label.includes('双投基础'))).toBe(true)
    expect(opts.some(o => o.label.includes('单投基础'))).toBe(true)
    // plans-only 预设（preset-1601-any-window）不应产生空标签选项
    expect(opts.every(o => o.label.trim().length > 0)).toBe(true)
    expect(opts.some(o => o.value.startsWith('preset-1601-any-window'))).toBe(false)
  })

  it('无匹配队伍时返回空（页面显示提示而不是空下拉）', () => {
    expect(axisPresetOptionsFor(['1021', '1031', '1131'])).toEqual([])
  })
})
