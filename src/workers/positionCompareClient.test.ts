import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createBatchOwner } from '@/composables/batchTask'
import type { PositionCompareRow } from '@/composables/positionCompare'
import { setupHarness } from '@/test/harness'
import type { BossPreset } from '@/types/bossPreset'
import { useCatalogStore } from '@/stores/catalog'
import { useConfigStore } from '@/stores/config'
import {
  capturePositionCompareWorkerRequest,
  createPositionCompareWorkerClient,
  type PositionCompareWorkerLike,
} from '@/workers/positionCompareClient'
import type {
  PositionCompareWorkerMessage,
  PositionCompareWorkerPayload,
  PositionCompareWorkerRequest,
} from '@/workers/positionCompareProtocol'

class FakeWorker implements PositionCompareWorkerLike {
  static instances: FakeWorker[] = []
  onmessage: ((event: MessageEvent<PositionCompareWorkerMessage>) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onmessageerror: ((event: unknown) => void) | null = null
  sent: PositionCompareWorkerRequest[] = []
  terminateCalls = 0

  constructor() { FakeWorker.instances.push(this) }
  postMessage(message: PositionCompareWorkerRequest): void { this.sent.push(message) }
  terminate(): void { this.terminateCalls++ }
  emit(message: PositionCompareWorkerMessage): void {
    this.onmessage?.({ data: message } as MessageEvent<PositionCompareWorkerMessage>)
  }
}

function payload(): PositionCompareWorkerPayload {
  const boss = { id: 'boss', name: 'Boss', phases: [] } as unknown as BossPreset
  return {
    configState: { team: [{ agentId: '1021' }] },
    betaEnabled: false,
    presets: [],
    boss,
    phase: boss.phases[0],
    position: 1,
  }
}

function row(presetId: string): PositionCompareRow {
  return {
    presetId, presetName: presetId, position: 1, agentId: '1021', agentName: 'Agent',
    goldCount: 0, isMain: false, slot: 1, stunCount: 0, totalDamage: 0,
    selfDamage: 0, giftDamage: 0, buffContribution: 0, otherDamage: 0,
    directDamage: 0, releaseDamage: 0, disorderDamage: 0, anomalyOtherDamage: 0,
    daze: 0, dazeShare: 0, buildUp: 0, buildUpShare: 0,
  }
}

function setup() {
  FakeWorker.instances = []
  const client = createPositionCompareWorkerClient(() => new FakeWorker())
  return { client, worker: () => FakeWorker.instances.at(-1)! }
}

describe('positionCompare Worker 协议与生命周期', () => {
  it('从响应式 UI store 捕获可结构化克隆的完整现场', async () => {
    await setupHarness([{ agentId: '1021' }])
    const request = payload()
    const captured = capturePositionCompareWorkerRequest(
      useConfigStore(), useCatalogStore(), request.presets, request.boss, request.phase, 1,
    )
    expect(captured.configState.team).toEqual(expect.arrayContaining([expect.objectContaining({ agentId: '1021' })]))
    expect(structuredClone(captured)).toEqual(captured)
  })

  it('Worker 调用同一份完整计算函数并显式注册角色机制', () => {
    const source = readFileSync(new URL('./positionCompare.worker.ts', import.meta.url), 'utf8')
    expect(source).toContain("import '@/mechanics'")
    expect(source).toContain("import { computePositionCompare } from '@/composables/positionCompare'")
    expect(source).toContain('await computePositionCompare(scenario, request.presets')
  })

  it('发送纯数据请求；completed 单调并保留 total/stage；result 完整返回', async () => {
    const { client, worker } = setup()
    const progress: Array<{ completed: number; total: number; stage: string }> = []
    const pending = client.run(payload(), { onProgress: p => progress.push(p) })
    const w = worker()
    expect(w.sent[0]).toMatchObject({ type: 'run', runId: 1 })
    expect(structuredClone(w.sent[0].request)).toEqual(w.sent[0].request)

    w.emit({ type: 'progress', runId: 1, progress: { completed: 1, total: 3, stage: '第一队完成' } })
    w.emit({ type: 'progress', runId: 1, progress: { completed: 0, total: 3, stage: '迟到的旧阶段' } })
    w.emit({ type: 'progress', runId: 1, progress: { completed: 2, total: 3, stage: '第二队完成' } })
    expect(progress).toEqual([
      { completed: 1, total: 3, stage: '第一队完成' },
      { completed: 1, total: 3, stage: '迟到的旧阶段' },
      { completed: 2, total: 3, stage: '第二队完成' },
    ])
    const expected = [row('one')]
    w.emit({ type: 'result', runId: 1, result: expected })
    await expect(pending).resolves.toBe(expected)
    expect(w.terminateCalls).toBe(1)
  })

  it('取消立即 terminate 并 reject AbortError，不兑现取消运行的部分结果', async () => {
    const { client, worker } = setup()
    const controller = new AbortController()
    const pending = client.run(payload(), { signal: controller.signal })
    const w = worker()
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(w.terminateCalls).toBe(1)
    expect(() => w.emit({ type: 'result', runId: 1, result: [row('partial')] })).not.toThrow()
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

    current.emit({ type: 'progress', runId: 1, progress: { completed: 3, total: 3, stage: '旧运行' } })
    current.emit({ type: 'result', runId: 1, result: [row('stale')] })
    current.emit({ type: 'result', runId: 2, result: [row('newest')] })
    expect((await second)[0].presetId).toBe('newest')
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
    const unavailable = createPositionCompareWorkerClient(() => null)
    await expect(unavailable.run(payload())).rejects.toThrow('无法创建')

    const { client } = setup()
    client.dispose()
    await expect(client.run(payload())).rejects.toMatchObject({ name: 'AbortError' })
    expect(FakeWorker.instances).toHaveLength(0)
  })
})
