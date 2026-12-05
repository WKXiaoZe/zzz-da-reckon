/**
 * 时间账跨路径不变量（护栏）—— 2026-09-08「同一物理量被拆成几份分别叠加」审计的机器判据。
 *
 * 背景：资源卡的时间、引擎的账本、物化执行行、赠送行（诺姆赠链/琉音赠大，装配后追加）分属不同代码路径。
 * 用户实测「诺姆入队后主C时间 = 180s + 诺姆连携秒数」就是这条链上的一次漂移；125 队审计（修复前）
 * 同类违反 49 条（最大差 -14.24s），修复后 0 条。
 *
 * 本测试对**全预设库**断言三条跨路径恒等式（每条都是「同一个量只能有一个口径」）：
 *  ① 展示不变量：`frontlineTime + backstageTime = 战斗时间`（逐槽）——资源卡「总计」恒等于战斗时间；
 *  ② 展示 = 行：`frontlineTime = Σ前台执行行 totalTime`（逐槽）——展示口径由**最终行**派生
 *     （`normalizeDisplayTime`），装配后追加的赠送行也在此计入；
 *  ③ 行 ≤ 账本：`Σ前台执行行 ≤ necessaryTime + basicAttackTime`（逐槽）——物化不得超账本
 *     （赠送行的时间已在账本内预留，见 ENGINE_PIPELINE_GUIDE 坑 28）。
 *
 * 第二条测试承接原 `timeFillRatchet` 的绝对判据：留白/超预算上限、失衡非零、外层不耗尽、
 * 留白四项分解闭合。它们从不依赖基线，不应随快照文件一起只在 opt-in 环运行。
 * 数值仍可能与历史不同；这里只判「现在是否自洽/可用」。
 */
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useConfigStore } from '@/stores/config'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { teamPresets, visibleTeamPresets } from '@/data/teamPresets'
import { isFrontlineExecution } from '@/types/resource'
import { buildTeamTimeSummary } from '@/composables/teamTimeSummary'
import { timeTeamInvariantViolations } from '@/test/timeLedgerGuards'

/** 量化残差容差（秒）：与坑 12/19 同口径，不追求精确 0 */
const TOL = 0.05

describe('时间账跨路径不变量（全预设库）', () => {
  it('展示 = 行 = 账本：前台+后台=战斗时间、前台=Σ行、行≤账本', async () => {
    const { catalog } = await setupHarness(['', '', ''])
    await catalog.loadBuildRecommendations()
    const config = useConfigStore()
    const calc = useResourceCalc()
    const presets = teamPresets.filter(p => Array.isArray(p.team) && p.team.length === 3)
    const bad: string[] = []

    for (const p of presets) {
      for (let i = 0; i < 3; i++) config.setAgent(i, p.team[i])
      config.applyTeamPreset(p.team as [string, string, string])
      const rr = calc.resourceResult.value
      if (!rr) { bad.push(`${p.id}: 无结果`); continue }
      for (const c of rr.characters) {
        const front = c.timeAllocation.frontlineTime ?? 0
        const back = c.timeAllocation.backstageTime ?? 0
        const rows = (c.executions ?? []).reduce(
          (s, e) => s + (isFrontlineExecution(e) ? (e.totalTime ?? 0) : 0), 0)
        const ledger = (c.timeAllocation.necessaryTime ?? 0) + (c.timeAllocation.basicAttackTime ?? 0)
        if (Math.abs(front + back - rr.totalTime) > TOL) {
          bad.push(`${p.id} 槽${c.slot}(${c.agentId})：前台 ${front.toFixed(2)} + 后台 ${back.toFixed(2)} ≠ 战斗时间 ${rr.totalTime}`)
        }
        if (Math.abs(front - rows) > TOL) {
          bad.push(`${p.id} 槽${c.slot}(${c.agentId})：展示前台 ${front.toFixed(2)} ≠ 物化行 ${rows.toFixed(2)}（差 ${(front - rows).toFixed(2)}）`)
        }
        if (rows > ledger + TOL) {
          bad.push(`${p.id} 槽${c.slot}(${c.agentId})：物化行 ${rows.toFixed(2)} > 账本 ${ledger.toFixed(2)}（超 ${(rows - ledger).toFixed(2)}）`)
        }
      }
      // ④ 赠行单一口径（2026-09-10，阶段1 ②）：账本侧预留 == 装配侧赠行时间。
      // 两边各推一次计数就会漂（轴模式正是漂了才需要 probeExcludedTeam 排除，见坑19①）；
      // 轴模式按口径不预留（赠行时间由轴窗口/carve 承担），故只查非轴队。
      // 复用本扫描，零额外计算。
      if (calc.stackTraversalResult.value == null) {
        const giftSum = rr.characters.reduce((s, c) => s + (c.executions ?? [])
          .reduce((t, e) => t + ((e.source === 'gift' || e.chainGift) ? (e.totalTime ?? 0) : 0), 0), 0)
        const reserved = (rr.ultimateGiftTimeReserved ?? 0) + (rr.chainGiftTimeReserved ?? 0)
        if (giftSum > 0 && Math.abs(giftSum - reserved) > TOL) {
          bad.push(`${p.id}：赠行单一口径破 —— 账本预留 ${reserved.toFixed(3)} ≠ 装配赠行 ${giftSum.toFixed(3)}`)
        }
      }
    }

    expect(bad, `时间账跨路径不变量被破（${bad.length}/${presets.length} 队）：\n${bad.join('\n')}`).toEqual([])
  }, 600_000)

  /**
   * 留白四项分解闭合与绝对数值地板共用本次扫描，分解断言的边际成本为零。
   * 旧文案把 `basicShrink` 挂在留白之下，实测 `auto-1241-1031-1311` 报 117.57s 而留白为 0.00s；
   * 这里只接受 `slackHint` 同源的精确四项分解，不接受历史快照或额外容差。
   *
   * @fact engine:guards/留白四项分解 口径: 结果页留白归因必须是**精确闭合的四项分解** `slack == 账本虚高 + 平A池没打出来 + 池余额 + 合轴抵扣`（零容差、全量正式预设）；**不得**把 `basicShrink`（= basicTotal − 聚合行，含「池物化成模块行」与「池没打出来」两种相反含义）挂到留白之下当「其中」（实测 21 队 shrink>1s 而留白 ≤1s，`auto-1241-1031-1311` 117.57s vs 0.00s） | 据 闸门实测@2026-09-20（104/104 闭合、偏差 5.7e-14；反向注入两项各自独立变红）·复核@2026-09-25·复核@2026-09-30 | 验 src/composables/__tests__/timeLedgerInvariants.test.ts | 锚 src/composables/teamTimeSummary.ts#slackHint | 信 确认
   * ⟳复核: 留白分解项增删 / `ledgerInflation` 或 `basicUnspent` 口径变更时，确认本断言仍零容差闭合、覆盖全量正式预设，且结果页四项与 `slackHint` 同源 | 到期 2026-12-31
   */
  it('绝对数值不变量：语义范围 / 收敛出口 / 留白分解（无历史基线）', async () => {
    // 与原 timeFillRatchet 绝对判据同口径：正式预设、手动队默认配置，不套 interactions/命座。
    const presets = visibleTeamPresets(false).filter(p => Array.isArray(p.team) && p.team.length === 3)
    const bad: string[] = []
    let maxSlack = 0
    let maxOver = 0
    let maxResidual = 0
    let minStun = Number.POSITIVE_INFINITY

    for (const p of presets) {
      await setupHarness(['', '', ''])
      const config = useConfigStore()
      for (let i = 0; i < 3; i++) config.setAgent(i, p.team[i])
      const calc = useResourceCalc()
      const rr = calc.resourceResult.value
      if (!rr) { bad.push(p.id + ' 资源池未产出结果'); continue }
      const t = buildTeamTimeSummary({
        rr,
        battleTime: rr.totalTime,
        invincibleTime: config.enemy.invincibleTime ?? 0,
        nameOf: (_a, slot) => '槽' + slot,
      })
      const stunCount = calc.stunPoolResult.value?.stunCount ?? 0
      const residual = Math.abs(t.slack - (t.ledgerInflation + t.basicUnspent + t.poolResidual + t.comboAlignDeduction))
      maxSlack = Math.max(maxSlack, Math.max(0, t.slack))
      maxOver = Math.max(maxOver, Math.max(0, -t.slack))
      maxResidual = Math.max(maxResidual, residual)
      minStun = Math.min(minStun, stunCount)
      bad.push(...timeTeamInvariantViolations({
        label: p.id,
        damage: calc.teamTotalDamage.value,
        stunCount,
        windowDuration: calc.windowDuration?.value ?? 0,
        outerExit: rr.convergence?.outerExit ?? '—',
        slack: t.slack,
        ledgerInflation: t.ledgerInflation,
        basicUnspent: t.basicUnspent,
        poolResidual: t.poolResidual,
        comboAlignDeduction: t.comboAlignDeduction,
      }).map(v => v.message))
    }

    // 反空洞：扫描面塌成少量预设时，即使 bad=[] 也不能放行。
    expect(presets.length, '正式预设扫描面不得塌缩').toBeGreaterThan(100)
    expect(bad, '绝对数值不变量被破（' + bad.length + '/' + presets.length + ' 队）：\n' + bad.join('\n')).toEqual([])
    console.log('[time-absolute-invariants] ' + presets.length + ' 队；最大留白 ' + maxSlack.toFixed(3) + 's；最大超预算 ' + maxOver.toFixed(3) + 's；最小失衡 ' + minStun + '；最大分解残差 ' + maxResidual.toExponential(3) + 's')
  }, 600_000)
})
