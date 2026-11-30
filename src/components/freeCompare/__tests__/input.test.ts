import { describe, expect, it } from 'vitest'
import {
  parseAdvancedSections,
  subjectFromCode,
  subjectFromCurrent,
  subjectToCode,
  type FreeCompareSubjectInput,
} from '@/components/freeCompare/input'

describe('自由对比主体 A/B 输入映射', () => {
  it('★ 主体与旧系列配置码双向同构，含无专武与上下界', () => {
    for (const code of ['00', '01', '20', '21', '60', '65']) {
      const subject = subjectFromCode('agent-from-catalog', code)
      expect(subject).not.toBeNull()
      expect(subjectToCode(subject)).toBe(code)
    }
  })

  it('A/B 可以使用同一角色，只改变命座或精炼，不写死角色 id', () => {
    const a: FreeCompareSubjectInput = { agentId: 'any-agent', cinema: 1, wengine: 1 }
    const b: FreeCompareSubjectInput = { agentId: 'any-agent', cinema: 6, wengine: 5 }
    expect([subjectToCode(a), subjectToCode(b)]).toEqual(['11', '65'])
  })

  it('非法或不完整草稿响亮返回 null，不静默补成 01', () => {
    expect(subjectToCode(null)).toBeNull()
    expect(subjectToCode({ agentId: '', cinema: 0, wengine: 1 })).toBeNull()
    expect(subjectToCode({ agentId: 'a', cinema: 7, wengine: 1 })).toBeNull()
    expect(subjectToCode({ agentId: 'a', cinema: 0, wengine: 6 })).toBeNull()
    expect(subjectFromCode('a', 'not-a-code')).toBeNull()
  })

  it('从当前队伍读取专武与精炼；其它音擎按既有无专武档读取', () => {
    const current = { agentId: 'any-agent', cinemaLevel: 2, wEngineId: 'signature', wEngineModLevel: 4 }
    expect(subjectFromCurrent(current, 'signature')).toEqual({ agentId: 'any-agent', cinema: 2, wengine: 4 })
    expect(subjectFromCurrent({ ...current, wEngineId: 'other' }, 'signature')).toEqual({ agentId: 'any-agent', cinema: 2, wengine: 0 })
    expect(subjectFromCurrent(undefined, 'signature')).toBeNull()
  })
})

describe('高级分区折叠状态', () => {
  it('首次进入默认全部折叠', () => {
    expect(parseAdvancedSections(null)).toEqual([])
  })

  it('本次会话只恢复合法分区，忽略坏数据与旧分区名', () => {
    expect(parseAdvancedSections('["scene","model","scene","retired"]')).toEqual(['scene', 'model'])
    expect(parseAdvancedSections('{broken')).toEqual([])
    expect(parseAdvancedSections('{}')).toEqual([])
  })
})
