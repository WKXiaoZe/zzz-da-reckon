import { describe, expect, it } from 'vitest'
import { compileApl, type AplState } from '@/core/apl'
import { resolveAplExecutionStep, runApl } from '@/composables/aplExecution'

describe('APL 执行适配器', () => {
  it('条件命中与 ready 分开：首条命中未 ready 时等待而非降级', () => {
    const compiled = compileApl('burst | energy >= 80\nattack')
    const wait = resolveAplExecutionStep(compiled, { energy: 90 }, () => false)
    expect(wait.kind).toBe('wait')
    expect(wait.selected).toEqual({ moveId: 'burst', line: 1 })
    expect(wait.trace).toHaveLength(1)
    const ready = resolveAplExecutionStep(compiled, { energy: 90 }, () => true)
    expect(ready.kind).toBe('ready')
    expect(ready.selected).toEqual({ moveId: 'burst', line: 1 })
  })

  it('wait 后重新读状态：过期首选失效，执行新的 fallback', async () => {
    const state = { energy: 80 }
    let burstReady = false
    const executed: string[] = []
    const compiled = compileApl('burst | energy >= 80\nattack')
    const result = await runApl(compiled, {
      readState: () => state,
      canExecute: moveId => moveId === 'attack' || burstReady,
      wait: () => { state.energy = 60; burstReady = true },
      execute: moveId => { executed.push(moveId) },
      isFinished: () => executed.length === 1,
    })
    expect(executed).toEqual(['attack'])
    expect(result.actions).toEqual([{ moveId: 'attack', line: 2 }])
    expect(result.waits).toBe(1)
    expect(result.status).toBe('finished')
  })

  it('wait 后首选仍有效且 ready，才执行原首选', async () => {
    let ready = false
    const executed: string[] = []
    const result = await runApl(compileApl('burst | energy >= 80\nattack'), {
      readState: () => ({ energy: 90 }),
      canExecute: () => ready,
      wait: () => { ready = true },
      execute: moveId => { executed.push(moveId) },
      isFinished: () => executed.length === 1,
    })
    expect(executed).toEqual(['burst'])
    expect(result.waits).toBe(1)
  })

  it('没有条件命中返回 no-action，不调用 execute', async () => {
    let executions = 0
    const result = await runApl(compileApl('burst | energy >= 80'), {
      readState: () => ({ energy: 0 }),
      canExecute: () => true,
      wait: () => { throw new Error('不应 wait') },
      execute: () => { executions++ },
      isFinished: () => false,
    })
    expect(result.status).toBe('no-action')
    expect(result.actions).toEqual([])
    expect(executions).toBe(0)
  })

  it('永久 not-ready 有 wait 硬上限', async () => {
    let waits = 0
    await expect(runApl(compileApl('burst'), {
      readState: () => ({}),
      canExecute: () => false,
      wait: () => { waits++ },
      execute: () => { throw new Error('不应 execute') },
      isFinished: () => false,
    }, { maxWaits: 2 })).rejects.toThrow('wait 超过 2 次：burst（第 1 行）')
    expect(waits).toBe(2)
  })

  it('循环执行也有 action 硬上限', async () => {
    let executions = 0
    await expect(runApl(compileApl('attack'), {
      readState: () => ({}),
      canExecute: () => true,
      wait: () => { throw new Error('不应 wait') },
      execute: () => { executions++ },
      isFinished: () => false,
    }, { maxActions: 2 })).rejects.toThrow('action 超过 2 次')
    expect(executions).toBe(2)
  })

  it('driver 的非法角色/动作错误原样上抛，不静默换招', async () => {
    const invalid = () => { throw new Error('非当前角色且未隐式 swap') }
    expect(() => resolveAplExecutionStep(compileApl('burst'), {} as AplState, invalid)).toThrow('未隐式 swap')
    await expect(runApl(compileApl('burst'), {
      readState: () => ({}),
      canExecute: invalid,
      wait: () => { throw new Error('不应 wait') },
      execute: () => { throw new Error('不应 execute') },
      isFinished: () => false,
    })).rejects.toThrow('未隐式 swap')
  })
})
