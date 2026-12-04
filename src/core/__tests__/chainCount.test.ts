/**
 * CC-505：连携总次数读取口只写一份（`core/chainCount.ts#chainCountTotalOf`）。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { chainCountTotalOf, planChainOpportunityWindows } from '@/core/chainCount'

const SRC = join(__dirname, '..', '..')
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (f === '__tests__' || f === 'node_modules') continue
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|vue)$/.test(f) && !/\.test\.ts$/.test(f)) out.push(p)
  }
  return out
}

describe('chainCountTotalOf（CC-505）', () => {
  it('有覆盖值即为准（含 0），否则 perStun × stunCount；perStun 缺省按 0', () => {
    expect(chainCountTotalOf({ chainCountTotalOverride: 7, chainCountPerStun: 2 }, 5)).toBe(7)
    expect(chainCountTotalOf({ chainCountTotalOverride: 0, chainCountPerStun: 2 }, 5)).toBe(0)
    expect(chainCountTotalOf({ chainCountPerStun: 2 }, 5)).toBe(10)
    expect(chainCountTotalOf({ chainCountPerStun: 1.5 }, 3)).toBe(4.5)
    expect(chainCountTotalOf({}, 5)).toBe(0)
  })
  it('叶瞬光每窗基础 2 次；当窗琉音转大按 0/1/2 扣成 2/1/0，不跨窗补扣', () => {
    expect(planChainOpportunityWindows(3, 2, { giftByWindow: [0, 1, 2] }).map(w => w.count)).toEqual([2, 1, 0])
    expect(planChainOpportunityWindows(2, 2, { giftByWindow: [3, 0] })).toMatchObject({
      counts: [0, 2], total: 2, unallocatedGift: 1,
    })
    expect(chainCountTotalOf({ chainCountPerStun: 2, chainGiftByWindow: [0, 1] }, 2)).toBe(3)
    expect(chainCountTotalOf({ chainCountPerStun: 2, chainGiftTotal: 2 }, 2)).toBe(2)
    expect(chainCountTotalOf({ chainCountPerStun: 2, chainGiftTotal: 4 }, 2)).toBe(0)
  })

  it('逐窗计划在迭代期保留末窗小数；显式总覆盖仍是最高优先级', () => {
    const plan = planChainOpportunityWindows(1.5, 2, { giftTotal: 1 })
    expect(plan.map(w => w.count)).toEqual([1, 1])
    expect(plan.total).toBe(2)
    expect(chainCountTotalOf({ chainCountPerStun: 2, chainGiftTotal: 2, chainCountTotalOverride: 7 }, 2)).toBe(7)
  })

  it('源码锁：src 下（测试除外）「override ?? perStun ×」只出现在 owner', () => {
    const owner = join(SRC, 'core', 'chainCount.ts')
    const re = /chainCountTotalOverride\s*\?\?\s*\(?\s*\w+\.chainCountPerStun/g
    for (const f of walk(SRC)) {
      const code = readFileSync(f, 'utf8').split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
      const hits = (code.match(re) ?? []).length
      expect(hits, f).toBe(f === owner ? 1 : 0)
    }
  })
})
