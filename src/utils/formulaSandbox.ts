/**
 * 用户 / spec 公式字符串的**唯一**沙箱求值器（CC-504，r686）。
 *
 * 受限递归下降文法：十进制/科学计数数字、显式 own-key 变量、固定 helper 调用、
 * 括号、逗号、四则、右结合指数与一元正负。标识符只允许 `[A-Za-z_][A-Za-z0-9_]*`；
 * 属性访问、方法调用、其他语句与后缀垃圾均不在文法内，必须消费完整输入。
 *
 *  - helper 统一为 `clamp / floor / max / min / pow / abs / sqrt`（`pow` 与 `**` 均表示幂；`^` 不在文法）。
 *  - 不合法 / 求值抛错 ⇒ `ok: false`；合法 ⇒ 原样返回结果（可能非有限），**是否接受非有限由调用方定**
 *    （buff 通道历史上原样返回，难度公式历史上退化为 `c*w`）。
 */
const HELPERS = {
  clamp: (args: readonly number[]) => Math.min(
    Math.max(args[0] ?? NaN, args[1] ?? NaN),
    args[2] ?? NaN,
  ),
  floor: (args: readonly number[]) => Math.floor(args[0] ?? NaN),
  max: (args: readonly number[]) => Math.max(...args),
  min: (args: readonly number[]) => Math.min(...args),
  pow: (args: readonly number[]) => Math.pow(args[0] ?? NaN, args[1] ?? NaN),
  abs: (args: readonly number[]) => Math.abs(args[0] ?? NaN),
  sqrt: (args: readonly number[]) => Math.sqrt(args[0] ?? NaN),
} as const

type HelperName = keyof typeof HELPERS

const NUMBER_LITERAL = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y
const IDENTIFIER = /[A-Za-z_][A-Za-z0-9_]*/y
const FORBIDDEN_IDENTIFIERS: ReadonlySet<string> = new Set([
  'constructor', 'prototype', '__proto__', 'name', 'toString', 'valueOf', 'slice', 'call', 'apply',
])

function isHelperName(name: string): name is HelperName {
  return Object.hasOwn(HELPERS, name)
}

class FormulaParser {
  private pos = 0

  constructor(
    private readonly input: string,
    private readonly vars: Readonly<Record<string, number>>,
  ) {}

  parse(): number {
    const value = this.parseExpression()
    this.skipWhitespace()
    if (this.pos !== this.input.length) this.fail()
    return value
  }

  private parseExpression(): number {
    let value = this.parseTerm()
    while (true) {
      this.skipWhitespace()
      const op = this.input[this.pos]
      if (op !== '+' && op !== '-') break
      if (this.input[this.pos + 1] === op) this.fail()
      this.pos += 1
      const right = this.parseTerm()
      value = op === '+' ? value + right : value - right
    }
    return value
  }

  private parseTerm(): number {
    let value = this.parseUnary()
    while (true) {
      this.skipWhitespace()
      const op = this.input[this.pos]
      if (op !== '*' && op !== '/') break
      this.pos += 1
      const right = this.parseUnary()
      value = op === '*' ? value * right : value / right
    }
    return value
  }

  private parseUnary(allowExponent = true): number {
    this.skipWhitespace()
    const op = this.input[this.pos]
    if (op === '+' || op === '-') {
      if (this.input[this.pos + 1] === op) this.fail()
      this.pos += 1
      const value = this.parseUnary(false)
      return op === '-' ? -value : +value
    }
    if (allowExponent) return this.parseExponent()

    const value = this.parsePrimary()
    this.skipWhitespace()
    // JS 不允许未加括号的一元表达式直接作为 ** 的左操作数。
    if (this.input.startsWith('**', this.pos)) this.fail()
    return value
  }

  private parseExponent(): number {
    const left = this.parsePrimary()
    this.skipWhitespace()
    if (!this.input.startsWith('**', this.pos)) return left
    this.pos += 2
    return left ** this.parseUnary()
  }

  private parsePrimary(): number {
    this.skipWhitespace()
    if (this.input[this.pos] === '(') {
      this.pos += 1
      const value = this.parseExpression()
      this.skipWhitespace()
      if (this.input[this.pos] !== ')') this.fail()
      this.pos += 1
      return value
    }

    const number = this.match(NUMBER_LITERAL)
    if (number !== null) {
      this.pos += number.length
      return Number(number)
    }

    const name = this.match(IDENTIFIER)
    if (name === null) this.fail()
    this.pos += name.length
    this.skipWhitespace()
    if (this.input[this.pos] === '(') {
      if (!isHelperName(name)) this.fail()
      return this.parseHelperCall(name)
    }
    if (FORBIDDEN_IDENTIFIERS.has(name) || isHelperName(name) || !Object.hasOwn(this.vars, name)) this.fail()
    return this.vars[name]
  }

  private parseHelperCall(name: HelperName): number {
    this.pos += 1
    const args: number[] = []
    this.skipWhitespace()
    if (this.input[this.pos] === ')') {
      this.pos += 1
      return HELPERS[name](args)
    }

    while (true) {
      args.push(this.parseExpression())
      this.skipWhitespace()
      if (this.input[this.pos] === ')') {
        this.pos += 1
        return HELPERS[name](args)
      }
      if (this.input[this.pos] !== ',') this.fail()
      this.pos += 1
      this.skipWhitespace()
      // JS 调用允许一个末尾逗号；空参数槽仍由下一轮解析拒绝。
      if (this.input[this.pos] === ')') {
        this.pos += 1
        return HELPERS[name](args)
      }
    }
  }

  private match(pattern: RegExp): string | null {
    pattern.lastIndex = this.pos
    return pattern.exec(this.input)?.[0] ?? null
  }

  private skipWhitespace(): void {
    while (this.pos < this.input.length && /\s/.test(this.input[this.pos])) this.pos += 1
  }

  private fail(): never {
    throw new SyntaxError('Invalid sandbox formula')
  }
}

export type SandboxResult = { ok: true; value: number } | { ok: false }

export function evalSandboxedFormula(expression: string, vars: Readonly<Record<string, number>>): SandboxResult {
  const expr = expression.trim()
  if (expr === '') return { ok: false }
  try {
    return { ok: true, value: new FormulaParser(expr, vars).parse() }
  } catch {
    return { ok: false }
  }
}
