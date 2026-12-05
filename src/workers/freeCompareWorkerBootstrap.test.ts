import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { setupHarness } from '@/test/harness'
import type { FreeCompareWorkerRequest, WorkbenchWorkerPayload } from '@/workers/freeCompareProtocol'

beforeAll(async () => { await setupHarness(['', '', '']) })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.clearAllMocks()
})

describe('真实 Worker 入口按需装配', () => {
  it('挂消息前不做全角色装配，只加载 source 与 scenes 实际出现的角色', async () => {
    const ensureAgentMechanics = vi.fn(async (_ids: Iterable<string | null | undefined>) => {})
    const ensureAllAgentMechanics = vi.fn(async () => {})
    const runWorkbenchWorkerRequest = vi.fn(async () => ({}))
    const postMessage = vi.fn()
    const context: { postMessage: typeof postMessage, onmessage: ((event: MessageEvent<FreeCompareWorkerRequest>) => Promise<void>) | null } = {
      postMessage, onmessage: null,
    }
    vi.stubGlobal('self', context)
    vi.doMock('@/mechanics', () => ({}))
    vi.doMock('@/mechanics/ensure', () => ({ ensureAgentMechanics, ensureAllAgentMechanics }))
    vi.doMock('@/composables/freeCompare/runner', () => ({ runWorkbenchWorkerRequest, runFreeCompareWorkerRequest: vi.fn() }))
    await import('@/workers/freeCompare.worker')
    const request = {
      type: 'runWorkbench', runId: 1,
      request: {
        configState: { team: [{ agentId: '1171' }, { agentId: '1471' }] },
        options: { scenes: [
          { id: 'old', members: ['1471', '1391', '1451'] },
          { id: 'new', members: ['1471', '1391', '1451'] },
        ] },
      },
    } as unknown as FreeCompareWorkerRequest
    await context.onmessage?.({ data: request } as MessageEvent<FreeCompareWorkerRequest>)
    expect(ensureAllAgentMechanics).not.toHaveBeenCalled()
    expect(ensureAgentMechanics).toHaveBeenCalledTimes(1)
    expect([...ensureAgentMechanics.mock.calls[0]![0]]).toEqual(['1171', '1471', '1391', '1451'])
    expect(runWorkbenchWorkerRequest).toHaveBeenCalledWith((request as { request: WorkbenchWorkerPayload }).request, expect.any(Function))
  })
})
