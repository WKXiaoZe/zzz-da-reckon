/**
 * 队伍对比 · 木桩 → Boss 的单因素环境分解。
 *
 * 每个分项都从同一份木桩场景出发，只替换一个输入，再读真实引擎 DPS；
 * 「完整 Boss」另算全部敌人属性 + 关卡固有 buff + Boss 机制（不含可选环境牌）。
 * 分项是反事实读数，不是 Shapley 归因：阈值与因素交互存在，**不能把百分比相加**。
 */
import type { AnalysisContext } from '@/composables/analysisScenario'
import { applyBossRoom } from '@/composables/bossRoom'
import { batchReporter, isBatchAborted, yieldToMacrotask, type BatchTaskOptions } from '@/composables/batchTask'
import {
  applyAxisBinding,
  applyBuffToStore,
  applyGoldAllocationToStore,
  applyGoldSteps,
  applyTeamToStore,
} from '@/composables/teamCompare'
import { presetBaseEngines } from '@/composables/goldStepsFromCatalog'
import { applySlotOverrides, NO_SLOT_OVERRIDES, type SlotOverrides } from '@/composables/presetSlotOverrides'
import { TRAINING_DUMMY_BOSS, TRAINING_DUMMY_VALUES } from '@/data/trainingDummy'
import { effectiveBattleTime } from '@/core/effectiveTime'
import { useCatalogStore } from '@/stores/catalog'
import type { ConfigModel } from '@/stores/config'
import type { BossPreset, BossPresetDefaults, BossPresetPhase, PhaseBuffCard } from '@/types/bossPreset'
import type { TeamPreset } from '@/types/teamPreset'
import type { ResistanceTable } from '@/utils/enemyDebuffStats'
import { bossBuffEffectLabel } from '@/utils/bossEffectLabel'
import { damageElementLabel } from '@/utils/agentLabelMaps'

// @fact ui:队伍对比/Boss环境分解 口径: 分项=木桩场景每次只替换一个输入；完整Boss=全部敌人属性+关卡固有buff+机制且不含可选环境牌；分项非加性，基础anomalyCoeff固定木桩，未建模原文不显示0% | 据 用户@2026-11-24 场景需求，实现口径@2026-11-25 | 验 src/composables/__tests__/bossImpact.test.ts | 锚 src/composables/bossImpact.ts#computeBossImpact | 信 高
// ⟳复核: BossPreset 增加基础 anomalyCoeff 或分项归因口径变更时复核固定值与完整Boss口径 | 到期 2027-02-28

export type BossImpactGroup = 'enemy' | 'layer' | 'mechanic' | 'environment'

export interface BossImpactFactor {
  id: string
  group: BossImpactGroup
  label: string
  before: string
  after: string
  change: string
  /** false = 与木桩逐位相同，不必再求值，DPS 差恒为 0。 */
  changed: boolean
  /** false = 只有原文/未建模，展示但不求值；缺省 true。 */
  computable?: boolean
  /** 木桩基础上只携带本因素的房间。 */
  boss: BossPreset
  phase: BossPresetPhase
  environmentCard?: PhaseBuffCard
}

export interface BossImpactTarget {
  boss: BossPreset
  phase: BossPresetPhase
  factors: BossImpactFactor[]
}

export interface BossImpactEvaluation {
  damage: number
  dps: number
  stunCount: number
}

export interface BossImpactFactorResult extends BossImpactEvaluation {
  deltaPct: number
}

export interface BossImpactRow {
  bossId: string
  bossName: string
  phaseId: string
  phaseLabel: string
  full: BossImpactFactorResult
  /** 与 target.factors 同顺序；未变化项不必求值，deltaPct 恒 0。 */
  factors: Array<BossImpactFactor & { result: BossImpactFactorResult | null }>
}

export interface BossImpactResult {
  baseline: BossImpactEvaluation
  rows: BossImpactRow[]
  evaluations: number
  aborted: boolean
}

export interface ComputeBossImpactOptions extends BatchTaskOptions {
  preset: TeamPreset
  slotOverrides?: SlotOverrides
  targets: BossImpactTarget[]
  groups?: readonly BossImpactGroup[]
}

const DUMMY_PHASE = TRAINING_DUMMY_BOSS.phases[0]!
const DUMMY_DEFAULTS = TRAINING_DUMMY_BOSS.defaults

function neutralRoom(target: Pick<BossImpactTarget, 'boss' | 'phase'>): { boss: BossPreset; phase: BossPresetPhase } {
  return {
    boss: {
      ...target.boss,
      bodySize: TRAINING_DUMMY_BOSS.bodySize,
      monster: {
        ...target.boss.monster,
        stunTime: TRAINING_DUMMY_VALUES.stunTime,
        stunVuln: TRAINING_DUMMY_VALUES.stunVuln,
      },
      defaults: { ...DUMMY_DEFAULTS },
    },
    phase: {
      ...target.phase,
      level: DUMMY_PHASE.level,
      hp: DUMMY_PHASE.hp,
      stunValue: DUMMY_PHASE.stunValue,
      defenseExact: DUMMY_PHASE.defenseExact ?? DUMMY_PHASE.defense,
      defense: DUMMY_PHASE.defense,
      bossAnomalyCoeff: DUMMY_PHASE.bossAnomalyCoeff,
      damageResistances: { ...DUMMY_PHASE.damageResistances },
      stunResistances: { ...DUMMY_PHASE.stunResistances },
      anomalyResistances: { ...DUMMY_PHASE.anomalyResistances },
      weakness: [],
      resistance: [],
      layerBuffs: [],
    },
  }
}

function factor(
  target: Pick<BossImpactTarget, 'boss' | 'phase'>,
  id: string,
  group: BossImpactGroup,
  label: string,
  before: string,
  after: string,
  change: string,
  changed: boolean,
  mutate: (room: { boss: BossPreset; phase: BossPresetPhase }) => void,
  environmentCard?: PhaseBuffCard,
): BossImpactFactor {
  const room = neutralRoom(target)
  mutate(room)
  return { id, group, label, before, after, change, changed, ...room, ...(environmentCard ? { environmentCard } : {}) }
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function signedPct(before: number, after: number): string {
  if (before === after) return '同木桩'
  if (before === 0) return after === 0 ? '同木桩' : '新增'
  const pct = (after / before - 1) * 100
  const decimals = Math.abs(pct) > 0 && Math.abs(pct) < 0.1 ? 2 : 1
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(decimals)}%`
}

function signed(before: number, after: number, suffix = ''): string {
  if (before === after) return '同木桩'
  const delta = after - before
  return `${delta >= 0 ? '+' : ''}${Number(delta.toFixed(3))}${suffix}`
}

function numberText(value: number): string {
  return String(Number(value.toFixed(3)))
}

function resistanceText(table: ResistanceTable): string {
  const entries = Object.entries(table).filter(([, value]) => value !== 0)
  if (!entries.length) return '全 0'
  return entries.map(([element, value]) => `${damageElementLabel(element)}${value > 0 ? '+' : ''}${numberText(value)}%`).join(' / ')
}

function defaultsNumber(defaults: BossPresetDefaults, key: keyof BossPresetDefaults): number {
  const value = defaults[key]
  return typeof value === 'number' ? value : 0
}

function mechanicNumber(
  target: Pick<BossImpactTarget, 'boss' | 'phase'>,
  key: 'parryTotal' | 'parryNoFollowUpTotal' | 'xParryTotal' | 'parryDecibelOnlyTotal' | 'stunGiftRatio' | 'shieldCount' | 'energyShield' | 'invincibleTime' | 'battleTime',
  label: string,
  suffix = '',
): BossImpactFactor {
  const before = defaultsNumber(DUMMY_DEFAULTS, key)
  const after = defaultsNumber(target.boss.defaults, key)
  const display = (value: number) => key === 'stunGiftRatio' ? `${numberText(value * 100)}%` : `${numberText(value)}${suffix}`
  return factor(target, `mechanic:${key}`, 'mechanic', label, display(before), display(after),
    key === 'stunGiftRatio' ? signedPct(before, after) : signed(before, after, suffix), before !== after,
    room => { room.boss.defaults = { ...room.boss.defaults, [key]: after } })
}

/** 一行 = 一个「Boss × 期」。核心属性未变化也保留展示；机制/buff 只列实际存在的项。 */
export function buildBossImpactTarget(
  boss: BossPreset,
  phase: BossPresetPhase,
  environmentCards: readonly PhaseBuffCard[] = [],
): BossImpactTarget {
  const target = { boss, phase }
  const factors: BossImpactFactor[] = []
  const enemyNumber = (
    id: string, label: string, before: number, after: number, suffix: string,
    mutate: (room: { boss: BossPreset; phase: BossPresetPhase }) => void,
    change = signed(before, after, suffix),
  ) => factors.push(factor(target, id, 'enemy', label, numberText(before) + suffix, numberText(after) + suffix,
    change, before !== after, mutate))

  const dummyDefense = DUMMY_PHASE.defenseExact ?? DUMMY_PHASE.defense
  const targetDefense = phase.defenseExact ?? phase.defense
  enemyNumber('enemy:defense', '防御 / 等级', dummyDefense, targetDefense, '',
    room => {
      room.phase.defenseExact = phase.defenseExact
      room.phase.defense = phase.defense
      room.phase.level = phase.level
    }, signedPct(dummyDefense, targetDefense))
  factors[factors.length - 1]!.before += ` / Lv${DUMMY_PHASE.level}`
  factors[factors.length - 1]!.after += ` / Lv${phase.level}`
  enemyNumber('enemy:stunValue', '失衡值上限', DUMMY_PHASE.stunValue, phase.stunValue, '',
    room => { room.phase.stunValue = phase.stunValue }, signedPct(DUMMY_PHASE.stunValue, phase.stunValue))
  enemyNumber('enemy:stunTime', '失衡持续时间', TRAINING_DUMMY_VALUES.stunTime, boss.monster.stunTime, 's',
    room => { room.boss.monster = { ...room.boss.monster, stunTime: boss.monster.stunTime } })
  enemyNumber('enemy:stunVuln', '失衡易伤倍率', TRAINING_DUMMY_VALUES.stunVuln * 100, boss.monster.stunVuln * 100, '%',
    room => { room.boss.monster = { ...room.boss.monster, stunVuln: boss.monster.stunVuln } },
    signedPct(TRAINING_DUMMY_VALUES.stunVuln, boss.monster.stunVuln))
  enemyNumber('enemy:anomalyCoeff', 'Boss 异常积蓄系数', DUMMY_PHASE.bossAnomalyCoeff, phase.bossAnomalyCoeff, '×',
    room => { room.phase.bossAnomalyCoeff = phase.bossAnomalyCoeff }, signedPct(DUMMY_PHASE.bossAnomalyCoeff, phase.bossAnomalyCoeff))

  const resistances = [
    ['damageResistances', '伤害抗性'],
    ['stunResistances', '失衡抗性'],
    ['anomalyResistances', '异常积蓄抗性'],
  ] as const
  for (const [key, label] of resistances) {
    const before = DUMMY_PHASE[key]
    const after = phase[key]
    factors.push(factor(target, `enemy:${key}`, 'enemy', label, resistanceText(before), resistanceText(after),
      same(before, after) ? '同木桩' : '见数值变化', !same(before, after), room => {
        room.phase[key] = { ...after }
        if (key === 'damageResistances') {
          room.phase.weakness = [...phase.weakness]
          room.phase.resistance = [...phase.resistance]
        }
      }))
  }
  const bodyBefore = TRAINING_DUMMY_BOSS.bodySize ?? 'medium'
  const bodyAfter = boss.bodySize ?? 'medium'
  factors.push(factor(target, 'enemy:bodySize', 'enemy', '敌方体型', bodyBefore, bodyAfter,
    bodyBefore === bodyAfter ? '同木桩' : `${bodyBefore} → ${bodyAfter}`, bodyBefore !== bodyAfter,
    room => { room.boss.bodySize = boss.bodySize }))

  ;(phase.layerBuffs ?? []).forEach((card, cardIndex) => {
    card.effects.forEach((effect, effectIndex) => {
      const single: PhaseBuffCard = { ...card, effects: [effect], unparsed: [] }
      factors.push(factor(target, `layer:${cardIndex}:${effectIndex}`, 'layer',
        `关卡固有 · ${card.title || '未命名'}`, '无', bossBuffEffectLabel(effect), '单条效果', true,
        room => { room.phase.layerBuffs = [single] }))
    })
    if (card.unparsed.length) {
      const item = factor(target, `layer:${cardIndex}:unparsed`, 'layer', `关卡固有 · ${card.title || '未命名'}`,
        '无', card.unparsed.join('；'), '未建模', true, () => {})
      item.computable = false
      factors.push(item)
    }
  })

  const mechanicNumbers = [
    ['parryTotal', '普通弹刀预算', ' 次'],
    ['parryNoFollowUpTotal', '无支援突击弹刀', ' 次'],
    ['xParryTotal', '双人弹刀', ' 次'],
    ['parryDecibelOnlyTotal', '只给喧响弹刀', ' 次'],
    ['stunGiftRatio', '失衡赠礼', ''],
    ['shieldCount', '秽盾破盾奖励', ' 次'],
    ['energyShield', '能量盾破盾奖励', ' 次'],
    ['invincibleTime', '无敌时间', 's'],
    ['battleTime', '战斗时间', 's'],
  ] as const
  for (const [key, label, suffix] of mechanicNumbers) {
    const item = mechanicNumber(target, key, label, suffix)
    if (item.changed) factors.push(item)
  }
  const groupsAfter = boss.defaults.counterAssistGroups ?? []
  if (groupsAfter.length) {
    factors.push(factor(target, 'mechanic:counterAssistGroups', 'mechanic', '紫光技 / 反制支援组',
      '无', `${groupsAfter.length} 组（各 ${groupsAfter.join('/')} 段）`, `+${groupsAfter.length} 组`, true,
      room => { room.boss.defaults = { ...room.boss.defaults, counterAssistGroups: [...groupsAfter] } }))
  }
  const gift = boss.defaults.decibelGift
  if (gift) {
    factors.push(factor(target, 'mechanic:decibelGift', 'mechanic', '开场喧响赠礼', '无',
      `${gift.slot} 号位 +${numberText(gift.amount)}`, `+${numberText(gift.amount)}`, true,
      room => { room.boss.defaults = { ...room.boss.defaults, decibelGift: { ...gift } } }))
  }
  environmentCards.forEach((card, index) => {
    const item = factor(target, `environment:${index}`, 'environment', `环境牌 · ${card.title || '未命名'}`,
      '无', card.effects.map(bossBuffEffectLabel).join('；') || card.unparsed.join('；') || '无数值效果',
      card.effects.length ? `${card.effects.length} 条效果` : '未建模', true, () => {}, card)
    if (card.effects.length === 0) item.computable = false
    factors.push(item)
  })
  return { boss, phase, factors }
}

function applyFixedTeam(scenario: AnalysisContext, preset: TeamPreset, overrides: SlotOverrides, axis: ReturnType<AnalysisContext['config']['getAxisState']>) {
  const catalog = useCatalogStore()
  const resolved = applySlotOverrides(preset, overrides, catalog)
  const configured = resolved.preset
  applyTeamToStore(scenario.config, configured)
  const base = applyGoldSteps([], 0, 0, configured.standardSteps ?? [], presetBaseEngines(configured, catalog))
  applyGoldAllocationToStore(scenario.config, {
    ...base,
    cinemas: base.cinemas.map((level, slot) => resolved.locked[slot]?.cinema ?? level) as typeof base.cinemas,
    wengineMods: base.wengineMods.map((level, slot) => Math.max(1, resolved.locked[slot]?.wengine ?? level)) as typeof base.wengineMods,
  })
  applyAxisBinding(scenario.config, axis, configured)
}

/** 应用分解房间；exact 与展示值配对后交给统一房间入口，木桩精确防御保持 952.8。 */
export function applyBossImpactRoom(
  config: ConfigModel,
  boss: BossPreset,
  phase: BossPresetPhase,
  environmentCard: PhaseBuffCard | null = null,
): void {
  applyBossRoom(config, boss, phase)
  // BossPreset 没有基础 anomalyCoeff 字段，applyBossRoom 会继承上一房间值。
  // 本分解把它钉在木桩口径，否则「先算木桩」会把 1.25 泄漏进真实 Boss，结果随求值顺序漂移。
  config.setEnemy({ anomalyCoeff: TRAINING_DUMMY_VALUES.anomalyCoeff })
  // 仅精确值真的是木桩 952.8 才回写；真实 Boss 的 952.8000000000001 不得被显示取整或木桩值覆盖。
  if ((phase.defenseExact ?? phase.defense) === (DUMMY_PHASE.defenseExact ?? DUMMY_PHASE.defense)) {
    config.setEnemy({ defense: DUMMY_PHASE.defenseExact ?? DUMMY_PHASE.defense })
  }
  applyBuffToStore(config, environmentCard)
}

function evaluate(
  scenario: AnalysisContext,
  preset: TeamPreset,
  overrides: SlotOverrides,
  axis: ReturnType<AnalysisContext['config']['getAxisState']>,
  boss: BossPreset,
  phase: BossPresetPhase,
  environmentCard: PhaseBuffCard | null,
): BossImpactEvaluation {
  applyFixedTeam(scenario, preset, overrides, axis)
  applyBossImpactRoom(scenario.config, boss, phase, environmentCard)
  const damage = scenario.calc.teamTotalDamage.value
  const seconds = effectiveBattleTime(scenario.config.enemy)
  return {
    damage,
    dps: seconds > 0 ? damage / seconds : 0,
    stunCount: scenario.calc.stunPoolResult.value?.stunCount ?? 0,
  }
}

function withDelta(base: BossImpactEvaluation, value: BossImpactEvaluation): BossImpactFactorResult {
  return { ...value, deltaPct: base.dps !== 0 ? (value.dps / base.dps - 1) * 100 : 0 }
}

/** 基线只算一次；每个 Boss 算一次完整场景，再给每个选中的变化项各算一次。支持保留中止前的行。 */
export async function computeBossImpact(
  scenario: AnalysisContext,
  options: ComputeBossImpactOptions,
): Promise<BossImpactResult> {
  const { config } = scenario
  const axis = config.getAxisState()
  const overrides = options.slotOverrides ?? NO_SLOT_OVERRIDES
  const groups = new Set(options.groups ?? ['enemy', 'layer', 'mechanic', 'environment'])
  const report = batchReporter(options)
  const planned = options.targets.map(target => ({
    target,
    factors: target.factors.filter(item => groups.has(item.group)),
  }))
  const total = 1 + planned.reduce((sum, row) => sum + 1 + row.factors.filter(item => item.changed && item.computable !== false).length, 0)
  let done = 0
  let evaluations = 0
  const tick = async (text: string) => {
    if (isBatchAborted(options.control)) return false
    report(done / Math.max(1, total), text)
    await yieldToMacrotask()
    return !isBatchAborted(options.control)
  }

  if (!await tick('木桩基线')) return { baseline: { damage: 0, dps: 0, stunCount: 0 }, rows: [], evaluations, aborted: true }
  const baseline = evaluate(scenario, options.preset, overrides, axis, TRAINING_DUMMY_BOSS, DUMMY_PHASE, null)
  evaluations++
  done++
  const rows: BossImpactRow[] = []
  for (const { target, factors } of planned) {
    if (!await tick(`${target.boss.name} · 完整 Boss`)) break
    const full = withDelta(baseline, evaluate(scenario, options.preset, overrides, axis, target.boss, target.phase, null))
    evaluations++
    done++
    const results: BossImpactRow['factors'] = []
    let aborted = false
    for (const item of factors) {
      if (!item.changed) {
        results.push({ ...item, result: { damage: baseline.damage, dps: baseline.dps, stunCount: baseline.stunCount, deltaPct: 0 } })
        continue
      }
      if (item.computable === false) {
        results.push({ ...item, result: null })
        continue
      }
      if (!await tick(`${target.boss.name} · ${item.label}`)) { aborted = true; break }
      const value = withDelta(baseline, evaluate(
        scenario, options.preset, overrides, axis, item.boss, item.phase, item.environmentCard ?? null,
      ))
      evaluations++
      done++
      results.push({ ...item, result: value })
    }
    rows.push({
      bossId: target.boss.id,
      bossName: target.boss.name,
      phaseId: target.phase.phaseId,
      phaseLabel: target.phase.label,
      full,
      factors: results,
    })
    if (aborted) break
  }
  const aborted = isBatchAborted(options.control)
  report(1, aborted ? '已中止，保留已算行' : '完成')
  return { baseline, rows, evaluations, aborted }
}
