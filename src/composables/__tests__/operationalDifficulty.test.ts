import { beforeAll, describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { computeDifficulty, type DifficultyWeights } from '@/composables/operationalDifficulty'

const PARRY = { type: 'parry', count: 3, weight: 2 }

function score(weights: DifficultyWeights = {}, stunWindowRatio = 0.25): number {
  return computeDifficulty([PARRY], [], 0, weights, 0, stunWindowRatio).difficulty
}

describe('操作难度 · 公式消费者直测', () => {
  beforeAll(async () => { await setupHarness([]) })

  it('内置需怪攻击公式按非失衡占比修正：6 / 0.75 = 8', () => {
    expect(score()).toBe(8)
  })

  it('自定义 helper 与指数：6 / 0.75²，经公开接口两位舍入 = 10.67', () => {
    expect(score({
      interactionFormula: { parry: 'c*w/pow(max(r,0.05),k)' },
      interactionExponent: { parry: 2 },
    })).toBe(10.67)
  })

  it('文档化幂运算符走同一消费者：c*w/r**k 两位舍入 = 10.67', () => {
    expect(score({
      interactionFormula: { parry: 'c*w/r**k' },
      interactionExponent: { parry: 2 },
    })).toBe(10.67)
  })

  it.each(['pow.name', 'c*', 'unknown+c'])('非法/属性公式 %s 退化为 c*w = 6，不是 0', expression => {
    expect(score({ interactionFormula: { parry: expression } })).toBe(6)
  })

  it('合法但非有限的 1/0 同样退化为 c*w = 6', () => {
    expect(score({ interactionFormula: { parry: '1/0' } })).toBe(6)
  })
})
