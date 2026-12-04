import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GLOBAL_CSS, ROOT } from './config.mjs'
import {
  extractAppFontFamily,
  extractBlock,
  extractDeclarationRegions,
  extractFlatPairs,
  extractStyleBlocks,
  findFontSizes,
  findVarRefs,
  normalizeFontStack,
  parseGlobalTokens,
  resolveTokenRaw,
  sameValue,
  stripComments,
  stripJsComments,
} from './text.mjs'
import { contrastRatio, flatten, parseColor, resolveTokenColor } from './color.mjs'
import { STYLE_SHEET_EXCLUDED, scanComposableFiles, scanVueFiles } from './scan.mjs'
import {
  FONT_SCALE,
  FONT_SIZE_BASELINE,
  HARDCODED_BASELINE,
  HARDCODED_WHITELIST,
  VAR_TOTAL_BASELINE,
  WA_REF_BASELINE,
} from './baselines.mjs'
import { finalizeTokenCheckCoverage } from './coverage.mjs'

export { finalizeTokenCheckCoverage }

// ---------------------------------------------------------------- 判据

/**
 * App.vue ↔ global.css 的取值对应表（判据 naive-token-reuse）。
 * 为什么需要：Naive UI 的 themeOverrides 是 JS 侧的字面值，引用不了 CSS 变量，
 * 于是每个表面色都在两个地方各写一遍。没有机器校验时两边必然漂移——
 * 表现就是「Naive 组件一套灰、自定义组件另一套灰」，是本任务要治的核心病症。
 *
 * 格式：[主题块, 键（'Section.key' 表示组件段内的键）, global.css 令牌]
 * 主题块取 darkCommon / lightCommon / darkOverrides / lightOverrides。
 * 品牌色梯子（primaryColor*）不在此表：它们是为白字对比度专门调的，由 contrast 判据管。
 */
export const NAIVE_TOKEN_MAP = [
  ['darkCommon', 'bodyColor', '--app-bg'],
  ['darkCommon', 'cardColor', '--app-panel'],
  ['darkCommon', 'inputColor', '--wa-60'],
  ['darkCommon', 'inputColorDisabled', '--wa-30'],
  ['darkCommon', 'dividerColor', '--app-border'],
  ['darkCommon', 'borderColor', '--app-border'],
  ['darkCommon', 'tableHeaderColor', '--app-tablehead-bg'],
  ['darkCommon', 'tableColor', '--app-panel'],
  ['darkCommon', 'tableColorHover', '--fill-hover'],
  ['darkCommon', 'tableColorStriped', '--wa-15'],
  ['darkCommon', 'tagColor', '--wa-60'],
  ['darkCommon', 'textColorBase', '--app-text'],
  ['darkCommon', 'textColorDisabled', '--fg-disabled'],
  ['darkCommon', 'placeholderColor', '--fg-placeholder'],
  ['darkCommon', 'scrollbarColor', '--scrollbar-thumb'],
  ['darkCommon', 'scrollbarColorHover', '--scrollbar-thumb-hover'],

  ['lightCommon', 'bodyColor', '--app-bg'],
  ['lightCommon', 'cardColor', '--app-panel'],
  ['lightCommon', 'inputColor', '--app-inset'],
  ['lightCommon', 'inputColorDisabled', '--wa-30'],
  ['lightCommon', 'dividerColor', '--app-border'],
  ['lightCommon', 'borderColor', '--app-border'],
  ['lightCommon', 'tableHeaderColor', '--app-tablehead-bg'],
  ['lightCommon', 'tableColor', '--app-panel'],
  ['lightCommon', 'tableColorHover', '--fill-hover'],
  ['lightCommon', 'tableColorStriped', '--wa-15'],
  ['lightCommon', 'tagColor', '--wa-60'],
  ['lightCommon', 'textColorBase', '--app-text'],
  ['lightCommon', 'textColorDisabled', '--fg-disabled'],
  ['lightCommon', 'placeholderColor', '--fg-placeholder'],
  ['lightCommon', 'scrollbarColor', '--scrollbar-thumb'],
  ['lightCommon', 'scrollbarColorHover', '--scrollbar-thumb-hover'],

  // Tooltip 是 common 里没有的表面色，只能组件级写——也最容易出现「Naive 提示与
  // 自绘图表提示两张皮」，所以单独列出强制对齐
  ['darkOverrides', 'Tooltip.color', '--app-tooltip-bg'],
  ['darkOverrides', 'Tooltip.textColor', '--app-tooltip-text'],
  ['lightOverrides', 'Tooltip.color', '--app-tooltip-bg'],
  ['lightOverrides', 'Tooltip.textColor', '--app-tooltip-text'],
]

/** 需要断言对比度的前景/背景令牌对（背景统一落在 --app-panel，先压到 --app-bg 上） */
export const CONTRAST_TEXT_PAIRS = [
  '--app-text',
  '--app-text-solid',
  '--c-success',
  '--c-warning',
  '--c-danger',
  '--c-info',
]
export const CONTRAST_TEXT_MIN = 4.5
/** 图表色序：只做填充不承载文字，门槛放宽 */
export const CONTRAST_CHART_MIN = 3.0
export const CONTRAST_CHART_PAIRS = [
  '--c-chart-1', '--c-chart-2', '--c-chart-3', '--c-chart-4',
  '--c-chart-5', '--c-chart-6', '--c-chart-7', '--c-chart-8',
  '--c-chart-9', // 流明：B2 定义了 9 色，漏列就等于这一色从未被校验
]

/**
 * 额外的「前景/背景对」断言（对应 App.vue 里显式写死的前景/背景覆盖）。
 * 纪律：App.vue 每新增一对，这里必须同步加一行——覆盖数可以长，断言数必须跟着长。
 * bg 若是半透明，会先压到 --app-bg 上再算。
 */
export const CONTRAST_EXTRA_PAIRS = [
  // Naive Tooltip 与自绘 SVG tooltip（.hover-card / .bar-tip / .chart-tooltip-box）共用这套值，
  // 任一侧在亮色模式下穿帮都会直接表现为「提示框里的字看不见」
  { label: 'tooltip', fg: '--app-tooltip-text', bg: '--app-tooltip-bg', min: 4.5 },
]

/**
 * 输入框墨色（判据 13 input-contrast）的断言表。
 *
 * 为什么必须单列（2026-10-12 用户报「有些输入框都看不清字了」）：
 * 判据 5 的背景**固定取 --app-panel/--app-bg**，而输入框有自己的表面
 * （`inputColor` / `inputColorDisabled` 叠在页面底上，见 App.vue 的 darkCommon/lightCommon）
 * ⇒ 与判据 9（自绘场景）、判据 11（自带底色贴片）**同一类结构盲区**：假设背景唯一。
 * 实测（CDP 读回真实叠层）：`--wa-300` 当禁用墨时，输入框内只有 **2.67（暗）/ 1.89（亮）**，
 * 而判据 5 只验「--wa-300 vs --app-panel」= 2.69 却**从不断言**（它不在 CONTRAST_TEXT_PAIRS 里）
 * ⇒ 12 条判据**全绿**而输入框不可读。占位符同理（3.40 暗 / 3.07 亮）。
 *
 * 表面口径 = 每个主题下 **enabled / disabled × over-card / over-page / over-tinted-row** 六种组合
 * （真实页面里输入框既可能坐在卡片上、也可能坐在裸页上、还可能坐在**行贴片**上——
 *  如 `.util-row` 的 `--wa-35`，实测底 rgb(44,51,68)；取六者最差）。
 * ⚠ 门槛用正文 4.5：输入框里的**值**是正文，不是装饰。占位符按 WCAG 本可放宽，
 *   但实测它在六表面上与值墨同档即可达标 ⇒ 同用 4.5，省掉一个"可以更糊"的口子。
 * ⚠ 「行贴片」这一层是**实测发现**的（首版只建模 card/page 两层，判据绿而
 *   ResourceUtilizationPage 的「不封顶」实测 4.43）⇒ 建模必须覆盖**真实观测到的**层数，
 *   否则又是"判据全绿但页面读不出"。
 */
export const INPUT_INK_PAIRS = [
  { label: '--fg-placeholder', role: '占位符' },
  { label: '--fg-disabled', role: '禁用值' },
]

/**
 * 输入框可能坐在其上的**行贴片**底（按主题给 α 与压底方式）。
 * 为什么是 `--wa-35`：实测命中的是 `.util-row { background: var(--wa-35) }`
 * （ResourceUtilizationPage），压在卡片上；这是当前仓库里输入框所在的最深一层贴片。
 */
export const INPUT_ROW_TINT = { dark: 0.035, light: 0.035 }

/**
 * 描边光晕（`paint-order: stroke` 的 stroke）判据 —— **第四类「背景唯一」盲区**。
 *
 * 为什么必须单列（2026-10-12 用户报「限定S首次UP·版本直伤系数图在明亮主题下字体糊成一团」）：
 * 前面所有判据（5/9/11/13）断言的都是「**墨 vs 底**」。而描边光晕是**墨 vs 墨**——
 * 它要挡的是标签背后的**图形**，所以必须与**字形本身**形成对比。
 * 实测 `.dd-label`：fill = `--wa-820`（**跟随主题**，亮色档压成深墨），
 * stroke 却写死近黑 `rgba(10,10,14,.85)` ⇒ 亮色档「深墨字 + 深墨晕」，
 * **字形整个溶进光晕**（实测 fill-vs-stroke 仅 **1.35:1**，而暗色档 13.42:1）。
 * ⚠ 而当时**全部 12 条判据全绿**：把 fill 单独拿去比卡片底是 9.89:1（超达标）
 * —— 判据结构上看不见「光晕」这一层。这是与判据 9/11/13 同源的第四类盲区。
 *
 * 门槛取 3.0（图表门槛，与 CONTRAST_CHART_MIN 同源）：光晕是**图形**不是正文，
 * 它只需把字形轮廓与背景图形分开（WCAG 对 non-text contrast 亦为 3:1）。
 */
export const HALO_MIN = 3.0

/**
 * 光晕判据的**豁免表**（键 = `file::selector`）。
 *
 * ⚠ **当前为空**，且这不是疏漏——是实测后**故意**的结论（2026-10-12）：
 * 唯一看似需要豁免的 `.strength-label`（fill 是内联数据色 `PALETTE` + 写死黑晕，
 * 「描边字」套路，那个深晕正是它的可读性来源）**对两条判据都不承重**：
 *   · 判据 14 要求规则里**有 `fill` 声明**才比较 ⇒ 它的 fill 是内联给的，天然跳过（不误报）；
 *   · 判据 15 只在 stroke **与某主题令牌逐位同值**时报错 ⇒ `rgba(0,0,0,.55)`
 *     不等于任何令牌的值（实测），天然放过。
 * ⇒ 给它登记豁免 = **死条目**（永不命中的豁免），正是本仓明令要防的「豁免腐烂」，
 *   也会让「豁免仍有效」测试变成一道假绿灯。故**不登记**，改用**规则作用域**表达：
 *   「有 fill 才比较」「与令牌同值才报错」这两条前提本身就精确地放过了数据色场景。
 * ⚠ 若将来有人给 `.strength-label` **补一条 fill 声明**（或把晕改成某个令牌的值），
 *   它会立刻进入判据视野 —— 那时**才**该按实际情况决定是改样式还是登记豁免。
 *
 * 用法（登记时的**硬性纪律**，由 checkTokens.test.ts 的「豁免仍有效」用例机器校验）：
 *   ① 键里的 file 必须是**扫描面里的路径**（`.vue` 或 `src/styles/` 下的 css；
 *      被 `<style src>` 引进来的 `views/<sub>/x.css` **自己不在扫描面**，键要写宿主 .vue）；
 *   ② 该选择器在该文件里必须真实存在；③ 必须仍是一条 `paint-order: stroke` 规则；
 *   ④ 其 stroke 必须仍是**字面量**（改成 var() 后豁免就该删）。
 */
export const HALO_LITERAL_ALLOW_SET = new Map()

/**
 * 形状面（tinted-ink-closure）的**唯一豁免表**（键 = `file::selector`）。
 *
 * 为什么必须开口子（2026-09-18 round 31-a2 实测）：`.rs3d-color-spectrum` 是 3D 曲面的
 * **Z 值色阶图例条** —— 它的色标必须与 JS `getZColor()` 的数值分段**逐位一致**，
 * 否则「图例说的颜色」与「曲面实际画的颜色」分叉。那是**数据色**
 * （UI_THEME_GUIDE §5「明暗通吃，不进变量表」），**不该**跟随主题。
 * `#1e3a8a` 只是**恰好**与 `--c-info-strong` 同值（getZColor 在 t=0 处 r=30,g=58,b=138
 * = #1e3a8a 深海军蓝）⇒ 换令牌会让图例随主题漂移 = 引入分叉，正是本判据要防的反面。
 *
 * ⚠ 纪律（防豁免腐烂）：条目必须**仍被命中** —— 选择器改名/不再是字面量即红，
 * 见 `checkTokens.test.ts` 的「豁免仍然有效」用例。**不是**永久豁免：该选择器一旦
 * 不再是数据色阶，条目必须删除。
 */
export const TINTED_LITERAL_ALLOW_SET = new Map([
  ['src/components/charts/ResponseSurface3D.vue::.rs3d-color-spectrum',
    'Z 值色阶图例：色标必须与 getZColor() 数值分段逐位一致（数据色，不跟随主题）'],
])

export function runAllChecks(root = ROOT, options = {}) {
  const results = []
  const cssPath = join(root, GLOBAL_CSS)
  if (!existsSync(cssPath)) {
    const results = finalizeTokenCheckCoverage([{ name: `global.css 存在`, ok: false, kind: 'semantic', blocking: true, severity: 'error', detail: [`  ✗ 找不到 ${GLOBAL_CSS}`] }])
    return { results, ok: false }
  }
  const css = readFileSync(cssPath, 'utf8')
  const { root: darkTokens, light: lightTokens } = parseGlobalTokens(css)
  const allTokens = new Set([...darkTokens.keys(), ...lightTokens.keys()])
  const scanned = scanVueFiles(root, FONT_SCALE)
  // font-size 的覆盖面是全部字号声明，不是离群违规数；与 scanVueFiles 使用同一声明区口径。
  const fontSizeTotal = scanned.reduce((total, f) => {
    const source = readFileSync(join(root, f.path), 'utf8')
    const css = f.path.endsWith('.css')
      ? stripComments(source)
      : extractStyleBlocks(source, { root, filePath: f.path }).map(b => b.content).join('\n')
    return total + findFontSizes(extractDeclarationRegions(css).join('\n')).length
  }, 0)

  // ---- 1. tokens-defined ----
  const undefinedRefs = new Set()
  let varTotal = 0
  let waRefs = 0
  // .vue + composables 的 .ts 共同构成「UI 层 var() 口径」（见 scanComposableFiles 注释）
  const scannedComposables = scanComposableFiles(root)
  for (const f of [...scanned, ...scannedComposables]) {
    for (const name of f.varRefs) {
      varTotal++
      if (name.startsWith('--wa-')) waRefs++
      // --n-* 是 Naive UI 自身变量，不归本项目令牌管
      if (name.startsWith('--n-')) continue
      if (!allTokens.has(name)) undefinedRefs.add(`${f.path} → ${name}`)
    }
  }
  results.push({
    name: `tokens-defined (规则 11: var() 引用必须在 ${GLOBAL_CSS} 有定义) ${allTokens.size} 个令牌`,
    ok: undefinedRefs.size === 0,
    detail: [...undefinedRefs].sort().map(s => `  ✗ 未定义令牌：${s} → 在 global.css 双主题各补一份，或改回已存在的令牌`),
    coverage: { unit: 'var-refs', actual: varTotal, source: '[...scanned, ...scannedComposables].flatMap(f => f.varRefs).length' },
  })

  // ---- 2. theme-parity（只约束「与主题相关」的令牌）----
  // 判定标准：**值里含色值字面量**（#hex / rgb / rgba / hsl）的才算主题相关。
  //   --space-4: 8px            → 无色值 → 免检（只写 :root 一份即可，靠继承生效）
  //   --fg-2: var(--wa-750)     → 无色值 → 免检（它委托给已对称的 --wa-*）
  //   --shadow-1: 0 1px 2px rgba(2,6,23,.4) → 含色值 → 必须双份（阴影确实随主题变）
  //   --app-bg: #0f172a         → 含色值 → 必须双份
  // 否则「键集完全相等」会把几十个尺度令牌逼着在 html.light 里抄一遍，纯噪音。
  const isThemeDependent = (v) => /#[\da-f]{3,8}\b|rgba?\(|hsla?\(/i.test(v)
  const themeKeys = new Set(
    [...darkTokens.keys(), ...lightTokens.keys()].filter(
      k => isThemeDependent(darkTokens.get(k) ?? '') || isThemeDependent(lightTokens.get(k) ?? ''),
    ),
  )
  const onlyDark = [...themeKeys].filter(k => !lightTokens.has(k))
  const onlyLight = [...themeKeys].filter(k => !darkTokens.has(k))
  results.push({
    name: `theme-parity (含色值令牌双主题对称) ${themeKeys.size}/${themeKeys.size} 需对称，共 ${new Set([...darkTokens.keys(), ...lightTokens.keys()]).size} 个令牌`,
    ok: onlyDark.length === 0 && onlyLight.length === 0,
    detail: [
      ...onlyDark.map(k => `  ✗ 只定义在 :root：${k} → 明亮模式漏色，在 html.light 补一份`),
      ...onlyLight.map(k => `  ✗ 只定义在 html.light：${k} → 夜间模式漏色，在 :root 补一份`),
    ],
    coverage: { unit: 'token-map', actual: themeKeys.size, source: 'themeKeys.size' },
  })

  // ---- 3. hardcoded-color 当前债务计数（非门禁） ----
  const colorDetail = []
  let colorOk = true
  for (const f of scanned) {
    if (HARDCODED_WHITELIST.includes(f.path)) continue
    const baseline = HARDCODED_BASELINE[f.path]
    if (baseline === undefined) {
      if (f.hardcoded > 0) {
        colorOk = false
        colorDetail.push(`  · 新文件硬编码色值：${f.path} = ${f.hardcoded}（当前债务计数，不阻断交付）`)
      }
      continue
    }
    if (f.hardcoded > baseline) {
      colorOk = false
      colorDetail.push(`  · 硬编码色值记录值 ${baseline} → 当前 ${f.hardcoded}：${f.path}`)
    } else if (f.hardcoded < baseline) {
      colorOk = false
      colorDetail.push(`  · 硬编码色值记录值 ${baseline} → 当前 ${f.hardcoded}：${f.path}`)
    }
  }
  const colorSum = scanned.filter(f => !HARDCODED_WHITELIST.includes(f.path))
    .reduce((s, f) => s + f.hardcoded, 0)
  results.push({
    name: `hardcoded-color inventory (当前债务计数，非门禁) 合计 ${colorSum}`,
    ok: colorOk,
    detail: colorDetail,
    coverage: { unit: 'css-values', actual: colorSum, source: 'scanned.filter(f => !HARDCODED_WHITELIST.includes(f.path)).reduce((s, f) => s + f.hardcoded, 0)' },
  })

  // ---- 4. font-size 当前债务计数（非门禁） ----
  const fontDetail = []
  let fontOk = true
  for (const f of scanned) {
    const baseline = FONT_SIZE_BASELINE[f.path] ?? 0
    if (f.fontOutliers.length > baseline) {
      fontOk = false
      const sample = [...new Set(f.fontOutliers)].slice(0, 6).join(' / ')
      fontDetail.push(`  · 离群字号记录值 ${baseline} → 当前 ${f.fontOutliers.length}：${f.path}（${sample}）`)
    } else if (f.fontOutliers.length < baseline) {
      fontOk = false
      fontDetail.push(`  · 离群字号记录值 ${baseline} → 当前 ${f.fontOutliers.length}：${f.path}`)
    }
  }
  const fontSum = scanned.reduce((s, f) => s + f.fontOutliers.length, 0)
  results.push({
    name: `font-size inventory (当前债务计数，非门禁) 离群合计 ${fontSum}`,
    ok: fontOk,
    detail: fontDetail,
    coverage: { unit: 'css-values', actual: fontSizeTotal, source: 'scanned.reduce((n, f) => n + findFontSizes(extractDeclarationRegions(cssOf(f)).join("\\n")).length, 0)' },
  })

  // ---- 5. contrast ----
  const contrastDetail = []
  let contrastPairs = 0
  const checkPairs = (tokens, label) => {
    const bgSolid = resolveTokenColor(tokens, '--app-panel', resolveTokenColor(tokens, '--app-bg', null) ?? { r: 255, g: 255, b: 255, a: 1 })
      ?? resolveTokenColor(tokens, '--app-bg', null)
    if (!bgSolid) { contrastDetail.push(`  ✗ [${label}] 无法解析 --app-panel/--app-bg`); return }
    for (const name of CONTRAST_TEXT_PAIRS) {
      if (!tokens.has(name)) continue // 令牌尚未引入（B2 之前），跳过而非误报
      contrastPairs++
      const fg = resolveTokenColor(tokens, name, bgSolid)
      if (!fg) { contrastDetail.push(`  ✗ [${label}] 无法解析 ${name}`); continue }
      const ratio = contrastRatio(fg, bgSolid)
      if (ratio < CONTRAST_TEXT_MIN) {
        contrastDetail.push(`  ✗ [${label}] ${name} vs --app-panel = ${ratio.toFixed(2)}:1 < ${CONTRAST_TEXT_MIN} → 调整该令牌色值`)
      }
    }
    for (const name of CONTRAST_CHART_PAIRS) {
      if (!tokens.has(name)) continue
      contrastPairs++
      const fg = resolveTokenColor(tokens, name, bgSolid)
      if (!fg) { contrastDetail.push(`  ✗ [${label}] 无法解析 ${name}`); continue }
      const ratio = contrastRatio(fg, bgSolid)
      if (ratio < CONTRAST_CHART_MIN) {
        contrastDetail.push(`  ✗ [${label}] ${name} vs --app-panel = ${ratio.toFixed(2)}:1 < ${CONTRAST_CHART_MIN}（图表色仅填充，门槛放宽）`)
      }
    }
    // 额外对（App.vue 显式写死的前景/背景覆盖，见 CONTRAST_EXTRA_PAIRS）
    for (const p of CONTRAST_EXTRA_PAIRS) {
      if (!tokens.has(p.fg) || !tokens.has(p.bg)) continue
      contrastPairs++
      const bg = resolveTokenColor(tokens, p.bg, resolveTokenColor(tokens, '--app-bg', null) ?? bgSolid)
      const fg = resolveTokenColor(tokens, p.fg, bg)
      if (!bg || !fg) { contrastDetail.push(`  ✗ [${label}] 无法解析 ${p.fg} / ${p.bg}`); continue }
      const ratio = contrastRatio(fg, bg)
      if (ratio < p.min) {
        contrastDetail.push(`  ✗ [${label}] ${p.label}：${p.fg} vs ${p.bg} = ${ratio.toFixed(2)}:1 < ${p.min} → 调整令牌或在 App.vue 里改用它色`)
      }
    }
  }
  checkPairs(darkTokens, 'dark')
  checkPairs(lightTokens, 'light')

  // 明亮主色 vs 白字：把 App.vue 注释里那条硬约束机器化
  try {
    const appSrc = readFileSync(join(root, 'src/App.vue'), 'utf8')
    const m = appSrc.match(/lightCommon[^=]*=\s*\{[\s\S]*?primaryColor\s*:\s*['"]([^'"]+)['"]/)
    if (m) {
      contrastPairs++
      const pc = parseColor(m[1])
      if (pc) {
        const ratio = contrastRatio({ r: 255, g: 255, b: 255, a: 1 }, pc)
        if (ratio < CONTRAST_TEXT_MIN) {
          contrastDetail.push(`  ✗ [light] App.vue lightCommon.primaryColor ${m[1]} vs #ffffff = ${ratio.toFixed(2)}:1 < ${CONTRAST_TEXT_MIN} → 压深主色保按钮白字对比度`)
        }
      } else {
        contrastDetail.push(`  ✗ 无法解析 App.vue 的 lightCommon.primaryColor：${m[1]}`)
      }
    }
  } catch { /* App.vue 缺失由 build 负责报错 */ }

  results.push({
    name: `contrast (WCAG AA 正文 ≥${CONTRAST_TEXT_MIN} / 图表 ≥${CONTRAST_CHART_MIN})`,
    ok: contrastDetail.length === 0,
    detail: contrastDetail,
    coverage: { unit: 'style-pairs', actual: contrastPairs, source: 'dark/light × (present CONTRAST_TEXT_PAIRS + CONTRAST_CHART_PAIRS + CONTRAST_EXTRA_PAIRS) + lightCommon.primaryColor' },
  })

  // ---- 6. alias 当前债务计数（非门禁） ----
  const aliasDetail = [
    `  · --wa-* 直接引用：记录值 ${WA_REF_BASELINE} → 当前 ${waRefs}`,
    `  · var() 引用总数：记录值 ${VAR_TOTAL_BASELINE} → 当前 ${varTotal}`,
  ]
  results.push({
    name: `alias inventory (当前债务计数，非门禁) wa=${waRefs} var=${varTotal}`,
    ok: aliasDetail.length === 0,
    detail: aliasDetail,
    coverage: { unit: 'var-refs', actual: varTotal, source: '[...scanned, ...scannedComposables].flatMap(f => f.varRefs).length' },
  })

  // ---- 7. font-stack-parity ----
  // 字体栈在 global.css(--app-font-sans) 与 App.vue(common.fontFamily) 各有一份，CSS 与 JS
  // 无法互相引用，只能靠机器校验兜住规则 11。Naive 的 n-global-style 会用 App.vue 的值覆盖
  // body，两处分叉 = Naive 组件与自定义组件两套字体。
  const fontStackDetail = []
  const cssFont = darkTokens.get('--app-font-sans') ?? null
  const cssFontLight = lightTokens.get('--app-font-sans') ?? null
  let fontStackCandidateCount = Number(cssFont !== null) + Number(cssFontLight !== null)
  try {
    const appFont = extractAppFontFamily(readFileSync(join(root, 'src/App.vue'), 'utf8'))
    fontStackCandidateCount += Number(appFont !== null)
    if (cssFont === null) {
      fontStackDetail.push(`  ✗ global.css 缺少 --app-font-sans → 在 :root 与 html.light 各补一份`)
    }
    if (cssFontLight !== null && cssFont !== null && normalizeFontStack(cssFont) !== normalizeFontStack(cssFontLight)) {
      fontStackDetail.push(`  ✗ --app-font-sans 双主题不一致：:root 与 html.light 值不同`)
    }
    if (appFont === null) {
      fontStackDetail.push(`  ✗ App.vue 未设置 common.fontFamily → Naive 会用内置字体覆盖 body`)
    } else if (cssFont !== null && normalizeFontStack(appFont) !== normalizeFontStack(cssFont)) {
      fontStackDetail.push(`  ✗ 字体栈分叉：App.vue 的 common.fontFamily 与 global.css 的 --app-font-sans 不一致`)
      fontStackDetail.push(`      App.vue    : ${normalizeFontStack(appFont)}`)
      fontStackDetail.push(`      global.css : ${normalizeFontStack(cssFont)}`)
    }
  } catch { /* App.vue 缺失由 build 负责报错 */ }
  results.push({
    name: `font-stack-parity (规则 11: 字体栈单一事实源 global.css ↔ App.vue)`,
    ok: fontStackDetail.length === 0,
    detail: fontStackDetail,
    coverage: { unit: 'css-values', actual: fontStackCandidateCount, source: '[darkTokens --app-font-sans, lightTokens --app-font-sans, App.vue common.fontFamily].filter(present).length' },
  })

  // ---- 8. naive-token-reuse ----
  // App.vue 的 themeOverrides 是 JS 字面值，引用不了 CSS 变量，每个表面色都得写两遍。
  // 本判据锁死「两边必须同值」，防「Naive 组件一套灰、自定义组件另一套灰」。
  const reuseDetail = []
  let checked = 0
  try {
    const appSrc = readFileSync(join(root, 'src/App.vue'), 'utf8')
    const themeOf = (block) => (block.startsWith('dark') ? darkTokens : lightTokens)
    // 别名层只写在 :root（属于 darkTokens），解析明亮侧时需要这条合并表兜底
    const combined = new Map([...darkTokens, ...lightTokens])
    for (const [block, key, token] of NAIVE_TOKEN_MAP) {
      const section = extractBlock(appSrc, block)
      if (section === null) { reuseDetail.push(`  ✗ App.vue 找不到 ${block} 块`); continue }
      let actual
      if (key.includes('.')) {
        const [comp, inner] = key.split('.')
        actual = extractFlatPairs(extractBlock(section, comp)).get(inner)
      } else {
        actual = extractFlatPairs(section).get(key)
      }
      const expected = resolveTokenRaw(themeOf(block), token, combined)
      if (actual === undefined) { reuseDetail.push(`  ✗ App.vue ${block}.${key} 未设置（期望 ${token}）`); continue }
      if (expected === null) { reuseDetail.push(`  ✗ global.css 缺少令牌 ${token}（${block}.${key} 要引用它）`); continue }
      if (!sameValue(actual, expected)) {
        reuseDetail.push(`  ✗ ${block}.${key} 与 ${token} 漂移：App.vue="${actual}"  global.css="${expected}"`)
      } else checked++
    }
  } catch { /* App.vue 缺失由 build 负责报错 */ }
  results.push({
    name: `naive-token-reuse (规则 11: App.vue 表面色必须取自 global.css 令牌) ${checked}/${NAIVE_TOKEN_MAP.length} 对齐`,
    ok: reuseDetail.length === 0 && checked === NAIVE_TOKEN_MAP.length,
    detail: reuseDetail,
    coverage: { unit: 'token-map', actual: NAIVE_TOKEN_MAP.length, source: 'NAIVE_TOKEN_MAP.length' },
  })

  // ---- 9. scene-contrast（3D 自绘 Canvas 场景）----
  // 为什么单列一条（2026-09-18 round 31，R29-J2 结案）：
  // 判据 5（contrast）只断言「令牌 vs --app-panel/--app-bg」，而 3D 场景的底**不是页面底**
  // ——它由组件自己画（`--scene-bg-inner/outer`）。这正是本 bug 藏身之处：两个组件曾用
  // **固定深底** + 跟随主题的 `--wa-*` 墨色 ⇒ 亮色主题下判据 5 全绿（令牌对页面底达标），
  // 而**场景内**实测塌到 1.01:1。⇒ 判据 5 的覆盖面**结构上到不了**这里，必须显式补。
  // 算法：把半透明场景底的**两端**（内圈/外圈）分别压到 --app-bg 上取实色，再算各墨色的对比度。
  const sceneDetail = []
  let scenePairs = 0
  /**
   * 每个墨色**实际坐在哪个表面上** —— 不能一律当成"坐在三种表面上"。
   * 为什么必须分（首版实测的教训）：HUD/图例文字坐在 `--scene-panel` 浮层上（自带底色），
   * 若也拿它去比容器外圈，`--c-success` 会以 4.19 被判红——**那是假红**：
   * 该文字根本不直接坐在容器渐变上（浮层把它垫起来了）。判据宁可精细，不要"宁可错杀"。
   *   canvas = 画在 Canvas 上（直接坐容器渐变内/外圈）
   *   panel  = 坐在 `--scene-panel` 浮层上（HUD / 图例 / 空态）
   */
  const SCENE_INK_PAIRS = [
    // Canvas 直绘文字：轴标（10px 文字，正文门槛）
    { label: '--scene-axis-x', min: CONTRAST_TEXT_MIN, role: '轴标', on: ['canvas'] },
    { label: '--scene-axis-y', min: CONTRAST_TEXT_MIN, role: '轴标', on: ['canvas'] },
    { label: '--scene-axis-z', min: CONTRAST_TEXT_MIN, role: '轴标', on: ['canvas'] },
    // Canvas 直绘标记（图形 ⇒ 图表门槛）
    { label: '--scene-mark-cur', min: CONTRAST_CHART_MIN, role: '标记', on: ['canvas'] },
    { label: '--scene-mark-max', min: CONTRAST_CHART_MIN, role: '标记', on: ['canvas'] },
    // 次级墨：既是 Canvas 柱阵标签，也是 HUD/图例文字 ⇒ 两类表面都要过
    { label: '--scene-ink-dim', min: CONTRAST_TEXT_MIN, role: '正文', on: ['canvas', 'panel'] },
    // 强调墨：TD3D 的 KPI 直接画在画布上（无浮层底）+ HUD 标题
    { label: '--app-text-solid', min: CONTRAST_TEXT_MIN, role: '正文', on: ['canvas', 'panel'] },
    // 浮层内语义色（RS3D HUD 的涨跌色 / 高亮行、TD3D 副标题）
    { label: '--c-success', min: CONTRAST_TEXT_MIN, role: '正文', on: ['panel'] },
    { label: '--c-danger', min: CONTRAST_TEXT_MIN, role: '正文', on: ['panel'] },
    { label: '--c-info', min: CONTRAST_TEXT_MIN, role: '正文', on: ['panel'] },
  ]
  const checkScene = (tokens, label) => {
    const pageBg = resolveTokenColor(tokens, '--app-bg', null)
    if (!pageBg) { sceneDetail.push(`  ✗ [${label}] 无法解析 --app-bg`); return }
    // 表面清单（名称对齐 SCENE_INK_PAIRS.on 的取值）
    const canvasSurfaces = []
    for (const side of ['--scene-bg-inner', '--scene-bg-outer']) {
      const raw = resolveTokenColor(tokens, side, null)
      if (!raw) { sceneDetail.push(`  ✗ [${label}] 无法解析场景底 ${side}`); continue }
      // 场景底是半透明的（夜间档）⇒ 压到页面底上取实色
      canvasSurfaces.push({ name: side, bg: raw.a < 1 ? flatten(raw, pageBg) : raw, kind: 'canvas' })
    }
    const outer = canvasSurfaces.find(s => s.name === '--scene-bg-outer')?.bg
    const panelRaw = resolveTokenColor(tokens, '--scene-panel', null)
    const surfaces = [...canvasSurfaces]
    if (outer && panelRaw) {
      surfaces.push({
        name: '--scene-panel(over outer)', kind: 'panel',
        bg: panelRaw.a < 1 ? flatten(panelRaw, outer) : panelRaw,
      })
    }
    for (const s of surfaces) {
      for (const p of SCENE_INK_PAIRS) {
        if (!p.on.includes(s.kind)) continue
        if (!tokens.has(p.label)) continue
        scenePairs++
        const fgRaw = resolveTokenColor(tokens, p.label, null)
        if (!fgRaw) { sceneDetail.push(`  ✗ [${label}] 无法解析 ${p.label}`); continue }
        const fg = fgRaw.a < 1 ? flatten(fgRaw, s.bg) : fgRaw
        const ratio = contrastRatio(fg, s.bg)
        if (ratio < p.min) {
          sceneDetail.push(
            `  ✗ [${label}] 3D 场景(${s.name}) ${p.role} ${p.label} = ${ratio.toFixed(2)}:1 < ${p.min}`
            + ` → 场景底与墨色必须**成对**跟随主题（见 global.css 的 --scene-* 注释）`,
          )
        }
      }
    }
  }
  checkScene(darkTokens, 'dark')
  checkScene(lightTokens, 'light')
  results.push({
    name: `scene-contrast (3D 自绘场景的底/墨成对: 正文 ≥${CONTRAST_TEXT_MIN} / 刻度标记 ≥${CONTRAST_CHART_MIN})`,
    ok: sceneDetail.length === 0,
    detail: sceneDetail,
    coverage: { unit: 'style-pairs', actual: scenePairs, source: 'checkScene(dark/light): resolved surfaces × present SCENE_INK_PAIRS matching surface.kind' },
  })

  // ---- 10. scene-ink-closure（**形状面**，与判据 9 成对）----
  // 为什么判据 9 不够：它断言的是「--scene-* 这几个令牌的色值达标」——
  // **有人把场景文字改回 `--wa-450`，判据 9 照样全绿**（那个令牌不在被断言的清单里，
  // 而它自己确实没变）。这正是 R30 §2.3 说的「只有行为面 ⇒ 对'接回错源'全盲」。
  // ⇒ 本判据钉**结构**：3D 自绘场景选择器里的 var() 引用必须落在场景令牌白名单内。
  // 白名单 = 场景底/墨/浮层/轴标/标记 + 语义色 + 结构色（--line 等，均无色值、委托 --wa-*）。
  const closureDetail = []
  let sceneRefs = 0
  /**
   * 场景选择器前缀 → 该规则内允许出现的令牌。
   * ⚠ `--wa-*` **一律不在白名单**：它按页面底调，在自绘场景里语义就是错的（实测亮色档 1.01:1）。
   * `--line`/`--fill-hover`/`--fill-active` 放行：它们委托同名 --wa-* 但**只用于场景外的
   * 控件区**，且无色值本体、双主题逐位不变（R29 已论证）。
   */
  const SCENE_TOKEN_ALLOW = new Set([
    '--scene-bg-inner', '--scene-bg-outer', '--scene-ink-dim', '--scene-panel', '--scene-panel-line',
    '--scene-shadow', '--scene-axis-x', '--scene-axis-y', '--scene-axis-z',
    '--scene-mark-cur', '--scene-mark-max',
    '--app-text-solid', '--c-success', '--c-info', '--c-warning', '--c-danger',
    '--c-success-soft', '--c-info-soft', '--c-warning-soft',
    '--line', '--line-strong', '--fill-hover', '--fill-active', '--app-primary',
  ])
  /** 命中即算「场景内」的选择器前缀（两组件共用的场景容器与浮层） */
  const SCENE_SELECTOR_PREFIXES = [
    '.rs3d-canvas-container', '.rs3d-hud', '.rs3d-legend-bar', '.rs3d-marker-dot', '.dot-cur', '.dot-max',
    '.rs3d-color-spectrum', '.rs3d-spectrum-labels', '.rs3d-empty-overlay', '.rs3d-empty-icon', '.rs3d-empty-text',
    '.td3d-canvas-wrap', '.td3d-hud', '.td3d-center-kpi', '.td3d-kpi-sub', '.td3d-kpi-val', '.td3d-kpi-hint',
  ]
  for (const file of ['src/components/charts/ResponseSurface3D.vue', 'src/components/charts/TeamDamage3DChart.vue']) {
    const src = readFileSync(join(root, file), 'utf8')
    const styleCss = extractStyleBlocks(src, { root, filePath: file }).map(b => b.content).join('\n')
    // 逐条规则扫（选择器 { 声明 }），只看选择器命中场景前缀的
    for (const m of styleCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = m[1].trim()
      if (!SCENE_SELECTOR_PREFIXES.some(p => selector.includes(p))) continue
      for (const name of findVarRefs(m[2])) {
        if (name.startsWith('--n-')) continue // Naive UI 自身变量
        sceneRefs++
        if (!SCENE_TOKEN_ALLOW.has(name)) {
          closureDetail.push(
            `  ✗ ${file} 场景选择器「${selector.split('\n').pop().trim()}」引用了 ${name}`
            + ` → 场景墨/底必须用 --scene-*（该令牌按页面底调，在自绘场景里会读不出；见判据 9）`,
          )
        }
      }
    }
    // Canvas 侧：`ctx.*Style = 'var(--x)'` **会被静默忽略**（不是 CSS 属性赋值）——R29 实测踩到
    // ⚠ 必须先剥注释：两文件的反面教材注释里**逐字写着**这个错误写法（"不要写 ctx.fillStyle = 'var(--wa-450)'"），
    // 不剥就把自己的文档判成违规（实测首版正是如此，2 条假红）。
    const scriptBody = stripJsComments((src.match(/<script[^>]*>([\s\S]*?)<\/script>/) ?? [])[1] ?? '')
    for (const m of scriptBody.matchAll(/ctx\.(?:fill|stroke)Style\s*=\s*['"`]var\(/g)) {
      sceneRefs++
      closureDetail.push(`  ✗ ${file} 第 ${scriptBody.slice(0, m.index).split('\n').length} 行：Canvas 赋值 'var(...)' 会被静默忽略 → 用 utils/canvasTheme.ts 的 readThemeVar()/themeReader() 读回真实色值`)
    }
    // Canvas 侧「不得拿页面墨（--wa-* / --fg-*）当场景墨」：CC-348 起由类型保证，不再正则扫——
    // canvas 取色只能经 utils/canvasTheme.ts 的 readThemeVar / themeReader，实参类型 SceneVar = SCENE_ROOT_FALLBACK 的键集
    // （只有 --scene-* / --app-text-solid / --c-danger），写 '--wa-450' 编译不过；组件自己 getPropertyValue 被 canvasTheme.test.ts 源码锁拦住。
    // （原先这里按 `cssVarColor('--wa-…')` 正则扫；读取器搬走后该正则恒不命中，留着就是假绿。）
  }
  results.push({
    name: `scene-ink-closure (3D 场景只用 --scene-* 墨: 场景选择器的 var() + Canvas 取色)`,
    ok: closureDetail.length === 0,
    detail: closureDetail,
    coverage: { unit: 'var-refs', actual: sceneRefs, source: 'scene selector findVarRefs(non --n-*) + Canvas ctx fill/strokeStyle var() assignments' },
  })

  // ---- 11. tinted-contrast（自带底色贴片）----
  // 为什么必须单列（2026-09-18 round 31-a2）：判据 5 的背景**固定取 --app-panel/--app-bg**，
  // 于是它只回答「令牌 vs 页面底」。而 chip / 表头 / inset 行这类表面在页面底上**又加了一层**
  // （`background: var(--wa-40)` / `var(--c-success-soft)`），墨实际坐在**那一层**上。
  // ⇒ 判据 5 对「贴片上的墨」**结构不可见**：实测 37 条规则亮色档只有 1.03~3.82:1，
  //   而判据 5 **10/10 全绿**。这与判据 9（自绘场景）是**同一类盲区**（假设背景唯一），
  //   只是成因不同：判据 9 是「底由组件自己画」，本条是「底在页面底上又叠了一层」。
  // 算法：把每条规则的 background 先压到页面底取实色，再把 color 压到**该实色**上算对比度。
  // ⚠ 与判据 9 的分表面纪律一致：只对**同一条规则内**的 bg/color 成对断言（不跨规则猜堆叠），
  //   避免"宁可错杀"的假红（R31 教训：假红比漏报更伤——后来者会不信任判据）。
  const tintedDetail = []
  let tintedPairs = 0
  /** 解析一个 CSS 值 → 颜色（支持 var() 跟随 + 渐变取所有色标；半透明压到 under 上） */
  const resolveCssValue = (tokens, value, under) => {
    const one = (v) => {
      v = v.trim()
      const vm = v.match(/^var\(\s*(--[\w-]+)\s*\)$/)
      if (vm) return resolveTokenColor(tokens, vm[1], under)
      const c = parseColor(v)
      if (!c) return null
      return c.a < 1 && under ? flatten(c, under) : c
    }
    // 渐变（linear/radial）：取**全部**色标，逐个参与比较（判据 3 的教训：只取首色会漏）
    if (/gradient\(/i.test(value)) {
      const inner = value.slice(value.indexOf('(') + 1, value.lastIndexOf(')'))
      const stops = []
      let depth = 0, cur = ''
      for (const ch of inner) {
        if (ch === '(') depth++
        if (ch === ')') depth--
        if (ch === ',' && depth === 0) { stops.push(cur); cur = '' } else cur += ch
      }
      stops.push(cur)
      return stops
        .map(s => s.trim())
        .filter(s => !/^(to\s|\d+(deg|turn|rad)|from|at\s|circle|ellipse|linear|radial|conic)/i.test(s))
        .map(s => s.replace(/\s+[\d.]+%$/, ''))
        .map(one)
        .filter(Boolean)
    }
    const c = one(value)
    return c ? [c] : []
  }
  /** 该声明值里的**色值字面量**（hex / rgb[a]），用于形状面与"同值令牌"提示 */
  const colorLiterals = (value) =>
    [...value.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g)].map(m => m[0])
  /**
   * 取一个扫描面文件的**样式正文**。
   * ⚠ 独立 `.css` 文件没有 `<style>` 包裹 ⇒ 直接 `extractStyleBlocks` 会得到 **0 个块**
   * （静默失明，与 scanVueFiles 头注释里那条「搬出 .vue 就三份计数一起消失」同型）。
   * 判据 14 首版就踩了这个坑：它的第一条命中本该落在 `views/timeCharts/TimeChartsPage.css`
   * （`.strength-label`），却因为读不到正文而完全不参与 —— 豁免表测试随即报「选择器不存在」。
   */
  const cssTextOf = (path) => {
    const src = readFileSync(join(root, path), 'utf8')
    if (path.endsWith('.css')) return stripComments(src)
    return extractStyleBlocks(src, { root, filePath: path }).map(b => b.content).join('\n')
  }
  /** 累加各主题下的最差对比度命中 */
  const checkTinted = (tokens, label, hits) => {
    const pageBg = resolveTokenColor(tokens, '--app-bg', null) ?? { r: 255, g: 255, b: 255, a: 1 }
    const panel = resolveTokenColor(tokens, '--app-panel', pageBg) ?? pageBg
    for (const f of scanned) {
      if (STYLE_SHEET_EXCLUDED.includes(f.path)) continue
      let cssText
      try { cssText = extractStyleBlocks(readFileSync(join(root, f.path), 'utf8'), { root, filePath: f.path }).map(b => b.content).join('\n') } catch { continue }
      for (const m of cssText.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = m[1].trim().split('\n').pop().trim()
        const body = m[2]
        const bgM = body.match(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/)
        const fgM = body.match(/(?:^|;)\s*color\s*:\s*([^;]+)/)
        if (!bgM || !fgM) continue
        const bgv = bgM[1].trim(), fgv = fgM[1].trim()
        if (/^(transparent|none|inherit|currentColor|unset|initial)\b/i.test(bgv)) continue
        const bgs = resolveCssValue(tokens, bgv, panel)
        if (!bgs.length) continue // 底解析不了（如数据色 var() 组合）⇒ 跳过而非误报
        const fgs = resolveCssValue(tokens, fgv, null)
        if (!fgs.length) continue
        tintedPairs += bgs.length * fgs.length
        // 墨若半透明，压到**它自己那条规则的底**上（不是页面底）
        const ratios = []
        for (const bg of bgs) {
          for (const fgRaw of resolveCssValue(tokens, fgv, null)) {
            const fg = fgRaw.a < 1 ? flatten(fgRaw, bg) : fgRaw
            ratios.push(contrastRatio(fg, bg))
          }
        }
        const worst = Math.min(...ratios)
        if (worst >= CONTRAST_TEXT_MIN) continue
        const key = `${f.path}::${selector}`
        const rec = hits.get(key) ?? { file: f.path, selector, bgv, fgv, worst: {} }
        rec.worst[label] = worst
        rec.best = { bgv, fgv }
        hits.set(key, rec)
      }
    }
  }
  const tintedHits = new Map()
  checkTinted(darkTokens, 'dark', tintedHits)
  checkTinted(lightTokens, 'light', tintedHits)
  // 只报**两侧都**算得出且至少一侧不达标 —— 单侧缺失说明令牌没双份（theme-parity 会另报）
  for (const rec of [...tintedHits.values()].sort((a, b) => Math.min(...Object.values(a.worst)) - Math.min(...Object.values(b.worst)))) {
    const labels = Object.entries(rec.worst).map(([k, v]) => `${k}=${v.toFixed(2)}`)
    // 若是「字面量逐位等于某 :root 令牌值」，直接给出可执行的替换建议（这是最常见的根因）
    const lits = [...colorLiterals(rec.bgv), ...colorLiterals(rec.fgv)]
    const sameTok = []
    for (const lit of lits) {
      const c = parseColor(lit)
      if (!c) continue
      for (const [k, v] of darkTokens) {
        if (!/^--(c-|app-|scene-)/.test(k)) continue
        if (sameValue(lit, v)) { sameTok.push(`${lit} = ${k}（逐位同值，却是字面量）`); break }
      }
    }
    tintedDetail.push(
      `  ✗ ${rec.file} 「${rec.selector}」墨 ${rec.fgv} 压底 ${rec.bgv} = ${labels.join(' / ')}`
      + ` < ${CONTRAST_TEXT_MIN} → 贴片的墨要按**贴片底**选（不是页面底）：`
      + `浅底用 --fg-2/--app-text，语义底用 --c-*-strong`
      + (sameTok.length ? `；★ ${sameTok.join('；')} ⇒ 换成该令牌即可（夜间逐位不变）` : ''),
    )
  }
  results.push({
    name: `tinted-contrast (自带底色贴片的墨: chip/表头/inset 行 ≥${CONTRAST_TEXT_MIN})`,
    ok: tintedDetail.length === 0,
    detail: tintedDetail,
    coverage: { unit: 'style-pairs', actual: tintedPairs, source: 'checkTinted(dark/light): resolvable background values × resolvable foreground values per rule' },
  })

  // ---- 12. tinted-ink-closure（**形状面**，与判据 11 成对）----
  // 为什么判据 11 不够：它断言的是「**当前**这条规则算出来达标」。
  //   ⇒ **有人把 --fg-2 换回 --wa-450，判据 11 会红（好）**；但**有人把达标的值写死成字面量**
  //   它**照样绿** —— 那条规则从此**不跟随主题**，亮色档再塌回去（这是"接回错源/写死"盲区）。
  // ⇒ 本判据钉**结构**：贴片规则的 bg/fg **不得手抄主题令牌的值**。
  //
  // ★ 口径为什么是「与某**双主题值不同**的令牌逐位同值」而不是「一律不许有字面量」
  //   （首版太宽，实测 17 条命中里多数是**合法的主题无关**贴片 ⇒ 假红）：
  //   反例 = `AppHeader .brand-badge`（`linear-gradient(--app-accent-gold, --app-accent-gold-soft)`
  //   + 深墨 `#241a03`）—— 那个渐变**双主题逐位相同**（品牌金），深墨压金底两侧都达标
  //   ⇒ 判据 11 绿、且它**本就不该**跟随主题。一律禁字面量会把它判成违规 = **假红**。
  //   R31 §2.4 的教训：**假红比漏报更伤**（后来者会不信任判据）⇒ 宁可精细。
  //   而「手抄令牌值」是**可证明**的根因：该字面量**在另一主题下就是错的**（如 #63e2b7 在
  //   白底贴片上 1.49:1，而同值的 var(--c-success) 亮色是 4.63）⇒ 零假阳性、可执行建议明确。
  //   ⚠ 与判据 9/10 的关系：判据 11 已覆盖「对比度」，本条只覆盖「**为什么**它不会跟着主题变」，
  //     两条缺一不可（注入 A/B 实测见 scripts/check-tokens.d.mts 与交接文档）。
  const tintedClosure = []
  let tintedDeclarations = 0
  /**
   * 形状面的**唯一豁免**（键 = `file::selector`）。
   * 为什么必须开口子（2026-09-18 round 31-a2 实测）：`.rs3d-color-spectrum` 是 3D 曲面的
   * **Z 值色阶图例条** —— 它的色标必须与 JS `getZColor()` 的数值分段**逐位一致**，
   * 否则「图例说的颜色」与「曲面实际画的颜色」分叉。那是**数据色**
   * （UI_THEME_GUIDE §5「明暗通吃，不进变量表」），**不该**跟随主题。
   * `#1e3a8a` 只是**恰好**与 `--c-info-strong` 同值（getZColor 在 t=0 处 r=30,g=58,b=138
   * = #1e3a8a 深海军蓝）⇒ 换令牌会让图例随主题漂移 = 引入分叉，正是本判据要防的反面。
   * ⚠ 纪律（防豁免腐烂）：条目必须**仍被命中**（stale 即红，见 checkTokens.test.ts 的
   * 「豁免仍有效」用例）；一旦该选择器不再是数据色阶，豁免必须删除。
   */
  const TINTED_LITERAL_ALLOW = TINTED_LITERAL_ALLOW_SET
  /** 主题相关令牌：双主题值**不同**（值相同 = 与主题无关，允许字面量）。值 → 令牌名 */
  const themeDependentByValue = new Map()
  for (const [k, v] of darkTokens) {
    if (!/^--(c-|app-|scene-)/.test(k)) continue
    if (lightTokens.has(k) && sameValue(v, lightTokens.get(k))) continue // 双主题同值 = 主题无关
    const c = parseColor(v)
    if (c && !themeDependentByValue.has(`${c.r},${c.g},${c.b},${c.a.toFixed(4)}`)) {
      themeDependentByValue.set(`${c.r},${c.g},${c.b},${c.a.toFixed(4)}`, k)
    }
  }
  for (const [k, v] of lightTokens) {
    if (!/^--(c-|app-|scene-)/.test(k)) continue
    if (darkTokens.has(k) && sameValue(v, darkTokens.get(k))) continue
    const c = parseColor(v)
    if (c && !themeDependentByValue.has(`${c.r},${c.g},${c.b},${c.a.toFixed(4)}`)) {
      themeDependentByValue.set(`${c.r},${c.g},${c.b},${c.a.toFixed(4)}`, k)
    }
  }
  for (const f of scanned) {
    if (STYLE_SHEET_EXCLUDED.includes(f.path)) continue
    let cssText
    try { cssText = extractStyleBlocks(readFileSync(join(root, f.path), 'utf8'), { root, filePath: f.path }).map(b => b.content).join('\n') } catch { continue }
    for (const m of cssText.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = m[1].trim().split('\n').pop().trim()
      if (TINTED_LITERAL_ALLOW.has(`${f.path}::${selector}`)) continue
      const body = m[2]
      // ★ 扫**全部**声明，不要求同时有 background：
      //   首版只扫「bg+color 成对」⇒ 漏掉了**只有 color** 的那一类（实测 29 条：
      //   文字继承父容器/页面底，没有自己的 background）——它们与成对那类是**同一个根因**
      //   （手抄令牌值 ⇒ 冻在单主题），漏掉等于护栏只覆盖了一半。
      //   ⚠ 不是过度扩张：判定条件仍是「字面量**逐位等于**某个双主题值不同的令牌」，
      //   故品牌金那类**主题无关**色值不会被误报（见上文 AppHeader 反例）。
      const hits = []
      for (const d of body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)) {
        const prop = d[1]
        if (!/(color|background|fill|stroke|shadow|border)/.test(prop)) continue
        tintedDeclarations++
        for (const lit of colorLiterals(d[2])) {
          const c = parseColor(lit)
          if (!c) continue
          const tok = themeDependentByValue.get(`${c.r},${c.g},${c.b},${c.a.toFixed(4)}`)
          if (tok) hits.push(`${prop}: ${lit} = ${tok}（逐位同值）`)
        }
      }
      if (!hits.length) continue
      tintedClosure.push(
        `  ✗ ${f.path} 「${selector}」的手抄色值 ${hits.join('；')}`
        + ` → 该令牌**双主题值不同**，抄成字面量后这条规则**不再跟随主题**（亮色档会塌回去）；`
        + `直接换成 var(<令牌>) —— 夜间逐位不变、亮色档自动生效`,
      )
    }
  }
  results.push({
    name: `tinted-ink-closure (贴片不得手抄主题令牌值: 抄了就冻在单主题)`,
    ok: tintedClosure.length === 0,
    detail: tintedClosure,
    coverage: { unit: 'css-values', actual: tintedDeclarations, source: 'all non-exempt scanned rule declarations whose property matches color|background|fill|stroke|shadow|border' },
  })

  // ---- 13. input-contrast（输入框有自己的表面）----
  // 为什么必须单列（2026-10-12 用户报「有些输入框都看不清字了」）：
  // 判据 5 的背景**固定取 --app-panel/--app-bg**，而输入框**自带表面**——`inputColor` /
  // `inputColorDisabled` 在页面底上又叠了一层（App.vue 的 darkCommon/lightCommon）。
  // ⇒ 与判据 9（自绘场景）、判据 11（贴片）**同一类结构盲区**：都假设「背景唯一」。
  // 实测（CDP 读回真实叠层）：--wa-300 当禁用墨时输入框内只有 **2.67（暗）/ 1.89（亮）**；
  // 占位符 3.40 / 3.07 —— 而 **12 条判据全绿**（--wa-300 根本不在被断言的清单里，
  // 占位符那条又只按 --app-panel 算、门槛还放宽到 3）。
  // 算法：按每个主题的 **enabled/disabled × over-card/over-page** 四种真实组合取最差。
  // ⚠ 表面色从 NAIVE_TOKEN_MAP 取（不另读 App.vue）——单一事实源，判据 8 已保证它与令牌同值。
  const inputDetail = []
  let inputPairs = 0
  const inputSurfaceOf = (tokens, block, key, under) => {
    const entry = NAIVE_TOKEN_MAP.find(([b, k]) => b === block && k === key)
    if (!entry) return null
    const raw = resolveTokenColor(tokens, entry[2], null)
    if (!raw) return null
    return raw.a < 1 ? flatten(raw, under) : raw
  }
  const checkInputs = (tokens, label, block) => {
    const pageBg = resolveTokenColor(tokens, '--app-bg', null) ?? { r: 255, g: 255, b: 255, a: 1 }
    const panel = resolveTokenColor(tokens, '--app-panel', pageBg) ?? pageBg
    // 行贴片：把 --wa-35 那一档压到卡片上（暗=白α / 亮=墨α，与主题墨一致）
    const tint = INPUT_ROW_TINT[label]
    const tintInk = label === 'dark' ? { r: 255, g: 255, b: 255 } : { r: 23, g: 26, b: 31 }
    const row = flatten({ ...tintInk, a: tint }, panel)
    const surfaces = []
    for (const [key, tag] of [['inputColor', 'enabled'], ['inputColorDisabled', 'disabled']]) {
      for (const [under, where] of [[panel, 'over-card'], [pageBg, 'over-page'], [row, 'over-row']]) {
        const bg = inputSurfaceOf(tokens, block, key, under)
        if (!bg) { inputDetail.push(`  ✗ [${label}] 无法解析 ${block}.${key} 对应的令牌`); continue }
        surfaces.push({ name: `${tag}/${where}`, bg })
      }
    }
    for (const s of surfaces) {
      for (const p of INPUT_INK_PAIRS) {
        if (!tokens.has(p.label)) continue
        inputPairs++
        const fgRaw = resolveTokenColor(tokens, p.label, null)
        if (!fgRaw) { inputDetail.push(`  ✗ [${label}] 无法解析 ${p.label}`); continue }
        const fg = fgRaw.a < 1 ? flatten(fgRaw, s.bg) : fgRaw
        const ratio = contrastRatio(fg, s.bg)
        if (ratio < CONTRAST_TEXT_MIN) {
          inputDetail.push(
            `  ✗ [${label}] 输入框(${s.name}) ${p.role} ${p.label} = ${ratio.toFixed(2)}:1 < ${CONTRAST_TEXT_MIN}`
            + ` → 输入框墨要按**输入框自己的表面**选（不是页面底）：见 global.css 的 --fg-disabled 注释`,
          )
        }
      }
    }
  }
  checkInputs(darkTokens, 'dark', 'darkCommon')
  checkInputs(lightTokens, 'light', 'lightCommon')
  results.push({
    name: `input-contrast (输入框自带表面的墨: 占位符/禁用值 ≥${CONTRAST_TEXT_MIN})`,
    ok: inputDetail.length === 0,
    detail: inputDetail,
    coverage: { unit: 'style-pairs', actual: inputPairs, source: 'checkInputs(dark/light): resolved input surfaces × present INPUT_INK_PAIRS' },
  })

  // ---- 14. halo-contrast（描边光晕：墨坐在墨上）----
  // 为什么必须单列（2026-10-12）：判据 5/9/11/13 断言的都是「墨 vs 底」，
  // 而 `paint-order: stroke` 的光晕是**与字形相邻的墨**——它只需与**字形**分离。
  // 实测 `.dd-label`：fill 跟随主题（亮色档=深墨）、stroke 写死近黑 ⇒ 亮色档
  // fill-vs-stroke **1.35:1**（字形溶进光晕），而 fill 单独看 vs 白卡 9.89:1 **超达标**
  // ⇒ 所有旧判据全绿。这是第四类「背景唯一」盲区：**漏掉了"光晕"这层**。
  // 算法：对每条含 `paint-order: stroke` 的规则的 fill/stroke 求对比（两侧各算一遍，
  // 因为 fill 可能内联给），fill 解析不到时跳过（数据色内联，由形状面兜）。
  const haloDetail = []
  let haloPairs = 0
  const checkHalo = (tokens, label) => {
    const pageBg = resolveTokenColor(tokens, '--app-bg', null) ?? { r: 255, g: 255, b: 255, a: 1 }
    const panel = resolveTokenColor(tokens, '--app-panel', pageBg) ?? pageBg
    for (const f of scanned) {
      if (STYLE_SHEET_EXCLUDED.includes(f.path)) continue
      let cssText
      try { cssText = cssTextOf(f.path) } catch { continue }
      for (const m of cssText.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = m[1].trim().split('\n').pop().trim()
        const body = m[2]
        if (!/paint-order\s*:\s*stroke/.test(body)) continue
        if (HALO_LITERAL_ALLOW_SET.has(`${f.path}::${selector}`)) continue
        const strokeM = body.match(/(?:^|;)\s*stroke\s*:\s*([^;]+)/)
        if (!strokeM) continue // 没写 stroke ⇒ 无光晕（如只声明了 paint-order）
        const strokeRaw = resolveCssValue(tokens, strokeM[1].trim(), panel)[0]
        if (!strokeRaw) continue
        const fillM = body.match(/(?:^|;)\s*fill\s*:\s*([^;]+)/)
        if (!fillM) continue // fill 由内联/继承给（数据色）⇒ 由形状面 halo-ink-closure 管
        const fillRaw = resolveCssValue(tokens, fillM[1].trim(), panel)[0]
        if (!fillRaw) continue
        haloPairs++
        const ratio = contrastRatio(fillRaw, strokeRaw)
        if (ratio < HALO_MIN) {
          haloDetail.push(
            `  ✗ [${label}] ${f.path} 「${selector}」字形 fill ${fillM[1].trim()} vs 光晕 stroke ${strokeM[1].trim()} = ${ratio.toFixed(2)}:1 < ${HALO_MIN}`
            + ` → 光晕是**与字形相邻的墨**：fill 跟随主题时光晕必须**成对跟随**（见 global.css 的 --chart-halo 注释）`,
          )
        }
      }
    }
  }
  checkHalo(darkTokens, 'dark')
  checkHalo(lightTokens, 'light')
  results.push({
    name: `halo-contrast (描边光晕必须与字形分离: fill vs stroke ≥${HALO_MIN})`,
    ok: haloDetail.length === 0,
    detail: haloDetail,
    coverage: { unit: 'halo-pairs', actual: haloPairs, source: 'checkHalo(dark/light): paint-order stroke rules with resolvable fill and stroke' },
  })

  // ---- 15. halo-ink-closure（**形状面**，与判据 14 成对）----
  // 为什么判据 14 不够：它只在**能解析出 fill** 时报错；fill 由内联数据色给时它跳过
  // （不跳过就是假红）。于是「光晕写死字面量」这件事本身它看不见 ——
  // 而这正是「亮色档会不会失效」的**可证明根因**：
  // 写死 = 该规则不跟随主题；fill 若跟随主题 ⇒ 亮色档必然同向塌陷。
  // ⇒ 本判据钉**结构**：光晕规则里不得出现**手抄主题令牌值**的字面量（豁免表除外）。
  const haloClosure = []
  let haloStrokes = 0
  /**
   * 主题相关令牌：双主题值**不同** ⇒ 抄成字面量就会冻在单主题。值 → 令牌名。
   * ⚠ 这里**不套 `--(c-|app-|scene-)` 前缀**（判据 12 那套）：光晕令牌是 `--chart-halo`，
   * 前缀是 `--chart-`（`--c-` 匹配不到 `--chart`）——套前缀会让本条**对刚修的那个令牌失明**，
   * 实测：注入「写死 = --chart-halo 的暗色值」时判据 14 红而本条绿 ⇒ 形状面形同虚设。
   * 光晕本就与 fill 成对，凡是「双主题不同值」的令牌都是它的合法来源，无需按前缀收窄。
   */
  const themeDependentByValueHalo = new Map()
  for (const [k, v] of darkTokens) {
    if (lightTokens.has(k) && sameValue(v, lightTokens.get(k))) continue
    const c = parseColor(v)
    if (c && !themeDependentByValueHalo.has(`${c.r},${c.g},${c.b},${c.a.toFixed(4)}`)) {
      themeDependentByValueHalo.set(`${c.r},${c.g},${c.b},${c.a.toFixed(4)}`, k)
    }
  }
  for (const f of scanned) {
    if (STYLE_SHEET_EXCLUDED.includes(f.path)) continue
    let cssText
    try { cssText = cssTextOf(f.path) } catch { continue }
    for (const m of cssText.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = m[1].trim().split('\n').pop().trim()
      const body = m[2]
      if (!/paint-order\s*:\s*stroke/.test(body)) continue
      if (HALO_LITERAL_ALLOW_SET.has(`${f.path}::${selector}`)) continue
      const strokeM = body.match(/(?:^|;)\s*stroke\s*:\s*([^;]+)/)
      if (!strokeM) continue
      haloStrokes++
      const sv = strokeM[1].trim()
      if (/^var\(/.test(sv)) continue // 走令牌 = 正确写法
      for (const lit of colorLiterals(sv)) {
        const c = parseColor(lit)
        if (!c) continue
        const tok = themeDependentByValueHalo.get(`${c.r},${c.g},${c.b},${c.a.toFixed(4)}`)
        if (tok) {
          haloClosure.push(
            `  ✗ ${f.path} 「${selector}」的光晕 stroke ${lit} 与主题令牌 ${tok} **逐位同值**`
            + ` → 抄成字面量后该规则不跟随主题（fill 跟随 ⇒ 亮色档会塌回去）；直接写 var(${tok})`,
          )
        }
      }
    }
  }
  results.push({
    name: `halo-ink-closure (光晕不得手抄主题令牌值: 抄了就冻在单主题)`,
    ok: haloClosure.length === 0,
    detail: haloClosure,
    coverage: { unit: 'css-values', actual: haloStrokes, source: 'all non-exempt paint-order stroke declarations, including var() strokes' },
  })

  const governed = finalizeTokenCheckCoverage(applyTokenCheckPolicy(results, options))
  return {
    results: governed,
    ok: governed.every(r => !r.blocking || r.ok),
    stats: { scanned, varTotal, waRefs, darkTokens, lightTokens },
  }
}

/** 存量计数只报告，不参与交付否决；语义检查才按作用域决定是否阻断。 */
export const TOKEN_INVENTORY_CHECKS = new Set(['hardcoded-color', 'font-size', 'alias'])
/** 这些判据的 detail 带源码文件路径，可安全做 ownedPaths/base diff 归因。 */
export const TOKEN_FILE_SCOPED_CHECKS = new Set([
  'tokens-defined', 'scene-ink-closure', 'tinted-contrast', 'tinted-ink-closure',
  'halo-contrast', 'halo-ink-closure',
])

const tokenCheckId = name => String(name).split(/[ (]/, 1)[0]
const asInventoryDetail = line => String(line).replace(/^  ✗/, '  ·')
const asWarningDetail = line => String(line).replace(/^  ✗/, '  ⚠')

/**
 * 检查策略（用户 2026-12-03 裁决）：
 * - hardcoded/font-size/alias 永远只是当前债务计数，frozen 仅作历史参照，不是开发否决权。
 * - scope=all：语义判据全量阻断；scope=changed：全局语义仍阻断，文件级语义只看触达文件。
 * - attribution=owned 且有 baseResults：只拦相对 base 新增的违例。
 * - 共享工作区自动 git diff / base 不可读时归因不充分，一律降级 warning，绝不把归属不清判成违例。
 */
export function applyTokenCheckPolicy(results, options = {}) {
  const scope = options.scope ?? 'all'
  const changedPaths = new Set(options.changedPaths ?? [])
  const owned = options.attribution === 'owned'
  const baseById = new Map((options.baseResults ?? []).map(r => [tokenCheckId(r.name), r]))
  return results.map(result => {
    const id = tokenCheckId(result.name)
    if (TOKEN_INVENTORY_CHECKS.has(id)) {
      return {
        ...result,
        kind: 'inventory', blocking: false, observedOk: result.ok, ok: true,
        detail: result.detail.map(asInventoryDetail),
      }
    }
    if (scope !== 'changed' || !TOKEN_FILE_SCOPED_CHECKS.has(id)) {
      return { ...result, kind: 'semantic', blocking: true, severity: 'error' }
    }
    const touched = result.detail.filter(line => [...changedPaths].some(path => line.includes(path)))
    const canAttribute = owned && baseById.has(id)
    if (!canAttribute) {
      return {
        ...result,
        kind: 'semantic', blocking: false, severity: 'warning', ok: true,
        detail: touched.map(asWarningDetail),
      }
    }
    const before = new Set((baseById.get(id)?.detail ?? []).map(String))
    const added = touched.filter(line => !before.has(String(line)))
    return {
      ...result,
      kind: 'semantic', blocking: true, severity: 'error', ok: added.length === 0,
      detail: added,
    }
  })
}
