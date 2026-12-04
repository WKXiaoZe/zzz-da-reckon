/**
 * UI 覆盖契约与正式 DOM 体检。
 *
 * collectUiReport 会经 inPageCall 注入浏览器：只能引用形参、浏览器全局与 inPageHidden。
 * inspectUi 是正式 CLI 与负向自测的唯一体检入口，禁止在测试里复制一套判定。
 */
import { exitCodeFor, inPageCall, rawNumberLeaks, resolveTabPath } from './ui-check-runtime.mjs'

const argValues = (argv, name) => {
  const out = []
  for (let i = 0; i < argv.length; i++) if (argv[i] === name) out.push(argv[i + 1] ?? '')
  return out
}
const argValue = (argv, name) => argValues(argv, name)[0]

export function defaultDifficultyContract() {
  return {
    name: 'default-difficulty-curve',
    expectations: [
      {
        name: '可见控件',
        selector: '.calc-content .n-button, .calc-content .n-base-selection, .calc-content .n-radio-button',
        min: 1,
      },
      {
        name: '曲线摘要表',
        selector: '.detail-card .detail-table-wrap',
        ancestorSelector: '.detail-card',
        ancestorText: '曲线摘要',
        min: 1,
      },
      {
        name: '曲线标注或曲线段',
        selector: '.curve-jump-label, .curve-seg',
        min: 1,
      },
    ],
    requiredTexts: ['难度曲线', '计算曲线', '曲线摘要'],
  }
}

/** 自测夹具与默认页使用同一契约形状；显式控件/表格/曲线/文本均非零。 */
export function selfTestContract() {
  return {
    name: 'negative-injection-fixture',
    expectations: [
      { name: '可见控件', selector: '.n-button', min: 1 },
      {
        name: '曲线摘要表',
        selector: '.detail-table-wrap',
        ancestorSelector: '.detail-card',
        ancestorText: '曲线摘要',
        min: 1,
      },
      { name: '曲线标注或曲线段', selector: '.curve-jump-label, .curve-seg', min: 1 },
    ],
    requiredTexts: ['难度曲线', '计算曲线', '曲线摘要'],
  }
}

function parseExpect(raw, index) {
  const cut = raw.lastIndexOf(':')
  const selector = cut >= 0 ? raw.slice(0, cut).trim() : ''
  const minText = cut >= 0 ? raw.slice(cut + 1).trim() : ''
  if (!selector || !/^\d+$/.test(minText)) {
    throw new Error(`覆盖契约 --expect 第 ${index + 1} 条格式错误：${JSON.stringify(raw)}；应为 "CSS选择器:最小数"，例如 --expect ".n-button:1"`)
  }
  const min = Number(minText)
  if (min < 1) throw new Error(`覆盖契约下限必须 >=1：--expect "${selector}:${min}" 不允许空集合假绿`)
  return { name: `自定义选择器#${index + 1}`, selector, min }
}

/** 在任何浏览器启动之前解析并闭合契约；通用流程缺任一项都 fail-closed。 */
export function resolveCoverageContract(argv) {
  if (argv.includes('--self-test')) return null
  const steps = argValues(argv, '--step')
  const custom = argValues(argv, '--expect').map(parseExpect)
  const texts = argValues(argv, '--expect-text').map(s => s.trim()).filter(Boolean)
  const isDefaultCurve = steps.length === 0
    && resolveTabPath(argValue(argv, '--tab')) === resolveTabPath('队伍对比')
    && argValue(argv, '--radio') === '难度曲线'
    && argv.includes('--main-c')
    && argValue(argv, '--click') === '计算曲线'
  if (isDefaultCurve) {
    const base = defaultDifficultyContract()
    return {
      ...base,
      expectations: [...base.expectations, ...custom],
      requiredTexts: [...base.requiredTexts, ...texts],
    }
  }
  if (custom.length === 0 || texts.length === 0) {
    throw new Error('缺覆盖契约：正式 UI 流程必须同时声明非零可见选择器与必须文本；通用 --step 也一样。迁移示例：--expect ".n-button:1" --expect ".detail-table-wrap:1" --expect-text "曲线摘要"（最小数必须 >=1，缺契约会 FAIL）')
  }
  return { name: steps.length > 0 ? 'generic-steps' : 'fixed-flags', expectations: custom, requiredTexts: texts }
}

export function usage() {
  return `用法：
  node scripts/ui-check.mjs --tab 对比与规划/队伍对比 --radio 难度曲线 --main-c --click 计算曲线 --wait-for .curve-seg
  node scripts/ui-check.mjs --step "tab:队伍配置" --step "wait:时间截断" --expect ".n-button:1" --expect ".detail-table-wrap:1" --expect-text "时间截断"
  node scripts/ui-check.mjs --self-test --out /tmp/zzz-ui-self-test

覆盖契约（缺契约会 FAIL，且在启动 Chromium 前报错）：
  --expect <CSS选择器:最小数>   可重复；按真实可见元素计数，最小数必须 >=1。
                               选择器空集、实测为 0 或低于声明下限均退出 1。
  --expect-text <必须文本>      可重复；终态 body.innerText 缺任意一条即退出 1。
  默认「对比与规划/队伍对比→难度曲线→计算曲线」自动带控件/曲线摘要表/标注或曲线段/关键文本契约；旧 --tab 队伍对比 走同一兼容映射。
  通用 --step 必须同时给 --expect 与 --expect-text；例如 --expect ".n-button:1" --expect-text "时间截断"。
  --self-test                  真实 DOM 注入 4px 溢出/标注重叠/原始浮点，并复用 halo-contrast 错误底墨判据。
  --help                       只打印本说明，不启动浏览器。
`
}

/** 页内采集：保留原有体检字段，新增覆盖契约的声明数/可见实测数。 */
export function collectUiReport(contract) {
  const visible = el => !inPageHidden(el)
  const coverageSamples = (contract?.expectations ?? []).map(expectation => {
    let matched = [...document.querySelectorAll(expectation.selector)]
    if (expectation.ancestorSelector) {
      matched = matched.filter(el => {
        const ancestor = el.closest(expectation.ancestorSelector)
        return !!ancestor && (ancestor.textContent || '').includes(expectation.ancestorText || '')
      })
    }
    return {
      name: expectation.name,
      selector: expectation.selector,
      declaredMin: expectation.min,
      matched: matched.length,
      actual: matched.filter(visible).length,
    }
  })
  const labels = [...document.querySelectorAll('.curve-jump-label')].map(e => {
    const r = e.getBoundingClientRect()
    return { t: e.textContent, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }
  })
  const overlaps = []
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
    const a = labels[i], b = labels[j]
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) overlaps.push([a.t, b.t])
  }
  return {
    coverageSamples,
    polylines: document.querySelectorAll('polyline').length,
    curveSegments: document.querySelectorAll('.curve-seg').length,
    dots: document.querySelectorAll('circle.scatter-dot').length,
    jumpLabels: labels.map(l => l.t),
    labelOverlaps: overlaps,
    cards: [...document.querySelectorAll('.n-card')].map(c => ({
      title: (c.querySelector('.n-card-header')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30),
      w: Math.round(c.getBoundingClientRect().width), h: Math.round(c.getBoundingClientRect().height),
    })),
    tableOverflow: [...document.querySelectorAll('.detail-table-wrap')].map(w => ({
      card: (w.closest('.n-card')?.querySelector('.n-card-header')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 24),
      overflowX: w.scrollWidth - w.clientWidth,
      widestCell: Math.max(0, ...[...w.querySelectorAll('th,td')].map(c => c.getBoundingClientRect().width)),
    })),
    tableOverflowX: [...document.querySelectorAll('.detail-table-wrap')].map(w => w.scrollWidth - w.clientWidth),
    summaryHeader: (() => {
      const s = [...document.querySelectorAll('.detail-card')].find(c => (c.textContent || '').includes('曲线摘要'))
      return s ? [...s.querySelectorAll('thead th')].map(e => e.textContent.trim()) : null
    })(),
    goldSelectText: (() => {
      const f = [...document.querySelectorAll('.ctl-field')].find(x => x.querySelector('.ctl-label')?.textContent?.trim() === '曲线金档')
      return f ? (f.querySelector('.n-base-selection')?.textContent || '').replace(/\s+/g, ' ').trim() : null
    })(),
    firstSummaryGoldCell: (() => {
      const s = [...document.querySelectorAll('.detail-card')].find(c => (c.textContent || '').includes('曲线摘要'))
      const tr = s?.querySelector('tbody tr')
      return tr ? (tr.querySelectorAll('td')[1]?.innerHTML || '').replace(/\s+/g, ' ').trim().slice(0, 80) : null
    })(),
    summaryFirstRow: (() => {
      const s = [...document.querySelectorAll('.detail-card')].find(c => (c.textContent || '').includes('曲线摘要'))
      const tr = s?.querySelector('tbody tr')
      return tr ? [...tr.querySelectorAll('td')].map(e => e.textContent.replace(/\s+/g, ' ').trim()).slice(0, 3) : null
    })(),
    curveNote: (document.querySelector('.curve-note')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140) || null,
    costNote: [...document.querySelectorAll('.compare-note')].map(e => e.textContent.replace(/\s+/g, ' ').trim()).find(t => t.includes('代价')) ?? null,
    errs: window.__errs || [],
  }
}

/** 覆盖判定同时供 CLI 与单元测试使用；所有下限都必须 >=1。 */
export function assessCoverage(contract, samples, bodyText) {
  const failures = []
  if (!contract || !Array.isArray(contract.expectations) || contract.expectations.length === 0
    || !Array.isArray(contract.requiredTexts) || contract.requiredTexts.length === 0) {
    return {
      name: contract?.name ?? 'missing',
      expectations: samples ?? [],
      texts: [],
      failures: ['缺覆盖契约：至少一条 --expect ".n-button:1" 与一条 --expect-text "关键文本"'],
    }
  }
  const samplesByName = new Map((samples ?? []).map(s => [s.name, s]))
  const expectations = contract.expectations.map((expectation, index) => {
    const sample = samplesByName.get(expectation.name) ?? {
      name: expectation.name,
      selector: expectation.selector,
      matched: 0,
      actual: 0,
      declaredMin: expectation.min,
    }
    const declaredMin = Number(expectation.min)
    const actual = Number(sample.actual ?? 0)
    if (!Number.isInteger(declaredMin) || declaredMin < 1) {
      failures.push(`覆盖契约[${expectation.name || index}]下限必须 >=1，实际声明 ${String(expectation.min)}`)
    }
    if (actual < 1 || actual < declaredMin) {
      const empty = Number(sample.matched ?? 0) === 0 ? '选择器空集；' : ''
      failures.push(`覆盖契约[${expectation.name}] ${empty}声明>=${declaredMin}，可见实测=${actual}：${expectation.selector}`)
    }
    return { ...sample, declaredMin, actual }
  })
  const texts = contract.requiredTexts.map(text => {
    const actual = bodyText.includes(text) ? 1 : 0
    if (actual < 1) failures.push(`覆盖契约缺少必须文本：${JSON.stringify(text)}（实测=0）`)
    return { text, declaredMin: 1, actual }
  })
  return { name: contract.name, expectations, texts, failures }
}

/**
 * 正式生产判定：覆盖闭合 + 标注重叠 + 表格横向溢出 + rawNumberLeaks。
 * 自测只改 DOM，再调用本函数，不另写“应该红”的平行谓词。
 */
export function assessUiReport(report, bodyText, contract) {
  const coverage = assessCoverage(contract, report?.coverageSamples, bodyText)
  const failures = [...coverage.failures]
  if (report?.labelOverlaps?.length > 0) failures.push(`图上标注重叠 ${report.labelOverlaps.length} 对`)
  const overflowValues = report?.tableOverflowX ?? []
  if (overflowValues.some(v => v > 0)) failures.push(`表格横向溢出 ${Math.max(...overflowValues)}px`)
  const leaks = rawNumberLeaks(bodyText)
  if (leaks.length > 0) failures.push(`页面显示未格式化的数值 ${leaks.length} 处（浮点噪声 / NaN / Infinity：展示处漏了 fmt）`, ...leaks)
  return { coverage, leaks, failures, exitCode: exitCodeFor(failures) }
}

/** 正式 CLI 与 --self-test 共用的唯一 DOM 体检入口。 */
export async function inspectUi(evaluate, contract) {
  const dom = await evaluate(inPageCall(collectUiReport, contract))
  const bodyText = String(await evaluate('document.body.innerText') ?? '')
  const assessed = assessUiReport(dom, bodyText, contract)
  return {
    ...assessed,
    bodyText,
    report: { ...dom, coverage: assessed.coverage, rawNumberLeaks: assessed.leaks },
  }
}
