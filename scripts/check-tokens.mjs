#!/usr/bin/env node
// 机器护栏：设计令牌体系（AGENTS 规则 11「跨文件常量只从单一来源引用」在样式层的落地）。
//
// 为什么存在：本仓库 27 个 .vue 各带一个 <style scoped>，共 4085 行 CSS，但**只有颜色令牌**
// （--app-* / --wa-*）——间距/圆角/字号/阴影/层级/动效全部靠各文件手写。结果是同一语义有
// 十几种写法（绿 #63e2b7×16、金橙 #f6ad55/#facc15/#fbbf24/#f0a020 四种、红四种），改一处
// 要改十处，且明亮模式无人兜底（26 个 .vue 里 0 个有 html.light 覆盖）。
//
// 纯 CSS 改动在本仓库**没有任何自动化 verifier**：132 个 .test.ts 无一 import .vue，
// vitest environment='node'，1256 用例对样式全盲——既不会红，也证明不了生效。
// 本文件就是补这个缺口的：把「令牌是否闭合」「双主题是否对称」「色值是否回收」
// 「对比度是否达标」变成会大声失败的机器判据。
//
// 九条判据：
//   1. tokens-defined    —— var(--x) 引用必须在 global.css 有定义（防拼写/漏定义）
//   2. theme-parity      —— :root 与 html.light 的令牌键集必须双向相等（防双主题走偏）
//   3. hardcoded-color   —— 硬编码色值当前债务计数（非门禁）
//   4. font-size         —— 字号尺度离群值当前债务计数（非门禁）
//   5. contrast          —— 关键前景/背景对对比度达标（明亮模式白底白字的机器兜底）
//   6. alias             —— --wa-* / var() 当前绝对读数与历史参照（非门禁）
//      （口径 = src 下全部 .vue **加** src/composables 下的 .ts：把取色/几何抽到 .ts 不再被误报）
//   7. font-stack-parity —— global.css 与 App.vue 的字体栈同源
//   8. naive-token-reuse —— App.vue 的 themeOverrides 与 global.css 令牌同值
//   9. scene-contrast    —— **3D 自绘 Canvas 场景**的底/墨成对达标
//      ⚠ 为什么必须单列（2026-09-18 round 31）：判据 5 的背景固定取 --app-panel/--app-bg，
//      而 3D 场景的底**由组件自己画**（不是页面底）⇒ 两个组件用固定深底 + 跟随主题的 --wa-*
//      墨色时，判据 5 **全绿**（令牌对页面底确实达标）而场景内实测塌到 **1.01:1**。
//      即：判据 5 的覆盖面**结构上到不了**自绘场景 —— 这是"护栏全绿但页面不可读"的典型盲区。
//  10. scene-ink-closure —— **形状面**，与判据 9 成对：场景选择器的 var() 必须落在 --scene-* 白名单
//  11. tinted-contrast  —— **自带底色贴片**（chip / 表头 / inset 行）的墨对比度达标
//      ⚠ 与判据 9 同源的**第二类结构盲区**（2026-09-18 round 31-a2 实测）：判据 5 的背景
//      **固定取 --app-panel**，而这类贴片在页面底上**又加了一层**（--wa-20~100 / 语义 -soft）
//      ⇒ 判据 5 只验「令牌 vs 页面底」，看不见「贴片上的墨」。实测：**37 条规则**在亮色档
//      掉到 1.03~3.82:1（23 条连 3.0 都不到），而判据 5 **全绿**。
//      另一条独立通路：**字面量与 :root 令牌逐位同值**（手抄的产物）⇒ 亮色档完全失效
//      （如 `#63e2b7` 在白底贴片上 1.49:1，而 `var(--c-success)` 是 4.63）。
//  12. tinted-ink-closure —— **形状面**，与判据 11 成对：贴片规则里不得写字面量色值
//      （= 该表面无法跟随主题）。只有行为面 ⇒ 「把 `--fg-2` 换回 `--wa-450`」看不见
//      （--wa-450 自己没变、仍在白名单外但值合法）；只有形状面 ⇒ 「字面量换成同值的错令牌」看不见。
//  13. input-contrast   —— **输入框自带表面**（inputColor / inputColorDisabled 叠底）上的墨达标
//      ⚠ 第三类结构盲区（2026-10-12 用户报「有些输入框都看不清字了」）：判据 5 的背景
//      **固定取 --app-panel/--app-bg**，而输入框在页面底上**又叠了一层**（与判据 11 同因、
//      不同表面）。实测禁用墨 --wa-300 在输入框内只有 **2.67（暗）/ 1.89（亮）**、
//      占位符 3.40 / 3.07，而**当时 12 条判据全绿**——因为 --wa-300 压根不在被断言的清单里，
//      占位符那条又只按 --app-panel 算且门槛放宽到 3。修法 = 新增 --fg-disabled 令牌
//      （输入框专属）+ 占位符提到 4.5 档 + 本条按**四种真实表面组合**取最差。
//  14. halo-contrast    —— **描边光晕**（`paint-order: stroke` 的 stroke）与字形分离达标
//      ⚠ 第四类「背景唯一」盲区（2026-10-12 用户报「直伤系数图明亮主题下糊成一团」）：
//      前四条判据全是「**墨 vs 底**」，而光晕是「**墨 vs 墨**」——它只需与**字形**分离。
//      实测 `.dd-label`：fill 跟随主题（亮色档=深墨）、stroke 写死近黑 ⇒ fill-vs-stroke
//      **1.35:1**（字形溶进光晕），而 fill 单独看 vs 白卡 9.89:1 **超达标** ⇒ 旧判据全绿。
//  15. halo-ink-closure —— **形状面**，与判据 14 成对：光晕不得手抄主题令牌值
//      （fill 由内联数据色给时判据 14 会跳过，那条通路只有形状面看得见）。
//
// 用法：
//   node scripts/check-tokens.mjs             # 全量语义硬门 + 存量读数
//   node scripts/check-tokens.mjs --changed   # 四环口径：触达语义；归因不足自动降级告警
//   node scripts/check-tokens.mjs --paths src/views/Foo.vue  # 显式 ownedPaths，只拦 base 新增语义违例
//   node scripts/check-tokens.mjs --report-only # 全量审计，始终退出 0（npm run audit:tokens）
//   node scripts/check-tokens.mjs --report    # 打印当前值；baseline 仅作历史参照
//
// 用户裁决 2026-12-03：硬门只保留当前正确性与可归因的新增违例；存量计数/漂移不做开发否决权。
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runAllChecks } from './lib/check-tokens/checks.mjs'
import { ROOT } from './lib/check-tokens/config.mjs'
import { HARDCODED_WHITELIST } from './lib/check-tokens/baselines.mjs'

export * from './lib/check-tokens/config.mjs'
export * from './lib/check-tokens/text.mjs'
export * from './lib/check-tokens/color.mjs'
export * from './lib/check-tokens/scan.mjs'
export * from './lib/check-tokens/baselines.mjs'
export * from './lib/check-tokens/checks.mjs'

// ---------------------------------------------------------------- CLI

export function parseTokenPaths(raw) {
  if (!raw) return []
  let values
  if (String(raw).trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(String(raw))
      values = Array.isArray(parsed) ? parsed : []
    } catch { values = [] }
  } else values = String(raw).split(/[\n,]/)
  return [...new Set(values.map(v => String(v).trim()).filter(Boolean))]
}

const gitText = (root, args) => {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error((result.stderr || `git ${args.join(' ')} 退出 ${result.status}`).trim())
  return result.stdout.trim()
}
const normalizeOwnedPath = (root, path) => {
  const rel = relative(root, resolve(root, path)).split('\\').join('/')
  return rel.startsWith('src/') && !rel.includes('../') ? rel : null
}

/**
 * changed 的默认 git-diff 在多人共享工作区里不能证明归属 ⇒ attribution=degraded。
 * 只有显式 --paths / ZC_TOKEN_PATHS 才声明 ownedPaths；base 读取失败会再次降级。
 */
export function resolveTokenScope(root = ROOT, argv = process.argv.slice(2), env = process.env) {
  const argAt = argv.indexOf('--paths')
  const rawOwned = argAt >= 0 ? argv[argAt + 1] : env.ZC_TOKEN_PATHS
  const hasExplicit = rawOwned !== undefined
  const changed = argv.includes('--changed') || hasExplicit
  let baseRef = env.ZC_TOKEN_BASE || 'HEAD'
  const warnings = []
  if (!env.ZC_TOKEN_BASE) {
    try {
      const upstream = gitText(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'])
      if (upstream) baseRef = gitText(root, ['merge-base', 'HEAD', upstream])
    } catch { /* 无 upstream 时以 HEAD 为本地 base */ }
  }
  const paths = new Set()
  if (changed && hasExplicit) {
    for (const p of parseTokenPaths(rawOwned)) {
      const normalized = normalizeOwnedPath(root, p)
      if (normalized) paths.add(normalized)
    }
  } else if (changed) {
    try {
      const tracked = gitText(root, ['diff', '--name-only', '--diff-filter=ACMR', baseRef, '--', 'src'])
      const untracked = gitText(root, ['ls-files', '--others', '--exclude-standard', '--', 'src'])
      for (const p of [...tracked.split('\n'), ...untracked.split('\n')]) {
        const normalized = normalizeOwnedPath(root, p)
        if (normalized) paths.add(normalized)
      }
      warnings.push('共享工作区自动 git diff 无法证明会话归属：文件级语义违例仅告警；用 --paths/ZC_TOKEN_PATHS 声明 ownedPaths 后才硬拦新增项')
    } catch (error) {
      warnings.push(`触达面归因失败，文件级语义检查降级为告警：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return {
    scope: changed ? 'changed' : 'all',
    changedPaths: [...paths].sort(),
    attribution: hasExplicit ? 'owned' : 'degraded',
    baseRef,
    warnings,
  }
}

function readBaseResults(root, baseRef) {
  const dir = mkdtempSync(join(tmpdir(), 'zzz-token-base-'))
  try {
    const archive = execFileSync('git', ['archive', baseRef, 'src'], {
      cwd: root, maxBuffer: 256 * 1024 * 1024,
    })
    execFileSync('tar', ['-x', '-C', dir], { input: archive })
    return runAllChecks(dir).results
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const isReport = process.argv.includes('--report')
const reportOnly = process.argv.includes('--report-only')
const invokedAsCli = process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href

if (invokedAsCli) {
  if (isReport) {
    const { results, stats } = runAllChecks()
    console.log('=== 判据覆盖（actual 来自真实扫描集合，不是 violations）===')
    for (const r of results) {
      console.log(`${r.ok ? 'ok' : '✗'} ${r.name} · coverage unit=${r.coverage?.unit ?? '<missing>'} actual=${r.coverage?.actual ?? '<missing>'}`)
    }
    const passed = results.filter(r => r.ok).length
    console.log(`判据结果：${passed}/${results.length} ok`)
    if (passed !== results.length) process.exitCode = 1
    console.log('')
    const rows = stats.scanned
      .filter(f => f.hardcoded > 0 || f.fontOutliers.length > 0)
      .map(f => ({ path: f.path, hardcoded: f.hardcoded, fontOutliers: f.fontOutliers.length }))
    console.log('=== 按文件实测（历史记录值；不是交付门禁）===')
    console.log('export const HARDCODED_BASELINE = {')
    for (const r of rows.filter(r => r.hardcoded > 0 && !HARDCODED_WHITELIST.includes(r.path))) {
      console.log(`  '${r.path}': ${r.hardcoded},`)
    }
    console.log('}')
    console.log('')
    console.log('export const FONT_SIZE_BASELINE = {')
    for (const r of rows.filter(r => r.fontOutliers.length > 0)) console.log(`  '${r.path}': ${r.fontOutliers.length},`)
    console.log('}')
    console.log('')
    console.log(`export const WA_REF_BASELINE = ${stats.waRefs}`)
    console.log(`export const VAR_TOTAL_BASELINE = ${stats.varTotal}`)
    console.log('')
    const totalHard = stats.scanned.reduce((s, f) => s + f.hardcoded, 0)
    const totalFont = stats.scanned.reduce((s, f) => s + f.fontOutliers.length, 0)
    console.log(`合计：硬编码色值 ${totalHard} 处 / 离群字号 ${totalFont} 处 / var() ${stats.varTotal}（其中 --wa-* ${stats.waRefs}）`)
    const outliers = new Map()
    for (const f of stats.scanned) for (const v of f.fontOutliers) outliers.set(v, (outliers.get(v) ?? 0) + 1)
    console.log('离群字号取值分布：' + [...outliers.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v}×${n}`).join('  '))
  } else {
    const scope = resolveTokenScope()
    let baseResults = null
    if (scope.scope === 'changed' && scope.attribution === 'owned') {
      try { baseResults = readBaseResults(ROOT, scope.baseRef) } catch (error) {
        scope.attribution = 'degraded'
        scope.warnings.push(`base=${scope.baseRef} 无法对拍，文件级语义检查降级为告警：${error instanceof Error ? error.message : String(error)}`)
      }
    }
    const { results, ok } = runAllChecks(ROOT, {
      scope: scope.scope,
      changedPaths: scope.changedPaths,
      attribution: scope.attribution,
      baseResults,
    })
    console.log(`token scope=${scope.scope} · files=${scope.changedPaths.length} · attribution=${scope.attribution} · base=${scope.baseRef}`)
    for (const warning of scope.warnings) console.log(`⚠ ${warning}`)
    for (const r of results) {
      const mark = r.kind === 'inventory' ? '·' : r.severity === 'warning' && r.detail.length ? '⚠' : r.ok ? 'ok' : '✗'
      console.log(`${mark} ${r.name}`)
      for (const d of r.detail) console.log(d)
    }
    const failed = results.filter(r => r.blocking && !r.ok)
    const warningGroups = results.filter(r => r.severity === 'warning' && r.detail.length > 0)
    const inventory = results.filter(r => r.kind === 'inventory')
    if (reportOnly) {
      console.log(`全量审计完成（仅报告，退出 0）：语义红 ${failed.length} / 告警 ${warningGroups.length} / 存量读数 ${inventory.length}`)
    } else {
      if (!ok) { console.log(`${failed.length} token semantic check(s) failed`); process.exit(1) }
      console.log(`token semantic checks passed · 告警 ${warningGroups.length} · 非门禁存量读数 ${inventory.length}`)
    }
  }
}
