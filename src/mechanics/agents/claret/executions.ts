import type { AgentResourceInput } from '@/mechanics/types'
import { fmt } from '@/utils/format'
import { getAgentSpec } from '@/specs/registry'
import { buildSpecEventExecutions } from '@/specs/mechanics'
import { moduleExecRow, ENERGY_RECOVERY_OFF } from '@/mechanics/moduleExecRow'
import { cinemaLevelOf } from '@/data/cinemaLevel'
import { buildClaretResourceSource } from './resource'
import { cfgSetting } from './settings'
import {
  BLOOD_BURIAL_MOVE_ID, BURIAL_FULL_SECONDS, BURIAL_INTERRUPT_RATIO, C1_MAIM_MULT,
  CLARET_AGENT_ID, CLEAVE_ENTRY_SECONDS, EX_MOVE_ID, M4_DMG_BONUS, M4_MOVE_IDS,
} from './constants'

export function buildClaretExecutions({ cfg, state, executions }: AgentResourceInput): void {
  const cinemaLevel = cinemaLevelOf(cfg.claretCinemaLevel)
  // 残痕值来源：平A（两态秒均×时间）+ 其余全部招式（实打次数 × gash_buildup 表值）
  const source = buildClaretResourceSource(cfg, state)
  // 平A双基准覆盖：引擎只认一个基准段（默认血锻#3），但克拉蕾常态/铭刻两态招式不同
  // → 用账本推导出的铭刻时间占比加权出的秒均覆盖（enrich 见 damageMultiplierOverride 分支）
  const basicRow = executions.find(e => e.moveId === 'basic_attack')
  if (basicRow) {
    const share = source.inscriptionBasicTimeShare
    const normalDps = Number(cfg.claretNormalDamagePerSec ?? 0)
    const inscriptionDps = Number(cfg.claretInscriptionDamagePerSec ?? 0)
    const blendedDps = share * inscriptionDps + (1 - share) * normalDps
    basicRow.damageMultiplier = blendedDps
    basicRow.dazeMultiplier = Number(cfg.claretBasicDazePerSec ?? 0)
    basicRow.anomalyBuildUp = source.basicGashPerSec
    basicRow.totalAnomalyBuildUp = source.basicGashPerSec * Math.max(0, basicRow.totalTime)
    basicRow.damageMultiplierOverride = true
    basicRow.dazeMultiplierOverride = true
    const sourceNote = `（${source.inscriptionBasicTimeShareSource === 'ledger' ? '账本推导' : '手动覆盖'}）`
    basicRow.skillTableNote = `平A双基准${sourceNote}：铭刻占比 ${fmt(share * 100)}%（常态 ${fmt(normalDps)}%/s 血锻四式 · 铭刻 ${fmt(inscriptionDps)}%/s 锻星）· 加权 ${fmt(blendedDps)}%/s · 残痕 ${fmt(source.basicGashPerSec)}%/s`
  }
  const exCount = Math.max(0, Math.floor(source.affordableExCount))
  if (exCount > 0) {
    executions.push(moduleExecRow({
      moveId: EX_MOVE_ID,
      moveName: '强化特殊技（EX Special）：秘血铸锋（锐能 60/发）',
      category: 'special',
      count: exCount,
      actionTime: Number(cfg.claretExActionTime ?? 0),
      totalTime: exCount * Number(cfg.claretExActionTime ?? 0),
      decibelRecovery: Number(cfg.claretExDecibelRecovery ?? 0),
      totalDecibelRecovery: exCount * Number(cfg.claretExDecibelRecovery ?? 0),
      ...ENERGY_RECOVERY_OFF,
      timeBucket: 'necessary',
    }))
  }
  const spec = getAgentSpec(CLARET_AGENT_ID)
  if (!spec) return
  const cleaveCount = Math.max(0, Math.floor(cfgSetting(cfg, 'claret.cleaveSpecialCount')))
  const burialCount = Math.max(0, Math.floor(source.burialCastsSettled))
  // 打断次数（交互栏录入）：夹到 [0, 实际结算次数]——打断了就没有那一次完整施放。
  const interruptCount = Math.min(
    Math.max(0, Math.floor(Number(cfg.claretBurialInterruptCount ?? 0))),
    burialCount,
  )
  const fullBurialCount = Math.max(0, burialCount - interruptCount)
  // ── 葬血强袭（含入场「斩金断铁·上挑」）按**真实时间**发行 ──
  // 用户口径 2026-10-09：这是普通招式，必须吃前台时间；进「必做动作」池自然挤平A，由折叠环收敛。
  // 融合口径：每次 = 上挑（1611011，153.6%/0.567s）+ 三连横斩（1611014，626.3%/2.317s）= 779.9%/2.884s
  //   —— 原文「在[特殊技：血华誓·斩金断铁]**上挑期间**，保持长按…发动」；用户确认「要：每次葬血强袭都含上挑那一下」。
  // ⚠ 这两行原由 spec 事件发行且 `actionTime` 记 0（历史遗漏，行时间整段丢失）⇒ 改由模块按融合口径发行，
  //   spec 的 `claret_blood_burial` 事件已停用（`1611.json` 的 `enabledField`）。
  // ⚠ 必须用**真 moveId 1611014**（不是自造 id）：`enrichExecutionPlan` 按 moveId 找行、`skillDamageTarget`
  //   定向、M4 的 `patchExecutions` 都依赖它；融合后的倍率/失衡/喧响全部走 `*Override` 显式覆盖。
  // 段时长（秒）：catalog 为源、常量为兜底（见 buildClaretCharConfig）。
  // ⚠ 兜底值必须与 `BURIAL_FULL_SECONDS` / `BURIAL_INTERRUPTED_SECONDS`（`axisBlockActionTime` 给编辑器看的）
  //   同源——两处不一致就会出现「编辑器说 2.884、引擎按别的秒数排」的漂移（2026-10-12 用户报的正是这类）。
  const entrySeconds = Math.max(0, Number(cfg.claretCleaveEntrySeconds ?? CLEAVE_ENTRY_SECONDS))
  const bodySeconds = Math.max(0, Number(cfg.claretBurialSeconds ?? (BURIAL_FULL_SECONDS - CLEAVE_ENTRY_SECONDS)))
  const entry = {
    damage: Number(cfg.claretCleaveEntryDamage ?? 0),
    daze: Number(cfg.claretCleaveEntryDaze ?? 0),
    decibel: Number(cfg.claretCleaveEntryDecibel ?? 0),
  }
  const body = {
    damage: Number(cfg.claretBloodBurialDamageMultiplier ?? 626.3),
    daze: Number(cfg.claretBloodBurialDaze ?? 0),
    decibel: Number(cfg.claretBloodBurialDecibel ?? 0),
  }
  const ratio = BURIAL_INTERRUPT_RATIO
  /** 一次完整施放：上挑 + 三连横斩全额 */
  if (fullBurialCount > 0) {
    executions.push(moduleExecRow({
      moveId: BLOOD_BURIAL_MOVE_ID,
      moveName: '特殊技：血华誓·葬血强袭（含上挑）',
      category: 'special',
      count: fullBurialCount,
      // 完整版 = 入场上挑 + 三段横斩（= `BURIAL_FULL_SECONDS`，catalog 在场时逐位相同）
      actionTime: entrySeconds + bodySeconds,
      totalTime: fullBurialCount * (entrySeconds + bodySeconds),
      damageMultiplier: entry.damage + body.damage,
      damageMultiplierOverride: true,
      dazeMultiplier: entry.daze + body.daze,
      dazeMultiplierOverride: true,
      decibelRecovery: entry.decibel + body.decibel,
      decibelRecoveryOverride: true,
      ...ENERGY_RECOVERY_OFF,
      timeBucket: 'necessary',
    }))
  }
  // 打断版：三连横斩只打一半（时间与伤害/失衡/喧响减半），**上挑那一下照打**；
  // 毁伤**照常 3 次**（毁伤由独立的 `claret_maim` 行结算，不随这里的数值减半）
  if (interruptCount > 0) {
    executions.push(moduleExecRow({
      moveId: BLOOD_BURIAL_MOVE_ID,
      moveName: '特殊技：血华誓·葬血强袭（含上挑·已打断）',
      category: 'special',
      count: interruptCount,
      actionTime: entrySeconds + bodySeconds * ratio,
      totalTime: interruptCount * (entrySeconds + bodySeconds * ratio),
      damageMultiplier: entry.damage + body.damage * ratio,
      damageMultiplierOverride: true,
      dazeMultiplier: entry.daze + body.daze * ratio,
      dazeMultiplierOverride: true,
      decibelRecovery: entry.decibel + body.decibel * ratio,
      decibelRecoveryOverride: true,
      ...ENERGY_RECOVERY_OFF,
      timeBucket: 'necessary',
    }))
  }
  const generated = buildSpecEventExecutions(spec, {
    cfg,
    state,
    counts: {
      claretCleaveCount: cleaveCount,
      // 葬血强袭已由本模块按融合口径发行（含时间）⇒ spec 事件传 0 避免双计
      claretBloodBurialCount: 0,
      claretMaimCount: Math.max(0, Math.floor(source.maimCount)),
      claretMaimFromCleave: Math.max(0, Math.floor(source.maimFromCleave)),
      claretMaimFromBurial: Math.max(0, Math.floor(source.maimFromBurial)),
      claretMaimFromC6: Math.max(0, Math.floor(source.maimFromC6)),
    },
    overrides: {
      claret_maim: { multiplier: Number(cfg.claretMaimDamageMultiplier ?? 1625.6) * (cinemaLevel >= 1 ? C1_MAIM_MULT : 1) },
    },
  })
  executions.push(...generated)
}

export function patchClaretExecutions({ cfg, state: _state, executions }: AgentResourceInput): void {
  const cinema = cinemaLevelOf(cfg.claretCinemaLevel)
  if (cinema < 4) return
  for (const exec of executions) {
    if (exec.moveId && M4_MOVE_IDS.has(exec.moveId)) {
      exec.dmgBonus = (exec.dmgBonus ?? 0) + M4_DMG_BONUS
    }
  }
}
