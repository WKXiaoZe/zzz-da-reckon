import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createBatchOwner } from '@/composables/batchTask'

const pageSource = readFileSync(new URL('../PositionComparePage.vue', import.meta.url), 'utf8')

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}

describe('PositionComparePage 批任务交互契约', () => {
  it('页面经 Worker 客户端传入 signal，经当前 run 提交进度并提供取消', () => {
    expect(pageSource).toContain('signal: run.signal')
    expect(pageSource).toContain('onProgress: next => run.commit')
    expect(pageSource).toContain('capturePositionCompareWorkerRequest(')
    expect(pageSource).toContain('workerClient.run(payload, {')
    expect(pageSource).toContain('@click="cancelRun"')
    expect(pageSource).toContain('已完成 {{ progress.completed }} / {{ progress.total }} 队')
    expect(pageSource).toContain('function cancelRun()')
    expect(pageSource).toContain('owner.cancel()')
  })

  it('旧 run 与新 run 交错完成时，旧进度、旧结果与旧 finally 都不能覆盖新 run', async () => {
    const owner = createBatchOwner()
    const oldGate = deferred<string[]>()
    const newGate = deferred<string[]>()
    let results: string[] = []
    let computing = false
    let progress = ''

    async function run(gate: Promise<string[]>, label: string) {
      const current = owner.start()
      computing = true
      try {
        const next = await gate
        current.commit(() => { progress = label })
        if (!current.signal.aborted) current.commit(() => { results = next })
      } finally {
        current.commit(() => { computing = false })
      }
    }

    const oldRun = run(oldGate.promise, '旧进度')
    const newRun = run(newGate.promise, '新进度')
    newGate.resolve(['newest'])
    await newRun
    oldGate.resolve(['stale'])
    await oldRun

    expect(results).toEqual(['newest'])
    expect(progress).toBe('新进度')
    expect(computing).toBe(false)
    owner.dispose()
  })

  it('取消只停算：不提交取消运行的部分结果，也不覆盖上一次已提交结果', async () => {
    const owner = createBatchOwner()
    let results = ['previous']
    const pending = deferred<string[]>()
    const current = owner.start()
    const run = (async () => {
      const next = await pending.promise
      if (!current.signal.aborted) current.commit(() => { results = next })
    })()

    owner.cancel()
    expect(current.signal.aborted).toBe(true)
    pending.resolve(['cancelled-partial'])
    await run
    expect(results).toEqual(['previous'])
    owner.dispose()
  })
})
