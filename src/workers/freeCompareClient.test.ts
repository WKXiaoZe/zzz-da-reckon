import { reactive, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { createBatchOwner } from '@/composables/batchTask'
import type { FreeCompareResult } from '@/composables/freeCompare/engine'
import type { useCatalogStore } from '@/stores/catalog'
import type { EvalConfig } from '@/stores/config'
import {
  captureFreeCompareWorkerRequest,
  createFreeCompareWorkerClient,
  type FreeCompareWorkerLike,
} from '@/workers/freeCompareClient'
import type {
  FreeCompareWorkerMessage,
  FreeCompareWorkerPayload,
  FreeCompareWorkerRequest,
} from '@/workers/freeCompareProtocol'

class FakeWorker implements FreeCompareWorkerLike {
  static instances: FakeWorker[] = []
  onmessage: ((event: MessageEvent<FreeCompareWorkerMessage>) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onmessageerror: ((event: unknown) => void) | null = null
  sent: FreeCompareWorkerRequest[] = []
  terminateCalls = 0
  constructor() { FakeWorker.instances.push(this) }
  postMessage(message: FreeCompareWorkerRequest): void { this.sent.push(message) }
  terminate(): void { this.terminateCalls++ }
  emit(message: FreeCompareWorkerMessage): void {
    this.onmessage?.({ data: message } as MessageEvent<FreeCompareWorkerMessage>)
  }
}

const options = (): FreeCompareWorkerPayload['options'] => ({
  series: [{ id: 'a', kind: 'agent', members: ['1171'], code: { cinema: 0, wengine: 1 } }],
  axisId: 'cinema', axisOptions: { cinemaMax: 1 }, metricId: 'teamTotalDamage',
  constraints: { baseTeammates: ['1561', ''], conditions: [], autoBuild: false, stunLock: false },
  slice: null,
})
const payload = (): FreeCompareWorkerPayload => ({ configState: { team: [] }, fusionRules: [], betaEnabled: false, options: options() })
const result = (value: number): FreeCompareResult => ({
  axisId: 'cinema', axisLabel: '影画', levels: [], series: [], slices: [], sliceLabel: null,
  metricId: 'teamTotalDamage', metricLabel: '队伍总伤', durationMs: value,
  evaluations: value, skipped: 0, pickEvaluations: 0, environmentSummary: `run ${value}`,
})
function setup() {
  FakeWorker.instances = []
  const client = createFreeCompareWorkerClient(() => new FakeWorker())
  return { client, worker: () => FakeWorker.instances.at(-1)! }
}

describe('freeCompare Worker 协议与生命周期', () => {
  it('捕获完整纯数据现场并递归剥 Vue proxy', () => {
    const state = reactive({ team: ref([{ agentId: '1171' }]), enemy: ref({ hp: 100 }) })
    const source = { $state: state } as unknown as EvalConfig
    const catalog = { betaEnabled: true } as unknown as ReturnType<typeof useCatalogStore>
    const request = captureFreeCompareWorkerRequest(source, catalog, reactive(options()))
    expect(request.betaEnabled).toBe(true)
    expect(request.options.axisOptions?.cinemaMax).toBe(1)
    expect(request.options.constraints?.baseTeammates).toEqual(['1561', ''])
    expect(request.configState).toEqual({ team: [{ agentId: '1171' }], enemy: { hp: 100 } })
    expect(() => structuredClone(request)).not.toThrow()
    expect(request).not.toHaveProperty('options.control')
    expect(request).not.toHaveProperty('options.onProgress')
  })

  it('进度 pct 单调，成功后保留并复用 Worker，dispose 才终止', async () => {
    const { client, worker } = setup()
    const progress: Array<{ pct: number; text: string }> = []
    const pending = client.run(payload(), { onProgress: p => progress.push(p) })
    const w = worker()
    expect(w.sent[0]).toMatchObject({ type: 'run', runId: 1 })
    w.emit({ type: 'progress', runId: 1, progress: { pct: 0.6, text: '第一片' } })
    w.emit({ type: 'progress', runId: 1, progress: { pct: 0.2, text: '迟到进度' } })
    w.emit({ type: 'progress', runId: 1, progress: { pct: 2, text: '完成' } })
    expect(progress).toEqual([
      { pct: 0.6, text: '第一片' }, { pct: 0.6, text: '迟到进度' }, { pct: 1, text: '完成' },
    ])
    const expected = result(12)
    w.emit({ type: 'result', runId: 1, result: expected })
    await expect(pending).resolves.toBe(expected)
    expect(w.terminateCalls).toBe(0)
    const second = client.run(payload())
    expect(worker()).toBe(w)
    expect(FakeWorker.instances).toHaveLength(1)
    expect(w.sent.map(message => message.runId)).toEqual([1, 2])
    w.emit({ type: 'result', runId: 2, result: result(2) })
    expect((await second).durationMs).toBe(2)
    expect(w.terminateCalls).toBe(0)
    client.dispose()
    expect(w.terminateCalls).toBe(1)
  })

  it('取消立即 terminate，以 AbortError 结束且不发布部分结果', async () => {
    const { client, worker } = setup()
    const controller = new AbortController()
    const pending = client.run(payload(), { signal: controller.signal })
    const w = worker()
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(w.terminateCalls).toBe(1)
    expect(() => w.emit({ type: 'result', runId: 1, result: result(9) })).not.toThrow()
  })

  it('新运行停掉旧 Worker，迟到 runId 不覆盖当前结果', async () => {
    const { client, worker } = setup()
    const first = client.run(payload())
    const old = worker()
    const second = client.run(payload())
    const current = worker()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    expect(old.terminateCalls).toBe(1)
    current.emit({ type: 'progress', runId: 1, progress: { pct: 1, text: '旧' } })
    current.emit({ type: 'result', runId: 1, result: result(1) })
    current.emit({ type: 'result', runId: 2, result: result(2) })
    expect((await second).durationMs).toBe(2)
  })

  it('BatchOwner dispose 经 signal 终止 Worker', async () => {
    const { client, worker } = setup()
    const owner = createBatchOwner()
    const pending = client.run(payload(), { signal: owner.start().signal })
    owner.dispose()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(worker().terminateCalls).toBe(1)
  })

  it('协议错误与原生错误原样 reject，不提供主线程重算入口', async () => {
    const first = setup()
    const a = first.client.run(payload())
    first.worker().emit({ type: 'error', runId: 1, error: 'worker boom' })
    await expect(a).rejects.toThrow('worker boom')
    expect(first.worker().terminateCalls).toBe(1)
    const second = setup()
    const b = second.client.run(payload())
    second.worker().onerror?.({ message: 'native boom' })
    await expect(b).rejects.toThrow('native boom')
  })

  it('创建失败明确报错，dispose 后不再创建 Worker', async () => {
    const unavailable = createFreeCompareWorkerClient(() => null)
    await expect(unavailable.run(payload())).rejects.toThrow('无法创建')
    const { client } = setup()
    client.dispose()
    await expect(client.run(payload())).rejects.toMatchObject({ name: 'AbortError' })
    expect(FakeWorker.instances).toHaveLength(0)
  })
})

type WorkbenchClientPayload = Parameters<ReturnType<typeof createFreeCompareWorkerClient>['runWorkbench']>[0]
const workbenchPayload = (): WorkbenchClientPayload => ({
  configState: { team: [] },
  fusionRules: [],
  betaEnabled: false,
  catalogGeneratedAt: 'test-catalog',
  options: {
    scenes: [{
      id: 'a', kind: 'agent', members: ['1171'], code: { cinema: 0, wengine: 1 },
      scenario: { scene: { base: { team: [] }, delta: {} } },
    }],
    variable: { id: 'scenario', label: '场景', kind: 'scenario', options: [{ id: 'only', label: '唯一场景' }] },
    metricId: 'teamTotalDamage',
    catalogGeneratedAt: 'test-catalog',
    protocolVersion: 'manual-board-workbench/v1',
  },
})

describe('人工操作台 runWorkbench 生命周期', () => {
  it('abort 立即 terminate 并以 AbortError 结束，迟到结果不发布', async () => {
    const { client, worker } = setup()
    const controller = new AbortController()
    const pending = client.runWorkbench(workbenchPayload(), { signal: controller.signal })
    const w = worker()
    expect(w.sent[0]).toMatchObject({ type: 'runWorkbench', runId: 1 })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(w.terminateCalls).toBe(1)
    expect(() => w.emit({ type: 'result', runId: 1, result: result(9) })).not.toThrow()
  })

  it('新 runWorkbench 停掉旧 Worker，旧 runId 的迟到 result 不覆盖新运行', async () => {
    const { client, worker } = setup()
    const first = client.runWorkbench(workbenchPayload())
    const old = worker()
    const second = client.runWorkbench(workbenchPayload())
    const current = worker()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    expect(old.terminateCalls).toBe(1)

    expect(() => old.emit({ type: 'result', runId: 1, result: result(1) })).not.toThrow()
    current.emit({ type: 'result', runId: 1, result: result(1) })
    const expected = result(2)
    current.emit({ type: 'result', runId: 2, result: expected })
    await expect(second).resolves.toBe(expected)
    expect(current.terminateCalls).toBe(0)
    client.dispose()
    expect(current.terminateCalls).toBe(1)
  })
})
