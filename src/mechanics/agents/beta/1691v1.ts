/**
 * ⚠ beta 冻结副本（生成文件，勿手改——重跑 snapshot-agent.mjs 会整体覆盖）。
 * 冻结自 src/mechanics/agents/hugie.ts @ 8ef54e28（nanoka 3.5.1+21067791，2026-12-05T17:06:56.381Z）；
 * 角色 id 1691v1；由 scripts/snapshot-agent.mjs 生成，mechanics/index.ts 的 glob 自动注册。
 * 引擎共享件（chargeLock / moduleExecRow 等）不冻结——副本只锁角色自身逻辑。
 */
/**
 * 休琪(1691) · 冰/命破 · base 3.5.1 D/R21067791。
 *
 * 已接入：核心F贯穿增伤15%、额外能力初始HP阶梯暴击、C1冰抗无视、
 * C2强特增伤/地空强特50闪能、C4派生命回喧响（覆盖近似）、专武14169。
 * 最大HP×0.1贯穿力由core/damage.ts命破原生基底承载，spec不重复应用。
 *
 * L2近似：C4默认每次20s冷却均有合格派生命中（hugie.c4Coverage）；
 * 14169默认强特3层满覆盖（hugie.signatureStackCoverage），原文五阶同值。
 * 未建模：连击/强化连击、飞行/爆发、自动终结循环、HP消耗/治疗/减伤与无敌时序；
 * C6只有(Test1)，禁止猜值。专武名称与效果名保留原文“...”占位。
 */
import type { AgentCharConfigInput, AgentMechanicModule, AgentPanelInput, AgentResourceInput } from '../../types'
import { getAgentSpec } from '@/specs/registry'
import { additionalAbilityActiveOf } from '@/core/additionalAbilityActive'
import { findMoveById, getRowValue } from '@/data/moveTableQueries'
import { mechanicSettingReader } from '@/utils/mechanicSettingCfg'
import { moduleExecRow, ENERGY_RECOVERY_OFF } from '@/mechanics/moduleExecRow'

const AGENT_ID = '1691v1'
const SIGNATURE_ID = '14169'
const EX_GROUND = '1691012'
const EX_AIR = '1691013'
const EX_IDS = new Set(['1691004', '1691005', '1691006', '1691007', '1691008', EX_GROUND, EX_AIR, '1691025'])
const cfgSetting = mechanicSettingReader(() => hugieMechanic.settings)

function props() {
  const resources = getAgentSpec(AGENT_ID)?.resources ?? []
  const core = resources.find(r => r.id === 'hugie_core')?.properties ?? {}
  const signature = resources.find(r => r.id === 'hugie_signature_14169')?.properties ?? {}
  return {
    coreSheer: Number(core.coreSheerDmgBonusPct ?? 15),
    hpThreshold: Number(core.additionalHpThreshold ?? 12000),
    hpStep: Number(core.additionalHpStep ?? 500),
    critStep: Number(core.additionalCritPerStepPct ?? 4),
    critCap: Number(core.additionalCritCapPct ?? 60),
    c1ResIgnore: Number(core.c1IceResIgnorePct ?? 15),
    c2Dmg: Number(core.c2ExDmgBonusPct ?? 15),
    c2Cost: Number(core.c2ExEnergyCost ?? 50),
    c4Decibel: Number(core.c4DecibelPerTrigger ?? 270),
    c4Cooldown: Number(core.c4CooldownSeconds ?? 20),
    signatureCritDmg: Number(signature.critDmgBonusPct ?? 48),
    signaturePerStack: Number(signature.sheerDmgBonusPerStackPct ?? 8),
    signatureMaxStacks: Number(signature.maxStacks ?? 3),
  }
}

export function hugieAdditionalCritRate(initialHp: number, active: boolean): number {
  const p = props()
  if (!active || initialHp <= p.hpThreshold) return 0
  return Math.min(p.critCap, Math.floor((initialHp - p.hpThreshold) / p.hpStep) * p.critStep)
}

export function hugieC4TriggerCount(battleTime: number, invincibleTime = 0, coverage = 1): number {
  const seconds = Math.max(0, battleTime - Math.max(0, invincibleTime))
  const cooldown = props().c4Cooldown
  const available = seconds < 1 ? 0 : Math.floor((seconds - 1) / cooldown) + 1
  return Math.floor(available * Math.max(0, Math.min(1, coverage)) + 1e-9)
}

function applyHugiePanel(input: AgentPanelInput): void {
  const { panel, outOfCombatPanel, cinemaLevel, team, slot } = input
  const p = props()
  panel.sheerDmgBonus = panel.sheerDmgBonus + p.coreSheer
  panel.critRate = panel.critRate + hugieAdditionalCritRate(outOfCombatPanel.hp, additionalAbilityActiveOf(panel))
  if (cinemaLevel >= 1) panel.enemyIceResIgnoreDirect = panel.enemyIceResIgnoreDirect + p.c1ResIgnore
  const self = team.find(member => member.slot === slot)
  if (self?.wEngineId === SIGNATURE_ID) {
    panel.critDmg = panel.critDmg + p.signatureCritDmg
  }
}

function buildHugieCharConfig(input: AgentCharConfigInput): void {
  const { cfg, cinemaLevel, wEngineId, skills } = input
  const p = props()
  cfg.hugieCinemaLevel = cinemaLevel
  cfg.hugieSignatureEquipped = wEngineId === SIGNATURE_ID
  cfg.hugieSignatureStacks = wEngineId === SIGNATURE_ID
    ? cfgSetting(cfg, 'hugie.signatureStackCoverage') * p.signatureMaxStacks
    : 0
  cfg.hugieC4Coverage = cinemaLevel >= 4 ? cfgSetting(cfg, 'hugie.c4Coverage') : 0
  const ground = findMoveById(skills, EX_GROUND)
  cfg.exSpecialMoveId = EX_GROUND
  cfg.exSpecialActionTime = ground?.actionTime ?? cfg.exSpecialActionTime
  cfg.exSpecialDecibelRecovery = getRowValue(ground, 'decibel_recovery')
  // C0读catalog地面强特 Flash Energy Cost=60；C2按原文“降低为50”覆盖。
  if (cinemaLevel >= 2) cfg.exSpecialEnergyConsume = p.c2Cost
}

function buildHugieExecutions({ cfg, executions }: AgentResourceInput): void {
  if ((cfg.hugieCinemaLevel ?? 0) < 4) return
  const count = hugieC4TriggerCount(cfg.battleTime, cfg.invincibleTime, cfg.hugieC4Coverage ?? 0)
  if (count <= 0) return
  const p = props()
  executions.push(moduleExecRow({
    moveId: '1691004',
    moveName: '影画4：派生命中回复喧响（不重复计招）',
    category: 'special',
    count,
    actionTime: 0,
    totalTime: 0,
    timeBucket: 'backstage',
    decibelRecovery: p.c4Decibel,
    totalDecibelRecovery: count * p.c4Decibel,
    decibelRecoveryOverride: true,
    ...ENERGY_RECOVERY_OFF,
    damageMultiplier: 0,
    damageMultiplierOverride: true,
    dazeMultiplier: 0,
    dazeMultiplierOverride: true,
    anomalyBuildUp: 0,
    totalAnomalyBuildUp: 0,
    skillTableNote: '每次空中派生/终结派生命中+270喧响，20s一次；覆盖近似，只补喧响',
  }))
}

function patchHugieExecutions({ cfg, executions }: AgentResourceInput): void {
  const p = props()
  for (const exec of executions) {
    if (!EX_IDS.has(exec.moveId) || exec.skillTableNote?.startsWith('每次空中派生')) continue
    if ((cfg.hugieCinemaLevel ?? 0) >= 2) {
      exec.dmgBonus = (exec.dmgBonus ?? 0) + p.c2Dmg
      if (exec.moveId === EX_GROUND || exec.moveId === EX_AIR) {
        exec.energyConsume = p.c2Cost
        exec.totalEnergyConsume = p.c2Cost * exec.count
      }
    }
    if ((cfg.hugieSignatureStacks ?? 0) > 0) {
      exec.sheerDmgBonus = (exec.sheerDmgBonus ?? 0) + (cfg.hugieSignatureStacks ?? 0) * p.signaturePerStack
    }
  }
}

export const hugieMechanic: AgentMechanicModule = {
  id: 'agent:1691v1',
  agentIds: [AGENT_ID],
  name: '休琪',
  description: '核心贯穿+额外HP阶梯暴击；C1/C2/C4与专武14169；连击/飞行/HP时序未建模。',
  declarativeCinema: { slotLocal: true, attributeOnlyLevels: [1] },
  applyPanel: applyHugiePanel,
  buildCharConfig: buildHugieCharConfig,
  buildExecutions: buildHugieExecutions,
  patchExecutions: patchHugieExecutions,
  settings: [{
    id: 'hugie.c4Coverage',
    label: '休琪C4派生命中覆盖率',
    description: '每次20s冷却均有合格派生命中时为1；只折算C4喧响，不虚构派生招伤害。',
    default: 1, min: 0, max: 1, step: 0.05, suffix: '%',
  }, {
    id: 'hugie.signatureStackCoverage',
    label: '休琪专武14169叠层覆盖',
    description: '0~1线性对应0~3层；默认3层=24%冰贯穿增伤，15s逐招时序未展开。',
    default: 1, min: 0, max: 1, step: 0.05, suffix: '%',
  }],
}

declare module '@/types/resource/config' {
  interface CharacterOperationConfig {
    hugieCinemaLevel?: number
    hugieSignatureEquipped?: boolean
    hugieSignatureStacks?: number
    hugieC4Coverage?: number
  }
}
