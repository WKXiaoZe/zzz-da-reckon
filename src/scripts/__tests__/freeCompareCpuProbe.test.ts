import { beforeAll, describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import {
  buildRendererSample,
  cpuPercent,
  descendantRendererPids,
  diffPerformanceMetrics,
  freeCompareDebugText,
  median,
  parseProcStat,
  performanceMetricValues,
  summarizeCpuSamples,
  workerTargets,
} from '../../../scripts/lib/free-compare-cpu-probe.mjs'
import type { RawProcSample, RendererSample } from '../../../scripts/lib/free-compare-cpu-probe.mjs'

beforeAll(async () => {
  await setupHarness(['', '', ''])
})

const raw = (epochMs: number, utime: number, stime = 0): RawProcSample => ({ epochMs, utime, stime })
const makeCpuSamples = (values: number[]): RendererSample[] => {
  let previous = raw(0, 1000)
  let jiffies = 1000
  let previousCpuPct: number | null = null
  return values.map((value, index) => {
    jiffies += value // dt=1s、CLK_TCK=100 时，1 jiffy = 1% 单核
    const current = raw((index + 1) * 1000, jiffies)
    const sample = buildRendererSample({
      sampleIndex: index + 1,
      epochMs: current.epochMs,
      clickEpochMs: 0,
      pid: 321,
      previousRaw: previous,
      currentRaw: current,
      previousCpuPct,
      clockTicks: 100,
      startupJitter: index < 2,
    })
    previous = current
    previousCpuPct = sample.cpuPct
    return sample
  })
}

describe('freeCompareCpuProbe proc 与进程树', () => {
  it('解析含空格/右括号 comm 的 proc stat，utime/stime 字段不偏移', () => {
    const rest = Array.from({ length: 20 }, () => '0')
    rest[0] = 'S'
    rest[1] = '77'
    rest[11] = '123'
    rest[12] = '45'
    rest[19] = '8888'
    const stat = parseProcStat('42 (chrome) weird) ' + rest.join(' '))
    expect(stat).toMatchObject({ pid: 42, comm: 'chrome) weird', ppid: 77, utime: 123, stime: 45, startTimeTicks: 8888 })
  })

  it('按实际 dt 与 CLK_TCK 计算单核百分比，零增量是有效 0', () => {
    expect(cpuPercent(raw(0, 100, 200), raw(1000, 150, 260), 1000, 100)).toBeCloseTo(110)
    expect(cpuPercent(raw(0, 100), raw(1050, 210), 1050, 100)).toBeCloseTo(104.76190476)
    expect(cpuPercent(raw(0, 100), raw(1000, 100), 1000, 100)).toBe(0)
    expect(cpuPercent(raw(0, 100), raw(1000, 99), 1000, 100)).toBeNull()
  })

  it('只找 ui-check 后代 renderer，排除其它树、非 renderer 与 zombie', () => {
    const row = (pid: number, ppid: number, cmdline: string, state = 'S') => ({
      pid, ppid, cmdline, state, comm: 'chrome', utime: 0, stime: 0, startTimeTicks: 1,
    })
    const processes = [
      row(100, 1, 'node ui-check'),
      row(200, 100, 'chrome'),
      row(300, 200, '/chrome --type=renderer --headless=old'), // 本机 2026-12-05 实测形态
      row(303, 200, '/chrome\0--type=renderer\0--foo'),
      row(301, 200, '/chrome\0--type=gpu-process'),
      row(302, 300, '/chrome\0--type=renderer', 'Z'),
      row(900, 1, '/chrome\0--type=renderer'),
    ]
    expect(descendantRendererPids(100, processes)).toEqual([300, 303])
    expect(descendantRendererPids(1, processes)).toEqual([300, 303, 900])
  })

  it('只提取 DEBUG-FREECOMPARE console 原文，普通日志不混入', () => {
    expect(freeCompareDebugText([{ value: '[DEBUG-FREECOMPARE] {"stage":"client-post","runId":1}' }])).toContain('client-post')
    expect(freeCompareDebugText([{ description: '[DEBUG-FREECOMPARE] worker-entry' }])).toBe('[DEBUG-FREECOMPARE] worker-entry')
    expect(freeCompareDebugText([{ value: 'ordinary log' }])).toBeNull()
  })

  it('Target.getTargets 只筛 Worker 家族并保留 URL/存活元数据', () => {
    const targets = [
      { targetId: 'page-1', type: 'page', url: 'http://127.0.0.1/?page=freeCompare', attached: true },
      { targetId: 'worker-1', type: 'worker', url: 'blob:http://127.0.0.1/uuid', attached: true },
      { targetId: 'service-1', type: 'service_worker', url: 'http://127.0.0.1/sw.js', attached: false },
      { targetId: 'browser-1', type: 'browser', url: '', attached: false },
    ]
    expect(workerTargets(targets).map(item => item.targetId)).toEqual(['worker-1', 'service-1'])
    expect(workerTargets(targets)[0]).toMatchObject({ url: 'blob:http://127.0.0.1/uuid', attached: true })
  })

  it('PID 消失/权限失败是未测并保留上一拍，不写 0', () => {
    const sample = buildRendererSample({
      sampleIndex: 4, epochMs: 4000, clickEpochMs: 0, pid: 321,
      previousRaw: raw(3000, 100), currentRaw: null, previousCpuPct: 12.5,
      clockTicks: 100, error: 'ENOENT: PID 已消失',
    })
    expect(sample).toMatchObject({ status: '未测', cpuPct: null, previousCpuPct: 12.5, currentRaw: null, dt_ms: null })
    expect(sample.reason).toContain('ENOENT')
  })
})

describe('freeCompareCpuProbe 稳定段阈值', () => {
  it('首两拍保留原始值但不计判据，其后 5 点高 CPU 才判性能', () => {
    const samples = makeCpuSamples([99, 98, 90, 91, 92, 93, 94])
    const summary = summarizeCpuSamples(samples, false)
    expect(samples.slice(0, 2).map(item => item.startupJitter)).toEqual([true, true])
    expect(samples.slice(0, 2).map(item => item.includeInJudgement)).toEqual([false, false])
    expect(samples[0]).toMatchObject({ cpuPct: 99, previousRaw: raw(0, 1000) })
    expect(summary).toMatchObject({ verdict: '性能', stableSampleCount: 5 })
    expect(summary.rendererSummaries[0]).toMatchObject({ stableCount: 5, medianCpuPct: 92 })
  })

  it('高 CPU 稳定段不足 5 点时不误判性能', () => {
    expect(summarizeCpuSamples(makeCpuSamples([99, 99, 99, 99, 99, 99]), false).verdict).toBe('未定论')
  })

  it('低 CPU 且无结果判并发；已有结果或中间值不强行归因', () => {
    const low = makeCpuSamples([0, 0, 0, 0, 0, 0, 0])
    expect(low.every(item => item.status === '已测')).toBe(true)
    expect(summarizeCpuSamples(low, false).verdict).toBe('并发')
    expect(summarizeCpuSamples(low, true).verdict).toBe('未定论')
    expect(summarizeCpuSamples(makeCpuSamples([50, 50, 50, 50, 50, 50, 50]), false).verdict).toBe('未定论')
  })

  it('median 使用排序后的中位数', () => {
    expect(median([90, 10, 50])).toBe(50)
    expect(median([90, 10, 50, 70])).toBe(60)
    expect(median([])).toBeNull()
  })
})

describe('freeCompareCpuProbe CDP 分布', () => {
  it('保存四项原始秒值与实际增量，缺项不补 0', () => {
    const previous = performanceMetricValues([
      { name: 'TaskDuration', value: 2 },
      { name: 'ScriptDuration', value: 1 },
      { name: 'LayoutDuration', value: 0.25 },
      { name: 'RecalcStyleDuration', value: 0.125 },
    ])
    const current = { ...previous, TaskDuration: 3.5, ScriptDuration: 2.25, RecalcStyleDuration: null }
    expect(diffPerformanceMetrics(previous, current)).toEqual({
      TaskDuration: 1.5,
      ScriptDuration: 1.25,
      LayoutDuration: 0,
      RecalcStyleDuration: null,
    })
    expect(performanceMetricValues([{ name: 'TaskDuration', value: 1 }]).LayoutDuration).toBeNull()
  })
})
