/**
 * 时间留白棘轮（仅 optIn 显式对拍）。基线无关的绝对不变量与留白分解恒等式
 * 已由 `timeLedgerInvariants.test.ts` 在 core / fast / full 执行；本文件只保留两条基线依赖判据。
 *
 * 默认环为什么必须保留吸引盆护栏：本引擎是 `平A时间→回能→次数→必要时间→可分配时间→平A时间`
 * 的耦合离散系统，**任何**对收敛动力学的改动（折叠语义、回填、封顶、松弛）都可能把某支队伍
 * 从"能失衡"推进 `stunCount=0` 的吸引盆——实测 2026-09-05 一次会话里连撞 5 次（欠打回填门槛
 * 降到 5s、折叠阻尼松弛、pass0 保留旧语义…全都让 `runArchiveDeploy` 那支队失衡 116k→9.5k）。
 * 当时没有任何测试会因此变红，只有人肉跑全量才发现；而基线是 **124 队 stunCount 全 >0、
 * outerExit 无 maxIter**，所以这条断言零例外、零额外耗时（复用同一次扫描）。
 *
 * **覆盖边界（别高估它）**：本护栏只扫预设库。实测把回填门槛降到 1s 会让部署样本
 * （星见雅/南宫羽/柚叶 对基塔布鲁 690431 期）失衡 116k→0，而**这条断言不红**——那支队不在
 * 预设库里，抓到它的是 `runArchiveDeploy.test.ts`。改收敛动力学后仍要跑全量，不要只信这里。
 *
 * 背景：`convergence.timeBudgetIdleSeconds` 与「预算 − 物化前台净占用」的留白此前**零测试引用**，
 * 而 `timeBudgetConverged=true` / `residual=0` 会让「账本虚高 93.7s、动作只打 86s」看起来完全健康。
 * 本文件按预设库逐队跑真实资源池，把留白与超预算钉进 `timeFillRatchet.baseline.json`：
 * - **存量冻结、只拦新增/变差**（与 check-guards 的 useResourceCalc agentId 棘轮同一手法）；
 * - 修好之后跑 `TIME_RATCHET_UPDATE=1 npx vitest run src/composables/__tests__/timeFillRatchet.test.ts`
 *   重生成基线（diff 即「这次改动买回多少秒」的度量）；
 * - 新预设没有基线条目 → 红，逼你显式认领（而不是悄悄引入新的留白）；
 * - **基线自洽（零容差，双向）**：棘轮是**单向**的（只拦变差）⇒ 单独用它会漏掉
 *   「改了读数却没重生成基线」这类提交（实测 `70d7dc0` 改 2 队读数、未重生成，`npm run verify`
 *   全绿、潜伏 2 天跨 3 个提交）。故以独立断言按 `measure() == baseline` **零容差**比对，
 *   把「基线 = 现实的真快照」也变成判据。**零额外耗时**：复用上面同一次扫描的 cache；
 *   覆盖**全量正式预设**而非抽样（子集 ⊂ 全集，同价）。
 *
 * 口径：队伍用**手动队默认**（`config.setAgent` → 角色专属默认 > 正反馈排除 > 职业基准），
 * 不套预设的 interactions/命座——本护栏量的是引擎时间系统，不是预设保真度。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import { setupHarness } from '@/test/harness'
import { useConfigStore } from '@/stores/config'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { visibleTeamPresets } from '@/data/teamPresets'
import { buildTeamTimeSummary } from '@/composables/teamTimeSummary'

const BASELINE_FILE = new URL('./timeFillRatchet.baseline.json', import.meta.url)
/** 容差：量化（floor 次数）残差 ~1s 属引擎既有口径（坑12/19），不追求精确 0 */
const TOLERANCE = 1.0

interface RatchetEntry { slack: number; over: number; stun: number; outerExit: string }

type RatchetBaseline = Record<string, RatchetEntry>

const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as RatchetBaseline

/** 逐队跑一遍真实资源池：量留白（打不满）与超预算（打太多）。 */
async function measure(team: string[]): Promise<RatchetEntry> {
  await setupHarness(['', '', ''])
  const config = useConfigStore()
  for (let i = 0; i < 3; i++) config.setAgent(i, team[i])
  const calc = useResourceCalc()
  const rr = calc.resourceResult.value
  expect(rr, `队伍 ${team.join('/')} 资源池未产出结果`).toBeTruthy()
  const t = buildTeamTimeSummary({
    rr: rr!, battleTime: rr!.totalTime,
    invincibleTime: config.enemy.invincibleTime ?? 0,
    nameOf: (_a, slot) => `槽${slot}`,
  })
  // 保留一位小数：浮点末位不参与棘轮（同配置两次全新计算逐位一致由 determinism.test 管）
  return {
    slack: Math.round(Math.max(0, t.slack) * 10) / 10,
    over: Math.round(Math.max(0, -t.slack) * 10) / 10,
    stun: calc.stunPoolResult.value?.stunCount ?? 0,
    outerExit: rr!.convergence?.outerExit ?? '—',
  }
}

/**
 * `相对棘轮` 与基线比，会因**别人的**数据/面板改动而红（实测：并行会话改驱动盘 catalog
 * → 猫又/琉音两队留白 0.8→2.3s）。这时最省事的"变绿"是重生成基线，而那会把别人的数值
 * 漂移悄悄吸收进你的提交 —— 所以失败信息要求先做 A/B 归因，并提供显式跳过开关
 * （`SKIP_TIME_RATCHET=1`）：赶时间的人应该跳过它，而不是改基线。
 */
describe('时间留白棘轮（基线依赖）', () => {
  // ⚠ beta 快照预设（成员含 `<id>v<n>`，如 sunbringer-v1-*）**不进棘轮**：它们「关」时根本不露出，且在
  // 无 beta 的判据环境里会被压缩成残缺队 ⇒ 量出来的留白不是产品行为（用户 2026-11-01「关着只显示正式角色」）。
  // 硬 bake 进基线 = 把假数钉死；正式角色集 = visibleTeamPresets(false)。
  const presets = visibleTeamPresets(false).filter(p => Array.isArray(p.team) && p.team.length === 3)
  // 一次扫描喂两条基线断言（否则全预设要跑多遍，显式对拍时间翻倍）
  let cache: Record<string, RatchetEntry> | null = null
  async function measureAll() {
    if (cache) return cache
    const out: Record<string, RatchetEntry> = {}
    for (const p of presets) out[p.id] = await measure(p.team)
    cache = out
    return out
  }

  it.runIf(process.env.SKIP_TIME_RATCHET !== '1')(
    '相对棘轮：每队留白/超预算不超过基线（存量冻结、只拦变差）', async () => {
    const measured = await measureAll()
    const regressions: string[] = []
    const missing: string[] = []
    for (const p of presets) {
      const key = p.id
      const e = measured[key]
      const b = baseline[key]
      if (!b) { missing.push(`${key} 留白=${e.slack}s 超预算=${e.over}s`); continue }
      if (e.slack > b.slack + TOLERANCE) regressions.push(`${key} 留白 ${b.slack}s → ${e.slack}s`)
      if (e.over > b.over + TOLERANCE) regressions.push(`${key} 超预算 ${b.over}s → ${e.over}s`)
    }
    if (process.env.TIME_RATCHET_UPDATE === '1') {
      const header = { _note: '时间留白棘轮基线（秒）。重生成：TIME_RATCHET_UPDATE=1 npx vitest run src/composables/__tests__/timeFillRatchet.test.ts —— 重生成前必须先 A/B 归因（见测试头注释）', _tolerance: TOLERANCE }
      const sorted = Object.fromEntries(Object.entries(measured).sort((a, b) => a[0].localeCompare(b[0])))
      writeFileSync(BASELINE_FILE, JSON.stringify({ ...header, ...sorted }, null, 1) + '\n', 'utf8')
      console.log(`基线已重生成：${Object.keys(sorted).length} 队，留白合计 ${Object.values(measured).reduce((a, x) => a + x.slack, 0).toFixed(0)}s`)
      return
    }
    expect(missing, `新预设缺基线条目（跑 TIME_RATCHET_UPDATE=1 认领）:\n${missing.join('\n')}`).toEqual([])
    expect(regressions, [
      '时间留白变差。**先归因，别急着重生成基线**：',
      '  1) `git stash` 你的改动后重跑本文件 —— 仍红 = 不是你的改动（多半是别人的 catalog/',
      '     面板数据改动，应交给那条改动去认领基线）；变绿 = 是你的改动。',
      '  2) 确属你的有意改动才重生成，并在提交说明里写清每队 delta。',
      '  3) 赶时间用 SKIP_TIME_RATCHET=1 跳过本条（默认环绝对不变量不受此开关影响），**不要改基线**。',
      ...regressions.map(r => '  · ' + r),
    ].join('\n')).toEqual([])
  }, 600_000)

  /**
   * **基线自洽（零容差、双向）**。
   *
   * 为什么需要它（结构性缺口，非理论担忧）：上面那条棘轮是**单向**的 —— 只在
   * `实测 > 基线 + TOLERANCE` 时红。于是「改了引擎读数、却没重生成基线」的提交：
   *   · 变好（读数下降）⇒ 差值再大也不红；
   *   · 变差但落在 1.0s 容差内 ⇒ 也不红。
   * 实测 `70d7dc0` 就是这么过的（改 2 队读数、未重生成，`npm run verify` 全绿，
   * 潜伏 2 天、跨 3 个提交才被下一次滚动重生成的 diff 偶然暴露）—— 而那个 diff 本身没有判据。
   *
   * 本断言把「基线 == 现实」变成判据：**零容差**比对（容差会让缺口原样复活），
   * 且检查基线里**存着却从未被比较过**的 `stun` / `outerExit`（棘轮只读 slack/over）。
   *
   * **成本 = 零**：复用 `measureAll()` 的同一次 cache；**覆盖全量正式预设**，
   * 不做抽样 —— 抽样只会更省不了时间（每个 `measure()` 都要重跑一次 180s 收敛，
   * 而整轮扫描本就被上面两条断言跑满），却会留下「没被抽样到的队」这个新缺口。
   *
   * ⚠ 与棘轮的分工：**棘轮拦「变差」，本断言拦「基线漂移」**。红了先归因再重生成，
   * 别把本条当成"重生成就好"的信号（那正是它要拦的动作）。
   *
   * @fact engine:guards/基线自洽 口径: 时间留白棘轮是**单向**判据（只拦「变差」）⇒ 必须配一条**零容差双向**自洽断言补对侧（棘轮拦变差、自洽拦基线漂移）；两侧缺一，则「改读数不重生成」类提交可全绿（容差一加缺口即原样复活） | 据 实测@2026-09-20（`70d7dc0` 改 2 队读数未重生成、`npm run verify` 全绿、潜伏 2 天跨 3 提交）·复核@2026-09-25·复核@2026-12-02 | 验 src/composables/__tests__/timeFillRatchet.test.ts | 锚 src/composables/__tests__/timeFillRatchet.test.ts#基线自洽：逐队 measure() | 信 确认
   * ⟳复核: 引擎量化地板/`TOLERANCE` 口径变更时，确认本断言仍为零容差且覆盖全量正式预设 | 到期 2026-12-31
   */
  it('基线自洽：逐队 measure() 与基线**零容差**双向一致（拦「改读数不重生成」）', async () => {
    // ⚠ 必须**重读磁盘**：`TIME_RATCHET_UPDATE=1` 时上一条已把新基线写回文件，
    // 而模块顶部的 `baseline` const 是 import 期读的（陈旧）⇒ 用陈旧副本比会假红。
    const fresh = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as RatchetBaseline
    const measured = await measureAll()
    const drift: string[] = []
    for (const p of presets) {
      const m = measured[p.id]
      const b = fresh[p.id]
      if (!b) { drift.push(`${p.id} 实测有、基线缺条目（跑 TIME_RATCHET_UPDATE=1 认领）`); continue }
      // 逐字段零容差。数值字段用 !== 而非 > ：**双向**都算漂移。
      if (m.slack !== b.slack) drift.push(`${p.id} slack 基线 ${b.slack} ≠ 实测 ${m.slack}`)
      if (m.over !== b.over) drift.push(`${p.id} over 基线 ${b.over} ≠ 实测 ${m.over}`)
      if (m.stun !== b.stun) drift.push(`${p.id} stun 基线 ${b.stun} ≠ 实测 ${m.stun}`)
      if (m.outerExit !== b.outerExit) drift.push(`${p.id} outerExit 基线 ${b.outerExit} ≠ 实测 ${m.outerExit}`)
    }
    for (const k of Object.keys(fresh)) {
      if (k.startsWith('_')) continue
      if (!(k in measured)) drift.push(`${k} 基线有、本次未采集（预设被删/改名？基线条目已陈旧）`)
    }
    expect(drift, [
      `基线与现实不符（零容差）—— 共 ${drift.length} 条：`,
      '  这说明**基线没跟上读数**，而不是"读数变差了"（变差归上面那条棘轮管）。两种可能：',
      '  1) 你改了引擎/数据却**没重生成基线** ⇒ 确认 delta 属你所有后重生成：',
      '     `TIME_RATCHET_UPDATE=1 npx vitest run src/composables/__tests__/timeFillRatchet.test.ts`',
      '     并在提交说明里逐队写明 delta 与归因（规则 10）。',
      '  2) 不是你的改动（别人的 catalog/面板改动漂到你头上）⇒ 交给那条改动认领，别替它重生成。',
      '  ⚠ 不许为了变绿改本断言或加回容差 —— 容差一加，这个缺口就原样复活。',
      ...drift.map(d => '  · ' + d),
    ].join('\n')).toEqual([])
  }, 600_000)
})
