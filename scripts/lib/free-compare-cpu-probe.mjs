/**
 * FreeCompare renderer CPU 探针的纯函数核心。
 * 采样值只来自 /proc/<pid>/stat；缺基线、PID 消失或读取失败均为“未测”，绝不补 0。
 */

export const PERFORMANCE_METRIC_NAMES = Object.freeze([
  'TaskDuration',
  'ScriptDuration',
  'LayoutDuration',
  'RecalcStyleDuration',
])

export const DEFAULT_STARTUP_JITTER_POINTS = 2

/** 解析 Linux proc stat，comm 中的空格与右括号不会破坏后续字段。 */
export function parseProcStat(text) {
  const source = String(text).trim()
  const open = source.indexOf('(')
  const close = source.lastIndexOf(')')
  if (open < 0 || close <= open) throw new Error('proc stat 缺少 comm 括号')
  const pid = Number(source.slice(0, open).trim())
  const rest = source.slice(close + 1).trim().split(/\s+/)
  if (!Number.isInteger(pid) || rest.length < 20) throw new Error('proc stat 字段不足')
  const value = {
    pid,
    comm: source.slice(open + 1, close),
    state: rest[0],
    ppid: Number(rest[1]),
    utime: Number(rest[11]),
    stime: Number(rest[12]),
    startTimeTicks: Number(rest[19]),
  }
  if (![value.ppid, value.utime, value.stime, value.startTimeTicks].every(Number.isFinite)) {
    throw new Error('proc stat 含非数值字段')
  }
  return value
}

/** 单核百分比：100 = 一个逻辑核占满；无效或倒退的 jiffies/dt 返回 null。 */
export function cpuPercent(previous, current, dtMs, clockTicks) {
  if (!previous || !current || !(dtMs > 0) || !(clockTicks > 0)) return null
  const delta = (current.utime + current.stime) - (previous.utime + previous.stime)
  if (!Number.isFinite(delta) || delta < 0) return null
  return delta / clockTicks / (dtMs / 1000) * 100
}

export function median(values) {
  const sorted = values.filter(Number.isFinite).slice().sort((a, b) => a - b)
  if (sorted.length === 0) return null
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** 从 CDP consoleAPICalled 参数提取本批 DEBUG 单行；普通日志返回 null。 */
export function freeCompareDebugText(args) {
  const text = (args ?? []).map(arg => {
    if (typeof arg?.value === 'string') return arg.value
    if (typeof arg?.unserializableValue === 'string') return arg.unserializableValue
    return arg?.description ?? ''
  }).join(' ')
  return text.includes('[DEBUG-FREECOMPARE]') ? text : null
}

/** Target.getTargets 中 Worker 家族；page/renderer 与其它 target 不混入。 */
export function workerTargets(targetInfos) {
  return (targetInfos ?? []).filter(item => ['worker', 'shared_worker', 'service_worker'].includes(item?.type))
}

/** 只保留 root 的真实后代 Chromium renderer；其它进程树里的 renderer 不混入。 */
export function descendantRendererPids(rootPid, processes) {
  const children = new Map()
  for (const proc of processes) {
    if (!children.has(proc.ppid)) children.set(proc.ppid, [])
    children.get(proc.ppid).push(proc)
  }
  const renderers = []
  const queue = [...(children.get(Number(rootPid)) ?? [])]
  const visited = new Set()
  while (queue.length > 0) {
    const proc = queue.shift()
    if (!proc || visited.has(proc.pid)) continue
    visited.add(proc.pid)
    queue.push(...(children.get(proc.pid) ?? []))
    // 本机 Chromium 实测 cmdline 为空格分隔；其它 Linux 常见 NUL 分隔，两种都按完整 argv 项匹配。
    if (proc.state !== 'Z' && String(proc.cmdline ?? '').split(/[\0\s]+/).includes('--type=renderer')) {
      renderers.push(proc.pid)
    }
  }
  return renderers.sort((a, b) => a - b)
}

/** 构造一个 PID 在一个采样拍上的完整原始记录。 */
export function buildRendererSample(input) {
  const previousRaw = input.previousRaw ?? null
  const currentRaw = input.currentRaw ?? null
  const dtMs = previousRaw && currentRaw ? currentRaw.epochMs - previousRaw.epochMs : null
  const measured = previousRaw && currentRaw && !input.error
  const value = measured ? cpuPercent(previousRaw, currentRaw, dtMs, input.clockTicks) : null
  let reason = null
  if (input.error) reason = String(input.error)
  else if (!currentRaw) reason = 'PID 不存在或权限失败：当前拍未测'
  else if (!previousRaw) reason = '新 renderer 首拍仅建立基线，未形成 jiffies 增量'
  else if (value === null) reason = 'jiffies 或实际 dt 无效，未测'
  return {
    sampleIndex: input.sampleIndex,
    epoch_ms: input.epochMs,
    offset_ms: input.clickEpochMs ? input.epochMs - input.clickEpochMs : null,
    dt_ms: dtMs,
    pid: input.pid ?? null,
    previousCpuPct: input.previousCpuPct ?? null,
    cpuPct: value,
    status: value === null ? '未测' : '已测',
    reason: value === null ? (reason ?? '未测') : null,
    startupJitter: Boolean(input.startupJitter),
    includeInJudgement: value !== null && !input.startupJitter,
    previousRaw,
    currentRaw,
  }
}

/**
 * 稳定段判据：前两拍默认只标记启动抖动，不删原始点。
 * 任一 renderer 满足高 CPU 判据即性能；低 CPU 只有在未返回且每个 renderer 都满足时才指向并发。
 */
export function summarizeCpuSamples(samples, hasResult, startupJitterPoints = DEFAULT_STARTUP_JITTER_POINTS) {
  const stable = samples.filter(sample => sample.includeInJudgement && sample.status === '已测' && Number.isFinite(sample.cpuPct))
  const byPid = new Map()
  for (const sample of stable) {
    if (!byPid.has(sample.pid)) byPid.set(sample.pid, [])
    byPid.get(sample.pid).push(sample.cpuPct)
  }
  const rendererSummaries = [...byPid.entries()].map(([pid, values]) => ({
    pid,
    stableCount: values.length,
    medianCpuPct: median(values),
    minCpuPct: Math.min(...values),
    maxCpuPct: Math.max(...values),
  })).sort((a, b) => a.pid - b.pid)
  const high = rendererSummaries.some(item => item.stableCount >= 5 && item.medianCpuPct >= 80)
  const low = !hasResult && rendererSummaries.length > 0 && rendererSummaries.every(
    item => item.stableCount >= 5 && item.medianCpuPct <= 5,
  )
  return {
    verdict: high ? '性能' : low ? '并发' : '未定论',
    stableSampleCount: stable.length,
    excludedStartupCount: samples.filter(sample => sample.sampleIndex <= startupJitterPoints).length,
    unmeasuredCount: samples.filter(sample => sample.status === '未测').length,
    rendererSummaries,
  }
}

/** CDP Performance.getMetrics 数组 → 四项原始秒值；缺项为 null。 */
export function performanceMetricValues(metrics) {
  const byName = new Map((metrics ?? []).map(item => [item.name, item.value]))
  return Object.fromEntries(PERFORMANCE_METRIC_NAMES.map(name => [
    name,
    Number.isFinite(byName.get(name)) ? byName.get(name) : null,
  ]))
}

/** 四项累计秒值的增量；任一端缺失都为 null，不填 0。 */
export function diffPerformanceMetrics(previous, current) {
  return Object.fromEntries(PERFORMANCE_METRIC_NAMES.map(name => {
    const before = previous?.[name]
    const after = current?.[name]
    return [name, Number.isFinite(before) && Number.isFinite(after) ? after - before : null]
  }))
}
