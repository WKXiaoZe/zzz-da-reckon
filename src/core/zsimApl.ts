/**
 * ZSim 社区 APL 的严格导入器。
 *
 * 外部格式依据：ZSim commit e248e9f 的 APLUnit 与 zsim/data/APLData 实例。
 * https://github.com/ZZZSimulator/ZSim/tree/e248e9f149a6b889290579d8e673e132be9bde31/zsim/data/APLData
 * 仅复用格式，不复制角色动作、条件实现或默认配置。skill_tag → moveId 必须由调用方裁决。
 */
import { compileApl, type CompiledApl } from '@/core/apl'

export interface ZSimAplAction {
  cid: string
  actionType: string
  skillTag: string
  /** 原始 TOML / logic 文本的 1-based 行号 */
  line: number
}

export type ZSimActionResolver = (action: ZSimAplAction) => string | null | undefined

export interface ZSimAplBinding extends ZSimAplAction {
  moveId: string
  /** 第三个 | 后的原始条件段，保持顺序；空数组 = 无条件 */
  conditions: string[]
}

export interface ZSimAplCompilation {
  compiled: CompiledApl
  /** 与 compiled.rules 一一对应 */
  bindings: ZSimAplBinding[]
}

function fail(line: number | null, message: string): never {
  throw new Error((line === null ? 'ZSim APL：' : 'ZSim APL 第 ' + line + ' 行：') + message)
}

/** 支持 raw logic 与社区 TOML 的 [apl_logic] logic = 三引号字符串；不是通用 TOML 解析器。 */
function extractLogic(source: string): { logic: string, lineOffset: number, physicalLine: number | null } {
  const section = source.indexOf('[apl_logic]')
  if (section < 0) {
    if (source.includes('[general]') || source.includes('[characters]')) {
      fail(null, 'TOML 缺少 [apl_logic]')
    }
    return { logic: source, lineOffset: 0, physicalLine: null }
  }
  const tail = source.slice(section)
  const match = /^logic\s*=\s*"""([\s\S]*?)"""/m.exec(tail)
  if (match) {
    const triple = match[0].indexOf('"""')
    const captureStart = section + match.index + triple + 3
    const lineOffset = (source.slice(0, captureStart).match(/\n/g) ?? []).length
    return { logic: match[1]!, lineOffset, physicalLine: null }
  }
  // 另一批社区文件把 logic 存成单行 basic string（JSON 兼容 \r\n 转义）。
  const basic = /^logic\s*=\s*("(?:\\.|[^"\\\r\n])*")\s*$/m.exec(tail)
  if (!basic) fail(null, '[apl_logic] 缺少三引号或双引号 logic 字符串')
  const physicalLine = (source.slice(0, section + basic.index).match(/\n/g) ?? []).length + 1
  let logic: string
  try {
    logic = JSON.parse(basic[1]!) as string
  } catch (error) {
    fail(physicalLine, 'logic 双引号字符串转义不受支持：' + (error instanceof Error ? error.message : String(error)))
  }
  return { logic, lineOffset: 0, physicalLine }
}

/** type.target:stat → type.target.stat；仅转换比较式左值，右值 None 另转 null。 */
function convertCondition(condition: string, line: number): string {
  const converted = condition.replace(
    /(\b(?:status|attribute|buff|action|special))\.([^\s()!<>=:]+):([^\s()!<>=]+?)(?=\s*(?:>=|<=|==|!=|>|<))/gu,
    '$1.$2.$3',
  ).replace(/\bNone\b/g, 'null')
  // 任何残留 type.target:stat 都说明机械转换失败，不能把它当普通 state path 静默放过。
  if (/[^\s()!<>=]+\.[^\s()!<>=:]+:/u.test(converted)) {
    fail(line, '无法转换条件：' + condition)
  }
  return converted
}

export function compileZSimApl(source: string, resolveAction: ZSimActionResolver): ZSimAplCompilation {
  const { logic, lineOffset, physicalLine } = extractLogic(source)
  const bindings: ZSimAplBinding[] = []
  const convertedLines = logic.split(/\r?\n/).map((rawLine, index) => {
    const line = physicalLine ?? index + 1 + lineOffset
    const text = rawLine.split('#', 1)[0]!.trim()
    if (!text) return ''
    const parts = text.split('|').map(part => part.trim())
    if (parts.length < 3 || !parts[0] || !parts[1] || !parts[2]) {
      fail(line, '应为 CID|action_type|skill_tag[|condition…]')
    }
    const [cid, actionType, skillTag, ...conditions] = parts as [string, string, string, ...string[]]
    if (!/^\d{4}$/.test(cid)) fail(line, 'CID 必须是四位数字：' + cid)
    const action = { cid, actionType, skillTag, line }
    const moveId = resolveAction(action)
    if (!moveId) fail(line, '未映射动作：' + cid + ' / ' + actionType + ' / ' + skillTag)
    bindings.push({ ...action, moveId, conditions })
    if (conditions.length === 0) return moveId
    // ZSim APLUnit 对多个 | 条件使用 and 连接；保持原有 and/or 优先级，不擅自加括号。
    const expression = conditions.map(condition => convertCondition(condition, line)).join(' and ')
    return moveId + ' | ' + expression
  })
  // 保留 TOML 原行号：capture 前面的换行原样补回，compileApl 的行号即可定位社区文件。
  const padded = physicalLine === null ? '\n'.repeat(lineOffset) + convertedLines.join('\n') : convertedLines.join('\n')
  let compiled: CompiledApl
  try {
    compiled = compileApl(padded)
  } catch (error) {
    if (error instanceof Error) {
      const message = error.message.replace(/^APL 第 (\d+) 行：/, (_whole, expanded: string) =>
        physicalLine === null
          ? 'ZSim APL 第 ' + expanded + ' 行：'
          : 'ZSim APL 第 ' + physicalLine + ' 行（展开 logic 第 ' + expanded + ' 行）：')
      throw new Error(message, { cause: error })
    }
    throw error
  }
  if (physicalLine !== null) {
    for (const rule of compiled.rules) rule.line = physicalLine
  }
  if (compiled.rules.length !== bindings.length) {
    fail(null, '内部行数不一致：规则 ' + compiled.rules.length + ' / 绑定 ' + bindings.length)
  }
  return { compiled, bindings }
}
