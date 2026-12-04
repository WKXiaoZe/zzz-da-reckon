import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createBatchOwner } from '@/composables/batchTask'
import type { PlannerRunResult } from '@/composables/pullPlannerEngine'
import type { BossPreset } from '@/types/bossPreset'
import {
  createPullPlannerWorkerClient,
  type PullPlannerWorkerLike,
} from '@/workers/pullPlannerClient'
import type {
  PullPlannerWorkerMessage,
  PullPlannerWorkerPayload,
  PullPlannerWorkerRequest,
} from '@/workers/pullPlannerProtocol'

class FakeWorker implements PullPlannerWorkerLike {
  static instances: FakeWorker[] = []
  onmessage: ((event: MessageEvent<PullPlannerWorkerMessage>) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onmessageerror: ((event: unknown) => void) | null = null
  sent: PullPlannerWorkerRequest[] = []
  terminateCalls = 0

  constructor() { FakeWorker.instances.push(this) }
  postMessage(message: PullPlannerWorkerRequest): void { this.sent.push(message) }
  terminate(): void { this.terminateCalls++ }
  emit(message: PullPlannerWorkerMessage): void {
    this.onmessage?.({ data: message } as MessageEvent<PullPlannerWorkerMessage>)
  }
}

function payload(): PullPlannerWorkerPayload {
  return {
    configState: { team: [{ agentId: '1021' }] },
    fusionRules: [],
    betaEnabled: false,
    allBosses: [],
    options: {
      boss: { id: 'boss', name: 'Boss', phases: [] } as unknown as BossPreset,
      allAgentIds: ['1021'],
      preset: 'established',
      startDate: '2026-07-08',
      maxPeriods: 1,
    },
  }
}

function result(score: number): PlannerRunResult {
  return {
    plan: { steps: [], totalScore: score, holdings: {}, finalBank: 0, totalSpent: 0, stats: { beamStates: 0, oracleCalls: 0 } },
    basePlan: { steps: [], totalScore: score, holdings: {}, finalBank: 0, totalSpent: 0, stats: { beamStates: 0, oracleCalls: 0 } },
    values: [],
    stats: {
      evaluations: 0, cacheHits: 0, rankingHits: 0, rankingMisses: 0, teamScoreCacheHits: 0,
      cacheSize: 0, candidateRankingEntries: 0, leadRankingEntries: 0, teamScoreEntries: 0,
      candidateRankingEvictions: 0, leadRankingEvictions: 0, teamScoreEvictions: 0,
      durationMs: 1,
    },
  }
}

function setup() {
  FakeWorker.instances = []
  const client = createPullPlannerWorkerClient(() => new FakeWorker())
  return { client, worker: () => FakeWorker.instances.at(-1)! }
}

describe('pullPlanner Worker 协议与生命周期', () => {
  it('每个独立 Worker 入口都显式注册角色机制，不依赖传递导入的副作用', () => {
    const groups = [
      { root: 'src/workers', dir: new URL('.', import.meta.url), pattern: /\.worker\.ts$/, requiresMechanicsImport: true },
      { root: 'src/composables', dir: new URL('../composables/', import.meta.url), pattern: /Worker\.ts$/, requiresMechanicsImport: false },
    ]
    const entries = groups.flatMap(({ root, dir, pattern, requiresMechanicsImport }) => {
      const names = readdirSync(dir).filter(name => pattern.test(name))
      expect(names.length, `${root} 至少命中一个 Worker 入口，否则注册断言会零循环假绿`).toBeGreaterThan(0)
      return names.map(name => ({ path: `${root}/${name}`, url: new URL(name, dir), requiresMechanicsImport }))
    })
    expect(
      entries.map(entry => entry.path),
      '已知反例锁：composables 下两个既有 Worker 必须实际进入遍历',
    ).toEqual(expect.arrayContaining([
      'src/composables/difficultyCurveWorker.ts',
      'src/composables/interactionSurfaceWorker.ts',
    ]))
    for (const { path, url, requiresMechanicsImport } of entries) {
      const source = readFileSync(url, 'utf8')
      // 功能判据：所有入口都必须 await ensure，防止空注册表导致静默少算。
      // 形态约定锁：仅 src/workers 保留裸 import；它不保证注册，因为 @/mechanics 当前无模块级副作用。
      if (requiresMechanicsImport) {
        expect(source, `${path} 形态约定：src/workers 入口统一保留机制入口 import（注册实际由 ensure 完成）`).toContain("import '@/mechanics'")
      }
      expect(
        source,
        `${path} 缺少 await ensureAllAgentMechanics()（应从 '@/mechanics/ensure' 导入）；Worker 不继承主线程注册表`,
      ).toMatch(/await\s+ensureAllAgentMechanics\s*\(\s*\)/)
    }
  })

  it('发送纯数据请求；进度单调并保留阶段文案；result 完整返回', async () => {
    const { client, worker } = setup()
    const progress: Array<{ pct: number; text: string }> = []
    const pending = client.run(payload(), { onProgress: p => progress.push(p) })
    const w = worker()
    expect(w.sent[0].type).toBe('run')
    expect(w.sent[0].runId).toBe(1)
    expect(structuredClone(w.sent[0].request)).toEqual(w.sent[0].request)

    w.emit({ type: 'progress', runId: 1, progress: { pct: 0.55, text: '规划期' } })
    w.emit({ type: 'progress', runId: 1, progress: { pct: 0.2, text: '迟到的旧阶段' } })
    w.emit({ type: 'progress', runId: 1, progress: { pct: 0.75, text: 'DC-LNS 精修' } })
    expect(progress).toEqual([
      { pct: 0.55, text: '规划期' },
      { pct: 0.55, text: '迟到的旧阶段' },
      { pct: 0.75, text: 'DC-LNS 精修' },
    ])
    const expected = result(123)
    w.emit({ type: 'result', runId: 1, result: expected })
    await expect(pending).resolves.toBe(expected)
    expect((await pending).plan.totalScore).toBe(123)
    expect(w.terminateCalls).toBe(1)
  })

  it('小任务取消：立即 terminate、Promise 以 AbortError 结束，迟到结果不发布', async () => {
    const { client, worker } = setup()
    const controller = new AbortController()
    const pending = client.run(payload(), { signal: controller.signal })
    const w = worker()
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(w.terminateCalls).toBe(1)
    expect(() => w.emit({ type: 'result', runId: 1, result: result(999) })).not.toThrow()
  })

  it('连续两次运行：旧 Worker 被停、旧 runId 被忽略，只兑现最后一次', async () => {
    const { client, worker } = setup()
    const first = client.run(payload())
    const old = worker()
    const second = client.run(payload())
    const current = worker()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    expect(old.terminateCalls).toBe(1)
    expect(current.sent[0].runId).toBe(2)

    current.emit({ type: 'progress', runId: 1, progress: { pct: 1, text: '旧运行' } })
    current.emit({ type: 'result', runId: 1, result: result(111) })
    current.emit({ type: 'result', runId: 2, result: result(222) })
    expect((await second).plan.totalScore).toBe(222)
  })

  it('组件卸载：BatchOwner.dispose 经 AbortSignal 终止 Worker', async () => {
    const { client, worker } = setup()
    const owner = createBatchOwner()
    const run = owner.start()
    const pending = client.run(payload(), { signal: run.signal })
    owner.dispose()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(worker().terminateCalls).toBe(1)
  })

  it('Worker 显式 error 与原生 error 都 reject，不在主线程同步重算', async () => {
    const first = setup()
    const protocolFailure = first.client.run(payload())
    first.worker().emit({ type: 'error', runId: 1, error: 'worker boom' })
    await expect(protocolFailure).rejects.toThrow('worker boom')
    expect(first.worker().terminateCalls).toBe(1)

    const second = setup()
    const nativeFailure = second.client.run(payload())
    second.worker().onerror?.({ message: 'native boom' })
    await expect(nativeFailure).rejects.toThrow('native boom')
    expect(second.worker().terminateCalls).toBe(1)
  })

  it('Worker 不可用时明确失败；dispose 后不再启动', async () => {
    const unavailable = createPullPlannerWorkerClient(() => null)
    await expect(unavailable.run(payload())).rejects.toThrow('无法创建')

    const { client } = setup()
    client.dispose()
    await expect(client.run(payload())).rejects.toMatchObject({ name: 'AbortError' })
    expect(FakeWorker.instances).toHaveLength(0)
  })
})
