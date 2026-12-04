/**
 * P0-1 负向注入 Harness。DOM 三类只改临时 data: URL，再调用正式 inspectUi；
 * 错误底墨只改 /tmp 临时根，再调用现有 runAllChecks 的 halo-contrast 生产判据。
 * 总退出 0 的含义：每一项都完成 注入前绿 → 单独注入红(exit 1) → 撤销绿。
 */
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspectUi, selfTestContract } from './ui-check-coverage.mjs'
import { runAllChecks } from './check-tokens/checks.mjs'
import { parseGlobalTokens } from './check-tokens/text.mjs'
import { contrastRatio, resolveTokenColor } from './check-tokens/color.mjs'

const FIXTURE_HTML = [
  '<!doctype html><html><head><meta charset="utf-8"><style>',
  'body{margin:0;font-family:sans-serif}.detail-table-wrap{width:200px;overflow:hidden}',
  'table{table-layout:fixed;border-collapse:collapse}td{width:200px;padding:0;border:0}',
  '.curve-jump-label{font-size:16px}',
  '</style></head><body id="fixture">',
  '<main class="calc-content"><button class="n-button">计算曲线</button>',
  '<div>难度曲线 · 曲线摘要</div>',
  '<div class="detail-card"><div class="n-card-header">曲线摘要</div>',
  '<div class="detail-table-wrap"><table id="summary-table" style="width:200px"><thead><tr><th>队伍</th></tr></thead>',
  '<tbody><tr><td>样例队</td></tr></tbody></table></div></div>',
  '<svg width="400" height="160" viewBox="0 0 400 160">',
  '<polyline class="curve-seg" points="0,120 100,80 200,100" fill="none" stroke="black"/>',
  '<text id="label-a" class="curve-jump-label" x="20" y="30">甲</text>',
  '<text id="label-b" class="curve-jump-label" x="220" y="30">乙</text>',
  '</svg><div id="raw-slot"></div></main></body></html>',
].join(String.fromCharCode(10))

function snapshot(health) {
  return {
    exitCode: health.exitCode,
    failures: health.failures,
    coverage: health.coverage,
    overflowX: health.report.tableOverflowX,
    overlaps: health.report.labelOverlaps.length,
    rawLeaks: health.leaks.length,
  }
}

/** 临时根只含真实 global.css 与一条光晕规则，runAllChecks 本身不复制。 */
function runWrongInkCase(repoRoot) {
  const root = mkdtempSync(join(tmpdir(), 'zzz-ui-wrong-ink-'))
  const styles = join(root, 'src', 'styles')
  const cssPath = join(styles, 'global.css')
  const original = readFileSync(join(repoRoot, 'src', 'styles', 'global.css'), 'utf8')
  const good = '--chart-halo: rgba(255, 255, 255, 0.9);'
  const bad = '--chart-halo: rgba(10, 10, 14, 0.85);'
  if (!original.includes(good)) {
    rmSync(root, { recursive: true, force: true })
    throw new Error('错误底墨负控找不到亮色 --chart-halo 基线，拒绝伪造注入')
  }
  try {
    mkdirSync(styles, { recursive: true })
    // runAllChecks 的判据 9 固定读两张 3D 图；复制真实文件，不能用空文件伪造生产输入。
    const charts = join(root, 'src', 'components', 'charts')
    mkdirSync(charts, { recursive: true })
    for (const name of ['ResponseSurface3D.vue', 'TeamDamage3DChart.vue']) {
      copyFileSync(join(repoRoot, 'src', 'components', 'charts', name), join(charts, name))
    }
    writeFileSync(join(root, 'src', 'Probe.vue'), '<template><div /></template><style>.probe{paint-order:stroke;fill:var(--wa-820);stroke:var(--chart-halo);}</style>')
    const probe = () => {
      const result = runAllChecks(root).results.find(r => r.name.includes('halo-contrast'))
      if (!result) throw new Error('生产 runAllChecks 未返回 halo-contrast')
      const tokens = parseGlobalTokens(readFileSync(cssPath, 'utf8')).light
      const fill = resolveTokenColor(tokens, '--wa-820', null)
      const pageBg = resolveTokenColor(tokens, '--app-bg', null)
      const halo = resolveTokenColor(tokens, '--chart-halo', pageBg)
      const ratio = contrastRatio(fill, halo)
      // 注入值以生产 failure 的合成结果为准（透明光晕已压到真实页面底）。
      const detailRatio = result.detail.map(line => line.match(/= ([0-9.]+):1/)?.[1]).find(Boolean)
      return { ok: result.ok, exitCode: result.ok ? 0 : 1, ratio: detailRatio ? Number(detailRatio) : ratio, detail: result.detail }
    }
    writeFileSync(cssPath, original)
    const before = probe()
    const injectedCss = original.replace(good, bad)
    if (injectedCss === original) throw new Error('错误底墨注入未改变临时 CSS')
    writeFileSync(cssPath, injectedCss)
    const injected = probe()
    writeFileSync(cssPath, original)
    const restored = probe()
    return { before, injected, restored }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

export async function runNegativeSelfTest({ send, evaluate, repoRoot }) {
  const contract = selfTestContract()
  const harnessFailures = []
  const ink = runWrongInkCase(repoRoot)
  const load = async () => {
    const url = 'data:text/html;charset=utf-8,' + encodeURIComponent(FIXTURE_HTML)
    await send('Page.navigate', { url })
    for (let i = 0; i < 100; i++) {
      try {
        if (await evaluate('document.readyState === "complete" && !!document.querySelector("#fixture")')) return
      } catch { /* navigation 换上下文时重试 */ }
      await new Promise(resolve => setTimeout(resolve, 30))
    }
    throw new Error('负控 DOM 夹具未就绪')
  }
  const health = () => inspectUi(evaluate, contract)
  const requirePass = (value, label) => {
    if (value.exitCode !== 0) harnessFailures.push(label + ' 应为 PASS，实际 FAIL：' + value.failures.join(' | '))
  }

  await load()
  const baseline = await health()
  requirePass(baseline, 'DOM baseline')
  if (!ink.before.ok) harnessFailures.push('wrong-ink 注入前应为 PASS：' + ink.before.detail.join(' | '))

  const cases = []
  async function domCase(id, mutation, criterion, measure, expectedMeasure) {
    await load()
    const before = await health()
    requirePass(before, id + ' 注入前')
    await evaluate(mutation)
    const injected = await health()
    const measured = measure(injected)
    // rawNumberLeaks 的第二条 failure 是该泄漏的生产明细，只允许与 leaks 逐字一致的那一条。
    const unexpected = injected.failures.filter(f => !f.includes(criterion)
      && !(id === 'raw-float' && injected.leaks.length === 1 && f === injected.leaks[0]))
    if (injected.exitCode !== 1 || !injected.failures.some(f => f.includes(criterion))
      || unexpected.length > 0 || measured !== expectedMeasure) {
      harnessFailures.push(id + ' 单独注入未由 ' + criterion + ' 唯一抓住：exit=' + injected.exitCode
        + ' measured=' + measured + ' unexpected=' + unexpected.join(' | ')
        + ' failures=' + injected.failures.join(' | '))
    }
    await load()
    const restored = await health()
    requirePass(restored, id + ' 撤销后')
    const item = { id, criterion, before: snapshot(before), injected: { ...snapshot(injected), measured }, restored: snapshot(restored) }
    cases.push(item)
    return item
  }

  const overflow = await domCase(
    'overflow-4px',
    'document.querySelector("#summary-table").style.width = "204px"',
    '表格横向溢出',
    h => Math.max(...h.report.tableOverflowX),
    4,
  )
  const overlap = await domCase(
    'label-overlap',
    'document.querySelector("#label-b").setAttribute("x", "20")',
    '图上标注重叠',
    h => h.report.labelOverlaps.length,
    1,
  )
  const raw = await domCase(
    'raw-float',
    'document.querySelector("#raw-slot").textContent = "轴轮数 2.7757914099116654 轮"',
    '页面显示未格式化的数值',
    h => h.leaks.length,
    1,
  )

  const expectedInkFailure = ink.injected.detail.length === 1
    && ink.injected.detail[0].includes('[light]')
    && ink.injected.detail[0].includes('src/Probe.vue')
    && ink.injected.detail[0].includes('字形 fill var(--wa-820)')
    && ink.injected.detail[0].includes('光晕 stroke var(--chart-halo)')
    && ink.injected.detail[0].includes('= 1.35:1 < 3')
  if (ink.injected.ok || ink.injected.exitCode !== 1 || !expectedInkFailure) {
    harnessFailures.push('wrong-ink 未由 halo-contrast 唯一抓住：' + ink.injected.detail.join(' | '))
  }
  if (ink.before.detail.length !== 0) harnessFailures.push('wrong-ink 注入前有非预期 failures：' + ink.before.detail.join(' | '))
  if (!ink.restored.ok || ink.restored.detail.length !== 0) {
    harnessFailures.push('wrong-ink 撤销后同一判据与总 failures 应恢复绿：' + ink.restored.detail.join(' | '))
  }

  await load()
  const restored = await health()
  requirePass(restored, '最终 restored')

  const coverageCounts = baseline.coverage.expectations.map(e => e.name + '=' + e.actual + '/' + e.declaredMin).join(',')
  console.log('baseline=' + (baseline.exitCode === 0 && ink.before.ok ? 'PASS' : 'FAIL')
    + ' exit=' + baseline.exitCode + ' ' + coverageCounts
    + ' text=' + baseline.coverage.texts.filter(t => t.actual === 1).length + '/' + baseline.coverage.texts.length
    + ' wrong-ink=' + (ink.before.ok ? 'PASS' : 'FAIL') + ' ratio=' + ink.before.ratio.toFixed(2) + ':1')
  for (const item of [overflow, overlap, raw]) {
    console.log(item.id + '=' + (item.injected.exitCode === 1 ? 'FAIL' : 'PASS')
      + ' before=' + (item.before.exitCode === 0 ? 'PASS' : 'FAIL')
      + ' injectedExit=' + item.injected.exitCode
      + ' measured=' + item.injected.measured + (item.id === 'overflow-4px' ? 'px' : item.id === 'label-overlap' ? '对' : '处')
      + ' restored=' + (item.restored.exitCode === 0 ? 'PASS' : 'FAIL')
      + ' restoredExit=' + item.restored.exitCode + ' criterion=' + item.criterion
      + ' failure=' + JSON.stringify(item.injected.failures.join(' | ')))
  }
  console.log('wrong-ink=' + (ink.injected.ok ? 'PASS' : 'FAIL')
    + ' before=' + (ink.before.ok ? 'PASS' : 'FAIL')
    + ' injectedExit=' + ink.injected.exitCode
    + ' measured=' + ink.injected.ratio.toFixed(2) + ':1'
    + ' restored=' + (ink.restored.ok ? 'PASS' : 'FAIL')
    + ' restoredExit=' + ink.restored.exitCode
    + ' restoredRatio=' + ink.restored.ratio.toFixed(2) + ':1 criterion=halo-contrast'
    + ' failure=' + JSON.stringify(ink.injected.detail.join(' | ')))
  console.log('restored=' + (restored.exitCode === 0 && ink.restored.ok ? 'PASS' : 'FAIL')
    + ' exit=' + restored.exitCode + ' overflow=' + Math.max(...restored.report.tableOverflowX) + 'px'
    + ' overlaps=' + restored.report.labelOverlaps.length + '对 raw=' + restored.leaks.length + '处'
    + ' wrong-ink=' + (ink.restored.ok ? 'PASS' : 'FAIL'))

  return {
    failures: harnessFailures,
    report: {
      selfTest: {
        contract: baseline.coverage,
        baseline: snapshot(baseline),
        cases: [...cases, {
          id: 'wrong-ink', criterion: 'halo-contrast', before: ink.before,
          injected: { ...ink.injected, measured: ink.injected.ratio }, restored: ink.restored,
        }],
        restored: snapshot(restored),
      },
    },
  }
}
