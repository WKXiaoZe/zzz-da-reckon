/**
 * 可执行 APL（Action Priority List）的纯数据编译器与选择器。
 *
 * 外部依据：ZSim 的优先级规则、and/or AST 与每 tick 选首条可行动作：
 * https://github.com/ZSim-Dev/ZSim/tree/e248e9f149a6b889290579d8e673e132be9bde31/zsim/sim_progress/Preload
 * 本模块独立实现，不继承 ZSim 的角色 id、action type 或“解析失败就跳过”语义。
 *
 * 规则（源文件顺序就是优先级）：
 *   1431006 | self.energy >= 80 and (enemy.stun == true or buff.core > 0)
 *   1431001
 *
 * 只认 moveId 与纯数据状态 path；不知道 Vue、store、角色名和游戏机制。
 * 未知字段、非法括号/比较符必须带源行号失败，不能静默换成另一套手法。
 */

export type AplPrimitive = string | number | boolean | null
export type AplState = Readonly<Record<string, AplPrimitive>>

type BinaryOperator = '>=' | '<=' | '==' | '!=' | '>' | '<'

type AplNode =
  | { kind: 'compare', path: string, operator: BinaryOperator | null, literal: AplPrimitive, text: string }
  | { kind: 'not', child: AplNode }
  | { kind: 'and', children: AplNode[] }
  | { kind: 'or', children: AplNode[] }

export interface CompiledAplRule {
  moveId: string
  line: number
  source: string
  root: AplNode | null
}

export interface CompiledApl {
  rules: CompiledAplRule[]
}

export interface AplConditionTrace {
  expression: string
  value: AplPrimitive
  passed: boolean
}

export interface AplRuleTrace {
  moveId: string
  line: number
  matched: boolean
  conditions: AplConditionTrace[]
}

export interface AplSelectionResult {
  selected: { moveId: string, line: number } | null
  /** 到首个命中行为止；and/or 短路边不会被求值。 */
  trace: AplRuleTrace[]
}

interface Token {
  kind: 'word' | 'literal' | 'left' | 'right' | 'operator' | 'not' | 'and' | 'or' | 'end'
  text: string
  value?: AplPrimitive
}

function syntaxError(line: number, message: string): Error {
  return new Error('APL 第 ' + line + ' 行：' + message)
}

function stripComment(line: string): string {
  let quote = ''
  let escaped = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (escaped) {
      escaped = false
      continue
    }
    if (quote && ch === '\\') {
      escaped = true
      continue
    }
    if (ch === '"' || ch === "'") {
      if (!quote) quote = ch
      else if (quote === ch) quote = ''
      continue
    }
    if (ch === '#' && !quote) return line.slice(0, i)
  }
  return line
}

function tokenize(source: string, line: number): Token[] {
  const out: Token[] = []
  let i = 0
  while (i < source.length) {
    const ch = source[i]!
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (ch === '(' || ch === ')') {
      out.push({ kind: ch === '(' ? 'left' : 'right', text: ch })
      i++
      continue
    }
    const pair = source.slice(i, i + 2)
    if (pair === '>=' || pair === '<=' || pair === '==' || pair === '!=') {
      out.push({ kind: 'operator', text: pair })
      i += 2
      continue
    }
    if (ch === '>' || ch === '<') {
      out.push({ kind: 'operator', text: ch })
      i++
      continue
    }
    if (ch === '!') {
      out.push({ kind: 'not', text: ch })
      i++
      continue
    }
    if (ch === '=') throw syntaxError(line, '相等比较请写 ==，不要写单个 =')
    if (ch === '"' || ch === "'") {
      const quote = ch
      const start = i++
      let value = ''
      let closed = false
      while (i < source.length) {
        const current = source[i++]!
        if (current === quote) {
          closed = true
          break
        }
        if (current === '\\') {
          if (i >= source.length) break
          const escaped = source[i++]!
          const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t' }
          value += escapes[escaped] ?? escaped
        } else {
          value += current
        }
      }
      if (!closed) throw syntaxError(line, '字符串缺少结束引号')
      out.push({ kind: 'literal', text: source.slice(start, i), value })
      continue
    }
    const numberMatch = /-?(?:\d+(?:\.\d*)?|\.\d+)/.exec(source.slice(i))
    if (numberMatch && numberMatch.index === 0) {
      const text = numberMatch[0]
      const next = source[i + text.length]
      // ZSim 的 skill_tag 常以 CID 开头（如 1381_E_A）。只有完整 token 是数值才消费数值，
      // 否则交给下面的 bare word；不能吃掉 1381 后把 _E_A 当多余 token。
      if (next === undefined || /[\s()!<>=]/.test(next)) {
        const value = Number(text)
        if (!Number.isFinite(value)) throw syntaxError(line, '数值不是有限数：' + text)
        out.push({ kind: 'literal', text, value })
        i += text.length
        continue
      }
    }
    const start = i
    while (i < source.length && !/[\s()!<>=]/.test(source[i]!)) i++
    const text = source.slice(start, i)
    if (!text) throw syntaxError(line, '无法识别字符 ' + ch)
    const keyword = text.toLowerCase()
    if (keyword === 'and' || keyword === 'or' || keyword === 'not') {
      out.push({ kind: keyword, text })
    } else {
      out.push({ kind: 'word', text })
    }
  }
  out.push({ kind: 'end', text: '' })
  return out
}

function literalOf(token: Token, line: number): AplPrimitive {
  if (token.kind === 'literal') return token.value ?? null
  if (token.kind !== 'word') throw syntaxError(line, '比较符右侧必须是字符串、数值、布尔或 null')
  const keyword = token.text.toLowerCase()
  if (keyword === 'true') return true
  if (keyword === 'false') return false
  if (keyword === 'null') return null
  return token.text
}

class ExpressionParser {
  private index = 0

  constructor(private readonly tokens: Token[], private readonly line: number) {}

  parse(): AplNode {
    const root = this.parseOr()
    if (this.peek().kind !== 'end') throw syntaxError(this.line, '多余 token：' + this.peek().text)
    return root
  }

  private peek(): Token { return this.tokens[this.index]! }

  private take(): Token { return this.tokens[this.index++]! }

  private parseOr(): AplNode {
    const children = [this.parseAnd()]
    while (this.peek().kind === 'or') {
      this.take()
      children.push(this.parseAnd())
    }
    return children.length === 1 ? children[0]! : { kind: 'or', children }
  }

  private parseAnd(): AplNode {
    const children = [this.parseUnary()]
    while (this.peek().kind === 'and') {
      this.take()
      children.push(this.parseUnary())
    }
    return children.length === 1 ? children[0]! : { kind: 'and', children }
  }

  private parseUnary(): AplNode {
    if (this.peek().kind === 'not') {
      this.take()
      return { kind: 'not', child: this.parseUnary() }
    }
    if (this.peek().kind === 'left') {
      this.take()
      const child = this.parseOr()
      if (this.peek().kind !== 'right') throw syntaxError(this.line, '缺少右括号')
      this.take()
      return child
    }
    return this.parseComparison()
  }

  private parseComparison(): AplNode {
    const path = this.take()
    if (path.kind !== 'word') throw syntaxError(this.line, '条件必须以状态 path 开头，实际为 ' + path.text)
    if (this.peek().kind !== 'operator') {
      return { kind: 'compare', path: path.text, operator: null, literal: true, text: path.text }
    }
    const operator = this.take().text as BinaryOperator
    const literalToken = this.take()
    const literal = literalOf(literalToken, this.line)
    const literalText = literalToken.kind === 'word' && typeof literal === 'string'
      ? JSON.stringify(literal)
      : literalToken.text
    return {
      kind: 'compare',
      path: path.text,
      operator,
      literal,
      text: path.text + operator + literalText,
    }
  }
}

export function compileApl(source: string): CompiledApl {
  const rules: CompiledAplRule[] = []
  const lines = source.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1
    const clean = stripComment(lines[i]!).trim()
    if (!clean) continue
    const parts = clean.split('|')
    if (parts.length > 2) throw syntaxError(line, '每条规则最多一个 |；多个条件请写 and/or')
    const moveId = parts[0]!.trim()
    if (!/^[A-Za-z0-9_.:-]+$/.test(moveId)) throw syntaxError(line, '非法 moveId：' + moveId)
    const expression = parts[1]?.trim() ?? ''
    const root = expression ? new ExpressionParser(tokenize(expression, line), line).parse() : null
    rules.push({ moveId, line, source: clean, root })
  }
  return { rules }
}

function readPath(state: AplState, path: string, line: number): AplPrimitive {
  if (!Object.prototype.hasOwnProperty.call(state, path)) {
    throw syntaxError(line, '未知状态字段 ' + JSON.stringify(path))
  }
  return state[path]!
}

function compareValues(
  value: AplPrimitive,
  operator: BinaryOperator | null,
  literal: AplPrimitive,
  line: number,
  path: string,
): boolean {
  if (operator === null) {
    if (typeof value !== 'boolean') throw syntaxError(line, '裸条件 ' + path + ' 必须是 boolean')
    return value
  }
  if (operator === '==') return value === literal
  if (operator === '!=') return value !== literal
  if (typeof value !== 'number' || typeof literal !== 'number'
    || !Number.isFinite(value) || !Number.isFinite(literal)) {
    throw syntaxError(line, '大小比较 ' + path + ' 两侧都必须是有限 number')
  }
  if (operator === '>=') return value >= literal
  if (operator === '<=') return value <= literal
  if (operator === '>') return value > literal
  return value < literal
}

function evaluateNode(
  node: AplNode,
  state: AplState,
  line: number,
  trace: AplConditionTrace[],
): boolean {
  if (node.kind === 'not') return !evaluateNode(node.child, state, line, trace)
  if (node.kind === 'and' || node.kind === 'or') {
    for (const child of node.children) {
      const passed = evaluateNode(child, state, line, trace)
      if (node.kind === 'and' && !passed) return false
      if (node.kind === 'or' && passed) return true
    }
    return node.kind === 'and'
  }
  const value = readPath(state, node.path, line)
  const passed = compareValues(value, node.operator, node.literal, line, node.path)
  trace.push({ expression: node.text, value, passed })
  return passed
}

export function selectAplAction(compiled: CompiledApl, state: AplState): AplSelectionResult {
  const trace: AplRuleTrace[] = []
  for (const rule of compiled.rules) {
    const conditions: AplConditionTrace[] = []
    const matched = rule.root === null || evaluateNode(rule.root, state, rule.line, conditions)
    trace.push({ moveId: rule.moveId, line: rule.line, matched, conditions })
    if (matched) return { selected: { moveId: rule.moveId, line: rule.line }, trace }
  }
  return { selected: null, trace }
}
