/**
 * CC-504：公式沙箱只写一份（`utils/formulaSandbox.ts#evalSandboxedFormula`）。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { evalSandboxedFormula } from '@/utils/formulaSandbox'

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

function expectValue(expression: string, value: number, vars: Readonly<Record<string, number>> = {}): void {
  expect(evalSandboxedFormula(expression, vars), expression).toEqual({ ok: true, value })
}

function expectNaN(expression: string): void {
  const result = evalSandboxedFormula(expression, {})
  expect(result.ok, expression).toBe(true)
  if (result.ok) expect(Number.isNaN(result.value), expression).toBe(true)
}

describe('evalSandboxedFormula（CC-504）', () => {
  it('安全回归：属性切片拼代码 + constructor 逃逸不得抵达 process', () => {
    const p = 'pow.toString()'
    const parts = [
      'floor.name.slice(4,5)', p + '.slice(23,24)', p + '.slice(4,5)',
      p + '.slice(1,2)', 'floor.name.slice(4,5)', p + '.slice(2,3)', p + '.slice(8,9)',
      'pow.name.slice(0,1)', 'floor.name.slice(4,5)', 'pow.name.slice(1,2)',
      p + '.slice(25,26)', p + '.slice(23,24)', 'sqrt.name.slice(0,1)', 'sqrt.name.slice(0,1)',
    ]
    const result = evalSandboxedFormula('pow.constructor(' + parts.join('+') + ')()', {})
    expect(result.ok).toBe(false)
  })

  it('变量 + helper 可用；结果原样返回（含非有限，由调用方定）', () => {
    expect(evalSandboxedFormula('c*w + pow(r, k)', { c: 2, w: 3, r: 2, k: 3 })).toEqual({ ok: true, value: 14 })
    expect(evalSandboxedFormula('clamp(x, 0, 10) + floor(s / 5)', { x: 42, s: 12, p: 6 })).toEqual({ ok: true, value: 12 })
    expect(evalSandboxedFormula('x / 0', { x: 1 })).toEqual({ ok: true, value: Infinity })
  })

  it('数字文法：小数、前导/末尾小数点与科学计数保持 JS 数字值', () => {
    const valid: Array<[string, number]> = [
      ['0', 0], ['42', 42], ['0.125', 0.125], ['1.', 1], ['.5', 0.5],
      ['1e3', 1000], ['1E-2', 0.01], ['.5e+2', 50], ['1.e2', 100],
      ['1e309', Infinity], ['1e-324', 0], ['\t.5\n', 0.5],
    ]
    for (const [expression, value] of valid) expectValue(expression, value)
  })

  it('数字文法：残缺指数、多余小数点、非十进制与分隔符均拒绝', () => {
    const invalid = [
      '.', '.e1', '1e', '1e+', '1e-', '1e2e3', '1.2.3', '1..2',
      '0x10', '0b10', '0o10', '1_000', 'Infinity', 'NaN',
    ]
    for (const expression of invalid) {
      expect(evalSandboxedFormula(expression, {}), expression).toEqual({ ok: false })
    }
  })

  it('优先级、嵌套括号、一元正负与左结合', () => {
    expectValue('1 + 2 * 3', 7)
    expectValue('(1 + 2) * 3', 9)
    expectValue('20 / 5 / 2', 2)
    expectValue('20 - 5 - 2', 13)
    expectValue('20 / (5 / 2)', 8)
    expectValue('-(2 + 3) * +4', -20)
    expectValue('- -x', 1, { x: 1 })
    expectValue('+ - +x', -1, { x: 1 })
    expectValue('1 - -2', 3)
    expectValue('1 + +2', 3)
    expectValue('8 / -2', -4)
    expectValue('(((((x)))))', 4, { x: 4 })
    for (const expression of ['++x', '--x', 'x++', 'x--', '1++2', '1--2']) {
      expect(evalSandboxedFormula(expression, { x: 1 }), expression).toEqual({ ok: false })
    }
  })

  it('指数运算：右结合、优先级、变量/helper 与非有限结果保持 JS 语义', () => {
    expectValue('2**3', 8)
    expectValue('2**3**2', 512)
    expectValue('2**2**3', 256)
    expectValue('2**-2', 0.25)
    expectValue('2**+2', 4)
    expectValue('(-2)**2', 4)
    expectValue('-(2**2)', -4)
    expectValue('2**(3 + 1)', 16)
    expectValue('2*3**2', 18)
    expectValue('2**3*4', 32)
    expectValue('x**k', 9, { x: 3, k: 2 })
    expectValue('pow(2, 3)**2', 64)
    expectValue('sqrt(2**4)', 4)
    expectValue('2**1024', Infinity)
    expectNaN('(-1)**0.5')
  })

  it('指数运算：一元左操作数须加括号，^、*** 与后缀垃圾拒绝', () => {
    const invalid = [
      '-2**2', '+2**2', '2***3', '2****3', '2**', '**2',
      '2^3', '2**3^2', '2**3 4', 'x**=2', '2**++2', '2**--2',
    ]
    for (const expression of invalid) {
      expect(evalSandboxedFormula(expression, { x: 2 }), expression).toEqual({ ok: false })
    }
  })

  it('helper 全集、max/min 可变参数、末尾逗号与 JS 异常参数语义', () => {
    expectValue('max(1, 7, 3) + min(4, 2, 8) + abs(-3) + sqrt(9)', 15)
    expectValue('max()', -Infinity)
    expectValue('min()', Infinity)
    expectValue('max(1,)', 1)
    expectValue('min(2,)', 2)
    expectValue('floor(3.9, 99)', 3)
    expectValue('pow(2, 3, 99)', 8)
    expectValue('clamp(5, 0, 10, 99)', 5)
    expectNaN('floor()')
    expectNaN('pow(2)')
    expectNaN('clamp(1, 2)')
    for (const expression of ['max(,)', 'max(,1)', 'max(1,,2)', 'pow(2 3)']) {
      expect(evalSandboxedFormula(expression, {}), expression).toEqual({ ok: false })
    }
  })

  it('NaN、正负 Infinity 与 -0 原样返回', () => {
    expectNaN('0 / 0')
    expectNaN('sqrt(-1)')
    expectValue('pow(10, 1000)', Infinity)
    expectValue('-1 / 0', -Infinity)
    const result = evalSandboxedFormula('-1e-324', {})
    expect(result.ok).toBe(true)
    if (result.ok) expect(Object.is(result.value, -0)).toBe(true)
  })

  it('属性访问、方法调用与危险原型/全局标识符一律拒绝', () => {
    const invalid = [
      'x.constructor', 'x.toString()', '(x).constructor',
      'pow.constructor', 'pow.constructor()', 'pow.toString()', 'pow["constructor"]',
      'floor.name', 'floor.name.slice(4,5)', 'sqrt.name.slice(0,1)',
      'max.call(null, 1)', 'max.apply(null, 1)', 'sqrt(4).toString()',
      'constructor', '__proto__', 'prototype', 'name', 'toString', 'valueOf',
      'slice', 'call', 'apply', 'process', 'globalThis', 'window',
    ]
    for (const expression of invalid) {
      expect(evalSandboxedFormula(expression, { x: 1 }), expression).toEqual({ ok: false })
    }
  })

  it('变量只读显式 own key，原型链值与 null-prototype 对象不混淆', () => {
    const inherited = Object.create({ x: 99, constructor: 7, toString: 8 }) as Record<string, number>
    for (const expression of ['x', 'constructor', 'toString']) {
      expect(evalSandboxedFormula(expression, inherited), expression).toEqual({ ok: false })
    }
    inherited.x = 5
    expectValue('x', 5, inherited)
    const nullPrototype = Object.assign(Object.create(null) as Record<string, number>, { x: 4 })
    expectValue('x', 4, nullPrototype)
    const ownDangerous = Object.assign(Object.create(null) as Record<string, number>, {
      constructor: 1, prototype: 2, ['__proto__']: 3, name: 4, toString: 5,
      valueOf: 6, slice: 7, call: 8, apply: 9,
    })
    for (const expression of Object.keys(ownDangerous)) {
      expect(evalSandboxedFormula(expression, ownDangerous), expression).toEqual({ ok: false })
    }
  })

  it('白名单：反引号 / 赋值 / 方括号 / 分号 / 引号 / 空串 ⇒ 不合法；未知标识符 ⇒ 求值抛错 ⇒ 不合法', () => {
    for (const bad of ['`x`', 'x = 1', 'x[0]', 'x; 1', "'a'", '', '   ']) {
      expect(evalSandboxedFormula(bad, { x: 1 }), bad).toEqual({ ok: false })
    }
    expect(evalSandboxedFormula('foo(x)', { x: 1 })).toEqual({ ok: false })
    expect(evalSandboxedFormula('window', { x: 1 }).ok).toBe(false)
    const invalid = [
      'x garbage', '1 2', '1)', '(1', '()', '(1,2)', '2(3)', '(2)(3)',
      'max 1', 'max(1 2)', '1+', '*1', '1^2', '1%2', '1===1', '1?2:3',
    ]
    for (const expression of invalid) {
      expect(evalSandboxedFormula(expression, { x: 1 }), expression).toEqual({ ok: false })
    }
  })

  it('源码锁：src 生产代码 Function( 为 0，owner 无动态代码生成入口', () => {
    for (const f of walk(SRC)) {
      const code = readFileSync(f, 'utf8').split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
      const hits = code.match(/\bFunction\s*\(/g) ?? []
      expect(hits, f).toHaveLength(0)
    }
    const owner = readFileSync(join(SRC, 'utils', 'formulaSandbox.ts'), 'utf8')
    expect(owner).not.toMatch(/\beval\s*\(|\bnew\s+Function\b|\bimport\s*\(/)
  })
})
