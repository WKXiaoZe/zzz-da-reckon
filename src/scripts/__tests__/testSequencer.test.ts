/** slowest-first 只改顺序不改选择面；路径计时与四环共用 lookup，未知排尾且不丢。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import SlowestFirstSequencer from '../../../scripts/lib/slowest-first-sequencer.mjs'
import { createDurationLookup, TEST_FILE_PATHS } from '../../../scripts/test-ring.mjs'

const ROOT = process.cwd()
const durations: Record<string, number> = JSON.parse(readFileSync(join(ROOT, 'scripts/lib/test-durations.json'), 'utf8')).entries
const secondsOf = createDurationLookup(TEST_FILE_PATHS, durations)

const spec = (name: string) => {
  const path = TEST_FILE_PATHS.find(path => path.endsWith('/' + name)) ?? 'src/__tests__/' + name
  return { moduleId: join(ROOT, path), taskId: name }
}

beforeEach(() => { delete process.env.VITEST_SEQUENCER })
afterEach(() => { delete process.env.VITEST_SEQUENCER })

describe('SlowestFirstSequencer：按路径实测耗时降序', () => {
  it('① 耗时降序：最慢的文件排第一，相邻两两非增', async () => {
    const seq = new SlowestFirstSequencer({})
    const names = ['difficultyCurve.test.ts', 'a.test.ts', 'allAgentsGuards.test.ts', 'difficultyLadderBurnShard2.test.ts']
    const out = await seq.sort(names.map(spec))
    const secs = out.map((s: { moduleId: string }) => secondsOf(s.moduleId) ?? 0)
    expect(secs[0]).toBe(Math.max(...secs))
    for (let i = 1; i < secs.length; i++) expect(secs[i]).toBeLessThanOrEqual(secs[i - 1])
  })

  it('② 未测到的文件排最后（不是排最前，也不能丢）', async () => {
    const seq = new SlowestFirstSequencer({})
    const out = await seq.sort([spec('zzz-unknown.test.ts'), spec('difficultyCurve.test.ts'), spec('aaa-unknown.test.ts')])
    expect(out).toHaveLength(3)
    expect(out[0].moduleId).toContain('difficultyCurve.test.ts')
    expect(out.slice(1).every(s => s.moduleId.includes('unknown'))).toBe(true)
  })

  it('③ 一个都不丢：排序后集合与原集合相同', async () => {
    const seq = new SlowestFirstSequencer({})
    const input = TEST_FILE_PATHS.slice(0, 40).map(path => ({ moduleId: join(ROOT, path), taskId: path }))
    const out = await seq.sort(input)
    expect(out).toHaveLength(input.length)
    expect(new Set(out.map(s => s.moduleId))).toEqual(new Set(input.map(s => s.moduleId)))
  })

  it('④ 稳定：同耗时的相对顺序不变', async () => {
    const seq = new SlowestFirstSequencer({})
    const same = { moduleId: join(ROOT, 'src/x/same.test.ts'), taskId: 'same' }
    const out = await seq.sort([same, { ...same, taskId: 'same2' }, { ...same, taskId: 'same3' }])
    expect(out.map(s => s.taskId)).toEqual(['same', 'same2', 'same3'])
  })

  it('⑤ 重名旧 basename 不共享；两个路径按各自 path 计时排序', async () => {
    const a = 'src/a/__tests__/same.test.ts'
    const b = 'src/b/__tests__/same.test.ts'
    const input = [b, a].map(path => ({ moduleId: join(ROOT, path), taskId: path }))
    const legacy = new SlowestFirstSequencer({}, { testFiles: [a, b], durations: { 'same.test.ts': 99 } })
    const legacyOut = await legacy.sort(input)
    expect(legacyOut.map(s => s.taskId)).toEqual([b, a])

    const pathKeyed = new SlowestFirstSequencer({}, { testFiles: [a, b], durations: { [a]: 9, [b]: 2 } })
    const out = await pathKeyed.sort(input)
    expect(out.map(s => s.taskId)).toEqual([a, b])
  })

  it('⑥ 逃生口：VITEST_SEQUENCER=off ⇒ 原样返回', async () => {
    process.env.VITEST_SEQUENCER = 'off'
    const seq = new SlowestFirstSequencer({})
    const input = [spec('aaa.test.ts'), spec('difficultyCurve.test.ts'), spec('zzz.test.ts')]
    const out = await seq.sort(input)
    expect(out.map((s: { taskId: string }) => s.taskId)).toEqual(['aaa.test.ts', 'difficultyCurve.test.ts', 'zzz.test.ts'])
  })

  it('⑦ 排序数据仍是 test-durations.json，不另起事实源', () => {
    expect(Object.keys(durations).length).toBeGreaterThan(300)
    expect(durations).toHaveProperty('difficultyCurve.test.ts')
  })
})
