

// ---------------------------------------------------------------- 颜色计算

/** 解析 #rgb / #rgba / #rrggbb / #rrggbbaa / rgb() / rgba() → { r,g,b,a }（0-255 / 0-1） */
export function parseColor(input) {
  if (typeof input !== 'string') return null
  const s = input.trim().toLowerCase()
  let m = s.match(/^#([0-9a-f]{3,4})$/)
  if (m) {
    const h = m[1]
    return {
      r: parseInt(h[0] + h[0], 16),
      g: parseInt(h[1] + h[1], 16),
      b: parseInt(h[2] + h[2], 16),
      a: h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1,
    }
  }
  m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/)
  if (m) {
    return {
      r: parseInt(m[1].slice(0, 2), 16),
      g: parseInt(m[1].slice(2, 4), 16),
      b: parseInt(m[1].slice(4, 6), 16),
      a: m[2] ? parseInt(m[2], 16) / 255 : 1,
    }
  }
  m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/)
  if (m) {
    return {
      r: parseFloat(m[1]),
      g: parseFloat(m[2]),
      b: parseFloat(m[3]),
      a: m[4] === undefined ? 1 : (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])),
    }
  }
  return null
}

/** alpha 合成：把半透明前景压到不透明背景上 */
export function flatten(fg, bg) {
  const a = fg.a ?? 1
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  }
}

/** WCAG 相对亮度 */
export function relativeLuminance({ r, g, b }) {
  const f = (v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

/** WCAG 对比度（1..21） */
export function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(flatten(fg, bg))
  const l2 = relativeLuminance(bg)
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1]
  return (hi + 0.05) / (lo + 0.05)
}

/**
 * 从令牌表里解析一个令牌的最终颜色（跟随 var() 引用，最多 8 层防环）。
 * 半透明令牌会被压到 baseBg 上。
 */
export function resolveTokenColor(tokens, name, baseBg) {
  let cur = name
  for (let i = 0; i < 8; i++) {
    const raw = tokens.get(cur)
    if (!raw) return null
    const direct = parseColor(raw)
    if (direct) return direct.a < 1 && baseBg ? flatten(direct, baseBg) : direct
    const ref = raw.match(/var\(\s*(--[\w-]+)/)
    if (!ref) return null
    cur = ref[1]
  }
  return null
}
