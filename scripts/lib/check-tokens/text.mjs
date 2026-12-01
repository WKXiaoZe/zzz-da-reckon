import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { parseColor } from './color.mjs'

// ---------------------------------------------------------------- 文本解析

/** 去掉 CSS 注释（/* *\/ 与行注释），避免注释里的示例代码被计入 */
export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{])\/\/[^\n]*/g, '$1')
}

/**
 * 抽出 .vue 的 <style> 块正文（去标签与注释）。
 * 返回 [{ content, startLine }]，startLine 用于归因（当前判据只用到计数，保留备用）。
 *
 * **`<style scoped src="./x.css">` 必须跟着读**（2026-09-14 实测缺口）：
 * 首版只看 `.vue` 内联的 `<style>` 正文，把样式外置到独立 `.css` 后**三份计数一起消失**
 * （实测 TimeChartsPage 把 627 行样式搬到 `views/timeCharts/TimeChartsPage.css` 后：
 * 硬编码色值 33→3、离群字号 8→0、var() 76→21），判据只会报「是进步，下调基线」——
 * 于是「把 CSS 挪出 .vue」成了三条棘轮的静默逃生通道。
 * 传 `{ root, filePath }` 时按 `<style src>` 解析同仓 `.css` 一并计入；不传则退回旧行为（纯字符串提取）。
 */
export function extractStyleBlocks(source, opts = {}) {
  const { root = null, filePath = null } = opts
  const out = []
  const re = /<style\b([^>]*)>([\s\S]*?)<\/style>/g
  let m
  while ((m = re.exec(source)) !== null) {
    const before = source.slice(0, m.index)
    const startLine = before.split('\n').length
    const attrs = m[1] ?? ''
    const srcMatch = /\bsrc\s*=\s*("([^"]*)"|'([^']*)')/.exec(attrs)
    const srcFile = srcMatch ? (srcMatch[2] ?? srcMatch[3] ?? '') : ''
    let content = stripComments(m[2])
    let external = ''
    if (srcFile && root && filePath) {
      // 解析相对 .vue 的路径；越出 root 或文件缺失时**不静默**——留一行注释型标记给归因
      const dir = dirname(join(root, filePath))
      const resolved = srcFile.startsWith('/') ? join(root, srcFile.slice(1)) : join(dir, srcFile)
      const rel = relative(root, resolved)
      if (!rel.startsWith('..') && existsSync(resolved)) {
        external = stripComments(readFileSync(resolved, 'utf8'))
        content += '\n' + external
      } else {
        content += `\n/* ✗ <style src="${srcFile}"> 无法解析（${rel}）——该块的色值/字号/var 未计入 */\n`
      }
    }
    out.push({ content, external, startLine })
  }
  return out
}

/**
 * 抽出 <template> 正文（内联 style="..." 与 :style 绑定都在这）。
 * **不含 <script>**：脚本里的属性/职业色板是「数据色」，UI_THEME_GUIDE §5 明确
 * 「明暗通吃，不进变量表」，把它们计入硬编码只会淹没真正该回收的主题色。
 */
export function extractTemplateSource(source) {
  const blocks = []
  const re = /<template\b[^>]*>([\s\S]*?)<\/template>/g
  let m
  while ((m = re.exec(source)) !== null) blocks.push(stripComments(m[1]))
  return blocks.join('\n')
}

/**
 * 抽出 CSS 声明区域（{...} 的内容），避开选择器里的 #id。
 * 用括号配对扫描，只取最内层花括号内容。
 */
export function extractDeclarationRegions(css) {
  const out = []
  const stack = []
  let buf = ''
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]
    if (ch === '{') {
      if (stack.length === 0) { stack.push(i); buf = ''; continue }
      stack.push(i); buf += ch; continue
    }
    if (ch === '}') {
      stack.pop()
      if (stack.length === 0) { out.push(buf); buf = '' }
      else buf += ch
      continue
    }
    if (stack.length > 0) buf += ch
  }
  return out
}

const HEX_RE = /#[0-9a-fA-F]{3,8}\b/g
const FN_COLOR_RE = /\b(?:rgb|rgba|hsl|hsla)\s*\([^)]*\)/g

/** 数一段文本里的硬编码色值（hex + rgb/rgba/hsl/hsla 函数调用） */
export function countHardcodedColors(text) {
  const hex = text.match(HEX_RE) ?? []
  const fn = text.match(FN_COLOR_RE) ?? []
  return hex.length + fn.length
}

/**
 * 去掉 JS/TS 注释（`//` 行注释与 `/* *\/` 块注释），保留字符串字面量内容。
 *
 * 为什么需要（2026-09-18 round 31 实测）：判据 10 要抓 `ctx.fillStyle = 'var(--x)'`
 * 这个**会被静默忽略**的写法，而两文件的反面教材注释里**逐字引用**了它 ⇒ 不剥注释
 * 就把「说明这个坑的文档」本身判成违规（首版实测 2 条假红）。
 * ⚠ 与 CSS 版 stripComments 分开：JS 的 `//` 在 URL（`https://`）里也会出现，
 * 故先保护字符串字面量再剥。
 */
export function stripJsComments(text) {
  // 先把字符串/模板串替换成占位符（保留长度无关，只求不被注释正则误伤）
  const strings = []
  const masked = String(text).replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, (m) => {
    strings.push(m)
    return `\u0000${strings.length - 1}\u0000`
  })
  const stripped = masked
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1')
  return stripped.replace(/\u0000(\d+)\u0000/g, (_, i) => strings[Number(i)])
}

/** 所有 var(--x) 引用的令牌名（含 fallback 语法 var(--a, #fff) 只取主名） */
export function findVarRefs(text) {
  return [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map(m => m[1])
}

/**
 * 归一化字体栈用于比对：抹掉引号、折行与大小写差异，只比字体序列本身。
 * （global.css 里的值为了可读性折了行，App.vue 里是单行——直接字符串比会假红。）
 */
export function normalizeFontStack(input) {
  return String(input)
    .replace(/\s+/g, ' ')
    .replace(/["']/g, '')
    .trim()
    .toLowerCase()
    .replace(/,\s*$/, '')
}

/** 从 App.vue 源码抽 common.fontFamily 的字面值 */
export function extractAppFontFamily(appSource) {
  const m = appSource.match(/fontFamily\s*:\s*(['"])((?:[^\\]|\\.)*?)\1/)
  return m ? m[2] : null
}

/**
 * 按名字抽一个 `{ ... }` 块的内容（花括号配对，可嵌套）。
 * 同时支持 `const <name> ...= {` 与 `<name>: {` 两种写法。
 */
export function extractBlock(source, name) {
  const re = new RegExp(`(?:const\\s+${name}\\b[^=]*=\\s*\\{|\\b${name}\\s*:\\s*\\{)`)
  const m = re.exec(source)
  if (!m) return null
  const open = source.indexOf('{', m.index)
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(open + 1, i) }
  }
  return null
}

/** 去掉嵌套的 `{...}`，只留顶层内容（用于取顶层 key: value，不被子组件段干扰） */
export function stripNestedBraces(block) {
  let depth = 0
  let out = ''
  for (const ch of block) {
    if (ch === '{') { depth++; continue }
    if (ch === '}') { depth--; continue }
    if (depth === 0) out += ch
  }
  return out
}

/** 抽顶层 `key: 'value'` 对（值用单引号，App.vue 的写法） */
export function extractFlatPairs(block) {
  if (block == null) return new Map()
  const out = new Map()
  for (const m of stripNestedBraces(block).matchAll(/(\w+)\s*:\s*'([^']*)'/g)) out.set(m[1], m[2])
  return out
}

/**
 * 跟随别名取最终原始值（--fill-hover → var(--wa-60) → rgba(...)），最多 8 层。
 * fallback：别名层只定义在 :root，按主题块解析时会缺失，需要退回合并表继续跟链
 * （链中间每一跳仍优先用主题自己的值，所以 --wa-60 会取到该主题的正确色）。
 */
export function resolveTokenRaw(tokens, name, fallback) {
  let cur = name
  for (let i = 0; i < 8; i++) {
    const raw = tokens.has(cur) ? tokens.get(cur) : fallback?.get(cur)
    if (raw == null) return null
    const ref = raw.match(/var\(\s*(--[\w-]+)/)
    if (!ref) return raw
    cur = ref[1]
  }
  return null
}

/** 同值判定：能解析成颜色就比颜色（容忍 `rgba(1,2,3,.5)` 与 `rgba(1, 2, 3, 0.5)` 的写法差异），否则比归一化字符串 */
export function sameValue(a, b) {
  if (a == null || b == null) return false
  const ca = parseColor(a)
  const cb = parseColor(b)
  if (ca && cb) {
    const eq = (x, y) => Math.abs(x - y) < 0.005
    return eq(ca.r, cb.r) && eq(ca.g, cb.g) && eq(ca.b, cb.b) && eq(ca.a, cb.a)
  }
  return String(a).replace(/\s+/g, ' ').trim() === String(b).replace(/\s+/g, ' ').trim()
}

/** 字号声明值（px / rem / em），用于尺度判据 */
export function findFontSizes(css) {
  return [...css.matchAll(/font-size\s*:\s*([\d.]+)(px|rem|em)/g)].map(m => ({
    value: m[1] + m[2],
    num: parseFloat(m[1]),
    unit: m[2],
  }))
}

// ---------------------------------------------------------------- 令牌表

/**
 * 解析 global.css：返回 { root: Map(name->value), light: Map, order: [] }
 * 只取顶层 :root / html.light 两个块；其它选择器里的变量定义不参与奇偶校验。
 */
export function parseGlobalTokens(css) {
  const src = stripComments(css)
  const grab = (selectorRe) => {
    const map = new Map()
    const m = src.match(selectorRe)
    if (!m) return map
    // 从选择器位置起做一次花括号配对，取出块体
    const open = src.indexOf('{', m.index)
    if (open < 0) return map
    let depth = 0, close = -1
    for (let i = open; i < src.length; i++) {
      if (src[i] === '{') depth++
      else if (src[i] === '}') { depth--; if (depth === 0) { close = i; break } }
    }
    const body = src.slice(open + 1, close < 0 ? src.length : close)
    for (const dm of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      map.set(dm[1], dm[2].trim())
    }
    return map
  }
  return {
    root: grab(/^\s*:root\s*\{/m),
    light: grab(/^\s*html\.light\s*\{/m),
  }
}
