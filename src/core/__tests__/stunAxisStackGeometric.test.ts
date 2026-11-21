import { describe, expect, it } from 'vitest'
import { calcStunAxisStack } from '@/core/stunAxisStack'

const action = (moveId: string, startTime: number, actionTime = 2) => ({
  slot: 0, moveId, count: 1, startTime, actionTime, energyCost: 0, decibelCost: 0,
})

function run(actions: ReturnType<typeof action>[], timingMode?: 'geometric') {
  return calcStunAxisStack({
    axes: [{ actions, ...(timingMode ? { timingMode } : {}) }],
    stunCount: 1,
    windowDuration: 10,
    energyBySlot: { 0: 999 },
    decibelBySlot: { 0: 9999 },
  })
}

describe('双序列对比·几何失衡轴', () => {
  it('负起点保留在失衡前，整段窗外也执行但不吃易伤', () => {
    const r = run([action('pre', -2), action('inside', 0), action('post', 12)], 'geometric')
    expect(r.windowTrace[0]!.actions.map(a => [a.moveId, a.startTime])).toEqual([
      ['pre', -2], ['inside', 0], ['post', 12],
    ])
    expect(r.executed['0:pre']).toMatchObject({ count: 1, inAxisCount: 0 })
    expect(r.executed['0:inside']).toMatchObject({ count: 1, inAxisCount: 1 })
    expect(r.executed['0:post']).toMatchObject({ count: 1, inAxisCount: 0 })
    expect(r.skipped).toHaveLength(0)
  })

  it('跨界比例按真实起点，而不是前面动作时长之和', () => {
    const r = run([action('opening', 0, 1), action('late', 9, 2)], 'geometric')
    expect(r.executed['0:late']!.inAxisCount).toBeCloseTo(0.5, 8)
    expect(r.windowTrace[0]!.actions.find(a => a.moveId === 'late')!.startTime).toBe(9)
  })

  it('未声明几何模式的旧轴仍钳回窗头，保持既有语义', () => {
    const r = run([action('legacy', -2)])
    expect(r.windowTrace[0]!.actions[0]!.startTime).toBe(0)
    expect(r.executed['0:legacy']!.inAxisCount).toBe(1)
  })
})
