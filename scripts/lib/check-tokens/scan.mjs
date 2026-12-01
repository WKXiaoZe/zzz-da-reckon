import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import {
  countHardcodedColors,
  extractDeclarationRegions,
  extractStyleBlocks,
  extractTemplateSource,
  findFontSizes,
  findVarRefs,
  stripComments,
} from './text.mjs'

// ---------------------------------------------------------------- 扫描

/**
 * 扫描面 = `src/**` 的全部 `.vue` **加** `src/styles/*.css`。
 *
 * 为什么把 `src/styles/*.css` 收进来（2026-09-14，收敛跨页图表样式时发现）：
 * 首版的扫描面只有 `.vue`（+ `src/composables/*.ts` 贡献 var 引用），于是**把 CSS 从 .vue 搬进
 * `src/styles/` 会让四条棘轮一起失明**——与 2026-09-14 早先修的 `<style src>` 盲区**同型**
 * （那次是搬进独立 .css，这次是搬进 styles 目录）。实测：把 6 个跨页图表类收进
 * `styles/charts.css` 后，若不扩面，两页的硬编码色值/离群字号计数会「凭空下降」，
 * 判据只会报「是进步，把基线下调」⇒ 又一个静默逃生通道。
 *
 * ⚠ `global.css` **除外**：它是令牌定义源（`:root`/`html.light` 的字面色值就是定义本体），
 * 计进去会把「定义」误判成「散落」（与 `App.vue` 在 HARDCODED_WHITELIST 里同一个道理）。
 */
export const STYLE_SHEET_EXCLUDED = ['src/styles/global.css']

function walkVue(root) {
  const out = []
  const rec = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) rec(p)
      else if (name.endsWith('.vue')) out.push(relative(root, p).split(sep).join('/'))
    }
  }
  rec(join(root, 'src'))
  // src/styles/*.css（顶层，不递归子目录：目前只有 global.css 与 charts.css）
  const stylesDir = join(root, 'src', 'styles')
  if (existsSync(stylesDir)) {
    for (const name of readdirSync(stylesDir)) {
      if (!name.endsWith('.css')) continue
      const rel = relative(root, join(stylesDir, name)).split(sep).join('/')
      if (!STYLE_SHEET_EXCLUDED.includes(rel)) out.push(rel)
    }
  }
  return out.sort()
}

/**
 * 扫描 `src/composables` 下的 .ts（递归，排除 `__tests__` 与 `*.test.ts`）里的 var() 引用。
 *
 * 为什么需要（2026-09-12 评审 #14 时连续踩中三次）：`var()` 总数与 `--wa-*` 直引两个棘轮
 * **原先只扫 .vue**，于是「把图表的取色/几何逻辑抽到 composables/*.ts」每次都被判成
 * "有变量被改回字面量"（实测连续 571→569→566→561 四次下调基线）。更糟的是反向也漏：
 * **在 .ts 里把 `var(--x)` 改成字面色值，本判据完全看不见** —— 而 `src/composables/` 正是
 * 图表取色的主要落点（`timelineChart` / `versionChartGeometry` / `filmSimChart` /
 * `pullValueChart` / `pullPlannerChart` 等）。
 * 故把该目录的 .ts 一并纳入 var() 统计与「令牌必须已定义」检查。
 * 注：只贡献 var 引用，**不参与**按文件的硬编码色值/字号基线（那些基线的口径仍是 .vue）。
 */
export function scanComposableFiles(root) {
  const out = []
  const base = join(root, 'src', 'composables')
  if (!existsSync(base)) return out
  const rec = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) {
        if (name === '__tests__') continue
        rec(p)
      } else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) {
        const rel = relative(root, p).split(sep).join('/')
        const src = readFileSync(p, 'utf8')
        out.push({ path: rel, varRefs: findVarRefs(stripComments(src)) })
      }
    }
  }
  rec(base)
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * 逐文件扫描 .vue：硬编码色值数、离群字号数、var() 引用。
 * 返回 [{ path, hardcoded, fontOutliers: [{value}], varRefs: [names] }]
 */
export function scanVueFiles(root, fontScale) {
  const scale = new Set(fontScale)
  return walkVue(root).map(path => {
    const source = readFileSync(join(root, path), 'utf8')
    // 独立 .css 文件没有 <style> 包裹：整份正文就是样式（否则会算出 0，又是一次静默失明）
    const isPlainCss = path.endsWith('.css')
    const styleBlocks = isPlainCss
      ? [{ content: stripComments(source), external: '', startLine: 1 }]
      : extractStyleBlocks(source, { root, filePath: path })
    const css = styleBlocks.map(b => b.content).join('\n')
    const decls = extractDeclarationRegions(css).join('\n')

    // 硬编码色值：样式只数声明区（避开 #id 选择器）+ 模板内联样式；排除 <script> 的数据色
    const hardcoded = countHardcodedColors(decls) + countHardcodedColors(extractTemplateSource(source))
    // 字号：只在 CSS 声明里
    const fontOutliers = findFontSizes(decls).filter(f => !scale.has(f.num)).map(f => f.value)
    // varRefs 必须走「去注释」后的文本：注释里引用旧令牌名（如「原为 var(--x)」）不是活引用，
    // 计入会让 tokens-defined 与 alias 棘轮同时误报。
    // **外置样式表里的引用也要计入**（同 extractStyleBlocks 的 src 说明）：否则把 CSS 搬出 .vue
    // 会让 var 总数「无端下跌」，alias 棘轮当场误报「有变量被改回字面量」。
    // 只补 `external`（真正来自 .css 文件的那部分）——内联 <style> 本来就在 source 里，补整块会双计。
    const externalCss = styleBlocks.map(b => b.external ?? '').join('\n')
    return { path, hardcoded, fontOutliers, varRefs: findVarRefs(stripComments(source) + '\n' + externalCss) }
  })
}
