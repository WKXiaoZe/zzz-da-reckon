/**
 * APL 与动作执行器之间的适配层。
 *
 * 外部依据：gcsim pkg/simulation/run.go L205–331（commit cc504297）：
 * evaluator 给出动作，simulation 另做 ready check；wait 后重新求值，不能执行过期选择。
 * https://github.com/genshinsim/gcsim/blob/cc504297b85e86172a4744a94ef55522bed2644f/pkg/simulation/run.go#L205-L331
 *
 * 本模块不定义“可执行”的游戏语义。角色、换场、动画、资源与帧推进全部由 driver 决定；
 * 第一条条件命中但 not-ready 时等待，而不是静默降级到较低优先级动作。
 */
import {
  selectAplAction,
  type AplRuleTrace,
  type AplState,
  type CompiledApl,
} from '@/core/apl'

export interface AplSelectedAction {
  moveId: string
  line: number
}

export type AplExecutionStep =
  | { kind: 'none', selected: null, trace: AplRuleTrace[] }
  | { kind: 'wait' | 'ready', selected: AplSelectedAction, trace: AplRuleTrace[] }

/** 单步纯判断：条件选择与 ready check 分离，便于引擎和测试共用同一 seam。 */
export function resolveAplExecutionStep(
  compiled: CompiledApl,
  state: AplState,
  canExecute: (moveId: string) => boolean,
): AplExecutionStep {
  const result = selectAplAction(compiled, state)
  if (!result.selected) return { kind: 'none', selected: null, trace: result.trace }
  const selected = result.selected
  return {
    kind: canExecute(selected.moveId) ? 'ready' : 'wait',
    selected,
    trace: result.trace,
  }
}

export interface AplExecutionDriver {
  /** 每轮必须返回当前新快照；wait/execute 后可由 driver 改变。 */
  readState: () => AplState
  /** 动作资源、角色、动画等全部合法性；非法语义（如未 swap）应由实现大声 throw。 */
  canExecute: (moveId: string) => boolean
  /** 推进到下一次可重新评估的时间点，不允许在这里偷偷换 APL。 */
  wait: () => void | Promise<void>
  execute: (moveId: string) => void | Promise<void>
  isFinished: () => boolean
}

export interface AplRunOptions {
  maxWaits?: number
  maxActions?: number
}

export interface AplRunResult {
  status: 'finished' | 'no-action'
  actions: AplSelectedAction[]
  waits: number
  lastTrace: AplRuleTrace[]
}

function positiveLimit(value: number | undefined, fallback: number, name: string): number {
  const out = value ?? fallback
  if (!Number.isInteger(out) || out < 1) throw new RangeError(name + ' 必须是正整数')
  return out
}

/** 同步 evaluator 与执行器交替运行；每次 wait 后都重新 readState + 选规则 + ready check。 */
export async function runApl(
  compiled: CompiledApl,
  driver: AplExecutionDriver,
  options: AplRunOptions = {},
): Promise<AplRunResult> {
  const maxWaits = positiveLimit(options.maxWaits, 1000, 'maxWaits')
  const maxActions = positiveLimit(options.maxActions, 1000, 'maxActions')
  const actions: AplSelectedAction[] = []
  let waits = 0
  let lastTrace: AplRuleTrace[] = []

  for (;;) {
    if (driver.isFinished()) return { status: 'finished', actions, waits, lastTrace }
    const step = resolveAplExecutionStep(compiled, driver.readState(), driver.canExecute)
    lastTrace = step.trace
    if (step.kind === 'none') return { status: 'no-action', actions, waits, lastTrace }
    if (step.kind === 'wait') {
      if (waits >= maxWaits) {
        throw new Error('APL wait 超过 ' + maxWaits + ' 次：' + step.selected.moveId + '（第 ' + step.selected.line + ' 行）')
      }
      await driver.wait()
      waits++
      continue
    }
    if (actions.length >= maxActions) {
      throw new Error('APL action 超过 ' + maxActions + ' 次：' + step.selected.moveId + '（第 ' + step.selected.line + ' 行）')
    }
    await driver.execute(step.selected.moveId)
    actions.push(step.selected)
  }
}
