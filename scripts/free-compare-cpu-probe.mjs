#!/usr/bin/env node
/**
 * 驱动现有 ui-check，在“对比”点击完成后每拍读取 ui-check 后代 renderer 的 proc jiffies。
 * 探针 exit=0 仅表示诊断证据完整；页面是否 PASS 永远看独立记录的 UI exit。
 */
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_STARTUP_JITTER_POINTS,
  buildRendererSample,
  descendantRendererPids,
  diffPerformanceMetrics,
  freeCompareDebugText,
  parseProcStat,
  performanceMetricValues,
  summarizeCpuSamples,
  workerTargets,
} from './lib/free-compare-cpu-probe.mjs'

const argv = process.argv.slice(2)
const arg = (name, fallback) => {
  const index = argv.indexOf('--' + name)
  return index >= 0 ? argv[index + 1] : fallback
}
if (argv.includes('--help')) {
  console.log(`FreeCompare renderer CPU 连续采样探针

用法：node scripts/free-compare-cpu-probe.mjs [参数]
  --interval-ms <ms>   采样间隔，默认 1000（每拍保存 epoch/dt/pid/原始 utime+stime/CPU%）
  --timeout-ms <ms>    UI 等结果超时，默认 75000，只允许 60000–90000
  --url <URL>          已构建页面，默认 http://127.0.0.1:18136/?page=freeCompare
  --port <端口>        本论独立 CDP 端口，默认 19336
  --out <目录>         本论独立 ui-check out/chrome-profile，默认 /tmp/free-compare-cpu-ui
  --json <路径>        原始采样 JSON，默认 .claude/reports/free-compare-cpu-samples-2026-12-05.json
  --min-samples <数>   未返回时最少连续拍数，默认 10
  --startup-jitter-points <数>  点击后开头标记且不计判据的拍数，默认 2
  --observe-ms <ms>    可选短观察窗 15000–30000；到点清理本轮 UI，UI wait 仍保持 60–90 秒
  --trace-console     attach page/Worker Runtime，只采集 DEBUG-FREECOMPARE 单行时序

探针 exit=0：点击、UI 退出与所需连续采样证据完整（不代表 UI PASS）。
探针 exit=1：证据不完整；UI exit 单独写入 JSON，未测绝不用 0 代替。`)
  process.exit(0)
}

const repoRoot = fileURLToPath(new URL('../', import.meta.url))
const intervalMs = Number(arg('interval-ms', '1000'))
const timeoutMs = Number(arg('timeout-ms', '75000'))
const minSamples = Number(arg('min-samples', '10'))
const startupJitterPoints = Number(arg('startup-jitter-points', String(DEFAULT_STARTUP_JITTER_POINTS)))
const observeMs = Number(arg('observe-ms', '0'))
if (!(intervalMs >= 1000)) throw new Error('--interval-ms 必须 >=1000')
if (!(timeoutMs >= 60000 && timeoutMs <= 90000)) throw new Error('--timeout-ms 必须在 60000–90000')
if (!(minSamples >= 1)) throw new Error('--min-samples 必须 >=1')
if (observeMs !== 0 && !(observeMs >= 15000 && observeMs <= 30000)) throw new Error('--observe-ms 必须为 0 或 15000–30000')
const config = {
  url: String(arg('url', 'http://127.0.0.1:18136/?page=freeCompare')),
  port: Number(arg('port', '19336')),
  out: resolve(String(arg('out', '/tmp/free-compare-cpu-ui'))),
  json: resolve(String(arg('json', join(repoRoot, '.claude/reports/free-compare-cpu-samples-2026-12-05.json')))),
  intervalMs,
  timeoutMs,
  minSamples,
  startupJitterPoints,
  observeMs,
  traceConsole: argv.includes('--trace-console'),
}
const clockTicks = Number(execFileSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }).trim())
if (!(clockTicks > 0)) throw new Error('CLK_TCK 未测')
const waitExpression = 'document.querySelectorAll(".fc-line").length === 2 && document.querySelectorAll(".trend-point").length === 8 && document.querySelectorAll(".fc-step-label").length > 0'
const uiArgs = [
  join(repoRoot, 'scripts/ui-check.mjs'),
  '--url', config.url,
  '--port', String(config.port),
  '--out', config.out,
  '--expect', '.fc-line:2',
  '--expect', '.trend-point:8',
  '--expect', '.fc-step-label:1',
  '--expect-text', '角色配置对比',
  '--wait-timeout', String(config.timeoutMs),
  '--step', 'wait:.free-compare-page .n-base-selection',
  '--step', 'open:自定义',
  '--step', 'option:角色配置对比',
  '--step', 'click:对比',
  '--step', 'wait:' + waitExpression,
]

const state = {
  schemaVersion: 1,
  startedAt: new Date().toISOString(),
  status: 'running',
  config,
  command: [process.execPath, ...uiArgs],
  process: {
    uiPid: null,
    clockTicks,
    baselines: [],
    treeHistory: [],
  },
  click: { epochMs: null, sourceLine: null, firstSampleOffsetMs: null },
  result: { kind: '未测', epochMs: null, clickToResultMs: null, clickToUiExitMs: null, sourceLine: null },
  samples: [],
  cdp: { status: '未测', reason: '点击后尚未连接', baseline: null, samples: [], totalDeltaSeconds: null },
  browserMonitor: { status: '未测', reason: '尚未连接 /json/version', autoAttach: null, snapshots: [], events: [], errors: [] },
  trace: { enabled: config.traceConsole, consoleEvents: [], workerSessions: [], workerIdentities: [], workerScripts: [], errors: [] },
  observation: { plannedMs: config.observeMs || null, stopRequested: false, reason: null },
  ui: { exitCode: null, signal: null, jsErrors: [], failures: [], artifactReport: null, screenshot: null, log: [] },
  cleanup: [],
  evidenceErrors: [],
  summary: null,
  attribution: { verdict: '未定论', reason: '采样尚未完成' },
}
const writeState = () => {
  state.summary = summarizeCpuSamples(state.samples, state.result.kind === 'DOM命中', config.startupJitterPoints)
  const cdpComplete = state.cdp.totalDeltaSeconds && Object.values(state.cdp.totalDeltaSeconds).every(Number.isFinite)
  if (state.summary.verdict === '性能' && !cdpComplete) {
    state.attribution = { verdict: '未定论', reason: 'CPU 达性能阈值，但 CDP Task/Script/Layout/Style 分布未测完整' }
  } else {
    state.attribution = {
      verdict: state.summary.verdict,
      reason: state.summary.verdict === '性能'
        ? '稳定段 renderer 中位数 ≥80% 且 ≥5 点；CDP 四项分布已保存'
        : state.summary.verdict === '并发'
          ? '未返回且各 renderer 稳定段中位数 ≤5% 且 ≥5 点；需结合消息链'
          : '稳定段不足、阈值居中或已有结果，不作强行归因',
    }
  }
  mkdirSync(dirname(config.json), { recursive: true })
  writeFileSync(config.json, JSON.stringify(state, null, 2) + '\n')
}

const readProcessTable = () => {
  const rows = []
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue
    try {
      const stat = parseProcStat(readFileSync(join('/proc', entry, 'stat'), 'utf8'))
      const cmdline = readFileSync(join('/proc', entry, 'cmdline'), 'utf8')
      rows.push({ ...stat, cmdline })
    } catch { /* 进程消失或非本进程树；目标 PID 的读取错误在采样点单独记录 */ }
  }
  return rows
}
const descendantProcesses = (rootPid, processes) => {
  const children = new Map()
  for (const proc of processes) {
    if (!children.has(proc.ppid)) children.set(proc.ppid, [])
    children.get(proc.ppid).push(proc)
  }
  const out = []
  const queue = [...(children.get(rootPid) ?? [])]
  const seen = new Set()
  while (queue.length) {
    const proc = queue.shift()
    if (!proc || seen.has(proc.pid)) continue
    seen.add(proc.pid)
    out.push(proc)
    queue.push(...(children.get(proc.pid) ?? []))
  }
  return out
}
const rawAt = (pid, epochMs) => {
  const stat = parseProcStat(readFileSync(join('/proc', String(pid), 'stat'), 'utf8'))
  return { epochMs, utime: stat.utime, stime: stat.stime, startTimeTicks: stat.startTimeTicks }
}
const sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms))

let cdpSocket = null
let cdpSeq = 0
const cdpPending = new Map()
let cdpBaselineMetrics = null
let cdpPreviousMetrics = null
const cdpSend = (method, params = {}, timeout = 1500) => new Promise((resolveSend, rejectSend) => {
  if (!cdpSocket || cdpSocket.readyState !== WebSocket.OPEN) return rejectSend(new Error('CDP 尚未连接'))
  const id = ++cdpSeq
  const timer = setTimeout(() => {
    cdpPending.delete(id)
    rejectSend(new Error(method + ' 超时'))
  }, timeout)
  cdpPending.set(id, { resolveSend, rejectSend, timer, method })
  cdpSocket.send(JSON.stringify({ id, method, params }))
})
const connectCdp = async () => {
  const response = await fetch('http://127.0.0.1:' + config.port + '/json/list', { signal: AbortSignal.timeout(2000) })
  if (!response.ok) throw new Error('CDP /json/list HTTP ' + response.status)
  const targets = await response.json()
  const page = targets.find(item => item.type === 'page' && String(item.url).includes('page=freeCompare'))
    ?? targets.find(item => item.type === 'page' && item.url !== 'about:blank')
  if (!page?.webSocketDebuggerUrl) throw new Error('找不到 FreeCompare 页面 CDP target')
  cdpSocket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolveOpen, rejectOpen) => {
    const timer = setTimeout(() => rejectOpen(new Error('CDP WebSocket 连接超时')), 2000)
    cdpSocket.onopen = () => { clearTimeout(timer); resolveOpen() }
    cdpSocket.onerror = () => { clearTimeout(timer); rejectOpen(new Error('CDP WebSocket 连接失败')) }
  })
  cdpSocket.onmessage = event => {
    const message = JSON.parse(event.data)
    const pending = cdpPending.get(message.id)
    if (!pending) return
    cdpPending.delete(message.id)
    clearTimeout(pending.timer)
    if (message.error) pending.rejectSend(new Error(pending.method + ': ' + JSON.stringify(message.error)))
    else pending.resolveSend(message.result)
  }
  cdpSocket.onclose = () => {
    for (const pending of cdpPending.values()) {
      clearTimeout(pending.timer)
      pending.rejectSend(new Error('CDP 已关闭'))
    }
    cdpPending.clear()
  }
  await cdpSend('Performance.enable')
  const metrics = await cdpSend('Performance.getMetrics')
  cdpBaselineMetrics = performanceMetricValues(metrics.metrics)
  cdpPreviousMetrics = cdpBaselineMetrics
  state.cdp.baseline = { epochMs: Date.now(), valuesSeconds: cdpBaselineMetrics }
  state.cdp.status = '已测'
  state.cdp.reason = null
}
const pageState = async () => {
  const expression = `(() => {
    const buttons = [...document.querySelectorAll('button')]
    const byText = text => buttons.find(button => button.textContent?.trim().includes(text)) ?? null
    const compare = byText('对比')
    const cancel = byText('取消')
    return {
      progressText: document.querySelector('.progress-text')?.textContent?.trim() ?? null,
      progressRowExists: document.querySelector('.progress-row') !== null,
      progressRowCount: document.querySelectorAll('.progress-row').length,
      cancelButtonExists: cancel !== null,
      cancelButtonDisabled: cancel ? cancel.disabled : null,
      compareButtonLoading: compare ? compare.classList.contains('n-button--loading') || compare.querySelector('.n-base-loading, .n-button__loading') !== null : null,
      compareButtonDisabled: compare ? compare.disabled : null,
      compareButtonClass: compare?.className ?? null,
      lineCount: document.querySelectorAll('.fc-line').length,
      pointCount: document.querySelectorAll('.trend-point').length,
      stepLabelCount: document.querySelectorAll('.fc-step-label').length,
      pageErrors: Array.isArray(window.__errs) ? window.__errs.slice() : null,
    }
  })()`
  const result = await cdpSend('Runtime.evaluate', { expression, returnByValue: true })
  return result.result?.value ?? null
}
const sampleCdp = async sampleIndex => {
  const row = { sampleIndex, epochMs: Date.now(), status: '未测', reason: null, valuesSeconds: null, deltaFromPreviousSeconds: null, deltaFromClickSeconds: null, page: null }
  try {
    if (!cdpSocket || cdpSocket.readyState !== WebSocket.OPEN) throw new Error(state.cdp.reason ?? 'CDP 未连接')
    const [metrics, page] = await Promise.all([cdpSend('Performance.getMetrics'), pageState()])
    const values = performanceMetricValues(metrics.metrics)
    row.status = '已测'
    row.valuesSeconds = values
    row.deltaFromPreviousSeconds = diffPerformanceMetrics(cdpPreviousMetrics, values)
    row.deltaFromClickSeconds = diffPerformanceMetrics(cdpBaselineMetrics, values)
    row.page = page
    cdpPreviousMetrics = values
    state.cdp.totalDeltaSeconds = row.deltaFromClickSeconds
  } catch (error) {
    row.reason = String(error?.message ?? error)
  }
  state.cdp.samples.push(row)
}


let browserSocket = null
let browserSeq = 0
let browserMonitorPromise = null
let stopBrowserMonitor = false
const browserPending = new Map()
const browserSend = (method, params = {}, timeout = 1500, sessionId = null) => new Promise((resolveSend, rejectSend) => {
  if (!browserSocket || browserSocket.readyState !== WebSocket.OPEN) return rejectSend(new Error('浏览器 CDP 尚未连接'))
  const id = ++browserSeq
  const timer = setTimeout(() => {
    browserPending.delete(id)
    rejectSend(new Error(method + ' 超时'))
  }, timeout)
  browserPending.set(id, { resolveSend, rejectSend, timer, method })
  browserSocket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
})
const sessionTargets = new Map()
const workerSessionIds = new Set()
const workerConsoleTargets = new Set()
const attachWorkerConsole = async target => {
  if (!config.traceConsole || !target?.targetId || workerConsoleTargets.has(target.targetId)) return
  workerConsoleTargets.add(target.targetId)
  try {
    const attached = await browserSend('Target.attachToTarget', { targetId: target.targetId, flatten: true })
    sessionTargets.set(attached.sessionId, target.targetId)
    workerSessionIds.add(attached.sessionId)
    await browserSend('Runtime.enable', {}, 1500, attached.sessionId)
    await browserSend('Debugger.enable', {}, 1500, attached.sessionId)
    const evaluated = await browserSend('Runtime.evaluate', { expression: 'self.location.href', returnByValue: true }, 1500, attached.sessionId)
    const href = typeof evaluated.result?.value === 'string' ? evaluated.result.value : null
    state.trace.workerSessions.push({ epochMs: Date.now(), targetId: target.targetId, url: target.url ?? null, sessionId: attached.sessionId, status: '已测', reason: null })
    state.trace.workerIdentities.push({ epochMs: Date.now(), targetId: target.targetId, sessionId: attached.sessionId, href, status: href ? '已测' : '未测', reason: href ? null : 'Runtime.evaluate 未返回字符串 href' })
    writeState()
  } catch (error) {
    state.trace.errors.push({ epochMs: Date.now(), targetId: target.targetId, error: String(error?.message ?? error) })
  }
}
const recordBrowserSnapshot = targetInfos => {
  const epochMs = Date.now()
  const row = {
    epochMs,
    phase: state.click.epochMs === null ? 'before-click' : 'after-click',
    clickOffsetMs: state.click.epochMs === null ? null : epochMs - state.click.epochMs,
    allTargetCount: targetInfos.length,
    workers: workerTargets(targetInfos),
  }
  state.browserMonitor.snapshots.push(row)
  if (row.workers.length > 0 || row.phase === 'before-click') {
    console.log('[worker-targets] ' + row.phase + ' ' + JSON.stringify(row.workers.map(item => ({ targetId: item.targetId, type: item.type, url: item.url, attached: item.attached }))))
  }
  writeState()
}
const connectBrowserMonitor = async () => {
  const response = await fetch('http://127.0.0.1:' + config.port + '/json/version', { signal: AbortSignal.timeout(1500) })
  if (!response.ok) throw new Error('/json/version HTTP ' + response.status)
  const version = await response.json()
  if (!version.webSocketDebuggerUrl) throw new Error('/json/version 无浏览器 WS')
  browserSocket = new WebSocket(version.webSocketDebuggerUrl)
  await new Promise((resolveOpen, rejectOpen) => {
    const timer = setTimeout(() => rejectOpen(new Error('浏览器 WS 连接超时')), 1500)
    browserSocket.onopen = () => { clearTimeout(timer); resolveOpen() }
    browserSocket.onerror = () => { clearTimeout(timer); rejectOpen(new Error('浏览器 WS 连接失败')) }
  })
  browserSocket.onmessage = event => {
    const message = JSON.parse(event.data)
    const pending = browserPending.get(message.id)
    if (pending) {
      browserPending.delete(message.id)
      clearTimeout(pending.timer)
      if (message.error) pending.rejectSend(new Error(pending.method + ': ' + JSON.stringify(message.error)))
      else pending.resolveSend(message.result)
    }
    if (message.method === 'Debugger.scriptParsed' && workerSessionIds.has(message.sessionId) && message.params?.url) {
      state.trace.workerScripts.push({ epochMs: Date.now(), targetId: sessionTargets.get(message.sessionId) ?? null, sessionId: message.sessionId, scriptId: message.params.scriptId ?? null, url: message.params.url })
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = freeCompareDebugText(message.params?.args)
      if (text) {
        state.trace.consoleEvents.push({
          sequence: state.trace.consoleEvents.length + 1,
          epochMs: Date.now(),
          clickOffsetMs: state.click.epochMs === null ? null : Date.now() - state.click.epochMs,
          cdpTimestamp: message.params?.timestamp ?? null,
          sessionId: message.sessionId ?? null,
          targetId: sessionTargets.get(message.sessionId) ?? null,
          text,
        })
        console.log('[debug-console] ' + text)
        writeState()
      }
    }
    if (message.method === 'Target.targetCreated' && message.params?.targetInfo?.type === 'worker') {
      void attachWorkerConsole(message.params.targetInfo)
    }
    if (message.method === 'Target.attachedToTarget') {
      const sessionId = message.params?.sessionId
      const targetInfo = message.params?.targetInfo
      if (sessionId && targetInfo?.targetId) sessionTargets.set(sessionId, targetInfo.targetId)
      if (config.traceConsole && sessionId) void browserSend('Runtime.enable', {}, 1500, sessionId).catch(error => {
        state.trace.errors.push({ epochMs: Date.now(), sessionId, error: String(error?.message ?? error) })
      })
    }
    if (message.method === 'Target.targetCreated' || message.method === 'Target.targetInfoChanged' || message.method === 'Target.targetDestroyed' || message.method === 'Target.attachedToTarget' || message.method === 'Target.detachedFromTarget') {
      state.browserMonitor.events.push({
        epochMs: Date.now(),
        clickOffsetMs: state.click.epochMs === null ? null : Date.now() - state.click.epochMs,
        method: message.method,
        targetInfo: message.params?.targetInfo ?? null,
        targetId: message.params?.targetId ?? null,
        sessionId: message.params?.sessionId ?? null,
        waitingForDebugger: message.params?.waitingForDebugger ?? null,
      })
    }
  }
  browserSocket.onclose = () => {
    for (const pending of browserPending.values()) {
      clearTimeout(pending.timer)
      pending.rejectSend(new Error('浏览器 WS 已关闭'))
    }
    browserPending.clear()
  }
  await browserSend('Target.setDiscoverTargets', { discover: true })
  await browserSend('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true })
  state.browserMonitor.autoAttach = { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }
  state.browserMonitor.status = '已测'
  state.browserMonitor.reason = null
  const initial = await browserSend('Target.getTargets')
  recordBrowserSnapshot(initial.targetInfos)
  for (const target of workerTargets(initial.targetInfos)) await attachWorkerConsole(target)
  while (!stopBrowserMonitor) {
    await sleep(1000)
    if (stopBrowserMonitor) break
    const current = await browserSend('Target.getTargets')
    recordBrowserSnapshot(current.targetInfos)
    for (const target of workerTargets(current.targetInfos)) await attachWorkerConsole(target)
  }
}
const startBrowserMonitor = () => {
  browserMonitorPromise = (async () => {
    let lastError = null
    for (let attempt = 0; attempt < 150 && !stopBrowserMonitor; attempt += 1) {
      try {
        await connectBrowserMonitor()
        return
      } catch (error) {
        lastError = String(error?.message ?? error)
        try { browserSocket?.close() } catch { /* 未连接 */ }
        browserSocket = null
        // 浏览器退出不能把此前已取得的 target 快照反写成“未测”。
        if (state.browserMonitor.status === '已测') {
          state.browserMonitor.reason = '已取得 ' + state.browserMonitor.snapshots.length + ' 个快照；随后浏览器连接关闭'
          if (!stopBrowserMonitor) state.browserMonitor.errors.push({ epochMs: Date.now(), attempt, error: lastError })
          return
        }
        if (attempt === 0 || attempt % 20 === 19) state.browserMonitor.errors.push({ epochMs: Date.now(), attempt, error: lastError })
        await sleep(200)
      }
    }
    state.browserMonitor.status = '未测'
    state.browserMonitor.reason = lastError ?? '浏览器监测在连接前停止'
  })().catch(error => {
    if (state.browserMonitor.status !== '已测') state.browserMonitor.status = '未测'
    state.browserMonitor.reason = String(error?.stack ?? error)
  })
}

const previousByPid = new Map()
const lastCpuByPid = new Map()
let samplingStarted = false
let stopSampling = false
let samplingPromise = null
let tick = 0
const initializeSampling = async () => {
  const epochMs = Date.now()
  try {
    const processes = readProcessTable()
    const rendererPids = descendantRendererPids(state.process.uiPid, processes)
    for (const pid of rendererPids) {
      try {
        const raw = rawAt(pid, epochMs)
        previousByPid.set(pid, raw)
        state.process.baselines.push({ pid, epochMs, status: '已测', raw, reason: null })
      } catch (error) {
        state.process.baselines.push({ pid, epochMs, status: '未测', raw: null, reason: String(error?.message ?? error) })
      }
    }
    if (rendererPids.length === 0) state.process.baselines.push({ pid: null, epochMs, status: '未测', raw: null, reason: '点击时未找到 renderer 后代' })
  } catch (error) {
    state.process.baselines.push({ pid: null, epochMs, status: '未测', raw: null, reason: String(error?.message ?? error) })
  }
  try { await connectCdp() } catch (error) {
    state.cdp.status = '未测'
    state.cdp.reason = String(error?.message ?? error)
  }
}
const sampleOnce = async () => {
  tick += 1
  const epochMs = Date.now()
  if (state.click.firstSampleOffsetMs === null) state.click.firstSampleOffsetMs = epochMs - state.click.epochMs
  let processes = []
  let rendererPids = []
  let discoveryError = null
  try {
    processes = readProcessTable()
    rendererPids = descendantRendererPids(state.process.uiPid, processes)
    const descendants = descendantProcesses(state.process.uiPid, processes)
    state.process.treeHistory.push({
      sampleIndex: tick,
      epochMs,
      rendererPids,
      processes: descendants.map(proc => ({ pid: proc.pid, ppid: proc.ppid, comm: proc.comm, state: proc.state })),
    })
  } catch (error) { discoveryError = String(error?.message ?? error) }
  const pids = [...new Set([...rendererPids, ...previousByPid.keys()])].sort((a, b) => a - b)
  if (pids.length === 0) {
    state.samples.push(buildRendererSample({
      sampleIndex: tick, epochMs, clickEpochMs: state.click.epochMs, pid: null,
      previousRaw: null, currentRaw: null, previousCpuPct: null, clockTicks,
      startupJitter: tick <= config.startupJitterPoints,
      error: discoveryError ?? '未找到 ui-check 后代 --type=renderer，未测',
    }))
  }
  for (const pid of pids) {
    const previousRaw = previousByPid.get(pid) ?? null
    let currentRaw = null
    let error = null
    try {
      if (!rendererPids.includes(pid)) throw new Error('PID ' + pid + ' 已消失或不再是本树 renderer，未测')
      currentRaw = rawAt(pid, epochMs)
    } catch (readError) { error = String(readError?.message ?? readError) }
    const sample = buildRendererSample({
      sampleIndex: tick, epochMs, clickEpochMs: state.click.epochMs, pid,
      previousRaw, currentRaw, previousCpuPct: lastCpuByPid.get(pid) ?? null, clockTicks,
      startupJitter: tick <= config.startupJitterPoints, error,
    })
    state.samples.push(sample)
    if (currentRaw) previousByPid.set(pid, currentRaw)
    else previousByPid.delete(pid)
    if (sample.cpuPct !== null) lastCpuByPid.set(pid, sample.cpuPct)
    else if (!currentRaw) lastCpuByPid.delete(pid)
    console.log('[cpu #' + tick + ' +' + sample.offset_ms + 'ms] pid=' + pid + ' dt=' + sample.dt_ms + ' prev=' + (sample.previousCpuPct ?? '未测') + ' now=' + (sample.cpuPct ?? '未测') + (sample.reason ? ' ' + sample.reason : ''))
  }
  await sampleCdp(tick)
  writeState()
}
const startSampling = () => {
  if (samplingStarted) return
  samplingStarted = true
  samplingPromise = (async () => {
    await initializeSampling()
    let nextAt = Date.now() + config.intervalMs
    while (!stopSampling) {
      const delay = Math.max(0, nextAt - Date.now())
      await sleep(delay)
      if (stopSampling) break
      await sampleOnce()
      nextAt += config.intervalMs
      if (nextAt < Date.now() - config.intervalMs) nextAt = Date.now() + config.intervalMs
    }
  })().catch(error => {
    state.evidenceErrors.push('采样循环异常：' + String(error?.stack ?? error))
  })
}

const cleanupProcessTree = async (signal = 'SIGTERM') => {
  if (!state.process.uiPid) return
  let processes = []
  try { processes = readProcessTable() } catch { return }
  const targets = descendantProcesses(state.process.uiPid, processes).reverse()
  if (state.ui.exitCode === null && state.ui.signal === null) targets.push({ pid: state.process.uiPid })
  for (const proc of targets) {
    try {
      process.kill(proc.pid, signal)
      state.cleanup.push({ epochMs: Date.now(), pid: proc.pid, signal, result: 'sent' })
    } catch (error) {
      state.cleanup.push({ epochMs: Date.now(), pid: proc.pid, signal, result: String(error?.code ?? error?.message ?? error) })
    }
  }
}
const readUiArtifact = () => {
  const failure = join(config.out, 'ui-check-failure.json')
  const pass = join(config.out, 'ui-check-report.json')
  const path = existsSync(failure) ? failure : existsSync(pass) ? pass : null
  state.ui.artifactReport = path
  if (!path) return
  try {
    const artifact = JSON.parse(readFileSync(path, 'utf8'))
    state.ui.jsErrors = Array.isArray(artifact.jsErrors) ? artifact.jsErrors : []
    state.ui.failures = Array.isArray(artifact.failures) ? artifact.failures : []
    state.ui.screenshot = artifact.screenshot ?? null
  } catch (error) { state.evidenceErrors.push('UI artifact 解析失败：' + String(error?.message ?? error)) }
}

const child = spawn(process.execPath, uiArgs, { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'] })
state.process.uiPid = child.pid
startBrowserMonitor()
let clickTimer = null
let startupTimer = null
let forceTimer = null
let observationTimer = null
const handleLine = line => {
  if (!line) return
  state.ui.log.push(line)
  console.log('[ui] ' + line)
  if (state.click.epochMs === null && line.includes('点按钮「对比」') && line.includes('→')) {
    state.click.epochMs = Date.now()
    state.click.sourceLine = line
    clearTimeout(startupTimer)
    startSampling()
    if (config.observeMs > 0) {
      observationTimer = setTimeout(() => {
        state.observation.stopRequested = true
        state.observation.reason = '计划内 ' + config.observeMs + 'ms 短观察窗结束，清理本轮 UI'
        void cleanupProcessTree('SIGTERM')
        forceTimer = setTimeout(() => void cleanupProcessTree('SIGKILL'), 2000)
      }, config.observeMs)
    }
    clickTimer = setTimeout(() => {
      state.evidenceErrors.push('UI 点击后硬超时，向明确后代 PID 发 SIGTERM')
      void cleanupProcessTree('SIGTERM')
      forceTimer = setTimeout(() => void cleanupProcessTree('SIGKILL'), 2000)
    }, Math.min(90000, config.timeoutMs + 12000))
  } else if (state.click.epochMs !== null && state.result.epochMs === null && line.includes('[step] 等「') && /^\[\s*\d+ms\]/.test(line)) {
    state.result.kind = 'DOM命中'
    state.result.epochMs = Date.now()
    state.result.clickToResultMs = state.result.epochMs - state.click.epochMs
    state.result.sourceLine = line
  }
}
let stdoutBuffer = ''
child.stdout.on('data', chunk => {
  stdoutBuffer += String(chunk)
  const lines = stdoutBuffer.split('\n')
  stdoutBuffer = lines.pop() ?? ''
  for (const line of lines) handleLine(line.trim())
})
child.stderr.on('data', chunk => {
  for (const line of String(chunk).split('\n')) if (line.trim()) handleLine('[stderr] ' + line.trim())
})
child.on('error', error => state.evidenceErrors.push('ui-check spawn 异常：' + String(error?.message ?? error)))
startupTimer = setTimeout(() => {
  state.evidenceErrors.push('UI 90 秒内未完成“对比”点击，向明确后代 PID 发 SIGTERM')
  void cleanupProcessTree('SIGTERM')
  forceTimer = setTimeout(() => void cleanupProcessTree('SIGKILL'), 2000)
}, 90000)

const exited = new Promise(resolveExit => child.once('exit', (code, signal) => {
  state.ui.exitCode = code
  state.ui.signal = signal
  resolveExit()
}))
try {
  await exited
  if (stdoutBuffer.trim()) handleLine(stdoutBuffer.trim())
  stopSampling = true
  if (samplingPromise) await samplingPromise
  stopBrowserMonitor = true
  if (browserMonitorPromise) await Promise.race([browserMonitorPromise, sleep(2500)])
  if (state.click.epochMs !== null) {
    state.result.clickToUiExitMs = Date.now() - state.click.epochMs
    if (state.result.kind === '未测') state.result.kind = state.observation.stopRequested ? '观察窗结束，UI由探针清理' : '退出前未命中/超时'
  }
  readUiArtifact()
} finally {
  stopSampling = true
  clearTimeout(clickTimer)
  clearTimeout(startupTimer)
  clearTimeout(forceTimer)
  clearTimeout(observationTimer)
  stopBrowserMonitor = true
  try { browserSocket?.close() } catch { /* 已关闭 */ }
  try { cdpSocket?.close() } catch { /* 已关闭 */ }
  await cleanupProcessTree('SIGTERM')
  await sleep(300)
  await cleanupProcessTree('SIGKILL')
  const enough = state.result.kind === 'DOM命中' || tick >= config.minSamples
  const complete = state.click.epochMs !== null && (state.ui.exitCode !== null || state.ui.signal !== null) && enough
  state.status = complete ? 'done' : 'blocked'
  if (!complete) state.evidenceErrors.push('证据不完整：需有点击、UI exit，且未命中结果时至少 ' + config.minSamples + ' 个连续采样拍')
  if (state.summary?.verdict === '并发') {
    state.messageChainReview = {
      runtimeProgress: state.cdp.samples.map(item => ({ sampleIndex: item.sampleIndex, page: item.page })).filter(item => item.page),
      staticReadOnly: [
        'freeCompareClient.ts: runId 必须等于当前 run；error/progress/result 分别处理，error/onerror/onmessageerror 都 reject 并 cleanup/terminate。',
        'freeCompare.worker.ts: await ensureAllAgentMechanics 后才挂 onmessage；result 前发 progress=1；catch 对当前 runId 发 error。',
        'runner.ts: 加载目录/队友 Buff/配装推荐后发“场景就绪，开始对比…”，再 await computeFreeCompare。',
      ],
      note: '本批未改业务、未注入消息日志；DOM 进度与 jsErrors 为实测，runId 内部消息时序未直接观测。',
    }
  }
  state.finishedAt = new Date().toISOString()
  writeState()
}
console.log('探针 exit=' + (state.status === 'done' ? 0 : 1) + '；UI exit=' + String(state.ui.exitCode) + ' signal=' + String(state.ui.signal))
console.log('采样拍=' + tick + '；逐 PID 记录=' + state.samples.length + '；首点偏移=' + String(state.click.firstSampleOffsetMs) + 'ms；归因=' + state.attribution.verdict)
console.log('原始样本：' + config.json)
process.exitCode = state.status === 'done' ? 0 : 1
