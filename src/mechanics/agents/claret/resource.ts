import type {
  AgentCharConfigInput, AgentResourceInput, AgentResourceResultInput, AgentResourceSectionsInput,
} from '@/mechanics/types'
import type { CharacterResourceResult } from '@/types/resource'
import { fmt } from '@/utils/format'
import { cinemaLevelOf } from '@/data/cinemaLevel'
import { GASH_PER_LAYER, GASH_MAX_STACKS } from '@/mechanics/gashMaim'
import { SHARPNESS_INITIAL } from '@/mechanics/sharpnessIncome'
import { simulateAxisGashTimeline } from './axis'
import { computeClaretBasicPerSecFromCfg } from './basic'
import { computeClaretSharpResource, computeInscriptionExtension, deriveClaretTwoStateTime } from './ledger'
import { cfgSetting } from './settings'
import {
  EX_MOVE_ID, BLOOD_BURIAL_MOVE_ID, BURIAL_MAIM_PER_CAST, C2_INSCRIPTION_WINDOW_BONUS_SECONDS,
  CLARET_MAIM_DAMAGE_RANK, CLEAVE_SLASH_MOVE_ID, DEFAULT_CHAIN_IN_WINDOW_COVERAGE,
  DEFAULT_INSCRIPTION_WINDOW_SECONDS, GASH_EFF_C1, GASH_EFF_CORE,
  INSCRIPTION_CHAIN_EXTENSION_SECONDS, MAIM_PRIORITY_BIAS_SETTING_ID,
  SHARPNESS_PER_ENTRY, SHARPNESS_ULTIMATE_GAIN,
} from './constants'


export function buildClaretResourceSource(cfg: AgentCharConfigInput['cfg'], state: AgentResourceInput['state']) {
  const ultimateCount = Math.max(0, Math.floor(state.ultimateCount))
  // 全局总延长秒（总额口径，不算每窗摊多少连携）：连携×2s + 停表白送时长
  const stopwatchCoverage = Math.max(0, Math.min(1, Number(cfg.claretChainInWindowCoverage ?? DEFAULT_CHAIN_IN_WINDOW_COVERAGE)))
  const totalExtensionSeconds = computeInscriptionExtension({
    chainCount: Math.max(0, state.chainCountTotal),
    chainActionSeconds: Number(cfg.claretChainActionSeconds ?? 0),
    ultimateCount,
    ultimateActionSeconds: Number(cfg.claretUltimateActionSeconds ?? 0),
    stopwatchCoverage,
  })
  // 两态时间：账本推导（滑块 0 = auto）
  const basicAttackTime = Math.max(0, state.basicAttackTime)
  // 接战时间：优先读 state.frontlineTime；缺省 = 平A + 必要（同一口径）
  const combatTime = Math.max(
    basicAttackTime,
    state.frontlineTime || (basicAttackTime + Math.max(0, state.necessaryTime)),
  )
  const twoState = deriveClaretTwoStateTime({
    basicAttackTime,
    ultimateCount,
    normalSharpnessPerSec: Number(cfg.claretNormalSharpnessPerSec ?? 0),
    sharpnessAutoPerSec: Number(cfg.claretSharpnessAutoPerSec ?? 0),
    totalExtensionSeconds,
    combatTime,
    inscriptionTimeShareSetting: Number(cfg.claretInscriptionShareSetting ?? 0),
    // 影画2「猩红铭刻最大持续时间延长2秒」⇒ 单窗 16s → 18s（★ R55 建模，旧实现整条漏掉）
    windowSeconds: DEFAULT_INSCRIPTION_WINDOW_SECONDS
      + (cinemaLevelOf(cfg.claretCinemaLevel) >= 2 ? C2_INSCRIPTION_WINDOW_BONUS_SECONDS : 0),
  })
  // EX 发数 = 循环轮数（每轮 = 一次 EX 进场；窗口内也在回锐能，故轮数由上面的双约束解出）
  const affordableExCount = Math.max(0, Math.floor(twoState.entries))
  const blended = computeClaretBasicPerSecFromCfg(cfg, twoState.share)
  // ── 轴内残痕时序（用户口径 2026-10-12）──
  // 轴模式下：**轴内先按执行先后推演消耗**（积累 → 消耗 → 再积累，够不够决定这次毁伤触不触发），
  // 轴内吃掉的层从轴外可消耗层数里**扣除**（同一池、总量守恒）——用户原话「捏了多少消耗多少后，
  // 剩下的自动计算然后放在失衡轴外，吃不到易伤」。非轴（`axisSequence` 空）⇒ 恒 null，零变化。
  const axisSequence = cfg.axisSequence ?? []
  /**
   * ── 轴内残痕：**按「单窗模板 × 窗数」结算**（用户口径 2026-10-12 第二次纠正）──
   *
   * 用户原话：「你为何是分为不同窗口的呢，我以为你直接复制计数就行了」。
   *
   * 对：轴就是**每窗重放同一套模板**，所以每一窗的残痕推演**完全相同**（起点都是进轴值）。
   * 早先的实现把 N 窗串成一条长序列跑，导致两个错误：
   *   ① 后一窗被前一窗的残留污染（本该各窗独立）；
   *   ② 各窗的资源门控（喧响/闪能）**逐窗递减** ⇒ 后面的窗会缺块 ⇒ **结果不可复制**
   *      （实测 lock=3 时第 3 窗的终结技被喧响门控剔掉、少 601 点 ⇒ 第 3 窗第二次葬血不触发，
   *        而第 1/2 窗都触发——轴失去了「每窗一样」这个基本性质）。
   *
   * 正解 = 只取**一个窗**的块序列推演一次，再 × 实际窗数。
   * ⚠ 「一窗的块序列」取**前 N 条**（N = 首窗的块数）：`sequence` 已按窗连续排列，
   *   第一窗的块就是 `window === 首窗号` 的那些。
   * ⚠ 窗数取**实际执行**的窗数（`windowsUsed`，经编排层注入的 `axisWindowCount`），
   *   不是轴声明的 `count`（资源不足时栈会少跑窗）。
   */
  const axisWindows = Math.max(1, Math.floor(Number(cfg.axisWindowCount ?? 1)))
  const firstWindowNo = axisSequence[0]?.window ?? 1
  const oneWindowSeq = axisSequence.filter(e => e.window === firstWindowNo)
  const singleWindowSim = oneWindowSeq.length > 0
    ? simulateAxisGashTimeline({
        sequence: oneWindowSeq,
        gashByMoveId: cfg.claretGashByMoveId ?? {},
        // 进轴残痕值 = 轴编辑器的 `entryGash`（用户口径 2026-10-12：「我想设置1800残痕进入也没显示」）。
        // 用户例子「假设一开始1800残痕值进去，打3层毁伤」⇒ 该值直接作为推演起点，
        // 轴内积累在其上继续累加（`sequence` 里的积累块）。
        // 进轴值同样受「单次存量上限 3 层」钳制（用户口径「单次积累上限1800，我只能1800进去」）
        entryGashValue: Math.max(0, Number(cfg.axisEntryGash ?? 0)),
        consumePerCastByMoveId: { [CLEAVE_SLASH_MOVE_ID]: 1, [BLOOD_BURIAL_MOVE_ID]: BURIAL_MAIM_PER_CAST },
        // 轴内 `basic` 块单位是秒 ⇒ 传秒均（两态加权结果 `blended.gash`，与轴外同源）
        basicGashPerSec: blended.gash,
        // ⚠ 积蓄效率必须传（用户 2026-10-12 指出「我觉得你的积蓄效率没有计算」——确实漏了）：
        //   全局口径是 `baseGash × buildupMultiplier`，轴内不乘就系统性低估 1/1.5。
        buildupMultiplier: 1 + GASH_EFF_CORE / 100 + (cinemaLevelOf(cfg.claretCinemaLevel) >= 1 ? GASH_EFF_C1 / 100 : 0),
        // 单次存量上限 3 层 = 1800 点（用户口径「单次积累上限1800…后面也能积攒出1800」）
        maxGashValue: GASH_MAX_STACKS * GASH_PER_LAYER,
      })
    : null
  /**
   * **让轴内毁伤全部触发所需的最小进轴起手点数**（用户口径 2026-10-12「只告警」⇒ 只报数、不自动补）。
   *
   * 为什么不能简单用「当前起手 + 缺口」：缺口是**逐步**产生的（每次失败时池内点数不同），
   * 且进轴值受**单次上限**（3 层 = 1800 点）钳制 ⇒ 简单相加会给出一个**填不进去的值**
   * （实测标准轴起手 0 时 Σ缺口 = 1913 > 1800，而 1800 恰恰**不够**——第二次仍差 113 点）。
   *
   * 正解 = 在 `[当前起手, 上限]` 上**二分**（推演对起手单调：起手越多，触发次数只增不减），
   * 得到精确的最小可行值；连上限都不够 ⇒ `null`（页面提示「起手拉满也不够，需在轴内多放积累块」）。
   */
  /**
   * **单窗模板 × 实际窗数** = 轴内总结算（用户口径：「直接复制计数就行了」）。
   *
   * ⚠ 每窗的推演完全相同（同一起手值、同一块序）⇒ 直接乘窗数是**精确**的，不是近似；
   *   而按长序列跑会因逐窗递减的资源门控而**不可复制**（实测 lock=3 第 3 窗终结技被门控剔掉）。
   */
  const axisGashSim = singleWindowSim
    ? {
        ...singleWindowSim,
        maimCount: singleWindowSim.maimCount * axisWindows,
        consumedLayers: singleWindowSim.consumedLayers * axisWindows,
        unfiredMaim: singleWindowSim.unfiredMaim * axisWindows,
        unfiredPoints: singleWindowSim.unfiredPoints * axisWindows,
        // 轨迹：每窗复制一份并标上窗号（展示层逐窗列出，用户要看到「第几窗第几秒触发」）
        steps: Array.from({ length: axisWindows }, (_, i) =>
          singleWindowSim.steps.map(st => ({ ...st, window: i + 1 }))).flat(),
      }
    : null
  const minEntryForAllMaim = (() => {
    if (!axisGashSim || axisGashSim.unfiredMaim <= 0) return axisGashSim ? Math.max(0, Number(cfg.axisEntryGash ?? 0)) : null
    const capPoints = GASH_MAX_STACKS * GASH_PER_LAYER
    const runWith = (entry: number) => simulateAxisGashTimeline({
      sequence: oneWindowSeq,
      gashByMoveId: cfg.claretGashByMoveId ?? {},
      entryGashValue: entry,
      consumePerCastByMoveId: { [CLEAVE_SLASH_MOVE_ID]: 1, [BLOOD_BURIAL_MOVE_ID]: BURIAL_MAIM_PER_CAST },
      basicGashPerSec: blended.gash,
      buildupMultiplier: 1 + GASH_EFF_CORE / 100 + (cinemaLevelOf(cfg.claretCinemaLevel) >= 1 ? GASH_EFF_C1 / 100 : 0),
      maxGashValue: capPoints,
    })
    if (runWith(capPoints).unfiredMaim > 0) return null // 拉满也不够
    let lo = 0
    let hi = capPoints
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (runWith(mid).unfiredMaim > 0) lo = mid + 1
      else hi = mid
    }
    return lo
  })()
  // ── 残痕：平A 之外的**全部招式**按「本局实打次数 × 该招 `gash_buildup` 表值」累加 ──
  // 次数取**引擎发行那些行时读的同一批字段**，不去翻已生成的行：模块的 buildExecutions 钩子在
  // 闪反/弹刀/支援突击/反制支援行**之前**派发（core/resource/helpers#buildExecutions 的顺序），
  // 按行求和会随调用点漏项。平A 段不入这张表（按两态秒均×时间算，再按行算=双计）。
  // 无物化行的交互（快速支援）不计积累 —— 与伤害/失衡侧同一近似。
  const gashByMoveId = cfg.claretGashByMoveId ?? {}
  const gashOf = (moveId: string | undefined) => (moveId ? gashByMoveId[moveId] ?? 0 : 0)
  const moveGashTotal
    = gashOf(cfg.exSpecialMoveId) * affordableExCount
    + gashOf(cfg.dodgeCounterMoveId) * Math.max(0, cfg.dodgeCounterCount)
    + gashOf(cfg.defensiveAssistMoveId) * (Math.max(0, cfg.parryCount) + Math.max(0, cfg.parryNoFollowUpCount))
    + gashOf(cfg.assistFollowUpMoveId) * Math.max(0, cfg.parryCount)
    + gashOf(cfg.counterAssistMoveId) * Math.max(0, Math.floor(cfg.counterAssistCount))
    + gashOf(cfg.ultimateMoveId) * Math.max(0, state.ultimateCount)
    + gashOf(cfg.chainMoveId) * Math.max(0, cfg.chainCountTotalOverride ?? state.chainCountTotal ?? 0)
  return computeClaretSharpResource({
    basicGashPerSec: blended.gash,
    basicAttackTime: Math.max(0, state.basicAttackTime),
    moveGashTotal,
    entryGashPoints: axisGashSim ? Math.max(0, Number(cfg.axisEntryGash ?? 0)) : 0,
    minEntryForAllMaim,
    axisGashSteps: axisGashSim?.steps,
    axisGash: axisGashSim
      ? {
          consumedLayers: axisGashSim.consumedLayers, maimCount: axisGashSim.maimCount,
          unfiredMaim: axisGashSim.unfiredMaim, unfiredPoints: axisGashSim.unfiredPoints,
        }
      : undefined,
    cleaveSpecialCount: Math.max(0, Math.floor(cfgSetting(cfg, 'claret.cleaveSpecialCount'))),
    bloodBurialCount: Math.max(0, Math.floor(cfgSetting(cfg, 'claret.bloodBurialCount'))),
    gashCoverage: Math.max(0, Math.min(1, Math.min(100, cfgSetting(cfg, 'claret.gashCoverage')) / 100)),
    cinemaLevel: cinemaLevelOf(cfg.claretCinemaLevel),
    chainCountTotal: state.chainCountTotal,
    ultimateCount,
    basicDamagePerSec: blended.damage,
    basicDazePerSec: blended.daze,
    inscriptionBasicTimeShare: twoState.share,
    inscriptionBasicTimeShareSource: twoState.source,
    normalBasicTimeNeeded: twoState.normalBasicTimeNeeded,
    inscriptionBasicTime: twoState.inscriptionTime,
    derivedInscriptionTimeShare: twoState.share,
    normalSharpnessPerSec: Number(cfg.claretNormalSharpnessPerSec ?? 0),
    combatTime,
    sharpnessAutoPerSec: Number(cfg.claretSharpnessAutoPerSec ?? 0),
    sharpnessGiftFromTeam: Math.max(0, Number(cfg.sharpnessGiftFromTeam ?? 0)),
    normalAttackSharpnessPerSec: Number(cfg.claretNormalAttackSharpnessPerSec ?? 0),
    inscriptionEntries: twoState.entries,
    inscriptionWindowSeconds: twoState.extensionSeconds,
    inscriptionWindowSecondsPerEntry: twoState.windowSeconds,
    sharpnessPerEntry: SHARPNESS_PER_ENTRY,
    affordableExCountOverride: affordableExCount,
    // 反制支援（boss 控制技整组化解，store 折算注入 cfg）→ 琢形每次直接送 1 层残痕
    counterAssistCount: Math.max(0, Math.floor(cfg.counterAssistCount)),
    // 双锋御团队池份额（单锋御 = undefined ⇒ 私有池；见 computeClaretSharpResource 头注释）
    teamGrantedLayers: cfg.gashPoolGrantedLayers,
    teamPoolLayers: cfg.gashPoolTotalLayers,
  })
}

export function buildClaretResourceResult({ cfg, state }: AgentResourceResultInput): Partial<CharacterResourceResult> {
  const source = buildClaretResourceSource(cfg, state)
  return {
    sharpnessSource: { total: source.sharpnessGain, exMoveId: EX_MOVE_ID },
    claretSharpResourceSource: {
      ...source,
      maimDamageRank: CLARET_MAIM_DAMAGE_RANK,
      maimPriorityBias: cfgSetting(cfg, MAIM_PRIORITY_BIAS_SETTING_ID),
    },
  }
}

export function buildClaretResourceSections({ result }: AgentResourceSectionsInput) {
  const source = result.claretSharpResourceSource
  if (!source) return []
  return [
    {
      id: 'claret-gash-maim',
      title: '克拉蕾残痕·毁伤（v12）',
      summary: `残痕值 ${fmt(source.gashValuePct)}% → ${source.gashStacks} 层 · 消耗 ${Math.floor(source.gashStackConsumed)} 层 · 毁伤 × ${source.maimCount}`,
      rows: [
        { label: '残痕值', value: `${fmt(source.gashValuePct)}%`, detail: `平A ${fmt(source.basicGashValuePct ?? 0)}%（两态基准 ${fmt(source.basicGashPerSec)}%/s × 时间）+ 其余招式积累 ${fmt(source.moveGashValuePct ?? 0)}%（各招实打次数 × 表列 gash_buildup，含强特/闪反/连携/终结/支援突击/反制支援），合计再 × 积蓄效率；每 600 点 = 1 层` },
        { label: '积蓄效率', value: `×${fmt(source.gashBuildupMultiplier)}`, detail: `1 + 核心 50%（Lv.7）+ 影画1 20%` },
        ...(source.counterAssistGashStacks
          ? [{
              label: '反制支援送层',
              value: `+${source.counterAssistGashStacks} 层`,
              detail: `整组化解 ${source.counterAssistGashStacks} 组控制技，琢形「重击命中直接添加 1 层[残痕]」（不吃积蓄效率倍率）`,
            }]
          : []),
        { label: '毁伤需求', value: `${source.maimDemand} 段`, detail: `斩金断铁×1 + 葬血强袭×3/次（结算 ${source.burialCastsSettled} 次，含自动补足 ${source.autoBurialCasts} 次）+ 影画6(连携+终结)×1；其中影画6 **不消耗残痕**，不占层预算。段数按招式段算，与层数会差几层（葬血强袭每次 3 段）` },
        { label: '残痕消耗', value: `-${Math.floor(source.gashStackConsumed)} 层`, detail: `命中残痕状态敌人，每层一次毁伤（覆盖率 ${fmt(Math.min(100, Math.max(0, source.gashStackConsumed / Math.max(1e-9, source.gashStacks) * 100)))}% 折算）。**按层数结算**：${source.axisGashConsumed > 0 ? `轴内先扣 ${fmt(source.axisGashConsumed)} 层，轴外 ` : ''}滑块的斩金断铁/葬血强袭先扣，剩余层数一律由葬血强袭自动打完（不再被滑块封顶）` },
        { label: '毁伤触发', value: `${source.maimCount} 次`, detail: `${source.axisGashConsumed > 0 ? `轴内 ${source.axisMaim ?? 0} + ` : ''}斩金断铁 ${source.maimFromCleave} + 葬血强袭 ${source.maimFromBurial} + 影画6 ${source.maimFromC6}` },
        { label: '葬血强袭结算', value: `${source.burialCastsSettled} 次`, detail: `滑块声明 + **自动补足 ${source.autoBurialCasts} 次**（剩余层数 ÷ 3 向上取整）；每次 2.884s 必做前台（入场上挑 0.567s + 三连横斩 2.317s），由折叠环自然挤平A——这是毁伤次数真正的约束（滑块不是上限）` },
      ],
      footer: `v12：残痕值 = 平A（两态秒均×时间）+ 其余招式（实打次数 × gash_buildup 表值），每 600 点 = 1 层（用户口径）；敌人身上同时最多挂 ${GASH_MAX_STACKS} 层，但整局可用层数不钳制。**毁伤按层数结算**（用户 2026-10-09）：滑块的斩金断铁/葬血强袭先扣，**剩余层数一律由葬血强袭自动补足打完**（不设次数上限，真正的约束是时间）；反制支援化解控制技时琢形**额外直接送 1 层/组**（送层不吃积蓄效率，与招式自身的表值积累是两件事）；快速支援等无物化行的交互不计积累。`,
    },
    {
      id: 'claret-two-state-time',
      title: '克拉蕾·平A两态时间账（常态/猩红铭刻）',
      summary: `铭刻占比 ${fmt(source.inscriptionBasicTimeShare * 100)}%（${source.inscriptionBasicTimeShareSource === 'ledger' ? '账本推导' : '手动覆盖'}）· 常态 ${fmt(source.normalBasicTimeNeeded)}s / 铭刻 ${fmt(source.inscriptionBasicTime)}s`,
      rows: [
        { label: '锐能总量', value: `${fmt(source.sharpnessGain)}`, detail: `开局进场 +${fmt(SHARPNESS_INITIAL)}（勘域 180s 一次）+ 终结技 ${source.ultimateCount}×${SHARPNESS_ULTIMATE_GAIN}；其余靠常态平A自动回复` },
        { label: '常态锐能产出', value: `${fmt(source.normalSharpnessPerSec)}/s`, detail: `基础自动累积 ${fmt(source.sharpnessAutoPerSec)}/s（catalog level60.sharpnessRegen）+ 血锻四式招式增益 ${fmt(source.normalAttackSharpnessPerSec)}/s（锻星/伏钺/E/连携全 0）→ 攒满一发 EX（60）需 ${fmt(source.normalBasicTimeNeeded / Math.max(1, source.inscriptionEntries))}s 常态` },
        { label: '循环轮数', value: `${fmt(source.inscriptionEntries)} 轮`, detail: `每轮 = 秘血铸锋进场（60 锐能）→ 打成锻星；常态只在需要补锐能时出现。判据：轮数×60 ≤ 自动累积×平A总时间（铭刻内也回）+ 血锻增益×常态时间` },
        { label: '全局总延长秒', value: `${fmt(source.inscriptionWindowSeconds)}s`, detail: `连携×${INSCRIPTION_CHAIN_EXTENSION_SECONDS}s/次 + 停表白送时长（连携/终结发动期间窗口不减）；总额口径一次性加到铭刻总时间上（不按每窗摊连携）` },
        { label: '常态平A时间', value: `${fmt(source.normalBasicTimeNeeded)}s`, detail: `= 轮数 × 20s；与铭刻时间之和 = 平A总时间（由最大不动点求解）` },
        { label: '铭刻平A时间', value: `${fmt(source.inscriptionBasicTime)}s`, detail: `= 轮数 × 单窗 ${fmt(source.inscriptionWindowSecondsPerEntry)}s + 总延长 ${fmt(source.inscriptionWindowSeconds)}s` },
        { label: '平A秒均', value: `${fmt(source.basicDamagePerSec)}%/s`, detail: `常态 345.21（血锻#3）×${fmt((1 - source.inscriptionBasicTimeShare) * 100)}% + 铭刻 531.88（锻星#3）×${fmt(source.inscriptionBasicTimeShare * 100)}%` },
      ],
      footer: `常态只能打血锻四式、锻星是猩红铭刻专属（用户口径 2026-09-11）；两态平A秒均与残痕积累都不同，按时间占比加权。锐能自动回复按公告列 sharpness_gain（血锻 3.0/s、锻星 0）计入总账。单窗基础 ${fmt(DEFAULT_INSCRIPTION_WINDOW_SECONDS)}s（raw）${cinemaLevelOf(source.cinemaLevel) >= 2 ? ` + 影画2 ${fmt(C2_INSCRIPTION_WINDOW_BONUS_SECONDS)}s` : ''}，另有连携 +2s/次；击杀延长 3s/ICD **已裁决不建模**（单挑 Boss 无小怪事件源，用户 2026-10-26）。状态符（核心 +30% 暴击/+50% 积蓄/影画2 18% 电抗）仍按满覆盖计。`,
    },
    {
      id: 'claret-sharpness',
      title: '克拉蕾锐能',
      summary: `进场 +${fmt(SHARPNESS_INITIAL)} · 终结技 +${fmt(source.ultimateCount * SHARPNESS_ULTIMATE_GAIN)}（${source.ultimateCount} 次）· 秘血铸锋 -${fmt(source.sharpnessSpend)} · 结余 ${fmt(source.sharpnessRemaining)}`,
      rows: [
        { label: '锐能获取', value: `+${fmt(source.sharpnessGain)}`, detail: `进场 +${fmt(SHARPNESS_INITIAL)}（勘域 180s 一次 → 每局一次）+ 终结技 ${source.ultimateCount} 次 × ${SHARPNESS_ULTIMATE_GAIN}` },
        { label: '秘血铸锋', value: `${source.affordableExCount} 发`, detail: `每发 60 锐能（v12 原文「锐能消耗：60点」）` },
      ],
      footer: source.note,
    },
  ]
}
