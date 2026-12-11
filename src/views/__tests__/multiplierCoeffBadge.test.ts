/**
 * 倍率系数页 · 比值徽标渲染规则（2026-12-03 修：粗体阈值只切在深色档 ⇒ 有底色却不加粗）。
 *
 * 判据（用户口径）：「有底色 = 这个数偏离标准」⇒ **必须加粗**，粗体不该再由底色深浅决定。
 * 反例（修复前实测）：挽昼(1601) 直伤系数 104.57%（d=4.57%，0.96 进分母后为 108.92%）落在浅色档
 * ⇒ `fontWeight: 400`。全库只有它和琉音(1481) 失衡 97.72%（d=2.28%）两个数落在这档。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** 解析源码里的 ratioStyle 判据（页面组件不可直接 import：.vue + naive-ui 依赖太重）。 */
function ratioStyleSource(): string {
  const src = readFileSync(new URL('../MultiplierCoeffPage.vue', import.meta.url), 'utf8')
  const start = src.indexOf('function ratioStyle(')
  expect(start, 'ratioStyle 必须还在 MultiplierCoeffPage.vue 里（被搬走就同步改本测试）').toBeGreaterThan(-1)
  const end = src.indexOf('\n}', start)
  return src.slice(start, end)
}

describe('倍率系数页 · 比值徽标', () => {
  it('① 有底色就必须加粗：fontWeight 不许再挂在 0.05 这类深色档阈值上', () => {
    const fn = ratioStyleSource()
    // 反证：修复前的写法是 `d > 0.05 ? '700' : '400'`
    expect(fn, '有底色却不加粗（粗体必须与底色解耦）').not.toMatch(/fontWeight:\s*[^,\n]*\?\s*'700'/)
    expect(fn, '必须出现无条件的 fontWeight: 700').toMatch(/fontWeight:\s*'700'/)
  })

  it('② 噪声带仍然完全不着色（±2% 内返回空样式）', () => {
    const fn = ratioStyleSource()
    expect(fn, '±2% 噪声带必须提前 return {}').toMatch(/if \(d <= 0\.02\) return \{\}/)
  })

  it('③ 两档底色仍然存在（偏离越大对比越强）', () => {
    const fn = ratioStyleSource()
    expect(fn).toMatch(/d <= 0\.05 \? 'var\(--wa-60\)' : 'var\(--wa-120\)'/)
  })

  it('④ 方向色仍在：>1 蓝、<1 橙（不许用同一个阈值把方向印子抹掉）', () => {
    const fn = ratioStyleSource()
    expect(fn).toMatch(/ratio > 1 \? '#7dd3fc' : '#fdba74'/)
  })
})
