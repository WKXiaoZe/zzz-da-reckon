/**
 * **全部角色**自动护栏（扩展性护栏，2026-09-23）——catalog 枚举，**新角色零配置纳入**：
 *
 * ① 重算幂等：同配置强制重算两次结果逐位相同。模块钩子若改写缓存对象（面板/行/cfg）会在这里红。
 *    首例实锤：佩洛伊斯耀斑在 transformSkillExecutions 里 += 缓存面板，单次 +640% 且逐次累加（已修）。
 * ② 行物化快路径开/关逐位相同。两条快路径（`core/resource/rowBuild.ts`）依赖**角色模块的写法**：
 * - `feasibleRows` 单次 `iterate` 内单槽记忆：要求模块不在物化期间改写行、不跨调用改写 cfg；
 * - `materializeRows` 对模块新增的 cfg 缓存键置 undefined（不 delete）：要求没人用 `in`/`hasOwnProperty`
 *   区分「键不存在」与「值为 undefined」。
 * 每人 × 命座 0/6 × 交互加码，比较完整 resourceResult + 伤害。红了 = 模块打破前提：修模块写法，别关快路径。
 * ①② 由本文件全角色诊断命令验证；③ 的历史无关检查已独立于 `agentHistoryGuards.test.ts`，按变更角色运行，另有显式全量入口。
 * 结果漂移检查「写了缓存却恰好没漂」的残余风险，由运行期深冻结兜底（`resourceCalc/freezeCached.ts`）。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { setCalcOutputMemoEnabled } from '@/composables/resourceCalc/calcOutputMemo'
import { setRowFastPathsEnabled } from '@/core/resource/rowBuild'

const catalogData = JSON.parse(readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'))
const agentIds: string[] = (catalogData.agents ?? []).map((a: { id: number | string }) => String(a.id))
const scopedGuardIds: string[] | null = process.env.AGENT_GUARD_AGENT_IDS
  ? JSON.parse(process.env.AGENT_GUARD_AGENT_IDS)
  : null
// 直接跑本文件 = 全 catalog；只有 npm 脚本显式给 scope 时才收窄（无 scope 不跳过）。
const fullDiagnostic = process.env.AGENT_GUARD_FULL === '1' || scopedGuardIds === null
const requestedGuardIds: string[] = fullDiagnostic ? agentIds : scopedGuardIds
const guardAgentIds = [...new Set(requestedGuardIds)].filter(id => agentIds.includes(id)).sort()

const enc = (v: unknown) => JSON.stringify(v, (_k, x) =>
  typeof x === 'number' ? (Number.isNaN(x) ? '#NaN' : !Number.isFinite(x) ? `#${x}` : Object.is(x, -0) ? '#-0' : x) : x)

describe(`角色诊断（${guardAgentIds.length}/${agentIds.length} 角色 × 命座 0/6 × 交互加码）`, () => {
  it('重算幂等 + 行物化快路径开/关逐位相同', async () => {
    const { config } = await setupHarness([{ agentId: guardAgentIds[0]! }])
    const calc = useResourceCalc()
    setCalcOutputMemoEnabled(false)
    const read = () => `${calc.teamTotalDamage.value}|${enc(calc.resourceResult.value)}`
    const arm = (on: boolean) => {
      setRowFastPathsEnabled(on)
      const base = read()
      const pc = config.team[0]!.parryCount, dc = config.team[0]!.dodgeCounterCount
      config.team[0]!.parryCount = (pc ?? 0) + 25
      config.team[0]!.dodgeCounterCount = (dc ?? 0) + 25
      const heavy = read()
      config.team[0]!.parryCount = pc
      config.team[0]!.dodgeCounterCount = dc
      return `${base}#${heavy}`
    }
    const notIdempotent: string[] = []
    const fastPathDiff: string[] = []
    try {
      for (const agentId of guardAgentIds) {
        config.setAgent(0, agentId)
        for (const c of [0, 6]) {
          config.setCinemaLevel(0, c)
          const on1 = arm(true)
          const on2 = arm(true)
          if (on1 !== on2) notIdempotent.push(`${agentId} c${c}`)
          else if (arm(false) !== on1) fastPathDiff.push(`${agentId} c${c}`)
        }
      }
    } finally {
      setRowFastPathsEnabled(true)
      setCalcOutputMemoEnabled(true)
    }
    expect(notIdempotent, `同配置重算结果漂移（模块钩子改写了缓存对象）：${notIdempotent.join(', ')}`).toEqual([])
    expect(fastPathDiff, `快路径开/关结果不同（模块打破了 rowBuild.ts 快路径前提）：${fastPathDiff.join(', ')}`).toEqual([])
  }, 600_000)

})
