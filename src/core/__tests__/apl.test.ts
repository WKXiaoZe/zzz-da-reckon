import { describe, expect, it } from 'vitest'
import { compileApl, selectAplAction } from '@/core/apl'

describe('APL 编译与选择', () => {
  it('按源行优先级选首条可行动作，并给出 and/or 条件轨迹', () => {
    const compiled = compileApl([
      'first | self.energy >= 80 and (enemy.stun == true or buff.core > 0)',
      'second | !self.disabled',
      'fallback',
    ].join('\n'))
    const result = selectAplAction(compiled, {
      'self.energy': 90,
      'enemy.stun': false,
      'buff.core': 0,
      'self.disabled': false,
    })
    expect(result.selected).toEqual({ moveId: 'second', line: 2 })
    expect(result.trace).toHaveLength(2)
    expect(result.trace[0]!.matched).toBe(false)
    expect(result.trace[0]!.conditions.map(x => [x.expression, x.passed])).toEqual([
      ['self.energy>=80', true],
      ['enemy.stun==true', false],
      ['buff.core>0', false],
    ])
    expect(result.trace[1]!.conditions).toEqual([
      { expression: 'self.disabled', value: false, passed: false },
    ])
  })

  it('and/or 短路不求值未走到的未知字段', () => {
    const compiled = compileApl([
      'a | falseFlag and missing.and > 1',
      'b | trueFlag or missing.or > 1',
    ].join('\n'))
    const result = selectAplAction(compiled, { falseFlag: false, trueFlag: true })
    expect(result.selected).toEqual({ moveId: 'b', line: 2 })
    expect(result.trace[0]!.conditions).toHaveLength(1)
    expect(result.trace[1]!.conditions).toHaveLength(1)
  })

  it('支持字符串、null、数值比较与引号内的 #', () => {
    const compiled = compileApl('attack_1 | self.name == "A#1" and self.note == null and self.rate >= .5 # real comment')
    const result = selectAplAction(compiled, {
      'self.name': 'A#1',
      'self.note': null,
      'self.rate': 0.5,
    })
    expect(result.selected?.moveId).toBe('attack_1')
    expect(result.trace[0]!.conditions.map(x => x.passed)).toEqual([true, true, true])
  })

  it('数字开头的完整 bare string 不被截成数值前缀', () => {
    const compiled = compileApl('attack | self.last == 1381_E_A and self.ratio == 0.75')
    const result = selectAplAction(compiled, { 'self.last': '1381_E_A', 'self.ratio': 0.75 })
    expect(result.selected?.moveId).toBe('attack')
    expect(result.trace[0]!.conditions.map(x => x.passed)).toEqual([true, true])
  })

  it('语法错误带真实源行号，绝不跳过坏规则', () => {
    expect(() => compileApl('# comment\n\nattack | (x > 1')).toThrow('APL 第 3 行：缺少右括号')
    expect(() => compileApl('attack | x = 1')).toThrow('请写 ==')
    expect(() => compileApl('attack | x > 1 | y > 2')).toThrow('最多一个 |')
    expect(() => compileApl('bad move | x > 1')).toThrow('非法 moveId')
  })

  it('实际求值到未知字段时带规则行号失败', () => {
    const compiled = compileApl('first\nsecond | missing.value > 1')
    expect(() => selectAplAction(compiled, {})).not.toThrow()
    expect(() => selectAplAction(compiled, { first: 1 })).not.toThrow()
    const withoutFallback = compileApl('first | false\nsecond | missing.value > 1')
    expect(() => selectAplAction(withoutFallback, { false: false })).toThrow('APL 第 2 行：未知状态字段 "missing.value"')
  })

  it('裸条件必须 boolean，大小比较必须有限 number', () => {
    expect(() => selectAplAction(compileApl('a | self.energy'), { 'self.energy': 80 })).toThrow('必须是 boolean')
    expect(() => selectAplAction(compileApl('a | self.energy > 1'), { 'self.energy': Number.NaN })).toThrow('有限 number')
  })

  it('无命中、空输入与重复选择均确定', () => {
    expect(selectAplAction(compileApl(''), {})).toEqual({ selected: null, trace: [] })
    const compiled = compileApl('a | x > 1\nb | x <= 1')
    const state = { x: 1 }
    const a = selectAplAction(compiled, state)
    const b = selectAplAction(compiled, state)
    expect(a.selected).toEqual({ moveId: 'b', line: 2 })
    expect(b).toEqual(a)
  })
})
