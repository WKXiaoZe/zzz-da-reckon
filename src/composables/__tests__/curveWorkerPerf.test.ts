/**
 * 难度曲线 Worker 性能闭环（2026-12-08）。
 * 原 UI 失败输入：席德主C快选的两支队 + 训练木桩 + collectScenes/noAxis。
 * 外层必须用 timeout 看住：同步引擎死循环时 Vitest 自身 timeout 无法打断。
 * 显式 opt-in：默认环只登记 skip；CURVE_PERF=1 才执行约 24s 的精确计数。
 * CURVE_PERF_SNAPSHOT 只写 v8.serialize(outcome.rows)；CURVE_PERF_BASELINE 逐位 deepEqual + SHA 对拍。
 */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { serialize, deserialize } from 'node:v8'
import { deepStrictEqual } from 'node:assert/strict'
import { setupHarness } from '@/test/harness'
import { teamPresets } from '@/data/teamPresets'
import { TRAINING_DUMMY_BOSS } from '@/data/trainingDummy'
import { computeDifficultyCurves } from '@/composables/difficultyCurve'
import { getCalcOutputMemoStats } from '@/composables/resourceCalc/calcOutputMemo'
import { createAnalysisScenario, cloneConfigState } from '@/composables/analysisScenario'
import { currentRowFusionRules } from '@/logicEditor/fusion'
import {
  runDifficultyCurves,
  type CurveRunRequest,
  type CurveWorkerLike,
  type CurveWorkerMessage,
  type CurveWorkerRequest,
} from '@/composables/difficultyCurveRunner'

const perfCalls = vi.hoisted(() => ({
  runCalcRound: 0,
  runCalcRoundMs: 0,
  applyTimeWeightAllocation: 0,
  applyTimeWeightAllocationMs: 0,
  roundFactories: 0,
  pendingFillSeed: null as unknown,
  interactionOverrides: null as unknown,
  roundKeys: new Map<string, { calls: number; sha256: string; mismatch: boolean }>(),
}))

vi.mock('@/composables/resourceCalc/convergence', async importOriginal => {
  const actual = await importOriginal<typeof import('@/composables/resourceCalc/convergence')>()
  return {
    ...actual,
    setPendingFillSeed: (seed: Parameters<typeof actual.setPendingFillSeed>[0]) => {
      perfCalls.pendingFillSeed = seed
      actual.setPendingFillSeed(seed)
    },
    setInteractionOverrides: (overrides: Parameters<typeof actual.setInteractionOverrides>[0]) => {
      perfCalls.interactionOverrides = overrides
      actual.setInteractionOverrides(overrides)
    },
    createRunCalcRound: (deps: Parameters<typeof actual.createRunCalcRound>[0]) => {
      const run = actual.createRunCalcRound(deps)
      const factoryId = ++perfCalls.roundFactories
      return (...args: Parameters<typeof run>) => {
        const keyStats = process.env.CURVE_PERF_ROUND_KEYS === '1'
        const key = keyStats ? createHash('sha256').update(serialize({
          factoryId,
          state: cloneModelData(deps.configStore),
          panels: cloneConfigState(deps.panels.value),
          resourceConfig: cloneConfigState(deps.resourceConfig.value),
          autoActive: deps.autoActive.value,
          pendingFillSeed: cloneConfigState(perfCalls.pendingFillSeed),
          interactionOverrides: cloneConfigState(perfCalls.interactionOverrides),
          args: cloneConfigState(args),
        })).digest('hex') : ''
        const started = performance.now()
        try {
          const output = run(...args)
          if (keyStats) {
            const sha256 = createHash('sha256').update(serialize(cloneConfigState(output))).digest('hex')
            const prior = perfCalls.roundKeys.get(key)
            if (prior) {
              prior.calls++
              if (prior.sha256 !== sha256) prior.mismatch = true
            } else perfCalls.roundKeys.set(key, { calls: 1, sha256, mismatch: false })
          }
          return output
        } finally {
          perfCalls.runCalcRound++
          perfCalls.runCalcRoundMs += performance.now() - started
        }
      }
    },
  }
})

vi.mock('@/composables/timeWeightAllocation', async importOriginal => {
  const actual = await importOriginal<typeof import('@/composables/timeWeightAllocation')>()
  return {
    ...actual,
    applyTimeWeightAllocation: (...args: Parameters<typeof actual.applyTimeWeightAllocation>) => {
      const started = performance.now()
      try { return actual.applyTimeWeightAllocation(...args) } finally {
        perfCalls.applyTimeWeightAllocation++
        perfCalls.applyTimeWeightAllocationMs += performance.now() - started
      }
    },
  }
})

function roundKeySummary() {
  if (process.env.CURVE_PERF_ROUND_KEYS !== '1') return null
  const rows = [...perfCalls.roundKeys.values()]
  return {
    calls: rows.reduce((sum, row) => sum + row.calls, 0),
    unique: rows.length,
    duplicateCalls: rows.reduce((sum, row) => sum + row.calls - 1, 0),
    mismatchedKeys: rows.filter(row => row.mismatch).length,
    topMultiplicities: rows.map(row => row.calls).sort((a, b) => b - a).slice(0, 12),
  }
}

const DEFAULT_TEAMS = ['auto-1461-1031-1521']

function record(events: unknown[], event: unknown): void {
  events.push(event)
}

/** ConfigModel 本体的完整数据面：函数身份由 factoryId 固定，数据/getter 值逐项进键。 */
function cloneModelData(model: object): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(model)) {
    const value = (model as Record<string, unknown>)[key]
    if (typeof value !== 'function') out[key] = cloneConfigState(value)
  }
  return out
}

function makeWorker(catalog: Awaited<ReturnType<typeof setupHarness>>['catalog'], events: unknown[]): CurveWorkerLike {
  let request: CurveRunRequest | null = null
  const w: CurveWorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(raw: unknown) {
      const msg = raw as CurveWorkerRequest
      const send = (out: CurveWorkerMessage) => queueMicrotask(() => w.onmessage?.({ data: out }))
      if (msg.type === 'init') {
        request = msg.request
        send({ type: 'ready' })
        return
      }
      const req = request as CurveRunRequest | null
      if (!req) throw new Error('preset before init')
      const preset = req.presets[msg.index]!
      const started = performance.now()
      record(events, { type: 'start', presetId: preset.id, atMs: started })
      send({ type: 'progress', index: msg.index, total: req.presets.length, name: preset.name })
      const scenario = createAnalysisScenario(undefined, catalog)
      try {
        const rows = computeDifficultyCurves(scenario, {
          presets: [preset],
          boss: req.boss,
          phase: req.phase,
          difficultyWeights: req.difficultyWeights,
          collectScenes: req.collectScenes,
          collectNoAxis: req.collectNoAxis,
        })
        for (const row of rows) send({ type: 'row', presetIndex: msg.index, row })
        record(events, { type: 'computed', presetId: preset.id, elapsedMs: performance.now() - started, rows: rows.length })
      } finally {
        scenario.dispose()
      }
      send({ type: 'presetDone', presetIndex: msg.index })
    },
    terminate() {},
  }
  return w
}

const perfIt = process.env.CURVE_PERF === '1' ? it : it.skip

describe('曲线 Worker 原 UI 输入性能闭环', () => {
  perfIt('完整难度曲线必须返回每条输入队的曲线行', async () => {
    const ids = (process.env.CURVE_PERF_TEAMS || DEFAULT_TEAMS.join(',')).split(',').filter(Boolean)
    const { catalog, config } = await setupHarness(['', '', ''], { recommendedBuild: false })
    await catalog.loadBuildRecommendations()
    const presets = ids.map(id => {
      const preset = teamPresets.find(p => p.id === id)
      if (!preset) throw new Error('unknown preset: ' + id)
      return preset
    })
    ;(globalThis as unknown as { CURVE_WORKER_POOL: number }).CURVE_WORKER_POOL = 2
    const events: unknown[] = []
    const request: CurveRunRequest = {
      configState: cloneConfigState(config.$state) as unknown as Record<string, unknown>,
      fusionRules: currentRowFusionRules(),
      presets,
      boss: TRAINING_DUMMY_BOSS,
      phase: TRAINING_DUMMY_BOSS.phases[0]!,
      difficultyWeights: { timePressure: 1, interaction: {} },
      slotOverridesByPreset: {},
      collectScenes: process.env.CURVE_PERF_SCENES === '1',
      collectNoAxis: process.env.CURVE_PERF_NO_AXIS === '1',
    }
    const started = performance.now()
    const outcome = await runDifficultyCurves(request, {
      createWorker: () => makeWorker(catalog, events),
      onProgress: (index, total, name) => record(events, { type: 'progress', index, total, name, atMs: performance.now() - started }),
    })
    const serializedRows = serialize(outcome.rows)
    const rowsSha256 = createHash('sha256').update(serializedRows).digest('hex')
    if (process.env.CURVE_PERF_SNAPSHOT) writeFileSync(process.env.CURVE_PERF_SNAPSHOT, serializedRows)
    if (process.env.CURVE_PERF_BASELINE) {
      const baseline = readFileSync(process.env.CURVE_PERF_BASELINE)
      deepStrictEqual(outcome.rows, deserialize(baseline) as typeof outcome.rows)
      deepStrictEqual(rowsSha256, createHash('sha256').update(baseline).digest('hex'), '完整 rows 序列化 SHA 必须一致')
    }
    const result = {
      elapsedMs: performance.now() - started,
      rowsSha256,
      ids,
      collectScenes: request.collectScenes,
      collectNoAxis: request.collectNoAxis,
      rows: outcome.rows.map(r => r.presetId),
      usedWorker: outcome.usedWorker,
      perfCalls,
      roundKeys: roundKeySummary(),
      stats: getCalcOutputMemoStats(),
      events,
    }
    console.log('[curve-perf] ' + JSON.stringify(result))
    expect(outcome.usedWorker).toBe(true)
    expect(outcome.rows.map(r => r.presetId)).toEqual(ids)
  }, process.env.CURVE_PERF_ROUND_KEYS === '1' ? 120_000 : 60_000)
})
