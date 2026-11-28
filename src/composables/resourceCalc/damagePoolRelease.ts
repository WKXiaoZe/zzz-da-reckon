/**
 * 逐角色主循环·段 R「异放 / 异常事件行」—— 自 `composables/resourceCalc/damagePool.ts#buildDamagePoolRows`
 * 的 :672–927 原样外提（CC-9b，2026-09-25，零行为搬迁）。
 *
 * 职责：`for (const event of charResult.anomalyEventExecutions)` 逐事件出异放 / 极性紊乱 /
 * 直伤事件行（含 Boss 异常状态轴归因、失衡内占比拆段）。
 *
 * 与外层闭包的通信面 = `CharRowsEnv`（定义在 `./damagePoolDirect`）：共享输出数组 `rows`
 * （`rows.push` 与 `pushRelease` / `pushDirect` 闭包，按原顺序 push，禁止换成返回值拼接）
 * + `ctx` 快照 + 只读局部量/闭包。函数**不** import `./damagePool`（只 `import type`
 * `DamagePoolContext`，运行时无环），也不写任何外层可变量。
 *
 * 依赖方向：本文件不得 import `./damagePool`（值）；只依赖类型与同目录兄弟模块
 * （`./helpers`）与引擎子模块（`@/core/*` 等）。
 */
import { panelAt } from '@/core/panel'
import { bossAxisStateShares, hasBossAxisSegments } from '@/core/stunAxis/inStunAnomaly'
import { calcPolarDisorderDamage, getAnomalyDuration, getMainApplierSlot, distributeIntegerByWeight } from '@/core/anomalyPool/helpers'
import { moveCarrierInAxisFractionOf } from '@/core/anomalyPool/axisFraction'
import { getBaseElement } from '@/data/anomalyElement'
import { safeElement } from './helpers'
import type { CharRowsEnv, CharLocals } from './damagePoolDirect'

/**
 * 段 R「异放 / 异常事件行」（零行为搬迁，CC-9b）。
 * 函数体 = 原 `buildDamagePoolRows` :672–927 逐字保留（仅去 4 空格公共缩进），
 * 只在头部解构 `env.ctx` / `env` / `cl`；其余表达式一字不改。
 */
export function emitCharReleaseRows(env: CharRowsEnv, cl: CharLocals): void {
  const {
    configStore,
    damagePanels, stunCoverage, axisAllocation: allocMap,
    anomalyPoolResult, bossAnomalyState, stunPoolResult, effectiveStunAxes,
    computeWindowDuration, globalAnomalyMultiplier,
  } = env.ctx
  const {
    rows, isAxis, pushDirect, pushRelease, releaseMultiplierFor,
    inStunAttributionCandidates, releaseStunSegments, agentName,
  } = env
  const { charResult, slot, agent } = cl

  for (const event of charResult.anomalyEventExecutions) {
    if (event.count <= 0) continue
    if (event.eventType === 'release') {
      // 不变量：**有 cfg 必有面板**（`buildCharConfig` 里 `computePanel` 是它 return 的前置，
      // 见 helpers.ts:1674）⇒ 能走到这里（charResult 存在）的槽必然 panelAt 命中。
      // 故这里**不**做 `?? 兜底/continue`：命中失败 = 压缩数组/盖章契约被破坏，应**响亮失败**
      // 而不是静默少几行伤害（静默正是本类缺陷最难查之处，见 scripts/lib/compacted-slot-index.mjs）。
      const triggerPanel = panelAt(damagePanels, slot)!
      // 异放跟随载体招式（前台绑定，玩家捏轴可精确控制）：失衡内占比 = 载体块轴内单位 / 载体总数
      const carrierInAxisFraction = event.followCarrierInStun && event.carrierMoveId
        ? (() => {
            const inAxis = allocMap[`${slot}:${event.carrierMoveId}`]?.inAxisUnits ?? 0
            // 载体总次数：执行行 count → 模块显式 carrierTotalCount（事件次数与载体不成 1:1 时，
            // 如薇薇安落羽生花异放=落羽生花次数×命中异常占比，分母必须用落羽生花次数本身）
            // → 事件次数兜底（柏妮思灼热抛接法/格莉丝脉冲手雷只生成异放事件、无执行行，
            // 每次载体动作恰好触发一次异放）
            const total = charResult.executions.find(e => e.moveId === event.carrierMoveId)?.count
              ?? event.carrierTotalCount
              ?? Math.max(0, Math.floor(event.count))
            return total > 0 ? Math.max(0, Math.min(1, inAxis / total)) : 0
          })()
        : undefined
      if (event.element === 'dominant') {
        // 异放元素 = 目标当前异常状态。Boss 异常状态轴点时归因（v2.2，与极性紊乱同口径）：
        // 轴模式下事件次数按代表窗内均匀取样时刻查当时状态分摊——链上元素无手动
        // releaseShare 覆盖才启用，手动分配/非轴模式回落下方覆盖率权重路径。
        const totalRelease = Math.max(0, Math.floor(event.count))
        // CC-279：两条归因路径（Boss 异常状态轴 / 覆盖率权重）落行的唯一出口——原先各抄一份 18 行的
        // pushRelease 块、只差 note 标签，行形状（面板取主施加者槽、失衡分段、暴击口径）改一处就会分叉。
        const pushDominantShare = (element: string, count: number, label: string) => {
          const prog = anomalyPoolResult?.perElement.find(p => p.element === element)
          const baseSlot = prog ? getMainApplierSlot(prog.contributions) : slot
          for (const seg of releaseStunSegments(event, element, count, carrierInAxisFraction)) {
            pushRelease({
              id: `release-${slot}-${event.eventId}-${element}${seg.suffix}`,
              slot,
              agentId: charResult.agentId,
              name: event.eventName,
              count: seg.count,
              multiplier: releaseMultiplierFor(event, element, triggerPanel, seg.stunned < 0 ? stunCoverage : seg.stunned),
              source: event.carrierMoveName || event.carrierMoveId || event.eventId,
              note: `${event.note ?? ''}；${element}·${label}${seg.tag ? `；${seg.tag}` : ''}`,
              element,
              panel: panelAt(damagePanels, baseSlot) ?? triggerPanel,
              settlementPanel: triggerPanel,
              releaseCrit: event.releaseCrit,
              stunnedOverride: seg.stunned < 0 ? undefined : seg.stunned,
            })
          }
        }
        const bossRel = isAxis ? bossAnomalyState : null
        if (hasBossAxisSegments(bossRel)) {
          const relNs = event.eventId.split('_')[0] ?? 'release'
          const chainEls = [...new Set(
            bossRel.stateChainsPerWindow.flat().concat(bossRel.windOverlayPerWindow.flat()).map(s => s.element),
          )]
          const hasManualShare = chainEls.some(el => configStore.getMechanicSetting(`${relNs}.releaseShare:${el}`, -1) >= 0)
          if (!hasManualShare) {
            // 与极性紊乱同一规则（CC-494 `bossAxisStateShares`）：总次数按条目失衡数加权分到各真实失衡窗，逐窗按该窗状态链取样
            const shares = bossAxisStateShares(
              bossRel, totalRelease, effectiveStunAxes, stunPoolResult?.stunCount ?? 0, computeWindowDuration, agent?.damageElement ?? 'physical',
            )
            for (const p of shares) pushDominantShare(p.element, p.count, 'Boss异常状态轴·按触发时刻状态归因')
            continue
          }
        }
        const axisCandidates = isAxis ? inStunAttributionCandidates() : []
        let attributionLabel = '失衡内活跃元素归因'
        let candidates = axisCandidates
        if (candidates.length === 0) {
          attributionLabel = '异常覆盖占比分配'
          const coverageRates = anomalyPoolResult?.coverage.perElementCoverageRate ?? {}
          candidates = Object.entries(coverageRates)
            .filter(([, rate]) => rate > 0)
            .map(([element, rate]) => ({ element, autoRatio: rate }))
          if (candidates.length === 0) candidates = [{ element: agent?.damageElement ?? 'physical', autoRatio: 1 }]
        }
        const settingNs = event.eventId.split('_')[0] ?? 'release'
        const userWeights = candidates.map(({ element, autoRatio }) => ({
          element,
          weight: Math.max(0, configStore.getMechanicSetting(`${settingNs}.releaseShare:${element}`, autoRatio)),
        }))
        const totalWeight = userWeights.reduce((sum, item) => sum + item.weight, 0)
        const effectiveWeights = totalWeight > 0
          ? userWeights
          : candidates.map(({ element, autoRatio }) => ({ element, weight: autoRatio }))
        const effectiveTotal = effectiveWeights.reduce((sum, item) => sum + item.weight, 0) || 1
        const counts = distributeIntegerByWeight(
          totalRelease,
          effectiveWeights.map(item => item.weight / effectiveTotal),
        )
        for (let i = 0; i < effectiveWeights.length; i++) {
          const count = counts[i] ?? 0
          if (count <= 0) continue
          pushDominantShare(effectiveWeights[i].element, count, attributionLabel)
        }
        continue
      }
      const fixElement = event.element ?? 'wind'
      for (const seg of releaseStunSegments(event, fixElement, event.count, carrierInAxisFraction)) {
        if (seg.count <= 0) continue
        pushRelease({
          id: `release-${slot}-${event.eventId}${seg.suffix}`,
          slot: slot,
          agentId: charResult.agentId,
          name: event.eventName,
          count: seg.count,
          multiplier: releaseMultiplierFor(event, fixElement, triggerPanel, seg.stunned < 0 ? stunCoverage : seg.stunned),
          source: event.carrierMoveName || event.carrierMoveId || event.eventId,
          note: `${event.note ?? ''}${seg.tag ? `；${seg.tag}` : ''}`,
          element: fixElement,
          settlementPanel: triggerPanel,
          releaseCrit: event.releaseCrit,
          stunnedOverride: seg.stunned < 0 ? undefined : seg.stunned,
        })
      }
    } else if (event.eventType === 'polar_disorder') {
      // 极性紊乱是独立伤害：复用当前元素的完整紊乱公式，但不读取普通紊乱次数或均伤。
      // 元素归因不变（用户 2026-08-24「看当前时间点是什么属性异常状态」）；是否产紊乱事件仍待月城柳样本。
      const polarRatio = event.polarDisorderRatio ?? 0.25
      const polarApPct = Math.max(0, Number(event.polarDisorderApPct ?? 0))
      const polarPanel = panelAt(damagePanels, slot)
      /**
       * @param stunned 失衡易伤覆盖率（轴模式内/外两段各算一遍 —— 错不了把 `stunCoverage` 当默认）：
       * 极性紊乱的失衡易伤走 `calcStunMultiplier`（含 `max()` 与 Always 通道，非线性），
       * 所以「轴内段 + 轴外段」必须分别用 stunned=1 / stunned=0 重算，不能对单发做比例缩放。
       */
      const calculatePolar = (element: string, stunned: number = stunCoverage) => {
        // 风化不被覆盖、没有原本紊乱效果，不能借极性紊乱凭空造出风基底。
        const source = anomalyPoolResult?.perElement.find(p =>
          p.triggerCount > 0 && p.element !== 'wind' && getBaseElement(p.element) === getBaseElement(element))
        const damageConfig = anomalyPoolResult?.damageInputs.dmgConfig
        if (!source || !damageConfig || !polarPanel) return null
        const applierPanel = panelAt(damagePanels, getMainApplierSlot(source.contributions))
        if (!applierPanel) return null
        return calcPolarDisorderDamage({
          element,
          applierPanel,
          triggerPanel: polarPanel,
          // L2 近似：没有逐击剩余时间时，以当前异常的完整时长估计原本紊乱倍率。
          remainingTime: getAnomalyDuration(applierPanel, element),
          pulseRatio: polarRatio,
          apPctBonus: polarApPct,
          apBonusElement: agent?.damageElement ?? element,
          config: { ...damageConfig, stunned, globalAnomalyMultiplier },
        })
      }
      const polarFormula = (damage: NonNullable<ReturnType<typeof calculatePolar>>) =>
        `完整紊乱(${damage.fullDisorderDamage.toFixed(2)}) × 极性比例(${polarRatio}) + 精通附伤(${damage.apBonusDamage.toFixed(2)})`
      /**
       * 极性紊乱的失衡易伤覆盖（用户 2026-11-29「**极性紊乱跟随招式事件，也可以计数**」）：
       * 它每次都由一个具体招式带出（普攻第四段 / 失序回响 / 终结技）⇒ 载体在轴内打了几次就吃几次易伤。
       *
       * 取值链（同异放 `followCarrierInStun` / 耀变的载体口径）：
       *  ① 轴分配 `axisInUnits(槽:载体) / 该载体的整场施放次数`；
       *  ② 载体没有执行行 / 非轴 ⇒ 池级覆盖率 `stunCoverage`（极性紊乱定义在模块侧，部分载体
       *     如「失序回响」由即兴宣奏换发、不单独物化执行行）。
       */
      const polarCarrierStun = (() => {
        if (!isAxis) return stunCoverage
        const moveId = event.carrierMoveId
        if (!moveId) return stunCoverage
        const units = allocMap[`${slot}:${moveId}`]?.inAxisUnits ?? 0
        const total = charResult.executions.find(e => e.moveId === moveId)?.count ?? 0
        return moveCarrierInAxisFractionOf(units, total) || stunCoverage
      })()
      const boss = isAxis ? bossAnomalyState : null
      if (event.count > 0 && event.element === 'dominant' && hasBossAxisSegments(boss)) {
        // 事件总次数按各条目的失衡数加权分配到代表窗，逐窗按状态链取样归因（CC-494 `bossAxisStateShares`，与异放 dominant 同一份）
        const shares = bossAxisStateShares(
          boss, event.count, effectiveStunAxes, stunPoolResult?.stunCount ?? 0, computeWindowDuration, agent?.damageElement ?? 'ether',
        )
        // 轴模式：极性紊乱是**瞬时事件**，按载体轴内占比切成 in/out 两段（次数守恒，单发各算一遍）
        const polarSegs = isAxis
          ? (() => {
              const inCount = Math.min(Math.max(0, Math.floor(event.count * polarCarrierStun)), event.count)
              return [
                { n: inCount, stunned: 1, suffix: '-in', tag: '失衡内·全额失衡易伤' },
                { n: event.count - inCount, stunned: 0, suffix: '-out', tag: '轴外·无易伤' },
              ].filter(s => s.n > 0)
            })()
          : [{ n: 0, stunned: stunCoverage, suffix: '', tag: '' }]
        if (isAxis) {
          const inTotal = polarSegs.find(s => s.suffix === '-in')?.n ?? 0
          for (const p of shares) {
            const el = p.element
            /**
             * 份额拆分必须**守恒**：`in + out = p.count`。
             * ⚠ 两段各自 `Math.round(p.count * 比例)` 会各自进位 ⇒ 合计超过 event.count
             * （实测 6 次被拆成 8 次）。故 in 取整后，out 用减法而不是再取整。
             */
            const inShare = Math.min(p.count, Math.round(p.count * inTotal / Math.max(1, event.count)))
            const segShares = [{ seg: polarSegs.find(s => s.suffix === '-in'), n: inShare }, { seg: polarSegs.find(s => s.suffix === '-out'), n: p.count - inShare }]
            for (const { seg, n: segShare } of segShares) {
              if (!seg || segShare <= 0) continue
              const polar = calculatePolar(el, seg.stunned)
              if (!polar || polar.damage <= 0) continue
              rows.push({
                id: `polar-${slot}-${event.eventId}-${el}${seg.suffix}`,
                slot,
                agentId: charResult.agentId,
                agentName: agentName(charResult.agentId, slot),
                type: '极性紊乱',
                name: event.eventName,
                element: safeElement(el),
                source: event.carrierMoveName || event.carrierMoveId || event.eventId,
                count: segShare,
                perDamage: polar.damage,
                totalDamage: polar.damage * segShare,
                stunWindowCoverage: seg.stunned,
                note: `${event.note ?? ''}；${el}·Boss异常状态轴·按触发时刻状态归因·完整紊乱公式独立结算`
                  + `；${seg.tag}`
                  + ` · 失衡易伤按载体 ${event.carrierMoveId ?? '?'} 轴内占比 ${polarCarrierStun.toFixed(3)}`,
                formula: polarFormula(polar),
              })
            }
          }
          continue
        }
        for (const p of shares) {
          const shareCount = p.count
          const el = p.element
          const polar = calculatePolar(el)
          if (!polar || polar.damage <= 0) continue
          rows.push({
            id: `polar-${slot}-${event.eventId}-${el}`,
            slot,
            agentId: charResult.agentId,
            agentName: agentName(charResult.agentId, slot),
            type: '极性紊乱',
            name: event.eventName,
            element: safeElement(el),
            source: event.carrierMoveName || event.carrierMoveId || event.eventId,
            count: shareCount,
            perDamage: polar.damage,
            totalDamage: polar.damage * shareCount,
            stunWindowCoverage: polarCarrierStun,
            note: `${event.note ?? ''}；${el}·Boss异常状态轴·按触发时刻状态归因·完整紊乱公式独立结算`,
            formula: polarFormula(polar),
          })
        }
        continue
      }
      let polarElement = event.element ?? agent?.damageElement ?? 'ether'
      if (polarElement === 'dominant') {
        const axisBest = [...(isAxis ? inStunAttributionCandidates() : [])]
          .sort((a, b) => b.autoRatio - a.autoRatio)[0]?.element
        if (axisBest) polarElement = axisBest
        else {
          const rates = anomalyPoolResult?.coverage.perElementCoverageRate ?? {}
          polarElement = Object.entries(rates).filter(([, r]) => r > 0).sort((a, b) => b[1] - a[1])[0]?.[0]
            ?? agent?.damageElement ?? 'ether'
        }
      }
      const polar = calculatePolar(polarElement)
      if (polar && polar.damage > 0 && event.count > 0) {
        if (!isAxis) {
          rows.push({
            id: `polar-${slot}-${event.eventId}`,
            slot,
            agentId: charResult.agentId,
            agentName: agentName(charResult.agentId, slot),
            type: '极性紊乱',
            name: event.eventName,
            element: safeElement(polarElement),
            source: event.carrierMoveName || event.carrierMoveId || event.eventId,
            count: event.count,
            perDamage: polar.damage,
            totalDamage: polar.damage * event.count,
            stunWindowCoverage: polarCarrierStun,
            note: event.note ?? '',
            formula: polarFormula(polar),
          })
        } else {
          // 轴模式：按载体轴内占比切 in/out 两段（次数守恒，单发各用 1 / 0 重算）
          const inCount = Math.min(Math.max(0, Math.floor(event.count * polarCarrierStun)), event.count)
          const segs = [
            { n: inCount, stunned: 1, suffix: '-in', tag: '失衡内·全额失衡易伤' },
            { n: event.count - inCount, stunned: 0, suffix: '-out', tag: '轴外·无易伤' },
          ].filter(s => s.n > 0)
          for (const seg of segs) {
            const segPolar = calculatePolar(polarElement, seg.stunned)
            if (!segPolar || segPolar.damage <= 0) continue
            rows.push({
              id: `polar-${slot}-${event.eventId}${seg.suffix}`,
              slot,
              agentId: charResult.agentId,
              agentName: agentName(charResult.agentId, slot),
              type: '极性紊乱',
              name: event.eventName,
              element: safeElement(polarElement),
              source: event.carrierMoveName || event.carrierMoveId || event.eventId,
              count: seg.n,
              perDamage: segPolar.damage,
              totalDamage: segPolar.damage * seg.n,
              stunWindowCoverage: seg.stunned,
              note: (event.note ?? '') + `；${seg.tag} · 失衡易伤按载体 ${event.carrierMoveId ?? '?'} 轴内占比 ${polarCarrierStun.toFixed(3)}`,
              formula: polarFormula(segPolar),
            })
          }
        }
      }
    } else if (event.eventType === 'direct_damage') {
      // 直伤事件（如薇薇安预言 DoT、加农转子额外伤害）：倍率 = 攻击力 × damageMultiplier%。
      // 缺 damageMultiplier 的事件（spec 事件走专用结算块）跳过，避免双计。
      const mult = event.damageMultiplier ?? 0
      if (mult > 0 && event.count > 0) {
        pushDirect({
          id: `direct-damage-${slot}-${event.eventId}`,
          slot,
          agentId: charResult.agentId,
          name: event.eventName,
          element: event.element ?? agent?.damageElement ?? 'physical',
          source: event.carrierMoveName || event.carrierMoveId || event.eventId,
          count: event.count,
          multiplier: mult,
          // 招式族定向由事件声明（「该伤害视为[强化特殊技]伤害」⇒ 'exSpecial'）；缺省 = 无定向
          skillDamageTarget: event.skillDamageTarget,
          note: event.note ?? event.formula ?? '',
        })
      }
    }
  }

}
